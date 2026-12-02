// site.json's reply_caps through the config check and into gateway.json (render.mjs). No network.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { render, validate, warnings } from "./render.mjs";

const example = JSON.parse(fs.readFileSync(new URL("../site.example.json", import.meta.url), "utf8"));
const clone = () => structuredClone(example);

test("each route's cap reaches gateway.json; a cluster model named as a route takes the largest of its routes' caps", () => {
  const g = render(example).gateway;
  assert.equal(g.routes["local-large"].reply_cap, 11264);
  assert.equal(g.routes["local-small"].reply_cap, 6144);
  assert.equal(g.routes.coder.reply_cap, 7168);
  assert.equal(g.routes["machine-1/ollama/small-local"].reply_cap, 11264, "small-local is on local-large, local-small and coder");
  assert.equal(g.routes["machine-2/mlx/large-mlx"].reply_cap, undefined, "on no route: the gateway's default");
});

test("a route without a cap: no reply_cap in gateway.json, so the gateway's default applies, and the config check warns", () => {
  const s = clone();
  delete s.reply_caps.coder;
  assert.deepEqual(validate(s), []);
  assert.equal(render(s).gateway.routes.coder.reply_cap, undefined);
  assert.equal(render(s).gateway.routes["machine-1/ollama/small-local"].reply_cap, undefined, "one of its routes has no cap");
  const w = warnings(s);
  assert.equal(w.length, 1);
  assert.match(w[0], /^route coder has no reply cap in reply_caps, so the gateway caps each reply at 16384 tokens/);
  delete s.reply_caps;
  assert.equal(warnings(s).length, 3);
});

test("the config check refuses a cap that is not a route's, too small, or not below a model's context", () => {
  const s = clone();
  s.reply_caps = { "local-large": 100, nope: 4096, coder: 7168 };
  s.nodes[0].servers[0].models[0].context_length = 4096;
  const e = validate(s).filter((x) => x.startsWith("reply_caps"));
  assert.ok(e.includes("reply_caps.local-large must be a whole number of tokens, at least 256"));
  assert.ok(e.includes("reply_caps.nope: nope is not one of site.json's routes"));
  assert.ok(e.some((x) => /^reply_caps\.coder: 7168 tokens is not below machine-1\/ollama\/small-local's context_length, 4096/.test(x)), e.join("\n"));
});
