// The reply cap at the gateway (reply-caps.mjs): each cluster request goes to LiteLLM with
// max_tokens at most its route's cap, and the spend log marks a reply that stopped there and a caller
// that hung up. Stand-ins for LiteLLM and a task source; each test has its own gateway and state folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGateway } from "./router.mjs";
import { DEFAULT_REPLY_CAP } from "./reply-caps.mjs";
import { issue } from "./keys.mjs";

const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const base = (s) => `http://127.0.0.1:${s.address().port}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = (s) => { s.close(); s.closeAllConnections?.(); };

// LiteLLM stand-in. The body's `how` says how to answer: "length" (stopped at max_tokens), "anthropic"
// (Anthropic's stop_reason), "stream" (a streamed answer that ends at its limit), "slow" (a streamed
// answer that never ends), "hang" (no answer); anything else, a reply that ends on its own.
const bodies = [];
const open = [];
const litellm = await listen(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const body = JSON.parse(b);
  bodies.push(body);
  const how = body.how;
  if (how === "hang") return void open.push(res);
  const head = { "x-litellm-model-id": `${body.model}|m1/ollama/large` };
  if (how === "stream" || how === "slow") {
    res.writeHead(200, { "content-type": "text/event-stream", ...head });
    res.write(`data: ${JSON.stringify({ model: "openai/judge", choices: [{ delta: { content: "secret answer text" } }] })}\n\n`);
    if (how === "slow") return void open.push(res);
    res.write(`data: ${JSON.stringify({ model: "openai/judge", choices: [{ delta: {}, finish_reason: "length" }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ model: "openai/judge", usage: { prompt_tokens: 7, completion_tokens: body.max_tokens } })}\n\n`);
    return res.end("data: [DONE]\n\n");
  }
  res.writeHead(200, { "content-type": "application/json", ...head });
  if (how === "anthropic") return res.end(JSON.stringify({ model: "judge", stop_reason: "max_tokens", usage: { input_tokens: 5, output_tokens: body.max_tokens } }));
  const out = how === "length" ? body.max_tokens : 3;
  res.end(JSON.stringify({ model: "openai/judge", choices: [{ message: { content: "secret answer text" }, finish_reason: how === "length" ? "length" : "stop" }], usage: { prompt_tokens: 5, completion_tokens: out } }));
});
test.after(() => { for (const r of open) r.destroy(); stop(litellm); });

const config = () => ({
  agents: {
    designer: { routes: ["judge", "general", "m1/ollama/large"], cloud: true, key: "default" },
  },
  fallback: { routes: [], cloud: false, key: null },
  keys: { default: { model: "key/default" } },
  // judge has its cap; general has none, as from a kit before reply caps
  routes: { judge: { local: true, models: ["m1/ollama/large"], reply_cap: 4096 }, general: { local: true, models: ["m1/ollama/large"] }, "m1/ollama/large": { local: true, reply_cap: 4096 } },
  models: { "m1/ollama/large": { server: "m1/ollama", kind: "ollama", model: "example-model" } },
});
const db = { async runTasks() { return []; }, async onTask() { return true; }, async setting() { return null; } };

async function gateway() {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-reply-caps-"));
  const key = issue(state, "designer");
  const spendLog = path.join(state, "spend.jsonl");
  const server = await listen(createGateway({ config: config(), db, litellm: base(litellm), stateDir: state, spendLog, retryMs: 20 }));
  const post = (p, body, signal) => fetch(`${base(server)}${p}`, { method: "POST", signal, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const ask = (body, signal) => post("/v1/chat/completions", { model: "judge", messages: [{ role: "user", content: "secret prompt text" }], ...body }, signal);
  const log = async () => { await pause(40); return fs.existsSync(spendLog) ? fs.readFileSync(spendLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
  return { server, ask, post, log, spendLog };
}

test("each cluster request goes with max_tokens at most its route's cap; a caller's num_predict is dropped", async () => {
  const g = await gateway();
  try {
    assert.equal((await g.ask({})).status, 200);
    assert.equal(bodies.at(-1).max_tokens, 4096, "the route's cap, with no max_tokens of the caller's");
    let l = (await g.log()).at(-1);
    assert.equal(l.reply_cap, 4096);
    assert.equal(l.at_reply_cap, undefined, "a reply that ended on its own");

    await g.ask({ max_tokens: 50 });
    assert.equal(bodies.at(-1).max_tokens, 50, "the caller's lower limit stands");
    assert.equal((await g.log()).at(-1).reply_cap, undefined, "the gateway's cap wasn't the limit");

    await g.ask({ max_tokens: 200_000, max_completion_tokens: 200_000 });
    assert.deepEqual([bodies.at(-1).max_tokens, bodies.at(-1).max_completion_tokens], [4096, 4096]);

    await g.ask({ num_predict: -1, options: { num_predict: -2, top_p: 0.9 }, extra_body: { options: { num_predict: 99_999 }, seed: 7 } });
    const sent = bodies.at(-1);
    assert.equal(sent.num_predict, undefined);
    assert.deepEqual(sent.options, { top_p: 0.9 });
    assert.deepEqual(sent.extra_body, { options: {}, seed: 7 });
    l = (await g.log()).at(-1);
    assert.deepEqual(l.dropped, ["num_predict", "options.num_predict", "extra_body.options.num_predict"]);

    // Anthropic's path, which Claude Code uses: max_tokens is required there, and capped the same way
    assert.equal((await g.post("/v1/messages", { model: "judge", max_tokens: 64_000, messages: [{ role: "user", content: "x" }] })).status, 200);
    assert.equal(bodies.at(-1).max_tokens, 4096);
    // a route without a cap in gateway.json gets the default; a cluster model named as a route, its own
    await g.ask({ model: "general" });
    assert.equal(bodies.at(-1).max_tokens, DEFAULT_REPLY_CAP);
    await g.ask({ model: "m1/ollama/large" });
    assert.equal(bodies.at(-1).max_tokens, 4096);
    assert.doesNotMatch(fs.readFileSync(g.spendLog, "utf8"), /secret prompt text|secret answer text/);
  } finally { stop(g.server); }
});

test("a reply that stopped at the cap is marked at_reply_cap, in OpenAI's format, Anthropic's and a stream", async () => {
  const g = await gateway();
  try {
    await g.ask({ how: "length" });
    let l = (await g.log()).at(-1);
    assert.deepEqual([l.status, l.reply_cap, l.output_tokens, l.at_reply_cap], [200, 4096, 4096, true]);

    await g.post("/v1/messages", { model: "judge", max_tokens: 64_000, how: "anthropic", messages: [{ role: "user", content: "x" }] });
    l = (await g.log()).at(-1);
    assert.equal(l.at_reply_cap, true);

    const r = await g.ask({ how: "stream", stream: true });
    await r.text();
    l = (await g.log()).at(-1);
    assert.equal(l.at_reply_cap, true);

    // the caller's own limit, reached: not the gateway's cap, so not marked
    await g.ask({ how: "length", max_tokens: 20 });
    l = (await g.log()).at(-1);
    assert.equal(l.at_reply_cap, undefined);
  } finally { stop(g.server); }
});

test("a caller that hangs up while the model answers gets a 499 line: the model may go on to the cap", async () => {
  const g = await gateway();
  try {
    // during a streamed answer
    let ctl = new AbortController();
    const r = await g.ask({ how: "slow", stream: true }, ctl.signal);
    await r.body.getReader().read();
    ctl.abort();
    let l = (await g.log()).at(-1);
    assert.deepEqual([l.status, l.key, l.route, l.reply_cap, l.reason], [499, "cluster", "judge", 4096, "the caller hung up before the answer ended"]);

    // before the model's first byte
    ctl = new AbortController();
    const gone = g.ask({ how: "hang" }, ctl.signal).catch(() => null);
    while (!open.some((x) => !x.destroyed && !x.writableEnded && x.headersSent === false)) await pause(10);
    ctl.abort();
    await gone;
    l = (await g.log()).at(-1);
    assert.deepEqual([l.status, l.key, l.reply_cap, l.reason], [499, "cluster", 4096, "the caller hung up before the model answered"]);
    assert.equal((await g.log()).filter((x) => x.status === 499).length, 2, "one line for each hang-up");
  } finally { stop(g.server); }
});

test("a request to a cloud key goes as the caller sent it: the cap is for the cluster's models", async () => {
  // a task set to "cloud now", on a stack with permission for cloud models
  const cfg = config();
  cfg.cloud_allowed = true;
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-reply-caps-cloud-"));
  const key = issue(state, "designer");
  const tasks = { async runTasks() { return ["t-1"]; }, async onTask() { return true; }, async setting() { return { mode: "cloud_now" }; } };
  const s = await listen(createGateway({ config: cfg, db: tasks, litellm: base(litellm), stateDir: state, spendLog: path.join(state, "spend.jsonl"), retryMs: 20 }));
  try {
    const r = await fetch(`${base(s)}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: "judge", messages: [] }) });
    assert.equal(r.status, 200);
    assert.equal(bodies.at(-1).model, "key/default");
    assert.equal(bodies.at(-1).max_tokens, undefined, "no cap added on the way to a cloud model");
  } finally { stop(s); }
});
