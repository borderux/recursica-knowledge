// pf's loopback rules (firewall/loopback.mjs): the files' format, the rules each one makes, two
// accounts for one port, and the folder that must be root's alone. ci/pf-loopback.sh loads the rules
// into the macOS runner's real pf and checks what they let through.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseRules, pfLines, readRules } from "./loopback.mjs";

test("a file's rules: listen with a port and an account, local with an account, and comments", () => {
  assert.deepEqual(parseRules("# the model server\nlisten 11434 _models   # its own account\n\nlocal _stackchat\n", "a.conf"), [
    { kind: "listen", port: 11434, account: "_models", where: "a.conf, line 2" },
    { kind: "local", account: "_stackchat", where: "a.conf, line 4" },
  ]);
  assert.deepEqual(parseRules(""), []);
});

test("a rule that doesn't parse names the file and the line", () => {
  assert.throws(() => parseRules("listen 0 _models", "a.conf"), /a\.conf, line 1: 0 is not a port/);
  assert.throws(() => parseRules("listen 65536 _models", "a.conf"), /65536 is not a port/);
  assert.throws(() => parseRules("listen 80x _models", "a.conf"), /80x is not a port/);
  assert.throws(() => parseRules("\nlisten 80 Bad;Name", "a.conf"), /line 2: Bad;Name is not an account name/);
  assert.throws(() => parseRules("local $(id)", "a.conf"), /is not an account name/);
  assert.throws(() => parseRules("allow 80 _models", "a.conf"), /write "listen <port> <account>" or "local <account>"/);
  assert.throws(() => parseRules("listen 80", "a.conf"), /write "listen/);
});

test("the pf lines: a refusal for each port's other accounts, in port order, then each loopback-only account once", () => {
  const rules = [...parseRules("listen 11434 _models\nlocal _stackchat\n", "a.conf"), ...parseRules("listen 8180 _stackchat\nlisten 11434 _models\nlocal _stackchat\n", "b.conf")];
  assert.deepEqual(pfLines(rules), [
    "block return in log quick on lo0 proto { tcp udp } to port 8180 user != _stackchat",
    "block return in log quick on lo0 proto { tcp udp } to port 11434 user != _models",
    "block return out log quick on ! lo0 proto { tcp udp } user _stackchat",
  ]);
  assert.deepEqual(pfLines([]), []);
});

test("two accounts for one port stop the render, naming both files", () => {
  const rules = [...parseRules("listen 11434 _models", "a.conf"), ...parseRules("listen 11434 _other", "b.conf")];
  assert.throws(() => pfLines(rules), /port 11434 has two accounts: _models \(a\.conf, line 1\) and _other \(b\.conf, line 1\)/);
});

test("the folder: no folder is no rules; files in name order; only *.conf; the owner check refuses a folder another account owns", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loopback-"));
  assert.deepEqual(readRules(path.join(dir, "missing")), []);
  fs.writeFileSync(path.join(dir, "b.conf"), "listen 8180 _stackchat\n");
  fs.writeFileSync(path.join(dir, "a.conf"), "listen 11434 _models\n");
  fs.writeFileSync(path.join(dir, "notes.txt"), "not a rule\n");
  assert.deepEqual(readRules(dir, { check: false }).map((r) => r.port), [11434, 8180]);
  // The tests run as an ordinary account, so the folder isn't root's.
  if (process.getuid?.() !== 0) assert.throws(() => readRules(dir), /isn't root's alone/);
  fs.mkdirSync(path.join(dir, "c.conf"));
  assert.throws(() => readRules(dir, { check: false }), /c\.conf is not a plain file/);
});

test("an account the computer doesn't have stops the render, since pf would refuse the whole file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loopback-"));
  fs.writeFileSync(path.join(dir, "a.conf"), "listen 11434 _models\n");
  // The owner check is the one under test elsewhere; here only the account check runs.
  const stat = fs.lstatSync;
  fs.lstatSync = (p) => { const s = stat(p); return Object.assign(Object.create(Object.getPrototypeOf(s)), s, { uid: 0, mode: s.mode & ~0o022 }); };
  try {
    assert.throws(() => readRules(dir, { accountExists: () => false }), /a\.conf, line 1: this computer has no account _models/);
    assert.equal(readRules(dir, { accountExists: () => true }).length, 1);
  } finally {
    fs.lstatSync = stat;
  }
});
