// A Kev engine's unit and the check of its model files (kit/kev-engine.mjs), with a stand-in
// Hugging Face cache in a temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { KEV_CODE_ROOT, checkStatus, checkWeights, engineUnit, isKevEngine, kevEngines, parseRef, snapshotFile, weightLine } from "./kev-engine.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const REV = "1".repeat(40), BASE_REV = "2".repeat(40), COMMIT = "a".repeat(40);
const MODEL = `example/kev-small@${REV}`, BASE = `example/base@${BASE_REV}`;
const engine = (extra = {}) => ({
  name: "kev-engine",
  kev: {
    code: { repo: "https://github.com/example/kev", commit: COMMIT },
    model: MODEL,
    weights: { [MODEL]: { "head.pt": sha("head"), "adapter_model.safetensors": sha("adapter") }, [BASE]: { "model.safetensors": sha("base") } },
  },
  args: "--port 8009 --host 127.0.0.1",
  env: { KEV_FUSED: "0" },
  secret_env: ["KEV_API_KEY"],
  ...extra,
});

// A cache as huggingface_hub writes one: each snapshot file is a link into blobs/.
function cache(files) {
  const hf = fs.mkdtempSync(path.join(os.tmpdir(), "kev-hf-"));
  const hub = path.join(hf, "hub");
  for (const [ref, file, text] of files) {
    const { repo } = parseRef(ref);
    const blob = path.join(hub, `models--${repo.replace("/", "--")}`, "blobs", sha(text));
    fs.mkdirSync(path.dirname(blob), { recursive: true });
    fs.writeFileSync(blob, text);
    const snap = snapshotFile(hub, ref, file);
    fs.mkdirSync(path.dirname(snap), { recursive: true });
    fs.symlinkSync(path.relative(path.dirname(snap), blob), snap);
  }
  return { hf, hub };
}
const full = () => cache([[MODEL, "head.pt", "head"], [MODEL, "adapter_model.safetensors", "adapter"], [BASE, "model.safetensors", "base"]]);

test("a Kev engine is kev-engine or kev-engine-<name>", () => {
  for (const n of ["kev-engine", "kev-engine-second", "kev-engine-b2"]) assert.ok(isKevEngine(n), n);
  for (const n of ["kev-engines", "kev", "mlx-large", "example-kev-engine", undefined]) assert.ok(!isKevEngine(n), String(n));
});

test("a revision is a full commit id, never a branch or a tag", () => {
  assert.deepEqual(parseRef(MODEL), { repo: "example/kev-small", revision: REV });
  for (const r of ["example/kev-small", "example/kev-small@main", "example/kev-small@v1.0", `example/kev-small@${"A".repeat(40)}`, `kev-small@${REV}`, `../x@${REV}`]) assert.equal(parseRef(r), null, r);
});

test("the unit runs the copy's own Python from the copy's checkout, offline, with the account's Hugging Face folder", () => {
  const u = engineUnit(engine(), { home: "/home/person-a" });
  assert.equal(KEV_CODE_ROOT, "/opt/recursica-kev");
  assert.equal(u.dir, `/opt/recursica-kev/${COMMIT}/src`);
  assert.equal(u.command, `/opt/recursica-kev/${COMMIT}/venv/bin/python -m kev.serve --run ${MODEL} --port 8009 --host 127.0.0.1`);
  assert.doesNotMatch(u.command, /\buv\b/, "no uv at run time");
  assert.deepEqual(u.env, { KEV_FUSED: "0", HF_HOME: "/home/person-a/.cache/huggingface", HF_HUB_CACHE: "/home/person-a/.cache/huggingface/hub", HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" });
  const own = engineUnit(engine({ env: { HF_HOME: "/srv/hf" } }), { home: "/home/person-a", root: "/tmp/kev-copies" });
  assert.equal(own.dir, `/tmp/kev-copies/${COMMIT}/src`);
  assert.equal(own.env.HF_HUB_CACHE, "/srv/hf/hub");
});

test("the check hashes each listed file through the cache's link, and names each missing or wrong file", async () => {
  const { hub } = full();
  let rows = await checkWeights(engine().kev.weights, hub);
  assert.deepEqual(rows.map((r) => [r.ref, r.file, r.status]), [[MODEL, "head.pt", "ok"], [MODEL, "adapter_model.safetensors", "ok"], [BASE, "model.safetensors", "ok"]]);
  assert.equal(checkStatus(rows), 0);
  fs.rmSync(snapshotFile(hub, BASE, "model.safetensors"));
  rows = await checkWeights(engine().kev.weights, hub);
  assert.equal(checkStatus(rows), 3, "missing files only");
  assert.equal(weightLine(rows[2]), `missing  ${BASE} model.safetensors: expected ${sha("base")}, found missing`);
  fs.writeFileSync(fs.realpathSync(snapshotFile(hub, MODEL, "head.pt")), "changed");
  rows = await checkWeights(engine().kev.weights, hub);
  assert.equal(checkStatus(rows), 1, "a wrong file");
  assert.equal(weightLine(rows[0]), `mismatch ${MODEL} head.pt: expected ${sha("head")}, found ${sha("changed")}`);
});

test("kev-engine.mjs check reads a site.json or a rendered services file, changes nothing, and exits 0, 3 or 1", () => {
  const { hf, hub } = full();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kev-check-"));
  const site = { nodes: [{ name: "machine-1", kev: { port: 8009 }, services: [engine({ env: { HF_HOME: hf } }), { name: "other", command: "x", dir: "/" }] }] };
  fs.writeFileSync(path.join(dir, "site.json"), JSON.stringify(site));
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify({ os: "linux", services: site.nodes[0].services }));
  const run = (...args) => spawnSync(process.execPath, [path.join(here, "kev-engine.mjs"), "check", ...args], { encoding: "utf8", env: { ...process.env, HOME: dir } });
  const before = fs.readdirSync(hub, { recursive: true }).sort();
  let r = run(path.join(dir, "site.json"), "machine-1");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`^ {2}ok {7}${MODEL} head\\.pt$`, "m"));
  assert.equal(r.stdout.match(/^ {2}ok /gm).length, 3);
  assert.equal(run(path.join(dir, "spec.json"), "--service", "kev-engine").status, 0);
  assert.equal(run(path.join(dir, "site.json"), "machine-9").status, 2, "no such node");
  fs.rmSync(snapshotFile(hub, BASE, "model.safetensors"));
  r = run(path.join(dir, "spec.json"), "--problems");
  assert.equal(r.status, 3);
  assert.equal(r.stdout, `kev-engine: missing  ${BASE} model.safetensors: expected ${sha("base")}, found missing\n`, "only the problems");
  fs.writeFileSync(fs.realpathSync(snapshotFile(hub, MODEL, "adapter_model.safetensors")), "changed");
  r = run(path.join(dir, "site.json"), "machine-1");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^ {2}mismatch example\/kev-small@1{40} adapter_model\.safetensors: expected [0-9a-f]{64}, found [0-9a-f]{64}$/m);
  // --hf-home checks another folder.
  const other = full();
  assert.equal(run(path.join(dir, "site.json"), "machine-1", "--hf-home", other.hf).status, 0);
  assert.deepEqual(fs.readdirSync(hub, { recursive: true }).sort(), before.filter((f) => !f.endsWith(`${BASE_REV}/model.safetensors`)), "the check wrote nothing");
});

test("kevEngines lists a node's Kev engines from site.json or a services file", () => {
  const site = { nodes: [{ name: "machine-1", services: [engine(), { name: "mlx-large" }] }] };
  assert.deepEqual(kevEngines(site, "machine-1").map((s) => s.name), ["kev-engine"]);
  assert.equal(kevEngines(site, "machine-2"), null);
  assert.deepEqual(kevEngines({ services: [engine({ name: "kev-engine-b" })] }).map((s) => s.name), ["kev-engine-b"]);
});
