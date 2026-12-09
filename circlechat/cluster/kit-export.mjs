// Root's own copy of the kit. Root's services run the kit from /opt/recursica-kit/current, never from
// the owner's checkout: the owner's account can change the checkout, git's objects in it and git
// itself, and code root runs from there would run with root's powers. The export is one verified
// commit, written by root, that no other account can change.
//
// Each hour, on every computer, the update job (updater.mjs) runs this step as root, after the
// follow step and before the restarts:
//   1. As the owner, git names the checkout's commit (rev-parse HEAD). Nothing new: `current`
//      already names that commit, and the step ends.
//   2. The checkout's origin must name the kit's repo, KIT_REPO in /etc/agent-cluster.conf
//      (kit-repo.mjs). Another origin stops the step, and the cluster's channel gets one alert.
//   3. GitHub must show the commit as verified and on main in the kit's repo (root-copies.mjs
//      verifiedOnMain). Any other commit stops the step, and the channel hears once.
//   4. As the owner, git cat-file --batch reads the commit, each folder and each file. Root checks
//      each object against the object's id, so a changed object, a replace ref or a changed git
//      stops the step: the export holds exactly the commit GitHub verified. A link or a submodule in
//      the commit stops the step too: the export holds plain files and folders only.
//   5. Root writes the files into a new folder, /opt/recursica-kit/<commit>, with root as the owner
//      of every file and folder, mode 644 or 755, and .kit-export.json with the commit. A file
//      with the same bytes as in the last export keeps that export's change time, so restarts.mjs
//      restarts only the services whose code changed.
//   6. The switch: a new link, mode 755, renamed over `current` in one step. A running service keeps the
//      export it started from (cluster/kit-run.sh resolves the link at the start), until the
//      restart step restarts the service.
//   7. The last KEEP exports stay, so a service that started on an older export still runs. Older
//      exports, and any folder a failed run left, are removed.
// A failed export leaves `current` as it was, and the next hour tries again.
//
//   node kit-export.mjs once     the export once, for install-cluster.sh and setup-host.sh, with the
//                                settings in the environment (OWNER, KIT) and the kit's repo from
//                                /etc/agent-cluster.conf, or KIT_REPO before the file exists. Prints
//                                the export's folder. Posts nothing. With KIT_EXPORT_UNVERIFIED=1,
//                                the run skips the origin and GitHub's check, for a commit that
//                                isn't on main yet, such as CI's: only a person with sudo starts
//                                this run, and the hourly step never skips the check. Each object is
//                                still checked against its id.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gitAsOwner } from "./follow-main.mjs";
import { originOk, kitRepo as readKitRepo, DEFAULT_KIT_REPO } from "./kit-repo.mjs";
import { notice } from "./notice.mjs";
import { objectId, treeEntries, verifiedOnMain } from "./root-copies.mjs";
import { isMain } from "../kit/main-module.mjs";

export const EXPORT_ROOT = "/opt/recursica-kit";
export const CURRENT = "current";
export const MARK = ".kit-export.json";
export const KEEP = 3;
const FULL_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const short = (id) => String(id).slice(0, 7);
// The ids one git cat-file --batch call reads: enough for any folder, and a small call each.
const BATCH = 500;

/**
 * The objects in the output of git cat-file --batch: a Map of id to { type, bytes }. An id git
 * doesn't have ("<id> missing") is left out.
 */
export function parseBatch(buf) {
  const out = new Map();
  let i = 0;
  while (i < buf.length) {
    const nl = buf.indexOf(0x0a, i);
    if (nl < 0) throw new Error("git cat-file gave a broken header");
    const [id, type, size] = buf.toString("latin1", i, nl).split(" ");
    if (type === "missing" || size === undefined) { i = nl + 1; continue; }
    const n = Number(size);
    if (!Number.isInteger(n) || n < 0 || nl + 1 + n > buf.length) throw new Error(`git cat-file gave a broken size for ${short(id)}`);
    out.set(id, { type, bytes: buf.subarray(nl + 1, nl + 1 + n) });
    i = nl + 1 + n + 1;
  }
  return out;
}

// A name git may hold in a folder, and that writes inside the export.
const SAFE_NAME = (name) => name !== "" && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\0") && name !== ".git";

/**
 * Every file of the commit: [{ file, mode, bytes }], file a repo path, mode "100644" or "100755".
 * Each object's bytes must match the object's id. Throws on a link, a submodule, an unsafe name, a
 * missing object, or an object that doesn't match.
 *   batch(ids): the bytes of git cat-file --batch for the ids
 */
export function commitFiles({ commit, batch }) {
  if (!FULL_ID.test(commit)) throw new Error(`"${commit}" is not a full commit id`);
  const algo = commit.length === 64 ? "sha256" : "sha1";
  const read = (ids, type) => {
    const got = new Map();
    for (let i = 0; i < ids.length; i += BATCH) {
      const part = ids.slice(i, i + BATCH);
      for (const [id, o] of parseBatch(batch(part))) got.set(id, o);
    }
    for (const id of ids) {
      const o = got.get(id);
      if (!o) throw new Error(`git has no ${type} ${short(id)}`);
      if (o.type !== type || objectId(type, o.bytes, algo) !== id) throw new Error(`git's ${type} ${short(id)} doesn't match the ${type}'s id`);
    }
    return got;
  };
  const tree = read([commit], "commit").get(commit).bytes.toString("latin1").match(/^tree ([0-9a-f]+)\n/)?.[1];
  if (!tree) throw new Error(`commit ${short(commit)} names no tree`);
  const files = [];
  let level = [{ dir: "", id: tree }];
  while (level.length) {
    const trees = read([...new Set(level.map((t) => t.id))], "tree");
    const next = [];
    for (const t of level) {
      for (const e of treeEntries(trees.get(t.id).bytes, commit.length / 2)) {
        const file = t.dir ? `${t.dir}/${e.name}` : e.name;
        if (!SAFE_NAME(e.name)) throw new Error(`the kit at ${short(commit)} has a name the export can't write: ${JSON.stringify(file)}`);
        if (e.mode === "40000") next.push({ dir: file, id: e.id });
        else if (e.mode === "100644" || e.mode === "100755") files.push({ file, mode: e.mode, id: e.id });
        else throw new Error(`the kit at ${short(commit)} has ${e.mode === "120000" ? "a link" : e.mode === "160000" ? "a submodule" : `an entry of mode ${e.mode}`} at ${file}. The export holds plain files and folders only`);
      }
    }
    level = next;
  }
  const blobs = read([...new Set(files.map((f) => f.id))], "blob");
  return files.map(({ file, mode, id }) => ({ file, mode, bytes: blobs.get(id).bytes }));
}

/**
 * Why root alone doesn't control the path, or null when root does: the path and each folder above
 * it belong to root, and neither the group nor other accounts can change one, both on the path as
 * written and after every link (kit/lib.sh root_only_path does the same in the shell).
 *   folder: true when the path itself must be a real folder
 *   fsx: { lstatSync, realpathSync } for the tests
 */
export function rootOnly(p0, { folder = true, fsx = fs } = {}) {
  let real;
  try { real = fsx.realpathSync(p0); } catch { return `${p0} is missing`; }
  for (const start of [path.resolve(p0), real]) {
    let p = start;
    for (let leaf = true; ; leaf = false) {
      let st;
      try { st = fsx.lstatSync(p); } catch { return `${p} is missing`; }
      if (leaf && folder && start === real && !st.isDirectory()) return `${p} is not a real folder`;
      if (st.uid !== 0) return `${p} doesn't belong to root`;
      // A link's own mode means nothing; its folder and its target are checked.
      if (!st.isSymbolicLink() && (st.mode & 0o022) !== 0) return `the group or other accounts can change ${p}`;
      const up = path.dirname(p);
      if (up === p) break;
      p = up;
    }
  }
  return null;
}

/**
 * The full path of a tool that root may run: the first `name` in the PATH whose file only root can
 * change, or null. A copy in a folder another account can change, such as Homebrew's, is passed by.
 */
export function rootTool(name, pathEnv = process.env.PATH ?? "", fsx = fs) {
  for (const dir of pathEnv.split(":").filter(Boolean)) {
    const f = path.join(dir, name);
    let st; try { st = fsx.statSync(f); } catch { continue; }
    if (st.isFile() && (st.mode & 0o111) && rootOnly(f, { folder: false, fsx }) === null) return f;
  }
  return null;
}

/** The commit `current` names, or "" with no export. */
export function currentCommit(root = EXPORT_ROOT, fsx = fs) {
  try {
    const name = fsx.readlinkSync(path.join(root, CURRENT));
    return FULL_ID.test(name) ? name : "";
  } catch { return ""; }
}

/**
 * Writes the export of the commit and switches `current` to it. Returns the export's folder.
 *   files: commitFiles's answer
 *   earlier: folders whose files lend their change time to a file with the same bytes, newest first:
 *     the last export, then the checkout. Only a plain file's bytes and change time are read.
 *   fsx, now: for the tests; owner: { uid, gid } of every file, root's by default
 */
export function writeExport({ root = EXPORT_ROOT, commit, files, earlier = [], fsx = fs, now = () => new Date(), owner = { uid: 0, gid: 0 } }) {
  const problem = rootOnly(root, { fsx });
  if (problem && owner.uid === 0) throw new Error(`the export's folder isn't root's alone: ${problem}`);
  const dest = path.join(root, commit);
  if (!fsx.existsSync(path.join(dest, MARK))) {
    fsx.rmSync(dest, { recursive: true, force: true });
    const tmp = path.join(root, `.${commit}.new-${randomBytes(6).toString("hex")}`);
    try {
      fsx.mkdirSync(tmp, { mode: 0o700 });
      const dirs = new Set();
      for (const f of files) {
        const out = path.join(tmp, f.file);
        const parts = f.file.split("/").slice(0, -1);
        for (let i = 1; i <= parts.length; i++) {
          const d = path.join(tmp, ...parts.slice(0, i));
          if (!dirs.has(d)) { fsx.mkdirSync(d, { mode: 0o755 }); dirs.add(d); }
        }
        const fd = fsx.openSync(out, "wx", 0o600);
        try {
          fsx.writeSync(fd, f.bytes);
          fsx.fchownSync(fd, owner.uid, owner.gid);
          fsx.fchmodSync(fd, f.mode === "100755" ? 0o755 : 0o644);
        } finally { fsx.closeSync(fd); }
        const same = earlier.map((e) => path.join(e, f.file)).find((p) => {
          try { const st = fsx.lstatSync(p); return st.isFile() && st.size === f.bytes.length && Buffer.compare(fsx.readFileSync(p), f.bytes) === 0; } catch { return false; }
        });
        // Seconds as a number keep the time below a millisecond, which a Date drops.
        if (same) { const t = fsx.statSync(same).mtimeMs / 1000; fsx.utimesSync(out, t, t); }
      }
      fsx.writeFileSync(path.join(tmp, MARK), `${JSON.stringify({ commit, exported: now().toISOString() })}\n`, { mode: 0o644 });
      for (const d of [...dirs, tmp]) { fsx.chownSync(d, owner.uid, owner.gid); fsx.chmodSync(d, 0o755); }
      fsx.chownSync(path.join(tmp, MARK), owner.uid, owner.gid);
      fsx.renameSync(tmp, dest);
    } catch (e) { fsx.rmSync(tmp, { recursive: true, force: true }); throw e; }
  }
  const link = path.join(root, `.${CURRENT}.new-${randomBytes(6).toString("hex")}`);
  fsx.symlinkSync(commit, link);
  try {
    fsx.lchownSync(link, owner.uid, owner.gid);
    // A new link takes its mode from the umask of whoever ran the export: under sudo from a shell with
    // umask 077 it came out 0700, and macOS lets no other account read a link it can't read, so every
    // step not run as root failed at /opt/recursica-kit/current (2026-12-08). The link's own mode is
    // set, like every file's and folder's. Linux has no lchmod and ignores a link's mode.
    if (typeof fsx.lchmodSync === "function") fsx.lchmodSync(link, 0o755);
    fsx.renameSync(link, path.join(root, CURRENT));
  }
  catch (e) { fsx.rmSync(link, { force: true }); throw e; }
  return dest;
}

/** Removes every export but `current`'s and the newest others, KEEP in all, and any leftover from a failed run. */
export function prune({ root = EXPORT_ROOT, keep = KEEP, fsx = fs } = {}) {
  const cur = currentCommit(root, fsx);
  const when = (name) => { try { return fsx.statSync(path.join(root, name, MARK)).mtimeMs; } catch { return 0; } };
  const names = fsx.readdirSync(root);
  const exports = names.filter((n) => FULL_ID.test(n) && n !== cur).sort((a, b) => when(b) - when(a));
  const gone = [...exports.slice(Math.max(0, keep - (cur ? 1 : 0))), ...names.filter((n) => /^\..*\.new-[0-9a-f]+$/.test(n))];
  for (const n of gone) fsx.rmSync(path.join(root, n), { recursive: true, force: true });
  return gone;
}

/**
 * One hourly run. Every outside effect comes through the arguments, for the tests:
 *   git(...args): the stdout Buffer of git in the kit checkout, as the owner, or null
 *   kitRepo: kit-repo.mjs kitRepo()'s answer; verify(commit, repo): verifiedOnMain's answer
 *   state: the update job's state object, changed in place (state.kitExport)
 *   owner: { uid, gid } of every file, root's by default; the tests give their own
 *   post(text): one post in the cluster's channel
 *   returns "unchanged", "exported <short>", or "stopped: <reason>"
 */
export async function exportStep({ computer, kit, git, kitRepo, verify, post, state, root = EXPORT_ROOT, fsx = fs, now = () => Date.now(), unverified = false, owner = { uid: 0, gid: 0 } }) {
  const ke = (state.kitExport ??= {});
  const commit = String(git("rev-parse", "HEAD") ?? "").trim();
  if (!FULL_ID.test(commit)) return "stopped: git named no commit in the kit checkout";
  if (currentCommit(root, fsx) === commit) { delete ke.told; return "unchanged"; }
  const remote = String(git("remote", "get-url", "origin") ?? "").trim();
  if (!unverified && !(await originOk({ computer, remote, kit: kitRepo, state, post, now: now() }))) return "stopped: the checkout's origin isn't the kit's repo";
  const v = unverified ? { ok: true } : await verify(commit, kitRepo.repo);
  if (v.error) return `stopped: ${v.error}. The next hour asks again`;
  const tell = (why) => notice(ke, "told", `${why}:${commit}`, `:rotating_light: Kit on ${computer}: root's services keep running the kit at ${short(currentCommit(root, fsx)) || "the checkout"}. The kit checkout is at ${short(commit)}, and ${why}. A person checks the checkout.`, post, now());
  if (!v.ok) { await tell(v.reason); return `stopped: ${v.reason}`; }
  let files;
  try { files = commitFiles({ commit, batch: (ids) => git("cat-file", "--batch", { input: `${ids.join("\n")}\n` }) ?? Buffer.alloc(0) }); }
  catch (e) { await tell(e.message); return `stopped: ${e.message}`; }
  const last = currentCommit(root, fsx);
  writeExport({ root, commit, files, earlier: [...(last ? [path.join(root, last)] : []), kit], fsx, owner });
  prune({ root, fsx });
  delete ke.told;
  await post(`:package: Kit on ${computer}: root's services now run the kit at ${short(commit)}, from ${path.join(root, commit)}.`).catch(() => {});
  return `exported ${short(commit)}`;
}

/** git in the kit checkout, as the owner, with no replace objects. The last argument may be { input }. */
export function ownerGit(env, spawn = spawnSync) {
  return (...args) => {
    const opts = typeof args.at(-1) === "object" ? args.pop() : {};
    const r = spawn("sudo", ["-u", env.OWNER, "-H", ...gitAsOwner(env.KIT, ["--no-replace-objects", ...args])], { maxBuffer: 256 << 20, ...opts });
    return r.status === 0 ? r.stdout : null;
  };
}

/** GitHub's verified-on-main answer, asked without a token, as the root-owned copies ask. */
export const realVerify = (commit, repo) => verifiedOnMain({
  repo, commit, get: async (url) => {
    const r = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "recursica-kit-updater" }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  },
});

async function once() {
  const env = process.env;
  if (process.getuid?.() !== 0) { console.error("kit-export.mjs once runs as root: sudo node kit-export.mjs once"); process.exit(1); }
  if (!env.OWNER || !env.KIT) { console.error("kit-export.mjs once needs OWNER and KIT in the environment"); process.exit(1); }
  if (!fs.existsSync(EXPORT_ROOT)) fs.mkdirSync(EXPORT_ROOT, { mode: 0o755 });
  // Before install-cluster.sh writes /etc/agent-cluster.conf, the kit's repo comes from KIT_REPO.
  let repo = readKitRepo();
  if (repo.problem && !fs.existsSync("/etc/agent-cluster.conf")) repo = { repo: env.KIT_REPO ?? DEFAULT_KIT_REPO };
  const word = await exportStep({ computer: env.COMPUTER ?? "this computer", kit: env.KIT, git: ownerGit(env), kitRepo: repo, verify: realVerify,
    post: async (text) => { console.log(text); return { ok: true }; }, state: {}, unverified: env.KIT_EXPORT_UNVERIFIED === "1" });
  if (word.startsWith("stopped")) { console.error(`kit export ${word}`); process.exit(1); }
  console.log(path.join(EXPORT_ROOT, currentCommit()));
}

if (isMain(import.meta.url) && process.argv[2] === "once") once().catch((e) => { console.error(`kit export: ${e.message}`); process.exit(1); });
