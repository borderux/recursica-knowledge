// The cap on a reply's length (reply-caps.mjs): what goes to LiteLLM with each cluster request, the
// config check of site.json's reply_caps, and the sizes of real replies in a spend log. No network.
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_REPLY_CAP, MIN_REPLY_CAP, replyCapErrors, replyCapWarnings, replySizes, routeReplyCap, suggestedCap, withReplyCap } from "./reply-caps.mjs";

test("a request without max_tokens gets the cap; a caller's lower one stands; a higher one goes down to the cap", () => {
  assert.deepEqual(withReplyCap({ model: "judge" }, 4096), { body: { model: "judge", max_tokens: 4096 }, cap: 4096 });
  assert.deepEqual(withReplyCap({ max_tokens: 10 }, 4096), { body: { max_tokens: 10 }, cap: null }, "the caller's own limit, not the gateway's");
  assert.deepEqual(withReplyCap({ max_tokens: 100_000 }, 4096), { body: { max_tokens: 4096 }, cap: 4096 });
  assert.deepEqual(withReplyCap({ max_completion_tokens: 100_000 }, 4096), { body: { max_completion_tokens: 4096, max_tokens: 4096 }, cap: 4096 }, "OpenAI's newer name is capped too");
  assert.deepEqual(withReplyCap({ max_tokens: 50_000, max_completion_tokens: 20 }, 4096), { body: { max_tokens: 20, max_completion_tokens: 20 }, cap: null }, "the lower of the two names stands");
  assert.deepEqual(withReplyCap({ max_tokens: -1 }, 4096), { body: { max_tokens: 4096 }, cap: 4096 }, "-1, Ollama's endless, is no limit of the caller's");
  assert.deepEqual(withReplyCap({ max_tokens: "lots" }, 4096), { body: { max_tokens: 4096 }, cap: 4096 });
  assert.equal(DEFAULT_REPLY_CAP, 16_384);
});

const site = () => ({
  routes: { judge: ["m1/ollama/large"], coder: ["m1/ollama/coder"], cloud: ["anthropic/claude-sonnet-5-5"] },
  reply_caps: { judge: 11264 },
});
const ctx = { "m1/ollama/large": 98304, "m1/ollama/coder": 8192 };

test("the config check: a cap is a whole number of tokens on a route, at least 256, and below each model's context", () => {
  assert.deepEqual(replyCapErrors(site(), (b) => ctx[b]), []);
  assert.deepEqual(replyCapErrors({ routes: {} }), [], "no reply_caps: nothing to check");
  const s = site();
  s.reply_caps = { judge: 100, nope: 4096, coder: 8192, cloud: 2.5 };
  const e = replyCapErrors(s, (b) => ctx[b]);
  assert.ok(e.includes(`reply_caps.judge must be a whole number of tokens, at least ${MIN_REPLY_CAP}`));
  assert.ok(e.includes("reply_caps.nope: nope is not one of site.json's routes"));
  assert.ok(e.some((x) => /^reply_caps\.coder: 8192 tokens is not below m1\/ollama\/coder's context_length, 8192/.test(x)));
  assert.ok(e.includes(`reply_caps.cloud must be a whole number of tokens, at least ${MIN_REPLY_CAP}`));
  assert.equal(e.length, 4);
  assert.match(replyCapErrors({ routes: {}, reply_caps: [] })[0], /reply_caps must be an object/);
});

test("the config check warns about each route to a cluster model without a cap, never a cloud-only route", () => {
  const isCluster = (b) => b.startsWith("m1/");
  assert.deepEqual(replyCapWarnings(site(), isCluster).map((w) => w.split(" ")[1]), ["coder"]);
  assert.match(replyCapWarnings(site(), isCluster)[0], /caps each reply at 16384 tokens/);
  assert.equal(routeReplyCap(site(), "judge"), 11264);
  assert.equal(routeReplyCap(site(), "coder"), undefined);
});

test("real replies per route, from spend log lines: Kev, failures and lines without a count are left out", () => {
  const lines = [
    ...[100, 200, 300, 7495].map((n) => JSON.stringify({ route: "judge", status: 200, output_tokens: n })),
    JSON.stringify({ route: "judge", status: 429 }),
    JSON.stringify({ route: "judge", status: 200, output_tokens: 11264, at_reply_cap: true }),
    JSON.stringify({ route: "kev", status: 200 }),
    JSON.stringify({ route: "reasoning", status: 499, key: "cluster" }),
    "not json",
  ];
  const z = replySizes(lines);
  assert.deepEqual(Object.keys(z), ["judge"]);
  assert.equal(z.judge.n, 5);
  assert.equal(z.judge.longest, 11264);
  assert.equal(z.judge.at_cap, 1);
  assert.equal(suggestedCap(7495), 11264, "1.5 times the longest, rounded up to a whole 1024");
  assert.equal(suggestedCap(6519), 10240);
  assert.equal(suggestedCap(10), 1024, "a whole 1024 at least");
});
