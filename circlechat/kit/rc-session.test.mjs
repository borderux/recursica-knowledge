// circlechat/rc-session.sh and recursicachat.sessions in site.json: a member session for a program
// outside the server, made through the server's root-only CLI into a file only that program's
// account can read. The script runs here with stand-ins for the CLI and sudo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { rcSessionErrors, recursicachatErrors } from "./render.mjs";
import { main, rcSessions } from "./rc-sync.mjs";
import { accountRole, main as member } from "./rc-member.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ME = os.userInfo().username;
const ENTRY = { email: "program@example.com", account: "_program", file: "/opt/program/run/session" };

test("recursicachat.sessions: an email, a non-root account and a file outside the server's folders", () => {
  assert.deepEqual(rcSessionErrors({}), []);
  assert.deepEqual(rcSessionErrors({ sessions: [ENTRY] }), []);
  const bad = (entry, re) => assert.ok(rcSessionErrors({ sessions: [{ ...ENTRY, ...entry }] }).some((e) => re.test(e)), JSON.stringify(entry));
  bad({ email: "not-an-email" }, /email must be/);
  bad({ account: "root" }, /not root/);
  bad({ account: "Has Space" }, /account must be/);
  bad({ file: "relative/session" }, /absolute path/);
  bad({ file: "/opt/program/../etc/session" }, /absolute path/);
  bad({ file: "/opt/recursicachat/data/session" }, /outside the server's folders/);
  bad({ extra: 1 }, /extra is not a setting/);
  assert.match(rcSessionErrors({ sessions: {} })[0], /must be a list/);
  assert.ok(rcSessionErrors({ sessions: [ENTRY, ENTRY] }).some((e) => /listed twice/.test(e)));
  assert.ok(recursicachatErrors({ site: {}, recursicachat: { sessions: [{ ...ENTRY, account: "root" }] } }).some((e) => /not root/.test(e)), "the site check runs it");
});

test("rc-sync.mjs sessions prints one tab-separated line for each entry", async () => {
  assert.deepEqual(rcSessions({ recursicachat: { sessions: [ENTRY] } }), [[ENTRY.email, ENTRY.account, ENTRY.file]]);
  assert.deepEqual(rcSessions({}), []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-session-site-"));
  const file = path.join(dir, "site.json");
  fs.writeFileSync(file, JSON.stringify({ site: { public_host: "chat.example.ts.net" }, recursicachat: { sessions: [ENTRY] } }));
  let out = "";
  const code = await main(["sessions", file], { out: (t) => (out += t), log: () => {} });
  assert.equal(code, 0);
  assert.equal(out, `${ENTRY.email}\t${ENTRY.account}\t${ENTRY.file}\n`);
});

// The script with stand-ins: sudo runs its command; the server's Node answers `session` with a
// token, or fails. Every CLI call is logged with whether the vault key reached it in its environment.
const TOKEN = "Ab_" + "c".repeat(40);
function run({ cliFails = false, account = ME, folderMode = 0o755, folderOwner = ME, sessions, args = ["--once"], named = false, extraEnv = {}, role = "member" } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-session-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const log = path.join(dir, "calls.log");
  const script = (name, body) => {
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  script("sudo", `exec "$@"`);
  script("server-node", [
    `[ "$1" = -p ] && { echo 24; exit 0; }`,
    `echo "cli $2 $3 $4 $5 key=\${CIRCLECHAT_MASTER_KEY:+set}" >> "${log}"`,
    cliFails ? `echo "an owner or an admin gets no session" >&2; exit 1` : `echo ${TOKEN}`,
  ].join("\n"));
  // The kit's Node, with a stand-in for the role read (kit/rc-member.mjs).
  script("kit-node", [
    `if [ "$(basename "$1")" = rc-member.mjs ]; then echo "role $2 $3" >> "${log}"; echo ${role}; exit 0; fi`,
    `exec "${process.execPath}" "$@"`,
  ].join("\n"));
  const run = path.join(dir, "run");
  fs.mkdirSync(run);
  fs.chmodSync(run, folderMode);
  const file = path.join(run, "session");
  fs.writeFileSync(file, "old-session\n");
  const key = path.join(dir, "vault.key");
  fs.writeFileSync(key, "vault-key-standin\n");
  const site = {
    site: { public_host: "chat.example.ts.net", ...(named ? { tenant: "acme" } : {}) },
    recursicachat: {
      // A named server keeps its own folders, so its site.json names none.
      ...(named ? { instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 } : { app: path.join(dir, "srv", "app"), data: path.join(dir, "srv", "data") }),
      node: path.join(bin, "server-node"),
      vault_key_file: key,
      ...(sessions === undefined ? { sessions: [{ email: "program@example.com", account, file }] } : sessions === null ? {} : { sessions }),
    },
  };
  const siteFile = path.join(dir, "site.json");
  fs.writeFileSync(siteFile, JSON.stringify(site));
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SITE: siteFile, KIT_NODE: path.join(bin, "kit-node"), RC_SESSION_ROOT_OWNER: folderOwner,
    // The program's account's home, <dir>/home, so its run folder is <dir>/run (kit/run-folder.mjs).
    RUN_FOLDER_HOMES: JSON.stringify({ [ME]: path.join(dir, "home"), nobody: path.join(dir, "home") }), ...extraEnv };
  const r = spawnSync("bash", [path.join(here, "../rc-session.sh"), ...args], { env, encoding: "utf8" });
  const st = fs.statSync(file);
  return { r, out: r.stdout + r.stderr, file, text: fs.readFileSync(file, "utf8"), mode: st.mode & 0o777, calls: fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "", run };
}

test("rc-session.sh writes a 60-minute session into the file, mode 400, and never prints it", () => {
  const { r, out, text, mode, calls, run: folder } = run();
  assert.equal(r.status, 0, out);
  assert.equal(text, `${TOKEN}\n`);
  assert.equal(mode, 0o400);
  assert.ok(!out.includes(TOKEN), "the token is never in the output");
  assert.match(out, /a new session in .*session, for 60 minutes/);
  assert.match(calls, /^cli session program@example\.com --minutes 60 key=set$/m, "the vault key reaches the CLI in its environment");
  assert.match(calls, /^role \S+\/srv\/data\/circlechat\.db program@example\.com\ncli session/m, "the role is read first");
  assert.ok(!calls.includes("vault-key-standin"), "never as an argument");
  assert.deepEqual(fs.readdirSync(folder), ["session"], "no temporary file is left");
});

test("rc-session.sh keeps the old file when the server makes no session, and says why", () => {
  const { r, out, text } = run({ cliFails: true });
  assert.equal(r.status, 1);
  assert.equal(text, "old-session\n");
  assert.match(out, /made no session/);
});

test("rc-session.sh refuses a folder the program could change, and an account that does not exist", () => {
  const writable = run({ folderMode: 0o775 });
  assert.equal(writable.r.status, 1);
  assert.match(writable.out, /no write for the group or others/);
  assert.equal(writable.text, "old-session\n");
  const notRoots = run({ folderOwner: "root" });
  assert.equal(notRoots.r.status, 1);
  assert.match(notRoots.out, /run must belong to root, with no write for the group or others\. The old file stays/);
  const noAccount = run({ account: "_no-such-account" });
  assert.equal(noAccount.r.status, 1);
  assert.match(noAccount.out, /there is no account _no-such-account/);
  assert.equal(noAccount.calls, "", "no session is made for it");
});

// site.json names the file, and a person's account may be able to change site.json: root writes a
// session only into the account's own run folder, and never over a file another account owns.
test("rc-session.sh writes only into the account's own run folder, never over another account's file", () => {
  const elsewhere = run({ sessions: [{ email: "program@example.com", account: ME, file: path.join(os.tmpdir(), "rc-session-elsewhere", "session") }] });
  assert.equal(elsewhere.r.status, 1);
  assert.match(elsewhere.out, /program@example\.com: .*rc-session-elsewhere\/session is not in .*'s own run folder, .*\/run\. The old file stays/);
  assert.equal(elsewhere.calls, "", "no session is made for it");
  const person = run({ extraEnv: { RUN_FOLDER_HOMES: JSON.stringify({ [ME]: "/Users/person-a" }) } });
  assert.equal(person.r.status, 1);
  assert.match(person.out, /home, \/Users\/person-a, is not <folder>\/home, so .* has no run folder for root to write in/);
  assert.equal(person.text, "old-session\n");
  // The file is the test's account's, and the entry names another account.
  const other = run({ account: "nobody" });
  assert.equal(other.r.status, 1);
  assert.match(other.out, /session belongs to another account, not nobody\. The old file stays/);
  assert.equal(other.text, "old-session\n");
  assert.equal(other.calls, "");
});

test("rc-session.sh does nothing without sessions in site.json, and refuses an interval longer than a session", () => {
  const none = run({ sessions: null });
  assert.equal(none.r.status, 0);
  assert.match(none.out, /lists no recursicachat\.sessions/);
  assert.equal(none.calls, "");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-session-every-"));
  const r = spawnSync("bash", [path.join(here, "../rc-session.sh"), "--once"], {
    env: { ...process.env, SITE: path.join(dir, "none.json"), KIT_NODE: process.execPath, RC_SESSION_EVERY: "3600" },
    encoding: "utf8",
  });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /RC_SESSION_EVERY must be 60 to 3000 seconds/);
});

test("rc-session.sh: a named server's sessions are made as root only", () => {
  const owner = run({ named: true });
  assert.equal(owner.r.status, 2, owner.out);
  assert.match(owner.out, /rc-session\.sh: the RecursicaChat 2\.0 server named acme keeps a stack's data that the owner's account never reads, so this runs as root only\. Run: sudo OWNER=\$\(id -un\) SITE=\S+site\.json \S+rc-session\.sh/);
  assert.equal(owner.calls, "", "no session is made");
  assert.equal(owner.text, "old-session\n");
  const asRoot = run({ named: true, extraEnv: { RC_ROOT_UID: String(process.getuid()) } });
  assert.equal(asRoot.r.status, 0, asRoot.out);
  assert.equal(asRoot.text, `${TOKEN}\n`);
  assert.match(asRoot.calls, /^role \/opt\/recursicachat-acme\/data\/circlechat\.db program@example\.com\ncli session program@example\.com --minutes 60 key=set$/m, "the role is read first");
  // A builder, or an account the server doesn't have, gets no session on a named server.
  for (const role of ["builder", "admin", "none"]) {
    const refused = run({ named: true, role, extraEnv: { RC_ROOT_UID: String(process.getuid()) } });
    assert.equal(refused.r.status, 1, refused.out);
    assert.match(refused.out, new RegExp(`program@example\\.com: the server named acme gets sessions for member accounts only, and the role of this account is: ${role}`));
    assert.doesNotMatch(refused.calls, /^cli session/m);
    assert.equal(refused.text, "old-session\n");
  }
});

test("rc-session.sh makes no session for a builder, an admin or an unknown account, on the first server too", () => {
  for (const role of ["builder", "admin", "none"]) {
    const refused = run({ role });
    assert.equal(refused.r.status, 1, refused.out);
    assert.match(refused.out, new RegExp(`program@example\\.com: the server gets sessions for member accounts only, and the role of this account is: ${role}$`, "m"));
    assert.doesNotMatch(refused.calls, /^cli session/m);
    assert.equal(refused.text, "old-session\n");
  }
});

test("rc-member.mjs reads an account's role from the server's database, read-only", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-member-"));
  const file = path.join(dir, "circlechat.db");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, role TEXT NOT NULL)");
  db.prepare("INSERT INTO users VALUES (?, ?, ?)").run("u1", "program@example.com", "member");
  db.prepare("INSERT INTO users VALUES (?, ?, ?)").run("u2", "agent-setup@example.com", "builder");
  db.close();
  assert.equal(await accountRole(file, "program@example.com"), "member");
  assert.equal(await accountRole(file, "Program@Example.com"), "member", "the email in any case");
  assert.equal(await accountRole(file, "agent-setup@example.com"), "builder");
  assert.equal(await accountRole(file, "nobody@example.com"), "none");
  await assert.rejects(accountRole(path.join(dir, "missing.db"), "program@example.com"), /no database at/);
  let out = "";
  assert.equal(await member([file, "agent-setup@example.com"], { out: (t) => (out += t), log: () => {} }), 0);
  assert.equal(out, "builder\n");
  assert.equal(await member([path.join(dir, "missing.db"), "x@example.com"], { out: () => {}, log: () => {} }), 1);
  assert.equal(await member([], { out: () => {}, log: () => {} }), 2);
});
