import assert from "node:assert/strict";
import test from "node:test";
import { FAILS_TO_POST, chatProblem, check, containerProblems, healthKey, report, routerProblem } from "./gateway-health.mjs";
import { HEALTH_HANDLE, HEALTH_KEY_FILE } from "../kit/render.mjs";

// A cluster stack whose gateway root reaches on 127.0.0.1:4005, with one route on a cluster model.
const SITE = {
  site: { public_host: "chat.example.test", gateway_local_port: 4005 },
  routes: { judge: ["node-a/ollama/small"] },
  nodes: [{ name: "node-a", control: true, address: "127.0.0.1", model_memory_gb: 64, servers: [{ id: "ollama", kind: "ollama", port: 11434, models: [{ id: "small", model: "small:1b", memory_gb: 4 }] }] }],
};
const KEY = `ccg_${"a".repeat(48)}`;
const NOW = Date.parse("2026-12-08T15:00:00Z");
const HOUR = 3600_000;

const running = () => ({ ok: true, out: "running false\n" });
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
// The gateway in memory: each call is recorded, and answer(url, opts) gives the reply.
function gateway(answer) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => { calls.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : null }); return answer(url, opts); };
  return { calls, fetchImpl };
}
const replies = (url) => (url.endsWith("/chat/completions") ? json({ choices: [{ message: { content: "OK" } }] }) : json({}, 200));
// The key's deps: the file holds the gateway's key, or a new one is issued and written.
function keyDeps({ current = true, issue = async () => KEY } = {}) {
  const writes = [], issued = [];
  return {
    writes, issued,
    current: (dir, handle, file) => (assert.equal(handle, HEALTH_HANDLE), assert.equal(file, HEALTH_KEY_FILE), current),
    read: () => `${KEY}\n`,
    issue: async (o) => { issued.push(o); return issue(o); },
    write: (file, key) => writes.push([file, key]),
  };
}

test("the containers: each must run; restarting, exited and missing each fail with the container's name", () => {
  assert.deepEqual(containerProblems(running), []);
  const answers = { "cc-gateway": { ok: true, out: "running false" }, "cc-litellm": { ok: true, out: "restarting true" } };
  assert.deepEqual(containerProblems((n) => answers[n]), ["cc-litellm is restarting"]);
  assert.deepEqual(containerProblems((n) => (n === "cc-gateway" ? { ok: true, out: "exited false" } : { ok: false, out: "Error: No such object: cc-litellm" })),
    ["cc-gateway is exited, not running", "cc-litellm is missing"]);
  assert.deepEqual(containerProblems(() => ({ ok: false, out: "Cannot connect to the Docker daemon" })),
    ["cc-gateway could not be read (Cannot connect to the Docker daemon)", "cc-litellm could not be read (Cannot connect to the Docker daemon)"]);
});

test("the key: the file's key while the gateway records it; otherwise a new key, checked on one route, written root's alone", async () => {
  const health = { route: "judge", daily_requests: 48, url: "http://127.0.0.1:4005/v1" };
  const kept = keyDeps();
  assert.deepEqual(await healthKey({ dir: "/state", health, deps: kept }), { key: KEY });
  assert.deepEqual(kept.issued, [], "a current key is kept");
  const fresh = keyDeps({ current: false });
  assert.deepEqual(await healthKey({ dir: "/state", health, deps: fresh }), { key: KEY });
  assert.deepEqual(fresh.issued, [{ dir: "/state", handle: HEALTH_HANDLE, url: health.url, model: "judge", routes: ["judge"] }]);
  assert.deepEqual(fresh.writes, [[HEALTH_KEY_FILE, KEY]]);
  // A gateway started before the handle existed gives the key no route: the request waits for its restart.
  const old = keyDeps({ current: false, issue: async () => { throw new Error(`${HEALTH_HANDLE}'s new key failed the check, and is revoked: the gateway gives ${HEALTH_HANDLE} no route. Rerun setup-host.sh`); } });
  assert.match((await healthKey({ dir: "/state", health, deps: old })).waiting, /no route for the health check's key yet/);
  assert.deepEqual(old.writes, []);
  const down = keyDeps({ current: false, issue: async () => { throw new Error(`${HEALTH_HANDLE}'s new key failed the check, and is revoked: the gateway did not answer: fetch failed`); } });
  assert.deepEqual(await healthKey({ dir: "/state", health, deps: down }), { problem: "the health check's key could not be made: the gateway did not answer: fetch failed" });
});

test("the chat request: one small request on the route with the key, and a reply with a choice passes", async () => {
  const g = gateway(replies);
  assert.equal(await chatProblem({ url: "http://127.0.0.1:4005/v1", key: KEY, route: "judge", fetchImpl: g.fetchImpl }), null);
  assert.equal(g.calls[0].url, "http://127.0.0.1:4005/v1/chat/completions");
  assert.equal(g.calls[0].opts.headers.authorization, `Bearer ${KEY}`);
  assert.equal(g.calls[0].body.model, "judge");
  assert.ok(g.calls[0].body.max_tokens <= 16, "a tiny request");
  assert.ok(g.calls[0].opts.signal, "the request has a time limit");
  const ask = (answer) => chatProblem({ url: "http://127.0.0.1:4005/v1", key: KEY, route: "judge", fetchImpl: async () => answer() });
  assert.equal(await ask(() => json({ error: { message: "upstream 502 from LiteLLM" } }, 502)), "the gateway answered the chat request on route judge with 502: upstream 502 from LiteLLM");
  assert.equal(await ask(() => json({ error: { message: "daily_requests reached" } }, 429)), "the gateway answered the chat request on route judge with 429: daily_requests reached");
  assert.equal(await ask(() => json({ choices: [] })), "the gateway answered the chat request on route judge with no reply");
  assert.equal(await ask(() => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }), "the gateway did not answer the chat request (ECONNREFUSED)");
  const late = await chatProblem({ url: "http://x/v1", key: KEY, route: "judge", fetchImpl: async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); }, timeout: 120_000 });
  assert.equal(late, "the chat request on route judge got no answer in 120 seconds");
  for (const t of [await ask(() => json({ error: { message: "bad" } }, 401))]) assert.doesNotMatch(t, /ccg_/, "no line names the key");
});

test("the router's /health: 200 passes, anything else fails", async () => {
  const g = gateway(() => json({}, 200));
  assert.equal(await routerProblem({ url: "http://127.0.0.1:4005/v1", fetchImpl: g.fetchImpl }), null);
  assert.equal(g.calls[0].url, "http://127.0.0.1:4005/health");
  assert.equal(await routerProblem({ url: "http://127.0.0.1:4005/v1", fetchImpl: async () => json({}, 503) }), "the gateway's /health answered 503");
});

test("one check: the containers, then the chat request; a gateway that has no route for the key yet gets the /health check alone", async () => {
  const g = gateway(replies);
  assert.deepEqual(await check({ site: SITE, dir: "/state", deps: { inspect: running, fetchImpl: g.fetchImpl, ...keyDeps() } }), { ok: true, problems: [], waiting: "" });
  const both = await check({ site: SITE, dir: "/state", deps: { inspect: (n) => (n === "cc-litellm" ? { ok: true, out: "restarting true" } : running()), fetchImpl: async (u) => (u.endsWith("/chat/completions") ? json({}, 502) : json({})), ...keyDeps() } });
  assert.deepEqual(both, { ok: false, problems: ["cc-litellm is restarting", "the gateway answered the chat request on route judge with 502"], waiting: "" });
  const h = gateway(replies);
  const waiting = await check({ site: SITE, dir: "/state", deps: { inspect: running, fetchImpl: h.fetchImpl, ...keyDeps({ current: false, issue: async () => { throw new Error("x's new key failed the check, and is revoked: the gateway gives x no route. Rerun setup-host.sh"); } }) } });
  assert.equal(waiting.ok, true);
  assert.match(waiting.waiting, /next restart/);
  assert.deepEqual(h.calls.map((c) => c.url), ["http://127.0.0.1:4005/health"], "no chat request without a route");
  const none = await check({ site: { ...SITE, site: { public_host: "chat.example.test" } }, dir: "/state", deps: { inspect: running, ...keyDeps() } });
  assert.equal(none.ok, false);
  assert.match(none.problems[0], /needs site\.gateway_local_port/);
});

test("the posts: none for one bad hour, one after two in a row, none while it stays down, and one when it answers again", async () => {
  const posts = [];
  const post = async (t) => { posts.push(t); return { ok: true }; };
  const bad = { ok: false, problems: ["cc-litellm is restarting"], waiting: "" }, good = { ok: true, problems: [], waiting: "" };
  const state = {};
  await report({ computer: "node-a", result: bad, state, post, now: NOW, tz: "UTC" });
  assert.deepEqual(posts, [], "one failed run posts nothing");
  await report({ computer: "node-a", result: good, state, post, now: NOW + HOUR, tz: "UTC" });
  assert.deepEqual(state, {}, "a pass clears one failure");
  await report({ computer: "node-a", result: bad, state, post, now: NOW + 2 * HOUR, tz: "UTC" });
  await report({ computer: "node-a", result: bad, state, post, now: NOW + 3 * HOUR, tz: "UTC" });
  assert.equal(FAILS_TO_POST, 2);
  assert.deepEqual(posts, [":rotating_light: Gateway on node-a: the hourly health check failed 2 times in a row, since 17:00. cc-litellm is restarting."]);
  await report({ computer: "node-a", result: bad, state, post, now: NOW + 4 * HOUR, tz: "UTC" });
  assert.equal(posts.length, 1, "no second post while it stays down");
  await report({ computer: "node-a", result: good, state, post, now: NOW + 5 * HOUR, tz: "UTC" });
  assert.deepEqual(posts.slice(1), [":white_check_mark: Gateway on node-a answers again: the health check passed at 20:00, after failing since 17:00."]);
  assert.deepEqual(state, {});
  await report({ computer: "node-a", result: good, state, post, now: NOW + 6 * HOUR, tz: "UTC" });
  assert.equal(posts.length, 2, "nothing more once it answers");
});

test("a post that fails is tried again the next hour, for the alert and for the recovery", async () => {
  let up = false;
  const posts = [];
  const post = async (t) => { posts.push(t); return { ok: up }; };
  const bad = { ok: false, problems: ["cc-gateway is exited, not running"], waiting: "" }, good = { ok: true, problems: [], waiting: "" };
  const state = {};
  for (let i = 0; i < 3; i++) await report({ computer: "node-a", result: bad, state, post, now: NOW + i * HOUR });
  assert.equal(posts.length, 2, "the second and third runs each try the post");
  assert.equal(state.posted, undefined);
  up = true;
  await report({ computer: "node-a", result: bad, state, post, now: NOW + 3 * HOUR });
  assert.ok(state.posted);
  up = false;
  await report({ computer: "node-a", result: good, state, post, now: NOW + 4 * HOUR });
  assert.ok(state.posted, "the recovery post failed, so the record stays");
  up = true;
  await report({ computer: "node-a", result: good, state, post, now: NOW + 5 * HOUR });
  assert.match(posts.at(-1), /answers again/);
  assert.deepEqual(state, {});
});

test("a key that waits for the gateway's restart: one notice, again after 24 hours, and none once it has a route", async () => {
  const posts = [];
  const post = async (t) => { posts.push(t); return { ok: true }; };
  const waiting = { ok: true, problems: [], waiting: "the running gateway has no route for the health check's key yet" };
  const state = {};
  await report({ computer: "node-a", result: waiting, state, post, now: NOW });
  await report({ computer: "node-a", result: waiting, state, post, now: NOW + HOUR });
  assert.equal(posts.length, 1);
  assert.match(posts[0], /^:information_source: Gateway on node-a: the running gateway has no route .* sends no chat request\.$/);
  await report({ computer: "node-a", result: waiting, state, post, now: NOW + 25 * HOUR });
  assert.equal(posts.length, 2);
  await report({ computer: "node-a", result: { ok: true, problems: [], waiting: "" }, state, post, now: NOW + 26 * HOUR });
  assert.deepEqual(state, {});
});
