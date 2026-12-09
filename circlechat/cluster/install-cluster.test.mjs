// install-cluster.sh with KIT_HOLD_NETWORK=1 and without, run with stand-ins. The sudo stand-in
// records each call and runs nothing, so no test loads a firewall rule or installs a service.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { NFT_LOCKDOWN, nftLockdownFile } from "./platform.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);
const kitRoot = path.join(here, "../..");
const example = JSON.parse(fs.readFileSync(path.join(here, "../site.example.json"), "utf8"));
const SHA = "0123456789abcdef0123456789abcdef01234567";

// A copy of the kit files install-cluster.sh reads, a home folder with site.json, and a stand-in for
// each outside command. The copy sits outside the repository, so the kit check (kit/check-kit.sh)
// reads only the copy.
function sandbox(system, site = example) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-cluster-"));
  const kit = path.join(dir, "kit"), home = path.join(dir, "home"), bin = path.join(dir, "bin"), log = path.join(dir, "calls.log");
  for (const d of ["circlechat/kit", "circlechat/cluster/firewall"]) fs.cpSync(path.join(kitRoot, d), path.join(kit, d), { recursive: true });
  for (const f of ["install-cluster.sh", "kit-repo.mjs", "notice.mjs"]) fs.copyFileSync(path.join(here, f), path.join(kit, "circlechat/cluster", f));
  fs.mkdirSync(path.join(home, "circlechat"), { recursive: true });
  fs.writeFileSync(path.join(home, "circlechat/site.json"), JSON.stringify(site));
  fs.mkdirSync(bin);
  const stub = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  // sudo runs nothing. tee and install read their input, as the real commands do, and cat finds no file.
  stub("sudo", `case "$1" in tee) cat > "${dir}/tee-$(basename "$2")" ;; cat) exit 1 ;; esac; exit 0`);
  for (const t of ["nft", "pfctl", "launchctl", "systemctl", "tcpdump", "age"]) stub(t, "exit 0");
  stub("tailscale", `[ "$1 $2" = "ip -4" ] && echo 100.64.0.1; exit 0`);
  stub("git", `[ "$3" = rev-parse ] && echo ${SHA}; exit 0`);
  stub("uname", `echo ${system}`);
  // RECURSICA_RUNS_DIR: the folder of live-run markers, missing unless a test writes a marker, so a
  // live run on the computer that runs the tests never stops the script here (kit/live-runs.mjs).
  const runs = path.join(dir, "runs");
  const run = (env = {}, node = example.nodes[0].name) => spawnSync("bash", [path.join(kit, "circlechat/cluster/install-cluster.sh"), node], {
    env: { ...process.env, HOME: home, PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, SYSTEMD_UNIT_DIR: path.join(dir, "units"), LAUNCHD_DIR: path.join(dir, "daemons"), RECURSICA_RUNS_DIR: runs, RECURSICA_IGNORE_LIVE_RUNS: "",
      // The test's own Node stands in for root's (kit/lib.sh root_node), which the runner's account owns.
      KIT_ROOT_NODE: process.execPath, KIT_ROOT_NODE_CHECK: "off", ...env },
    encoding: "utf8", cwd: home,
  });
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  const marker = path.join(home, ".recursica-kit/network-applied/install-cluster.sh");
  const written = (name) => { try { return fs.readFileSync(path.join(dir, `tee-${name}`), "utf8"); } catch { return ""; } };
  // A unit's text, as sudo tee wrote it: a launchd job on a Mac, a systemd service on Linux.
  const unitText = (system, name) => written(system === "Darwin" ? `io.recursica.${name}.plist` : `${name}.service`);
  return { run, calls, marker, written, unitText, home, runs, dir, bin, kit, stub };
}

// The calls that change the firewall: a rule load, a write to pf.conf or the rule files, the guard's
// list loader and its load, and the start-up job that loads the rules.
const FIREWALL = /nft -f|pfctl|\/etc\/pf\.conf|\/etc\/agentguard\.nft|pf-(base|lockdown|main)\.conf|nft-lockdown\.nft|lists\.mjs|agentguard-firewall/;

test("with KIT_HOLD_NETWORK=1, install-cluster.sh changes no firewall rule, and installs every other service", () => {
  for (const system of ["Linux", "Darwin"]) {
    const s = sandbox(system);
    const r = s.run({ KIT_HOLD_NETWORK: "1" });
    assert.equal(r.status, 0, `${system}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^Held for a person, with KIT_HOLD_NETWORK=1: the firewall rules, pf\.conf and the agentguard-firewall start-up job\.$/m, system);
    const calls = s.calls().split("\n");
    assert.deepEqual(calls.filter((l) => FIREWALL.test(l)), [], system);
    assert.ok(!calls.some((l) => /^(nft|pfctl) /.test(l)), `${system}: no firewall command runs`);
    for (const unit of ["opencanary", "cluster-agent", "cluster-updater"]) assert.ok(calls.some((l) => l.startsWith("sudo tee") && l.includes(unit)), `${system}: ${unit}`);
    assert.ok(calls.some((l) => l.startsWith("sudo tee /etc/agent-cluster.conf")), system);
    assert.equal(fs.existsSync(s.marker), false, `${system}: a held run records no applied commit`);
  }
});

test("on a Mac, install-cluster.sh installs root's pinned age from root's copy of the kit, and needs no age of the owner's", () => {
  const s = sandbox("Darwin");
  fs.rmSync(path.join(s.bin, "age"));
  const r = s.run({ KIT_HOLD_NETWORK: "1" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(s.calls(), /^sudo \/bin\/bash \/opt\/recursica-kit\/current\/circlechat\/kit\/root-tools\.sh \S+ age$/m);
  // Linux keeps the distribution's age, which the owner installs.
  const l = sandbox("Linux");
  fs.rmSync(path.join(l.bin, "age"));
  const lr = l.run({ KIT_HOLD_NETWORK: "1" });
  assert.equal(lr.status, 1);
  assert.match(lr.stdout, /^age is not installed\. Linux: sudo apt install age\./m);
  assert.doesNotMatch(l.calls(), /root-tools\.sh/);
});

test("without KIT_HOLD_NETWORK, install-cluster.sh loads the Linux firewall rules and records the kit commit it applied", () => {
  const s = sandbox("Linux");
  const r = s.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /Held for a person/);
  const calls = s.calls();
  assert.match(calls, /^sudo tee \/etc\/agentguard\.nft$/m);
  assert.match(calls, /^sudo install -m 755 -o root \S+\/firewall\/nft-load\.sh \/var\/lib\/agent-cluster\/nft-load\.sh$/m);
  assert.match(calls, /^sudo bash \/var\/lib\/agent-cluster\/nft-load\.sh \/etc\/agentguard\.nft$/m);
  assert.doesNotMatch(calls, /^sudo nft -f \/etc\/agentguard\.nft$/m);
  assert.match(calls, /^sudo install -m 644 -o root \S+\/firewall\/nft-lockdown\.nft \/var\/lib\/agent-cluster\/nft-lockdown\.nft$/m);
  assert.match(calls, /^sudo install -m 644 -o root \S+\/cluster\/firewall\/lists\.mjs \/var\/lib\/agent-cluster\/lists\.mjs$/m);
  assert.match(calls, /^sudo bash \/var\/lib\/agent-cluster\/nft-load\.sh \/etc\/agentguard\.nft\nsudo \S+ \/var\/lib\/agent-cluster\/lists\.mjs load$/m, "the lists load from the root-owned copy, right after the rules");
  assert.match(calls, /^sudo tee \S+\/agentguard-firewall\.service$/m);
  assert.equal(fs.readFileSync(s.marker, "utf8"), `${SHA}\n`);
});

// A service's live model run, which a restart would cut short (kit/live-runs.mjs). The marker names
// this test's own process, which runs.
test("install-cluster.sh restarts nothing while a model run is live, and goes on with the override", () => {
  for (const system of ["Linux", "Darwin"]) {
    const s = sandbox(system);
    fs.mkdirSync(s.runs);
    fs.writeFileSync(path.join(s.runs, "example-review.live"), JSON.stringify({ service: "example-review", pid: process.pid, startedAt: "2026-11-28T20:00:00Z", what: "a review of one screen", host: os.hostname() }));
    const r = s.run();
    assert.equal(r.status, 1, `${system}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /^A model run is live, so install-cluster\.sh restarts nothing:$/m, system);
    assert.match(r.stderr, /RECURSICA_IGNORE_LIVE_RUNS=1/, system);
    assert.doesNotMatch(s.calls(), /^(sudo|nft|pfctl|launchctl|systemctl) /m, `${system}: no rule loaded and no service changed`);
    // KIT_HOLD_NETWORK=1 holds the firewall step, as the test above does: on a Linux runner the Darwin
    // case would read the Mac's /etc/pf.conf, which only a Mac has. This test is about the live run.
    const go = s.run({ RECURSICA_IGNORE_LIVE_RUNS: "1", KIT_HOLD_NETWORK: "1" });
    assert.equal(go.status, 0, `${system}: ${go.stdout}${go.stderr}`);
    assert.match(go.stderr, /^RECURSICA_IGNORE_LIVE_RUNS=1: install-cluster\.sh goes on, though a model run is live:$/m, system);
    assert.ok(s.calls().split("\n").some((l) => l.startsWith("sudo tee") && l.includes("cluster-agent")), `${system}: the cluster agent installs with the override`);
  }
});

test("the guard loads the installed Linux lockdown rules, or the kit's own file on a computer without the copy", () => {
  assert.equal(NFT_LOCKDOWN, "/var/lib/agent-cluster/nft-lockdown.nft");
  assert.equal(nftLockdownFile(() => true), NFT_LOCKDOWN);
  assert.equal(nftLockdownFile(() => false), path.join(here, "firewall/nft-lockdown.nft"));
});

// macOS's sudo sets no secure_path, so a bare program after sudo was found on the caller's PATH.
test("on a Mac, install-cluster.sh sets sudo's secure_path in a file visudo checks first; on Linux it leaves sudoers alone", () => {
  const mac = sandbox("Darwin");
  const r = mac.run({ KIT_HOLD_NETWORK: "1" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(mac.written("agent-cluster-secure-path.new"), /^Defaults secure_path="\/usr\/bin:\/bin:\/usr\/sbin:\/sbin(:\/usr\/local\/bin)?"\n$/);
  const calls = mac.calls().split("\n");
  const at = (re) => calls.findIndex((l) => re.test(l));
  const write = at(/^sudo tee \/etc\/sudoers\.d\/agent-cluster-secure-path\.new$/);
  const mode = at(/^sudo chmod 440 \/etc\/sudoers\.d\/agent-cluster-secure-path\.new$/);
  const check = at(/^sudo \/usr\/sbin\/visudo -cf \/etc\/sudoers\.d\/agent-cluster-secure-path\.new$/);
  const move = at(/^sudo mv -f \/etc\/sudoers\.d\/agent-cluster-secure-path\.new \/etc\/sudoers\.d\/agent-cluster-secure-path$/);
  assert.ok(write >= 0 && write < mode && mode < check && check < move, calls.join("\n"));
  assert.match(r.stdout, /^sudo's secure_path is now \S+ \(\/etc\/sudoers\.d\/agent-cluster-secure-path\)\. .* --accept sudoers$/m);
  const linux = sandbox("Linux");
  assert.equal(linux.run({ KIT_HOLD_NETWORK: "1" }).status, 0);
  assert.doesNotMatch(linux.calls(), /sudoers|secure_path/);
});

test("a secure_path file that fails visudo's check is removed, never moved into place, and the script stops", () => {
  const s = sandbox("Darwin");
  s.stub("sudo", 'case "$1" in tee) cat > /dev/null ;; /usr/sbin/visudo) exit 1 ;; esac; exit 0');
  const r = s.run({ KIT_HOLD_NETWORK: "1" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /failed visudo's check, so it was removed, and sudoers is unchanged/);
  const calls = s.calls().split("\n");
  const check = calls.findIndex((l) => l.startsWith("sudo /usr/sbin/visudo -cf "));
  const removed = calls.findLastIndex((l) => l === "sudo rm -f /etc/sudoers.d/agent-cluster-secure-path.new");
  assert.ok(check >= 0 && removed > check, calls.join("\n"));
  assert.ok(!calls.some((l) => l.startsWith("sudo mv -f /etc/sudoers.d/")), "nothing moves into place");
  assert.ok(!calls.some((l) => l.includes("cluster-agent")), "nothing after the step runs");
});

test("install-cluster.sh writes each computer's cluster agent at the computer's Tailscale address", () => {
  const s = sandbox("Linux");
  const r = s.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[1].name);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(s.written("agent-cluster.conf"), new RegExp(`^AGENTS=${example.nodes[0].name}=http://${example.nodes[0].tailnet_address}:7500,${example.nodes[1].name}=http://127\\.0\\.0\\.1:7500$`, "m"));
  assert.doesNotMatch(s.written("agent-cluster.conf"), /host\.docker\.internal/);
});

test("install-cluster.sh writes the kit's GitHub repo as root, from site.json's repos.knowledge", () => {
  const cases = [
    [example.repos.knowledge, "borderux/recursica-knowledge"],
    ["https://github.com/acme/kit-fork", "acme/kit-fork"],
    [undefined, "borderux/recursica-knowledge"],
  ];
  for (const [knowledge, repo] of cases) {
    const site = structuredClone(example);
    if (knowledge === undefined) delete site.repos.knowledge; else site.repos.knowledge = knowledge;
    const s = sandbox("Linux", site);
    const r = s.run({ KIT_HOLD_NETWORK: "1" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // sudo tee writes the file, so root owns the file.
    assert.match(s.calls(), /^sudo tee \/etc\/agent-cluster\.conf$/m);
    assert.match(s.written("agent-cluster.conf"), new RegExp(`^KIT_REPO=${repo.replace("/", "\\/")}$`, "m"), String(knowledge));
    assert.equal((s.written("agent-cluster.conf").match(/^KIT_REPO=/gm) ?? []).length, 1);
  }
});

test("install-cluster.sh stops for a kit repo off GitHub, before it writes anything, because GitHub can verify no commit for root's copy", () => {
  const site = structuredClone(example);
  site.repos.knowledge = "https://git.acme.com/acme/kit.git";
  const s = sandbox("Linux", site);
  const r = s.run({ KIT_HOLD_NETWORK: "1" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /repos\.knowledge in site\.json is off GitHub/);
  assert.equal(s.written("agent-cluster.conf"), "");
  assert.doesNotMatch(s.calls(), /cluster-agent/);
});

test("install-cluster.sh makes root's copy of the kit, then runs each root service from the copy with root's Node", () => {
  for (const system of ["Linux", "Darwin"]) {
    const s = sandbox(system);
    const r = s.run({ KIT_HOLD_NETWORK: "1" });
    assert.equal(r.status, 0, `${system}: ${r.stdout}${r.stderr}`);
    const calls = s.calls();
    // The copy, as root, with the checkout's export code and root's Node, before any unit.
    const exportAt = calls.search(/^sudo env OWNER=\S+ KIT=\S+ KIT_REPO=borderux\/recursica-knowledge .*kit-export\.mjs once$/m);
    assert.ok(exportAt >= 0, `${system}: the first export runs\n${calls}`);
    assert.ok(exportAt < calls.indexOf("cluster-agent"), `${system}: the export runs before the units`);
    const conf = s.written("agent-cluster.conf");
    assert.match(conf, /^KIT_RUN=\/opt\/recursica-kit\/current$/m, system);
    // Root's PATH starts with root's Node's folder and holds only the system's folders after it: never
    // Homebrew's, or any folder another account can change.
    const p = (/^PATH=(.*)$/m.exec(conf) ?? [])[1] ?? "";
    assert.ok(p.startsWith(`${path.dirname(process.execPath)}:`), `${system}: ${p}`);
    const dirs = p.split(":");
    assert.ok(!dirs.includes("/opt/homebrew/bin"), `${system}: ${p}`);
    for (const d of dirs.slice(1)) assert.ok(["/usr/local/sbin", "/usr/local/bin", "/usr/sbin", "/usr/bin", "/sbin", "/bin"].includes(d), `${system}: ${d} in root's PATH`);
    for (const svc of ["agent", "updater", "bot"]) {
      const unit = s.unitText(system, svc === "agent" ? "cluster-agent" : svc === "updater" ? "cluster-updater" : "cluster-bot");
      if (svc === "bot" && !unit) continue;
      assert.match(unit, new RegExp(`/bin/bash /opt/recursica-kit/current/circlechat/cluster/kit-run\\.sh ${process.execPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} circlechat/cluster/${svc}\\.mjs`), `${system}: ${svc}\n${unit}`);
      assert.doesNotMatch(unit, /\/kit\/circlechat\/cluster\/(agent|updater|bot)\.mjs/, `${system}: ${svc} runs nothing from the checkout`);
    }
  }
});

test("install-cluster.sh installs the nightly security check on the control Mac only, at 05:30, from root's copy", () => {
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const s = sandbox("Darwin");
  const r = s.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[0].name);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const unit = s.unitText("Darwin", "cluster-security-check");
  assert.match(unit, /<key>Label<\/key><string>io\.recursica\.cluster-security-check<\/string>/);
  assert.match(unit, /<key>UserName<\/key><string>root<\/string>/);
  assert.match(unit, /<key>StartCalendarInterval<\/key><dict><key>Hour<\/key><integer>5<\/integer><key>Minute<\/key><integer>30<\/integer><\/dict>/);
  assert.match(unit, new RegExp(`/bin/bash /opt/recursica-kit/current/circlechat/cluster/kit-run\\.sh ${esc(process.execPath)} circlechat/cluster/security-check\\.mjs`));
  assert.match(unit, /\. \/etc\/agent-cluster\.conf; \. \/etc\/agent-cluster\.env;/, "the job reads the cluster's settings and secrets, for the Slack post");
  assert.match(unit, /<key>StandardOutPath<\/key><string>\/var\/lib\/agent-cluster\/cluster-security-check\.log<\/string>/, "the log, with paths in the owner's home, is root's alone");
  // A helper Mac and a Linux control computer get no security check.
  const helper = sandbox("Darwin");
  assert.equal(helper.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[1].name).status, 0);
  assert.equal(helper.unitText("Darwin", "cluster-security-check"), "");
  const linux = sandbox("Linux");
  assert.equal(linux.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[0].name).status, 0);
  assert.equal(linux.unitText("Linux", "cluster-security-check"), "");
  assert.doesNotMatch(linux.calls(), /cluster-security-check/);
});

test("install-cluster.sh installs the gateway health check on the control Mac only, hourly, from root's copy", () => {
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const s = sandbox("Darwin");
  const r = s.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[0].name);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const unit = s.unitText("Darwin", "cluster-gateway-health");
  assert.match(unit, /<key>Label<\/key><string>io\.recursica\.cluster-gateway-health<\/string>/);
  assert.match(unit, /<key>UserName<\/key><string>root<\/string>/);
  assert.match(unit, /<key>StartInterval<\/key><integer>3600<\/integer>/);
  assert.match(unit, new RegExp(`/bin/bash /opt/recursica-kit/current/circlechat/cluster/kit-run\\.sh ${esc(process.execPath)} circlechat/cluster/gateway-health\\.mjs`));
  assert.match(unit, /\. \/etc\/agent-cluster\.conf; \. \/etc\/agent-cluster\.env;/, "the job reads the cluster's settings and secrets, for the Slack post");
  assert.match(unit, /<key>StandardOutPath<\/key><string>\/var\/lib\/agent-cluster\/cluster-gateway-health\.log<\/string>/);
  const helper = sandbox("Darwin");
  assert.equal(helper.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[1].name).status, 0);
  assert.equal(helper.unitText("Darwin", "cluster-gateway-health"), "");
  const linux = sandbox("Linux");
  assert.equal(linux.run({ KIT_HOLD_NETWORK: "1" }, example.nodes[0].name).status, 0);
  assert.equal(linux.unitText("Linux", "cluster-gateway-health"), "");
});

// Started by root on a Mac, from any admin's account (kit/setup-as.sh): the owner comes from the
// cluster's settings, and the settings install-cluster.sh writes keep that owner and the owner's
// home folder, never root or the admin who ran sudo. Root's steps run with no sudo, and each owner's
// step, such as the owner's Node, through sudo -u <owner> -H. The stand-ins write root's files into
// the test's folder, and the run stops at root's copy of the kit, which a stand-in refuses.
test("started by root on a Mac, install-cluster.sh writes the cluster's owner, never root or the admin who ran sudo", () => {
  const s = sandbox("Darwin");
  const me = os.userInfo().username;
  const conf = path.join(s.dir, "agent-cluster.conf");
  fs.writeFileSync(conf, `COMPUTER=${example.nodes[0].name}\nOWNER=${me}\nKIT=${s.kit}\n`);
  fs.chmodSync(conf, 0o644);
  s.stub("id", `case "$1" in -u) echo 0 ;; -un) echo root ;; *) exec /usr/bin/id "$@" ;; esac`);
  s.stub("dscl", `echo "NFSHomeDirectory: ${s.home}"`);
  // sudo runs only the owner's steps, as this account: sudo -u <owner> -H <command>.
  s.stub("sudo", `[ "$1" = -u ] || exit 0\nshift 3\nexec "$@"`);
  // A root step's write to the system's folders lands in the test's folder; anything else runs.
  const rootStep = (cmd, real) => s.stub(cmd, `for a in "$@"; do case "$a" in /etc/*|/var/lib/*|/Library/*|/usr/local/*) ${cmd === "tee" ? `cat > "${s.dir}/tee-$(basename "$a")"; ` : ""}exit 0 ;; esac; done\nexec ${real} "$@"`);
  rootStep("mkdir", "/bin/mkdir");
  rootStep("chmod", "/bin/chmod");
  rootStep("install", "/usr/bin/install");
  rootStep("tee", "/usr/bin/tee");
  // sudo's secure_path file (install-cluster.sh): its moves land in the test's folder, and visudo passes it.
  rootStep("rm", "/bin/rm");
  rootStep("chown", "\"$(PATH=/usr/bin:/bin:/usr/sbin:/sbin command -v chown)\""); // /usr/sbin on a Mac, /usr/bin on Linux
  rootStep("mv", "/bin/mv");
  s.stub("visudo", "exit 0");
  s.stub("env", `case "$*" in *kit-export.mjs*) echo "no copy of the kit in a test" >&2; exit 1 ;; esac\nexec /usr/bin/env "$@"`);
  const r = s.run({
    CLUSTER_CONF: conf, CLUSTER_CONF_ROOT_UID: String(process.getuid()), SUDO_USER: "admin-b", KIT_VISUDO: path.join(s.bin, "visudo"),
    KIT_SETUP_COPIES: path.join(s.dir, "no-copies"), KIT_SETUP_ROOT_PATH: `${s.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
    KIT_OWNER_PATH: `${s.bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
    // Root's own Tailscale command (kit/setup-as.sh root_tailscale): the test's stand-in, which the
    // runner's account owns.
    KIT_ROOT_TAILSCALE: path.join(s.bin, "tailscale"), KIT_ROOT_TAILSCALE_CHECK: "off",
  });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`for the cluster's owner, ${me}, run by admin-b`));
  assert.match(r.stdout, /^Root's copy of the kit failed/m, "the run gets as far as root's copy");
  const written = s.written("agent-cluster.conf");
  assert.match(written, new RegExp(`^OWNER=${me}$`, "m"));
  assert.doesNotMatch(written, /^OWNER=(root|admin-b)$/m);
  assert.equal((written.match(/^OWNER=/gm) ?? []).length, 1);
  assert.ok(written.split("\n").includes(`OWNER_HOME=${s.home}`), written);
  assert.ok(written.split("\n").includes(`DOCKER_CONFIG=${s.home}/.docker`), written);
  assert.ok(written.split("\n").includes(`KIT=${s.kit}`), "the owner's checkout, where the update job reads git");
  const calls = s.calls();
  assert.match(calls, /^tee \/etc\/agent-cluster\.conf$/m, "root writes the settings itself");
  assert.doesNotMatch(calls, /^sudo (?!-u )/m, "no sudo but the owner's steps");
  assert.match(calls, /^tailscale ip -4$/m, "root asks root's own tailscale for this computer's address");
  assert.doesNotMatch(calls, /^sudo -u \S+ -H \S+ (.* )?tailscale\b/m, "never the owner's tailscale");
  assert.doesNotMatch(r.stdout, /No Tailscale address found/);
  assert.match(calls, new RegExp(`^sudo -u ${me} -H /usr/bin/env -i HOME=\\S+ USER=${me} LOGNAME=${me} PATH=\\S+ (\\w+=\\S+ )*node --input-type=module `, "m"), "the owner's Node reads site.json as the owner");
});

// The Mac's firewall step reads /etc/pf.conf, which only a Mac has, so this test reads the step's
// lines. A rerun with an unchanged start-up job used to write the rule files and load none of them.
test("on a Mac, the firewall step loads the anchor from root's copy after writing the rules, before the start-up job and the lists", () => {
  const text = fs.readFileSync(path.join(here, "install-cluster.sh"), "utf8");
  const step = text.slice(text.indexOf("# network-step begin"), text.indexOf("# network-step end"));
  const mac = step.slice(step.indexOf("pf_rules \"$f\""));
  const at = (s) => { const i = mac.indexOf(s); assert.ok(i >= 0, s); return i; };
  const load = at('as_root "$ROOT_NODE" "$KIT_RUN/circlechat/cluster/firewall/anchor-load.mjs" || {');
  assert.ok(at("pf_rules \"$f\" | as_root tee") < load, "the rule files are written first");
  assert.ok(at("as_root tee /etc/pf.conf") < load, "and pf.conf");
  assert.ok(load < at("install_unit agentguard-firewall"), "the anchor loads before the start-up job, which loads the main rules");
  assert.ok(load < at('as_root "$ROOT_NODE" /var/lib/agent-cluster/lists.mjs load'), "the lists load after, refilling the anchor's tables");
});
