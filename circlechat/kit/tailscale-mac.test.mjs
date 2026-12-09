// Root's own Tailscale on a Mac (kit/tailscale-mac.mjs, kit/tailscale-mac.sh): the pins, the checks of
// Go's archive and of each built program's version, and the script itself.
//
// The script's tests run it as this test's account, never as root, with a folder in place of
// /opt/recursica-tools, a stand-in for curl, a Go archive whose go command is a stand-in, and a git
// repository on disk in place of Tailscale's. They never reach go.dev or GitHub. The real build, as
// root, with a real build account, runs on a Mac in .github/workflows/tailscale-mac.yml.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_ACCOUNT, BUILD_HOME, TAILSCALE, TAILSCALE_CLI, TAILSCALED, TAILSCALE_RECORD, goListingProblems, longVersion, pinLines, pinProblems, versionProblems } from "./tailscale-mac.mjs";
import { ROOT_TOOLS_BIN } from "./root-tools.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, "tailscale-mac.sh");
const read = (f) => fs.readFileSync(f, "utf8");
const sha256 = (f) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
// Root ignores the script's test settings, so the tests that run it never run as root.
const asRoot = process.getuid?.() === 0;

test("the pins: Tailscale's release tag and full commit, and Go's macOS archives from go.dev", () => {
  assert.deepEqual(pinProblems(), []);
  assert.equal(TAILSCALE.tag, `v${TAILSCALE.version}`);
  assert.match(TAILSCALE.commit, /^[0-9a-f]{40}$/);
  assert.equal(longVersion(), `${TAILSCALE.version}-t${TAILSCALE.commit.slice(0, 9)}`);
  assert.equal(TAILSCALE_CLI, `${ROOT_TOOLS_BIN}/tailscale`);
  assert.equal(TAILSCALED, `${ROOT_TOOLS_BIN}/tailscaled`);
  assert.equal(TAILSCALE_RECORD, "/opt/recursica-tools/tailscale.build");
  for (const arch of ["arm64", "amd64"]) {
    const lines = Object.fromEntries(pinLines(arch).map((l) => [l.slice(0, l.indexOf(" ")), l.slice(l.indexOf(" ") + 1)]));
    assert.deepEqual(Object.keys(lines), ["version", "tag", "commit", "long", "repo", "go_version", "go_url", "go_sha256", "build_account", "build_home"]);
    assert.equal(lines.go_url, `https://go.dev/dl/go${TAILSCALE.go.version}.darwin-${arch}.tar.gz`);
    assert.match(lines.go_sha256, /^[0-9a-f]{64}$/);
    assert.equal(lines.repo, "https://github.com/tailscale/tailscale.git");
    assert.equal(lines.build_account, BUILD_ACCOUNT);
    assert.equal(lines.build_home, BUILD_HOME);
  }
  assert.notEqual(TAILSCALE.go.archives.arm64.sha256, TAILSCALE.go.archives.amd64.sha256);
  assert.throws(() => pinLines("riscv64"), /no pinned archive for riscv64/);
});

test("pinProblems: a pin with the wrong shape, or one that disagrees with another, is found", () => {
  const bad = (change) => pinProblems({ ...TAILSCALE, ...change, go: { ...TAILSCALE.go, ...(change.go ?? {}) } });
  assert.match(bad({ tag: "v1.104.6" }).join(), /the tag is not v1\.104\.7/);
  assert.match(bad({ commit: "cbc74fe4" }).join(), /full 40-digit commit/);
  assert.match(bad({ repo: "https://github.com/acme/tailscale.git" }).join(), /Tailscale's own on GitHub/);
  assert.match(bad({ go: { version: "1.27.5" } }).join(), /arm64 address is not go\.dev's for Go 1\.27\.5/);
  assert.match(bad({ go: { archives: { arm64: TAILSCALE.go.archives.arm64, amd64: { ...TAILSCALE.go.archives.amd64, sha256: "abc" } } } }).join(), /amd64 SHA-256 is not 64 hex digits/);
  assert.throws(() => pinLines("arm64", { ...TAILSCALE, commit: "x" }), /kit\/tailscale-mac\.mjs: the commit is not/);
});

test("goListingProblems: only folders and plain files, all in go/", () => {
  // As Go's macOS archive lists them: tar prints a letter outside ASCII as backslash escapes.
  const names = ["go/", "go/bin/", "go/bin/go", "go/src/cmd/go/testdata/mod/rsc.io_!q!u!o!t!e_v1.5.2.txt", "go/test/fixedbugs/issue27836.dir/\\303\\236foo.go"];
  assert.deepEqual(goListingProblems(names.join("\n"), "d\nd\n-\n-\n-\n"), []);
  for (const name of ["../go/bin/go", "/etc/x", "go/../x", "go/./x", "gox/y", "go/x\u0007"]) {
    assert.equal(goListingProblems(`go/\n${name}\n`, "d\n-\n").length, 1, name);
  }
  assert.match(goListingProblems("go/\ngo/x\n", "d\nl\n").join(), /1 entries that are neither a plain file nor a folder \(l\)/);
  assert.match(goListingProblems("go/\ngo/x\n", "d\n").join(), /2 names and 1 kinds/);
  assert.match(goListingProblems("", "").join(), /no names/);
});

test("versionProblems: the version, the commit and the long version, as the programs print them", () => {
  const t = { version: TAILSCALE.version, commit: TAILSCALE.commit };
  const good = `${t.version}\n  tailscale commit: ${t.commit}\n  long version: ${longVersion(t)}\n`;
  assert.deepEqual(versionProblems(good, t), []);
  assert.equal(versionProblems(good.replace(t.version, "1.106.4"), t).length, 1);
  assert.equal(versionProblems(good.replace(`commit: ${t.commit}`, `commit: ${"0".repeat(40)}`), t).length, 1);
  assert.equal(versionProblems("tailscaled: unknown flag\n", t).length, 3);
});

test("root runs no build step: git and go run only as the build account, through sudo -u and the guard", () => {
  const text = read(SCRIPT);
  const start = text.indexOf("BUILD_STEP='") + "BUILD_STEP='".length;
  const step = text.slice(start, text.indexOf("\n'\n", start));
  assert.match(step, /git fetch -q --depth 1 origin "\$commit"/);
  assert.match(step, /go build -trimpath -ldflags "\$ldflags" -o \.\.\/out\/tailscaled \.\/cmd\/tailscaled/);
  assert.match(step, /tailscale\.com\/version\.longStamp=\$long -X tailscale\.com\/version\.shortStamp=\$version -X tailscale\.com\/version\.gitCommitStamp=\$commit/);
  assert.ok(!step.includes("'"), "the step is one single-quoted string");
  // Outside the step, no line runs git or go, and the build's programs run only through as_build.
  const rest = text.replace(step, "").split("\n").filter((l) => !/^\s*#/.test(l));
  assert.deepEqual(rest.filter((l) => /(^|[;&|(]\s*)(git|go|"\$GO")\s/.test(l.trim())), []);
  assert.match(text, /^\s*as_build 'exec "\$1" version' "\$BIN\/\.tailscale\.new" > /m);
  assert.match(text, /^\s*as_build 'exec "\$1" --version' "\$BIN\/\.tailscaled\.new" > /m);
  assert.match(text, /\/usr\/bin\/sudo -u "\$BUILD_ACCOUNT" -H \/usr\/bin\/env -i "\$\{env\[@\]\}" \/bin\/sh -c "\$BUILD_GUARD\$step" sh "\$BUILD_ACCOUNT" "\$@"/);
  assert.match(text, /BUILD_GUARD='\[ "\$\(id -un\)" = "\$1" \] \|\| \{/);
  for (const v of ["GOTOOLCHAIN=local", "GOFLAGS=-mod=readonly", "GOPROXY=https://proxy.golang.org", "GOSUMDB=sum.golang.org", "GOENV=off"]) assert.ok(text.includes(v), v);
  // Root reads the build account's programs only as text, and runs Tailscale's install step only from root's copy.
  assert.deepEqual(text.split("\n").filter((l) => /\$\{?BUILD_HOME(:\?)?\}?\/out/.test(l) && !/^\s*#/.test(l)).map((l) => l.trim()), [
    'f="$BUILD_HOME/out/$p"',
    'rm -rf "${BUILD_HOME:?}/out" "${BUILD_HOME:?}/src"',
  ]);
  assert.match(text, /^\s*cat "\$f" > "\$WORK\/\$p"$/m);
  assert.match(text, /env -i PATH=\/usr\/bin:\/bin:\/usr\/sbin:\/sbin HOME=\/var\/root LANG=C "\$BIN\/tailscaled" install-system-daemon/);
});

// A Go archive whose go command is a stand-in: go env GOVERSION, and go build, which writes a program
// that prints the version, the commit and the long version from the stamps, and records the settings
// the build ran with.
function fakeGoArchive(dir, goVersion = "1.27.4") {
  const src = path.join(dir, "go-src");
  fs.mkdirSync(path.join(src, "go", "bin"), { recursive: true });
  const go = path.join(src, "go", "bin", "go");
  fs.writeFileSync(go, `#!/bin/sh
set -eu
case "$1 $2" in "env GOVERSION") echo go${goVersion}; exit 0 ;; esac
[ "$1" = build ] || { echo "the stand-in go does no $1" >&2; exit 1; }
shift
out="" ldflags="" trimpath=no
while [ $# -gt 1 ]; do case "$1" in -trimpath) trimpath=yes; shift ;; -ldflags) ldflags=$2; shift 2 ;; -o) out=$2; shift 2 ;; *) break ;; esac; done
pkg=$1
long=$(printf '%s\\n' $ldflags | sed -n 's/^tailscale.com\\/version.longStamp=//p')
short=$(printf '%s\\n' $ldflags | sed -n 's/^tailscale.com\\/version.shortStamp=//p')
commit=$(printf '%s\\n' $ldflags | sed -n 's/^tailscale.com\\/version.gitCommitStamp=//p')
echo "build $pkg trimpath=$trimpath user=$(id -un) cwd=$(pwd) HOME=$HOME PATH=$PATH GOTOOLCHAIN=$GOTOOLCHAIN GOFLAGS=$GOFLAGS CGO_ENABLED=$CGO_ENABLED GOPROXY=$GOPROXY GOSUMDB=$GOSUMDB" >> "$HOME/go-calls.log"
printf '#!/bin/sh\\nprintf "%%s\\\\n" "%s" "  tailscale commit: %s" "  long version: %s"\\n' "$short" "$commit" "$long" > "$out"
chmod 755 "$out"
`);
  fs.chmodSync(go, 0o755);
  const archive = path.join(dir, "go.tgz");
  const r = spawnSync("tar", ["-czf", archive, "-C", src, "go"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return archive;
}

// A git repository in place of Tailscale's: a go.mod, and a build_dist.sh whose shellvars prints what
// Tailscale's prints for TS_VERSION_LONG. Each tag is annotated, as Tailscale's are.
const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "test", GIT_AUTHOR_EMAIL: "person-a@example.com", GIT_COMMITTER_NAME: "test", GIT_COMMITTER_EMAIL: "person-a@example.com" };
function git(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", env: gitEnv });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
function fakeRepo(dir) {
  const repo = path.join(dir, "tailscale");
  fs.mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "config", "uploadpack.allowReachableSHA1InWant", "true");
  fs.writeFileSync(path.join(repo, "build_dist.sh"), `#!/bin/sh
[ "$1" = shellvars ] || exit 1
short=\${TS_VERSION_LONG%%-*}
printf 'VERSION_MINOR="x"\\nVERSION_SHORT="%s"\\nVERSION_LONG="%s"\\nVERSION_GIT_HASH="%s"\\n' "$short" "$TS_VERSION_LONG" "$TS_VERSION_GIT_HASH"
`, { mode: 0o755 });
  const commit = (goVersion, tag) => {
    fs.writeFileSync(path.join(repo, "go.mod"), `module tailscale.com\n\ngo ${goVersion}\n`);
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", `go ${goVersion}`);
    git(repo, "tag", "-a", tag, "-m", tag);
    return git(repo, "rev-parse", "HEAD");
  };
  return { url: `file://${repo}`, first: commit("1.27.4", "v1.104.7"), second: commit("1.28.0", "v1.104.8") };
}

function world() {
  // The real path: on a Mac the temp folder is under /var, a link to /private/var, and the build's
  // shell, started with no PWD, prints the real path.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tailscale-mac-")));
  const root = path.join(dir, "opt-recursica-tools"), buildHome = path.join(dir, "build-home");
  fs.mkdirSync(buildHome);
  const archive = fakeGoArchive(dir);
  const repo = fakeRepo(dir);
  const curl = path.join(dir, "curl"), curlLog = path.join(dir, "curl.log");
  fs.writeFileSync(curl, `#!/bin/sh\nout=""; url=""\nwhile [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2 ;; -*) shift ;; *) url=$1; shift ;; esac; done\necho "$url" >> "${curlLog}"\ncp "${archive}" "$out"\n`, { mode: 0o755 });
  const pins = (change = {}) => {
    const p = { version: "1.104.7", tag: "v1.104.7", commit: repo.first, repo: repo.url, go_version: "1.27.4", go_url: "https://go.dev/dl/go1.27.4.darwin-arm64.tar.gz", go_sha256: sha256(archive), build_account: "_tailscale_build", build_home: buildHome, ...change };
    p.long = change.long ?? `${p.version}-t${p.commit.slice(0, 9)}`;
    const f = path.join(dir, "pins");
    fs.writeFileSync(f, Object.entries(p).map(([k, v]) => `${k} ${v}`).join("\n") + "\n");
    return f;
  };
  const run = (cmd, pinFile = pins()) => spawnSync("bash", [SCRIPT, cmd, process.execPath], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: dir, TAILSCALE_MAC_ROOT: root, TAILSCALE_MAC_PINS: pinFile, TAILSCALE_MAC_CURL: curl },
  });
  const curls = () => (fs.existsSync(curlLog) ? read(curlLog).split("\n").filter(Boolean) : []);
  return { dir, root, buildHome, archive, repo, pins, run, curls };
}

test("build: the build account builds both programs from the pinned commit, and root installs checked copies", { skip: asRoot }, () => {
  const w = world();
  const r = w.run("build");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(w.curls(), ["https://go.dev/dl/go1.27.4.darwin-arm64.tar.gz"]);
  const bin = path.join(w.root, "bin");
  for (const p of ["tailscale", "tailscaled"]) {
    assert.equal(fs.statSync(path.join(bin, p)).mode & 0o777, 0o755, p);
    const v = spawnSync(path.join(bin, p), [], { encoding: "utf8" }).stdout;
    assert.deepEqual(versionProblems(v, { version: "1.104.7", commit: w.repo.first }), [], p);
  }
  assert.deepEqual(read(path.join(w.root, "tailscale.build")).split("\n"), [
    "version 1.104.7", `commit ${w.repo.first}`, "go 1.27.4", `go_sha256 ${sha256(w.archive)}`,
    `tailscale ${sha256(path.join(bin, "tailscale"))}`, `tailscaled ${sha256(path.join(bin, "tailscaled"))}`, "",
  ]);
  // Go's settings: no other Go, each module checked against go.sum, Go's own proxy and checksum
  // database, the build account's home, and Go's folder first on the PATH.
  const calls = read(path.join(w.buildHome, "go-calls.log")).trim().split("\n");
  assert.equal(calls.length, 2);
  for (const [i, pkg] of [["0", "./cmd/tailscale"], ["1", "./cmd/tailscaled"]]) {
    const c = calls[i];
    assert.ok(c.startsWith(`build ${pkg} trimpath=yes `), c);
    assert.match(c, new RegExp(`cwd=${w.buildHome}/src `));
    assert.match(c, new RegExp(`HOME=${w.buildHome} PATH=${w.root}/\\.go-build\\.\\w+/go/bin:/usr/bin:/bin:/usr/sbin:/sbin `));
    assert.match(c, / GOTOOLCHAIN=local GOFLAGS=-mod=readonly CGO_ENABLED=1 GOPROXY=https:\/\/proxy\.golang\.org GOSUMDB=sum\.golang\.org$/);
  }
  // Go's folder and the build's source and programs are gone; the daemon is untouched.
  assert.deepEqual(fs.readdirSync(w.root).sort(), ["bin", "tailscale.build"]);
  assert.deepEqual(fs.readdirSync(bin).sort(), ["tailscale", "tailscaled"]);
  assert.ok(!fs.existsSync(path.join(w.buildHome, "out")) && !fs.existsSync(path.join(w.buildHome, "src")));
  assert.match(r.stdout, /Installed root's Tailscale 1\.104\.7 in .*: tailscale and tailscaled\. The daemon still runs its old program until swap\./);

  // At the pins, nothing is downloaded or built again.
  const again = w.run("build");
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /Root's Tailscale is at the pins: 1\.104\.7, commit [0-9a-f]{40}, Go 1\.27\.4\. Nothing was built\./);
  assert.equal(w.curls().length, 1);
  assert.equal(read(path.join(w.buildHome, "go-calls.log")).trim().split("\n").length, 2);

  // A program changed after the build no longer matches the record, so build makes it again.
  fs.appendFileSync(path.join(bin, "tailscaled"), "# changed\n");
  const rebuilt = w.run("build");
  assert.equal(rebuilt.status, 0, rebuilt.stdout + rebuilt.stderr);
  assert.match(rebuilt.stdout, /Installed root's Tailscale/);
  assert.equal(w.curls().length, 2);
});

test("build: a Go archive with another SHA-256, a moved tag, or a commit that asks for another Go leaves root's Tailscale unchanged", { skip: asRoot }, () => {
  const w = world();
  let r = w.run("build", w.pins({ go_sha256: "0".repeat(64) }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Go's archive has the SHA-256 [0-9a-f]{64}, and kit\/tailscale-mac\.mjs pins 0{64}\. Nothing was built\./);
  assert.ok(!fs.existsSync(path.join(w.root, "bin", "tailscaled")));
  assert.ok(!fs.existsSync(path.join(w.buildHome, "go-calls.log")), "the build never started");

  // The tag v1.104.7 names the first commit; a pin of the second commit under that tag stops.
  r = w.run("build", w.pins({ commit: w.repo.second }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`the tag v1\\.104\\.7 names the commit ${w.repo.first}, and the pin names ${w.repo.second}`));
  assert.match(r.stderr, /the build failed \(the lines above say why\)\. Root's Tailscale is unchanged\./);

  // v1.104.8's go.mod asks for Go 1.28.0, and the pin is Go 1.27.4.
  r = w.run("build", w.pins({ version: "1.104.8", tag: "v1.104.8", commit: w.repo.second }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the commit asks for Go 1\.28\.0, and the pin is go1\.27\.4/);
  assert.ok(!fs.existsSync(path.join(w.root, "bin", "tailscaled")));
  assert.ok(!fs.existsSync(path.join(w.buildHome, "go-calls.log")));
  // Go's folder never outlives a run.
  assert.deepEqual(fs.readdirSync(w.root).filter((f) => f.startsWith(".go-build")), []);

  // Pins whose long version disagrees with the version and commit change nothing.
  r = w.run("build", w.pins({ long: "1.104.7-t000000000" }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the pins are not a version, its tag, a full commit/);
});

// The swap's stand-ins: a tailscaled whose install-system-daemon copies itself where the daemon's
// program goes and records its settings, and a tailscale whose status --json says the daemon runs it.
function fakeBuild(w) {
  const bin = path.join(w.root, "bin"), daemon = path.join(w.root, "daemon");
  fs.mkdirSync(bin, { recursive: true });
  const long = `1.104.7-t${w.repo.first.slice(0, 9)}`;
  fs.writeFileSync(path.join(bin, "tailscaled"), `#!/bin/sh\n[ "$1" = install-system-daemon ] || exit 1\nmkdir -p "${daemon}"\ncp "$0" "${daemon}/tailscaled"\necho "${daemon}/tailscaled" > "${daemon}/program"\nenv > "${daemon}/env"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "tailscale"), `#!/bin/sh\n[ "$1 $2" = "status --json" ] && echo '{"Version":"${long}","BackendState":"Running"}'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(w.root, "tailscale.build"), [
    "version 1.104.7", `commit ${w.repo.first}`, "go 1.27.4", `go_sha256 ${sha256(w.archive)}`,
    `tailscale ${sha256(path.join(bin, "tailscale"))}`, `tailscaled ${sha256(path.join(bin, "tailscaled"))}`, "",
  ].join("\n"));
  // What the daemon ran before: another program at the daemon's path.
  fs.mkdirSync(daemon, { recursive: true });
  fs.writeFileSync(path.join(daemon, "tailscaled"), "#!/bin/sh\n# the program the daemon ran before\n", { mode: 0o755 });
  fs.writeFileSync(path.join(daemon, "program"), `${daemon}/tailscaled\n`);
  return { bin, daemon };
}

test("swap: root keeps the old program, runs Tailscale's install step from root's copy with the system's PATH, and checks the daemon", { skip: asRoot }, () => {
  const w = world();
  // With no build, swap changes nothing.
  let r = w.run("swap");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /root's Tailscale is not built at the pins, or differs from its record\. Run build first\. Nothing changed\./);

  const { daemon } = fakeBuild(w);
  r = w.run("status");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Root's Tailscale in .* is at the pins: 1\.104\.7/);
  assert.match(r.stdout, /tailscaled runs .*\/daemon\/tailscaled, which is not root's build: run swap in a quiet window\./);

  r = w.run("swap");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const before = path.join(w.root, "tailscaled.before-swap");
  assert.match(read(before), /the program the daemon ran before/);
  assert.equal(sha256(path.join(daemon, "tailscaled")), sha256(path.join(w.root, "bin", "tailscaled")));
  // Tailscale's step ran with the system's PATH and nothing else of the caller's settings.
  const env = Object.fromEntries(read(path.join(daemon, "env")).trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  assert.equal(env.PATH, "/usr/bin:/bin:/usr/sbin:/sbin");
  assert.equal(env.TAILSCALE_MAC_ROOT, undefined);
  assert.match(r.stdout, /Swapping: tailscaled stops, and the tailnet drops for a few seconds\./);
  assert.match(r.stdout, new RegExp(`tailscaled runs root's build, 1\\.104\\.7-t${w.repo.first.slice(0, 9)}, from .*\\. To go back to the program it ran before: sudo ${before} install-system-daemon`));

  // Again: the daemon already runs root's build.
  r = w.run("swap");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /tailscaled already runs root's build, .*\. Nothing changed\./);
  assert.match(w.run("status").stdout, /tailscaled runs root's build, from /);
});
