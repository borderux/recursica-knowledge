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
  assert.match(install, /\(RC_BASE\|RC_ETC\|RC_LOG\|RC_ACCOUNT\|RC_LABEL\|RC_PROFILE\|RC_SUFFIX\)=\(\[A-Za-z0-9\._\/-\]\*\)\$ \]\] \|\| fail/);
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
    const ok = run("RC_BASE=/opt/recursicachat-acme\nRC_ETC=/etc/recursicachat-acme\nRC_LOG=/var/log/recursicachat-acme\nRC_ACCOUNT=_recursicachat_acme\nRC_LABEL=io.recursica.recursicachat-acme\nRC_PROFILE=recursicachat-acme\nRC_SUFFIX=-acme\n");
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
