// A sealed stack's spend log (gateway.json log "counts"): only names from site.json, numbers and
// timings reach the log. Error text and the caller's own words are dropped.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { countsOnly, createGateway, noTasks } from "./router.mjs";
import { issue } from "./keys.mjs";

test("countsOnly keeps the count and timing fields and drops text", () => {
  const line = {
    time: "2026-12-01T10:00:00.000Z", task: "t-1", agent: "designer", route: "general", key: "cluster",
    server: "m1/ollama", model: "example-model:20b", backend: "m1/ollama/general", status: 200,
    input_tokens: 11, output_tokens: 3, reply_cap: 4096, at_reply_cap: true, gateway_wait_ms: 5, upstream_ms: 900,
    server_wait_ms: 40, tries: 2, ahead: 1, slots: { agent: "designer", cap: 2, wait_ms: 10, ahead: 1, note: "x" },
    switch: { n: 3, reason: "stalled" }, tasks: ["t-1", "t-2"],
    reason: "the model said: quoted material", asked: "please summarize the interview", dropped: ["options.num_ctx"], extra: "anything",
  };
  assert.deepEqual(countsOnly(line), {
    time: "2026-12-01T10:00:00.000Z", task: "t-1", agent: "designer", route: "general", key: "cluster",
    server: "m1/ollama", model: "example-model:20b", backend: "m1/ollama/general", status: 200,
    input_tokens: 11, output_tokens: 3, reply_cap: 4096, gateway_wait_ms: 5, upstream_ms: 900, server_wait_ms: 40, tries: 2, ahead: 1,
    at_reply_cap: true, task_count: 2, slots: { agent: "designer", cap: 2, wait_ms: 10, ahead: 1 }, switch: { n: 3 },
  });
});

test("countsOnly: a name with spaces or other text becomes null, and a number must be a number", () => {
  const out = countsOnly({ time: "yesterday", task: "a task with words", model: "x\ny", agent: null, status: "200", input_tokens: NaN });
  assert.deepEqual(out, { task: null, model: null, agent: null });
});

test("with log \"counts\", a request's log line has no error text and no model name the caller asked for", async () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "gw-counts-"));
  const spendLog = path.join(state, "spend.jsonl");
  // A route with no cluster model, on a stack with no cloud: the request fails with a reason.
  const config = { log: "counts", cloud_allowed: false, agents: { designer: { routes: ["general"], cloud: false, key: null } }, routes: { general: { local: false } }, models: {} };
  const key = issue(state, "designer");
  const gw = createGateway({ config, db: noTasks(), litellm: "http://127.0.0.1:9", stateDir: state, spendLog });
  const server = await new Promise((r) => { const s = http.createServer(gw); s.listen(0, "127.0.0.1", () => r(s)); });
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/chat/completions`, {
      method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "words the caller chose", messages: [{ role: "user", content: "secret prompt text" }] }),
    });
    assert.equal(r.status, 409);
    await new Promise((res) => setTimeout(res, 50));
    const text = fs.readFileSync(spendLog, "utf8");
    const line = JSON.parse(text.trim().split("\n").at(-1));
    assert.equal(line.status, 409);
    assert.equal(line.agent, "designer");
    assert.equal(line.route, "general");
    assert.equal(line.reason, undefined);
    assert.equal(line.asked, undefined);
    assert.doesNotMatch(text, /secret prompt text|words the caller chose|cluster model/);
  } finally {
    server.close();
    fs.rmSync(state, { recursive: true, force: true });
  }
});
