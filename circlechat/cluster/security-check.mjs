#!/usr/bin/env node
// The nightly security check, on the control Mac. A root job runs it each day at 05:30, from root's
// copy of the kit (install-cluster.sh, unit cluster-security-check). The check reads and compares,
// and fixes nothing. It runs eight checks:
//
//   1. Root's PATH and jobs: each folder on root's PATH in /etc/agent-cluster.conf, and each folder
//      above it, is root's, with no group or other write and no link. No LaunchDaemon that runs as
//      root names Homebrew's folder in its program, its arguments or its PATH. Each job in
//      REQUIRED_JOBS, such as the hourly gateway health check, has its LaunchDaemon, runs as root, and
//      recorded a run within its interval plus 3 hours (kit/job-status.mjs), so a job that is gone or
//      stopped running fails the check.
//   2. Root's tools: each tool in /opt/recursica-tools matches its pins in kit/root-tools.mjs, the
//      archive's hash and the installed program's hash, and every entry there is root:wheel with no
//      group or other write.
//   3. The firewall: pf is on, the main rules use the agentguard anchor, the anchor holds exactly
//      the rules of /var/lib/agent-cluster/pf-base.conf, and /etc/pf.conf matches the accepted
//      baseline and still loads the anchor.
//   4. Sealed checks: cluster/sealed-check.mjs passes for each /opt/*-environment/sealed-check.conf.
//   5. Tailscale serve: what tailscale serve serves, read by root with root's own Tailscale command
//      (kit/tailscale-mac.sh), matches security.serve in the cluster's site.json, or a Service an
//      environment declares for itself in its root-owned /opt/<env>-environment/environment.env, on
//      the port that file names. Funnel is off.
//   6. Ollama and RustDesk: the control computer's Ollama server has cloud off, no RustDesk settings
//      file turns direct IP access on, and nothing listens on RustDesk's direct ports, 21118-21120.
//   7. The owner's home and sudoers: no entry in the owner's home, 4 levels deep, is root's,
//      /etc/sudoers and each file in /etc/sudoers.d match the accepted baseline, and sudo sets a
//      secure_path whose folders, and each folder above them, are root's with no group or other
//      write (install-cluster.sh writes it).
//   8. Root's copies: the kit's, the harness's, Kev's, Ollama's and Node's folders in /opt are
//      root's, with no group or other write, and each copy's commit is on its repo's main.
//
// Each check returns { name, covered, failures, log }: covered counts the items the check looked at,
// each failure is one short line for Slack, and the log lines go to root's job log only. A check
// that covered nothing fails. A command that fails or runs out of time fails its check, and the run
// goes on. Every command runs with a time limit.
//
// The run posts one message in the cluster's channel, the way the update job posts, and records the
// job's status for the morning summary (kit/job-status.mjs, cluster/daily-summary.mjs). A Slack line
// names a system path, a count, a port or a commit, never a file's contents or a secret. A path in
// the owner's home never reaches Slack: a folder name there could name a client.
//
//   node security-check.mjs                   the nightly run, as root. Exits 0 when every check
//                                             passes, 1 otherwise, and 2 when not run as root.
//   sudo node security-check.mjs --accept sudoers|pf-conf
//                                             a person accepts the current sudoers files or
//                                             /etc/pf.conf: the run prints what changed, as file
//                                             names and hash prefixes, and records the new hashes
//                                             in /var/lib/agent-cluster/security-baseline.json.
//                                             The nightly run never writes the baseline.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATUS_DIR, writeStatus } from "../kit/job-status.mjs";
import { isMain } from "../kit/main-module.mjs";
import { ollamaService, serveListErrors } from "../kit/render.mjs";
import { ROOT_TOOLS, ROOT_TOOLS_BIN, ROOT_TOOLS_DIR, treeHash } from "../kit/root-tools.mjs";
import { isSettingPath, siteFile } from "../kit/stack-paths.mjs";
import { directAccessPorts } from "../rustdesk/rustdesk.mjs";
import { realVerify } from "./kit-export.mjs";
import { kitRepo as readKitRepo } from "./kit-repo.mjs";
import { HOMEBREW_BIN, ownerPath } from "./owner-path.mjs";
import { normalizePfRules, ruleDiff } from "./firewall/pf-rules.mjs";
import { pfAnchorUsed, pfLockdownLoaded } from "./platform.mjs";

export const CONF = "/etc/agent-cluster.conf";
export const BASELINE = "/var/lib/agent-cluster/security-baseline.json";
export const DAEMONS = "/Library/LaunchDaemons";
// Homebrew's folder, from the owner's PATH (owner-path.mjs).
export const HOMEBREW = path.dirname(HOMEBREW_BIN);
export const PF_BASE = "/var/lib/agent-cluster/pf-base.conf";
export const PF_MAIN_SH = "/var/lib/agent-cluster/pf-main.sh";
export const PF_CONF = "/etc/pf.conf";
export const SUDOERS = "/etc/sudoers";
export const SUDOERS_D = "/etc/sudoers.d";
// RustDesk's settings on a Mac: the owner's, and the copy RustDesk's service keeps in root's home.
export const RUSTDESK_TOML = "Library/Preferences/com.carriez.RustDesk/RustDesk2.toml";
export const ROOT_RUSTDESK = `/var/root/${RUSTDESK_TOML}`;
export const RUSTDESK_PORTS = "21118-21120";
// The harness's build account and its mirror of the harness repo, from the harness repo's own
// deploy/build-account.sh and deploy/root-copy.sh. The check reads the mirror and fetches nothing.
export const BUILD_ACCOUNT = "_recursicabuild";
export const HARNESS_MIRROR = "/opt/recursica-build/mirrors/recursica-harness.git";
// The script's path in root's copy, for the line that says how to accept a baseline.
export const SCRIPT = "/opt/recursica-kit/current/circlechat/cluster/security-check.mjs";
// What --accept records.
export const ACCEPT = ["sudoers", "pf-conf"];

const PLUTIL = "/usr/bin/plutil", PFCTL = "/sbin/pfctl", BASH = "/bin/bash", SUDO = "/usr/bin/sudo", ENV = "/usr/bin/env";
const CAT = "/bin/cat", LSOF = "/usr/sbin/lsof", FIND = "/usr/bin/find", GIT = "/usr/bin/git";
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const FULL_ID = /^[0-9a-f]{40}$/;
const MINUTE = 60_000;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const short = (hex) => String(hex ?? "").slice(0, 12);
const result = (name) => ({ name, covered: 0, failures: [], log: [] });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const trimEnd = (t) => String(t).replace(/\n+$/, "");

/** Why a command failed, or null when it ran and exited 0. */
export const failed = (r) => (r.error ? r.error : r.status !== 0 ? `exit ${r.status}` : null);

/** Each path, capped for Slack: the first few lines, then one line with the count of the rest. */
export function capped(lines, keep = 3) {
  if (lines.length <= keep) return lines;
  return [...lines.slice(0, keep), `and ${lines.length - keep} more; the list is in root's log`];
}

// The real system: every effect the checks have, for the tests to replace.
export function realSystem() {
  return {
    fs,
    // A command's exit code and output, never a throw. A command that runs out of time is stopped,
    // and error says so.
    run: (cmd, args, opts = {}) => {
      const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 << 20, timeout: 2 * MINUTE, cwd: "/", env: { PATH: SYSTEM_PATH, HOME: "/var/root" }, ...opts });
      const error = r.error ? (r.error.code === "ETIMEDOUT" ? "ran out of time" : r.error.message) : r.signal ? `was stopped (${r.signal})` : null;
      return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error };
    },
    fetch: (url, opts) => fetch(url, opts),
    verify: realVerify,
    kitRepo: () => readKitRepo(),
    arch: process.arch,
    node: process.execPath,
    here: path.dirname(fileURLToPath(import.meta.url)),
  };
}

/**
 * The cluster's settings, read only from a plain file that only root can change, as
 * kit/cluster-owner.sh reads the file: { values, counts } or { problem }. The file must name the
 * owner once, an account other than root, and the owner's home folder as a full path.
 */
export function readConf(fsx, file = CONF) {
  let st;
  try { st = fsx.lstatSync(file); } catch { return { problem: `${file} is missing` }; }
  if (!st.isFile()) return { problem: `${file} is not a plain file` };
  if (st.uid !== 0 || (st.mode & 0o022) !== 0) return { problem: `${file} is not root's alone` };
  const values = {}, counts = {};
  for (const line of String(fsx.readFileSync(file, "utf8")).split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (!m) continue;
    counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    values[m[1]] = m[2];
  }
  if (counts.OWNER !== 1) return { problem: `${file} must name the cluster's owner in one OWNER= line` };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(values.OWNER) || values.OWNER === "root") return { problem: `${file} names no account as the cluster's owner, or names root` };
  if (counts.OWNER_HOME !== 1 || !path.isAbsolute(values.OWNER_HOME) || values.OWNER_HOME.split("/").includes("..")) return { problem: `${file} must name the owner's home folder in one OWNER_HOME= line, as a full path` };
  return { values, counts };
}

/** The cluster's site.json, from the owner's stack folder: { value } or { problem }. */
// The cluster's own site.json: SITE_FILE in the conf when set (kit/stack-paths.mjs), else the owner's.
export function readSite(fsx, conf, file = conf.values ? (isSettingPath(conf.values.SITE_FILE) ? conf.values.SITE_FILE : siteFile(conf.values.OWNER_HOME)) : null) {
  if (!file) return { problem: "the cluster's settings can't be trusted, so site.json can't be found" };
  try { return { value: JSON.parse(fsx.readFileSync(file, "utf8")) }; } catch { return { problem: `${file} could not be read as JSON` }; }
}

/** The accepted baseline: { values }, { values: null } before any --accept, or { problem }. */
export function readBaseline(fsx, file = BASELINE, owner = { uid: 0 }) {
  let st;
  try { st = fsx.lstatSync(file); } catch { return { values: null }; }
  if (!st.isFile() || st.uid !== owner.uid || (st.mode & 0o077) !== 0) return { problem: `${file} is not a plain file only root can read and change` };
  try { return { values: JSON.parse(fsx.readFileSync(file, "utf8")) }; } catch { return { problem: `${file} could not be read as JSON` }; }
}

const noBaseline = (node, which) => `no accepted baseline: run sudo ${node} ${SCRIPT} --accept ${which}`;

/**
 * The problems with a path and each folder above it, up to /, as lstat sees each one: a link, an
 * entry that isn't root's, or one its group or other accounts can write. With gid, an entry
 * outside group wheel (gid 0) is a problem too.
 */
export function chainProblems(p, fsx, { gid = false } = {}) {
  const out = [];
  for (let d = path.resolve(p); ; d = path.dirname(d)) {
    let st;
    try { st = fsx.lstatSync(d); } catch { out.push(`${d} is missing`); return out; }
    if (st.isSymbolicLink()) out.push(`${d} is a link`);
    else out.push(...entryProblems(d, st, { gid, groupWrite: true }));
    if (d === path.dirname(d)) break;
  }
  return out;
}

function entryProblems(f, st, { gid = false, groupWrite = true } = {}) {
  const out = [];
  if (st.uid !== 0) out.push(`${f} is not root's`);
  if (gid && st.gid !== 0) out.push(`${f} is not in group wheel`);
  // A link's own mode means nothing: the link's folder and its target are checked.
  if (!st.isSymbolicLink() && (st.mode & (groupWrite ? 0o022 : 0o002)) !== 0) out.push(`${f} can be changed by ${st.mode & 0o002 ? "any account" : "its group"}`);
  return out;
}

/**
 * Every entry inside a folder, depth first, never through a link: { count, problems }. Each entry
 * must be root's with no group or other write, and with gid in group wheel too.
 */
export function treeOwnership(dir, fsx, { gid = false } = {}) {
  let count = 0;
  const problems = [];
  const walk = (d) => {
    let names;
    try { names = fsx.readdirSync(d); } catch { problems.push(`${d} could not be read`); return; }
    for (const n of names) {
      const f = path.join(d, n);
      let st;
      try { st = fsx.lstatSync(f); } catch { problems.push(`${f} could not be read`); continue; }
      count++;
      problems.push(...entryProblems(f, st, { gid }));
      if (st.isDirectory()) walk(f);
    }
  };
  walk(dir);
  return { count, problems };
}

// --- 1. Root's PATH and root's jobs ------------------------------------------------------------

// The root jobs the control Mac must have. Each job's LaunchDaemon must be there and run as root, and
// the job's last recorded run (STATUS_DIR/<job>.json) must be at most every + REQUIRED_GRACE old.
export const REQUIRED_JOBS = [
  { label: "io.recursica.cluster-gateway-health", job: "gateway-health", name: "the gateway health check", every: 60 * MINUTE },
];
export const REQUIRED_GRACE = 3 * 60 * MINUTE;

/** The required jobs' failures: a missing LaunchDaemon, one not run as root, and a run too old or never recorded. */
export function requiredJobProblems({ sys, jobs, required = REQUIRED_JOBS, statusDir = STATUS_DIR, now = Date.now() }) {
  const out = [];
  for (const j of required) {
    const f = path.join(DAEMONS, `${j.label}.plist`);
    if (!jobs.has(f)) { out.push(`${j.name}'s job is missing: no ${f}`); continue; }
    const job = jobs.get(f);
    if (job === null) continue; // an unreadable job already fails
    if (job.UserName !== undefined && job.UserName !== "root") { out.push(`${f} does not run as root`); continue; }
    let st = null;
    try { st = JSON.parse(String(sys.fs.readFileSync(path.join(statusDir, `${j.job}.json`), "utf8"))); } catch {}
    if (!st || !Number.isFinite(st.at)) out.push(`${j.name} has recorded no run in ${statusDir}`);
    else if (now - st.at > j.every + REQUIRED_GRACE) out.push(`${j.name} last recorded a run ${Math.floor((now - st.at) / (60 * MINUTE))} hours ago, at ${new Date(st.at).toISOString()}`);
  }
  return out;
}

/** Which of a LaunchDaemon's settings name Homebrew's folder: the program, an argument, the PATH. */
export function homebrewIn(job) {
  const hits = [];
  const has = (v) => typeof v === "string" && v.includes(HOMEBREW);
  if (has(job.Program)) hits.push("its program");
  if (Array.isArray(job.ProgramArguments) && job.ProgramArguments.some(has)) hits.push("an argument");
  if (has(job.EnvironmentVariables?.PATH)) hits.push("its PATH");
  return hits;
}

export function checkRootPath({ sys, conf, now }) {
  const r = result("Root's PATH and jobs");
  if (conf.problem) r.failures.push(conf.problem);
  else if (conf.counts.PATH !== 1) r.failures.push(`${CONF} must hold one PATH= line, not ${conf.counts.PATH ?? 0}`);
  else {
    for (const d of conf.values.PATH.split(":")) {
      r.covered++;
      if (!path.isAbsolute(d)) { r.failures.push(`root's PATH holds a folder that is not a full path`); continue; }
      for (const p of chainProblems(d, sys.fs)) r.failures.push(`root's PATH: ${p}`);
    }
  }
  let names = [];
  try { names = sys.fs.readdirSync(DAEMONS).filter((n) => n.endsWith(".plist")).sort(); } catch { r.failures.push(`${DAEMONS} could not be read`); }
  // Each job read, by file, for the required jobs below: null for one that couldn't be read.
  const jobs = new Map();
  for (const n of names) {
    const f = path.join(DAEMONS, n);
    const out = sys.run(PLUTIL, ["-convert", "json", "-o", "-", f], { timeout: 30_000 });
    let job = null;
    if (!failed(out)) { try { job = JSON.parse(out.stdout); } catch {} }
    jobs.set(f, job && typeof job === "object" ? job : null);
    if (!job || typeof job !== "object") { r.failures.push(`${f} could not be read`); continue; }
    // A job with no UserName runs as root.
    if (job.UserName !== undefined && job.UserName !== "root") continue;
    r.covered++;
    const hits = homebrewIn(job);
    if (hits.length) r.failures.push(`${f} runs as root with Homebrew's folder in ${hits.join(" and ")}`);
  }
  if (names.length || !r.failures.includes(`${DAEMONS} could not be read`)) {
    r.covered += REQUIRED_JOBS.length;
    r.failures.push(...requiredJobProblems({ sys, jobs, now: now ?? Date.now() }));
  }
  return r;
}

// --- 2. Root's tools ---------------------------------------------------------------------------

/** The pins' name for this computer's chip: arm64, or amd64 for an Intel Mac. */
export const pinArch = (arch) => ({ arm64: "arm64", x64: "amd64" })[arch];

export function checkRootTools({ sys, tools = ROOT_TOOLS, dir = ROOT_TOOLS_DIR, bin = ROOT_TOOLS_BIN }) {
  const r = result("Root's tools");
  const arch = pinArch(sys.arch);
  if (!arch) { r.failures.push(`kit/root-tools.mjs pins no tools for this chip (${sys.arch})`); return r; }
  for (const [name, t] of Object.entries(tools)) {
    const pin = t.archives[arch];
    r.covered++;
    let recorded;
    try { recorded = String(sys.fs.readFileSync(`${dir}/${name}.sha256`, "utf8")).trim(); } catch {}
    if (recorded === undefined) r.failures.push(`${dir}/${name}.sha256 is missing`);
    else if (recorded !== pin.sha256) r.failures.push(`${dir}/${name}.sha256 records archive ${short(recorded)}, and the pin is ${short(pin.sha256)}`);
    if (t.kind === "tree") {
      const tree = `${dir}/${name}`;
      let h;
      try { h = treeHash(tree, sys.fs); } catch { r.failures.push(`${tree} could not be read`); continue; }
      if (h !== pin.tree) r.failures.push(`${tree} has tree hash ${short(h)}, and the pin is ${short(pin.tree)}`);
    } else {
      const f = `${bin}/${name}`;
      let st;
      try { st = sys.fs.lstatSync(f); } catch { r.failures.push(`${f} is missing`); continue; }
      if (!st.isFile()) { r.failures.push(`${f} is not a plain file`); continue; }
      let h;
      try { h = sha256(sys.fs.readFileSync(f)); } catch { r.failures.push(`${f} could not be read`); continue; }
      if (h !== pin.program) r.failures.push(`${f} has hash ${short(h)}, and the pin is ${short(pin.program)}`);
    }
  }
  const w = treeOwnership(dir, sys.fs, { gid: true });
  r.covered += w.count;
  const problems = [...chainProblems(dir, sys.fs, { gid: true }), ...w.problems];
  r.log.push(...problems);
  r.failures.push(...capped(problems));
  return r;
}

// --- 3. The firewall ---------------------------------------------------------------------------

// normalizePfRules and ruleDiff live in firewall/pf-rules.mjs, shared with the firewall step's anchor
// load (firewall/anchor-load.mjs); exported here too for the tests.
export { normalizePfRules, ruleDiff };

export function checkFirewall({ sys, baseline }) {
  const r = result("Firewall");
  const info = sys.run(PFCTL, ["-s", "info"], { timeout: 30_000 });
  if (failed(info)) r.failures.push(`pfctl -s info ${info.error ?? `failed (${failed(info)})`}`);
  else if (!/^Status: Enabled\b/m.test(info.stdout)) r.failures.push("pf is not enabled");
  const main = sys.run(PFCTL, ["-sr"], { timeout: 30_000 });
  if (failed(main)) r.failures.push(`pfctl -sr ${main.error ?? `failed (${failed(main)})`}`);
  else if (!pfAnchorUsed(main.stdout)) r.failures.push("the main rules don't use the agentguard anchor, so none of its rules apply");
  const loaded = sys.run(PFCTL, ["-a", "agentguard", "-sr"], { timeout: 30_000 });
  const want = sys.run(PFCTL, ["-a", "agentguard", "-nvf", PF_BASE], { timeout: 30_000 });
  if (failed(loaded)) r.failures.push(`pfctl -a agentguard -sr ${loaded.error ?? `failed (${failed(loaded)})`}`);
  else if (failed(want)) r.failures.push(`pfctl could not read ${PF_BASE} (${failed(want)})`);
  else {
    const got = normalizePfRules(loaded.stdout), wanted = normalizePfRules(want.stdout);
    r.covered += Math.max(got.length, wanted.length);
    const d = ruleDiff(wanted, got);
    for (const m of d.missing) r.log.push(`firewall: missing from the anchor: ${m}`);
    for (const e of d.extra) r.log.push(`firewall: extra in the anchor: ${e}`);
    if (pfLockdownLoaded(loaded.stdout)) r.failures.push("the agentguard anchor holds the lockdown rules");
    else if (d.missing.length || d.extra.length) r.failures.push(`the agentguard anchor's rules differ from ${PF_BASE}: ${d.missing.length} missing, ${d.extra.length} extra`);
    else if (!d.sameOrder) r.failures.push(`the agentguard anchor holds the rules of ${PF_BASE} in another order`);
  }
  // /etc/pf.conf: the accepted baseline, and the anchor line pf-main.sh adds.
  r.covered++;
  let conf;
  try { conf = sys.fs.readFileSync(PF_CONF); } catch { r.failures.push(`${PF_CONF} could not be read`); return r; }
  const hash = sha256(conf), accepted = baseline.values?.["pf-conf"]?.[PF_CONF];
  if (baseline.problem) r.failures.push(baseline.problem);
  else if (!accepted) r.failures.push(noBaseline(sys.node, "pf-conf"));
  else if (accepted !== hash) r.failures.push(`${PF_CONF} changed since the accepted baseline (${short(accepted)} to ${short(hash)})`);
  const made = sys.run(BASH, [PF_MAIN_SH], { input: conf, timeout: 30_000 });
  if (failed(made)) r.failures.push(`${PF_MAIN_SH} ${made.error ?? `failed (${failed(made)})`}`);
  else if (trimEnd(made.stdout) !== trimEnd(conf.toString("utf8"))) r.failures.push(`${PF_CONF} differs from what ${PF_MAIN_SH} makes of it, so the next start-up may not load the agentguard anchor`);
  return r;
}

// --- 4. Sealed checks --------------------------------------------------------------------------

/** The lines of one sealed check: each check's PASS or FAIL line, then the whole's. */
export function sealedCounts(stdout) {
  const lines = String(stdout).split("\n");
  const checks = lines.filter((l) => /^(PASS|FAIL) /.test(l));
  return { checks: checks.length, failedLines: checks.filter((l) => l.startsWith("FAIL ")), passed: /^PASS: /m.test(stdout), allFail: lines.filter((l) => l.startsWith("FAIL")) };
}

export function checkSealed({ sys }) {
  const r = result("Sealed checks");
  let names;
  try { names = sys.fs.readdirSync("/opt").filter((n) => n.endsWith("-environment")).sort(); } catch { r.failures.push("/opt could not be read"); return r; }
  for (const n of names) {
    const folder = `/opt/${n}`, file = `${folder}/sealed-check.conf`;
    try { sys.fs.lstatSync(file); } catch { r.log.push(`sealed: ${folder} has no sealed-check.conf`); continue; }
    // Root's Node runs the check from root's copy, the folder of this script.
    const out = sys.run(sys.node, [path.join(sys.here, "sealed-check.mjs"), file], { timeout: 10 * MINUTE });
    const c = sealedCounts(out.stdout);
    r.covered += c.checks;
    r.log.push(...c.allFail.map((l) => `sealed: ${folder}: ${l}`));
    if (out.error) r.failures.push(`${folder}: the sealed check ${out.error}`);
    else if (out.status === 0 && c.passed && !c.failedLines.length) r.log.push(`sealed: ${folder}: ${plural(c.checks, "check", "checks")} pass`);
    else if (c.failedLines.length) r.failures.push(`${folder}: ${c.failedLines.length} of ${c.checks} sealed checks failed`);
    else r.failures.push(`${folder}: the sealed check refused its check file (exit ${out.status})`);
  }
  return r;
}

/** One command as the owner, never as root, with the owner's PATH and home folder, from /: check 6 reads the owner's RustDesk settings with it. */
export function asOwner(sys, conf, argv, opts = {}) {
  const { OWNER: owner, OWNER_HOME: home } = conf.values;
  return sys.run(SUDO, ["-u", owner, "-H", ENV, "-i", `HOME=${home}`, `PATH=${ownerPath(sys.node)}`, ...argv], { cwd: "/", timeout: MINUTE, ...opts });
}

// --- 5. Tailscale serve ------------------------------------------------------------------------

// What one web handler sends to: the proxy's address, or the kind of handler that serves itself.
const handlerTarget = (h) => h?.Proxy ?? (h?.Path !== undefined ? `path:${h.Path}` : h?.Text !== undefined ? "text" : h?.Redirect !== undefined ? `redirect:${h.Redirect}` : "unknown");
const portOf = (hostPort) => hostPort.slice(hostPort.lastIndexOf(":") + 1);

// Each port's target, from one TCP and Web pair: the TCP forward's address, or the web handlers.
// One handler at / gives the handler's target; more give "<path> <target>" for each, by path,
// joined with ", ".
function portTargets(tcp, web) {
  const ports = [...new Set([...Object.keys(tcp ?? {}), ...Object.keys(web ?? {}).map(portOf)])].sort((a, b) => Number(a) - Number(b));
  const out = new Map();
  for (const p of ports) {
    if (tcp?.[p]?.TCPForward) { out.set(p, tcp[p].TCPForward); continue; }
    const handlers = Object.entries(web ?? {}).filter(([k]) => portOf(k) === p).flatMap(([, w]) => Object.entries(w?.Handlers ?? {}));
    handlers.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const one = handlers.length === 1 && handlers[0][0] === "/";
    out.set(p, handlers.length ? (one ? handlerTarget(handlers[0][1]) : handlers.map(([at, h]) => `${at} ${handlerTarget(h)}`).join(", ")) : "nothing");
  }
  return out;
}

/**
 * What tailscale serve status --json says the computer serves: one entry for each top-level port,
 * tcp:<port>, and one for each Service, svc:<name>, each with its target. A Service on more than one
 * port gives "<port> <target>" for each, joined with ", ". funnel lists where Funnel is on: any
 * non-empty AllowFunnel. A host name never leaves this function: it can name the tailnet.
 */
export function serveEntries(status) {
  const s = status && typeof status === "object" ? status : {};
  const entries = [];
  for (const [port, to] of portTargets(s.TCP, s.Web)) entries.push({ name: `tcp:${port}`, to });
  for (const name of Object.keys(s.Services ?? {}).sort()) {
    const t = portTargets(s.Services[name]?.TCP, s.Services[name]?.Web);
    entries.push({ name, to: t.size === 1 ? [...t.values()][0] : t.size ? [...t].map(([p, v]) => `${p} ${v}`).join(", ") : "nothing" });
  }
  const nonEmpty = (f) => Boolean(f) && typeof f === "object" && Object.keys(f).length > 0;
  const funnel = [];
  if (nonEmpty(s.AllowFunnel)) funnel.push("the computer's own serve");
  for (const name of Object.keys(s.Services ?? {}).sort()) if (nonEmpty(s.Services[name]?.AllowFunnel)) funnel.push(name);
  return { entries, funnel };
}

/**
 * The failure lines for what is served against what may be: extra, missing or another target. Each
 * expected entry is security.serve's, or, with from, an environment's (environmentServices). An
 * environment's Service that isn't served is no failure: an environment part way up serves none yet.
 */
export function compareServe(expected, entries) {
  const want = new Map(expected.map((e) => [e.name, e]));
  const got = new Map(entries.map((e) => [e.name, e.to]));
  const out = [];
  for (const [name, to] of got) {
    const w = want.get(name);
    if (!w) out.push(`${name} is served, to ${to}, and neither security.serve nor any environment's file lists it`);
    else if (w.to !== to) out.push(`${name} serves to ${to}, and ${w.from ?? "security.serve"} says ${w.to}`);
  }
  for (const [name, w] of want) if (!got.has(name) && !w.from) out.push(`${name} is in security.serve, and tailscale serve doesn't serve it`);
  return out;
}

// An environment's folder, /opt/<env>-environment (the harness's deploy/environment.sh): a copy's name
// ends in temp. The cluster's own folder, /opt/cluster-environment, holds no environment.
const ENV_FOLDER = /^([a-z][a-z0-9]{1,11}(?:temp)?)-environment$/;
const NOT_ENVIRONMENTS = new Set(["cluster"]);
// The Services an environment's file names, each with its target: environment.sh serves each one, 443
// to its target alone.
const ENV_SERVICES = ["CHAT", "GIT", "EXPLORER"];
const LOCAL_TARGET = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/;

// The Service name an environment may declare: its own (environment.sh own_service). A copy, <env>temp,
// serves svc:<env>-<kind>-temp.
const ownService = (env, kind) => (env.endsWith("temp") ? `svc:${env.slice(0, -4)}-${kind}-temp` : `svc:${env}-${kind}`);

/**
 * The Tailscale Services each environment's rendered file declares: /opt/<env>-environment/
 * environment.env, root:wheel 600, which deploy/environment.sh writes and serves from. Its lines are
 * read as text, never run, and only NAME and the TS_<kind>_SERVICE and TS_<kind>_TARGET lines. A file
 * another account could change (it, its folder or a folder above it not root's, writable by group or
 * others, or a link) declares nothing, and says why. A file may declare only its own environment's
 * Services, each to a local port. Returns { services: [{ name, to, from }], problems, log }.
 */
export function environmentServices(fsx, root = "/opt") {
  const services = [], problems = [], log = [];
  let names;
  try { names = fsx.readdirSync(root); } catch (e) {
    if (e.code !== "ENOENT") problems.push(`${root} could not be read, so no environment's Services are accepted`);
    return { services, problems, log };
  }
  for (const n of names.sort()) {
    const m = ENV_FOLDER.exec(n);
    if (!m || NOT_ENVIRONMENTS.has(m[1])) continue;
    const env = m[1], file = `${root}/${n}/environment.env`;
    try { fsx.lstatSync(file); } catch { log.push(`serve: ${root}/${n} has no environment.env, so it declares no Service`); continue; }
    const chain = chainProblems(file, fsx);
    if (chain.length) { problems.push(`${file} declares no Service: another account could change it (${chain[0]})`); continue; }
    let text;
    try { text = String(fsx.readFileSync(file, "utf8")); } catch { problems.push(`${file} could not be read, so it declares no Service`); continue; }
    const v = {};
    for (const line of text.split("\n")) {
      const l = /^(NAME|TS_[A-Z]+_(?:SERVICE|TARGET))=(.*)$/.exec(line);
      if (l) v[l[1]] = l[2];
    }
    if (v.NAME !== env) { problems.push(`${file} names another environment, so it declares no Service`); continue; }
    for (const kind of ENV_SERVICES) {
      const name = v[`TS_${kind}_SERVICE`], to = v[`TS_${kind}_TARGET`];
      if (!name && !to) continue;
      const own = ownService(env, kind.toLowerCase());
      if (name !== own) problems.push(`${file}: TS_${kind}_SERVICE isn't ${own}, the environment's own, so it isn't accepted`);
      else if (!LOCAL_TARGET.test(to ?? "")) problems.push(`${file}: ${own} has no target of the form http://127.0.0.1:<port>, so it isn't accepted`);
      else services.push({ name, to, from: file });
    }
  }
  return { services, problems, log };
}

/**
 * What may be served: security.serve, then each environment's own Services. A Service in both, or in
 * two environments' files, must name one target.
 */
export function allowedServe(list, envServices) {
  const out = [...list], problems = [];
  for (const e of envServices) {
    const had = out.find((x) => x.name === e.name);
    if (!had) out.push(e);
    else if (had.to !== e.to) problems.push(`${e.name}: ${e.from} says ${e.to}, and ${had.from ?? "security.serve"} says ${had.to}`);
  }
  return { allowed: out, problems };
}

/**
 * Root's own Tailscale command, which kit/tailscale-mac.sh builds from source and only root can change.
 * Root reads tailscale serve with it, never with the owner's tailscale: the owner's account needn't be
 * an admin, and on a Mac the owner's PATH finds Homebrew's, which the owner's account can change.
 */
export const ROOT_TAILSCALE = `${ROOT_TOOLS_BIN}/tailscale`;

export function checkServe({ sys, site, tailscale = ROOT_TAILSCALE }) {
  const r = result("Tailscale serve");
  const list = site.value?.security?.serve;
  let listOk = false;
  if (site.problem) r.failures.push(site.problem);
  else if (list === undefined) r.failures.push("site.json has no security.serve, so the check has no list to compare with");
  else if (serveListErrors(list).length) { r.failures.push("security.serve in site.json is not a list of { name, to }"); r.log.push(...serveListErrors(list)); }
  else listOk = true;
  // Root runs it only when it, and each folder above it, is root's alone.
  const chain = chainProblems(tailscale, sys.fs);
  if (chain.length) { r.failures.push(`root's own Tailscale command can't be run: ${chain[0]}`); r.log.push(...chain); return r; }
  const out = sys.run(tailscale, ["serve", "status", "--json"], { timeout: MINUTE });
  if (failed(out)) { r.failures.push(`tailscale serve status ${out.error ?? `failed (${failed(out)})`}`); return r; }
  let status;
  try { status = out.stdout.trim() ? JSON.parse(out.stdout) : {}; } catch { r.failures.push("tailscale serve status gave no JSON"); return r; }
  const { entries, funnel } = serveEntries(status);
  r.covered = entries.length;
  r.log.push(...entries.map((e) => `serve: ${e.name} to ${e.to}`));
  // Each environment's own Services, from its root-owned file. RecursicaChat's own stay in security.serve.
  const envs = environmentServices(sys.fs);
  r.failures.push(...envs.problems);
  r.log.push(...envs.log);
  const served = new Set(entries.map((e) => e.name));
  for (const e of envs.services) r.log.push(`serve: ${e.name} to ${e.to} is ${path.dirname(e.from)}'s${served.has(e.name) ? "" : ", not served now"}`);
  if (listOk) {
    const { allowed, problems } = allowedServe(list, envs.services);
    r.failures.push(...problems, ...compareServe(allowed, entries));
  }
  r.failures.push(...funnel.map((w) => `Funnel is on for ${w}`));
  return r;
}

// --- 6. Ollama and RustDesk --------------------------------------------------------------------

/**
 * Whether an Ollama server has cloud off, with the rule kit/lib.sh ollama_cloud_check uses: GET
 * /api/status answers {"cloud":{"disabled":true}}. Gives "off", "on", "unknown" for an answer
 * without the cloud status, or "no answer".
 */
export async function ollamaCloud(fetchx, port) {
  let j;
  try {
    const res = await fetchx(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(10_000) });
    j = await res.json();
  } catch { return "no answer"; }
  const d = j?.cloud?.disabled;
  return typeof d === "boolean" ? (d ? "off" : "on") : "unknown";
}

/** Whether a RustDesk2.toml turns direct IP access on: direct-server = 'Y' or "Y" (rustdesk.mjs). */
export const directOn = (toml) => directAccessPorts(toml).length > 0;

/** Each listener in lsof -nP -iTCP -sTCP:LISTEN's lines: { port, command }, each pair once. */
export function listeners(stdout) {
  const seen = new Map();
  for (const line of String(stdout).split("\n")) {
    const m = /:(\d+) \(LISTEN\)\s*$/.exec(line);
    if (!m || line.startsWith("COMMAND")) continue;
    const command = line.trim().split(/\s+/)[0];
    seen.set(`${m[1]} ${command}`, { port: Number(m[1]), command });
  }
  return [...seen.values()];
}

export async function checkOllamaRustdesk({ sys, conf, site }) {
  const r = result("Ollama and RustDesk");
  const port = site.value ? ollamaService(site.value)?.port : undefined;
  if (site.problem) r.failures.push(site.problem);
  else if (!port) r.log.push("ollama: site.json names no Ollama server on the control computer");
  else {
    r.covered++;
    const state = await ollamaCloud(sys.fetch, port);
    if (state === "on") r.failures.push(`Ollama on port ${port} has cloud on`);
    else if (state === "unknown") r.failures.push(`Ollama on port ${port} answers /api/status with no cloud status`);
    else if (state === "no answer") r.failures.push(`Ollama on port ${port} gave no answer at /api/status`);
    else r.log.push(`ollama: port ${port} has cloud off`);
  }
  // The owner's settings, read as the owner.
  if (conf.problem) r.failures.push(`the owner's RustDesk settings: ${conf.problem}`);
  else {
    const out = asOwner(sys, conf, [CAT, path.join(conf.values.OWNER_HOME, RUSTDESK_TOML)]);
    if (out.error) r.failures.push(`the owner's RustDesk settings ${out.error}`);
    else if (out.status !== 0 && /No such file/.test(out.stderr)) r.log.push(`rustdesk: the owner has no ~/${RUSTDESK_TOML}`);
    else if (out.status !== 0) r.failures.push(`the owner's ~/${RUSTDESK_TOML} could not be read`);
    else {
      r.covered++;
      if (directOn(out.stdout)) r.failures.push(`the owner's ~/${RUSTDESK_TOML} turns direct IP access on`);
    }
  }
  // The service's copy, in root's home.
  let text = null;
  try { text = sys.fs.readFileSync(ROOT_RUSTDESK, "utf8"); } catch (e) {
    if (e?.code === "ENOENT") r.log.push(`rustdesk: no ${ROOT_RUSTDESK}`);
    else r.failures.push(`${ROOT_RUSTDESK} could not be read`);
  }
  if (text !== null) {
    r.covered++;
    if (directOn(text)) r.failures.push(`${ROOT_RUSTDESK} turns direct IP access on`);
  }
  // lsof exits 1 when nothing listens.
  const ls = sys.run(LSOF, ["-nP", `-iTCP:${RUSTDESK_PORTS}`, "-sTCP:LISTEN"], { timeout: MINUTE });
  if (ls.error || ![0, 1].includes(ls.status)) r.failures.push(`lsof ${ls.error ?? `failed (exit ${ls.status})`}`);
  else {
    r.covered += 3;
    for (const l of listeners(ls.stdout)) r.failures.push(`port ${l.port} has a listener: ${l.command}`);
  }
  return r;
}

// --- 7. The owner's home, and sudoers ----------------------------------------------------------

/** find's -print0 output as a list of paths. */
const nulList = (stdout) => String(stdout).split("\0").filter(Boolean);
// A folder macOS keeps from root, such as one behind privacy protection, as find reports it.
const DENIED = /^find: (.+): (Operation not permitted|Permission denied)$/;

/** The SHA-256 of /etc/sudoers and of each entry in /etc/sudoers.d: { hashes, problems }. */
export function sudoersHashes(fsx) {
  const hashes = {}, problems = [];
  let names = [];
  try { names = fsx.readdirSync(SUDOERS_D).sort(); } catch { problems.push(`${SUDOERS_D} could not be read`); }
  for (const f of [SUDOERS, ...names.map((n) => `${SUDOERS_D}/${n}`)]) {
    let st;
    try { st = fsx.lstatSync(f); } catch { problems.push(`${f} could not be read`); continue; }
    if (!st.isFile()) { problems.push(`${f} is not a plain file`); continue; }
    try { hashes[f] = sha256(fsx.readFileSync(f)); } catch { problems.push(`${f} could not be read`); }
  }
  return { hashes, problems };
}

// How sudo -V, run by root, names secure_path. Without secure_path the line is missing, and a program
// named by its bare name after sudo is found on the PATH of the account that ran sudo.
const SECURE_PATH_LINE = /^Value to override user's \$PATH with: (.*)$/m;

/** sudo's secure_path from what sudo -V prints to root, or null when sudo sets none. */
export function securePath(text) {
  const m = SECURE_PATH_LINE.exec(String(text));
  return m && m[1].trim() ? m[1].trim() : null;
}

/** The problems with sudo's secure_path: { covered, problems }. Each folder and each folder above it is root's alone. */
export function securePathProblems(sys) {
  const out = sys.run(SUDO, ["-V"], { timeout: 30_000 });
  if (failed(out)) return { covered: 0, problems: [`sudo -V ${failed(out)}, so sudo's secure_path can't be read`] };
  const value = securePath(out.stdout);
  if (!value) return { covered: 0, problems: ["sudo sets no secure_path: a program named by its bare name after sudo is found on the PATH of the account that ran sudo"] };
  const problems = [];
  const dirs = value.split(":");
  for (const d of dirs) {
    if (!path.isAbsolute(d)) { problems.push("sudo's secure_path holds a folder that is not a full path"); continue; }
    for (const p of chainProblems(d, sys.fs)) problems.push(`sudo's secure_path: ${p}`);
  }
  return { covered: dirs.length, problems };
}

/** The files whose hash changed, the files added and the files removed, against a baseline. */
export function hashChanges(before, now) {
  const changed = [], added = [], removed = [];
  for (const [f, h] of Object.entries(now)) {
    if (!(f in before)) added.push(f); else if (before[f] !== h) changed.push(f);
  }
  for (const f of Object.keys(before)) if (!(f in now)) removed.push(f);
  return { changed, added, removed };
}

export function checkHome({ sys, conf, baseline }) {
  const r = result("Owner's home and sudoers");
  if (conf.problem) r.failures.push(`the owner's home can't be found: ${conf.problem}`);
  else {
    const home = conf.values.OWNER_HOME;
    const all = sys.run(FIND, ["-x", home, "-maxdepth", "4", "-print0"], { timeout: 10 * MINUTE });
    const mine = sys.run(FIND, ["-x", home, "-maxdepth", "4", "-user", "0", "-print0"], { timeout: 10 * MINUTE });
    for (const [what, out] of [["looking through the owner's home", all], ["looking for root's files in the owner's home", mine]]) {
      const lines = String(out.stderr).split("\n").filter(Boolean);
      const denied = lines.filter((l) => DENIED.test(l));
      const other = lines.filter((l) => !DENIED.test(l));
      if (out.error) r.failures.push(`find ${out.error}, ${what}`);
      else if (out.status !== 0 && (other.length || !denied.length)) {
        r.failures.push(`find failed ${what} (exit ${out.status}); the lines are in root's log`);
        r.log.push(...other.map((l) => `home: ${l}`));
      }
      if (out === all) {
        r.log.push(`home: macOS kept ${plural(denied.length, "folder", "folders")} from root`, ...denied.map((l) => `home: kept from root: ${DENIED.exec(l)[1]}`));
      }
    }
    if (!all.error) r.covered += nulList(all.stdout).length;
    const rootOwned = mine.error ? [] : nulList(mine.stdout);
    r.log.push(`home: ${plural(nulList(all.stdout).length, "entry", "entries")} examined, ${rootOwned.length} root's`, ...rootOwned.map((p) => `home: root's: ${p}`));
    // Slack gets the count alone: a path in the owner's home could name a client.
    if (rootOwned.length) r.failures.push(`${plural(rootOwned.length, "file", "files")} in the owner's home ${rootOwned.length === 1 ? "is" : "are"} root's; the list is in root's log`);
  }
  const { hashes, problems } = sudoersHashes(sys.fs);
  r.covered += Object.keys(hashes).length;
  r.failures.push(...problems);
  const accepted = baseline.values?.sudoers;
  if (baseline.problem) r.failures.push(baseline.problem);
  else if (!accepted) r.failures.push(noBaseline(sys.node, "sudoers"));
  else {
    const c = hashChanges(accepted, hashes);
    r.failures.push(
      ...c.changed.map((f) => `${f} changed since the accepted baseline`),
      ...c.added.map((f) => `${f} was added since the accepted baseline`),
      ...c.removed.map((f) => `${f} was removed since the accepted baseline`),
    );
  }
  const secure = securePathProblems(sys);
  r.covered += secure.covered;
  r.failures.push(...secure.problems);
  return r;
}

// --- 8. Root's copies --------------------------------------------------------------------------

// Each root-owned copy in /opt, and how its commit is checked. Ollama's and Node's folders hold
// releases, not commits: the check reads only their owners and modes. The kit's copy and Node are
// on every control Mac, so a missing one fails. The others are left out on a computer without them.
export const ROOT_COPY_DIRS = [
  { dir: "/opt/recursica-kit", required: true, commits: "kit" },
  { dir: "/opt/recursica-harness-deploy", commits: "harness" },
  { dir: "/opt/recursica-kev", commits: "kev" },
  { dir: "/opt/recursica-ollama" },
  { dir: "/opt/node", required: true },
];

const gitOpts = { timeout: MINUTE, cwd: "/", env: { PATH: SYSTEM_PATH, HOME: "/var/root", GIT_CONFIG_NOSYSTEM: "1" } };

/** The kit's copy: current names a commit that GitHub shows as verified and on main. */
async function kitCommit(sys, dir, r) {
  let commit = "";
  try { commit = sys.fs.readlinkSync(`${dir}/current`); } catch {}
  if (!FULL_ID.test(commit)) { r.failures.push(`${dir}/current names no commit`); return; }
  const repo = sys.kitRepo();
  if (repo.problem) { r.failures.push(repo.problem); return; }
  if (!repo.repo) { r.failures.push("the kit's repo is off GitHub, so no commit can be checked"); return; }
  r.covered++;
  const v = await sys.verify(commit, repo.repo);
  if (v.error) r.failures.push(`kit ${commit.slice(0, 7)}: ${v.error}`);
  else if (!v.ok) r.failures.push(`kit ${commit.slice(0, 7)}: ${v.reason}`);
  else r.log.push(`copies: kit ${commit.slice(0, 7)} is verified and on main`);
}

/** The harness's copy: current names a commit on main in the build account's mirror. */
function harnessCommit(sys, dir, r) {
  let link = "";
  try { link = sys.fs.readlinkSync(`${dir}/current`); } catch {}
  const commit = path.basename(link);
  if (!FULL_ID.test(commit) || ![dir, "."].includes(path.dirname(link))) { r.failures.push(`${dir}/current names no commit in ${dir}`); return; }
  r.covered++;
  const out = sys.run(SUDO, ["-u", BUILD_ACCOUNT, "-H", GIT, "-C", HARNESS_MIRROR, "merge-base", "--is-ancestor", commit, "main"], gitOpts);
  if (out.status === 0 && !out.error) r.log.push(`copies: harness ${commit.slice(0, 7)} is on main`);
  else if (out.status === 1 && !out.error) r.failures.push(`harness ${commit.slice(0, 7)} is not on main in ${HARNESS_MIRROR}`);
  else r.failures.push(`harness ${commit.slice(0, 7)} could not be checked: git ${out.error ?? `failed (exit ${out.status})`}`);
}

/** Kev's copies: each <commit> folder's own clone, src, has the commit on origin/main. */
function kevCommits(sys, dir, r) {
  let names = [];
  try { names = sys.fs.readdirSync(dir).filter((n) => FULL_ID.test(n)).sort(); } catch { r.failures.push(`${dir} could not be read`); return; }
  for (const c of names) {
    const src = `${dir}/${c}/src`;
    r.covered++;
    const main = sys.run(GIT, ["-C", src, "rev-parse", "--verify", "--quiet", "origin/main^{commit}"], gitOpts);
    if (failed(main)) { r.failures.push(`${src} has no origin/main`); continue; }
    const out = sys.run(GIT, ["-C", src, "merge-base", "--is-ancestor", c, "origin/main"], gitOpts);
    if (out.status === 0 && !out.error) r.log.push(`copies: kev ${c.slice(0, 7)} is on origin/main`);
    else if (out.status === 1 && !out.error) r.failures.push(`kev ${c.slice(0, 7)} is not on origin/main`);
    else r.failures.push(`kev ${c.slice(0, 7)} could not be checked: git ${out.error ?? `failed (exit ${out.status})`}`);
  }
}

export async function checkRootCopies({ sys, copies = ROOT_COPY_DIRS }) {
  const r = result("Root's copies");
  for (const c of copies) {
    try { sys.fs.lstatSync(c.dir); } catch {
      if (c.required) r.failures.push(`${c.dir} is missing`); else r.log.push(`copies: no ${c.dir} on this computer`);
      continue;
    }
    // A copy that is a link, or sits in a folder another account can change, is not read further.
    const chain = chainProblems(c.dir, sys.fs);
    if (chain.length) { r.log.push(...chain.map((p) => `copies: ${p}`)); r.failures.push(...chain); continue; }
    const w = treeOwnership(c.dir, sys.fs);
    r.covered += w.count;
    r.log.push(`copies: ${c.dir}: ${plural(w.count, "entry", "entries")} examined`, ...w.problems.map((p) => `copies: ${p}`));
    r.failures.push(...capped(w.problems));
    if (c.commits === "kit") await kitCommit(sys, c.dir, r);
    else if (c.commits === "harness") harnessCommit(sys, c.dir, r);
    else if (c.commits === "kev") kevCommits(sys, c.dir, r);
  }
  return r;
}

// --- The run -----------------------------------------------------------------------------------

export const CHECKS = [checkRootPath, checkRootTools, checkFirewall, checkSealed, checkServe, checkOllamaRustdesk, checkHome, checkRootCopies];
const CHECK_NAMES = ["Root's PATH and jobs", "Root's tools", "Firewall", "Sealed checks", "Tailscale serve", "Ollama and RustDesk", "Owner's home and sudoers", "Root's copies"];

/** Every check, one after another. A check that throws fails, and one that covered nothing fails. */
export async function runChecks(ctx, checks = CHECKS) {
  const results = [];
  for (const [i, check] of checks.entries()) {
    let r;
    try { r = await check(ctx); } catch (e) { r = { ...result(CHECK_NAMES[i] ?? check.name), failures: [`the check stopped: ${e?.message ?? e}`] }; }
    if (r.covered === 0 && !r.failures.length) r.failures.push("covered nothing");
    results.push(r);
  }
  return results;
}

// At most this many lines per check in Slack. Every line is in root's log.
const SLACK_LINES = 8;

/** The one Slack post: a head line, then one line for each failure. */
export function slackText(computer, results) {
  const bad = results.filter((r) => r.failures.length);
  const items = results.reduce((n, r) => n + r.covered, 0);
  const head = bad.length
    ? `:x: Security check on ${computer}: ${bad.length} of ${results.length} checks failed (${items} items).`
    : `:white_check_mark: Security check on ${computer}: ${results.length} of ${results.length} checks pass (${items} items).`;
  const lines = bad.flatMap((r) => {
    const shown = r.failures.slice(0, SLACK_LINES).map((f) => `• ${r.name}: ${f}`);
    if (r.failures.length > SLACK_LINES) shown.push(`• ${r.name}: and ${r.failures.length - SLACK_LINES} more; the list is in root's log`);
    return shown;
  });
  return [head, ...lines].join("\n");
}

/** The job's status line for the morning summary. */
export function statusDetail(results) {
  const bad = results.filter((r) => r.failures.length);
  const items = results.reduce((n, r) => n + r.covered, 0);
  return bad.length ? `${bad.length} of ${results.length} checks failed: ${bad.map((r) => r.name).join(", ")}` : `${results.length} of ${results.length} checks pass, ${items} items`;
}

/** Everything for root's log: each check's result, its failures and its log lines. */
export function logText(results) {
  return results.flatMap((r) => [
    `${r.failures.length ? "FAIL" : "PASS"} ${r.name}: ${r.covered} items`,
    ...r.failures.map((f) => `  failure: ${f}`),
    ...r.log.map((l) => `  ${l}`),
  ]).join("\n");
}

/**
 * The nightly run. Returns the exit code: 0 when every check passes, 1 otherwise. The post and the
 * status never change the exit code.
 *   post(text): { ok } of one post in the cluster's channel
 *   status(ok, detail): records the job's status
 */
export async function nightly({ sys, env = process.env, out = console.log, post, status }) {
  const conf = readConf(sys.fs);
  const ctx = { sys, conf, site: readSite(sys.fs, conf), baseline: readBaseline(sys.fs) };
  const results = await runChecks(ctx);
  const computer = conf.values?.COMPUTER || env.COMPUTER || "this computer";
  const text = slackText(computer, results);
  const ok = results.every((r) => !r.failures.length);
  out(`${new Date().toISOString()} security check on ${computer}`);
  out(logText(results));
  out(text);
  try {
    const r = await post(text);
    if (!r?.ok) out(`slack: the security check's post failed (${r?.error ?? "no answer"})`);
  } catch (e) { out(`slack: the security check's post failed (${e?.message ?? e})`); }
  try { status(ok, statusDetail(results)); } catch (e) { out(`status: could not record security-check: ${e?.message ?? e}`); }
  return ok ? 0 : 1;
}

/**
 * Writes the baseline atomically: a new file beside it, root's, mode 600, then one rename. Refuses
 * a folder or a file that isn't root's, or is a link.
 *   owner: the account the folder and the file must belong to; root's, uid 0, outside the tests
 */
export function writeBaseline(value, { file = BASELINE, fsx = fs, owner = { uid: 0, gid: 0 } } = {}) {
  const dir = path.dirname(file);
  let d;
  try { d = fsx.lstatSync(dir); } catch { throw new Error(`${dir} is missing. Run install-cluster.sh first`); }
  if (!d.isDirectory() || d.uid !== owner.uid || (d.mode & 0o022) !== 0) throw new Error(`${dir} is not a folder that only root can change`);
  let f = null;
  try { f = fsx.lstatSync(file); } catch {}
  if (f && (!f.isFile() || f.uid !== owner.uid)) throw new Error(`${file} is not a plain file of root's`);
  const tmp = path.join(dir, `.${path.basename(file)}.new-${randomBytes(6).toString("hex")}`);
  try {
    const fd = fsx.openSync(tmp, "wx", 0o600);
    try {
      fsx.writeSync(fd, `${JSON.stringify(value, null, 2)}\n`);
      fsx.fchownSync(fd, owner.uid, owner.gid);
      fsx.fchmodSync(fd, 0o600);
      fsx.fsyncSync(fd);
    } finally { fsx.closeSync(fd); }
    fsx.renameSync(tmp, file);
  } catch (e) { fsx.rmSync(tmp, { force: true }); throw e; }
}

/**
 * --accept: what changed against the baseline, as file names and hash prefixes, then the new hashes
 * in the baseline. The other part of the baseline stays. Returns the exit code.
 */
export function accept({ which, sys, by, out = console.log, now = () => new Date(), file = BASELINE, owner = { uid: 0, gid: 0 } }) {
  let hashes, problems = [];
  if (which === "sudoers") ({ hashes, problems } = sudoersHashes(sys.fs));
  else {
    try { hashes = { [PF_CONF]: sha256(sys.fs.readFileSync(PF_CONF)) }; } catch { problems = [`${PF_CONF} could not be read`]; }
  }
  if (problems.length) { for (const p of problems) out(p); out("Nothing was accepted."); return 1; }
  const base = readBaseline(sys.fs, file, owner);
  if (base.problem) { out(`${base.problem}. Nothing was accepted.`); return 1; }
  const before = base.values?.[which] ?? {};
  const c = hashChanges(before, hashes);
  if (!base.values?.[which]) out(`${which}: no accepted baseline yet.`);
  for (const f of c.changed) out(`${which}: ${f} changed: ${short(before[f])} to ${short(hashes[f])}`);
  for (const f of c.added) out(`${which}: ${f} is new: ${short(hashes[f])}`);
  for (const f of c.removed) out(`${which}: ${f} is gone: was ${short(before[f])}`);
  if (!c.changed.length && !c.added.length && !c.removed.length) out(`${which}: no change against the accepted baseline.`);
  const next = { ...(base.values ?? {}), [which]: hashes, accepted: { ...(base.values?.accepted ?? {}), [which]: { at: now().toISOString(), by } } };
  try { writeBaseline(next, { file, fsx: sys.fs, owner }); } catch (e) { out(`${e.message}. Nothing was accepted.`); return 1; }
  out(`${which}: accepted ${plural(Object.keys(hashes).length, "file", "files")} into ${file}.`);
  return 0;
}

export async function main(argv = process.argv.slice(2), { sys = realSystem(), env = process.env, getuid = () => process.getuid?.(), out = console.log } = {}) {
  if (getuid() !== 0) { out("security-check.mjs runs as root."); return 2; }
  if (argv[0] === "--accept") {
    if (!ACCEPT.includes(argv[1]) || argv.length !== 2) { out(`usage: sudo node security-check.mjs --accept ${ACCEPT.join("|")}`); return 2; }
    if (!env.SUDO_USER || env.SUDO_USER === "root") { out("--accept is for a person: run it with sudo, from an admin's account."); return 2; }
    return accept({ which: argv[1], sys, by: env.SUDO_USER, out });
  }
  if (argv.length) { out(`usage: node security-check.mjs [--accept ${ACCEPT.join("|")}]`); return 2; }
  const { makeChannel } = await import("./channel.mjs");
  const chat = makeChannel(env);
  return nightly({
    sys, env, out,
    post: (text) => chat.post(env.SLACK_CHANNEL_ID, "info", text),
    status: (ok, detail) => writeStatus(env.JOB_STATUS_DIR || STATUS_DIR, "security-check", ok, detail),
  });
}

if (isMain(import.meta.url)) main().then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
