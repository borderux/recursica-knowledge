// The guard's commands for each operating system: Linux, Linux inside WSL on Windows, and macOS.
// Runs as root. Settings come from /etc/agent-cluster.env (see install-cluster.sh).
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { stopColimaVms, vmName } from "./colima.mjs";
import { rootTool } from "./kit-export.mjs";
import { ROOT_AGE } from "../kit/root-tools.mjs";
import { stackDir, tenantStacks } from "../kit/stack-paths.mjs";
import { asOwnerArgs, ownerPath } from "./owner-path.mjs";
import { pfLockdownLoaded } from "./firewall/pf-rules.mjs";

const exec = promisify(execFile);
const here = path.dirname(new URL(import.meta.url).pathname);
export const IS_MAC = process.platform === "darwin";
export const IS_WSL = !IS_MAC && /microsoft/i.test(fs.readFileSync("/proc/version", "utf8"));

/**
 * The age the guard encrypts its lockdown evidence with, or null: on a Mac root's pinned copy alone,
 * ROOT_AGE (kit/root-tools.mjs); elsewhere the first age on root's PATH. Each only if only root can
 * change it (kit-export.mjs rootTool).
 */
export function ageForEvidence({ mac = IS_MAC, pathEnv = process.env.PATH ?? "", fsx = fs } = {}) {
  return mac ? rootTool("age", path.dirname(ROOT_AGE), fsx) : rootTool("age", pathEnv, fsx);
}

const sh = async (cmd, args, opts = {}) => {
  try { return (await exec(cmd, args, { maxBuffer: 32 << 20, timeout: 60_000, ...opts })).stdout; }
  catch (e) { return e.stdout ?? ""; }
};

// A command's exit code, output and error output, never a throw: the firewall's commands report
// whether they worked.
const run = async (cmd, args) => {
  try { const r = await exec(cmd, args, { maxBuffer: 32 << 20, timeout: 60_000 }); return { code: 0, stdout: r.stdout, stderr: r.stderr }; }
  catch (e) { return { code: typeof e.code === "number" ? e.code : 1, stdout: e.stdout ?? "", stderr: String(e.stderr || e.message || "").trim() }; }
};

// The main rules in pfctl -sr use the agentguard anchor with the line anchor "agentguard". Without it,
// pf never evaluates the anchor's rules, base or lockdown, though pfctl -a agentguard -sr still lists
// them. A macOS update replaces /etc/pf.conf with Apple's own, which has no such line.
export const pfAnchorUsed = (mainRules) => /^anchor "agentguard"(\s|$)/m.test(mainRules);
// The lockdown rules in pfctl -a agentguard -sr (firewall/pf-rules.mjs).
export { pfLockdownLoaded };
// The addresses in a table or a set, as pfctl -T show and nft list set print them.
export const listedAddresses = (text) => [...String(text).matchAll(/(?<![\w:.])((?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[0-9a-f:]+)(?![\w:.])/gi)].map((m) => m[1]).filter((a) => a.includes(".") || a.split(":").length > 2);
// The Linux lockdown rules the guard loads: the copy install-cluster.sh installs with the base rules,
// or the kit's own file on a computer whose firewall rules predate the copy. The update job holds
// the firewall rules for a person (follow-main.mjs), so the lockdown rules change only with them.
export const NFT_LOCKDOWN = "/var/lib/agent-cluster/nft-lockdown.nft";
export const nftLockdownFile = (exists = fs.existsSync) => (exists(NFT_LOCKDOWN) ? NFT_LOCKDOWN : path.join(here, "firewall/nft-lockdown.nft"));
// The last line of a command's error output, for a Slack alert.
const lastLine = (r) => (r.stderr || r.stdout || "").trim().split("\n").filter(Boolean).pop() ?? `exit ${r.code}`;

// "192.168.1.5:22", "[fe80::1%eth0]:22", "*:22", "192.168.1.5.22" (macOS netstat style is not used)
export function splitHostPort(s) {
  const m = String(s).match(/^\[?(.*?)\]?:(\d+|\*)$/);
  return m ? { host: m[1].replace(/%.*$/, ""), port: m[2] === "*" ? 0 : Number(m[2]) } : { host: s, port: 0 };
}

// ss -Htnp state established:  0 0 192.168.1.5:22 192.168.1.77:50000 users:(("sshd",pid=10,fd=3))
export function parseSs(text) {
  return text.trim().split("\n").filter(Boolean).map((line) => {
    const f = line.trim().split(/\s+/);
    const local = splitHostPort(f[2]), remote = splitHostPort(f[3]);
    const proc = (line.match(/users:\(\("([^"]+)"/) ?? [])[1] ?? "";
    return { local: local.host, localPort: local.port, remote: remote.host, remotePort: remote.port, process: proc };
  });
}
// ss -Htln:  LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:*
// With -l and no state filter, ss prints the state first, so the local address is the fourth field.
export function parseSsListen(text) {
  return text.trim().split("\n").filter(Boolean).map((l) => {
    const f = l.trim().split(/\s+/);
    return splitHostPort(f[/^[A-Z][A-Z-]*$/.test(f[0]) ? 3 : 2] ?? "");
  }).filter((x) => x.port);
}

// lsof -nP -iTCP -sTCP:ESTABLISHED:  sshd 512 root 5u IPv4 0x.. 0t0 TCP 192.168.1.5:22->192.168.1.77:50000 (ESTABLISHED)
export function parseLsof(text) {
  return text.trim().split("\n").slice(1).filter(Boolean).map((line) => {
    const f = line.trim().split(/\s+/);
    const name = f.find((x) => x.includes("->")) ?? "";
    const [l, r] = name.split("->");
    const local = splitHostPort(l ?? ""), remote = splitHostPort(r ?? "");
    return { local: local.host, localPort: local.port, remote: remote.host, remotePort: remote.port, process: f[0] };
  }).filter((c) => c.remote);
}
// lsof -nP -iTCP -sTCP:LISTEN:  tailscal 875 root 30u IPv6 0x.. 0t0 TCP [fd7a:115c:a1e0::1]:51783 (LISTEN)
// Each listener's address and port: "*" for every address.
export function parseLsofListen(text) {
  return text.trim().split("\n").slice(1).map((l) => {
    const name = l.trim().split(/\s+/).find((x) => /:\d+$/.test(x));
    return name ? splitHostPort(name) : { host: "", port: 0 };
  }).filter((x) => x.port);
}

// Windows, read from WSL: Get-NetTCPConnection as JSON.
async function windowsConnections(state) {
  if (!IS_WSL) return [];
  const ps = `Get-NetTCPConnection -State ${state} -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ la=$_.LocalAddress; l=$_.LocalPort; r=$_.RemoteAddress; rp=$_.RemotePort; p=(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name } } | ConvertTo-Json -Compress`;
  const out = await sh("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps]);
  try { const j = JSON.parse(out || "[]"); return (Array.isArray(j) ? j : [j]).map((x) => ({ local: x.la ?? "", localPort: x.l, remote: x.r, remotePort: x.rp, process: x.p ?? "" })); }
  catch { return []; }
}

// Requests to the Windows side of a computer with WSL, which a scheduled task running as SYSTEM applies
// every minute (see windows/guard-windows.ps1).
function windowsRequest(body) {
  if (!IS_WSL) return;
  const dir = "/mnt/c/ProgramData/AgentCluster/requests";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.json`), JSON.stringify(body));
}

const captures = new Set();

export function makePlatform(env = process.env) {
  const owner = env.OWNER, home = env.OWNER_HOME, kit = env.KIT;
  const sealFile = "/var/lib/agent-cluster/sealed.json";
  const secretFiles = () => {
    // Each stack's folder is the new one or CircleChat 1.x's old one (kit/stack-paths.mjs), never
    // both, so no file is listed twice through a link.
    const list = [path.join(stackDir(home), ".env"), `${home}/.recursica-node.env`];
    for (const { tenant, dir } of tenantStacks(home)) list.push(path.join(home, "tenants", tenant, "node.env"), path.join(dir, ".env"));
    return list.filter((f) => fs.existsSync(f));
  };
  return {
    async connections() {
      if (IS_MAC) return parseLsof(await sh("lsof", ["-nP", "-iTCP", "-sTCP:ESTABLISHED"]));
      return [...parseSs(await sh("ss", ["-Htnp", "state", "established"])), ...(await windowsConnections("Established"))];
    },
    async listening() {
      if (IS_MAC) return parseLsofListen(await sh("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN"]));
      return [...parseSsListen(await sh("ss", ["-Htln"])), ...(await windowsConnections("Listen")).map((c) => ({ host: c.local, port: c.localPort }))];
    },
    // Seal: close each client stack's encrypted disk image, and make every secrets file
    // unreadable. Unseal restores each file's mode. Client stacks stay closed until the Unlock
    // stack workflow runs.
    async seal(on) {
      if (on) {
        const modes = {};
        for (const f of secretFiles()) { modes[f] = fs.statSync(f).mode & 0o777; fs.chmodSync(f, 0); }
        fs.writeFileSync(sealFile, JSON.stringify(modes), { mode: 0o600 });
        if (IS_MAC && fs.existsSync(path.join(home, "tenants"))) {
          for (const t of fs.readdirSync(path.join(home, "tenants"))) {
            await sh("sudo", [...asOwnerArgs(owner), "bash", path.join(kit, "circlechat/tenant/disk-image.sh"), "lock", t]);
          }
        }
      } else {
        let modes = {}; try { modes = JSON.parse(fs.readFileSync(sealFile, "utf8")); } catch {}
        for (const [f, m] of Object.entries(modes)) if (fs.existsSync(f)) fs.chmodSync(f, m);
        fs.rmSync(sealFile, { force: true });
      }
    },
    async snapshot(dir) {
      const save = async (name, cmd, args) => fs.writeFileSync(path.join(dir, name), await sh(cmd, args));
      if (IS_MAC) {
        await save("connections.txt", "lsof", ["-nP", "-i"]);
        await save("processes.txt", "ps", ["auxww"]);
        await save("users.txt", "who", []);
        await save("logins.txt", "last", ["-50"]);
        await save("neighbors.txt", "arp", ["-an"]);
        await save("sign-in-log.txt", "log", ["show", "--last", "2h", "--style", "syslog", "--predicate", 'process == "sshd" OR process == "screensharingd" OR eventMessage CONTAINS "authentication"']);
      } else {
        await save("connections.txt", "ss", ["-tanp"]);
        await save("processes.txt", "ps", ["auxww"]);
        await save("users.txt", "who", []);
        await save("logins.txt", "last", ["-n", "50"]);
        await save("neighbors.txt", "ip", ["neigh"]);
        await save("sign-in-log.txt", "journalctl", ["--since", "-2h", "-o", "short-iso", "_COMM=sshd", "+", "SYSLOG_FACILITY=10"]);
        if (IS_WSL) {
          await save("windows-connections.txt", "powershell.exe", ["-NoProfile", "-Command", "Get-NetTCPConnection | Format-Table -AutoSize | Out-String -Width 300"]);
          await save("windows-processes.txt", "powershell.exe", ["-NoProfile", "-Command", "Get-Process | Format-Table -AutoSize | Out-String -Width 300"]);
          await save("windows-neighbors.txt", "arp.exe", ["-a"]);
        }
      }
    },
    // The network owner and country of a public address, from RDAP (the public whois service).
    // An office-network address gets the device's hardware address instead.
    async lookup(ip) {
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fe80:|fd)/i.test(ip)) {
        const neigh = IS_MAC ? await sh("arp", ["-an"]) : await sh("ip", ["neigh"]);
        const line = neigh.split("\n").find((l) => l.includes(ip)) ?? "";
        return { ip, owner: "office network", hardware: (line.match(/([0-9a-f]{1,2}:){5}[0-9a-f]{1,2}/i) ?? [""])[0] };
      }
      const r = await fetch(`https://rdap.org/ip/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(15_000) });
      const j = await r.json();
      const owner = j.name ?? j.entities?.[0]?.vcardArray?.[1]?.find((v) => v[0] === "fn")?.[3];
      return { ip, owner, country: j.country, handle: j.handle, range: [j.startAddress, j.endAddress].filter(Boolean).join(" - ") };
    },
    async captureStart(ip, file, seconds) {
      const args = IS_MAC ? ["-i", "pktap,all", "-w", file, "host", ip] : ["-i", "any", "-w", file, "host", ip];
      const p = spawn("tcpdump", args, { stdio: "ignore", detached: false });
      captures.add(p);
      setTimeout(() => { p.kill("SIGINT"); captures.delete(p); }, seconds * 1000).unref();
    },
    async captureStop() { for (const p of captures) p.kill("SIGINT"); captures.clear(); },
    // Whether the command worked, and its error when not. The Windows side applies its request on
    // its own, within a minute, so its result is not known here.
    async block(ip) {
      const r = IS_MAC ? await run("pfctl", ["-a", "agentguard", "-t", "blocked", "-T", "add", ip])
        : await run("nft", ["add", "element", "inet", "agentguard", ip.includes(":") ? "blocked6" : "blocked4", `{ ${ip} }`]);
      windowsRequest({ action: "block", ip });
      return r.code === 0 ? { ok: true } : { ok: false, error: lastLine(r) };
    },
    async unblock(ip) {
      if (IS_MAC) { await sh("pfctl", ["-a", "agentguard", "-t", "blocked", "-T", "delete", ip]); await sh("pfctl", ["-a", "agentguard", "-t", "allowed", "-T", "add", ip]); }
      else {
        await sh("nft", ["delete", "element", "inet", "agentguard", ip.includes(":") ? "blocked6" : "blocked4", `{ ${ip} }`]);
        await sh("nft", ["add", "element", "inet", "agentguard", ip.includes(":") ? "allowed6" : "allowed4", `{ ${ip} }`]);
      }
      windowsRequest({ action: "unblock", ip });
    },
    async lockdownFirewall(on) {
      let r;
      if (IS_MAC) r = await run("pfctl", ["-a", "agentguard", "-f", `/var/lib/agent-cluster/pf-${on ? "lockdown" : "base"}.conf`]);
      else if (on) r = await run("nft", ["-f", nftLockdownFile()]);
      else r = await run("nft", ["delete", "table", "inet", "agentguard_lockdown"]);
      windowsRequest({ action: on ? "lockdown-on" : "lockdown-off" });
      return r.code === 0 ? { ok: true } : { ok: false, error: lastLine(r) };
    },
    // What the firewall holds now, read back from the kernel: whether it applies the guard's rules
    // at all (enforced), whether the lockdown rules are in place, and the blocked addresses. On macOS
    // the main rules and the agentguard anchor; on Linux the guard's tables and the blocked sets.
    async firewallState() {
      if (IS_MAC) {
        const main = await run("pfctl", ["-sr"]);
        const rules = await run("pfctl", ["-a", "agentguard", "-sr"]);
        const table = await run("pfctl", ["-a", "agentguard", "-t", "blocked", "-T", "show"]);
        return {
          enforced: main.code === 0 && pfAnchorUsed(main.stdout),
          lockdown: rules.code === 0 && pfLockdownLoaded(rules.stdout),
          blocked: table.code === 0 ? listedAddresses(table.stdout) : [],
        };
      }
      const enforced = (await run("nft", ["list", "table", "inet", "agentguard"])).code === 0;
      const lockdown = (await run("nft", ["list", "table", "inet", "agentguard_lockdown"])).code === 0;
      const sets = await Promise.all(["blocked4", "blocked6"].map((s) => run("nft", ["list", "set", "inet", "agentguard", s])));
      return { enforced, lockdown, blocked: sets.flatMap((r) => (r.code === 0 ? listedAddresses(r.stdout) : [])) };
    },
    // Encrypt the evidence folder to the evidence public key (age, open source), and upload the
    // encrypted file. This computer holds no key that can decrypt the file. Root runs age only from
    // a file only root can change (kit-export.mjs rootTool): Homebrew's copy belongs to the account
    // that installed Homebrew. On a Mac only root's pinned copy counts, /opt/recursica-tools/bin/age
    // (kit/root-tools.mjs), which the nightly security check compares with its pin; on Linux, the first
    // on root's PATH. Without such a copy, the evidence stays in the folder only root opens.
    // rclone runs as the owner, with the owner's own settings, and reads only the encrypted file, on
    // stdin: an rclone remote can name a command to run, so root never runs rclone.
    async encryptAndUpload(dir) {
      if (!env.EVIDENCE_RECIPIENT) return false;
      const age = ageForEvidence();
      if (!age) { console.error(`evidence: no age that only root can change ${IS_MAC ? `at ${ROOT_AGE}` : "on root's PATH"}, so the evidence stays in ${dir}`); return false; }
      const out = `${dir}.tgz.age`;
      await exec("bash", ["-c", `tar czf - -C "$1" . | "$4" -r "$2" -o "$3"`, "_", dir, env.EVIDENCE_RECIPIENT, out, age]);
      if (!env.BACKUP_REMOTE) return false;
      await exec("bash", ["-c", `sudo -u "$1" -H /usr/bin/env PATH="$4" rclone rcat "$2" < "$3"`, "_", env.OWNER, `${env.BACKUP_REMOTE}/evidence/${path.basename(out)}`, out, ownerPath()]);
      return true;
    },
    async shutDown() {
      if (IS_WSL) await sh("shutdown.exe", ["/s", "/t", "60", "/c", "Agent cluster: shut down from Slack"]);
      else if (IS_MAC) await sh("shutdown", ["-h", "+1"]);
      else await sh("shutdown", ["-h", "+1"]);
    },
    async reboot() {
      if (IS_WSL) await sh("shutdown.exe", ["/r", "/t", "60", "/c", "Agent cluster: installing updates"]);
      else if (IS_MAC) {
        // Each Colima VM stops cleanly before the restart, each environment's too (colima.mjs).
        const { running } = await stopColimaVms({ owner, ownerHome: home, run: sh, envPath: ownerPath() });
        if (running.length) console.error(`Colima VMs still running after 2 minutes: ${running.map(vmName).join(", ")}`);
        await sh("shutdown", ["-r", "+1"]);
      } else await sh("shutdown", ["-r", "+1"]);
    },
  };
}
