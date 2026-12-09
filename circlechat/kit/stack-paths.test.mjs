// kit/stack-paths.{mjs,sh}: the cluster's own site.json is SITE_FILE when root keeps it outside the
// owner's home, such as /opt/cluster-environment/site.json, and the stack folder's otherwise. The
// tests point CLUSTER_CONF at a file of their own, and CLUSTER_CONF_ROOT_UID at the test's own
// account, which stands in for root. The last test reads the kit's code: no reader of the cluster's
// site.json may build the old path by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clusterSiteFile, isTenantDir, siteFile, siteFileSetting, stackSiteFile } from "./stack-paths.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const circlechat = path.dirname(here);
const me = String(process.getuid());
const SETTING = "/opt/cluster-environment/site.json";

function scratch() {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "stack-paths-"));
  const home = path.join(dir, "home");
  fs.mkdirSync(path.join(home, "recursica-stack"), { recursive: true });
  fs.mkdirSync(path.join(home, "tenants", "acme", "stack"), { recursive: true });
  const conf = path.join(dir, "agent-cluster.conf");
  return { dir, home, conf };
}

function writeConf(conf, lines, mode = 0o644) {
  fs.writeFileSync(conf, `${lines.join("\n")}\n`);
  fs.chmodSync(conf, mode);
}

/** Sources stack-paths.sh and runs one of its functions. */
function sh(fn, args, env) {
  const script = `. "$1"; shift; "$@"`;
  const r = spawnSync("bash", ["-c", script, "bash", path.join(here, "stack-paths.sh"), fn, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, CLUSTER_CONF_ROOT_UID: me, ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("with no SITE_FILE anywhere, every reader reads the stack folder's site.json, as before", () => {
  const { home, conf } = scratch();
  const env = { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me };
  assert.equal(siteFileSetting({ env }), "");
  assert.equal(clusterSiteFile(home, { env }), siteFile(home));
  assert.equal(stackSiteFile(path.join(home, "recursica-stack"), { env }), path.join(home, "recursica-stack", "site.json"));
  writeConf(conf, ["OWNER=example", "OWNER_HOME=/Users/example"]);
  assert.equal(siteFileSetting({ env }), "");
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf }), path.join(home, "recursica-stack", "site.json"));
  assert.equal(sh("stack_site_file", [path.join(home, "recursica-stack")], { CLUSTER_CONF: conf }), path.join(home, "recursica-stack", "site.json"));
});

test("SITE_FILE in root's conf is the cluster's site.json, and never the owner's home", () => {
  const { home, conf } = scratch();
  writeConf(conf, ["OWNER=example", `SITE_FILE=${SETTING}`]);
  const env = { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me };
  assert.equal(siteFileSetting({ env }), SETTING);
  assert.equal(clusterSiteFile(home, { env }), SETTING);
  assert.equal(stackSiteFile(path.join(home, "recursica-stack"), { env }), SETTING);
  assert.equal(sh("site_file_setting", [], { CLUSTER_CONF: conf }), SETTING);
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf }), SETTING);
  assert.equal(sh("stack_site_file", [path.join(home, "recursica-stack")], { CLUSTER_CONF: conf }), SETTING);
});

test("a client or demo stack's site.json is always its own", () => {
  const { home, conf } = scratch();
  writeConf(conf, [`SITE_FILE=${SETTING}`]);
  const env = { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me };
  const tenant = path.join(home, "tenants", "acme", "stack");
  assert.ok(isTenantDir(tenant));
  assert.ok(!isTenantDir(path.join(home, "recursica-stack")));
  assert.equal(stackSiteFile(tenant, { env }), path.join(tenant, "site.json"));
  assert.equal(sh("stack_site_file", [tenant], { CLUSTER_CONF: conf }), path.join(tenant, "site.json"));
});

test("SITE_FILE in the environment comes first: root's jobs read the conf into theirs", () => {
  const { home, conf } = scratch();
  writeConf(conf, ["SITE_FILE=/opt/other/site.json"]);
  const env = { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me, SITE_FILE: SETTING };
  assert.equal(clusterSiteFile(home, { env }), SETTING);
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf, SITE_FILE: SETTING }), SETTING);
  // The last line of the conf wins, as a shell reading it would.
  writeConf(conf, ["SITE_FILE=/opt/other/site.json", `SITE_FILE=${SETTING}`]);
  assert.equal(siteFileSetting({ env: { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me } }), SETTING);
  assert.equal(sh("site_file_setting", [], { CLUSTER_CONF: conf }), SETTING);
});

test("a conf that isn't root's own, a link, or a SITE_FILE that is no plain full path is ignored", () => {
  const { dir, home, conf } = scratch();
  const fallback = siteFile(home);
  // Writable by its group: not root's alone.
  writeConf(conf, [`SITE_FILE=${SETTING}`], 0o664);
  assert.equal(clusterSiteFile(home, { env: { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me } }), fallback);
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf }), path.join(home, "recursica-stack", "site.json"));
  // Owned by another account than the one standing in for root.
  writeConf(conf, [`SITE_FILE=${SETTING}`]);
  const other = String(Number(me) + 1);
  assert.equal(clusterSiteFile(home, { env: { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: other } }), fallback);
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: other }), path.join(home, "recursica-stack", "site.json"));
  // A link to a good file.
  const link = path.join(dir, "link.conf");
  fs.symlinkSync(conf, link);
  assert.equal(clusterSiteFile(home, { env: { CLUSTER_CONF: link, CLUSTER_CONF_ROOT_UID: me } }), fallback);
  assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: link }), path.join(home, "recursica-stack", "site.json"));
  // Not a full path, or a path with a space or a parent step.
  for (const bad of ["site.json", "/opt/a b/site.json", "/opt/../etc/site.json", "$(id)"]) {
    writeConf(conf, [`SITE_FILE=${bad}`]);
    assert.equal(clusterSiteFile(home, { env: { CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: me } }), fallback, bad);
    assert.equal(sh("cluster_site_file", [home], { CLUSTER_CONF: conf }), path.join(home, "recursica-stack", "site.json"), bad);
  }
});

// Each file below may still build a site.json path from a folder, with the reason. Every other
// reader of the cluster's site.json goes through clusterSiteFile or stackSiteFile
// (cluster_site_file or stack_site_file in a shell script), so a new reader can't read the owner's
// home once SITE_FILE is set.
const ALLOWED = {
  "kit/stack-paths.mjs": "the helpers themselves",
  "cluster/monitor.mjs": "the client and demo stacks' own site.json files",
  "kit/stack-site.mjs": "the client and demo stacks' own site.json files",
  "tenant/offboard.sh": "the client stack being archived",
  "deploy/apply-secrets.sh": "a client stack's own; the cluster's comes from cluster_site, its own copy of the rule",
  "cluster/security-check.mjs": "the owner's, only when the conf it reads has no SITE_FILE",
  "cluster/firewall/pf-apply-tailnet.sh": "the owner's, only when the conf has no SITE_FILE",
  "migrate-off-1x.sh": "the folder it moves",
  "recursicachat/stack-backup.sh": "the backup keeps the owner's copy until its own change, before that copy goes",
  "recursicachat/stack-restore-test.sh": "restores what stack-backup.sh backs up",
};
const DIRECT = [
  /\bsiteFile\(\s*[^,()]+\)/, // siteFile(home): the stack folder's, never SITE_FILE
  /path\.join\([^)]*"site\.json"\)/,
  /stack_dir "\$[A-Za-z_]+"\)\/site\.json/,
  /\$\{?[A-Z_]*DIR\}?\/site\.json/,
];

function codeFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!["archived", "ci", "node_modules"].includes(e.name)) codeFiles(p, out); }
    else if (/\.(mjs|sh)$/.test(e.name) && !e.name.endsWith(".test.mjs")) out.push(p);
  }
  return out;
}

test("no reader of the cluster's site.json builds its path from the owner's stack folder", () => {
  const found = [];
  for (const f of codeFiles(circlechat)) {
    const rel = path.relative(circlechat, f);
    if (ALLOWED[rel]) continue;
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(#|\/\/|\*)/.test(line)) return;
      if (DIRECT.some((re) => re.test(line))) found.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(found, [], "read the cluster's site.json with clusterSiteFile or stackSiteFile (kit/stack-paths.mjs), or cluster_site_file or stack_site_file (kit/stack-paths.sh)");
  for (const rel of Object.keys(ALLOWED)) assert.ok(fs.existsSync(path.join(circlechat, rel)), `${rel} is listed in ALLOWED but is gone: take it out`);
});
