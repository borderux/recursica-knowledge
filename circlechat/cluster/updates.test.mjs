import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { brewUpdates, decide, holdUntilQuiet, parseAptUpgradable, cvesInChangelog, parseSoftwareUpdate, SOAK_MS, toolVersion, vmToolLines, VM_TOOLS, MAC_VM_TOOLS, MAC_TAILSCALE, newestStatic, WINDOWS_SEARCH, WINDOWS_REBOOT_PENDING } from "./updates.mjs";
import { ROOT_TOOLS, VM_COLIMA, VM_DOCKER, VM_LIMACTL } from "../kit/root-tools.mjs";
import { TAILSCALE, TAILSCALE_CLI, TAILSCALE_STEPS } from "../kit/tailscale-mac.mjs";

test("an update waits 7 days from first sight, then installs; a reboot update is held", () => {
  const seen = {}, t = 1_800_000_000_000;
  const ups = [{ key: "curl@1", name: "curl", reboot: false }, { key: "linux-image@2", name: "linux-image-6.8", reboot: true }];
  let d = decide(ups, seen, new Set(), t);
  assert.equal(d.wait.length, 2);
  d = decide(ups, seen, new Set(), t + SOAK_MS);
  assert.deepEqual(d.install.map((u) => u.name), ["curl"]);
  assert.deepEqual(d.hold.map((u) => u.name), ["linux-image-6.8"]);
});

test("a fix for an actively exploited flaw skips the wait", () => {
  const d = decide([{ key: "openssl@3", name: "openssl", reboot: false, cves: ["CVE-2026-0001"] }], {}, new Set(["CVE-2026-0001"]), 1);
  assert.equal(d.install.length, 1);
  assert.deepEqual(d.install[0].exploited, ["CVE-2026-0001"]);
});

test("reads only security-channel updates from apt", () => {
  const ups = parseAptUpgradable(`Listing...
curl/noble-security,noble-updates 8.5.0-2ubuntu10.5 amd64 [upgradable from: 8.5.0-2ubuntu10.4]
vim/noble-updates 2:9.1.0016-1ubuntu7.4 amd64 [upgradable from: 2:9.1.0016-1ubuntu7.3]
linux-image-generic/noble-security 6.8.0.50.50 amd64 [upgradable from: 6.8.0.49.49]`);
  assert.deepEqual(ups.map((u) => [u.name, u.reboot]), [["curl", false], ["linux-image-generic", true]]);
});

test("reads the CVE IDs of the newest changelog entry only", () => {
  const text = `curl (8.5.0-2ubuntu10.5) noble-security; urgency=medium

  * SECURITY UPDATE: CVE-2026-1111 and CVE-2026-2222

curl (8.5.0-2ubuntu10.4) noble-security; urgency=medium

  * SECURITY UPDATE: CVE-2025-9999`;
  assert.deepEqual(cvesInChangelog(text), ["CVE-2026-1111", "CVE-2026-2222"]);
});

test("skips a new major macOS version, and marks restarts and rapid responses", () => {
  const ups = parseSoftwareUpdate(`Software Update found the following new or updated software:
* Label: macOS Tahoe 26.1-25B78
\tTitle: macOS Tahoe 26.1, Version: 26.1, Size: 4000000KiB, Recommended: YES, Action: restart,
* Label: macOS 27 Beta-26A1
\tTitle: macOS 27, Version: 27.0, Size: 9000000KiB, Recommended: YES, Action: restart,
* Label: Safari26.1-26.1
\tTitle: Safari, Version: 26.1, Size: 200000KiB, Recommended: YES,`, 26);
  assert.deepEqual(ups.map((u) => [u.name, u.reboot]), [["macOS Tahoe 26.1", true], ["Safari", false]]);
});

import { chooseDigests } from "./images.mjs";
test("a new image version waits 7 days before a stack uses it", () => {
  const seen = {}, t = 1_800_000_000_000;
  const tags = [{ tag: "postgres:16", current: "sha256:old", pulled: "sha256:new" }, { tag: "redis:7", current: "sha256:same", pulled: "sha256:same" }];
  assert.deepEqual(chooseDigests(tags, seen, t).map((c) => [c.tag, c.use]), [["postgres:16", "sha256:old"], ["redis:7", "sha256:same"]]);
  assert.deepEqual(chooseDigests(tags, seen, t + SOAK_MS).map((c) => [c.tag, c.use, c.changed]), [["postgres:16", "sha256:new", true], ["redis:7", "sha256:same", false]]);
});

test("an image version marked as failed is never used, and a later version still can be", () => {
  const seen = { "postgres:16@sha256:bad": Number.MAX_SAFE_INTEGER };
  const t = 1_900_000_000_000;
  assert.equal(chooseDigests([{ tag: "postgres:16", current: "sha256:old", pulled: "sha256:bad" }], seen, t)[0].use, "sha256:old");
  assert.equal(chooseDigests([{ tag: "postgres:16", current: "sha256:old", pulled: "sha256:new" }], seen, t + SOAK_MS)[0].use, "sha256:old");
  assert.equal(chooseDigests([{ tag: "postgres:16", current: "sha256:old", pulled: "sha256:new" }], seen, t + 2 * SOAK_MS)[0].use, "sha256:new");
});


test("reads Lima's and Colima's versions, and a release tag", () => {
  assert.equal(toolVersion("colima version 0.10.3\ngit commit: abc\n"), "0.10.3");
  assert.equal(toolVersion("limactl version 2.2.1\n"), "2.2.1");
  assert.equal(toolVersion("v0.11.0"), "0.11.0");
  assert.equal(toolVersion(""), null);
  assert.deepEqual(VM_TOOLS.map((t) => [t.name, t.repo, t.pin]), [["Colima", "abiosoft/colima", "COLIMA_VERSION"], ["Lima", "lima-vm/lima", "LIMA_VERSION"]]);
});

test("a new Lima or Colima release posts once in Slack after 7 days, with the pin to move", () => {
  const seen = {}, t0 = 1_800_000_000_000;
  const found = [{ name: "Colima", pin: "COLIMA_VERSION", installed: "0.10.3", latest: "0.11.0" }, { name: "Lima", pin: "LIMA_VERSION", installed: "2.2.1", latest: "2.2.1" }];
  assert.deepEqual(vmToolLines(found, seen, t0), [], "the release waits 7 days");
  const lines = vmToolLines(found, seen, t0 + SOAK_MS);
  assert.deepEqual(lines, ["Colima 0.11.0 is out, and this computer runs 0.10.3. Move COLIMA_VERSION and its checksum in circlechat/tenant/setup-pc.sh to 0.11.0 by pull request, then rerun setup-pc.sh."]);
  assert.deepEqual(vmToolLines(found, seen, t0 + SOAK_MS + 3600_000), [], "once per release");
  assert.deepEqual(vmToolLines([{ name: "Lima", pin: "LIMA_VERSION", installed: "2.3.0", latest: "2.2.1" }], {}, t0 + SOAK_MS), [], "an older release is no update");
});

test("on a Mac, the update job reads root's own Colima, Lima and Docker's command, each with its pin in kit/root-tools.mjs", () => {
  assert.deepEqual(MAC_VM_TOOLS.map((t) => [t.name, t.bin, t.pin]), [["Colima", VM_COLIMA, "colima"], ["Lima", VM_LIMACTL, "lima"], ["Docker's command", VM_DOCKER, "docker"]]);
  for (const t of MAC_VM_TOOLS) {
    assert.ok(ROOT_TOOLS[t.pin], `${t.name}: kit/root-tools.mjs pins ${t.pin}`);
    assert.ok(t.mac && (t.repo || t.static), t.name);
    // The release the update job watches is the one the pin downloads from.
    const url = ROOT_TOOLS[t.pin].archives.arm64.url;
    assert.ok(t.repo ? url.startsWith(`https://github.com/${t.repo}/releases/download/`) : url.startsWith(t.static), `${t.name}: ${url}`);
  }
  assert.equal(toolVersion("Docker version 29.10.1, build 0aedba5\n"), "29.10.1");
  assert.equal(toolVersion("limactl version 2.3.0\n"), "2.3.0");
});

test("newestStatic: the newest version in Docker's static downloads' list", () => {
  const list = [
    '<a href="docker-29.9.0.tgz">docker-29.9.0.tgz</a>',
    '<a href="docker-29.10.1.tgz">docker-29.10.1.tgz</a>',
    '<a href="docker-29.10.1.tgz.sha256">docker-29.10.1.tgz.sha256</a>',
    '<a href="docker-29.2.11.tgz">docker-29.2.11.tgz</a>',
    '<a href="docker-28.5.2.tgz">docker-28.5.2.tgz</a>',
  ].join("\n");
  assert.equal(newestStatic(list), "29.10.1", "by number, not by text");
  assert.equal(newestStatic("<html>nothing here</html>"), null);
  assert.equal(newestStatic(""), null);
});

test("a new release of a Mac pin posts once in Slack after 7 days, with the pin in kit/root-tools.mjs and each installer to rerun", () => {
  const seen = {}, t0 = 1_800_000_000_000;
  const found = [
    { name: "Colima", pin: "colima", mac: true, installed: "0.10.3", latest: "0.10.3" },
    { name: "Lima", pin: "lima", mac: true, installed: "2.3.0", latest: "2.4.0" },
    { name: "Docker's command", pin: "docker", mac: true, installed: "29.10.1", latest: null },
  ];
  assert.deepEqual(vmToolLines(found, seen, t0), [], "the release waits 7 days");
  assert.deepEqual(vmToolLines(found, seen, t0 + SOAK_MS), [
    "Lima 2.4.0 is out, and root's copy on this computer runs 2.3.0. Move the lima pin in circlechat/kit/root-tools.mjs to 2.4.0 by pull request, with each archive's SHA-256 from the release's own checksum file. Then, in a quiet window, rerun the installer of each environment with a VM: recursicachat/install.sh, forgejo/install.sh and gateway/install-sealed.sh. Each VM moves to the new release at its next restart.",
  ]);
  assert.deepEqual(vmToolLines(found, seen, t0 + SOAK_MS + 3600_000), [], "once per release");
  assert.deepEqual(vmToolLines([{ name: "Docker's command", pin: "docker", mac: true, installed: "29.10.1", latest: "29.9.0" }], {}, t0 + SOAK_MS), [], "an older release is no update");
});

// Root's own Tailscale (kit/tailscale-mac.mjs): the update job reads root's build's version, and a
// new release posts once, after 7 days, with the pins to move and the build and swap to run.
test("a new Tailscale release posts once in Slack after 7 days, with the pins in kit/tailscale-mac.mjs, the build and the swap", () => {
  assert.equal(MAC_TAILSCALE.bin, TAILSCALE_CLI);
  assert.deepEqual(MAC_TAILSCALE.args, ["version"]);
  assert.ok(TAILSCALE.repo.startsWith(`https://github.com/${MAC_TAILSCALE.repo}.`), "the release the job watches is the repository the build fetches");
  // tailscale version's first line is the version.
  assert.equal(toolVersion(`${TAILSCALE.version}\n  tailscale commit: ${TAILSCALE.commit}\n  long version: 1.104.7-tcbc74fe48\n`), TAILSCALE.version);
  assert.equal(toolVersion("v1.106.4"), "1.106.4");
  assert.equal(TAILSCALE_STEPS, "sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh");
  const seen = {}, t0 = 1_800_000_000_000;
  const found = [{ name: MAC_TAILSCALE.name, pin: MAC_TAILSCALE.pin, mac: true, say: MAC_TAILSCALE.say, installed: "1.104.7", latest: "1.106.4" }];
  assert.deepEqual(vmToolLines(found, seen, t0), [], "the release waits 7 days");
  assert.deepEqual(vmToolLines(found, seen, t0 + SOAK_MS), [
    "Tailscale 1.106.4 is out, and root's build on this computer is 1.104.7. Move the pins in circlechat/kit/tailscale-mac.mjs to 1.106.4 by pull request: the version, its tag and the full commit the tag names, and, when the release's go.mod names a newer Go, Go's version and both archives' SHA-256 from go.dev. Once root's copy of the kit has the change, at the computer: sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh build. Then, in a quiet window: sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh swap. The swap restarts tailscaled, so the tailnet drops for a few seconds.",
  ]);
  assert.deepEqual(vmToolLines(found, seen, t0 + SOAK_MS + 3600_000), [], "once per release");
});

test("an update that interrupts work waits for a quiet RecursicaChat, announced once; a quiet update installs at once", () => {
  const due = [{ key: "colima@1.2", name: "colima", version: "1.2" }, { key: "gh@2.9", name: "gh", version: "2.9" }, { key: "lima@2.4", name: "lima", version: "2.4" }];
  const seen = {};
  const busy = { quiet: false, why: "1 service request(s) open for a driven agent" };
  let r = holdUntilQuiet(due, busy, seen, 1000);
  assert.deepEqual(r.install.map((u) => u.name), ["gh"]);
  assert.deepEqual(r.waiting.map((u) => u.name), ["colima", "lima"]);
  assert.match(r.line, /colima 1\.2, lima 2\.4 wait to install.*Now: 1 service request/);
  assert.match(r.line, /quiet, with no agent turn running or queued and no service run open\./);
  assert.doesNotMatch(r.line, /online/, "a person online doesn't hold an update");
  r = holdUntilQuiet(due, busy, seen, 2000);
  assert.equal(r.line, "", "announced once");
  r = holdUntilQuiet(due, busy, seen, 1000 + 24 * 3600_000 - 1);
  assert.equal(r.line, "", "not again within 24 hours");
  r = holdUntilQuiet(due, busy, seen, 1000 + 24 * 3600_000);
  assert.match(r.line, /colima 1\.2, lima 2\.4 wait to install/, "24 hours later, the updates that still wait are announced again");
  r = holdUntilQuiet(due, { quiet: true, why: "" }, seen, 3000);
  assert.deepEqual(r.install.map((u) => u.name), ["colima", "gh", "lima"]);
});

test("a Homebrew formula the owner pinned waits for the owner: the check leaves it out", () => {
  const outdated = { formulae: [
    { name: "gh", installed_versions: ["2.80.0"], current_version: "2.81.0", pinned: false, pinned_version: null },
    { name: "tailscale", installed_versions: ["1.104.7"], current_version: "1.106.4", pinned: true, pinned_version: "1.104.7" },
  ] };
  assert.deepEqual(brewUpdates(outdated), [{ key: "gh@2.81.0", name: "gh", version: "2.81.0", reboot: false }]);
  assert.deepEqual(brewUpdates({}), []);
  assert.deepEqual(brewUpdates(null), []);
});

test("root never runs Homebrew's Tailscale: the update job runs no tailscaled, and a Homebrew Tailscale update interrupts no work", () => {
  const code = fs.readFileSync(new URL("./updates.mjs", import.meta.url), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  assert.doesNotMatch(code, /tailscaled|install-system-daemon|"tailscale"/);
  assert.doesNotMatch(code, /afterBrewUpgrade/);
});

test("macOS and Windows updates go to a person: read once a day, never installed by the check", () => {
  const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "updates.mjs"), "utf8");
  assert.doesNotMatch(src, /installs these overnight/, "macOS's automatic installs are off");
  assert.match(src, /runCode\("softwareupdate", \["--list"\]\)/);
  assert.doesNotMatch(src, /"softwareupdate", \[[^\]]*"(-i|--install|-a|--all|-R|--restart)"/, "the check installs no macOS update");
  assert.equal((src.match(/notifyStep\(/g) ?? []).length, 2, "one step for macOS, one for Windows");
  assert.match(src, /if \(IS_MAC \|\| IS_WSL\) writePending\(stateDir, pending\)/);
  for (const part of ["KBArticleIDs", "InstallationBehavior.RebootBehavior", "'Security Updates'", "MsrcSeverity", "LastDeploymentChangeTime.ToString('yyyy-MM-dd')", "ConvertTo-Json -Compress -Depth 4"]) {
    assert.ok(WINDOWS_SEARCH.includes(part), `the Windows search reads ${part}`);
  }
  assert.doesNotMatch(WINDOWS_SEARCH, /Install\(|Download\(/, "the search installs nothing");
  assert.match(WINDOWS_REBOOT_PENDING, /^Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'$/);
});
