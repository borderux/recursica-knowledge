// The digest pin: the config check's word on "digest", and the check against each Ollama server's
// /api/tags answer, with a stand-in for the server. No server is reached.
import { test } from "node:test";
import assert from "node:assert/strict";
import { digestErrors, digestMismatches } from "./ollama.mjs";
import { checkDigests, pinnedServers } from "./ollama-digests.mjs";

const A = "a".repeat(64), B = "b".repeat(64);
const ollama = { id: "ollama", kind: "ollama", port: 11434 };
const site = (models, node = {}) => ({ nodes: [{ name: "machine-1", control: true, address: "host.docker.internal", servers: [{ ...ollama, models }], ...node }] });

test("digestErrors: a model with no digest has nothing to check", () => {
  assert.deepEqual(digestErrors(ollama, { id: "m", model: "example-coder:2" }, "w"), []);
});

test("digestErrors: a digest must be sha256: and 64 hex digits", () => {
  assert.deepEqual(digestErrors(ollama, { id: "m", model: "example-coder:2", digest: `sha256:${A}` }, "w"), []);
  for (const bad of [A, `sha256:${A.slice(1)}`, `sha256:${A.toUpperCase()}`, 7]) {
    assert.match(digestErrors(ollama, { id: "m", model: "x", digest: bad }, "w").join("\n"), /digest must be "sha256:" and the model's 64 hex digits/, String(bad));
  }
});

test("digestErrors: a digest pins a model of an Ollama server only", () => {
  assert.match(digestErrors({ id: "mlx", kind: "mlx-lm" }, { id: "m", model: "x", digest: `sha256:${A}` }, "w").join(""), /and this server is mlx-lm/);
  assert.match(digestErrors(null, { id: "m", model: "x", digest: `sha256:${A}` }, "w").join(""), /list the model under an Ollama server/);
});

test("digestMismatches: a name with no tag is the tag latest; a missing model has have null", () => {
  const models = [
    { model: "example-large", digest: `sha256:${A}` },
    { model: "example-coder:2", digest: `sha256:${A}` },
    { model: "example-gone:1", digest: `sha256:${A}` },
    { model: "example-free:1" },
  ];
  const tags = [{ name: "example-large:latest", digest: A }, { name: "example-coder:2", digest: B }, { name: "example-free:1", digest: B }];
  assert.deepEqual(digestMismatches(models, tags), [
    { model: "example-coder:2", want: A, have: B },
    { model: "example-gone:1", want: A, have: null },
  ]);
});

test("pinnedServers: only Ollama servers with a pinned model; the control computer at 127.0.0.1, a helper at its address", () => {
  const s = {
    nodes: [
      { name: "machine-1", control: true, address: "host.docker.internal", servers: [{ ...ollama, models: [{ id: "c", model: "example-coder:2", digest: `sha256:${A}` }] }, { id: "mlx", kind: "mlx-lm", port: 8081, models: [{ id: "x", model: "y" }] }] },
      { name: "machine-2", address: "100.64.0.2", servers: [{ ...ollama, port: 11500, models: [{ id: "l", model: "example-large:1", digest: `sha256:${B}` }] }] },
      { name: "machine-3", address: "100.64.0.3", servers: [{ ...ollama, models: [{ id: "u", model: "example-free:1" }] }] },
    ],
  };
  assert.deepEqual(pinnedServers(s).map((x) => [x.where, x.url, x.models.length]), [
    ["machine-1/ollama", "http://127.0.0.1:11434/api/tags", 1],
    ["machine-2/ollama", "http://100.64.0.2:11500/api/tags", 1],
  ]);
});

test("checkDigests: every pin holds, and each pinned model gets a line", async () => {
  const r = await checkDigests(site([{ id: "c", model: "example-coder:2", digest: `sha256:${A}` }]), async () => ({ models: [{ name: "example-coder:2", digest: A }] }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.lines, ["machine-1/ollama: example-coder:2 is at its pinned digest sha256:aaaaaaaaaaaa."]);
});

test("checkDigests: other weights under the tag, or no model, stop the setup", async () => {
  const r = await checkDigests(site([{ id: "c", model: "example-coder:2", digest: `sha256:${A}` }, { id: "g", model: "example-gone:1", digest: `sha256:${A}` }]), async () => ({ models: [{ name: "example-coder:2", digest: B }] }));
  assert.equal(r.ok, false);
  assert.match(r.lines[0], new RegExp(`example-coder:2 is at sha256:${B}, and site.json pins sha256:${A}`));
  assert.match(r.lines[1], /example-gone:1 isn't on the server\. Pull it with: ollama pull example-gone:1/);
});

test("checkDigests: a server that doesn't answer stops the setup; a site.json with no pin asks nothing", async () => {
  const r = await checkDigests(site([{ id: "c", model: "example-coder:2", digest: `sha256:${A}` }]), async () => { throw new Error("connect ECONNREFUSED"); });
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /the server doesn't answer at http:\/\/127\.0\.0\.1:11434\/api\/tags \(connect ECONNREFUSED\)/);
  let asked = 0;
  const none = await checkDigests(site([{ id: "c", model: "example-coder:2" }]), async () => { asked++; return { models: [] }; });
  assert.deepEqual([none.ok, none.lines, asked], [true, [], 0]);
});
