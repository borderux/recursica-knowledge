// kit/setup-as.sh: who runs a setup's steps. Started by the owner, or on Linux, as before: as_root
// is sudo and as_owner runs the command as it is. Started by root on a Mac: the owner comes from
// /etc/agent-cluster.conf, as_root runs the command itself, and as_owner runs it as the owner through
// sudo -u <owner> -H, from /, with a clean environment. Run with stand-ins for id, uname, dscl, sudo
// and docker. The sudo stand-in logs each call and runs the command as the test's own account, so
// nothing here runs as root. CLUSTER_CONF points at a file of the test's own, and
// CLUSTER_CONF_ROOT_UID at the test's own account, which stands in for root (kit/cluster-owner.sh).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.join(here, "..");
const lib = path.join(here, "lib.sh");
const me = os.userInfo().username;
const uid = String(process.getuid());
const SHA = "0123456789abcdef0123456789abcdef01234567";
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Sources lib.sh, runs setup_as with the arguments, prints what it set, then runs $STEPS.
const DRIVER = [
  '. "$1"; shift',
  'setup_as "$@"',
  'echo "OWNER=$OWNER"; echo "OWNER_HOME=$OWNER_HOME"; echo "KIT_CHECKOUT=$KIT_CHECKOUT"',
  'echo "ROOT_STARTED=$KIT_ROOT_STARTED"; echo "COMMIT=$KIT_RUN_COMMIT"; echo "PATH_NOW=$PATH"; echo "HOME_NOW=$HOME"',
  'eval "${STEPS:-}"',
].join("\n");

/**
 * A folder with stand-ins, the owner's home and checkout, and a run of DRIVER. The system and the
 * account id gives (uid 0 and root, or the test's own) pick the mode.
 */
function sandbox({ system = "Darwin", root = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-as-"));
  const bin = path.join(dir, "bin"), home = path.join(dir, "home"), checkout = path.join(dir, "checkout"), log = path.join(dir, "calls.log");
  for (const d of [bin, home, checkout]) fs.mkdirSync(d);
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  stub("uname", `echo ${system}`);
  stub("id", `case "$1" in -u) echo ${root ? 0 : uid} ;; -un) echo ${root ? "root" : me} ;; *) exec /usr/bin/id "$@" ;; esac`);
  stub("dscl", `echo "NFSHomeDirectory: ${home}"`);
  // sudo logs the call, then runs the command as this account: after -u <account> -H as that account would.
  stub("sudo", `echo "sudo $*" >> "${log}"\n[ "$1" = -u ] && shift 3\nexec "$@"`);
  stub("docker", `echo "docker $* cwd=$(pwd) HOME=$HOME USER=$USER TENANT=\${TENANT:-} EXAMPLE_SETTING=\${EXAMPLE_SETTING:-unset}" >> "${log}"`);
  const conf = path.join(dir, "agent-cluster.conf");
  const writeConf = (text) => { fs.writeFileSync(conf, text); fs.chmodSync(conf, 0o644); };
  const run = (args, env = {}) => spawnSync("bash", ["-c", DRIVER, "bash", lib, ...args], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: home,
      CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: uid, SUDO_USER: "admin-b",
      KIT_SETUP_COPIES: path.join(dir, "copies"), KIT_SETUP_ROOT_PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, KIT_OWNER_PATH: `${bin}:/usr/bin:/bin`,
      ...env,
    },
  });
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  const value = (r, name) => r.stdout.match(new RegExp(`^${name}=(.*)$`, "m"))?.[1];
  const done = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, bin, home, checkout, conf, writeConf, run, calls, value, done };
}

test("started by the owner on a Mac, as before: as_root is sudo, and as_owner runs the command as it is", () => {
  const s = sandbox({ root: false });
  try {
    const r = s.run(["setup-host.sh", s.checkout], { STEPS: "as_root true; as_owner docker ps; declare -F docker >/dev/null || echo no-function" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.value(r, "OWNER"), me);
    assert.equal(s.value(r, "OWNER_HOME"), s.home);
    assert.equal(s.value(r, "KIT_CHECKOUT"), s.checkout);
    assert.equal(s.value(r, "ROOT_STARTED"), "");
    assert.match(r.stdout, /^no-function$/m, "docker is the owner's own program");
    assert.equal(s.calls(), `sudo true\ndocker ps cwd=${process.cwd()} HOME=${s.home} USER= TENANT= EXAMPLE_SETTING=unset\n`);
  } finally {
    s.done();
  }
});

test("on Linux, a run as root stays as today: as_root is sudo, and the owner is the account that runs it", () => {
  const s = sandbox({ system: "Linux", root: true });
  try {
    s.writeConf("OWNER=person-a\n");
    const r = s.run(["setup-host.sh", s.checkout], { STEPS: "as_root true; as_owner true" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.value(r, "OWNER"), "root");
    assert.equal(s.value(r, "ROOT_STARTED"), "");
    assert.equal(s.value(r, "PATH_NOW"), `${s.bin}:${process.env.PATH}`, "the PATH is left as it was");
    assert.doesNotMatch(r.stdout, /for the cluster's owner|first install/);
    assert.equal(s.calls(), "sudo true\n");
  } finally {
    s.done();
  }
});

test("started by root on a Mac: the cluster's owner from the settings, never root or the admin who ran sudo", () => {
  const s = sandbox();
  try {
    s.writeConf(`COMPUTER=node-a\nOWNER=person-a\nKIT=${s.checkout}\n`);
    const r = s.run(["setup-host.sh", s.checkout], {
      TENANT: "acme", EXAMPLE_SETTING: "kept-out",
      STEPS: 'as_owner pwd; docker ps; as_root id -u; owner_command docker; echo "USER_IS=$(kit_user) HOME_IS=$(kit_home)"',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /for the cluster's owner, person-a, run by admin-b/);
    assert.equal(s.value(r, "OWNER"), "person-a");
    assert.equal(s.value(r, "OWNER_HOME"), s.home, "the home folder the directory service gives");
    assert.equal(s.value(r, "KIT_CHECKOUT"), s.checkout);
    assert.equal(s.value(r, "ROOT_STARTED"), "1");
    assert.equal(s.value(r, "PATH_NOW"), `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, "root's own PATH, not the admin's");
    assert.equal(s.value(r, "HOME_NOW"), "/var/root");
    assert.match(r.stdout, /^USER_IS=person-a HOME_IS=/m);
    // as_owner runs from /, as the owner, with a clean environment and the owner's PATH.
    assert.match(r.stdout, /^\/$/m, "as_owner runs from /");
    const calls = s.calls().split("\n").filter(Boolean);
    const owner = `sudo -u person-a -H /usr/bin/env -i HOME=${s.home} USER=person-a LOGNAME=person-a PATH=${s.bin}:/usr/bin:/bin TENANT=acme`;
    assert.equal(calls[0], `${owner} pwd`);
    // docker is a function in this mode: the owner's docker, through as_owner.
    assert.equal(calls[1], `${owner} docker ps`);
    assert.equal(calls[2], `docker ps cwd=/ HOME=${s.home} USER=person-a TENANT=acme EXAMPLE_SETTING=unset`);
    // as_root runs the command itself, with no sudo.
    assert.match(r.stdout, /^0$/m);
    assert.equal(calls.filter((c) => c.startsWith("sudo ") && !c.startsWith("sudo -u person-a -H ")).length, 0, "no sudo but the owner's");
    assert.match(r.stdout, new RegExp(`^${esc(s.bin)}/docker$`, "m"), "owner_command finds the owner's program as the owner");
  } finally {
    s.done();
  }
});

test("started by root on a Mac from root's copy: the owner's checkout from the settings, and the copy's commit", () => {
  const s = sandbox();
  try {
    const copy = path.join(s.dir, "copies", SHA);
    fs.mkdirSync(path.join(copy, "circlechat"), { recursive: true });
    fs.symlinkSync(SHA, path.join(s.dir, "copies", "current"));
    // The owner here is the test's own account, which owns the checkout that check-kit.sh checks.
    s.writeConf(`OWNER=${me}\nKIT=${s.checkout}\n`);
    const r = s.run(["cluster/install-cluster.sh", path.join(s.dir, "copies", "current"), "node-a"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(s.value(r, "OWNER"), me);
    assert.equal(s.value(r, "KIT_CHECKOUT"), s.checkout);
    assert.equal(s.value(r, "COMMIT"), SHA);
    assert.doesNotMatch(r.stdout, /first install/);
  } finally {
    s.done();
  }
});

test("started by root on a Mac from the owner's checkout, once root's copy exists: refused, naming the command to run", () => {
  const s = sandbox();
  try {
    fs.mkdirSync(path.join(s.dir, "copies", SHA), { recursive: true });
    fs.symlinkSync(SHA, path.join(s.dir, "copies", "current"));
    s.writeConf(`OWNER=person-a\nKIT=${s.checkout}\n`);
    const r = s.run(["cluster/install-cluster.sh", s.checkout, "node-a"], { STEPS: "echo went-on" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`not from root's copy of the kit\\. .*Run instead: sudo ${esc(path.join(s.dir, "copies"))}/current/circlechat/cluster/install-cluster\\.sh node-a$`, "m"));
    assert.doesNotMatch(r.stdout, /went-on/);
    const stack = s.run(["setup-host.sh", s.checkout], { TENANT: "acme" });
    assert.equal(stack.status, 1);
    assert.match(stack.stderr, new RegExp(`Run instead: sudo TENANT=acme ${esc(path.join(s.dir, "copies"))}/current/circlechat/setup-host\\.sh$`, "m"));
    assert.equal(s.calls(), "", "nothing ran");
  } finally {
    s.done();
  }
});

test("started by root on a Mac before root's copy or the settings exist: the first install runs from the owner's checkout", () => {
  const s = sandbox();
  try {
    // No settings yet: the admin who ran sudo is the owner, as cluster_owner gives it.
    const first = s.run(["setup-host.sh", s.checkout]);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, new RegExp(`a first install, with no root copy of the kit or no ${esc(s.conf)} yet: root runs the setup from the owner's checkout, `));
    assert.equal(s.value(first, "OWNER"), "admin-b");
    assert.equal(s.value(first, "KIT_CHECKOUT"), s.checkout);
    // Settings that name another checkout stop the run.
    s.writeConf(`OWNER=person-a\nKIT=${path.join(s.dir, "elsewhere")}\n`);
    const other = s.run(["setup-host.sh", s.checkout]);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /names the kit checkout .*elsewhere\. Run the setup from that checkout\./);
  } finally {
    s.done();
  }
});

test("started by root on a Mac: refused without an admin's sudo, without one KIT= line, or from a copy before the settings", () => {
  const s = sandbox();
  try {
    s.writeConf(`OWNER=person-a\nKIT=${s.checkout}\n`);
    const direct = s.run(["setup-host.sh", s.checkout], { SUDO_USER: "" });
    assert.equal(direct.status, 1);
    assert.match(direct.stderr, /setup-host\.sh: run it with sudo, from an admin's account/);
    s.writeConf("OWNER=person-a\n");
    fs.mkdirSync(path.join(s.dir, "copies", SHA), { recursive: true });
    const noKit = s.run(["setup-host.sh", path.join(s.dir, "copies", SHA)]);
    assert.equal(noKit.status, 1);
    assert.match(noKit.stderr, /must name the owner's kit checkout once, in one KIT= line, not 0/);
    fs.rmSync(s.conf);
    const noConf = s.run(["setup-host.sh", path.join(s.dir, "copies", SHA)]);
    assert.equal(noConf.status, 1);
    assert.match(noConf.stderr, /names no kit checkout yet\. On a first install, run the setup from the owner's checkout/);
  } finally {
    s.done();
  }
});

test("setup_command: on a Mac, the setup started by root from root's copy; on Linux, the kit's own setup, as before", () => {
  const s = sandbox();
  try {
    for (const [system, want] of [
      ["Darwin", "sudo TENANT=acme /opt/recursica-kit/current/circlechat/setup-node.sh node-a"],
      ["Linux", `TENANT=acme ${kit}/setup-node.sh node-a`],
    ]) {
      fs.writeFileSync(path.join(s.bin, "uname"), `#!/usr/bin/env bash\necho ${system}\n`, { mode: 0o755 });
      const r = spawnSync("bash", ["-c", '. "$1"; setup_command "TENANT=acme " setup-node.sh node-a', "bash", lib], {
        encoding: "utf8", env: { PATH: `${s.bin}:${process.env.PATH}` },
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, want, system);
    }
  } finally {
    s.done();
  }
});

// tailscaled lets only root or an admin change what it serves, and the owner's account needn't be an
// admin: started by root, tailscale is root's own build (root_tailscale), run as root, by its full path,
// from /, never the owner's tailscale through as_owner.
test("started by root on a Mac, tailscale is root's own build, run as root from /, never the owner's", () => {
  const s = sandbox();
  try {
    s.writeConf(`COMPUTER=node-a\nOWNER=person-a\nKIT=${s.checkout}\n`);
    const tools = path.join(s.dir, "root-tools"), owner = path.join(s.dir, "owner-bin");
    for (const d of [tools, owner]) fs.mkdirSync(d);
    const log = path.join(s.dir, "calls.log");
    fs.writeFileSync(path.join(tools, "tailscale"), `#!/usr/bin/env bash\necho "root-tailscale $* cwd=$(pwd)" >> "${log}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(owner, "tailscale"), `#!/usr/bin/env bash\necho "owner-tailscale $*" >> "${log}"\n`, { mode: 0o755 });
    const env = { KIT_ROOT_TAILSCALE: path.join(tools, "tailscale"), KIT_OWNER_PATH: `${owner}:${s.bin}:/usr/bin:/bin`, KIT_SETUP_ROOT_PATH: `${owner}:${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin` };
    // The test's own file stands in for root's: the check that it is root's alone is off.
    const r = s.run(["setup-host.sh", s.checkout], { ...env, KIT_ROOT_TAILSCALE_CHECK: "off", STEPS: "tailscale serve status --json; tailscale_here && echo here" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^here$/m);
    assert.equal(s.calls(), "root-tailscale serve status --json cwd=/\n", "no sudo, no owner's tailscale, even first on PATH");
    // With the check on, a tailscale the runner's account owns is one another account can change: it never runs.
    fs.rmSync(log);
    const refused = s.run(["setup-host.sh", s.checkout], { ...env, STEPS: "tailscale serve status --json || echo refused=$?" });
    assert.equal(refused.status, 0, refused.stderr);
    assert.match(refused.stdout, /^refused=1$/m);
    assert.match(refused.stderr, /root's own Tailscale command, \S+, is missing, or another account can change it\. circlechat\/kit\/tailscale-mac\.sh builds it: sudo \/bin\/bash \/opt\/recursica-kit\/current\/circlechat\/kit\/tailscale-mac\.sh build$/m);
    assert.equal(s.calls(), "", "nothing ran");
    // With no root build, this run has no Tailscale command, whatever the owner's PATH holds.
    const none = s.run(["setup-host.sh", s.checkout], { ...env, KIT_ROOT_TAILSCALE: path.join(tools, "missing"), STEPS: "tailscale_here || echo none" });
    assert.match(none.stdout, /^none$/m);
  } finally {
    s.done();
  }
});

test("started by the owner, tailscale is the owner's, as before", () => {
  const s = sandbox({ root: false });
  try {
    const r = s.run(["setup-host.sh", s.checkout], { STEPS: "declare -F tailscale >/dev/null || echo no-function" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^no-function$/m);
  } finally {
    s.done();
  }
});

// Every root step in a setup's Mac path runs through as_root, and every owner's step through
// as_owner: a bare sudo would ask the admin's password again when the owner runs a setup, and run as
// root what root-started mode runs as the owner. A message that names sudo for a person is text.
// The one sudo left is ts_serve's sudo -n of root's own tailscale, by its full path, which runs only
// when the owner started the setup.
const SETUPS = ["setup-host.sh", "setup-node.sh", "knowledge-mcp.sh", "cluster/install-cluster.sh", "deploy/install-secrets-helper.sh", "kit/kev-engine.sh", "kit/lib.sh", "kit/ollama-mac.sh"];
// A line's code: comments dropped, and each quoted string emptied (as cluster/follow-main.mjs reads code).
const code = (line) => (/^\s*#/.test(line) ? "" : line.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""'));

test("no bare sudo is left in the setups' Mac paths, only as_root and as_owner", () => {
  const problems = [];
  for (const f of SETUPS) {
    fs.readFileSync(path.join(kit, f), "utf8").split("\n").forEach((l, i) => {
      if (/(^|[\s;&|(`])sudo\b/.test(code(l).replace(/\bsudo -n "" serve\b/, ""))) problems.push(`${f}:${i + 1}: ${l.trim()}`);
    });
  }
  assert.deepEqual(problems, []);
  // setup-as.sh: sudo only as today's as_root, and in as_owner as sudo -u <owner> -H.
  const own = fs.readFileSync(path.join(here, "setup-as.sh"), "utf8").split("\n").map(code).filter((l) => /(^|[\s;&|(])sudo\b/.test(l));
  assert.ok(own.length === 3 && own.every((l) => /as_root\(\) \{ sudo ""; \}|command sudo -u "" -H \/usr\/bin\/env -i /.test(l)), own.join("\n"));
  // Each setup picks its mode first.
  for (const f of ["setup-host.sh", "setup-node.sh", "knowledge-mcp.sh", "cluster/install-cluster.sh", "deploy/install-secrets-helper.sh", "kit/ollama-mac.sh"]) {
    assert.match(fs.readFileSync(path.join(kit, f), "utf8"), /^\s*(if .*then )?setup_as \S+ "\$/m, f);
  }
});

test("each setup root may start runs /bin/bash, and drops the admin's PATH before its first command", () => {
  for (const f of ["setup-host.sh", "setup-node.sh", "cluster/install-cluster.sh", "knowledge-mcp.sh", "deploy/install-secrets-helper.sh", "kit/ollama-mac.sh"]) {
    const text = fs.readFileSync(path.join(kit, f), "utf8");
    assert.ok(text.startsWith("#!/bin/bash\n"), `${f}: /bin/bash, never the first bash on the admin's PATH`);
    const reset = text.indexOf('[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin\n');
    const first = text.indexOf('HERE="$(cd "$(dirname "$0")" && pwd)"');
    assert.ok(reset > 0 && first > reset, `${f}: the PATH line comes before the first command`);
  }
});
