// A request never waits at the gateway without a bound or a log line: each failed try gets a spend
// log line, a failing LiteLLM ends in 503 after litellmDownMs, a full share ends in 429 after
// shareWaitMs, and every slot a request holds comes free however the request ends. Stand-ins for
// LiteLLM and a task source; each test has its own gateway and state folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { FAILURES, countsOnly, createGateway, span } from "./router.mjs";
import { issue } from "./keys.mjs";

const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const base = (s) => `http://127.0.0.1:${s.address().port}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = (s) => { s.close(); s.closeAllConnections?.(); };
async function until(ok, what) {
  for (let i = 0; i < 300; i++) { if (await ok()) return; await pause(10); }
  assert.fail(`waited 3 s for ${what}`);
}

// LiteLLM stand-in. Each request's "tag" names a plan: the answers for its tries in order, then
// "ok". "503" and "429" answer that status, "hang" holds the request until answer(tag), and "break"
// sends the headers and part of the body, then drops the connection.
const plans = {};
const held = [];
const seen = [];
const ok = (res) => {
  res.writeHead(200, { "content-type": "application/json", "x-litellm-model-id": "judge|m1/ollama/large" });
  res.end(JSON.stringify({ model: "openai/judge", choices: [{ message: { content: "secret answer text" } }], usage: { prompt_tokens: 5, completion_tokens: 1 } }));
};
const litellm = await listen(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const body = JSON.parse(b);
  seen.push(body.tag);
  const how = plans[body.tag]?.shift?.() ?? "ok";
  if (how === "hang") return void held.push({ tag: body.tag, res });
  if (how === "503" || how === "429") { res.writeHead(Number(how)); return res.end("busy"); }
  if (how === "break") {
    res.writeHead(200, { "content-type": "application/json", "x-litellm-model-id": "judge|m1/ollama/large" });
    res.write('{"model": "openai/judge", "choices": [');
    return void setTimeout(() => res.socket.destroy(), 30);
  }
  ok(res);
});
const answer = (tag) => { const i = held.findIndex((h) => h.tag === tag); ok(held.splice(i, 1)[0].res); };
test.after(() => { for (const h of held.splice(0)) h.res.destroy(); stop(litellm); });

// An address where nothing listens: every try is refused.
const closed = await listen(() => {});
const NOBODY = base(closed);
stop(closed);

const SVC = "svc-example-harness";
// The designer and the program that drives the designer share the designer's share of the model.
// The program's key has caps: one request at once.
const config = ({ slots = null, log = null } = {}) => ({
  ...(log ? { log } : {}),
  agents: {
    designer: { routes: ["judge"], cloud: false, key: "default", ...(slots ? { slots_agent: "designer" } : {}) },
    [SVC]: { routes: ["judge"], cloud: false, key: null, service: true, max_parallel: 1, daily_requests: 100, ...(slots ? { slots_agent: "designer" } : {}) },
  },
  fallback: { routes: [], cloud: false, key: null },
  keys: { default: { model: "key/default" } },
  routes: { judge: { local: true, models: ["m1/ollama/large"] } },
  models: { "m1/ollama/large": { server: "m1/ollama", kind: "ollama", model: "example-model", parallel: 4, ...(slots ? { slots } : {}) } },
  timezone: "UTC",
});
const db = { async runTasks() { return []; }, async onTask() { return true; }, async setting() { return null; } };

async function gateway({ slots = null, log = null, url = base(litellm), downMs = 10_000, shareMs = 10_000, state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-limits-")) } = {}) {
  const keys = { designer: issue(state, "designer"), svc: issue(state, SVC) };
  const spendLog = path.join(state, "spend.jsonl");
  const handler = createGateway({ config: config({ slots, log }), db, litellm: url, stateDir: state, spendLog, retryMs: 20, litellmDownMs: downMs, shareWaitMs: shareMs });
  const server = await listen(handler);
  const ask = (who, tag, { signal } = {}) => fetch(`${base(server)}/v1/chat/completions`, {
    method: "POST", signal, headers: { authorization: `Bearer ${keys[who]}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "judge", tag, messages: [{ role: "user", content: "secret prompt text" }] }),
  });
  const lines = async () => { await pause(30); return fs.existsSync(spendLog) ? fs.readFileSync(spendLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
  const health = async () => (await fetch(`${base(server)}/health/slots`)).json();
  return { handler, server, state, keys, spendLog, ask, lines, health, close: () => stop(server) };
}

test("span names a time for a person", () => {
  assert.equal(span(600_000), "10 minutes");
  assert.equal(span(60_000), "1 minute");
  assert.equal(span(45_000), "45 seconds");
  assert.equal(span(150), "0.2 seconds");
});

test("each failed try gets a spend log line with its status, reason and back-off, before the answer's line", async () => {
  const g = await gateway();
  try {
    plans["fail-a"] = ["503", "429"];
    const r = await g.ask("designer", "fail-a");
    assert.equal(r.status, 200);
    await r.text();
    const mine = (await g.lines()).filter((l) => l.agent === "designer");
    assert.deepEqual(mine.map((l) => [l.status, l.try_failed ?? false, l.failure ?? null]), [[503, true, "cluster_error"], [429, true, "cluster_busy"], [200, false, null]]);
    assert.equal(mine[0].reason, "the cluster answered 503");
    assert.match(mine[1].reason, /the cluster answered 429/);
    assert.deepEqual(mine.map((l) => l.tries), [1, 2, 3]);
    assert.ok(mine.slice(0, 2).every((l) => Number.isFinite(l.retry_in_ms) && l.retry_in_ms > 0 && l.key === "cluster" && l.route === "judge"));
    assert.doesNotMatch(fs.readFileSync(g.spendLog, "utf8"), /secret prompt text|secret answer text/);
    assert.equal((await g.health()).litellm.failing, false, "LiteLLM's answer ends the run of failures");
  } finally { g.close(); }
});

test("when LiteLLM doesn't answer for the bound, the request gets 503 with the last error, and every slot comes free", async () => {
  const g = await gateway({ url: NOBODY, downMs: 200, slots: { designer: 1 } });
  try {
    const started = Date.now();
    const r = await g.ask("svc", "down-a");
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("retry-after"), "60");
    const e = (await r.json()).error;
    assert.equal(e.type, "litellm_down");
    assert.match(e.message, /^LiteLLM, the model server's front, isn't answering: ECONNREFUSED\. LiteLLM has failed \d+ tries in a row over /);
    assert.ok(Date.now() - started >= 190, "the gateway tried for the whole bound");
    let mine = await g.lines();
    const tries = mine.filter((l) => l.try_failed);
    assert.ok(tries.length >= 2, `a line for each failed try: ${tries.length}`);
    assert.ok(tries.every((l) => l.status === 502 && l.failure === "litellm_unreachable" && l.reason === "LiteLLM didn't answer: ECONNREFUSED"));
    const last = mine.at(-1);
    assert.deepEqual([last.status, last.failure, last.agent, last.try_failed], [503, "litellm_down", SVC, undefined]);
    assert.equal(last.tries, tries.length + 1);

    // The cap slot and the share slot are free: the program's next request isn't refused for its
    // max_parallel, and goes to LiteLLM, which still doesn't answer. Past the bound, one try is enough.
    const h = await g.health();
    assert.equal(h.handles[SVC].in_flight, 0);
    assert.deepEqual(h.shares, [{ model: "m1/ollama/large", agent: "designer", cap: 1, busy: 0, waiting: 0 }]);
    assert.equal(h.litellm.failing, true);
    assert.equal(h.litellm.last_error, "ECONNREFUSED");
    const quick = Date.now();
    const again = await g.ask("svc", "down-b");
    assert.equal(again.status, 503, "not 429 too_many_at_once: the cap slot came free");
    await again.text();
    assert.ok(Date.now() - quick < 150, "LiteLLM has failed past the bound already, so one failed try ends the request");
    mine = await g.lines();
    assert.deepEqual([mine.at(-1).status, mine.at(-1).tries], [503, 1]);
  } finally { g.close(); }
});

test("a busy cluster (429) keeps the patient retry past the bound, and logs each retry", async () => {
  const g = await gateway({ downMs: 50 });
  try {
    plans["busy-a"] = ["429", "429", "429", "429"];
    const r = await g.ask("designer", "busy-a");
    assert.equal(r.status, 200, "20 + 40 + 80 + 160 ms of 429s, past the 50 ms bound, and no 503");
    await r.text();
    const mine = await g.lines();
    assert.deepEqual(mine.map((l) => l.status), [429, 429, 429, 429, 200]);
    assert.ok(mine.slice(0, 4).every((l) => l.try_failed && l.failure === "cluster_busy"));
  } finally { g.close(); }
});

test("a 5xx from the cluster counts toward the bound, and an answer from LiteLLM starts the count again", async () => {
  const g = await gateway({ downMs: 100 });
  try {
    plans["five-a"] = ["503", "503", "503", "503", "503", "503"];
    const r = await g.ask("designer", "five-a");
    assert.equal(r.status, 503);
    assert.match((await r.json()).error.message, /isn't answering: the cluster answered 503/);
    plans["five-b"] = ["503"];
    const b = await g.ask("designer", "five-b");
    assert.equal(b.status, 503, "LiteLLM is still past the bound: one failed try ends the request");
    await b.text();
    const c = await g.ask("designer", "five-c");
    assert.equal(c.status, 200, "LiteLLM answers again");
    await c.text();
    assert.equal((await g.health()).litellm.failing, false);
    plans["five-d"] = ["503"];
    const d = await g.ask("designer", "five-d");
    assert.equal(d.status, 200, "a new run of failures starts its own bound");
    await d.text();
  } finally { g.close(); }
});

test("a request that waits for its share past the bound gets 429 with its place in the queue, and the share stays in order", async () => {
  const g = await gateway({ slots: { designer: 1 }, shareMs: 150 });
  try {
    plans["share-a"] = ["hang"];
    const a = g.ask("designer", "share-a").catch((e) => e);
    await until(() => seen.includes("share-a"), "the first request");
    const b = g.ask("svc", "share-b");
    await pause(50);
    const c = g.ask("designer", "share-c");
    await until(async () => (await g.health()).shares[0].waiting === 2, "two requests in the share's queue");
    const rb = await b;
    assert.equal(rb.status, 429);
    assert.equal(rb.headers.get("retry-after"), "60");
    const eb = (await rb.json()).error;
    assert.equal(eb.type, "share_full");
    assert.match(eb.message, /^designer's share of m1\/ollama\/large \(1 slot\) stayed full for 0\.\d seconds\. The request was number 1 in the share's queue, and came in at number 1\./);
    const rc = await c;
    assert.equal(rc.status, 429);
    assert.match((await rc.json()).error.message, /The request was number 1 in the share's queue, and came in at number 2\./);
    assert.ok(!seen.includes("share-b") && !seen.includes("share-c"), "neither request reached the model server");
    const line = (await g.lines()).find((l) => l.agent === SVC);
    assert.deepEqual([line.status, line.failure, line.slots.agent, line.slots.cap, line.slots.ahead], [429, "share_wait", "designer", 1, 1]);
    // a timer may fire a millisecond before the clock shows its delay
    assert.ok(line.slots.wait_ms >= 140, `the wait for the share: ${line.slots.wait_ms} ms`);
    let h = await g.health();
    assert.deepEqual(h.shares[0], { model: "m1/ollama/large", agent: "designer", cap: 1, busy: 1, waiting: 0 });
    assert.equal(h.handles[SVC].in_flight, 0, "the program's cap slot came free with the 429");
    answer("share-a");
    assert.equal((await a).status, 200);
    await pause(30);
    h = await g.health();
    assert.equal(h.shares[0].busy, 0);
    const next = await g.ask("svc", "share-d");
    assert.equal(next.status, 200, "the share and the cap are free again");
    await next.text();
  } finally {
    const i = held.findIndex((x) => x.tag === "share-a");
    if (i >= 0) held.splice(i, 1)[0].res.destroy();
    g.close();
  }
});

test("a caller that leaves while queued or while sent frees the cap slot and the share slot", async () => {
  const g = await gateway({ slots: { designer: 1 } });
  try {
    // while sent: the program's one request hangs at the model server, and the program goes
    plans["leave-a"] = ["hang"];
    const ctl = new AbortController();
    const a = g.ask("svc", "leave-a", { signal: ctl.signal }).catch((e) => e);
    await until(() => seen.includes("leave-a"), "the program's request");
    let h = await g.health();
    assert.deepEqual([h.handles[SVC].in_flight, h.shares[0].busy], [1, 1]);
    ctl.abort();
    await a;
    await until(async () => { const x = await g.health(); return x.handles[SVC].in_flight === 0 && x.shares[0].busy === 0; }, "the slots to come free");

    // while queued: the designer holds the share, and the program's request waits, then goes
    plans["leave-b"] = ["hang"];
    const b = g.ask("designer", "leave-b");
    await until(() => seen.includes("leave-b"), "the designer's request");
    const ctl2 = new AbortController();
    const c = g.ask("svc", "leave-c", { signal: ctl2.signal }).catch((e) => e);
    await until(async () => (await g.health()).shares[0].waiting === 1, "the program's request in the queue");
    ctl2.abort();
    await c;
    await until(async () => { const x = await g.health(); return x.handles[SVC].in_flight === 0 && x.shares[0].waiting === 0; }, "the queue and the cap to come free");
    answer("leave-b");
    assert.equal((await b).status, 200);
    const d = await g.ask("svc", "leave-d");
    assert.equal(d.status, 200);
    await d.text();
    for (const t of ["leave-a"]) { const i = held.findIndex((x) => x.tag === t); if (i >= 0) held.splice(i, 1)[0].res.destroy(); }
  } finally { g.close(); }
});

test("an answer that breaks off is logged as a 502, and frees the share", async () => {
  const g = await gateway({ slots: { designer: 1 } });
  try {
    plans["broke-a"] = ["break"];
    const r = await g.ask("designer", "broke-a");
    await assert.rejects(r.text());
    await until(async () => (await g.health()).shares[0].busy === 0, "the share to come free");
    const line = (await g.lines()).at(-1);
    assert.deepEqual([line.status, line.failure, line.backend], [502, "answer_broke_off", "m1/ollama/large"]);
    assert.match(line.reason, /^LiteLLM's answer broke off: /);
  } finally { g.close(); }
});

test("a restart starts with every slot free, and keeps the day's count", async () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-limits-restart-"));
  const first = await gateway({ slots: { designer: 1 }, state });
  plans["restart-a"] = ["hang"];
  const a = first.ask("svc", "restart-a").catch((e) => e);
  await until(() => seen.includes("restart-a"), "the program's request");
  const before = await first.health();
  assert.deepEqual([before.handles[SVC].in_flight, before.handles[SVC].sent_today, before.shares[0].busy], [1, 1, 1]);
  first.close();
  await a;
  // A new gateway on the same state folder: what a restart of the container does.
  const second = await gateway({ slots: { designer: 1 }, state });
  try {
    const h = await second.health();
    assert.deepEqual([h.handles[SVC].in_flight, h.shares[0].busy, h.shares[0].waiting], [0, 0, 0]);
    assert.equal(h.handles[SVC].sent_today, 1, "the day's count is on disk, and survives");
    const r = await second.ask("svc", "restart-b");
    assert.equal(r.status, 200);
    await r.text();
  } finally {
    second.close();
    const i = held.findIndex((x) => x.tag === "restart-a");
    if (i >= 0) held.splice(i, 1)[0].res.destroy();
  }
});

test("/health/slots shows names and numbers, no key, and answers only 127.0.0.1", async () => {
  const g = await gateway({ slots: { designer: 1 } });
  try {
    const h = await g.health();
    assert.deepEqual(Object.keys(h).sort(), ["handles", "litellm", "ok", "share_wait_limit_s", "shares"]);
    assert.deepEqual(h.handles[SVC], { in_flight: 0, max_parallel: 1, daily_requests: 100, sent_today: 0 });
    assert.deepEqual(h.handles.designer, { in_flight: 0 });
    const text = JSON.stringify(h);
    for (const k of Object.values(g.keys)) assert.ok(!text.includes(k), "no gateway key");
    // a request from another address, such as another container on the stack's network
    const sent = {};
    const res = { headersSent: false, writeHead(code) { sent.code = code; }, end(b) { sent.body = b; } };
    await g.handler({ url: "/health/slots", method: "GET", headers: {}, socket: { remoteAddress: "172.18.0.5" } }, res);
    assert.equal(sent.code, 403);
    assert.equal(JSON.parse(sent.body).error.type, "loopback_only");
  } finally { g.close(); }
});

test("a sealed stack's log keeps each failed try's status and failure word, and no error text", async () => {
  const g = await gateway({ url: NOBODY, downMs: 60, log: "counts" });
  try {
    const r = await g.ask("designer", "sealed-a");
    assert.equal(r.status, 503);
    await r.text();
    const mine = await g.lines();
    assert.ok(mine.length >= 2);
    assert.ok(mine.slice(0, -1).every((l) => l.try_failed === true && l.failure === "litellm_unreachable" && l.status === 502 && Number.isFinite(l.retry_in_ms)));
    assert.deepEqual([mine.at(-1).status, mine.at(-1).failure], [503, "litellm_down"]);
    assert.ok(mine.every((l) => l.reason === undefined));
    assert.doesNotMatch(fs.readFileSync(g.spendLog, "utf8"), /ECONNREFUSED|secret prompt text/);
  } finally { g.close(); }
});

test("countsOnly keeps try_failed, a known failure word and retry_in_ms, and drops any other failure text", () => {
  assert.deepEqual(countsOnly({ status: 502, try_failed: true, failure: "litellm_unreachable", retry_in_ms: 5000, reason: "LiteLLM didn't answer: ECONNREFUSED" }), { status: 502, try_failed: true, failure: "litellm_unreachable", retry_in_ms: 5000 });
  assert.deepEqual(countsOnly({ status: 502, failure: "the model said: quoted material" }), { status: 502 });
  assert.ok(FAILURES.has("share_wait") && FAILURES.has("litellm_down"));
});
