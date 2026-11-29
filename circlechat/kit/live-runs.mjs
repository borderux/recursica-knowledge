// A service's live model run, which a restart would cut short. A program that runs models, such as
// a review or an interview service, writes one marker file while a run is live, and removes the
// file when the run ends. A kit script that restarts a service (the gateway, RecursicaChat, the
// knowledge server, Kev's engine, Ollama, Colima or a job) checks the markers first, and refuses
// while any run is live (live_runs_check in kit/lib.sh).
//
// The markers' folder is /opt/recursica-runs, or RECURSICA_RUNS_DIR. A missing folder means no
// live run. Each marker is <service>.live, with the service's name from site.json, holding JSON:
//   { "service": "<name>", "pid": <number>, "startedAt": "<ISO time>", "what": "<one line>", "host": "<name>" }
// A marker whose process no longer runs is stale, and is ignored. A marker from another computer
// can't be checked by its process, so it counts as live.
//
// The check fails closed. A folder the account can't read stops the check. A <service>.live file
// that isn't a marker (a link, a large file, another kind of file, or text that isn't the JSON
// above) counts as a live run, named so a person can look at the file.
//
// RECURSICA_IGNORE_LIVE_RUNS=1 restarts anyway: the check lists the live runs and passes.
//
//   node live-runs.mjs check <what restarts>   exit 0: no live run, or the override; exit 1: a live run
//
// A marker is written by another account, so each one is read as data, and only the checked fields
// are printed, with control characters removed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const RUNS_DIR = "/opt/recursica-runs";
const SERVICE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_BYTES = 4096;
const MAX_WHAT = 160;

const shortHost = (h) => String(h ?? "").split(".")[0].toLowerCase();
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// True when the process runs. EPERM means the process runs as another account.
export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// One marker's checked fields, or null for text that isn't a marker of the named service.
export function parseMarker(service, text) {
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  if (!m || typeof m !== "object" || m.service !== service) return null;
  if (!Number.isInteger(m.pid) || m.pid <= 1) return null;
  const started = new Date(m.startedAt);
  if (typeof m.startedAt !== "string" || Number.isNaN(started.getTime())) return null;
  return { service, pid: m.pid, startedAt: started.toISOString(), what: clean(m.what, MAX_WHAT) || "a model run", host: clean(m.host, 64) };
}

// The text of one marker file, or null for a file that isn't a plain, small file.
function readMarker(file) {
  let fd;
  try {
    // O_NOFOLLOW refuses a link. O_NONBLOCK keeps a named pipe from holding the check.
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return fs.readFileSync(fd, "utf8");
  } catch (e) {
    // A marker removed between the listing and the read: the run ended.
    if (e.code === "ENOENT") return "";
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// The live runs in the folder, oldest first. A missing folder has none. A folder that can't be read
// throws, so the check stops.
export function liveRuns(dir = RUNS_DIR, { alive = pidAlive, host = os.hostname() } = {}) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) {
    if (e.code === "ENOENT") return [];
    throw new Error(`can't read ${dir} (${e.code ?? e.message}), so a live model run can't be ruled out`);
  }
  const runs = [];
  for (const name of names.sort()) {
    const service = name.endsWith(".live") ? name.slice(0, -".live".length) : "";
    if (!SERVICE.test(service)) continue;
    const text = readMarker(path.join(dir, name));
    if (text === "") continue;
    const m = text === null ? null : parseMarker(service, text);
    if (!m) {
      runs.push({ service, pid: 0, startedAt: "", what: `a marker that can't be read: ${path.join(dir, name)}`, host: "", checked: false });
      continue;
    }
    const here = !m.host || shortHost(m.host) === shortHost(host);
    if (here && !alive(m.pid)) continue;
    runs.push({ ...m, checked: here });
  }
  return runs.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

// The lines a script prints for the live runs. what: the script that would restart a service.
export function liveRunsMessage(runs, what, { ignore = false } = {}) {
  if (!runs.length) return "";
  const list = runs.map((r) => r.pid
    ? `  - ${r.service}: ${r.what}, since ${r.startedAt} (pid ${r.pid}${r.host ? ` on ${r.host}` : ""}${r.checked ? "" : ", not checked: another computer"})`
    : `  - ${r.service}: ${r.what}`);
  const count = runs.length === 1 ? "A model run is" : `${runs.length} model runs are`;
  if (ignore) return [`RECURSICA_IGNORE_LIVE_RUNS=1: ${what} goes on, though ${count.toLowerCase()} live:`, ...list].join("\n");
  return [
    `${count} live, so ${what} restarts nothing:`,
    ...list,
    "Wait for the run to end, or stop it, then run the command again.",
    `To restart anyway and cut the run short, run the command again with RECURSICA_IGNORE_LIVE_RUNS=1.`,
  ].join("\n");
}

// The check, with the folder and the override from env. ok: no live run, or the override. message:
// the lines to print, or "" when no run is live. A script in Node, such as cluster/root-steps.mjs,
// calls the check here instead of the command below.
//   what: the script that would restart a service
export function checkLiveRuns(what, env = process.env, opts = {}) {
  const ignore = env.RECURSICA_IGNORE_LIVE_RUNS === "1";
  let runs;
  try {
    runs = liveRuns(env.RECURSICA_RUNS_DIR || RUNS_DIR, opts);
  } catch (e) {
    return { ok: ignore, runs: [], message: `${what}: ${e.message}.${ignore ? " RECURSICA_IGNORE_LIVE_RUNS=1: going on." : " Fix the folder's access, or run the command again with RECURSICA_IGNORE_LIVE_RUNS=1."}` };
  }
  return { ok: !runs.length || ignore, runs, message: liveRunsMessage(runs, what, { ignore }) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [cmd, what = "this script"] = process.argv.slice(2);
  if (cmd !== "check") { console.error("usage: live-runs.mjs check <what restarts>"); process.exit(2); }
  const r = checkLiveRuns(what);
  if (r.message) console.error(r.message);
  process.exit(r.ok ? 0 : 1);
}
