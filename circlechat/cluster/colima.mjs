// Before the kit restarts a Mac: stop each Colima VM cleanly. A VM that is still running when macOS
// restarts can lose writes to the VM's disk, where the stack's containers and volumes live.
//
//   1. Boot out each Colima LaunchDaemon, so launchd never starts a VM again: the owner's
//      (setup-host.sh), and each environment's (environmentVms).
//   2. Run colima stop for each VM: the cluster's own VMs, each unlocked client stack's VMs, and each
//      environment's VM, as the environment's own account.
//   3. Wait until colima list shows each VM stopped, for up to 2 minutes.
//
// Before a restart by hand, such as sudo fdesetup authrestart, run the same steps as root:
//
//   node colima.mjs stop    with OWNER and OWNER_HOME from /etc/agent-cluster.conf
//
// The command says when every VM has stopped and the restart is safe, and exits 1 while a VM runs.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { isMain } from "../kit/main-module.mjs";
import { ownerPath } from "./owner-path.mjs";
import { VM_TOOLS_PATH } from "../kit/root-tools.mjs";

export const STOP_WAIT_MS = 2 * 60_000;
const DAEMON = /^io\.recursica\.colima.*\.plist$/;
// An environment's VM job: <label>-colima.plist, from recursicachat/, forgejo/ or gateway/.
const ENV_DAEMON = /^io\.recursica\.[a-z0-9._-]+-colima\.plist$/;
const SEALED_GATEWAY = /^io\.recursica\.gateway-/;

// colima list --json prints one VM per line: {"name":"default","status":"Running",...}
export function parseColimaList(text) {
  return String(text).split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((v) => v?.name).map((v) => ({ name: v.name, status: v.status }));
}

// Each Colima folder: the owner's own, and the folder inside each unlocked client stack's disk image.
export function colimaHomes(ownerHome) {
  const out = [path.join(ownerHome, ".colima")];
  const tenants = path.join(ownerHome, "tenants");
  if (fs.existsSync(tenants)) for (const t of fs.readdirSync(tenants)) out.push(path.join(tenants, t, "colima"));
  return out.filter((d) => fs.existsSync(d));
}

/**
 * The VM that a LaunchDaemon's plist runs with the kit's colima-service.sh, or null. The kit renders
 * each environment's plist from one template: io.recursica.recursicachat-colima.plist,
 * io.recursica.forgejo-colima.plist or io.recursica.gateway-colima.plist. Each names the account in
 * UserName, the account's home in HOME, and the VM's profile after colima-service.sh.
 */
export function parseColimaDaemon(text) {
  const s = String(text);
  const str = (key, within = s) => within.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1];
  const args = [...(s.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1] ?? "").matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
  const envs = s.match(/<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/)?.[1] ?? "";
  const i = args.findIndex((a) => a.endsWith("/colima-service.sh"));
  const vm = { label: str("Label"), account: str("UserName"), home: str("HOME", envs), path: str("PATH", envs), profile: args[i + 1] };
  if (i < 0 || !vm.label || !/^[_a-z][a-z0-9_-]*$/.test(vm.account ?? "") || !/^\/[A-Za-z0-9._/-]+$/.test(vm.home ?? "") || !/^[A-Za-z0-9._-]+$/.test(vm.profile ?? "")) return null;
  return vm;
}

/**
 * Each environment's Colima VM on this Mac: RecursicaChat's, each Forgejo's and each sealed stack's
 * gateway. Each VM runs under the environment's own account, from a LaunchDaemon the environment's
 * installer writes: <label>-colima.plist. So the list comes from the plists in daemonDir, and an
 * environment that is not installed has no plist. Each entry: { label, plist, account, home, path,
 * profile }. A plist that runs no colima-service.sh, or names no account, home or profile, is left out.
 */
export function environmentVms(daemonDir = "/Library/LaunchDaemons") {
  let names = []; try { names = fs.readdirSync(daemonDir); } catch { return []; }
  const out = [];
  for (const f of names.filter((n) => ENV_DAEMON.test(n) && !DAEMON.test(n)).sort()) {
    let vm = null; try { vm = parseColimaDaemon(fs.readFileSync(path.join(daemonDir, f), "utf8")); } catch {}
    if (vm) out.push({ ...vm, plist: path.join(daemonDir, f) });
  }
  return out;
}

/**
 * The name a usage sample gives an environment's VM: the VM's launchd job. A sealed stack's gateway
 * is named io.recursica.gateway-colima, with the client's tenant left out: the samples are copied
 * into other programs' folders (usage-export.mjs).
 */
export const sampleJob = (label) => (sealedGateway(label) ? "io.recursica.gateway-colima" : label);

/** Whether an environment's VM is a sealed stack's gateway: the kit runs no command inside it. */
export const sealedGateway = (label) => SEALED_GATEWAY.test(label ?? "");

/** A VM as a log line names it: the profile, and an environment's account. */
export const vmName = (v) => (v.account ? `${v.name} (${v.account})` : v.name);

// Each Colima command for one folder of VMs: as the owner for the owner's folders, or as an
// environment's account, with the account's own home and PATH from the environment's plist, or root's
// own Colima, Lima and Docker's command (kit/root-tools.mjs VM_TOOLS_PATH) for a plist with no PATH.
// The owner's Colima runs with the owner's PATH (owner-path.mjs): root's PATH holds no Homebrew.
export function colimaRunner({ run, owner, envPath, timeout }) {
  return (where, args) => where.account
    ? run("sudo", ["-u", where.account, "-H", "/usr/bin/env", `HOME=${where.home}`, `PATH=${where.path ?? VM_TOOLS_PATH}`, `COLIMA_HOME=${path.join(where.home, ".colima")}`, "colima", ...args], { timeout })
    : run("sudo", ["-u", owner, "-H", "/usr/bin/env", `PATH=${envPath}`, `COLIMA_HOME=${where.home}`, "colima", ...args], { timeout });
}

//   run(cmd, args, opts): the command's output, or "" on a failure
//   log(line): each step, for the command by hand
// Returns { running, daemons }: each VM still running after the wait, and each plist booted out.
export async function stopColimaVms({ owner, ownerHome, run, envPath = ownerPath(), daemonDir = "/Library/LaunchDaemons",
  waitMs = STOP_WAIT_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = () => {} } = {}) {
  let owned = []; try { owned = fs.readdirSync(daemonDir).filter((f) => DAEMON.test(f)).map((f) => path.join(daemonDir, f)); } catch {}
  const envs = environmentVms(daemonDir);
  const daemons = [...owned, ...envs.map((e) => e.plist)];
  // Each daemon at once: launchd stops each service's VM with colima stop, which can take a minute.
  await Promise.all(daemons.map((p) => { log(`Booting out ${p}`); return run("launchctl", ["bootout", "system", p], { timeout: waitMs }); }));
  const colima = colimaRunner({ run, owner, envPath, timeout: waitMs });
  const places = [...colimaHomes(ownerHome).map((home) => ({ home })), ...envs];
  const list = async () => {
    const out = [];
    for (const p of places) for (const v of parseColimaList(await colima(p, ["list", "--json"]))) out.push({ ...v, home: p.home, ...(p.account ? { account: p.account, label: p.label, path: p.path } : {}) });
    return out;
  };
  const left = (await list()).filter((v) => v.status !== "Stopped");
  await Promise.all(left.map((v) => { log(`colima stop --profile ${vmName(v)}`); return colima(v, ["stop", "--profile", v.name]); }));
  const end = now() + waitMs;
  for (;;) {
    const running = (await list()).filter((v) => v.status !== "Stopped");
    if (!running.length || now() >= end) return { running, daemons };
    await sleep(5000);
  }
}

// The command by hand: stop every VM, then say whether the restart is safe.
export async function stopCommand({ env = process.env, run, out = console.log, mac = process.platform === "darwin", root = process.getuid?.() === 0, ...opts } = {}) {
  if (!mac) { out("Only a Mac runs the kit's Colima VMs. Nothing to stop."); return 0; }
  if (!root) { out("Run it as root: sudo bash -c 'set -a; . /etc/agent-cluster.conf; set +a; node \"$KIT_RUN/circlechat/cluster/colima.mjs\" stop'"); return 2; }
  if (!env.OWNER || !env.OWNER_HOME) { out("OWNER and OWNER_HOME are not set. Read them from /etc/agent-cluster.conf, which install-cluster.sh writes."); return 2; }
  const { running, daemons } = await stopColimaVms({ owner: env.OWNER, ownerHome: env.OWNER_HOME, run, envPath: ownerPath(), log: out, ...opts });
  const again = daemons.map((p) => `  sudo launchctl bootstrap system ${p}`);
  if (running.length) {
    out(`Not safe to restart: ${running.length} Colima VM${running.length === 1 ? " is" : "s are"} still running after 2 minutes: ${running.map(vmName).join(", ")}.`);
    out("Run this command again, or stop each VM by hand, before the restart.");
    if (again.length) out(`To start the VMs again without a restart, run:\n${again.join("\n")}`);
    return 1;
  }
  out("Every Colima VM is stopped. The restart is safe now: sudo fdesetup authrestart");
  out("Restart soon: a setup or install run, such as the update job's, starts a booted-out VM's daemon again. launchd starts each VM at the next start-up.");
  if (again.length) out(`To start the VMs again without a restart, run:\n${again.join("\n")}`);
  return 0;
}

if (isMain(import.meta.url)) {
  if (process.argv[2] !== "stop") { console.error("usage: colima.mjs stop"); process.exit(2); }
  // A service account can't read every folder, such as the person's home: each command runs from /.
  process.chdir("/");
  const exec = promisify(execFile);
  const run = async (cmd, args, opts = {}) => { try { return (await exec(cmd, args, { maxBuffer: 32 << 20, timeout: STOP_WAIT_MS, ...opts })).stdout; } catch (e) { return e.stdout ?? ""; } };
  process.exit(await stopCommand({ run }));
}
