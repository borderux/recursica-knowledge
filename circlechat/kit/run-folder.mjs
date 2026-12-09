#!/usr/bin/env node
// Where root may write a program's key, token or session: only into the program account's own run
// folder, and never over a file another account owns. kit/knowledge-keys.mjs, rc-service.sh and
// rc-session.sh check each file with it before they write, replace or remove it.
//
// site.json names the account and the file, and site.json can sit in a folder a person's account
// can change. So the file's path alone is never trusted. The run folder comes from the computer's
// account directory, which only an admin can change:
//   - The account's home must be <base>/home, as the directory gives it (dscl on a Mac, getent on
//     Linux), such as /opt/recursica-example/home. The run folder is <base>/run, beside it. An
//     account whose home is anything else, such as a person's /Users/<name>, has no run folder,
//     and root writes nothing for it.
//   - The account is never root, and must exist.
//   - The file must sit directly in the run folder.
//   - The run folder and <base> must be real folders, not links, that belong to root, with no write
//     for the group or others.
//   - A file already at the path must be a plain file, not a link, that belongs to the account.
//
//   node run-folder.mjs check <account> <file>   exit 0, or exit 1 with the reason on stdout
//
// RUN_FOLDER_HOMES ({ "<account>": "<home>" }, JSON) and RUN_FOLDER_ROOT_UID are for the tests: the
// homes in place of the directory's, and the owner a folder must have in place of root (0).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isMain } from "./main-module.mjs";

const ACCOUNT = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const PLAIN = /^\/[A-Za-z0-9._/-]+$/;

/** The account's home as the computer's account directory gives it, or null. */
export function directoryHome(account, { platform = process.platform, run = spawnSync } = {}) {
  if (!ACCOUNT.test(account)) return null;
  if (platform === "darwin") {
    const r = run("/usr/bin/dscl", [".", "-read", `/Users/${account}`, "NFSHomeDirectory"], { encoding: "utf8" });
    const m = r.status === 0 ? String(r.stdout).match(/^NFSHomeDirectory:\s*(\S+)\s*$/m) : null;
    return m ? m[1] : null;
  }
  const r = run("getent", ["passwd", account], { encoding: "utf8" });
  const f = r.status === 0 ? String(r.stdout).trim().split("\n")[0].split(":") : [];
  return f.length >= 7 && f[0] === account ? f[5] : null;
}

/** The account's uid, or null. */
export function accountUid(account, { run = spawnSync } = {}) {
  if (!ACCOUNT.test(account)) return null;
  const r = run("id", ["-u", account], { encoding: "utf8" });
  const n = Number(String(r.stdout).trim());
  return r.status === 0 && String(r.stdout).trim() !== "" && Number.isInteger(n) ? n : null;
}

/** The run folder beside a home of the shape <base>/home, or null for any other home. */
export function runFolderOf(home) {
  if (typeof home !== "string" || !PLAIN.test(home) || home.split("/").includes("..")) return null;
  const h = path.posix.normalize(home).replace(/\/+$/, "");
  if (path.posix.basename(h) !== "home") return null;
  const base = path.posix.dirname(h);
  if (base === "/") return null;
  return `${base}/run`;
}

/** Why a folder can't hold root's write, or null: a real folder of root's, with no write for the group or others. */
function folderProblem(dir, rootUid, fsx) {
  let st;
  try { st = fsx.lstatSync(dir); } catch { return `the folder ${dir} is missing`; }
  if (st.isSymbolicLink()) return `${dir} is a link, not a folder`;
  if (!st.isDirectory()) return `${dir} is not a folder`;
  if (st.uid !== rootUid || (st.mode & 0o022) !== 0) return `${dir} must belong to root, with no write for the group or others`;
  return null;
}

/**
 * Why root must not write file for account, or null.
 *   homeOf(account) → home or null; uidOf(account) → uid or null; rootUid: the folders' owner (0)
 */
export function runFileProblem({ account, file, rootUid = 0, homeOf = (a) => directoryHome(a), uidOf = (a) => accountUid(a), fsx = fs }) {
  if (typeof account !== "string" || !ACCOUNT.test(account) || account === "root") return `the account must be a program's own account, not ${JSON.stringify(account)}`;
  const uid = uidOf(account);
  if (uid === null) return `there is no account ${account}`;
  if (uid === 0) return `${account} is root, and root writes nothing for root here`;
  if (typeof file !== "string" || !PLAIN.test(file) || file.split("/").includes("..")) return `${JSON.stringify(file)} must be an absolute path`;
  const home = homeOf(account);
  const run = runFolderOf(home);
  if (!run) return `${account}'s home, ${home ?? "none"}, is not <folder>/home, so ${account} has no run folder for root to write in`;
  if (path.posix.dirname(path.posix.normalize(file)) !== run) return `${file} is not in ${account}'s own run folder, ${run}`;
  for (const d of [run, path.posix.dirname(run)]) {
    const p = folderProblem(d, rootUid, fsx);
    if (p) return p;
  }
  let st = null;
  try { st = fsx.lstatSync(file); } catch (e) { if (e.code !== "ENOENT") return `${file} can't be read (${e.code})`; }
  if (st) {
    if (st.isSymbolicLink()) return `${file} is a link, not a plain file`;
    if (!st.isFile()) return `${file} is not a plain file`;
    if (st.uid !== uid) return `${file} belongs to another account, not ${account}`;
  }
  return null;
}

/** The test hooks: homes and the root owner from the environment, else the directory's and 0. */
export function fromEnv(env = process.env) {
  let homes = null;
  if (env.RUN_FOLDER_HOMES) homes = JSON.parse(env.RUN_FOLDER_HOMES);
  return {
    rootUid: env.RUN_FOLDER_ROOT_UID !== undefined ? Number(env.RUN_FOLDER_ROOT_UID) : 0,
    ...(homes ? { homeOf: (a) => (Object.hasOwn(homes, a) ? homes[a] : null) } : {}),
  };
}

export function main(argv = process.argv.slice(2), { out = console.log, env = process.env } = {}) {
  const [cmd, account, file] = argv;
  if (cmd !== "check" || !account || !file || argv.length !== 3) { out("usage: run-folder.mjs check <account> <file>"); return 2; }
  const problem = runFileProblem({ account, file, ...fromEnv(env) });
  if (problem) { out(problem); return 1; }
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
