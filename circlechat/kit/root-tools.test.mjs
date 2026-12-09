// Root never runs a program from Homebrew's folder, and root's tools are pinned releases: restic and
// rclone for the backups, and Colima, Lima and Docker's command for each service account's VM.
//
// The check reads each script and LaunchDaemon root runs, found four ways (kit/root-run.mjs rootRun),
// and passes a program in Homebrew's folder only through sudo -u (homebrewProblems). Each way must
// find at least one script, and the list must hold the scripts named below, so a check
// that read nothing can't pass. The test prints how many files it checked.
//
// The installer's own test runs kit/root-tools.sh as this test's account, with a stand-in for curl and
// a folder of its own, for each kind of archive. It never reaches GitHub or Docker's downloads, and
// it never runs as root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homebrewProblems, rootRun } from "./root-run.mjs";
import { ROOT_AGE, ROOT_TOOLS, ROOT_TOOLS_BIN, ROOT_TOOLS_LIMA, VM_COLIMA, VM_DOCKER, VM_LIMACTL, VM_TOOLS_PATH, listingProblems, toolLines, treeProblems } from "./root-tools.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.join(here, "..");
const rel = (f) => path.relative(kit, f);
const read = (f) => fs.readFileSync(f, "utf8");
// Root ignores the installer's test settings, so the tests that run it never run as root.
const asRoot = process.getuid?.() === 0;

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
    "recursicachat/rc-clear.sh", "recursicachat/rc-snapshot.sh", "recursicachat/build-pdftext.sh", "recursicachat/install.sh",
    "forgejo/install.sh", "gateway/install-tenant.sh", "rustdesk/backup-rustdesk.sh", "deploy/apply-secrets.sh",
  ]) assert.ok(names.includes(want), `${want} is in the list of what root runs`);
  const problems = [...scripts, ...daemons].flatMap((f) => homebrewProblems(read(f)).map((l) => `${rel(f)}: ${l}`));
  t.diagnostic(`checked ${scripts.length} scripts and ${daemons.length} LaunchDaemons that root runs`);
  assert.ok(scripts.length >= 12 && daemons.length >= 4, `checked ${scripts.length} scripts and ${daemons.length} LaunchDaemons`);
  assert.deepEqual(problems, []);
});

test("the pins: each tool's own release, for both Mac processors, with a SHA-256 each", () => {
  assert.equal(ROOT_TOOLS_BIN, "/opt/recursica-tools/bin");
  assert.deepEqual(Object.keys(ROOT_TOOLS).sort(), ["age", "colima", "docker", "lima", "rclone", "restic"]);
  // Each tool's own release, and the name each release gives the two Mac processors.
  const release = {
    restic: ["https://github.com/restic/restic/releases/download/", { arm64: "arm64", amd64: "amd64" }],
    rclone: ["https://github.com/rclone/rclone/releases/download/", { arm64: "arm64", amd64: "amd64" }],
    colima: ["https://github.com/abiosoft/colima/releases/download/", { arm64: "arm64", amd64: "x86_64" }],
    lima: ["https://github.com/lima-vm/lima/releases/download/", { arm64: "arm64", amd64: "x86_64" }],
    docker: ["https://download.docker.com/mac/static/stable/", { arm64: "aarch64", amd64: "x86_64" }],
    age: ["https://github.com/FiloSottile/age/releases/download/", { arm64: "darwin-arm64", amd64: "darwin-amd64" }],
  };
  // The addresses kit/root-tools.sh accepts.
  const accepted = [/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/download\//, /^https:\/\/download\.docker\.com\/mac\/static\/stable\/(aarch64|x86_64)\/docker-[0-9.]+\.tgz$/];
  for (const [name, t] of Object.entries(ROOT_TOOLS)) {
    assert.match(t.version, /^\d+\.\d+\.\d+$/, name);
    assert.match(t.kind, /^(bz2|zip|tgz|file|tree)$/, name);
    assert.deepEqual(Object.keys(t.archives).sort(), ["amd64", "arm64"], name);
    const [home, procs] = release[name];
    for (const [arch, a] of Object.entries(t.archives)) {
      assert.ok(a.url.startsWith(home), `${name} ${arch}: ${a.url}`);
      assert.ok(accepted.some((r) => r.test(a.url)), `${name} ${arch}: root-tools.sh accepts ${a.url}`);
      assert.ok(a.url.includes(t.version) && a.url.includes(procs[arch]), `${name} ${arch}: the address names the version and the processor`);
      assert.match(a.sha256, /^[0-9a-f]{64}$/, `${name} ${arch}`);
      if (t.kind === "zip") assert.ok(a.member.endsWith(`/${name}`) && a.member.includes(arch), `${name} ${arch}: the program in the archive`);
      if (t.kind === "tgz") assert.equal(a.member, `${name}/${name}`, `${name} ${arch}: the program in the archive`);
      if (t.kind === "file" || t.kind === "tree") assert.equal(a.member, undefined, `${name} ${arch}: no member`);
    }
  }
  assert.equal(ROOT_TOOLS.lima.kind, "tree", "Lima's whole release: limactl finds its guest agents and templates beside it");
  assert.equal(new Set(Object.values(ROOT_TOOLS).flatMap((t) => Object.values(t.archives).map((a) => a.sha256))).size, 12, "a hash for each archive");
  for (const arch of ["arm64", "amd64"]) {
    const lines = toolLines(arch);
    assert.equal(lines.length, 6);
    for (const l of lines) assert.match(l, /^[a-z]+ (bz2|zip|tgz|file|tree) \S+ [0-9a-f]{64} https:\/\/(github\.com|download\.docker\.com)\/\S+$/);
    assert.match(lines.find((l) => l.startsWith("lima ")), /^lima tree - /);
  }
  assert.throws(() => toolLines("ppc"), /no pinned archive for ppc/);
  // The guard's age: the program alone, from the release's age/ folder, at the place the guard reads.
  assert.equal(ROOT_AGE, `${ROOT_TOOLS_BIN}/age`);
  for (const a of Object.values(ROOT_TOOLS.age.archives)) assert.equal(a.member, "age/age");
});

test("each service account's VM runs root's Colima, Lima and Docker's command, and only those", () => {
  assert.equal(VM_TOOLS_PATH, "/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin:/usr/bin:/bin:/usr/sbin:/sbin");
  assert.equal(VM_COLIMA, `${ROOT_TOOLS_BIN}/colima`);
  assert.equal(VM_DOCKER, `${ROOT_TOOLS_BIN}/docker`);
  assert.equal(VM_LIMACTL, `${ROOT_TOOLS_LIMA}/bin/limactl`);
  assert.ok(VM_TOOLS_PATH.split(":").includes(path.dirname(VM_LIMACTL)), "Colima finds limactl on the PATH");
});

test("listingProblems: a tree's names stay inside the release's folder", () => {
  assert.deepEqual(listingProblems("bin/\nbin/limactl\nshare/lima/lima-guestagent.Linux-aarch64.gz\nshare/lima/templates/_images/ubuntu.yaml\nlibexec/lima/lima-driver-krunkit\n"), []);
  assert.deepEqual(listingProblems("./\n./bin/limactl\n./share/doc/lima/README.md\n"), [], "names that start with ./");
  for (const bad of ["/etc/hosts", "../x", "bin/../../x", "bin/..", "bin/a b", "bin/$(x)", "./../x", "bin//limactl"]) {
    assert.equal(listingProblems(`bin/limactl\n${bad}\n`).length, 1, bad);
  }
});

test("treeProblems: links stay inside the tree, and no file has the setuid or setgid bit", { skip: asRoot && "never as root" }, () => {
  const tree = (build) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-tree-")); fs.mkdirSync(path.join(d, "bin")); fs.writeFileSync(path.join(d, "bin", "limactl"), "x"); build(d); return d; };
  assert.deepEqual(treeProblems(tree((d) => {
    fs.mkdirSync(path.join(d, "share", "lima"), { recursive: true });
    fs.symlinkSync("../bin/limactl", path.join(d, "share", "limactl"));
    fs.symlinkSync("lima", path.join(d, "share", "lima-link"));
  })), []);
  assert.match(treeProblems(tree((d) => fs.symlinkSync("../../../etc/hosts", path.join(d, "bin", "x")))).join(), /bin\/x links outside the tree/);
  assert.match(treeProblems(tree((d) => fs.symlinkSync("/etc/hosts", path.join(d, "bin", "x")))).join(), /bin\/x links outside the tree/);
  assert.match(treeProblems(tree((d) => fs.symlinkSync("gone", path.join(d, "bin", "x")))).join(), /bin\/x links to gone, which the tree doesn't hold/);
  assert.match(treeProblems(tree((d) => fs.chmodSync(path.join(d, "bin", "limactl"), 0o4755))).join(), /bin\/limactl has the setuid or setgid bit/);
  const nobin = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-tree-"));
  assert.deepEqual(treeProblems(nobin), ["the tree has no bin folder"]);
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
function installer({ archive, sha, kind = "bz2", member = "-", name = "restic", url = `https://github.com/acme/example/releases/download/v1.0.0/example.${kind}`, extra = "" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-"));
  const root = path.join(dir, "tools");
  const log = path.join(dir, "curl.log");
  const curl = path.join(dir, "curl");
  // the stand-in copies the fake release to the file after -o, and logs the address
  fs.writeFileSync(curl, `#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; https://*) echo "$1" >> "${log}"; shift ;; *) shift ;; esac; done\ncp "${archive}" "$out"\n`);
  fs.chmodSync(curl, 0o755);
  const pins = path.join(dir, "pins");
  const pin = (h) => fs.writeFileSync(pins, `${name} ${kind} ${member} ${h} ${url}\n${extra}`);
  pin(sha);
  const run = (...tools) => spawnSync("bash", [path.join(here, "root-tools.sh"), process.execPath, ...tools], {
    encoding: "utf8", env: { ...process.env, ROOT_TOOLS_ROOT: root, ROOT_TOOLS_PINS: pins, ROOT_TOOLS_CURL: curl },
  });
  const calls = () => (fs.existsSync(log) ? read(log).trim().split("\n").length : 0);
  // A new pin: another archive, as a release that moves on.
  const repin = (next) => { fs.copyFileSync(next, archive); pin(sha256(archive)); };
  return { root, run, calls, repin };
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

test("root-tools.sh with tools named installs only those, and a name it doesn't pin stops it before any download", { skip: asRoot && "never as root" }, () => {
  const { archive } = fakeRelease();
  // A second pin whose archive would fail its hash: installing it would stop the run.
  const t = installer({ archive, sha: sha256(archive), extra: `other bz2 - ${"0".repeat(64)} https://github.com/acme/other/releases/download/v1.0.0/other.bz2\n` });
  const r = t.run("restic");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(t.root, "bin", "restic")));
  assert.ok(!fs.existsSync(path.join(t.root, "bin", "other")), "the other pin is left alone");
  assert.match(r.stdout, /^root-tools\.sh: 1 tool\(s\) checked in /m);
  assert.equal(t.calls(), 1, "one download");
  const none = t.run("nope");
  assert.equal(none.status, 1, none.stdout + none.stderr);
  assert.match(none.stdout, /^root-tools\.sh: this kit pins no nope \(kit\/root-tools\.mjs\)\. Nothing was installed\.$/m);
  assert.equal(t.calls(), 1, "no download for a name it doesn't pin");
  assert.equal(t.run("Bad/name").status, 1);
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

// A fake release's folder: each file with its text, and each link with where it leads.
function fakeTree(files, links = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-tree-release-"));
  const place = (f) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); return p; };
  for (const [f, text] of Object.entries(files)) { fs.writeFileSync(place(f), text); fs.chmodSync(path.join(dir, f), 0o755); }
  for (const [f, to] of Object.entries(links)) fs.symlinkSync(to, place(f));
  return dir;
}
// A gzipped tar of the arguments, made with the flags, in a folder of its own.
function tgz(args, flags = "-czf") {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "root-tools-tgz-")), "release.tar.gz");
  const r = spawnSync("tar", [flags, out, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

test("root-tools.sh installs a program that the release ships as itself, as Colima's release does", { skip: asRoot && "never as root" }, () => {
  const { prog } = fakeRelease();
  const t = installer({ archive: prog, sha: sha256(prog), kind: "file", name: "colima" });
  const r = t.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const bin = path.join(t.root, "bin", "colima");
  assert.equal(read(bin), read(prog));
  assert.ok(fs.statSync(bin).mode & 0o100, "the program runs");
  assert.equal(read(path.join(t.root, "colima.sha256")).trim(), sha256(prog));
});

test("root-tools.sh takes Docker's command out of Docker's own static download, and only a plain file", { skip: asRoot && "never as root" }, () => {
  const url = "https://download.docker.com/mac/static/stable/aarch64/docker-29.10.1.tgz";
  const rel = fakeTree({ "docker/docker": "#!/bin/sh\necho example-docker\n", "docker/docker-proxy": "other" });
  const archive = tgz(["-C", rel, "docker"]);
  const t = installer({ archive, sha: sha256(archive), kind: "tgz", member: "docker/docker", name: "docker", url });
  const r = t.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(path.join(t.root, "bin", "docker")), read(path.join(rel, "docker", "docker")));
  assert.ok(!fs.existsSync(path.join(t.root, "bin", "docker-proxy")), "only the pinned member");

  // A member that is a link installs nothing.
  const linked = fakeTree({ "docker/real": "x" }, { "docker/docker": "real" });
  const la = tgz(["-C", linked, "docker"]);
  const l = installer({ archive: la, sha: sha256(la), kind: "tgz", member: "docker/docker", name: "docker", url });
  const refused = l.run();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /docker\/docker in the docker archive is not a plain file\. docker was not installed\./);
  assert.ok(!fs.existsSync(path.join(l.root, "bin", "docker")));

  // An address on any other host downloads nothing.
  const other = installer({ archive, sha: sha256(archive), kind: "tgz", member: "docker/docker", name: "docker", url: "https://downloads.example.com/mac/static/stable/aarch64/docker-29.10.1.tgz" });
  const off = other.run();
  assert.equal(off.status, 1, off.stdout + off.stderr);
  assert.match(off.stdout, /the pin for docker is not a name, a SHA-256 and a release address on GitHub or Docker's static downloads/);
  assert.equal(other.calls(), 0, "no download");
});

test("root-tools.sh installs Lima's whole release as one folder, and a new release replaces the folder whole", { skip: asRoot && "never as root" }, () => {
  const rel = fakeTree({
    "bin/limactl": "limactl 1",
    "libexec/lima/lima-driver-example": "driver",
    "share/lima/lima-guestagent.Linux-aarch64.gz": "agent",
    "share/lima/templates/default.yaml": "images: []\n",
  }, { "bin/lima": "limactl" });
  const archive = tgz(["-C", rel, "bin", "libexec", "share"]);
  const t = installer({ archive, sha: sha256(archive), kind: "tree", name: "lima" });
  const r = t.run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lima = path.join(t.root, "lima");
  assert.match(r.stdout, new RegExp(`^Installed lima in ${lima}\\.$`, "m"));
  assert.equal(read(path.join(lima, "bin", "limactl")), "limactl 1");
  assert.equal(read(path.join(lima, "share", "lima", "lima-guestagent.Linux-aarch64.gz")), "agent", "the guest agents beside limactl");
  assert.equal(read(path.join(lima, "share", "lima", "templates", "default.yaml")), "images: []\n", "and the templates");
  assert.equal(fs.readlinkSync(path.join(lima, "bin", "lima")), "limactl", "a link inside the tree stays a link");
  assert.equal(read(path.join(t.root, "lima.sha256")).trim(), sha256(archive));
  assert.ok(!fs.existsSync(path.join(t.root, "bin", "lima")), "a tree is never put in bin");

  const again = t.run();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /^lima is at the pinned release$/m);
  assert.equal(t.calls(), 1, "no second download");

  // A new release: the whole folder is swapped, so a file the new release lacks is gone.
  t.repin(tgz(["-C", fakeTree({ "bin/limactl": "limactl 2", "share/lima/templates/default.yaml": "images: [x]\n" }), "bin", "share"]));
  const next = t.run();
  assert.equal(next.status, 0, next.stdout + next.stderr);
  assert.equal(read(path.join(lima, "bin", "limactl")), "limactl 2");
  assert.ok(!fs.existsSync(path.join(lima, "libexec")), "nothing of the old release is left");
  for (const left of ["lima.new", "lima.old"]) assert.ok(!fs.existsSync(path.join(t.root, left)), left);
  assert.equal(t.calls(), 2);
});

test("root-tools.sh installs no tree that holds a link leading out of the tree, or a name outside its folder", { skip: asRoot && "never as root" }, () => {
  // The names pass; the unpacked tree doesn't.
  const out = fakeTree({ "bin/limactl": "x" }, { "share/hosts": "../../../../../../../../etc/hosts" });
  const a = tgz(["-C", out, "bin", "share"]);
  const t = installer({ archive: a, sha: sha256(a), kind: "tree", name: "lima" });
  const r = t.run();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^share\/hosts links outside the tree/m);
  assert.match(r.stdout, /the lima release holds the files above\. lima was not installed\./);
  assert.ok(!fs.existsSync(path.join(t.root, "lima")) && !fs.existsSync(path.join(t.root, "lima.sha256")), "nothing installed");

  // A name that starts with /: refused before anything is unpacked.
  const abs = fakeTree({ "bin/limactl": "x" });
  const b = tgz([path.join(abs, "bin", "limactl")], "-czPf");
  const u = installer({ archive: b, sha: sha256(b), kind: "tree", name: "lima" });
  const refused = u.run();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /the archive holds a name outside the release's folder or with an odd character: "\//);
  assert.match(refused.stdout, /the lima archive holds the names above\. lima was not installed\./);
  assert.ok(!fs.existsSync(path.join(u.root, "lima")), "nothing installed");
});

test("root-tools.sh run by an account that isn't root, with no test folder, changes nothing", { skip: asRoot && "never as root" }, () => {
  const env = { ...process.env };
  delete env.ROOT_TOOLS_ROOT;
  const r = spawnSync("bash", [path.join(here, "root-tools.sh"), process.execPath], { encoding: "utf8", env });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /run it as root, through sudo/);
});
