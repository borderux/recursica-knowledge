import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { colimaRunner, environmentVms, parseColimaDaemon, parseColimaList, sampleJob, stopColimaVms, stopCommand, STOP_WAIT_MS } from "./colima.mjs";
import { afterBrewUpgrade, installHeld } from "./updates.mjs";
import { ownerPath } from "./owner-path.mjs";
import { VM_TOOLS_PATH } from "../kit/root-tools.mjs";

// An environment's VM job, as recursicachat/, forgejo/ and gateway/ render it from the template: root's
// Colima, Lima and Docker's command on its PATH. A jobPath of null leaves PATH out.
const envPlist = (label, account, home, profile, jobPath = VM_TOOLS_PATH) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>UserName</key><string>${account}</string>
  <key>GroupName</key><string>${account}</string>
  <key>WorkingDirectory</key><string>${home}</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string>
    <string>${home.replace(/\/home$/, "")}/bin/colima-service.sh</string>
    <string>${profile}</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>HOME</key><string>${home}</string>
${jobPath === null ? "" : `    <key>PATH</key><string>${jobPath}</string>\n`}  </dict>
  <key>KeepAlive</key><true/>
</dict></plist>
`;

// A Mac with the cluster's VM, one unlocked client stack's VM, Colima's LaunchDaemon, and, with envs,
// three environments' VMs: RecursicaChat's, a Forgejo's and a sealed stack's gateway, each with its
// own account and LaunchDaemon. Each VM shows as stopped one listing after colima stop.
function mac({ stops = true, envs = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "colima-"));
  const daemons = path.join(home, "LaunchDaemons");
  for (const d of [".colima", "tenants/acme/colima", "tenants/locked", "LaunchDaemons"]) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(daemons, "io.recursica.colima.plist"), "");
  fs.writeFileSync(path.join(daemons, "io.recursica.jobd.plist"), "");
  const vms = { [path.join(home, ".colima")]: { default: "Running" }, [path.join(home, "tenants/acme/colima")]: { acme: "Running" } };
  if (envs) {
    for (const [label, account, base, profile] of [
      ["io.recursica.recursicachat", "_recursicachat", "/opt/recursicachat", "recursicachat"],
      ["io.recursica.forgejo-example", "_forgejo_example", "/opt/forgejo-example", "fj"],
      ["io.recursica.gateway-acme", "_gateway_acme", "/opt/gateway-acme", "gw"],
    ]) {
      fs.writeFileSync(path.join(daemons, `${label}-colima.plist`), envPlist(`${label}-colima`, account, `${base}/home`, profile));
      vms[`${base}/home/.colima`] = { [profile]: "Running" };
    }
    // A job that runs no Colima VM: left alone.
    fs.writeFileSync(path.join(daemons, "io.recursica.recursicachat-backup.plist"), "<plist><dict><key>Label</key><string>io.recursica.recursicachat-backup</string></dict></plist>");
  }
  const calls = [], stopping = new Set();
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    const colimaHome = (args.find((a) => a.startsWith("COLIMA_HOME=")) ?? "").slice(12);
    const i = args.indexOf("colima");
    if (i < 0) return "";
    const [verb, , profile] = args.slice(i + 1);
    if (verb === "stop") stopping.add(`${colimaHome}/${profile}`);
    if (verb !== "list") return "";
    const out = Object.entries(vms[colimaHome] ?? {}).map(([name, status]) => JSON.stringify({ name, status, arch: "aarch64" }));
    for (const name of Object.keys(vms[colimaHome] ?? {})) if (stops && stopping.has(`${colimaHome}/${name}`)) vms[colimaHome][name] = "Stopped";
    return out.join("\n") + "\n";
  };
  let clock = 0;
  const opts = { owner: "owner", ownerHome: home, run, daemonDir: daemons, envPath: "/opt/homebrew/bin:/usr/bin", now: () => clock, sleep: async (ms) => { clock += ms; } };
  return { home, daemons, calls, opts, elapsed: () => clock };
}

test("reads colima list --json, one VM per line", () => {
  assert.deepEqual(parseColimaList('{"name":"default","status":"Running"}\n{"name":"acme","status":"Stopped"}\nnot json\n'),
    [{ name: "default", status: "Running" }, { name: "acme", status: "Stopped" }]);
});

test("before a Mac restart: Colima's LaunchDaemon is booted out, then each VM stops, and the restart waits for colima list", async () => {
  const m = mac();
  const r = await stopColimaVms(m.opts);
  assert.deepEqual(r.running, []);
  const daemon = m.calls.indexOf(`launchctl bootout system ${path.join(m.home, "LaunchDaemons/io.recursica.colima.plist")}`);
  assert.equal(daemon, 0, "the daemon goes first, so launchd never starts the VM again");
  assert.ok(!m.calls.some((c) => c.includes("io.recursica.jobd")), "other services stay");
  const owner = "sudo -u owner -H env PATH=/opt/homebrew/bin:/usr/bin";
  assert.ok(m.calls.includes(`${owner} COLIMA_HOME=${m.home}/.colima colima stop --profile default`));
  assert.ok(m.calls.includes(`${owner} COLIMA_HOME=${m.home}/tenants/acme/colima colima stop --profile acme`), "an unlocked client stack's VM stops too");
  assert.ok(!m.calls.some((c) => c.includes("tenants/locked")), "a locked stack has no Colima folder to read");
  assert.ok(m.calls.lastIndexOf(`${owner} COLIMA_HOME=${m.home}/.colima colima list --json`) > m.calls.indexOf(`${owner} COLIMA_HOME=${m.home}/.colima colima stop --profile default`));
});

test("a VM that never stops holds the restart for 2 minutes, no longer", async () => {
  const m = mac({ stops: false });
  const r = await stopColimaVms(m.opts);
  assert.deepEqual(r.running.map((v) => v.name), ["default", "acme"]);
  assert.equal(m.elapsed(), STOP_WAIT_MS);
});

test("an environment's VM job names the account, the home and the profile; any other plist names no VM", () => {
  assert.deepEqual(parseColimaDaemon(envPlist("io.recursica.forgejo-colima", "_forgejo", "/opt/forgejo/home", "forgejo")),
    { label: "io.recursica.forgejo-colima", account: "_forgejo", home: "/opt/forgejo/home", path: VM_TOOLS_PATH, profile: "forgejo" });
  assert.equal(parseColimaDaemon("<plist><dict><key>Label</key><string>io.recursica.jobd</string></dict></plist>"), null, "no colima-service.sh");
  assert.equal(parseColimaDaemon(envPlist("io.recursica.forgejo-colima", "_forgejo", "home", "forgejo")), null, "a home that is not an absolute path");
  assert.equal(parseColimaDaemon(envPlist("io.recursica.forgejo-colima", "_forgejo", "/opt/forgejo/home", "a b")), null, "a profile with a space");
  // The owner's own daemon runs colima-service.sh inside bash -lc: the owner's VMs are found by folder, not here.
  const owner = '<plist><dict><key>Label</key><string>io.recursica.colima</string><key>UserName</key><string>owner</string><key>ProgramArguments</key><array><string>/bin/bash</string><string>-lc</string><string>HOME=/Users/owner exec /k/kit/colima-service.sh default</string></array></dict></plist>';
  assert.equal(parseColimaDaemon(owner), null);
});

test("the environments' VMs come from the LaunchDaemons their installers write, never the owner's own", () => {
  const m = mac({ envs: true });
  assert.deepEqual(environmentVms(m.daemons).map((e) => [e.label, e.account, e.home, e.profile, path.basename(e.plist)]), [
    ["io.recursica.forgejo-example-colima", "_forgejo_example", "/opt/forgejo-example/home", "fj", "io.recursica.forgejo-example-colima.plist"],
    ["io.recursica.gateway-acme-colima", "_gateway_acme", "/opt/gateway-acme/home", "gw", "io.recursica.gateway-acme-colima.plist"],
    ["io.recursica.recursicachat-colima", "_recursicachat", "/opt/recursicachat/home", "recursicachat", "io.recursica.recursicachat-colima.plist"],
  ]);
  assert.deepEqual(environmentVms(path.join(m.home, "missing")), [], "a Mac with no LaunchDaemons folder has no environments");
});

test("before a Mac restart: each environment's daemon is booted out, and each environment's VM stops as the environment's own account", async () => {
  const m = mac({ envs: true });
  const r = await stopColimaVms(m.opts);
  assert.deepEqual(r.running, []);
  const plists = ["io.recursica.colima", "io.recursica.forgejo-example-colima", "io.recursica.gateway-acme-colima", "io.recursica.recursicachat-colima"].map((l) => path.join(m.daemons, `${l}.plist`));
  assert.deepEqual(r.daemons.slice().sort(), plists.slice().sort());
  const bootouts = m.calls.filter((c) => c.startsWith("launchctl bootout system "));
  assert.deepEqual(bootouts.slice().sort(), plists.map((p) => `launchctl bootout system ${p}`).sort());
  assert.deepEqual(m.calls.slice(0, bootouts.length), bootouts, "every daemon goes first, so launchd never starts a VM again");
  assert.ok(!m.calls.some((c) => c.includes("recursicachat-backup")), "a job that runs no VM stays");
  const as = (account, home) => `sudo -u ${account} -H env HOME=${home} PATH=${VM_TOOLS_PATH} COLIMA_HOME=${home}/.colima colima`;
  assert.ok(m.calls.includes(`${as("_recursicachat", "/opt/recursicachat/home")} stop --profile recursicachat`));
  assert.ok(m.calls.includes(`${as("_forgejo_example", "/opt/forgejo-example/home")} stop --profile fj`));
  assert.ok(m.calls.includes(`${as("_gateway_acme", "/opt/gateway-acme/home")} stop --profile gw`));
  assert.ok(m.calls.includes(`sudo -u owner -H env PATH=/opt/homebrew/bin:/usr/bin COLIMA_HOME=${m.home}/.colima colima stop --profile default`), "the cluster's own VM stops as before");
  assert.ok(m.calls.lastIndexOf(`${as("_gateway_acme", "/opt/gateway-acme/home")} list --json`) > m.calls.indexOf(`${as("_gateway_acme", "/opt/gateway-acme/home")} stop --profile gw`), "the wait reads each environment's VM too");
});

test("an environment's VM job with no PATH runs root's Colima, Lima and Docker's command; the owner's VMs run with the owner's PATH", async () => {
  const calls = [];
  const colima = colimaRunner({ run: async (cmd, args) => { calls.push([cmd, ...args].join(" ")); return ""; }, owner: "owner", envPath: ownerPath() });
  const vm = parseColimaDaemon(envPlist("io.recursica.forgejo-example-colima", "_forgejo_example", "/opt/forgejo-example/home", "fj", null));
  assert.equal(vm.path, undefined, "the job names no PATH");
  await colima(vm, ["list", "--json"]);
  await colima({ home: "/Users/owner/.colima" }, ["list", "--json"]);
  assert.deepEqual(calls, [
    `sudo -u _forgejo_example -H env HOME=/opt/forgejo-example/home PATH=${VM_TOOLS_PATH} COLIMA_HOME=/opt/forgejo-example/home/.colima colima list --json`,
    `sudo -u owner -H env PATH=${ownerPath()} COLIMA_HOME=/Users/owner/.colima colima list --json`,
  ]);
});

test("an environment's VM that never stops holds the restart for 2 minutes, and the list names the account", async () => {
  const m = mac({ stops: false, envs: true });
  const r = await stopColimaVms(m.opts);
  assert.deepEqual(r.running.map((v) => [v.name, v.account]).sort(), [["acme", undefined], ["default", undefined], ["fj", "_forgejo_example"], ["gw", "_gateway_acme"], ["recursicachat", "_recursicachat"]]);
  assert.equal(m.elapsed(), STOP_WAIT_MS);
});

test("the command before a restart by hand: says when the restart is safe, and how to start the VMs again", async () => {
  const env = (m) => ({ OWNER: "owner", OWNER_HOME: m.home, PATH: "/opt/homebrew/bin:/usr/bin" });
  const m = mac({ envs: true });
  const lines = [];
  const { run, daemonDir, now, sleep } = m.opts;
  assert.equal(await stopCommand({ env: env(m), run, daemonDir, now, sleep, mac: true, root: true, out: (l) => lines.push(l) }), 0);
  const text = lines.join("\n");
  assert.match(text, /Every Colima VM is stopped\. The restart is safe now: sudo fdesetup authrestart/);
  assert.match(text, new RegExp(`sudo launchctl bootstrap system ${path.join(m.daemons, "io.recursica.recursicachat-colima.plist")}`));
  assert.match(text, /colima stop --profile gw \(_gateway_acme\)/, "each stop is logged with the account");

  const stuck = mac({ stops: false, envs: true });
  const out = [];
  assert.equal(await stopCommand({ env: env(stuck), run: stuck.opts.run, daemonDir: stuck.daemons, now: stuck.opts.now, sleep: stuck.opts.sleep, mac: true, root: true, out: (l) => out.push(l) }), 1);
  assert.match(out.join("\n"), /Not safe to restart: 5 Colima VMs are still running after 2 minutes: .*fj \(_forgejo_example\)/);
  assert.doesNotMatch(out.join("\n"), /restart is safe/);

  // Not root, no settings, or not a Mac: no command runs.
  for (const [opts, code] of [[{ root: false }, 2], [{ root: true, env: {} }, 2], [{ mac: false }, 0]]) {
    const c = mac({ envs: true });
    assert.equal(await stopCommand({ env: env(c), run: c.opts.run, daemonDir: c.daemons, mac: true, root: true, out: () => {}, ...opts }), code);
    assert.deepEqual(c.calls, []);
  }
});

test("a usage sample names an environment's VM by its launchd job, and a sealed gateway's without the tenant", () => {
  assert.equal(sampleJob("io.recursica.recursicachat-colima"), "io.recursica.recursicachat-colima");
  assert.equal(sampleJob("io.recursica.forgejo-example-colima"), "io.recursica.forgejo-example-colima");
  assert.equal(sampleJob("io.recursica.gateway-acme-colima"), "io.recursica.gateway-colima");
});

test("installHeld stops each Colima VM on a Mac, and on Linux runs no colima command", async () => {
  for (const isMac of [true, false]) {
    const m = mac();
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "held-"));
    await installHeld({ stateDir, mac: isMac, run: m.opts.run, env: { OWNER: "owner", OWNER_HOME: m.home, PATH: "/usr/bin" } });
    assert.equal(m.calls.some((c) => c.endsWith("colima stop --profile default")), isMac, `mac: ${isMac}`);
    assert.equal(m.calls.some((c) => c.endsWith("colima stop --profile acme")), isMac, `mac: ${isMac}`);
    assert.equal(fs.readFileSync(path.join(stateDir, "updates-held.json"), "utf8"), "[]");
  }
});

test("after Homebrew upgrades tailscale, the daemon's copy comes from the new Homebrew binary", async () => {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, ...args].join(" ")); return args.includes("--prefix") ? "/opt/homebrew/opt/tailscale\n" : ""; };
  await afterBrewUpgrade(["git", "tailscale"], { owner: "owner", run });
  assert.deepEqual(calls, [`sudo -u owner -H env PATH=${ownerPath()} brew --prefix tailscale`, "/opt/homebrew/opt/tailscale/bin/tailscaled install-system-daemon"]);
  calls.length = 0;
  await afterBrewUpgrade(["git"], { owner: "owner", run });
  assert.deepEqual(calls, []);
});

// The kit's Ollama service runs its own pinned release, so Homebrew's Ollama is only a client.
test("after Homebrew upgrades ollama or colima, nothing restarts", async () => {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, ...args].join(" ")); return ""; };
  await afterBrewUpgrade(["git", "ollama"], { owner: "owner", run });
  await afterBrewUpgrade(["git", "colima"], { owner: "owner", run });
  assert.deepEqual(calls, []);
});
