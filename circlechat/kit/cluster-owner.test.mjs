// kit/cluster-owner.sh: root's installers take the cluster's owner from /etc/agent-cluster.conf, never
// from the account that ran sudo. The tests point CLUSTER_CONF at a file of their own, and
// CLUSTER_CONF_ROOT_UID at the test's own account, which stands in for root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "cluster-owner.sh");
const me = String(process.getuid());

/** Sources cluster-owner.sh, runs cluster_owner, then prints OWNER=<owner>. */
function owner(env) {
  const script = `. "$1"; cluster_owner example-install.sh; echo "OWNER=$OWNER"`;
  return spawnSync("bash", ["-c", script, "bash", lib], { encoding: "utf8", env: { PATH: process.env.PATH, CLUSTER_CONF_ROOT_UID: me, ...env } });
}

/** A folder with a cluster settings file holding the text given, mode 644. */
function withConf(text, fn, mode = 0o644) {
  const dir = mkdtempSync(join(tmpdir(), "cluster-owner-"));
  try {
    const conf = join(dir, "agent-cluster.conf");
    writeFileSync(conf, text);
    chmodSync(conf, mode);
    return fn(conf, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CONF = "COMPUTER=node-a\nOWNER=person-a\nKIT=/Users/person-a/recursica-knowledge\n";

test("cluster_owner: the owner the cluster's settings name, whoever ran sudo, and says who ran it", () => {
  withConf(CONF, (conf) => {
    const r = owner({ CLUSTER_CONF: conf, SUDO_USER: "admin-b" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^example-install\.sh: for the cluster's owner, person-a, run by admin-b$/m);
    assert.match(r.stdout, /^OWNER=person-a$/m);
    const same = owner({ CLUSTER_CONF: conf, SUDO_USER: "person-a" });
    assert.equal(same.status, 0, same.stderr);
    assert.equal(same.stdout, "OWNER=person-a\n", "the owner's own run says nothing more");
  });
});

test("cluster_owner: an OWNER the caller set must be the cluster's owner", () => {
  withConf(CONF, (conf) => {
    const ok = owner({ CLUSTER_CONF: conf, SUDO_USER: "admin-b", OWNER: "person-a" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^OWNER=person-a$/m);
    const other = owner({ CLUSTER_CONF: conf, SUDO_USER: "admin-b", OWNER: "admin-b" });
    assert.equal(other.status, 1);
    assert.match(other.stderr, /example-install\.sh: OWNER is admin-b, but the cluster's owner is person-a/);
    assert.doesNotMatch(other.stdout, /OWNER=/);
  });
});

test("cluster_owner: with no cluster settings yet, a first install's owner is the account that ran sudo", () => {
  const r = owner({ CLUSTER_CONF: "/nonexistent/agent-cluster.conf", SUDO_USER: "person-a" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "OWNER=person-a\n");
});

test("cluster_owner: a person runs it with sudo; root's own shell or no sudo is refused", () => {
  withConf(CONF, (conf) => {
    for (const env of [{}, { SUDO_USER: "" }, { SUDO_USER: "root" }]) {
      const r = owner({ CLUSTER_CONF: conf, ...env });
      assert.equal(r.status, 1, JSON.stringify(env));
      assert.match(r.stderr, /example-install\.sh: run it with sudo, from an admin's account/);
    }
  });
});

test("cluster_owner: settings it can't trust stop it, and nothing falls back to the account that ran sudo", () => {
  const cases = [
    ["group-writable", CONF, 0o664, /must be root's, with no write for its group or others/],
    ["writable by others", CONF, 0o646, /must be root's, with no write for its group or others/],
    ["two owners", `${CONF}OWNER=admin-b\n`, 0o644, /must name the cluster's owner once, in one OWNER= line, not 2/],
    ["no owner", "COMPUTER=node-a\n", 0o644, /must name the cluster's owner once, in one OWNER= line, not 0/],
    ["root", "OWNER=root\n", 0o644, /names no account as the cluster's owner, or names root/],
    ["a bad name", "OWNER=person a\n", 0o644, /names no account as the cluster's owner, or names root/],
    ["an empty name", "OWNER=\n", 0o644, /names no account as the cluster's owner, or names root/],
  ];
  for (const [what, text, mode, message] of cases) {
    withConf(text, (conf) => {
      const r = owner({ CLUSTER_CONF: conf, SUDO_USER: "admin-b" });
      assert.equal(r.status, 1, what);
      assert.match(r.stderr, message, what);
      assert.doesNotMatch(r.stdout, /OWNER=/, what);
    }, mode);
  }
  withConf(CONF, (conf) => {
    const r = owner({ CLUSTER_CONF: conf, SUDO_USER: "admin-b", CLUSTER_CONF_ROOT_UID: String(Number(me) + 1) });
    assert.equal(r.status, 1, "another account's file");
    assert.match(r.stderr, /must be root's/);
  });
  withConf(CONF, (conf, dir) => {
    const link = join(dir, "link.conf");
    symlinkSync(conf, link);
    const r = owner({ CLUSTER_CONF: link, SUDO_USER: "admin-b" });
    assert.equal(r.status, 1, "a link");
    assert.match(r.stderr, /must be a plain file, never a link/);
  });
});

test("rc_reader: as root, an OWNER that isn't the cluster's owner is refused", () => {
  withConf(CONF, (conf) => {
    const script = `. "$1"; rc_reader "$2"; as_owner echo reader-set`;
    const run = (OWNER) => spawnSync("bash", ["-c", script, "bash", join(here, "rc-server.sh"), dirname(here)],
      { encoding: "utf8", env: { PATH: process.env.PATH, OWNER, CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me, SITE: "/nonexistent/site.json", KIT_NODE: process.execPath } });
    const other = run("admin-b");
    assert.equal(other.status, 2);
    assert.match(other.stdout, /As root, OWNER must be the cluster's owner, person-a \(\S+agent-cluster\.conf\), not admin-b\./);
    assert.doesNotMatch(other.stdout, /reader-set/);
  });
});

test("root's installers take the owner from kit/cluster-owner.sh, never from SUDO_USER", () => {
  for (const f of ["../recursicachat/install.sh", "../forgejo/install.sh", "../gateway/install-tenant.sh"]) {
    const text = readFileSync(join(here, f), "utf8");
    assert.match(text, /^\. "\$KIT\/kit\/cluster-owner\.sh"$/m, f);
    assert.match(text, /^cluster_owner \S+$/m, f);
    assert.doesNotMatch(text, /OWNER="\$\{SUDO_USER/, f);
  }
});
