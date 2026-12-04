// Root never runs a program from Homebrew's folder, and root's restic and rclone are pinned releases.
//
// The check reads each script and LaunchDaemon root runs, found four ways (kit/root-run.mjs rootRun),
// and passes a program in Homebrew's folder only through sudo -u (homebrewProblems). Each way must
// find at least one script, and the list must hold the scripts named below, so a check
// that read nothing can't pass. The test prints how many files it checked.
//
// The installer's own test runs kit/root-tools.sh as this test's account, with a stand-in for curl and
// a folder of its own. It never reaches GitHub, and it never runs as root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homebrewProblems, rootRun } from "./root-run.mjs";
import { ROOT_TOOLS, ROOT_TOOLS_BIN, toolLines } from "./root-tools.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.join(here, "..");
const rel = (f) => path.relative(kit, f);
const read = (f) => fs.readFileSync(f, "utf8");

test("homebrewProblems: a Homebrew program root runs is found, and one run through sudo -u passes", () => {
  // As main ran docker in rc-sync.sh, and the backups' PATH.
  assert.equal(homebrewProblems('dk() { as_root env HOME="$RC_HOME" DOCKER_HOST="unix://$RC_SOCK" /opt/homebrew/bin/docker "$@"; }').length, 1);
  assert.equal(homebrewProblems("export PATH=/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin").length, 1);
  assert.equal(homebrewProblems('PATH_SAFE=/opt/homebrew/bin:/usr/bin\nexport HOME="$H" PATH="$PATH_SAFE"').length, 1);
  assert.equal(homebrewProblems('DOCKER=/opt/homebrew/bin/docker\ndk() { env "${E[@]}" "$DOCKER" "$@"; }').length, 1, "a variable root runs itself");
  assert.equal(homebrewProblems('X=/opt/homebrew/bin/colima\n"$X" start').length, 1);
  assert.equal(homebrewProblems("<key>PATH</key><string>/opt/homebrew/bin:/usr/bin</string>").length, 1, "a root job's PATH");
  // Through sudo -u, a comment, a message and a check of the file pass.
  assert.deepEqual(homebrewProblems('dk() { (cd / && as_root /usr/bin/sudo -u "$A" -H env PATH=/opt/homebrew/bin:/usr/bin DOCKER_HOST=x /opt/homebrew/bin/docker "$@"); }'), []);
  assert.deepEqual(homebrewProblems("# root used to run /opt/homebrew/bin/docker here"), []);
  assert.deepEqual(homebrewProblems([
    'COLIMA=/opt/homebrew/bin/colima DOCKER=/opt/homebrew/bin/docker',
    '[ -x "$COLIMA" ] && [ -x "$DOCKER" ] || fail "Colima and Docker\'s command must be in /opt/homebrew/bin"',
    'as_fj() { /usr/bin/sudo -u "$FJ" -H env PATH=/opt/homebrew/bin:/usr/bin "$@"; }',
    'for _ in $(seq 1 60); do as_fj "$DOCKER" info >/dev/null 2>&1 && break; sleep 5; done',
    'running="$(as_fj "$DOCKER" inspect -f x forgejo 2>/dev/null || true)"',
    'fj() { as_fj "$DOCKER" exec -i forgejo "$@"; }',
  ].join("\n")), []);
});

test("no script or LaunchDaemon root runs reaches a program in Homebrew's folder, except through sudo -u", (t) => {
  const { by, scripts, daemons } = rootRun(kit);
  // Each way finds a script, so a broken way fails here instead of checking less.
  for (const [way, found] of Object.entries(by)) assert.ok(found.size > 0, `the ${way} way found no file`);
  const names = scripts.map(rel);
  for (const want of [
    "rc-sync.sh", // the hourly job, as root (setup-host.sh)
    "recursicachat/backup.sh", "recursicachat/restore-test.sh", "recursicachat/stack-backup.sh", "recursicachat/stack-restore-test.sh",
    "recursicachat/rc-clear.sh", "recursicachat/build-pdftext.sh", "recursicachat/install.sh",
    "forgejo/install.sh", "gateway/install-sealed.sh", "rustdesk/backup-rustdesk.sh", "deploy/apply-secrets.sh",
  ]) assert.ok(names.includes(want), `${want} is in the list of what root runs`);
  const problems = [...scripts, ...daemons].flatMap((f) => homebrewProblems(read(f)).map((l) => `${rel(f)}: ${l}`));
  t.diagnostic(`checked ${scripts.length} scripts and ${daemons.length} LaunchDaemons that root runs`);
  assert.ok(scripts.length >= 12 && daemons.length >= 4, `checked ${scripts.length} scripts and ${daemons.length} LaunchDaemons`);
  assert.deepEqual(problems, []);
});

test("the pins: each tool's own GitHub release, for both Mac processors, with a SHA-256 each", () => {
  assert.equal(ROOT_TOOLS_BIN, "/opt/recursica-tools/bin");
  assert.deepEqual(Object.keys(ROOT_TOOLS).sort(), ["rclone", "restic"]);
  for (const [name, t] of Object.entries(ROOT_TOOLS)) {
    assert.match(t.version, /^\d+\.\d+\.\d+$/, name);
    assert.deepEqual(Object.keys(t.archives).sort(), ["amd64", "arm64"], name);
    for (const [arch, a] of Object.entries(t.archives)) {
      assert.ok(a.url.startsWith(`https://github.com/${name}/${name}/releases/download/v${t.version}/`), `${name} ${arch}: ${a.url}`);
      assert.ok(a.url.includes(t.version) && a.url.includes(arch), `${name} ${arch}: the address names the version and the processor`);
      assert.match(a.sha256, /^[0-9a-f]{64}$/, `${name} ${arch}`);
      if (t.kind === "zip") assert.ok(a.member.endsWith(`/${name}`) && a.member.includes(arch), `${name} ${arch}: the program in the archive`);
    }
  }
  assert.equal(new Set(Object.values(ROOT_TOOLS).flatMap((t) => Object.values(t.archives).map((a) => a.sha256))).size, 4, "a hash for each archive");
  const lines = toolLines("arm64");
  assert.equal(lines.length, 2);
  for (const l of lines) assert.match(l, /^[a-z]+ (bz2|zip) \S+ [0-9a-f]{64} https:\/\/github\.com\/\S+$/);
  assert.throws(() => toolLines("ppc"), /no pinned archive for ppc/);
});

test("the backups and restore tests run root's pinned restic, and start rclone as the owner, never as root", () => {
  for (const file of ["backup.sh", "restore-test.sh", "stack-backup.sh", "stack-restore-test.sh"]) {
    const t = read(path.join(kit, "recursicachat", file));
    assert.match(t, new RegExp(`^RESTIC=${ROOT_TOOLS_BIN}/restic$`, "m"), file);
    assert.match(t, new RegExp(`^RCLONE=${ROOT_TOOLS_BIN}/rclone$`, "m"), file);
    assert.match(t, /^cd \/$/m, `${file}: rclone's account can read the folder its command starts in`);
    assert.match(t, /^RCLONE_OWNER="\$\(stat -f %Su "\$OWNER_HOME"\)"$/m, file);
    assert.match(t, /^\[ "\$RCLONE_OWNER" != root \]$/m, `${file}: rclone never runs as root`);
    assert.match(t, /^restic\(\) \{ "\$RESTIC" -o rclone\.program="\/usr\/bin\/sudo -u \$RCLONE_OWNER -H \/usr\/bin\/env RCLONE_CONFIG=\$RCLONE_CONFIG \$RCLONE" "\$@"; \}$/m, file);
    // each restic call comes after the function, so none finds a restic on PATH
    const def = t.indexOf("restic() {");
    const calls = [...t.matchAll(/^[^#\n]*?\brestic (init|backup|forget|dump|restore|snapshots|ls|cat)\b/gm)];
    assert.ok(calls.length > 0, file);
    for (const c of calls) assert.ok(c.index > def, `${file}: ${c[0]}`);
    assert.doesNotMatch(t, /\/opt\/homebrew/, file);
  }
  const install = read(path.join(kit, "recursicachat", "install.sh"));
  assert.ok(install.indexOf('bash "$KIT/kit/root-tools.sh" "$NODE"') > 0, "install.sh installs root's tools");
  assert.ok(install.indexOf('bash "$KIT/kit/root-tools.sh"') < install.indexOf("for f in run.sh backup.sh"), "before a script that runs the tools is installed");
});

// kit/root-tools.sh, as this test's account: ROOT_TOOLS_* settings, a stand-in for curl and a fake
// release. Root ignores the settings, so the test never runs as root.
const asRoot = process.getuid?.() === 0;
function installer({ archive, sha, kind = "bz2", member = "-" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-"));
  const root = path.join(dir, "tools");
  const log = path.join(dir, "curl.log");
  const curl = path.join(dir, "curl");
  // the stand-in copies the fake release to the file after -o, and logs the address
  fs.writeFileSync(curl, `#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; https://*) echo "$1" >> "${log}"; shift ;; *) shift ;; esac; done\ncp "${archive}" "$out"\n`);
  fs.chmodSync(curl, 0o755);
  const pins = path.join(dir, "pins");
  fs.writeFileSync(pins, `restic ${kind} ${member} ${sha} https://github.com/acme/example/releases/download/v1.0.0/example.${kind}\n`);
  const run = () => spawnSync("bash", [path.join(here, "root-tools.sh"), process.execPath], {
    encoding: "utf8", env: { ...process.env, ROOT_TOOLS_ROOT: root, ROOT_TOOLS_PINS: pins, ROOT_TOOLS_CURL: curl },
  });
  const calls = () => (fs.existsSync(log) ? read(log).trim().split("\n").length : 0);
  return { root, run, calls };
}
const sha256 = (f) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
function fakeRelease() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-release-"));
  const prog = path.join(dir, "restic");
  fs.writeFileSync(prog, "#!/bin/sh\necho example-restic\n");
  const r = spawnSync("bzip2", ["-k", prog]);
  assert.equal(r.status, 0, "bzip2 makes the fake release");
  return { dir, prog, archive: `${prog}.bz2` };
}

test("root-tools.sh installs a release whose SHA-256 matches the pin, once, and an archive with another hash installs nothing", { skip: asRoot && "never as root" }, () => {
  const { prog, archive } = fakeRelease();
  const good = installer({ archive, sha: sha256(archive) });
  const r = good.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const bin = path.join(good.root, "bin", "restic");
  assert.equal(read(bin), read(prog), "the unpacked program");
  assert.ok(fs.statSync(bin).mode & 0o100, "the program runs");
  assert.equal(read(path.join(good.root, "restic.sha256")).trim(), sha256(archive), "the archive's hash is recorded");
  assert.match(r.stdout, /^root-tools\.sh: 1 tool\(s\) checked in /m);
  assert.equal(good.calls(), 1);
  // A tool at the pin is never downloaded again.
  const again = good.run();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /^restic is at the pinned release$/m);
  assert.equal(good.calls(), 1, "no second download");

  const bad = installer({ archive, sha: "0".repeat(64) });
  const refused = bad.run();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /the restic archive's SHA-256 is [0-9a-f]{64}, and kit\/root-tools\.mjs pins 0{64}\. restic was not installed\./);
  assert.ok(!fs.existsSync(path.join(bad.root, "bin", "restic")), "nothing installed");
  assert.ok(!fs.existsSync(path.join(bad.root, "restic.sha256")));
});

test("root-tools.sh takes the program out of a zip archive at the pinned member", { skip: (asRoot && "never as root") || (spawnSync("zip", ["-v"]).status !== 0 && "no zip on this computer") }, () => {
  const { dir, prog } = fakeRelease();
  fs.mkdirSync(path.join(dir, "example-v1.0.0-osx-arm64"));
  fs.copyFileSync(prog, path.join(dir, "example-v1.0.0-osx-arm64", "restic"));
  const archive = path.join(dir, "example.zip");
  assert.equal(spawnSync("zip", ["-q", "-r", archive, "example-v1.0.0-osx-arm64"], { cwd: dir }).status, 0);
  const z = installer({ archive, sha: sha256(archive), kind: "zip", member: "example-v1.0.0-osx-arm64/restic" });
  const r = z.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(path.join(z.root, "bin", "restic")), read(prog));
});

test("root-tools.sh run by an account that isn't root, with no test folder, changes nothing", { skip: asRoot && "never as root" }, () => {
  const env = { ...process.env };
  delete env.ROOT_TOOLS_ROOT;
  const r = spawnSync("bash", [path.join(here, "root-tools.sh"), process.execPath], { encoding: "utf8", env });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /run it as root, through sudo/);
});
