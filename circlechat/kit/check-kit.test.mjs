// The kit check (check-kit.sh): root runs only a kit checkout outside the agents' workspace, which
// only the owner can change. Each test folder sits in the system's temporary folder, a root-owned
// folder with the sticky bit, which the check accepts above a checkout.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { kitProblem } from "../cluster/kit-check.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, "../..");
const me = os.userInfo().username;
const base = os.tmpdir();

// An owner's home folder with a kit checkout at <home>/<where>.
function home(where = "recursica-knowledge") {
  const h = fs.mkdtempSync(path.join(base, "home-"));
  fs.chmodSync(h, 0o755);
  const kit = path.join(h, where);
  fs.mkdirSync(path.join(kit, "circlechat"), { recursive: true, mode: 0o755 });
  for (let d = kit; d !== h; d = path.dirname(d)) fs.chmodSync(d, 0o755);
  fs.writeFileSync(path.join(kit, "circlechat", "setup-host.sh"), "", { mode: 0o644 });
  fs.chmodSync(path.join(kit, "circlechat", "setup-host.sh"), 0o644);
  return { h, kit };
}
const check = (kit, h, { owner = me, env = {} } = {}) =>
  spawnSync("bash", [path.join(here, "check-kit.sh"), kit, owner, h], { encoding: "utf8", env: { ...process.env, WS: "", ...env } });

test("a checkout outside the workspace that only the owner can change passes", () => {
  const { h, kit } = home();
  fs.mkdirSync(path.join(h, "circlechat-workspace"));
  const r = check(kit, h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("a checkout inside an agents' workspace is refused, through a link too", () => {
  const ws = home("circlechat-workspace/recursica-knowledge");
  let r = check(ws.kit, ws.h);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /the checkout sits inside the agents' workspace .*circlechat-workspace\./);
  assert.match(r.stdout, /such as .*\/recursica-knowledge\./);
  const tenant = home("tenants/acme/workspace/recursica-knowledge");
  assert.match(check(tenant.kit, tenant.h).stdout, /inside the agents' workspace .*tenants\/acme\/workspace\./);
  const other = home("work/recursica-knowledge");
  assert.match(check(other.kit, other.h, { env: { WS: path.join(other.h, "work") } }).stdout, /inside the agents' workspace/, "the workspace in $WS");
  const fresh = home("recursica-workspace/recursica-knowledge");
  assert.match(check(fresh.kit, fresh.h).stdout, /the checkout sits inside the agents' workspace .*recursica-workspace\./, "the workspace's new name");
  const linked = home("circlechat-workspace/recursica-knowledge");
  fs.symlinkSync(linked.kit, path.join(linked.h, "kit-link"));
  assert.match(check(path.join(linked.h, "kit-link"), linked.h).stdout, /inside the agents' workspace/);
});

test("a file or folder the group or other accounts can change is refused, in the checkout or above it", () => {
  const file = home();
  fs.chmodSync(path.join(file.kit, "circlechat", "setup-host.sh"), 0o664);
  let r = check(file.kit, file.h);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /the group or other accounts can change .*setup-host\.sh\. Run: chmod -R go-w /);
  const dir = home();
  fs.chmodSync(path.join(dir.kit, "circlechat"), 0o757);
  assert.match(check(dir.kit, dir.h).stdout, /the group or other accounts can change .*\/circlechat\./);
  const parent = home("code/recursica-knowledge");
  fs.chmodSync(path.join(parent.h, "code"), 0o775);
  r = check(parent.kit, parent.h);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /can change .*\/code, a folder above the checkout\. Run: sudo chmod go-w \S+\/code /);
});

test("a checkout another account owns is refused", () => {
  const { h, kit } = home();
  // This test's account owns the files; the check is told the stacks belong to another account.
  const other = me === "root" ? "nobody" : "root";
  const r = check(kit, h, { owner: other });
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`belongs to ${me}, not ${other}\\. Run: sudo chown -R ${other} `));
});

test("with no owner named, the owner of the home folder is the owner", () => {
  const { h, kit } = home();
  const r = spawnSync("bash", [path.join(here, "check-kit.sh"), kit, "", h], { encoding: "utf8", env: { ...process.env, WS: "" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("the root services' check reports the reason, and passes a clean checkout", () => {
  assert.equal(kitProblem(repo, { OWNER: me, OWNER_HOME: os.homedir() }), null, "this checkout");
  const ws = home("circlechat-workspace/recursica-knowledge");
  fs.mkdirSync(path.join(ws.kit, "circlechat", "kit"), { mode: 0o755 });
  fs.copyFileSync(path.join(here, "check-kit.sh"), path.join(ws.kit, "circlechat", "kit", "check-kit.sh"));
  fs.chmodSync(path.join(ws.kit, "circlechat", "kit", "check-kit.sh"), 0o644);
  assert.match(kitProblem(ws.kit, { OWNER: me, OWNER_HOME: ws.h }), /inside the agents' workspace/);
});

// Every script that runs as root, or installs a command root runs, checks the kit before the
// script changes anything.
test("each root script and each installer of one checks the kit first", () => {
  const scripts = {
    "circlechat/setup-host.sh": /require_kit "\$HERE\/\.\."/,
    "circlechat/deploy/install-secrets-helper.sh": /check-kit\.sh" "\$KIT"/,
    "circlechat/deploy/apply-secrets.sh": /check-kit\.sh" "\$KIT"/,
    "circlechat/tenant/setup-pc.sh": /check-kit\.sh" "\$HERE\/\.\.\/\.\."/,
    "circlechat/cluster/install-cluster.sh": /require_kit "\$RUN_KIT"/,
  };
  for (const [file, guard] of Object.entries(scripts)) {
    const text = fs.readFileSync(path.join(repo, file), "utf8");
    const at = text.search(guard);
    assert.ok(at > 0, `${file} checks the kit`);
    const first = text.search(/^[^#\n]*\b(sudo|as_root|install_unit|install -m|rm -rf|tee) /m);
    assert.ok(first < 0 || at < first, `${file} checks the kit before the first change`);
  }
  assert.match(fs.readFileSync(path.join(repo, "circlechat/cluster/agent.mjs"), "utf8"), /requireKit\(env\.KIT, env\)/);
  // The update job checks the kit, posts a refusal, and exits before its first update step.
  const updater = fs.readFileSync(path.join(repo, "circlechat/cluster/updater.mjs"), "utf8");
  const checked = updater.search(/const problem = kitProblem\(env\.KIT, env\);/);
  const exits = updater.search(/if \(problem\) \{[\s\S]*?process\.exit\(1\);/);
  const firstStep = updater.search(/await check\(\{ post:/);
  assert.ok(checked > 0 && exits > checked && firstStep > exits, "updater.mjs checks the kit and exits before the first update step");
});

// Root's own copy of the kit (cluster/kit-export.mjs) is checked as root's, never the owner's: a
// script root runs from KIT_RUN, such as a sealed stack's gateway install, passes it.
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
// An export folder with one copy, <exports>/<commit>/circlechat, and its mark.
function exportsAt(exports, { commit = COMMIT, mark = commit } = {}) {
  const copy = path.join(exports, commit);
  fs.mkdirSync(path.join(copy, "circlechat", "kit"), { recursive: true, mode: 0o755 });
  for (const d of [exports, copy, path.join(copy, "circlechat"), path.join(copy, "circlechat", "kit")]) fs.chmodSync(d, 0o755);
  fs.writeFileSync(path.join(copy, "circlechat", "setup-host.sh"), "", { mode: 0o644 });
  if (mark !== null) fs.writeFileSync(path.join(copy, ".kit-export.json"), JSON.stringify({ commit: mark, exported: "2026-01-01T00:00:00.000Z" }), { mode: 0o644 });
  return { exports, copy, kit: path.join(copy, "circlechat") };
}

test("root's copy of the kit that another account owns is refused as root's, never handed to the owner", { skip: me === "root" }, () => {
  const { h } = home();
  const { exports, kit } = exportsAt(fs.mkdtempSync(path.join(base, "exports-")));
  const r = check(kit, h, { env: { KIT_EXPORT_ROOT: exports } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^Refusing root's copy of the kit /);
  assert.match(r.stdout, new RegExp(`belongs to ${me} `));
  assert.match(r.stdout, /Never give it to another account\./);
  assert.doesNotMatch(r.stdout, /chown/, "never tells a person to give root's copy to an account");
  // Through the link `current`, as KIT_RUN names it.
  fs.symlinkSync(COMMIT, path.join(exports, "current"));
  assert.match(check(path.join(exports, "current", "circlechat"), h, { env: { KIT_EXPORT_ROOT: exports } }).stdout, /^Refusing root's copy of the kit /);
});

test("root's copy of the kit needs its mark, naming its own commit, and a commit's folder", () => {
  const { h } = home();
  const none = exportsAt(fs.mkdtempSync(path.join(base, "exports-")), { mark: null });
  let r = check(none.kit, h, { env: { KIT_EXPORT_ROOT: none.exports } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /its \.kit-export\.json doesn't name the commit 0123456/);
  const other = exportsAt(fs.mkdtempSync(path.join(base, "exports-")), { mark: "f".repeat(40) });
  assert.match(check(other.kit, h, { env: { KIT_EXPORT_ROOT: other.exports } }).stdout, /doesn't name the commit/);
  const odd = exportsAt(fs.mkdtempSync(path.join(base, "exports-")), { commit: "not-a-commit", mark: "not-a-commit" });
  r = check(odd.kit, h, { env: { KIT_EXPORT_ROOT: odd.exports } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /not-a-commit isn't a commit's folder\./);
});

test("a checkout outside the copies' folder keeps the owner's rules", () => {
  const { h, kit } = home();
  const exports = fs.mkdtempSync(path.join(base, "exports-"));
  assert.equal(check(kit, h, { env: { KIT_EXPORT_ROOT: exports } }).status, 0);
  assert.equal(check(kit, h, { env: { KIT_EXPORT_ROOT: path.join(exports, "missing") } }).status, 0, "with no copies' folder at all");
});

// The passing case needs root to own the files: as root, or with sudo that asks for no password.
const asRoot = me === "root" ? [] : spawnSync("sudo", ["-n", "true"]).status === 0 ? ["sudo", "-n"] : null;
test("root's copy of the kit that only root can change passes", { skip: asRoot === null && "needs root, or sudo without a password" }, () => {
  const { h } = home();
  const root = (...argv) => {
    const [cmd, ...rest] = [...asRoot, ...argv];
    const r = spawnSync(cmd, rest, { encoding: "utf8" });
    assert.equal(r.status, 0, `${argv.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  // In /tmp itself: a root-owned folder with the sticky bit, which the check accepts above the copy.
  const exports = root("mktemp", "-d", "/tmp/kit-exports.XXXXXX");
  try {
    root("chmod", "755", exports);
    const copy = path.join(exports, COMMIT);
    root("mkdir", "-p", path.join(copy, "circlechat", "kit"));
    root("sh", "-c", `printf '%s' '{"commit":"${COMMIT}","exported":"2026-01-01T00:00:00.000Z"}' > ${copy}/.kit-export.json && : > ${copy}/circlechat/setup-host.sh`);
    root("chmod", "-R", "u=rwX,go=rX", exports);
    let r = check(path.join(copy, "circlechat"), h, { env: { KIT_EXPORT_ROOT: exports } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    root("chmod", "g+w", path.join(copy, "circlechat", "setup-host.sh"));
    r = check(path.join(copy, "circlechat"), h, { env: { KIT_EXPORT_ROOT: exports } });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /setup-host\.sh belongs to root or can be changed by the group or other accounts\./);
  } finally {
    root("rm", "-rf", exports);
  }
});
