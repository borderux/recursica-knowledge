// pf's loopback rules (firewall/loopback.mjs): the files' format, the rules each one makes, two
// accounts for one port, and the folder that must be root's alone. ci/pf-loopback.sh loads the rules
// into the macOS runner's real pf and checks what they let through.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseRules, pfLines, readRules, vmLines, VM_BLOCKED_V4, VM_BLOCKED_V6 } from "./loopback.mjs";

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
  assert.throws(() => parseRules("allow 80 _models", "a.conf"), /write "listen <port> <account>", "local <account>" or "vm <account> <gateway port> <ssh port>"/);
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

test("a vm rule: the account, the gateway's port and the VM's ssh port", () => {
  assert.deepEqual(parseRules("# a trial's VM\nvm _trial_alpha 4100 52201\n", "trial-alpha.conf"), [
    { kind: "vm", account: "_trial_alpha", gateway: 4100, ssh: 52201, where: "trial-alpha.conf, line 2" },
  ]);
  assert.throws(() => parseRules("vm _trial_alpha 4100", "t.conf"), /t\.conf, line 1: write "listen/);
  assert.throws(() => parseRules("vm _trial_alpha 4100 52201 dns", "t.conf"), /write "listen/);
  assert.throws(() => parseRules("vm _trial_alpha 0 52201", "t.conf"), /0 is not a port/);
  assert.throws(() => parseRules("vm _trial_alpha 4100 70000", "t.conf"), /70000 is not a port/);
  assert.throws(() => parseRules("vm Bad;Name 4100 52201", "t.conf"), /Bad;Name is not an account name/);
  assert.throws(() => parseRules("vm _trial_alpha 4100 4100", "t.conf"), /the gateway's port and the VM's ssh port must differ/);
});

test("a vm rule's pf lines: loopback to the gateway and ssh only, no private or own address, Tailscale's ports out, and nothing else", () => {
  const a = "_trial_alpha";
  const lines = vmLines({ account: a, gateway: 4100, ssh: 52201 });
  assert.deepEqual(lines, [
    `pass out quick on lo0 proto tcp from any to { 127.0.0.1 ::1 } port 4100 user ${a} no state`,
    `pass out quick on lo0 proto tcp from any to { 127.0.0.1 ::1 } port 52201 user ${a} no state`,
    `pass out quick on lo0 proto tcp from any port 52201 to any user ${a} no state`,
    `block return out log quick on lo0 proto { tcp udp } user ${a}`,
    `block return out log quick proto { tcp udp } to self user ${a}`,
    `block return out log quick inet proto { tcp udp } to { ${VM_BLOCKED_V4.join(" ")} } user ${a}`,
    `block return out log quick inet6 proto { tcp udp } to { ${VM_BLOCKED_V6.join(" ")} } user ${a}`,
    `pass out quick proto tcp to port { 443 } user ${a}`,
    `pass out quick proto udp to port { 3478 41641 } user ${a}`,
    `block return out log quick proto { tcp udp } user ${a}`,
  ]);
  // every line names the account, so no other account's traffic is touched
  for (const l of lines) assert.match(l, / user _trial_alpha( no state)?$/);
  // loopback keeps no state: pf's default S/SA flags would never match the ssh port's answers
  for (const l of lines.filter((l) => l.startsWith("pass out quick on lo0"))) assert.match(l, / no state$/);
  // the LAN, Docker's and Colima's networks, and Border's tailnet through the Mac
  for (const r of ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16"]) assert.ok(VM_BLOCKED_V4.includes(r), r);
  for (const r of ["fc00::/7", "fe80::/10"]) assert.ok(VM_BLOCKED_V6.includes(r), r);
  // the blocks come before the passes out, and the last line refuses the rest
  assert.ok(lines.findIndex((l) => l.includes("to self")) < lines.findIndex((l) => l.includes("port { 443 }")));
  assert.match(lines.at(-1), /^block return out log quick proto \{ tcp udp \} user /);
});

test("vm rules come after the ports and the loopback-only accounts, each account once, in name order", () => {
  const rules = parseRules("vm _trial_beta 4100 52202\nlisten 4100 _gateway\nlocal _stackchat\nvm _trial_alpha 4100 52201\n", "a.conf");
  const lines = pfLines(rules);
  assert.equal(lines[0], "block return in log quick on lo0 proto { tcp udp } to port 4100 user != _gateway");
  assert.equal(lines[1], "block return out log quick on ! lo0 proto { tcp udp } user _stackchat");
  assert.deepEqual(lines.slice(2), [...vmLines({ account: "_trial_alpha", gateway: 4100, ssh: 52201 }), ...vmLines({ account: "_trial_beta", gateway: 4100, ssh: 52202 })]);
});

test("two vm rules for one account, or an account that is both local and vm, stop the render", () => {
  assert.throws(() => pfLines([...parseRules("vm _trial_alpha 4100 52201", "a.conf"), ...parseRules("vm _trial_alpha 4100 52209", "b.conf")]), /_trial_alpha has two vm rules: a\.conf, line 1 and b\.conf, line 1/);
  assert.throws(() => pfLines(parseRules("local _trial_alpha\nvm _trial_alpha 4100 52201", "a.conf")), /a\.conf, line 2: _trial_alpha is also kept to loopback by a local rule/);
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
