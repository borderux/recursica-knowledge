// The firewall step's anchor load (firewall/anchor-load.mjs), with a stand-in for pfctl: it loads the
// installed rules only when the anchor holds others, keeps a lockdown, leaves a pending
// pf-apply-tailnet.sh apply alone, and loads nothing when pfctl fails. No test runs the real pfctl.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAnchor } from "./anchor-load.mjs";

const DIR = "/var/lib/agent-cluster";
const BASE = `${DIR}/pf-base.conf`, LOCKDOWN = `${DIR}/pf-lockdown.conf`;
const OLD = "block return in log quick on lo0 proto tcp from any to any port = 4100 user != 501\npass quick on lo0 no state\n";
const NEW_READ = "table <blocked> persist\nblock return in log quick on lo0 proto tcp from any to any port = 4100 user != 501\nblock return in log quick on lo0 proto tcp from any to any port = 4130 user != 502\npass quick on lo0 no state\n";
const LOCKED = "block drop out log all\n";

// pfctl's stand-in: the anchor's loaded rules, each file's rules as -nvf prints them, and an exit code
// per call kind. Each call is recorded.
function fakePfctl({ loaded = OLD, files = { [BASE]: NEW_READ, [LOCKDOWN]: "block drop out log all\n" }, fail = {} } = {}) {
  const calls = [];
  const run = (args) => {
    calls.push(args.join(" "));
    const kind = args[2];
    if (fail[kind]) return { code: 1, stdout: "", stderr: `pfctl: ${kind} failed` };
    if (kind === "-sr") return { code: 0, stdout: loaded, stderr: "" };
    if (kind === "-nvf") return { code: 0, stdout: files[args[3]] ?? "", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  return { run, calls };
}

test("loads pf-base.conf when the anchor lacks a rule the file has, such as a new loopback.d port", () => {
  const p = fakePfctl();
  const r = loadAnchor({ dir: DIR, run: p.run, exists: () => false });
  assert.equal(r.code, 0, r.line);
  assert.equal(r.loaded, BASE);
  assert.match(r.line, /^Loaded \/var\/lib\/agent-cluster\/pf-base\.conf into the agentguard anchor: 1 rule added, 0 rules removed\.$/);
  assert.deepEqual(p.calls, ["-a agentguard -sr", `-a agentguard -nvf ${BASE}`, `-a agentguard -f ${BASE}`]);
});

test("loads nothing when the anchor already holds the file's rules, its table lines aside", () => {
  const p = fakePfctl({ loaded: "block return in log quick on lo0 proto tcp from any to any port = 4100 user != 501\nblock return in log quick on lo0 proto tcp from any to any port = 4130 user != 502\npass quick on lo0 no state\n" });
  const r = loadAnchor({ dir: DIR, run: p.run, exists: () => false });
  assert.equal(r.code, 0);
  assert.equal(r.loaded, undefined);
  assert.match(r.line, /already holds the rules of \/var\/lib\/agent-cluster\/pf-base\.conf/);
  assert.ok(!p.calls.some((c) => c.includes(" -f ")), "no load");
});

test("during a lockdown, compares and loads pf-lockdown.conf, so a rerun never ends the lockdown", () => {
  const p = fakePfctl({ loaded: LOCKED, files: { [BASE]: NEW_READ, [LOCKDOWN]: "block return in log quick on lo0 proto tcp from any to any port = 4130 user != 502\nblock drop out log all\n" } });
  const r = loadAnchor({ dir: DIR, run: p.run, exists: () => false });
  assert.equal(r.loaded, LOCKDOWN, r.line);
  assert.ok(!p.calls.some((c) => c.endsWith(BASE)), "the base rules are never read or loaded");
});

test("while a pf-apply-tailnet.sh apply is pending, leaves the anchor alone and calls no pfctl", () => {
  const p = fakePfctl();
  const r = loadAnchor({ dir: DIR, run: p.run, exists: (f) => f === `${DIR}/pf-apply/pending` });
  assert.equal(r.code, 0);
  assert.match(r.line, /apply pending, so the agentguard anchor stays as the apply left it/);
  assert.deepEqual(p.calls, []);
});

test("when pfctl fails, nothing loads and the line says which step failed", () => {
  for (const [kind, words] of [["-sr", /could not read the agentguard anchor's rules/], ["-nvf", /pfctl rejects \/var\/lib\/agent-cluster\/pf-base\.conf/], ["-f", /could not load \/var\/lib\/agent-cluster\/pf-base\.conf/]]) {
    const p = fakePfctl({ fail: { [kind]: true } });
    const r = loadAnchor({ dir: DIR, run: p.run, exists: () => false });
    assert.equal(r.code, 1, kind);
    assert.match(r.line, words, kind);
    assert.equal(r.loaded, undefined, kind);
    if (kind !== "-f") assert.ok(!p.calls.some((c) => c.includes(" -f ")), `${kind}: no load after a failed read`);
  }
});

test("the same rules in another order load again, in the file's order", () => {
  const p = fakePfctl({ loaded: "pass quick on lo0 no state\nblock return in log quick on lo0 proto tcp from any to any port = 4130 user != 502\nblock return in log quick on lo0 proto tcp from any to any port = 4100 user != 501\n" });
  const r = loadAnchor({ dir: DIR, run: p.run, exists: () => false });
  assert.equal(r.loaded, BASE);
  assert.match(r.line, /the same rules in the file's order/);
});
