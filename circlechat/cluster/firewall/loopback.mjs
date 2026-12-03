// pf's loopback rules on a Mac: which account may listen on a port, and which accounts may connect
// only over loopback. Each service that needs a rule writes one root-owned file in
// /etc/agent-cluster/loopback.d, and firewall/rules.sh puts the rules this module prints in place of
// @LOOPBACK@ in pf-base.conf and pf-lockdown.conf.
//
//   /etc/agent-cluster/loopback.d/<name>.conf, one rule per line, # starts a comment:
//     listen <port> <account>    only <account> may listen on <port>, over TCP or UDP
//     local <account>            <account> connects only over loopback
//
// A listen rule refuses a packet on lo0 to the port unless the account that owns the receiving
// socket is <account>. pf looks up the socket for each packet, so a program of another account that
// takes the port first gets nothing, and a client sees the connection refused. Loopback carries the
// Mac's traffic to its own addresses too, such as its Tailscale address, so the rule covers those.
// A local rule refuses each TCP or UDP packet the account sends on any interface but lo0. pf knows
// a packet's account only for TCP and UDP, so ICMP, which macOS lets any account send, stays open.
//
// The folder and each file must be root's alone: owned by root, with no write bit for the group or
// other accounts. Another account that could write a rule could open a port to itself, or move a
// service's rule away from the service. A file that fails the check stops the render, and nothing
// loads. A missing folder means no rules.
//
//   node loopback.mjs pf [folder]      print the pf rules, or nothing; exit 1 with the reason
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isMain } from "../../kit/main-module.mjs";

export const LOOPBACK_DIR = "/etc/agent-cluster/loopback.d";
// macOS account names: a letter or _, then letters, digits, _, - or ., up to 32 characters.
const ACCOUNT = /^[a-z_][a-z0-9_.-]{0,31}$/;

// The rules in one file's text. Throws with the file's name and line number.
export function parseRules(text, name = "rules") {
  const rules = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) return;
    const where = `${name}, line ${i + 1}`;
    const f = line.split(/\s+/);
    if (f[0] === "listen" && f.length === 3) {
      const port = Number(f[1]);
      if (!/^\d+$/.test(f[1]) || port < 1 || port > 65535) throw new Error(`${where}: ${f[1]} is not a port from 1 to 65535`);
      if (!ACCOUNT.test(f[2])) throw new Error(`${where}: ${f[2]} is not an account name`);
      rules.push({ kind: "listen", port, account: f[2], where });
    } else if (f[0] === "local" && f.length === 2) {
      if (!ACCOUNT.test(f[1])) throw new Error(`${where}: ${f[1]} is not an account name`);
      rules.push({ kind: "local", account: f[1], where });
    } else {
      throw new Error(`${where}: write "listen <port> <account>" or "local <account>"`);
    }
  });
  return rules;
}

// The pf lines for the rules, ports in order, then accounts in order. Two accounts for one port is
// an error: the second file would take the port from the first file's service.
export function pfLines(rules) {
  const ports = new Map();
  for (const r of rules.filter((r) => r.kind === "listen")) {
    const had = ports.get(r.port);
    if (had && had.account !== r.account) throw new Error(`port ${r.port} has two accounts: ${had.account} (${had.where}) and ${r.account} (${r.where})`);
    ports.set(r.port, r);
  }
  const locals = [...new Set(rules.filter((r) => r.kind === "local").map((r) => r.account))].sort();
  return [
    ...[...ports.values()].sort((a, b) => a.port - b.port).map((r) => `block return in log quick on lo0 proto { tcp udp } to port ${r.port} user != ${r.account}`),
    ...locals.map((a) => `block return out log quick on ! lo0 proto { tcp udp } user ${a}`),
  ];
}

// A path that only root can change: owned by root, with no write bit for the group or others.
const rootOnly = (st) => st.uid === 0 && (st.mode & 0o022) === 0;

// Every rule in the folder's *.conf files, in name order. check: false skips the owner check and
// the account check, for the tests. accountExists says whether the computer has the account: pf
// refuses to load a rule for an account it can't find, which would leave the old rules in place.
export function readRules(dir = LOOPBACK_DIR, { check = true, accountExists = hasAccount } = {}) {
  let st;
  try { st = fs.lstatSync(dir); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  if (!st.isDirectory()) throw new Error(`${dir} is not a folder`);
  if (check && !rootOnly(st)) throw new Error(`${dir} isn't root's alone: chown root:wheel and chmod go-w it`);
  const rules = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".conf")).sort()) {
    const file = path.join(dir, name);
    const fst = fs.lstatSync(file);
    if (!fst.isFile()) throw new Error(`${file} is not a plain file`);
    if (check && !rootOnly(fst)) throw new Error(`${file} isn't root's alone: chown root:wheel and chmod go-w it`);
    rules.push(...parseRules(fs.readFileSync(file, "utf8"), file));
  }
  if (check) for (const r of rules) if (!accountExists(r.account)) throw new Error(`${r.where}: this computer has no account ${r.account}`);
  return rules;
}

export function hasAccount(name) {
  return spawnSync("id", ["-u", name], { stdio: "ignore" }).status === 0;
}

if (isMain(import.meta.url)) {
  const [cmd, dir = LOOPBACK_DIR] = process.argv.slice(2);
  if (cmd !== "pf") { console.error("usage: loopback.mjs pf [folder]"); process.exit(2); }
  try {
    const lines = pfLines(readRules(dir, { check: process.env.LOOPBACK_CHECK !== "off" }));
    if (lines.length) console.log(lines.join("\n"));
  } catch (e) {
    console.error(`The loopback rules: ${e.message}`);
    process.exit(1);
  }
}
