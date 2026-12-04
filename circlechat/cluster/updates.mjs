// The daily update check. Runs as root on each computer.
//
// Rules:
//   - Stable channels only: Ubuntu LTS security updates, Homebrew's stable releases, and the
//     operating system's own security updates with no new major version.
//   - Each update waits 7 days after this check first sees it, so the community can find problems.
//   - An update that fixes a flaw on CISA's Known Exploited Vulnerabilities list installs at once.
//   - An update with no reboot installs, and the check posts what it installed.
//   - An update that needs a reboot is held, and Slack gets the reboot buttons.
//   - macOS updates, and the Windows updates that restart the computer, are read once a day. A
//     person installs each one by hand: each new update posts once, with the commands to run, and
//     the morning summary repeats a short line while the update is pending (os-update-notices.mjs).
//   - An update that interrupts work (quiet.mjs DISRUPTIVE_BREWS: Colima, Lima)
//     waits, after its 7 days, until RecursicaChat 2.0 on this computer is quiet. The cluster's
//     channel hears that it waits, and why, once, then again every 24 hours while it waits.
//
//   node updates.mjs check          the check (updater.mjs runs it hourly)
//   node updates.mjs install-held   install the held updates (the agent runs this before a reboot)
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { stopColimaVms } from "./colima.mjs";
import { IS_MAC, IS_WSL } from "./platform.mjs";
import { disruptive, serverQuiet } from "./quiet.mjs";
import { REPEAT_MS } from "./notice.mjs";
import { clusterTz } from "./actions.mjs";
import { macItems, notifyStep, readPending, windowsItems, writePending } from "./os-update-notices.mjs";
import { siteFile } from "../kit/stack-paths.mjs";
import { isMain } from "../kit/main-module.mjs";
import { asOwnerArgs, ownerPath } from "./owner-path.mjs";
import { VM_COLIMA, VM_DOCKER, VM_LIMACTL } from "../kit/root-tools.mjs";
import { TAILSCALE_CLI } from "../kit/tailscale-mac.mjs";

const exec = promisify(execFile);
const sh = async (cmd, args, opts = {}) => { try { return (await exec(cmd, args, { maxBuffer: 64 << 20, timeout: 30 * 60_000, ...opts })).stdout; } catch (e) { return e.stdout ?? ""; } };
// A command's exit code and output, never a throw.
const runCode = async (cmd, args) => {
  try { return { code: 0, stdout: (await exec(cmd, args, { maxBuffer: 64 << 20, timeout: 30 * 60_000 })).stdout }; }
  catch (e) { return { code: typeof e.code === "number" ? e.code : 1, stdout: e.stdout ?? "" }; }
};
export const SOAK_MS = 7 * 24 * 3600_000;
const REBOOT_APT = /^(linux-(image|modules|headers|generic|virtual)|libc6|systemd|dbus|libssl3|openssl)(\b|-)/;

// The decision for each update: install now, hold for a reboot, or wait.
//   update: { key, name, reboot, cves: [] }; seen: { key: firstSeenMs }; kev: Set of CVE IDs
export function decide(updates, seen, kev, now = Date.now()) {
  const out = { install: [], hold: [], wait: [] };
  for (const u of updates) {
    const first = seen[u.key] ?? now;
    seen[u.key] = first;
    const exploited = (u.cves ?? []).filter((c) => kev.has(c));
    const ready = exploited.length > 0 || now - first >= SOAK_MS;
    const item = { ...u, exploited, waitsUntil: first + SOAK_MS };
    if (!ready) out.wait.push(item);
    else if (u.reboot) out.hold.push(item);
    else out.install.push(item);
  }
  return out;
}

// apt list --upgradable:  openssl/noble-security 3.0.13-0ubuntu3.5 amd64 [upgradable from: ...]
export function parseAptUpgradable(text) {
  return text.split("\n").map((l) => l.match(/^([^/\s]+)\/(\S+)\s+(\S+)\s/)).filter(Boolean)
    .filter((m) => /-security(,|$)/.test(m[2]))
    .map((m) => ({ key: `${m[1]}@${m[3]}`, name: m[1], version: m[3], reboot: REBOOT_APT.test(m[1]) }));
}

// The CVE IDs in the newest entry of a Debian changelog.
export function cvesInChangelog(text) {
  const first = text.split(/\n(?=\S+ \([^)]+\) )/)[0] ?? "";
  return [...new Set(first.match(/CVE-\d{4}-\d{4,}/g) ?? [])];
}

// softwareupdate -l:  * Label: Safari18.1-18.1\n\tTitle: Safari, Version: 18.1, ..., Action: restart, ...
export function parseSoftwareUpdate(text, currentMajor) {
  const out = [];
  const re = /\* Label: (.+)\n\s*Title: ([^,]+), Version: ([^,]+),([^\n]*)/g;
  for (let m; (m = re.exec(text)); ) {
    const [, label, title, version, rest] = m;
    const major = Number(String(version).split(".")[0]);
    if (/^macOS/.test(title) && major > currentMajor) continue;   // a new major version: never
    out.push({ key: `${label}@${version}`, name: title.trim(), version, label: label.trim(),
      reboot: /Action: restart/.test(rest), rapid: /Rapid Security Response|Background Security Improvement/i.test(title) });
  }
  return out;
}

// Lima and Colima on Linux and WSL come from each project's GitHub releases (tenant/setup-pc.sh),
// at a pinned version and checksum, outside apt. A new release waits 7 days like any other update,
// then posts once in Slack, with the step that moves the pin. The pin moves by pull request,
// because each version carries a checksum.
export const VM_TOOLS = [
  { name: "Colima", repo: "abiosoft/colima", bin: "/usr/local/bin/colima", args: ["version"], pin: "COLIMA_VERSION" },
  { name: "Lima", repo: "lima-vm/lima", bin: "/usr/local/bin/limactl", args: ["--version"], pin: "LIMA_VERSION" },
];
// On a Mac, each service account's VM runs root's own Colima, Lima and Docker's command, pinned in
// kit/root-tools.mjs (kit/root-tools.sh), never Homebrew's. A new release of each waits 7 days, then
// posts once in Slack, with the pin to move. Docker's command comes from Docker's own static downloads,
// which list each version, so its newest version is read from that list.
export const MAC_VM_TOOLS = [
  { name: "Colima", repo: "abiosoft/colima", bin: VM_COLIMA, args: ["version"], pin: "colima", mac: true },
  { name: "Lima", repo: "lima-vm/lima", bin: VM_LIMACTL, args: ["--version"], pin: "lima", mac: true },
  { name: "Docker's command", static: "https://download.docker.com/mac/static/stable/aarch64/", bin: VM_DOCKER, args: ["--version"], pin: "docker", mac: true },
];
// On a Mac, tailscaled runs root's own build of Tailscale, from source at the pins in
// kit/tailscale-mac.mjs (kit/tailscale-mac.sh), never Homebrew's. A new Tailscale release waits 7 days,
// then posts once in Slack, with the pins to move and the build and swap to run at the computer.
export const TAILSCALE_STEPS = "sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh";
export const MAC_TAILSCALE = {
  name: "Tailscale", repo: "tailscale/tailscale", bin: TAILSCALE_CLI, args: ["version"], pin: "tailscale", mac: true,
  say: (u) => `Tailscale ${u.version} is out, and root's build on this computer is ${u.installed}. Move the pins in circlechat/kit/tailscale-mac.mjs to ${u.version} by pull request: the version, its tag and the full commit the tag names, and, when the release's go.mod names a newer Go, Go's version and both archives' SHA-256 from go.dev. Once root's copy of the kit has the change, at the computer: ${TAILSCALE_STEPS} build. Then, in a quiet window: ${TAILSCALE_STEPS} swap. The swap restarts tailscaled, so the tailnet drops for a few seconds.`,
};
// The newest version in Docker's static downloads' list: the highest docker-<x.y.z>.tgz.
export function newestStatic(html) {
  const versions = [...String(html).matchAll(/docker-(\d+\.\d+\.\d+)\.tgz/g)].map((m) => m[1]);
  return versions.reduce((best, v) => (!best || newer(v, best) > 0 ? v : best), null);
}
function newer(a, b) { const x = a.split(".").map(Number), y = b.split(".").map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }
// "colima version 0.10.3", "limactl version 2.2.1", "Docker version 29.10.1, build 0aedba5", or a
// release tag such as "v0.11.0"
export const toolVersion = (text) => (String(text).match(/(?:version\s+|^v?)(\d+\.\d+\.\d+)/m) ?? [])[1] ?? null;

//   found: [{ name, pin, installed, latest }]; seen: as for decide(). Returns the Slack lines.
export function vmToolLines(found, seen, now = Date.now()) {
  const ups = found.filter((f) => f.installed && f.latest && newer(f.latest, f.installed) > 0)
    .map((f) => ({ key: `${f.name}@${f.latest}`, name: f.name, version: f.latest, installed: f.installed, pin: f.pin, mac: f.mac, say: f.say, reboot: false }));
  const d = decide(ups, seen, new Set(), now);
  const lines = [];
  for (const u of d.install) {
    if (seen[`reported:${u.key}`] !== undefined) continue;
    seen[`reported:${u.key}`] = now;
    lines.push(u.say ? u.say(u) : u.mac
      ? `${u.name} ${u.version} is out, and root's copy on this computer runs ${u.installed}. Move the ${u.pin} pin in circlechat/kit/root-tools.mjs to ${u.version} by pull request, with each archive's SHA-256 from the release's own checksum file. Then, in a quiet window, rerun the installer of each environment with a VM: recursicachat/install.sh, forgejo/install.sh and gateway/install-sealed.sh. Each VM moves to the new release at its next restart.`
      : `${u.name} ${u.version} is out, and this computer runs ${u.installed}. Move ${u.pin} and its checksum in circlechat/tenant/setup-pc.sh to ${u.version} by pull request, then rerun setup-pc.sh.`);
  }
  return lines;
}

async function vmToolsFound(run, latest, tools = VM_TOOLS) {
  const out = [];
  for (const t of tools) {
    if (!fs.existsSync(t.bin)) continue;
    out.push({ name: t.name, pin: t.pin, mac: t.mac, say: t.say, installed: toolVersion(await run(t.bin, t.args)), latest: t.static ? await latestStatic(t.static) : await latest(t.repo) });
  }
  return out;
}
const latestStatic = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    return r.ok ? newestStatic(await r.text()) : null;
  } catch { return null; }
};
const latestRelease = async (repo) => {
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(30_000) });
    return r.ok ? toolVersion((await r.json()).tag_name) : null;
  } catch { return null; }
};

// The Homebrew updates in brew outdated --json=v2's answer. A formula the owner pinned (brew pin)
// waits for the owner: brew upgrade skips it, so it is left out here.
export const brewUpdates = (outdated) => (outdated?.formulae ?? []).filter((f) => !f.pinned)
  .map((f) => ({ key: `${f.name}@${f.current_version}`, name: f.name, version: f.current_version, reboot: false }));

// The updates due now that may install now: all of them when RecursicaChat is quiet, and otherwise
// only those that interrupt no work. Each update that waits is announced once, then again 24 hours
// after the last announcement while the update still waits (seen["waiting:<key>"] holds the time).
//   returns { install, waiting, line }: line is "" when nothing new waits
export function holdUntilQuiet(due, { quiet, why }, seen, now) {
  if (quiet) return { install: due, waiting: [], line: "" };
  const waiting = due.filter((u) => disruptive(u.name));
  const fresh = waiting.filter((u) => seen[`waiting:${u.key}`] === undefined || !(now - seen[`waiting:${u.key}`] < REPEAT_MS));
  for (const u of fresh) seen[`waiting:${u.key}`] = now;
  const line = fresh.length ? `${fresh.map((u) => `${u.name} ${u.version}`).join(", ")} wait${fresh.length === 1 ? "s" : ""} to install. Each one interrupts work, so it waits until RecursicaChat is quiet, with no agent turn running or queued and no service run open. Now: ${why}.` : "";
  return { install: due.filter((u) => !disruptive(u.name)), waiting, line };
}

const siteQuiet = (env) => {
  let site = {};
  try { site = JSON.parse(fs.readFileSync(siteFile(env.OWNER_HOME ?? ""), "utf8")); } catch {}
  return serverQuiet(site);
};

// The Windows update search, as JSON for os-update-notices.mjs windowsItems: each pending update's
// title, KB numbers, RebootBehavior, whether Microsoft marks the update as a security update, and
// the release day, if the update has one.
export const WINDOWS_SEARCH = "$s=(New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher(); $r=$s.Search('IsInstalled=0 and IsHidden=0'); " +
  "[pscustomobject]@{ pending=@($r.Updates | ForEach-Object { $u=$_; [pscustomobject]@{ title=$u.Title; kb=@($u.KBArticleIDs); reboot=[int]$u.InstallationBehavior.RebootBehavior; " +
  "security=([bool]$u.MsrcSeverity -or (@($u.Categories | Where-Object { $_.Name -eq 'Security Updates' }).Count -gt 0)); released=$(if ($u.LastDeploymentChangeTime) { $u.LastDeploymentChangeTime.ToString('yyyy-MM-dd') }) } }) } | ConvertTo-Json -Compress -Depth 4";
// Whether Windows has installed updates and waits for a restart.
export const WINDOWS_REBOOT_PENDING = "Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'";

async function kevList() {
  try {
    const r = await fetch("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", { signal: AbortSignal.timeout(30_000) });
    return new Set((await r.json()).vulnerabilities.map((v) => v.cveID));
  } catch { return new Set(); }
}

export async function check({ env = process.env, post, stateDir = "/var/lib/agent-cluster", now = Date.now(), quiet = () => siteQuiet(env) } = {}) {
  const seenFile = path.join(stateDir, "updates-seen.json"), heldFile = path.join(stateDir, "updates-held.json");
  let seen = {}; try { seen = JSON.parse(fs.readFileSync(seenFile, "utf8")); } catch {}
  const kev = await kevList();
  const lines = [], held = [];
  const computer = env.COMPUTER;
  const tz = clusterTz(env);
  const pending = readPending(stateDir);

  if (!IS_MAC) {
    await sh("apt-get", ["update", "-qq"]);
    const ups = parseAptUpgradable(await sh("apt", ["list", "--upgradable"]));
    for (const u of ups) u.cves = cvesInChangelog(await sh("apt-get", ["changelog", u.name]));
    const d = decide(ups, seen, kev, now);
    if (d.install.length) {
      await sh("apt-get", ["install", "-y", "--only-upgrade", "-o", "Dpkg::Options::=--force-confold", ...d.install.map((u) => u.name)], { env: { ...process.env, DEBIAN_FRONTEND: "noninteractive" } });
      lines.push(`Installed ${d.install.length} Linux security update(s): ${d.install.map((u) => `${u.name} ${u.version}${u.exploited.length ? ` (fixes actively exploited ${u.exploited.join(", ")})` : ""}`).join(", ")}.`);
    }
    held.push(...d.hold.map((u) => ({ kind: "apt", name: u.name, version: u.version, exploited: u.exploited })));
    lines.push(...vmToolLines(await vmToolsFound(sh, latestRelease), seen, now));
  }

  if (IS_MAC) {
    // macOS updates: a person installs each one at the computer (os-update-notices.mjs). The list
    // is read once a day, and each new update posts once, with the commands to run.
    await notifyStep({ store: pending, computer, now, tz, post: (text) => post("info", text),
      list: async () => {
        const major = Number((await sh("sw_vers", ["-productVersion"])).split(".")[0]);
        const r = await runCode("softwareupdate", ["--list"]);
        return r.code === 0 && major > 0 ? macItems(parseSoftwareUpdate(r.stdout, major)) : null;
      } });
    // Root's own Colima, Lima and Docker's command, for the service accounts' VMs (kit/root-tools.mjs),
    // and root's own Tailscale (kit/tailscale-mac.mjs).
    lines.push(...vmToolLines(await vmToolsFound(sh, latestRelease, [...MAC_VM_TOOLS, MAC_TAILSCALE]), seen, now));
    if (env.OWNER) {
      const outdated = JSON.parse((await sh("sudo", [...asOwnerArgs(env.OWNER), "brew", "outdated", "--json=v2"])) || "{}");
      const brews = brewUpdates(outdated);
      const bd = decide(brews, seen, kev, now);
      const q = bd.install.some((u) => disruptive(u.name)) ? await quiet() : { quiet: true, why: "" };
      const go = holdUntilQuiet(bd.install, q, seen, now);
      if (go.line) lines.push(go.line);
      if (go.install.length) {
        await sh("sudo", [...asOwnerArgs(env.OWNER), "brew", "upgrade", ...go.install.map((u) => u.name)]);
        lines.push(`Installed ${go.install.length} Homebrew update(s): ${go.install.map((u) => `${u.name} ${u.version}`).join(", ")}.`);
      }
    }
  }

  if (IS_WSL) {
    // Windows updates that restart the computer: Windows installs each one on its own 7 days after
    // the release, so each new one posts once, with the day, and what to do to install it sooner.
    // The search runs once a day. An update installed and waiting for a restart asks for a time.
    await notifyStep({ store: pending, computer, now, tz, post: (text) => post("info", text),
      list: async () => windowsItems((await runCode("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SEARCH])).stdout) });
    const r = await runCode("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_REBOOT_PENDING]);
    if (/^True\s*$/m.test(r.stdout)) held.push({ kind: "windows", name: "Windows updates installed and waiting for a restart" });
  }

  if (IS_MAC || IS_WSL) writePending(stateDir, pending);
  fs.writeFileSync(seenFile, JSON.stringify(seen), { mode: 0o600 });
  // The check runs hourly: a reboot request goes to Slack only when the held updates change.
  let before = "[]"; try { before = fs.readFileSync(heldFile, "utf8"); } catch {}
  fs.writeFileSync(heldFile, JSON.stringify(held), { mode: 0o600 });
  if (lines.length) await post("info", `:package: ${computer}: ${lines.join(" ")}`);
  if (held.length && JSON.stringify(held) !== before) {
    const ref = `upd-${new Date(now).toISOString().slice(0, 10)}`;
    await post("reboot", `:warning: ${computer} has updates that need a reboot: ${held.map((h) => `${h.name}${h.version ? ` ${h.version}` : ""}${h.exploited?.length ? ` (fixes actively exploited ${h.exploited.join(", ")})` : ""}`).join(", ")}. Pick a time to install and reboot. With no answer, nothing happens until the next check.`, ref);
  }
  return { lines, held };
}

// Runs before each reboot the kit starts. On a Mac, each Colima VM stops cleanly first (colima.mjs).
export async function installHeld({ stateDir = "/var/lib/agent-cluster", env = process.env, mac = IS_MAC, run = sh } = {}) {
  if (mac) await stopColimaVms({ owner: env.OWNER, ownerHome: env.OWNER_HOME, run, envPath: ownerPath() });
  let held = []; try { held = JSON.parse(fs.readFileSync(path.join(stateDir, "updates-held.json"), "utf8")); } catch {}
  const apt = held.filter((h) => h.kind === "apt").map((h) => h.name);
  if (apt.length) await sh("apt-get", ["install", "-y", "--only-upgrade", "-o", "Dpkg::Options::=--force-confold", ...apt], { env: { ...process.env, DEBIAN_FRONTEND: "noninteractive" } });
  fs.writeFileSync(path.join(stateDir, "updates-held.json"), "[]");
}

if (isMain(import.meta.url)) {
  const { makeChannel } = await import("./channel.mjs");
  const chat = makeChannel(process.env);
  const post = (kind, text, ref) => chat.post(process.env.SLACK_CHANNEL_ID, kind, text, ref);
  if (process.argv[2] === "install-held") await installHeld();
  else await check({ post });
}
