// The stack's folders on one computer, for the kit's node code. kit/stack-paths.sh holds the same
// rules for the shell scripts.
//
//   - The stack's folder holds site.json, .env, model-keys.env, kit-out/ and gateway-state/:
//     ~/recursica-stack for the cluster's own stack, and ~/tenants/<name>/stack for a client or demo
//     stack.
//   - The agents' workspace holds the app's checkout and the agents' files: ~/recursica-workspace,
//     and ~/tenants/<name>/workspace for a client or demo stack.
//
// CircleChat 1.x named the folders ~/circlechat, ~/tenants/<name>/circlechat and
// ~/circlechat-workspace. A computer keeps the old names until a person runs
// circlechat/migrate-off-1x.sh. So each folder is the new one when the new one exists, else the
// old one when the old one exists, else the new one.
import fs from "node:fs";
import path from "node:path";

export const STACK_FOLDER = "recursica-stack";
export const OLD_STACK_FOLDER = "circlechat";
export const TENANT_STACK_FOLDER = "stack";
export const WORKSPACE_FOLDER = "recursica-workspace";
export const OLD_WORKSPACE_FOLDER = "circlechat-workspace";

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// The new folder when the new one exists, else the old one when the old one exists, else the new one.
export const pick = (fresh, old) => (isDir(fresh) || !isDir(old) ? fresh : old);

// The stack's folder: the cluster's own stack, or the client or demo stack <tenant>.
export function stackDir(home, tenant = "") {
  if (tenant) return pick(path.join(home, "tenants", tenant, TENANT_STACK_FOLDER), path.join(home, "tenants", tenant, OLD_STACK_FOLDER));
  return pick(path.join(home, STACK_FOLDER), path.join(home, OLD_STACK_FOLDER));
}

// The stack's site.json, in the stack's folder. For the cluster's own stack, read clusterSiteFile:
// root may keep that file outside the owner's home.
export const siteFile = (home, tenant = "") => path.join(stackDir(home, tenant), "site.json");

// /etc/agent-cluster.conf, root's own settings file, which install-cluster.sh writes.
export const CLUSTER_CONF = "/etc/agent-cluster.conf";
// A setting's path: absolute, of plain names only.
export const isSettingPath = (v) => /^(\/[A-Za-z0-9_][A-Za-z0-9._-]*)+$/.test(String(v ?? ""));

// SITE_FILE: the cluster's own site.json, when root keeps it outside the owner's stack folder, such
// as /opt/cluster-environment/site.json (the harness's environment.sh site cluster). From env when
// set there: root's jobs read /etc/agent-cluster.conf into theirs. Else from the file itself, only
// when it is root's own: a plain file, never a link, with no write for group or others. "" when
// neither sets it, so every reader then reads the stack folder's site.json, as before the setting.
//   env.CLUSTER_CONF and env.CLUSTER_CONF_ROOT_UID move the file and its owner, for the tests.
//   fsx: { lstat, read }, for the tests
export function siteFileSetting({ env = process.env, fsx = { lstat: fs.lstatSync, read: (f) => fs.readFileSync(f, "utf8") } } = {}) {
  if (env.SITE_FILE) return isSettingPath(env.SITE_FILE) ? env.SITE_FILE : "";
  const conf = env.CLUSTER_CONF || CLUSTER_CONF;
  let st;
  try { st = fsx.lstat(conf); } catch { return ""; }
  if (!st.isFile() || st.uid !== Number(env.CLUSTER_CONF_ROOT_UID ?? 0) || (st.mode & 0o022) !== 0) return "";
  let text = "";
  try { text = fsx.read(conf); } catch { return ""; }
  const all = [...text.matchAll(/^SITE_FILE=(.*)$/gm)];
  const v = all.length ? all[all.length - 1][1].trim() : "";
  return isSettingPath(v) ? v : "";
}

// The cluster's own site.json: SITE_FILE when set, else the one in the owner's stack folder.
export const clusterSiteFile = (home, opts) => siteFileSetting(opts) || siteFile(home);

// Whether a stack folder is a client or demo stack's, ~/tenants/<name>/stack (or its 1.x name).
export const isTenantDir = (dir) => /(^|\/)tenants\/[^/]+\/[^/]+/.test(dir);

// The site.json of the stack whose folder is dir: a client or demo stack's own, or the cluster's own
// (clusterSiteFile) for the cluster's stack folder.
export const stackSiteFile = (dir, opts) => (isTenantDir(dir) ? path.join(dir, "site.json") : siteFileSetting(opts) || path.join(dir, "site.json"));

// The agents' workspace of the stack.
export function workspaceDir(home, tenant = "") {
  if (tenant) return path.join(home, "tenants", tenant, "workspace");
  return pick(path.join(home, WORKSPACE_FOLDER), path.join(home, OLD_WORKSPACE_FOLDER));
}

// Each client or demo stack in ~/tenants, as { tenant, dir }. A stack whose encrypted disk image is
// locked has neither folder, and gets the new folder's path.
export function tenantStacks(home) {
  const tenants = path.join(home, "tenants");
  if (!isDir(tenants)) return [];
  return fs.readdirSync(tenants).sort().filter((t) => isDir(path.join(tenants, t))).map((tenant) => ({ tenant, dir: stackDir(home, tenant) }));
}

// The tenant of a stack folder, or "" for the cluster's own stack.
export function tenantOf(home, dir) {
  const parent = path.dirname(dir);
  return path.dirname(parent) === path.join(home, "tenants") ? path.basename(parent) : "";
}
