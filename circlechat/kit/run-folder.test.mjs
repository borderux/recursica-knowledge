// kit/run-folder.mjs: root writes a program's key, token or session only into the account's own run
// folder, <base>/run beside its home <base>/home, and never over a file another account owns. The
// account running the test stands in for root and for the program's account.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { directoryHome, runFileProblem, runFolderOf } from "./run-folder.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const me = os.userInfo();

function place() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "run-folder-"));
  fs.chmodSync(base, 0o755);
  const run = path.join(base, "run");
  fs.mkdirSync(run, { mode: 0o755 });
  const homes = { _program: `${base}/home`, _person: "/Users/person-a", _rootish: "/var/root" };
  const check = (account, file, { uid = me.uid } = {}) =>
    runFileProblem({ account, file, rootUid: me.uid, homeOf: (a) => homes[a] ?? null, uidOf: (a) => (a === "root" ? 0 : a in homes ? uid : null) });
  return { base, run, homes, check, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test("runFolderOf: <base>/run beside a home of the shape <base>/home, and nothing for any other home", () => {
  assert.equal(runFolderOf("/opt/recursica-example/home"), "/opt/recursica-example/run");
  assert.equal(runFolderOf("/opt/recursica-example/home/"), "/opt/recursica-example/run");
  for (const h of ["/Users/person-a", "/var/root", "/home", "/opt/x/home/..", "relative/home", "/opt/a b/home", "", null, undefined]) assert.equal(runFolderOf(h), null, String(h));
});

test("a file in the account's own run folder passes, new or the account's own", () => {
  const p = place();
  try {
    assert.equal(p.check("_program", `${p.run}/example.key`), null, "a new file");
    fs.writeFileSync(`${p.run}/example.key`, "old\n");
    assert.equal(p.check("_program", `${p.run}/example.key`), null, "the account's own file");
  } finally { p.done(); }
});

test("anywhere but the account's own run folder is refused", () => {
  const p = place();
  try {
    const other = path.join(p.base, "other");
    fs.mkdirSync(other, { mode: 0o755 });
    assert.match(p.check("_program", `${other}/example.key`), /is not in _program's own run folder, .*\/run$/);
    assert.match(p.check("_program", `${p.run}/sub/example.key`), /is not in _program's own run folder/);
    assert.match(p.check("_program", `${p.run}/../other/example.key`), /must be an absolute path/);
    assert.match(p.check("_program", "/etc/sudoers.d/example"), /is not in _program's own run folder/);
    assert.match(p.check("_program", "relative.key"), /must be an absolute path/);
    assert.match(p.check("_person", `${p.run}/example.key`), /_person's home, \/Users\/person-a, is not <folder>\/home, so _person has no run folder/);
    assert.match(p.check("_rootish", "/var/run/example.key"), /_rootish's home, \/var\/root, is not <folder>\/home/);
    assert.match(p.check("_nobody", `${p.run}/example.key`), /there is no account _nobody/);
    assert.match(p.check("root", `${p.run}/example.key`), /not "root"/);
    assert.match(p.check("_program", `${p.run}/example.key`, { uid: 0 }), /_program is root/);
    assert.match(p.check("a;b", `${p.run}/example.key`), /must be a program's own account/);
  } finally { p.done(); }
});

test("the run folder and the folder above it must be real folders of root's, with no write for others", () => {
  const p = place();
  try {
    fs.chmodSync(p.run, 0o775);
    assert.match(p.check("_program", `${p.run}/example.key`), /run must belong to root, with no write for the group or others/);
    fs.chmodSync(p.run, 0o755);
    fs.chmodSync(p.base, 0o757);
    assert.match(p.check("_program", `${p.run}/example.key`), /must belong to root, with no write for the group or others/);
    fs.chmodSync(p.base, 0o755);
    const real = path.join(p.base, "real-run");
    fs.renameSync(p.run, real);
    fs.symlinkSync(real, p.run);
    assert.match(p.check("_program", `${p.run}/example.key`), /run is a link, not a folder/);
    fs.rmSync(p.run);
    assert.match(p.check("_program", `${p.run}/example.key`), /the folder .*run is missing/);
  } finally { p.done(); }
});

test("never over a file another account owns, a link or anything but a plain file", () => {
  const p = place();
  try {
    fs.writeFileSync(`${p.run}/example.key`, "someone else's\n");
    assert.match(p.check("_program", `${p.run}/example.key`, { uid: me.uid + 1 }), /example\.key belongs to another account, not _program/);
    fs.rmSync(`${p.run}/example.key`);
    fs.symlinkSync("/etc/hosts", `${p.run}/example.key`);
    assert.match(p.check("_program", `${p.run}/example.key`), /example\.key is a link, not a plain file/);
    fs.rmSync(`${p.run}/example.key`);
    fs.mkdirSync(`${p.run}/example.key`);
    assert.match(p.check("_program", `${p.run}/example.key`), /example\.key is not a plain file/);
  } finally { p.done(); }
});

test("directoryHome reads the account directory: dscl on a Mac, getent on Linux, and nothing else", () => {
  const calls = [];
  const fake = (stdout, status = 0) => (cmd, args) => { calls.push([cmd, ...args].join(" ")); return { status, stdout }; };
  assert.equal(directoryHome("_program", { platform: "darwin", run: fake("NFSHomeDirectory: /opt/recursica-example/home\n") }), "/opt/recursica-example/home");
  assert.equal(calls.pop(), "/usr/bin/dscl . -read /Users/_program NFSHomeDirectory");
  assert.equal(directoryHome("_program", { platform: "linux", run: fake("_program:x:401:401::/opt/recursica-example/home:/usr/sbin/nologin\n") }), "/opt/recursica-example/home");
  assert.equal(calls.pop(), "getent passwd _program");
  assert.equal(directoryHome("_program", { platform: "linux", run: fake("other:x:1:1::/opt/x/home:/bin/sh\n") }), null, "another account's line");
  assert.equal(directoryHome("_program", { platform: "darwin", run: fake("", 56) }), null);
  assert.equal(directoryHome("a/../b", { platform: "darwin", run: fake("NFSHomeDirectory: /opt/x/home\n") }), null, "never asks for a name of another shape");
});

test("the command: exit 0, or exit 1 with the reason, and exit 2 for a wrong call", () => {
  const p = place();
  try {
    const run = (args) => spawnSync(process.execPath, [path.join(here, "run-folder.mjs"), ...args], {
      encoding: "utf8", env: { ...process.env, RUN_FOLDER_HOMES: JSON.stringify({ [me.username]: `${p.base}/home` }), RUN_FOLDER_ROOT_UID: String(me.uid) },
    });
    const ok = run(["check", me.username, `${p.run}/example.key`]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(ok.stdout, "");
    const bad = run(["check", me.username, `${p.base}/example.key`]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /is not in .*'s own run folder/);
    assert.equal(run(["check", me.username]).status, 2);
  } finally { p.done(); }
});
