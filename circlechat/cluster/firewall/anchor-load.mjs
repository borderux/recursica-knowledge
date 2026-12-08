// Load the agentguard anchor from the installed rule file when pf holds other rules: the firewall
// step of install-cluster.sh, after it writes /var/lib/agent-cluster/pf-base.conf and
// pf-lockdown.conf. Without this, a rerun of install-cluster.sh rewrote the files, and the new rules,
// such as a new loopback.d file's, waited for the next start-up: the agentguard-firewall start-up job
// loads them, and a rerun that leaves the job unchanged doesn't run it.
//
// The anchor gets the file for the guard's state: pf-lockdown.conf while the guard's lockdown rules
// are loaded, so a rerun never ends a lockdown, else pf-base.conf. It compares the loaded rules with
// the file's as the nightly security check does (firewall/pf-rules.mjs), and loads only when they
// differ. While pf-apply-tailnet.sh has an apply pending, the anchor stays as the apply left it: its
// undo and --confirm act only while the anchor holds the rules the apply loaded.
//
// A load replaces the anchor's tables too, so the caller loads the guard's blocked and allowed
// addresses right after (lists.mjs load), as the start-up job does.
//
//   node anchor-load.mjs [folder]   as root; the folder is /var/lib/agent-cluster unless given.
//                                   Prints one line. Exits 0 when the anchor holds the file's rules,
//                                   1 when pfctl fails.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isMain } from "../../kit/main-module.mjs";
import { normalizePfRules, pfLockdownLoaded, ruleDiff } from "./pf-rules.mjs";

export const CLUSTER_DIR = "/var/lib/agent-cluster";
export const ANCHOR = "agentguard";
const PFCTL = "/sbin/pfctl";

/** pfctl with a time limit: its exit code and output, never a throw. */
export function pfctl(args) {
  const r = spawnSync(PFCTL, args, { encoding: "utf8", timeout: 30_000, maxBuffer: 32 << 20 });
  return { code: r.error ? 1 : (r.status ?? 1), stdout: r.stdout ?? "", stderr: String(r.stderr || r.error?.message || "").trim() };
}

/**
 * The anchor load. `run` is pfctl, and `exists` says whether a path exists; both are for the tests.
 * Returns { code, line, loaded }: loaded is the file put in the anchor, or undefined.
 */
export function loadAnchor({ dir = CLUSTER_DIR, run = pfctl, exists = fs.existsSync } = {}) {
  if (exists(path.join(dir, "pf-apply", "pending")))
    return { code: 0, line: "pf-apply-tailnet.sh has an apply pending, so the agentguard anchor stays as the apply left it. Confirm or undo the apply, then run install-cluster.sh again." };
  const loaded = run(["-a", ANCHOR, "-sr"]);
  if (loaded.code !== 0) return { code: 1, line: `pfctl could not read the agentguard anchor's rules, so nothing loaded: ${loaded.stderr || `exit ${loaded.code}`}` };
  const file = path.join(dir, pfLockdownLoaded(loaded.stdout) ? "pf-lockdown.conf" : "pf-base.conf");
  const want = run(["-a", ANCHOR, "-nvf", file]);
  if (want.code !== 0) return { code: 1, line: `pfctl rejects ${file}, so the agentguard anchor keeps its rules: ${want.stderr || `exit ${want.code}`}` };
  const d = ruleDiff(normalizePfRules(want.stdout), normalizePfRules(loaded.stdout));
  if (d.sameOrder) return { code: 0, line: `The agentguard anchor already holds the rules of ${file}.` };
  const r = run(["-a", ANCHOR, "-f", file]);
  if (r.code !== 0) return { code: 1, line: `pfctl could not load ${file}, so the agentguard anchor keeps its rules: ${r.stderr || `exit ${r.code}`}` };
  const n = (k, word) => `${k} rule${k === 1 ? "" : "s"} ${word}`;
  const what = d.missing.length || d.extra.length ? `${n(d.missing.length, "added")}, ${n(d.extra.length, "removed")}` : "the same rules in the file's order";
  return { code: 0, line: `Loaded ${file} into the agentguard anchor: ${what}.`, loaded: file };
}

if (isMain(import.meta.url)) {
  const r = loadAnchor({ dir: process.argv[2] || CLUSTER_DIR });
  (r.code === 0 ? console.log : console.error)(r.line);
  process.exitCode = r.code;
}
