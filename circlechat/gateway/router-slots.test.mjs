// Each agent's share of a cluster model's slots (site.json's slots on the model, gateway.json's
// slots and slots_agent): a request whose agent has its share in flight waits at the gateway until
// one of the agent's requests ends. Stand-ins for LiteLLM and a task source; each test has its own
// gateway and state folder.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGateway } from "./router.mjs";
import { issue } from "./keys.mjs";

const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const base = (s) => `http://127.0.0.1:${s.address().port}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const stop = (s) => { s.close(); s.closeAllConnections?.(); };
async function until(ok, what) {
  for (let i = 0; i < 200; i++) { if (ok()) return; await pause(10); }
  assert.fail(`waited 2 s for ${what}`);
}

// LiteLLM stand-in: records each request's "tag", and answers at once, or holds a request with
// "hang" in its body until answer().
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
  if (body.hang) return void held.push({ tag: body.tag, res });
  ok(res);
});
const answer = (tag) => { const i = held.findIndex((h) => h.tag === tag); ok(held.splice(i, 1)[0].res); };
test.after(() => stop(litellm));

const SVC = "svc-example-harness";
// The designer agent and the program that drives it share the designer's share; the reviewer has none.
const config = (slots) => ({
  agents: {
    designer: { routes: ["judge"], cloud: false, key: "default", ...(slots ? { slots_agent: "designer" } : {}) },
    [SVC]: { routes: ["judge"], cloud: false, key: null, service: true, ...(slots ? { slots_agent: "designer" } : {}) },
    reviewer: { routes: ["judge"], cloud: false, key: "default" },
  },
  fallback: { routes: [], cloud: false, key: null },
  keys: { default: { model: "key/default" } },
  routes: { judge: { local: true, models: ["m1/ollama/large"] } },
  models: { "m1/ollama/large": { server: "m1/ollama", kind: "ollama", model: "example-model", parallel: 4, ...(slots ? { slots } : {}) } },
});
const db = { async runTasks() { return []; }, async onTask() { return true; }, async setting() { return null; } };

async function gateway(slots) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-slots-"));
  const keys = { designer: issue(state, "designer"), svc: issue(state, SVC), reviewer: issue(state, "reviewer") };
  const spendLog = path.join(state, "spend.jsonl");
  const server = await listen(createGateway({ config: config(slots), db, litellm: base(litellm), stateDir: state, spendLog, retryMs: 20 }));
  const ask = (who, tag, { hang = false, signal } = {}) => fetch(`${base(server)}/v1/chat/completions`, {
    method: "POST", signal, headers: { authorization: `Bearer ${keys[who]}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "judge", tag, hang, messages: [{ role: "user", content: "secret prompt text" }] }),
  });
  const log = async () => { await pause(30); return fs.existsSync(spendLog) ? fs.readFileSync(spendLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
  return { ask, log, close: () => stop(server) };
}

test("an agent at its share waits at the gateway until one of its requests ends, then goes, and the log shows the wait", async () => {
  const g = await gateway({ designer: 1 });
  const first = g.ask("designer", "share-a", { hang: true });
  await until(() => seen.includes("share-a"), "the first request");
  const second = g.ask("svc", "share-b");
  await pause(150);
  assert.ok(!seen.includes("share-b"), "the program's request uses the designer's share, and waits for it");
  answer("share-a");
  assert.equal((await first).status, 200);
  const r = await second;
  assert.equal(r.status, 200, "a request over its share waits and never fails");
  await r.text();
  const line = (await g.log()).find((l) => l.agent === SVC);
  assert.equal(line.slots.agent, "designer");
  assert.equal(line.slots.cap, 1);
  assert.equal(line.slots.ahead, 1);
  assert.ok(line.slots.wait_ms >= 100, `the wait for the share: ${line.slots.wait_ms} ms`);
  assert.ok(line.gateway_wait_ms >= line.slots.wait_ms, "the wait for the share is part of the gateway's wait");
  assert.equal(line.tries, 1);
  const own = (await g.log()).find((l) => l.agent === "designer");
  assert.deepEqual(own.slots, { agent: "designer", cap: 1, wait_ms: own.slots.wait_ms }, "a request that went at once names its share too");
  assert.ok(own.slots.wait_ms < 100);
  g.close();
});

test("a request with a free slot of its share goes at once, and an agent without a share is never held", async () => {
  const g = await gateway({ designer: 2 });
  const a = g.ask("designer", "free-a", { hang: true });
  const b = g.ask("designer", "free-b", { hang: true });
  await until(() => seen.includes("free-a") && seen.includes("free-b"), "both of the designer's two requests");
  const c = await g.ask("reviewer", "free-c");
  assert.equal(c.status, 200, "the reviewer goes at once while the designer's share is full");
  await c.text();
  answer("free-a"); answer("free-b");
  await Promise.all([a, b]);
  const line = (await g.log()).find((l) => l.agent === "reviewer");
  assert.equal(line.slots, undefined, "an agent the model's slots leave out logs no share");
  g.close();
});

test("without slots, nothing waits for a share, as before", async () => {
  const g = await gateway(null);
  const a = g.ask("designer", "none-a", { hang: true });
  const b = g.ask("svc", "none-b", { hang: true });
  const c = g.ask("designer", "none-c", { hang: true });
  await until(() => ["none-a", "none-b", "none-c"].every((t) => seen.includes(t)), "every request at once");
  for (const t of ["none-a", "none-b", "none-c"]) answer(t);
  await Promise.all([a, b, c]);
  assert.ok((await g.log()).every((l) => l.slots === undefined));
  g.close();
});

test("a request whose caller hangs up while it waits leaves the queue, and the next request takes the slot", async () => {
  const g = await gateway({ designer: 1 });
  const a = g.ask("designer", "gone-a", { hang: true });
  await until(() => seen.includes("gone-a"), "the first request");
  const leave = new AbortController();
  const b = g.ask("designer", "gone-b", { signal: leave.signal }).catch((e) => e);
  await pause(30);
  const c = g.ask("svc", "gone-c");
  await pause(30);
  leave.abort();
  assert.equal((await b).name, "AbortError");
  await pause(30);
  answer("gone-a");
  await a;
  const r = await c;
  assert.equal(r.status, 200);
  await r.text();
  assert.ok(!seen.includes("gone-b"), "the request that left never reached the model server");
  assert.equal((await g.log()).find((l) => l.agent === SVC).slots.ahead, 2, "the request came second in the queue");
  g.close();
});

test("a caller that hangs up mid-answer gives its slot back", async () => {
  const g = await gateway({ designer: 1 });
  const leave = new AbortController();
  const a = g.ask("designer", "drop-a", { hang: true, signal: leave.signal }).catch((e) => e);
  await until(() => seen.includes("drop-a"), "the first request");
  leave.abort();
  await a;
  const b = await g.ask("designer", "drop-b");
  assert.equal(b.status, 200, "the share is free again");
  await b.text();
  answer("drop-a");
  g.close();
});
