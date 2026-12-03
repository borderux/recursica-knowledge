// A Kev engine: the service named kev-engine, or kev-engine-<name>, in a node's "services". The kit
// runs each engine from a copy of the Kev code that root owns, at one pinned commit, with model
// files whose SHA-256 site.json lists, and with no access to Hugging Face once the files are in the
// cache. The engine's "kev" block in site.json pins all three:
//
//   "kev": {
//     "code": { "repo": "https://github.com/example/kev", "commit": "<40 hex>" },
//     "model": "example/kev-small@<40 hex>",
//     "weights": {
//       "example/kev-small@<40 hex>": { "adapter_model.safetensors": "<64 hex>", "head.pt": "<64 hex>" },
//       "example/base@<40 hex>": { "model.safetensors": "<64 hex>" }
//     }
//   }
//
// The copy lives in /opt/recursica-kev/<commit>: the checkout in src/, the copy's own Python in
// python/ and the packages from the repo's uv.lock in venv/ (kit/kev-engine.sh builds the copy).
// The kit builds the engine's command: venv/bin/python -m kev.serve --run <model>, then the
// service's "args", such as "--port 8009 --host 127.0.0.1".
//
// Check a computer's model files without changing anything, as the account that runs the engine:
//
//   node circlechat/kit/kev-engine.mjs check <site.json> <node> [--service <name>] [--hf-home <folder>]
//
// The check prints one line for each file listed in "weights": ok, mismatch or missing. It exits 0
// when every file is ok, 3 when files are missing and none is wrong, and 1 for a wrong file.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// The same names as is_kev in setup-node.sh: kev-engine, and every name that starts kev-engine-.
export const KEV_ENGINE = /^kev-engine(-[a-z0-9-]*)?$/;
export const isKevEngine = (name) => KEV_ENGINE.test(String(name ?? ""));
// The folder that holds each copy of the Kev code, one folder per commit.
export const KEV_CODE_ROOT = "/opt/recursica-kev";
// A Kev engine's settings. "dir" and "command" are not among them: the kit picks the folder and
// builds the command.
export const KEV_ENGINE_SETTINGS = ["name", "kev", "args", "env", "secret_env"];
// The settings the kit gives each engine. A service's "env" may not set them.
export const KIT_ENV = ["HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_CACHE"];
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const REPO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const GIT_URL = /^https:\/\/[A-Za-z0-9.-]+(\/[A-Za-z0-9._-]+)+$/;
// A file in a model's snapshot: a relative path, with no ".." part.
const FILE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
// The engine's other arguments: words of plain characters only, since the command runs in a shell.
const ARGS = /^[A-Za-z0-9 ._:=/,+-]*$/;

// "org/name@<40 hex>" as { repo, revision }, or null. A revision is a full commit id, never a
// branch or a tag.
export function parseRef(ref) {
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(String(ref ?? ""));
  if (!m || !REPO_ID.test(m[1]) || !HEX40.test(m[2]) || m[1].split("/").includes("..")) return null;
  return { repo: m[1], revision: m[2] };
}

// The port in args: the number after --port.
const argsPort = (args) => /(?:^|\s)--port(?:=|\s+)(\d+)(?:\s|$)/.exec(String(args ?? ""))?.[1];

// The config check's problems with one Kev engine, each one line.
//   n: the node; s: the service
export function kevEngineErrors(n, s) {
  const at = `node ${n?.name}/${s?.name}`;
  const errs = [];
  if (s.dir !== undefined) errs.push(`${at}: dir is not a setting of a Kev engine. The kit runs the engine from a copy of the Kev code that root owns, ${KEV_CODE_ROOT}/<commit>. Remove dir`);
  if (s.command !== undefined) errs.push(`${at}: command is not a setting of a Kev engine. The kit builds the command from the kev block. Put the engine's other arguments in args, such as "--port 8009 --host 127.0.0.1"`);
  for (const k of Object.keys(s)) if (!KEV_ENGINE_SETTINGS.includes(k) && !["dir", "command"].includes(k)) errs.push(`${at}.${k} is not a setting of a Kev engine: ${KEV_ENGINE_SETTINGS.join(", ")}`);
  const k = s.kev;
  if (!k || typeof k !== "object" || Array.isArray(k)) {
    errs.push(`${at}: a Kev engine needs a kev block: code (repo and commit), model and weights (tools/kev/ENGINE.md)`);
  } else {
    for (const key of Object.keys(k)) if (!["code", "model", "weights"].includes(key)) errs.push(`${at}.kev.${key} is not a setting: code, model and weights`);
    const c = k.code;
    if (!c || typeof c !== "object" || Array.isArray(c)) errs.push(`${at}.kev.code must be an object: repo and commit`);
    else {
      for (const key of Object.keys(c)) if (!["repo", "commit"].includes(key)) errs.push(`${at}.kev.code.${key} is not a setting: repo and commit`);
      if (typeof c.repo !== "string" || !GIT_URL.test(c.repo) || c.repo.split("/").includes("..")) errs.push(`${at}.kev.code.repo must be the Kev code's https address, such as https://github.com/example/kev`);
      if (typeof c.commit !== "string" || !HEX40.test(c.commit)) errs.push(`${at}.kev.code.commit must be a full commit id: 40 lowercase hex characters, never a branch or a tag`);
    }
    const w = k.weights;
    const refs = w && typeof w === "object" && !Array.isArray(w) ? Object.keys(w) : null;
    if (!refs) errs.push(`${at}.kev.weights must be an object: each model as org/name@<commit>, with the SHA-256 of each file`);
    else {
      for (const ref of refs) {
        if (!parseRef(ref)) { errs.push(`${at}.kev.weights: "${ref}" must be org/name@<commit>, with a full commit id of 40 lowercase hex characters`); continue; }
        const files = w[ref];
        if (!files || typeof files !== "object" || Array.isArray(files) || !Object.keys(files).length) { errs.push(`${at}.kev.weights["${ref}"] must list at least one file, with the file's SHA-256`); continue; }
        for (const [file, sha] of Object.entries(files)) {
          if (!FILE.test(file) || file.split("/").includes("..")) errs.push(`${at}.kev.weights["${ref}"]: "${file}" must be a file in the model's snapshot, such as model.safetensors`);
          if (typeof sha !== "string" || !HEX64.test(sha)) errs.push(`${at}.kev.weights["${ref}"]["${file}"] must be the file's SHA-256: 64 lowercase hex characters`);
        }
      }
      if (refs.length < 2) errs.push(`${at}.kev.weights must list the engine's model and the base model the engine's model is built on`);
    }
    if (typeof k.model !== "string" || !parseRef(k.model)) errs.push(`${at}.kev.model must be org/name@<commit>, with a full commit id of 40 lowercase hex characters`);
    else if (refs && !refs.includes(k.model)) errs.push(`${at}.kev.model "${k.model}" must be one of kev.weights, with the SHA-256 of each of its files`);
  }
  if (s.args !== undefined && (typeof s.args !== "string" || !ARGS.test(s.args))) errs.push(`${at}.args must be one line of plain arguments, such as "--port 8009 --host 127.0.0.1"`);
  else if (/(?:^|\s)--run(?:=|\s|$)/.test(s.args ?? "")) errs.push(`${at}.args: the kit adds --run from kev.model. Remove --run`);
  else if (!argsPort(s.args)) errs.push(`${at}.args must name the engine's port, such as "--port 8009"`);
  else if (s.name === "kev-engine" && Number.isInteger(n?.kev?.port) && Number(argsPort(s.args)) !== n.kev.port) errs.push(`${at}.args: --port ${argsPort(s.args)} is not the node's kev.port, ${n.kev.port}`);
  const env = s.env ?? {};
  if (typeof env !== "object" || Array.isArray(env)) errs.push(`${at}.env must be an object`);
  else {
    for (const key of KIT_ENV) if (env[key] !== undefined) errs.push(`${at}.env.${key}: the kit sets ${key} for each Kev engine. Remove it`);
    if (env.HF_HOME !== undefined && !/^\/[A-Za-z0-9._/-]+$/.test(String(env.HF_HOME))) errs.push(`${at}.env.HF_HOME must be the full path of the engine account's Hugging Face folder`);
  }
  return errs;
}

// The folder of a Kev engine's copy of the Kev code.
export const codeFolder = (s, root = KEV_CODE_ROOT) => `${root}/${s.kev.code.commit}`;
// The Hugging Face folder of the account that runs the engine: the service's HF_HOME, or the
// account's ~/.cache/huggingface. The cache is the folder's hub/.
export const hfHome = (s, home) => s.env?.HF_HOME ?? `${String(home).replace(/\/+$/, "")}/.cache/huggingface`;

// The unit of a Kev engine: the copy's checkout as the working folder, the settings the engine
// reads, and the command, with the copy's own Python. The engine reads the model files from the
// cache only: HF_HUB_OFFLINE=1, and TRANSFORMERS_OFFLINE=1 for a library that reads the older name.
//   home: the home folder of the account that runs the engine; root: KEV_CODE_ROOT, or another
//   folder in the tests
export function engineUnit(s, { home, root = KEV_CODE_ROOT } = {}) {
  const dir = codeFolder(s, root);
  const hf = hfHome(s, home);
  const { HF_HOME, ...own } = s.env ?? {};
  const env = { ...own, HF_HOME: hf, HF_HUB_CACHE: `${hf}/hub`, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" };
  const args = String(s.args ?? "").trim();
  return { dir: `${dir}/src`, env, command: `${dir}/venv/bin/python -m kev.serve --run ${s.kev.model}${args ? ` ${args}` : ""}` };
}

// The file Hugging Face's cache holds for one file of one model at one revision. The file is a link
// into the cache's blobs/ folder.
export function snapshotFile(hub, ref, file) {
  const { repo, revision } = parseRef(ref);
  return path.join(hub, `models--${repo.replace("/", "--")}`, "snapshots", revision, file);
}

async function sha256(file) {
  const h = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 << 20 })) h.update(chunk);
  return h.digest("hex");
}

// Each listed file, in the order of "weights": { ref, file, expected, found, status }. found is the
// file's SHA-256, or null for a missing file. status is ok, mismatch or missing. The check follows
// the link to the blob, and reads the files only.
export async function checkWeights(weights, hub) {
  const out = [];
  for (const [ref, files] of Object.entries(weights ?? {})) {
    for (const [file, expected] of Object.entries(files ?? {})) {
      const p = snapshotFile(hub, ref, file);
      let found = null;
      try { if (fs.statSync(p).isFile()) found = await sha256(p); } catch { found = null; }
      out.push({ ref, file, expected, found, status: found === null ? "missing" : found === expected ? "ok" : "mismatch" });
    }
  }
  return out;
}

// One line for one file.
export const weightLine = (r) => `${r.status.padEnd(8)} ${r.ref} ${r.file}${r.status === "ok" ? "" : `: expected ${r.expected}, found ${r.found ?? "missing"}`}`;
// The exit status for a check: 0 every file ok, 3 files missing and none wrong, 1 a wrong file.
export const checkStatus = (rows) => (rows.some((r) => r.status === "mismatch") ? 1 : rows.some((r) => r.status === "missing") ? 3 : 0);

// The Kev engines of one node: from a site.json and the node's name, or from a node's rendered
// services file (services/<node>.json), which needs no name.
export function kevEngines(json, node) {
  const services = Array.isArray(json?.nodes) ? (json.nodes.find((n) => n?.name === node)?.services ?? null) : json?.services;
  if (!Array.isArray(services)) return null;
  return services.filter((s) => isKevEngine(s?.name));
}

function main(argv) {
  const [cmd, file, ...rest] = argv;
  const opt = (name) => { const i = rest.indexOf(name); if (i < 0) return undefined; const v = rest[i + 1]; rest.splice(i, 2); return v; };
  const flag = (name) => { const i = rest.indexOf(name); if (i < 0) return false; rest.splice(i, 1); return true; };
  const usage = () => { console.error("usage: kev-engine.mjs check <site.json or services/<node>.json> [<node>] [--service <name>] [--hf-home <folder>] [--problems]\n       kev-engine.mjs info <services/<node>.json> <service>"); return 2; };
  if (!file || !["check", "info"].includes(cmd)) return usage();
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const home = process.env.HOME ?? "";
  if (cmd === "info") {
    // For setup-node.sh: repo, commit, the Hugging Face folder and the models, tab-separated.
    const s = (kevEngines(json) ?? []).find((v) => v.name === rest[0]);
    if (!s?.kev?.code) { console.error(`kev-engine.mjs: no Kev engine "${rest[0]}" with a kev block in ${file}`); return 2; }
    console.log([s.kev.code.repo, s.kev.code.commit, hfHome(s, home), Object.keys(s.kev.weights).join(" ")].join("\t"));
    return 0;
  }
  const service = opt("--service"), hfFolder = opt("--hf-home"), problems = flag("--problems");
  const engines = (kevEngines(json, rest[0]) ?? []).filter((s) => !service || s.name === service);
  if (!engines.length) { console.error(`kev-engine.mjs: no Kev engine${service ? ` "${service}"` : ""}${rest[0] ? ` on node ${rest[0]}` : ""} in ${file}`); return 2; }
  // A rendered services file holds no node settings, so the check of the node's kev.port is left out.
  const node = (Array.isArray(json.nodes) ? json.nodes.find((n) => n?.name === rest[0]) : null) ?? { name: rest[0] ?? "this node" };
  return (async () => {
    let status = 0;
    for (const s of engines) {
      const errs = kevEngineErrors(node, s);
      if (errs.length) { for (const e of errs) console.log(`${s.name}: ${e}`); status = Math.max(status, 1); continue; }
      const hub = `${hfFolder ?? hfHome(s, home)}/hub`;
      const rows = await checkWeights(s.kev.weights, hub);
      if (!problems) console.log(`${s.name}: the model files in ${hub}`);
      for (const r of rows) if (!problems || r.status !== "ok") console.log(`${problems ? `${s.name}: ` : "  "}${weightLine(r)}`);
      const st = checkStatus(rows);
      status = status === 1 || st === 1 ? 1 : Math.max(status, st);
    }
    return status;
  })();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main(process.argv.slice(2));
