// install.sh's check that an installed file in /etc/recursicachat is current: the same text, owner,
// group and mode. A file with the right text and a wrong mode is installed again, so a wrong mode is
// put right. install.sh runs only on a Mac, as root, and `stat -f` is macOS's form, so the behavior
// test runs on macOS (kit.yml's macOS job). On Linux only the text checks run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const install = readFileSync(join(here, "install.sh"), "utf8");
const line = (name) => {
  const m = install.match(new RegExp(`^${name}\\(\\) \\{.*\\}$`, "m"));
  assert.ok(m, `install.sh defines ${name}()`);
  return m[0];
};

test("each file in /etc/recursicachat is checked and installed as root and the server's account, 440", () => {
  for (const f of ["gateway.key", "task-settings.json", "work-roles.json"]) {
    const esc = f.replace(".", "\\.");
    assert.match(install, new RegExp(`if current "\\$OUT/${esc}" "\\$ETC/${esc}" root:"\\$RC_ACCOUNT":440; then`), f);
    assert.match(install, new RegExp(`install -m 440 -o root -g "\\$RC_ACCOUNT" "\\$OUT/${esc}" "\\$ETC/${esc}"`), f);
  }
  assert.match(install, /task-settings\.json, the task settings the server offers +root:_recursicachat 440$/m, "the header comment matches");
  assert.match(install, /work-roles\.json, the work roles from site\.json's +root:_recursicachat 440$/m, "the header comment matches");
});

test("current(): the text, owner, group and mode must all match", { skip: process.platform !== "darwin" && "stat -f is macOS's form" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "install-current-"));
  try {
    const fresh = join(dir, "new.json");
    const installed = join(dir, "installed.json");
    writeFileSync(fresh, '{"settings":[]}\n');
    const check = (want, file = installed) =>
      spawnSync("bash", ["-c", `${line("same")}\n${line("current")}\ncurrent "$1" "$2" "$3"`, "check", fresh, file, want]).status === 0;

    assert.equal(check("nobody:nobody:440", join(dir, "missing.json")), false, "no installed file");

    writeFileSync(installed, '{"settings":[]}\n');
    chmodSync(installed, 0o440);
    const who = execFileSync("stat", ["-f", "%Su:%Sg", installed], { encoding: "utf8" }).trim();
    assert.equal(check(`${who}:440`), true, "the same text, owner, group and mode");

    chmodSync(installed, 0o644);
    assert.equal(check(`${who}:440`), false, "the same text with a wrong mode is installed again");

    chmodSync(installed, 0o640);
    writeFileSync(installed, '{"settings":[{"id":"example"}]}\n');
    chmodSync(installed, 0o440);
    assert.equal(check(`${who}:440`), false, "changed text");

    writeFileSync(fresh, '{"settings":[{"id":"example"}]}\n');
    if (process.getuid() !== 0) assert.equal(check("root:wheel:440"), false, "another owner");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the server's names come from instance.env, read as checked text and never run", () => {
  assert.match(install, /^while IFS= read -r l; do$/m);
  assert.match(install, /\(RC_BASE\|RC_ETC\|RC_LOG\|RC_ACCOUNT\|RC_LABEL\|RC_PROFILE\|RC_SUFFIX\|RC_BUILD_ACCOUNT\|RC_BUILD_HOME\)=\(\[A-Za-z0-9\._\/-\]\*\)\$ \]\] \|\| fail/);
  assert.match(install, /^done < "\$OUT\/instance\.env"$/m);
  assert.doesNotMatch(install, /^\s*(\.|source) [^\n]*instance\.env/m, "never sourced");
  assert.match(install, /^BIN="\$RC_BASE\/bin"$/m);
  assert.match(install, /^ETC="\$RC_ETC"$/m);
  assert.match(install, /^RC_HOME="\$RC_BASE\/home"$/m);
  assert.match(install, /^mkdir -p "\$RC_LOG" && chown root:wheel "\$RC_LOG" && chmod 700 "\$RC_LOG"$/m);
  assert.match(install, /\/usr\/local\/bin\/\$c\$RC_SUFFIX/, "rc-deploy and rc-clear carry the instance in their names");
  assert.match(install, /^  \[ -f "\$OUT\/\$f" \] \|\| continue$/m, "a server with no backups installs no backup scripts");
  // Past the line that sets them, no fixed name of the first server is left.
  const after = install.slice(install.indexOf('BIN="$RC_BASE/bin"'));
  assert.doesNotMatch(after, /\/opt\/recursicachat\b|\/etc\/recursicachat\b|\/var\/log\/recursicachat\b|[^_]_recursicachat\b|system\/io\.recursica/);
});

test("instance.env's reader takes the names and refuses any other line", () => {
  const m = install.match(/^RC_BASE="" [^\n]*\nwhile IFS= read -r l; do\n[\s\S]*?\ndone < "\$OUT\/instance\.env"$/m);
  assert.ok(m, "the reader");
  const dir = mkdtempSync(join(tmpdir(), "install-env-"));
  try {
    const run = (text) => {
      writeFileSync(join(dir, "instance.env"), text);
      return spawnSync("bash", ["-c", `set -euo pipefail\nfail() { echo "FAIL $1"; exit 1; }\nOUT="$1"\n${m[0]}\necho "$RC_BASE|$RC_ACCOUNT|$RC_SUFFIX"`, "check", dir], { encoding: "utf8" });
    };
    const ok = run("RC_BASE=/opt/recursicachat-acme\nRC_ETC=/etc/recursicachat-acme\nRC_LOG=/var/log/recursicachat-acme\nRC_ACCOUNT=_recursicachat_acme\nRC_LABEL=io.recursica.recursicachat-acme\nRC_PROFILE=rc\nRC_SUFFIX=-acme\n");
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(ok.stdout.trim(), "/opt/recursicachat-acme|_recursicachat_acme|-acme");
    for (const bad of ["RC_BASE=/opt/x; touch /tmp/owned\n", "PATH=/tmp\n", "RC_BASE=$(id)\n", "RC_ACCOUNT=a b\n"]) {
      const r = run(bad);
      assert.notEqual(r.status, 0, bad);
      assert.match(r.stdout, /^FAIL instance\.env has a line it shouldn't/, bad);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the gateway listener's key comes from GW_STATE, $CC_DIR/gateway-state unless the caller sets it", () => {
  assert.match(install, /^GW_STATE="\$\{GW_STATE:-\$CC_DIR\/gateway-state\}"$/m, "today's folder by default");
  assert.match(install, /^GW_KEY_SRC="\$GW_STATE\/rc-tasks\.key"$/m);
  assert.match(install, /^elif \[ ! -d "\$GW_STATE" \] \|\| \[ -L "\$GW_STATE" \] \|\| \[ ! -f "\$GW_KEY_SRC" \] \|\| \[ -L "\$GW_KEY_SRC" \]; then$/m, "never through a link");
  const code = install.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
  assert.equal(code.match(/gateway-state/g).length, 1, "the default is the one place the folder is named");
});

// rc-deploy builds as the server's build account, never as the person who ran sudo. install.sh makes
// the account once and its home, the account's own, mode 700, and refuses an account in a group that
// would let it act for a person or for root.
test("install.sh makes the build account, hidden and with no shell or password, and its home, its own at mode 700", () => {
  assert.match(install, /^if ! id -u "\$RC_BUILD_ACCOUNT" >\/dev\/null 2>&1; then$/m);
  for (const [k, v] of [["UserShell", "/usr/bin/false"], ["NFSHomeDirectory", '"$RC_BUILD_HOME"'], ["IsHidden", "1"], ["Password", "'*'"]]) {
    assert.ok(install.includes(`dscl . -create "/Users/$RC_BUILD_ACCOUNT" ${k} ${v}`), k);
  }
  assert.match(install, /^for g in admin staff wheel docker; do$/m);
  assert.match(install, /dseditgroup -o checkmember -m "\$RC_BUILD_ACCOUNT" "\$g"[^\n]*fail "the build account/);
  assert.match(install, /^\[ ! -L "\$RC_BUILD_HOME" \] \|\| fail /m, "never through a link");
  assert.match(install, /^mkdir -p "\$RC_BUILD_HOME" && chown "\$RC_BUILD_ACCOUNT:\$RC_BUILD_ACCOUNT" "\$RC_BUILD_HOME" && chmod 700 "\$RC_BUILD_HOME"$/m);
  assert.match(install, /&&\n  \[ -n "\$RC_BUILD_ACCOUNT" \] && \[ -n "\$RC_BUILD_HOME" \] \|\| fail "instance\.env is missing a name"/);
  // the account and its home come before rc-deploy is installed, so a new rc-deploy finds them
  assert.ok(install.indexOf('chmod 700 "$RC_BUILD_HOME"') < install.indexOf("for f in run.sh backup.sh"));
});

// sudo rc-snapshot-<instance> saves and resets a demo environment's own server, and no other: RC, the
// cluster's own server, never gets it, because the team works there. It is installed beside rc-clear,
// whose rc-clear.mjs it uses, and linked in /usr/local/bin the same way, so the name sudo runs leads to
// the root-owned script. On any other server, a copy and a link from an earlier kit go.
// rc-clear deletes work, so a client's server, a sealed one and one set to archive only never have it.
// render.mjs doesn't write it for them; install.sh removes a copy and a link an earlier kit installed,
// the link only when it leads to this server's copy, before any link is made.
test("an earlier rc-clear goes from a server render.mjs gives none, with its link, before the links are made", () => {
  const removal = install.slice(install.indexOf('if [ ! -f "$OUT/rc-clear.sh" ]; then'));
  assert.ok(removal.length < install.length, "install.sh removes an earlier copy");
  assert.match(removal, /^  if \[ "\$\(readlink "\/usr\/local\/bin\/rc-clear\$RC_SUFFIX" 2>\/dev\/null\)" = "\$BIN\/rc-clear\.sh" \]; then\n    rm -f "\/usr\/local\/bin\/rc-clear\$RC_SUFFIX"/m);
  assert.match(removal, /^    rm -f "\$BIN\/rc-clear\.sh"/m);
  assert.match(install, /^if \[ ! -f "\$OUT\/rc-clear\.mjs" \] && \{ \[ -e "\$BIN\/rc-clear\.mjs" \] \|\| \[ -L "\$BIN\/rc-clear\.mjs" \]; \}; then\n  rm -f "\$BIN\/rc-clear\.mjs"/m);
  assert.ok(install.indexOf('if [ ! -f "$OUT/rc-clear.sh" ]; then') < install.indexOf("for c in rc-deploy rc-clear rc-snapshot"), "removed before the links are made");
});

test("rc-snapshot is installed only for a demo environment's server, root:wheel 755, linked like rc-clear, and removed elsewhere", () => {
  assert.match(install, /^for f in [^\n]* rc-clear\.sh rc-clear\.mjs rc-snapshot\.sh [^\n]*; do$/m);
  assert.match(install, /^  \[ -f "\$OUT\/\$f" \] \|\| continue$/m, "only what render.mjs wrote");
  assert.match(install, /^  install -m "\$mode" -o root -g wheel "\$OUT\/\$f" "\$BIN\/\$f"$/m);
  assert.match(install, /^  for c in rc-deploy rc-clear rc-snapshot; do$/m);
  assert.match(install, /^    \[ -f "\$OUT\/\$c\.sh" \] \|\| continue$/m, "no link for a script render.mjs didn't write");
  // An earlier kit's copy and link go, the link only when it leads to this server's copy.
  const removal = install.slice(install.indexOf('if [ ! -f "$OUT/rc-snapshot.sh" ]; then'));
  assert.ok(removal.length < install.length, "install.sh removes an earlier copy");
  assert.match(removal, /^  if \[ "\$\(readlink "\/usr\/local\/bin\/rc-snapshot\$RC_SUFFIX" 2>\/dev\/null\)" = "\$BIN\/rc-snapshot\.sh" \]; then\n    rm -f "\/usr\/local\/bin\/rc-snapshot\$RC_SUFFIX"/m);
  assert.match(removal, /^    rm -f "\$BIN\/rc-snapshot\.sh"/m);
  assert.ok(install.indexOf('if [ ! -f "$OUT/rc-snapshot.sh" ]; then') < install.indexOf("for c in rc-deploy rc-clear rc-snapshot"), "removed before the links are made");
  assert.match(install, /linked as\n# \/usr\/local\/bin\/rc-snapshot-<instance>, such as rc-snapshot-acme\. No other server gets it/, "the header comment says so");
  assert.doesNotMatch(install, /rc-snapshot\.sh, linked as \/usr\/local\/bin\/rc-snapshot,$/m, "the header names no rc-snapshot for every server");
});
