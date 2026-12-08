import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CURRENT, MARK, commitFiles, currentCommit, exportStep, parseBatch, prune, rootOnly, rootTool, writeExport } from "./kit-export.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const KIT_REPO = "acme/kit";
const ORIGIN = `https://github.com/${KIT_REPO}.git`;
const me = { uid: process.getuid(), gid: process.getgid() };

// A kit checkout in a temporary folder, with real git, and a folder for the exports beside it.
function kit() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-export-"));
  const repo = path.join(dir, "kit"), root = path.join(dir, "exports");
  fs.mkdirSync(repo); fs.mkdirSync(root);
  const git = (...a) => {
    const opts = typeof a.at(-1) === "object" ? a.pop() : {};
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@acme.com", "-c", "commit.gpgsign=false", "--no-replace-objects", ...a], { maxBuffer: 64 << 20, ...opts });
    return r.status === 0 ? r.stdout : null;
  };
  git("init", "--quiet", "-b", "main");
  git("remote", "add", "origin", ORIGIN);
  const commit = (files) => {
    for (const [f, text, mode = 0o644] of files) {
      fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
      fs.writeFileSync(path.join(repo, f), text);
      fs.chmodSync(path.join(repo, f), mode);
    }
    git("add", "-A");
    git("commit", "--quiet", "-m", "change");
    return String(git("rev-parse", "HEAD")).trim();
  };
  const batch = (ids) => git("cat-file", "--batch", { input: `${ids.join("\n")}\n` });
  return { dir, repo, root, git, commit, batch };
}

test("parseBatch reads each object of git cat-file --batch, and leaves out an id git doesn't have", () => {
  const buf = Buffer.concat([Buffer.from("aaa blob 3\nabc\n"), Buffer.from("bbb missing\n"), Buffer.from("ccc tree 0\n\n")]);
  const m = parseBatch(buf);
  assert.deepEqual([...m.keys()], ["aaa", "ccc"]);
  assert.equal(m.get("aaa").type, "blob");
  assert.equal(m.get("aaa").bytes.toString(), "abc");
  assert.equal(m.get("ccc").bytes.length, 0);
  assert.throws(() => parseBatch(Buffer.from("aaa blob 9\nabc\n")), /broken size/);
});

test("commitFiles gives every file of the commit, with its mode, each checked against its id", () => {
  const k = kit();
  const c = k.commit([["a.txt", "one"], ["circlechat/cluster/run.sh", "#!/bin/bash\n", 0o755], ["deep/x/y/z.json", "{}"]]);
  const files = commitFiles({ commit: c, batch: k.batch });
  assert.deepEqual(files.map((f) => [f.file, f.mode, f.bytes.toString()]).sort(), [
    ["a.txt", "100644", "one"],
    ["circlechat/cluster/run.sh", "100755", "#!/bin/bash\n"],
    ["deep/x/y/z.json", "100644", "{}"],
  ]);
});

test("commitFiles stops on an object whose bytes don't match its id, such as a changed git or object", () => {
  const k = kit();
  const c = k.commit([["a.txt", "one"]]);
  const blob = String(k.git("rev-parse", `${c}:a.txt`)).trim();
  // git hands back other bytes for the file, under the file's id.
  const lying = (ids) => {
    const real = k.batch(ids);
    if (!ids.includes(blob)) return real;
    return Buffer.from(real.toString("latin1").replace(`${blob} blob 3\none`, `${blob} blob 3\nTWO`), "latin1");
  };
  assert.throws(() => commitFiles({ commit: c, batch: lying }), /doesn't match the blob's id/);
  // An object git doesn't have stops the export too.
  assert.throws(() => commitFiles({ commit: c, batch: (ids) => (ids.includes(blob) ? Buffer.from(`${blob} missing\n`) : k.batch(ids)) }), /git has no blob/);
  assert.throws(() => commitFiles({ commit: "HEAD", batch: k.batch }), /not a full commit id/);
});

test("commitFiles stops on a link in the commit: the export holds plain files and folders only", () => {
  const k = kit();
  k.commit([["a.txt", "one"]]);
  fs.symlinkSync("/etc/passwd", path.join(k.repo, "link"));
  k.git("add", "-A"); k.git("commit", "--quiet", "-m", "link");
  const c = String(k.git("rev-parse", "HEAD")).trim();
  assert.throws(() => commitFiles({ commit: c, batch: k.batch }), /a link at link/);
});

test("writeExport writes the commit's files, marks the export, and switches `current` to it in one rename", () => {
  const k = kit();
  const c = k.commit([["a.txt", "one"], ["bin/run.sh", "#!/bin/bash\n", 0o755]]);
  const dest = writeExport({ root: k.root, commit: c, files: commitFiles({ commit: c, batch: k.batch }), owner: me });
  assert.equal(dest, path.join(k.root, c));
  assert.equal(fs.readFileSync(path.join(dest, "a.txt"), "utf8"), "one");
  assert.equal(fs.statSync(path.join(dest, "a.txt")).mode & 0o777, 0o644);
  assert.equal(fs.statSync(path.join(dest, "bin/run.sh")).mode & 0o777, 0o755);
  assert.equal(fs.statSync(path.join(dest, "bin")).mode & 0o777, 0o755);
  assert.equal(fs.statSync(dest).mode & 0o777, 0o755);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dest, MARK), "utf8")).commit, c);
  assert.equal(fs.readlinkSync(path.join(k.root, CURRENT)), c);
  assert.equal(currentCommit(k.root), c);
  // No folder from the write is left behind.
  assert.deepEqual(fs.readdirSync(k.root).sort(), [c, CURRENT].sort());
});

test("writeExport makes `current` mode 755 whatever the umask, so every account can read the link", () => {
  const k = kit();
  const c = k.commit([["a.txt", "one"]]);
  const was = process.umask(0o077);
  try { writeExport({ root: k.root, commit: c, files: commitFiles({ commit: c, batch: k.batch }), owner: me }); }
  finally { process.umask(was); }
  const link = path.join(k.root, CURRENT);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  // Linux ignores a link's mode and always shows 777; macOS keeps it, and refuses to read a link
  // another account can't read. The macOS job in kit.yml runs this test there.
  if (process.platform === "darwin") assert.equal(fs.lstatSync(link).mode & 0o777, 0o755);
  assert.equal(fs.readlinkSync(link), c);
});

test("a file with the same bytes keeps the last export's change time, so only changed code restarts a service", () => {
  const k = kit();
  const c1 = k.commit([["same.mjs", "a"], ["changed.mjs", "b"]]);
  const d1 = writeExport({ root: k.root, commit: c1, files: commitFiles({ commit: c1, batch: k.batch }), owner: me });
  const old = new Date("2026-01-01T00:00:00Z");
  for (const f of ["same.mjs", "changed.mjs"]) fs.utimesSync(path.join(d1, f), old, old);
  const c2 = k.commit([["changed.mjs", "c"]]);
  const d2 = writeExport({ root: k.root, commit: c2, files: commitFiles({ commit: c2, batch: k.batch }), earlier: [d1, k.repo], owner: me });
  assert.equal(fs.statSync(path.join(d2, "same.mjs")).mtimeMs, old.getTime());
  assert.ok(fs.statSync(path.join(d2, "changed.mjs")).mtimeMs > old.getTime());
});

test("prune keeps `current`'s export and the newest others, three in all, and removes a failed run's folder", () => {
  const k = kit();
  const commits = [];
  for (let i = 0; i < 5; i++) {
    const c = k.commit([["n.txt", String(i)]]);
    writeExport({ root: k.root, commit: c, files: commitFiles({ commit: c, batch: k.batch }), owner: me, now: () => new Date(Date.UTC(2026, 0, 1 + i)) });
    const t = new Date(Date.UTC(2026, 0, 1 + i));
    fs.utimesSync(path.join(k.root, c, MARK), t, t);
    commits.push(c);
  }
  fs.mkdirSync(path.join(k.root, `.${commits[0]}.new-abc123`));
  prune({ root: k.root });
  assert.deepEqual(fs.readdirSync(k.root).filter((n) => n !== CURRENT).sort(), commits.slice(2).sort());
  assert.equal(currentCommit(k.root), commits[4]);
});

// exportStep with real git, a stand-in for GitHub's answer, and the posts collected.
function step(k, { verify = async () => ({ ok: true }), state = {}, kitRepo = { repo: KIT_REPO }, unverified = false } = {}) {
  const posts = [];
  const git = (...a) => k.git(...a);
  // The test's account owns the files: writeExport's root check applies to root's files only.
  const run = () => exportStep({ computer: "machine-1", kit: k.repo, git, kitRepo, verify, state, root: k.root, unverified, owner: me,
    post: async (text) => { posts.push(text); return { ok: true }; } });
  return { run, posts, state };
}

test("exportStep writes the checkout's verified commit, posts one line, and does nothing the next hour", async () => {
  const k = kit();
  const c = k.commit([["a.txt", "one"]]);
  const s = step(k);
  assert.equal(await s.run(), `exported ${c.slice(0, 7)}`);
  assert.equal(currentCommit(k.root), c);
  assert.equal(s.posts.length, 1);
  assert.match(s.posts[0], /root's services now run the kit at/);
  assert.equal(await s.run(), "unchanged");
  assert.equal(s.posts.length, 1);
});

test("exportStep keeps `current` for a commit GitHub doesn't show as verified on main, and the channel hears once", async () => {
  const k = kit();
  const s = step(k, { verify: async () => ({ ok: false, reason: "GitHub shows the commit as not verified (unsigned)" }) });
  k.commit([["a.txt", "one"]]);
  assert.match(await s.run(), /^stopped: GitHub shows the commit as not verified/);
  assert.equal(currentCommit(k.root), "");
  assert.equal(s.posts.length, 1);
  assert.match(s.posts[0], /keep running the kit at the checkout/);
  await s.run();
  assert.equal(s.posts.length, 1, "the same reason posts once");
});

test("exportStep refuses a checkout whose origin isn't the kit's repo", async () => {
  const k = kit();
  k.commit([["a.txt", "one"]]);
  k.git("remote", "set-url", "origin", "https://github.com/other/kit.git");
  const s = step(k);
  assert.match(await s.run(), /^stopped: the checkout's origin isn't the kit's repo/);
  assert.equal(currentCommit(k.root), "");
});

test("exportStep waits for the next hour when GitHub can't be asked", async () => {
  const k = kit();
  k.commit([["a.txt", "one"]]);
  const s = step(k, { verify: async () => ({ error: "GitHub can't be asked: HTTP 503" }) });
  assert.match(await s.run(), /^stopped: GitHub can't be asked: HTTP 503\. The next hour asks again$/);
  assert.equal(s.posts.length, 0);
});

test("rootOnly refuses a folder another account owns, and rootTool passes over a tool there", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "root-only-"));
  if (process.getuid() !== 0) assert.match(rootOnly(dir), /doesn't belong to root/);
  const tool = path.join(dir, "sh");
  fs.writeFileSync(tool, "#!/bin/sh\n", { mode: 0o755 });
  // The copy in the test's folder is passed over; the system's own /bin/sh is root's alone.
  if (process.getuid() !== 0) assert.equal(rootTool("sh", `${dir}:/bin`), "/bin/sh");
  assert.equal(rootTool("no-such-tool-here", "/bin"), null);
  assert.equal(rootOnly("/bin"), null);
  assert.match(rootOnly(path.join(dir, "missing")), /is missing/);
});

test("kit-run.sh starts the file in the export the link names, so the entry file's own path matches the path it started with", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-run-"));
  const exp = path.join(dir, "abc123");
  fs.mkdirSync(path.join(exp, "circlechat/cluster"), { recursive: true });
  fs.copyFileSync(path.join(here, "kit-run.sh"), path.join(exp, "circlechat/cluster/kit-run.sh"));
  fs.writeFileSync(path.join(exp, "circlechat/cluster/entry.mjs"), "console.log(import.meta.url === `file://${process.argv[1]}` ? 'main' : 'not main', process.argv.slice(2).join(' '));\n");
  fs.symlinkSync("abc123", path.join(dir, "current"));
  const run = (...a) => spawnSync("bash", [path.join(dir, "current/circlechat/cluster/kit-run.sh"), ...a], { encoding: "utf8" });
  const r = run(process.execPath, "circlechat/cluster/entry.mjs", "x", "y");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "main x y");
  assert.equal(run(process.execPath, "../etc/passwd").status, 2);
  assert.equal(run(process.execPath, "/etc/passwd").status, 2);
  assert.equal(run(process.execPath, "circlechat/missing.mjs").status, 1);
});
