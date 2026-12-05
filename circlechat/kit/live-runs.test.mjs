// The live-run check (kit/live-runs.mjs and live_runs_check in kit/lib.sh), on marker files in a
// temporary folder. A live process is this test's own; a stale one is a child that already ended.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { checkLiveRuns, liveRuns, liveRunsMessage, parseMarker } from "./live-runs.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const host = os.hostname();
const deadPid = () => spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout * 1;

function folder(markers = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-runs-"));
  for (const [name, m] of Object.entries(markers)) fs.writeFileSync(path.join(dir, name), typeof m === "string" ? m : JSON.stringify(m));
  return dir;
}
const marker = (service, extra = {}) => ({ service, pid: process.pid, startedAt: "2026-11-28T20:00:00Z", what: "a review of one screen", host, ...extra });
const check = (dir, env = {}) => spawnSync(process.execPath, [path.join(here, "live-runs.mjs"), "check", "setup-host.sh"], { env: { ...process.env, RECURSICA_RUNS_DIR: dir, RECURSICA_IGNORE_LIVE_RUNS: "", ...env }, encoding: "utf8" });

test("a missing or empty folder has no live run, and the check passes silently", () => {
  assert.deepEqual(liveRuns(path.join(os.tmpdir(), "no-such-live-runs-folder")), []);
  const r = check(folder());
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
});

test("a live run stops the check, with the service, what, since when and the override", () => {
  const r = check(folder({ "example-review.live": marker("example-review") }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^A model run is live, so setup-host\.sh restarts nothing:$/m);
  assert.match(r.stderr, new RegExp(`^  - example-review: a review of one screen, since 2026-11-28T20:00:00\\.000Z \\(pid ${process.pid} on `, "m"));
  assert.match(r.stderr, /run the command again with RECURSICA_IGNORE_LIVE_RUNS=1\.$/m);
});

test("RECURSICA_IGNORE_LIVE_RUNS=1 lists the live runs and passes", () => {
  const r = check(folder({ "example-review.live": marker("example-review") }), { RECURSICA_IGNORE_LIVE_RUNS: "1" });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^RECURSICA_IGNORE_LIVE_RUNS=1: setup-host\.sh goes on, though a model run is live:$/m);
});

test("a marker whose process no longer runs is stale, and ignored", () => {
  const dir = folder({ "example-review.live": marker("example-review", { pid: deadPid() }) });
  assert.deepEqual(liveRuns(dir), []);
  assert.equal(check(dir).status, 0);
});

test("a marker from another computer counts as live, unchecked", () => {
  const runs = liveRuns(folder({ "example-review.live": marker("example-review", { pid: 4242, host: "machine-2" }) }), { alive: () => false });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].checked, false);
  assert.match(liveRunsMessage(runs, "setup-host.sh"), /\(pid 4242 on machine-2, not checked: another computer\)/);
  assert.equal(liveRuns(folder({ "example-review.live": marker("example-review", { host: `${host.split(".")[0].toUpperCase()}.example.test` }) }), { alive: () => false, host }).length, 0, "the same computer by its short name");
});

test("a .live file that isn't a marker counts as live, and other files are ignored", () => {
  const dir = folder({ "example-broken.live": "not json", "example-other.live": marker("another-name"), "notes.txt": "x", ".live": "x" });
  fs.symlinkSync(path.join(dir, "notes.txt"), path.join(dir, "example-link.live"));
  const runs = liveRuns(dir);
  assert.deepEqual(runs.map((r) => r.service).sort(), ["example-broken", "example-link", "example-other"]);
  assert.ok(runs.every((r) => /a marker that can't be read: /.test(r.what)));
  assert.equal(check(dir).status, 1);
});

test("a folder the account can't read stops the check, unless overridden", { skip: process.getuid?.() === 0 && "root reads every folder" }, () => {
  const dir = folder({ "example-review.live": marker("example-review") });
  fs.chmodSync(dir, 0o000);
  try {
    const r = check(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /can't read .* so a live model run can't be ruled out/);
    assert.equal(check(dir, { RECURSICA_IGNORE_LIVE_RUNS: "1" }).status, 0);
  } finally {
    fs.chmodSync(dir, 0o755);
  }
});

test("a marker's text is data: fields are checked, and control characters are removed", () => {
  assert.equal(parseMarker("example-review", JSON.stringify(marker("example-review", { pid: "12" }))), null);
  assert.equal(parseMarker("example-review", JSON.stringify(marker("example-review", { startedAt: "soon" }))), null);
  assert.equal(parseMarker("example-review", JSON.stringify(marker("example-review", { pid: 1 }))), null);
  const m = parseMarker("example-review", JSON.stringify(marker("example-review", { what: "line one\n\u001b[31mline two" })));
  assert.equal(m.what, "line one [31mline two");
});

test("live_runs_check in kit/lib.sh exits the script on a live run, passes the settings through a runner, and goes on otherwise", () => {
  const lib = path.join(here, "lib.sh");
  const run = (dir, body, env = {}) => spawnSync("bash", ["-c", `set -euo pipefail; . "${lib}"; ${body}`], { env: { ...process.env, RECURSICA_RUNS_DIR: dir, RECURSICA_IGNORE_LIVE_RUNS: "", ...env }, encoding: "utf8" });
  const live = folder({ "example-review.live": marker("example-review") });
  const stopped = run(live, "live_runs_check setup-host.sh; echo went-on");
  assert.equal(stopped.status, 1);
  assert.doesNotMatch(stopped.stdout, /went-on/);
  assert.equal(run(folder(), "live_runs_check setup-host.sh; echo went-on").stdout.trim(), "went-on");
  // A runner, such as rc-sync.sh's as_owner, gets the check's command; sudo would drop the settings
  // from the environment, so they go on the command.
  const runner = run(live, `as_owner() { echo "runner: $1" >&2; "$@"; }; live_runs_check rc-sync.sh as_owner; echo went-on`, { RECURSICA_IGNORE_LIVE_RUNS: "1" });
  assert.equal(runner.status, 0, runner.stderr);
  assert.match(runner.stderr, /^runner: env$/m);
  assert.match(runner.stdout, /went-on/);
});

test("each kit script that restarts a service checks for a live run before its first restart", () => {
  const read = (f) => fs.readFileSync(path.join(here, "..", f), "utf8");
  const before = (f, check, first) => {
    const text = read(f);
    const at = text.indexOf(check);
    assert.ok(at > -1, `${f} checks for a live run`);
    assert.ok(at < text.indexOf(first), `${f}: the check comes before ${first}`);
  };
  before("setup-host.sh", "\nlive_runs_check setup-host.sh\n", "\n  mac_services ");
  before("setup-host.sh", "\nlive_runs_check setup-host.sh\n", "\nnode \"$HERE/kit/render.mjs\"");
  before("knowledge-mcp.sh", "\nlive_runs_check knowledge-mcp.sh\n", "\ninstall_unit ");
  before("rc-sync.sh", "live_runs_check rc-sync.sh as_owner\n", "\nwhile IFS=");
  before("setup-node.sh", "\nlive_runs_check setup-node.sh\n", "install_unit \"$name\"");
  before("setup-node.sh", "\nlive_runs_check setup-node.sh\n", "kit/setup-ollama.sh\" \"$SPEC\"");
  before("cluster/install-cluster.sh", "\nlive_runs_check install-cluster.sh\n", "\nas_root mkdir -p /var/lib/agent-cluster");
});

test("checkLiveRuns reads the folder and the override from the settings it gets, for a script in Node", () => {
  const live = folder({ "example-review.live": marker("example-review") });
  assert.deepEqual(checkLiveRuns("the upgrade job", { RECURSICA_RUNS_DIR: folder() }), { ok: true, runs: [], message: "" });
  const stopped = checkLiveRuns("the upgrade job", { RECURSICA_RUNS_DIR: live });
  assert.equal(stopped.ok, false);
  assert.equal(stopped.runs.length, 1);
  assert.match(stopped.message, /^A model run is live, so the upgrade job restarts nothing:$/m);
  const ignored = checkLiveRuns("the upgrade job", { RECURSICA_RUNS_DIR: live, RECURSICA_IGNORE_LIVE_RUNS: "1" });
  assert.equal(ignored.ok, true);
  assert.match(ignored.message, /^RECURSICA_IGNORE_LIVE_RUNS=1: the upgrade job goes on, though a model run is live:$/m);
});
