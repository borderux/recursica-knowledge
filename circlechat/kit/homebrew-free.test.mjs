// What the kit installs never names Homebrew's folder, and root's PATH holds only folders root alone
// can change.
//
// Homebrew's folder, /opt/homebrew, belongs to the account that installed Homebrew, so that account
// could change any program there. A program root or a service account runs from there could be
// changed by that account, and a root PATH that holds a folder another account can change reaches
// such a program by its bare name: the backups once ran Homebrew's restic that way.
//
//   1. No script, LaunchDaemon, program or setting in circlechat/ names /opt/homebrew, except the
//      owner's own lines below, each with its reason. Tests and Markdown are left out.
//   2. Each PATH root's scripts and LaunchDaemons set holds only root's own folders (kit/root-run.mjs
//      rootPathProblems): each script and LaunchDaemon root runs (rootRun), install-cluster.sh, which
//      writes root's PATH into /etc/agent-cluster.conf, kit_export_once, root-tools.sh, and each
//      service account's VM job.
//   3. Each service account's VM runs root's Colima, Lima and Docker's command (kit/root-tools.mjs),
//      and each installer installs them before it uses them.
// Each check counts the files it read, so a check that read nothing can't pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathParts, rootPathProblems, rootRun } from "./root-run.mjs";
import { VM_COLIMA, VM_DOCKER, VM_LIMACTL, VM_TOOLS_PATH } from "./root-tools.mjs";
import { parseColimaDaemon } from "../cluster/colima.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.join(here, "..");
const rel = (f) => path.relative(kit, f);
const read = (f) => fs.readFileSync(f, "utf8");

// The owner's own programs may keep Homebrew. Each line that names /opt/homebrew, by file, with why.
const OWNER_HOMEBREW = [
  {
    file: "kit/kev-engine.sh",
    line: /^\s*for f in "\$home\/\.local\/bin\/uv" "\$home\/\.cargo\/bin\/uv" \/opt\/homebrew\/bin\/uv \/usr\/local\/bin\/uv; do$/,
    why: "kev-engine.sh finds the owner's uv, which runs as the owner",
  },
  {
    file: "kit/setup-as.sh",
    line: /^\s*KIT_OWNER_PATH="\/usr\/local\/bin:\/usr\/sbin:\/usr\/bin:\/sbin:\/bin:\/opt\/homebrew\/bin"$/,
    why: "the owner's PATH, as cluster/owner-path.mjs gives it, used only by as_owner, after sudo -u <owner>",
  },
  {
    file: "cluster/owner-path.mjs",
    line: /^export const HOMEBREW_BIN = "\/opt\/homebrew\/bin";$/,
    why: "the owner's PATH, for each command root runs as the owner through sudo -u <owner> env PATH=...: the owner's Colima VM, brew upgrade and the owner's git",
  },
];

/** Every file under dir, node_modules and hidden folders left out. */
function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) files(f, out);
    else if (e.isFile()) out.push(f);
  }
  return out;
}
// A comment line: shell, JavaScript or a plist's. A shell case's *) is code.
const comment = (l) => /^\s*(#|\/\/|\/\*|\*(\s|\/|$)|<!--)/.test(l);

test("nothing the kit installs names Homebrew's folder, except the owner's own lines", (t) => {
  const checked = files(kit).filter((f) => !f.endsWith(".test.mjs") && !f.endsWith(".md"));
  const hits = [];
  for (const f of checked) {
    read(f).split("\n").forEach((l, i) => { if (l.includes("/opt/homebrew") && !comment(l)) hits.push({ file: rel(f), n: i + 1, l }); });
  }
  const allowed = (h) => OWNER_HOMEBREW.some((a) => a.file === h.file && a.line.test(h.l));
  assert.deepEqual(hits.filter((h) => !allowed(h)).map((h) => `${h.file}:${h.n}: ${h.l.trim()}`), []);
  // Each allowed line is still there, so the list never outlives the code.
  for (const a of OWNER_HOMEBREW) assert.ok(hits.some((h) => h.file === a.file && a.line.test(h.l)), `${a.file} still has its owner's line (${a.why})`);
  const kinds = (end) => checked.filter((f) => f.endsWith(end)).length;
  t.diagnostic(`checked ${checked.length} files: ${kinds(".sh")} scripts, ${kinds(".plist")} LaunchDaemons, ${kinds(".mjs")} programs`);
  assert.ok(kinds(".sh") >= 50 && kinds(".plist") >= 8 && kinds(".mjs") >= 60, `checked ${checked.length} files`);
});

test("rootPathProblems: a root PATH with a folder another account can change is found", () => {
  // As main built root's PATH in install-cluster.sh, ran kit-export.mjs, and ran a service's VM.
  assert.deepEqual(rootPathProblems([
    'ROOT_PATH="$(dirname "$ROOT_NODE")"',
    "for d in /usr/local/sbin /usr/local/bin /opt/homebrew/bin; do",
    '  [ -d "$d" ] && ! root_only_path "$d" && ROOT_PATH="$ROOT_PATH:$d"',
    "done",
  ].join("\n")).map((p) => p.split(": ").at(-1)), ["$d"], "a folder added after a negated check");
  assert.deepEqual(rootPathProblems('sudo env OWNER="$(id -un)" KIT="$1" PATH="$(dirname "$2"):/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin" \\\n  "$2" "$1/circlechat/cluster/kit-export.mjs" once')
    .map((p) => p.split(": ").at(-1)), ["/opt/homebrew/bin", "/usr/local/bin"]);
  assert.equal(rootPathProblems("<key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>").length, 1);
  assert.equal(rootPathProblems("export PATH=/usr/local/bin:$PATH").length, 1);
  assert.equal(rootPathProblems("PATH=/Users/person-a/bin:/usr/bin node x.mjs").length, 1);
  assert.equal(rootPathProblems('env PATH="/tmp/x:/usr/bin" "$NODE" x.mjs').length, 1);
  // Root's own folders, root's Node, root's PATH itself, a checked folder, a comment, and a command
  // as another account pass.
  assert.deepEqual(rootPathProblems([
    "export PATH=/usr/bin:/bin:/usr/sbin:/sbin",
    'ROOT_PATH="$(dirname "$ROOT_NODE")"',
    'for d in /usr/local/sbin /usr/local/bin; do [ -d "$d" ] && root_only_path "$d" && ROOT_PATH="$ROOT_PATH:$d"; done',
    "PATH=$ROOT_PATH",
    `<key>PATH</key><string>${VM_TOOLS_PATH}</string>`,
    "# PATH=/opt/homebrew/bin:/usr/bin",
    'sudo -u "$OWNER" -H env PATH=/opt/homebrew/bin:/usr/bin brew upgrade',
    'dk() { (cd / && as_root /usr/bin/sudo -u "$A" -H env PATH=/opt/homebrew/bin:/usr/bin docker "$@"); }',
  ].join("\n")), []);
});

test("pathParts: a PATH value's folders, with $( ) and quotes kept whole", () => {
  assert.deepEqual(pathParts('"$(dirname "$2"):/usr/bin:/bin"'), ['$(dirname "$2")', "/usr/bin", "/bin"]);
  assert.deepEqual(pathParts("/usr/bin:$PATH"), ["/usr/bin", "$PATH"]);
  assert.deepEqual(pathParts('"$(sed -n \'s/^PATH=//p\' /etc/agent-cluster.conf)"'), ["$(sed -n 's/^PATH=//p' /etc/agent-cluster.conf)"]);
});

test("every PATH that root's scripts and LaunchDaemons set holds only folders root alone can change", (t) => {
  const { scripts, daemons } = rootRun(kit);
  const vmJobs = files(kit).filter((f) => /-colima\.plist$/.test(f));
  const lib = read(path.join(kit, "kit", "lib.sh"));
  const at = lib.indexOf("kit_export_once() {");
  assert.ok(at > 0, "kit/lib.sh has kit_export_once");
  const exportOnce = lib.slice(at, lib.indexOf("\n}", at));
  const whole = [...new Set([...scripts, ...daemons, ...vmJobs, path.join(kit, "cluster", "install-cluster.sh"), path.join(kit, "kit", "root-tools.sh")])];
  const problems = [
    ...whole.flatMap((f) => rootPathProblems(read(f)).map((p) => `${rel(f)}: ${p}`)),
    ...rootPathProblems(exportOnce).map((p) => `kit/lib.sh kit_export_once: ${p}`),
  ];
  t.diagnostic(`checked ${whole.length} files and kit_export_once`);
  assert.ok(vmJobs.length >= 3 && whole.length >= 20, `checked ${whole.length} files, ${vmJobs.length} VM jobs`);
  assert.match(exportOnce, /PATH="\$\(dirname "\$2"\):\/usr\/bin:\/bin:\/usr\/sbin:\/sbin"/, "kit_export_once sets root's PATH");
  assert.deepEqual(problems, []);
});

test("each service account's VM job and installer runs root's Colima, Lima and Docker's command", () => {
  for (const f of ["recursicachat/io.recursica.recursicachat-colima.plist", "forgejo/io.recursica.forgejo-colima.plist", "gateway/io.recursica.gateway-colima.plist"]) {
    const vm = parseColimaDaemon(read(path.join(kit, f)).replace(/@[A-Z_]+@/g, (m) => (/HOME|BASE/.test(m) ? "/opt/example" : /ACCOUNT|USER/.test(m) ? "_example" : "example")));
    assert.ok(vm, `${f} runs colima-service.sh`);
    assert.equal(vm.path, VM_TOOLS_PATH, `${f}: the job's PATH`);
  }
  assert.match(read(path.join(kit, "recursicachat", "run.sh")), new RegExp(`^PATH_SAFE=${VM_TOOLS_PATH}$`, "m"));
  const rcSync = read(path.join(kit, "rc-sync.sh"));
  assert.match(rcSync, new RegExp(`^VM_DOCKER=${VM_DOCKER}$`, "m"));
  assert.match(rcSync, new RegExp(`^dk\\(\\) \\{ .*sudo -u "\\$RC_ACCOUNT" -H \\/usr\\/bin\\/env .*PATH=${VM_TOOLS_PATH} .*"\\$VM_DOCKER" "\\$@"`, "m"));
  for (const f of ["recursicachat/rc-clear.sh", "recursicachat/rc-snapshot.sh", "recursicachat/build-pdftext.sh"]) {
    assert.match(read(path.join(kit, f)), new RegExp(`^\\s*dk\\(\\) \\{ [^\\n]*sudo -u "\\$ACCOUNT" -H \\/usr\\/bin\\/env [^\\n]*${VM_DOCKER} "\\$@"; \\}$`, "m"), f);
  }
  assert.match(read(path.join(kit, "recursicachat", "build-pdftext.sh")), new RegExp(`PATH=${VM_TOOLS_PATH} `), "build-pdftext.sh: Docker's command finds root's tools");

  // Each installer installs root's tools before it uses one.
  for (const [f, as, firstUse] of [["forgejo/install.sh", "as_fj", 'as_fj "$COLIMA"'], ["gateway/install-tenant.sh", "as_gw", 'as_gw "$COLIMA"']]) {
    const t = read(path.join(kit, f));
    const tools = t.indexOf('bash "$KIT/kit/root-tools.sh" "$NODE" || fail');
    assert.ok(tools > 0, `${f} runs root-tools.sh`);
    assert.match(t, new RegExp(`^COLIMA=${VM_COLIMA} DOCKER=${VM_DOCKER}$`, "m"), f);
    assert.ok(t.includes(`[ -x ${VM_LIMACTL} ]`), `${f}: checks limactl too`);
    assert.match(t, new RegExp(`^${as}\\(\\) \\{ /usr/bin/sudo -u "\\$\\w+" -H /usr/bin/env HOME="\\$\\w+" PATH=${VM_TOOLS_PATH} `, "m"), f);
    assert.ok(tools < t.indexOf("colima-service.sh\" \"$") && tools < t.indexOf(firstUse) && tools < t.indexOf("-colima.plist\" \"$PLIST\""), `${f}: root-tools.sh first`);
  }
  const install = read(path.join(kit, "recursicachat", "install.sh"));
  assert.match(install, /^bash "\$KIT\/kit\/root-tools\.sh" "\$NODE" \|\| fail/m, "RecursicaChat's installer always installs root's tools, with or without backups");
  assert.ok(install.indexOf('bash "$KIT/kit/root-tools.sh"') < install.indexOf('for f in "$OUT"/*.plist'), "before the VM's job is installed");
});

// sudo runs a Tailscale command only by the full path of one that root alone can change: on a Mac,
// root's own build in /opt/recursica-tools/bin (kit/tailscale-mac.sh). The tailscale the owner's PATH
// finds on a Mac is Homebrew's, which the owner's account can change.
test("sudo never runs the tailscale the owner's PATH finds, and setup-host's retries run root's own", (t) => {
  const checked = files(kit).filter((f) => (f.endsWith(".sh") || f.endsWith(".mjs")) && !f.endsWith(".test.mjs"));
  const hits = [];
  for (const f of checked) {
    read(f).split("\n").forEach((l, i) => { if (!comment(l) && /\bsudo\s+(-\w+\s+)*tailscale(d)?\b/.test(l)) hits.push(`${rel(f)}:${i + 1}: ${l.trim()}`); });
  }
  t.diagnostic(`checked ${checked.length} scripts and programs`);
  assert.deepEqual(hits, []);
  const host = read(path.join(kit, "setup-host.sh"));
  const at = host.indexOf("ts_serve() {");
  const serve = host.slice(at, host.indexOf("\n}", at));
  assert.match(host, /^TS_ROOT_CLI=\/opt\/recursica-tools\/bin\/tailscale$/m);
  assert.match(host, /^\[ "\$OS" = Darwin \] \|\| TS_ROOT_CLI=\/usr\/bin\/tailscale$/m);
  assert.match(serve, /root_only_path "\$TS_ROOT_CLI" \|\|/);
  // Each sudo command in ts_serve, to the end of its command; the full setup's last try runs root's own
  // command through as_root (kit/setup-as.sh), and a setup root started runs root's own alone, through
  // the tailscale function (kit/setup-as.sh root_tailscale).
  assert.deepEqual([...serve.matchAll(/\bsudo\s+(-\w+\s+)*"[^|;\n]*/g)].map((m) => m[0].trim()), [
    'sudo -n "$TS_ROOT_CLI" serve --bg "$@" >/dev/null 2>&1 \\',
  ]);
  assert.match(serve, /\{ \[ "\$SECRETS_ONLY" = false \] && as_root "\$TS_ROOT_CLI" serve --bg "\$@" >\/dev\/null; \}/);
  assert.match(serve, /^ {2}if \[ -n "\$KIT_ROOT_STARTED" \]; then tailscale serve --bg "\$@" >\/dev\/null; return; fi$/m);
  const as = read(path.join(kit, "kit", "setup-as.sh"));
  assert.match(as, /^KIT_ROOT_TAILSCALE="\$\{KIT_ROOT_TAILSCALE:-\/opt\/recursica-tools\/bin\/tailscale\}"$/m);
  assert.match(as, /^ {2}tailscale\(\) \{ root_tailscale "\$@"; \}$/m, "root-started: root's own, never as_owner tailscale");
  assert.doesNotMatch(as, /as_owner tailscale/);
  assert.ok(!files(kit).some((f) => f.endsWith(".sh") && /owner_command tailscale/.test(read(f))), "no setup asks the owner's PATH for tailscale");
});
