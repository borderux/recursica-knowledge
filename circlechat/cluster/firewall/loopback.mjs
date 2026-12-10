// pf's loopback rules on a Mac: which account may listen on a port, and which accounts may connect
// only over loopback. Each service that needs a rule writes one root-owned file in
// /etc/agent-cluster/loopback.d, and firewall/rules.sh puts the rules this module prints in place of
// @LOOPBACK@ in pf-base.conf and pf-lockdown.conf.
//
//   /etc/agent-cluster/loopback.d/<name>.conf, one rule per line, # starts a comment:
//     listen <port> <account>    only <account> may listen on <port>, over TCP or UDP
//     local <account>            <account> connects only over loopback
//     vm <account> <gateway port> <ssh port>
//                                <account> runs a Colima VM, such as a trial's, behind walls (below)
//
// A listen rule refuses a packet on lo0 to the port unless the account that owns the receiving
// socket is <account>. pf looks up the socket for each packet, so a program of another account that
// takes the port first gets nothing, and a client sees the connection refused. Loopback carries the
// Mac's traffic to its own addresses too, such as its Tailscale address, so the rule covers those.
// A local rule refuses each TCP or UDP packet the account sends on any interface but lo0. pf knows
// a packet's account only for TCP and UDP, so ICMP, which macOS lets any account send, stays open.
//
// A vm rule walls in the account that runs a Colima VM. Colima's vz VM uses lima's user-mode
// network (user-v2): the VM's connections leave the Mac as sockets of the VM's own processes, owned by
// the account, so pf's user rules see them. cluster/firewall/vm-probe.sh proves that on a real VM, and
// ci/pf-loopback.sh checks the rule in a runner's real pf. The rule:
//   - on loopback, lets the account reach the gateway's port and the VM's own ssh port, and answer on
//     the ssh port, which is how root works inside the VM (colima ssh). Every other loopback packet the
//     account sends is refused: the Mac's other services, and any port Colima forwards from the VM;
//   - refuses the Mac's own addresses (pf's self), and every private, shared, link-local, loopback,
//     multicast and reserved range: the LAN, Docker's and Colima's networks, and 100.64.0.0/10 and
//     fd7a:115c:a1e0::/48, Border's tailnet through the Mac;
//   - lets through, to public addresses only, TCP 443 and UDP 3478 and 41641: what Tailscale needs;
//   - refuses everything else the account sends.
// One vm rule an account. A vm account can't also be a local one: the two contradict.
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
    } else if (f[0] === "vm" && f.length === 4) {
      if (!ACCOUNT.test(f[1])) throw new Error(`${where}: ${f[1]} is not an account name`);
      const [gateway, ssh] = [f[2], f[3]].map((p) => {
        const n = Number(p);
        if (!/^\d+$/.test(p) || n < 1 || n > 65535) throw new Error(`${where}: ${p} is not a port from 1 to 65535`);
        return n;
      });
      if (gateway === ssh) throw new Error(`${where}: the gateway's port and the VM's ssh port must differ`);
      rules.push({ kind: "vm", account: f[1], gateway, ssh, where });
    } else {
      throw new Error(`${where}: write "listen <port> <account>", "local <account>" or "vm <account> <gateway port> <ssh port>"`);
    }
  });
  return rules;
}

// The ranges a VM's account may never reach (RFC 6890's special-purpose ranges): this network, the
// private ranges, the shared range (Tailscale's addresses among them), loopback, link-local, the
// documentation, benchmark, multicast and reserved ranges; and in IPv6 loopback, unique local
// (Tailscale's among them), link-local, multicast, the documentation range and the IPv4 ones.
export const VM_BLOCKED_V4 = ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3"];
export const VM_BLOCKED_V6 = ["::/127", "::ffff:0:0/96", "64:ff9b::/96", "100::/64", "2001:db8::/32", "fc00::/7", "fe80::/10", "ff00::/8"];
/** What a VM's account may send to a public address: Tailscale's TCP 443, and its UDP 3478 (STUN) and 41641. */
export const VM_OUT = { tcp: [443], udp: [3478, 41641] };

// A vm rule's pf lines, in the order pf must meet them. Every line names the account, so no other
// account's traffic is touched. The loopback passes keep no state, like the rest of loopback: with
// pf's default state and its S/SA flags, the ssh port's answers, which carry SYN and ACK, would
// never match. On loopback an outgoing refusal is a drop, so a client there waits for its timeout;
// elsewhere pf answers at once.
export function vmLines({ account: a, gateway, ssh }) {
  return [
    `pass out quick on lo0 proto tcp from any to { 127.0.0.1 ::1 } port ${gateway} user ${a} no state`,
    `pass out quick on lo0 proto tcp from any to { 127.0.0.1 ::1 } port ${ssh} user ${a} no state`,
    `pass out quick on lo0 proto tcp from any port ${ssh} to any user ${a} no state`,
    `block return out log quick on lo0 proto { tcp udp } user ${a}`,
    `block return out log quick proto { tcp udp } to self user ${a}`,
    `block return out log quick inet proto { tcp udp } to { ${VM_BLOCKED_V4.join(" ")} } user ${a}`,
    `block return out log quick inet6 proto { tcp udp } to { ${VM_BLOCKED_V6.join(" ")} } user ${a}`,
    `pass out quick proto tcp to port { ${VM_OUT.tcp.join(" ")} } user ${a}`,
    `pass out quick proto udp to port { ${VM_OUT.udp.join(" ")} } user ${a}`,
    `block return out log quick proto { tcp udp } user ${a}`,
  ];
}

// The pf lines for the rules: ports in order, then loopback-only accounts in order, then VM accounts
// in order. Two accounts for one port is an error: the second file would take the port from the
// first file's service. So are two vm rules for one account, and an account that is both local and vm.
export function pfLines(rules) {
  const ports = new Map();
  for (const r of rules.filter((r) => r.kind === "listen")) {
    const had = ports.get(r.port);
    if (had && had.account !== r.account) throw new Error(`port ${r.port} has two accounts: ${had.account} (${had.where}) and ${r.account} (${r.where})`);
    ports.set(r.port, r);
  }
  const locals = [...new Set(rules.filter((r) => r.kind === "local").map((r) => r.account))].sort();
  const vms = new Map();
  for (const r of rules.filter((r) => r.kind === "vm")) {
    const had = vms.get(r.account);
    if (had) throw new Error(`${r.account} has two vm rules: ${had.where} and ${r.where}`);
    if (locals.includes(r.account)) throw new Error(`${r.where}: ${r.account} is also kept to loopback by a local rule; a VM's account needs the vm rule alone`);
    vms.set(r.account, r);
  }
  return [
    ...[...ports.values()].sort((a, b) => a.port - b.port).map((r) => `block return in log quick on lo0 proto { tcp udp } to port ${r.port} user != ${r.account}`),
    ...locals.map((a) => `block return out log quick on ! lo0 proto { tcp udp } user ${a}`),
    ...[...vms.keys()].sort().flatMap((a) => vmLines(vms.get(a))),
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
