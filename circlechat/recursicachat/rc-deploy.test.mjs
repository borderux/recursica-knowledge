// rc-deploy.sh, run as a plain account in a folder laid out like /opt/recursicachat, with stand-ins:
// a local git repository for the server's branch, npm and npx that build nothing real, launchctl that
// "starts" the server by writing its start lines into the log, and curl that answers /healthz.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const LINES = "Tools: a connected app's tool with no rule is blocked (CIRCLECHAT_TOOL_DEFAULT=block).\nSign-in with Google: on for everyone at example.com. Passwords: off.\n";
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8" }).trim();

function script(dir, name, body) {
  fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
  fs.chmodSync(path.join(dir, name), 0o755);
}

/** A server folder running OLD, a repository whose branch is at NEW, and the stand-ins. */
function setup({ sameCommit = false, tables = "" } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-deploy-"));
  // the server's repository: two commits on its branch
  const repo = path.join(dir, "repo");
  fs.mkdirSync(path.join(repo, "web"), { recursive: true });
  git(repo, "init", "-q", "-b", "example-main");
  fs.writeFileSync(path.join(repo, "package.json"), "{}\n");
  fs.writeFileSync(path.join(repo, "web", "README"), "web\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "one");
  const old = git(repo, "rev-parse", "HEAD");
  fs.writeFileSync(path.join(repo, "server.ts"), "// two\n");
  // the server's source, for the rc-clear tables check: the tables the new commit creates
  if (tables) {
    fs.mkdirSync(path.join(repo, "server", "src"), { recursive: true });
    fs.writeFileSync(path.join(repo, "server", "src", "db.ts"), tables);
  }
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "two");
  const next = git(repo, "rev-parse", "HEAD");
  const running = sameCommit ? next : old;

  // /opt/recursicachat, as the script sees it in the tests
  const base = path.join(dir, "base");
  fs.mkdirSync(path.join(base, "app"), { recursive: true });
  fs.writeFileSync(path.join(base, "app", "REVISION"), `commit ${running}\nbranch example-main\nrepo ${repo}\nnode v24.0.0\n`);
  fs.writeFileSync(path.join(base, "app", "server.ts"), "// the running app\n");
  fs.writeFileSync(path.join(base, "server.plist"), "<plist/>\n");
  fs.writeFileSync(path.join(base, "server.log"), LINES);
  // rc-clear.mjs, where install.sh puts it beside rc-deploy
  if (tables) {
    fs.mkdirSync(path.join(base, "bin"));
    fs.copyFileSync(path.join(here, "rc-clear.mjs"), path.join(base, "bin", "rc-clear.mjs"));
  }

  // root's Node folder: node itself, and npm and npx stand-ins. The build runs with a clean
  // environment, so a stand-in takes its instructions from a file, never from a variable: npm ci
  // writes what each build step saw to npm-env, and npx fails when tsc-fails exists.
  const nodeDir = path.join(dir, "node", "bin");
  fs.mkdirSync(nodeDir, { recursive: true });
  script(nodeDir, "node", `exec "${process.execPath}" "$@"`);
  const seen = path.join(dir, "npm-env");
  script(nodeDir, "npm", [
    'case "$1" in',
    `  ci) mkdir -p node_modules/example && echo x > node_modules/example/index.js; printf 'account=%s\\nhome=%s\\ncache=%s\\ncaller=%s\\npath=%s\\n' "$(id -un)" "$HOME" "\${npm_config_cache:-}" "\${FAKE_CALLER_VAR:-unset}" "$PATH" > "${seen}" ;;`,
    '  run) mkdir -p web/dist && echo "<html>" > web/dist/index.html ;;',
    "esac",
  ].join("\n"));
  script(nodeDir, "npx", `[ ! -e "${path.join(dir, "tsc-fails")}" ] || { echo "type error" >&2; exit 1; }`);

  // launchctl and curl, for the script itself
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const calls = path.join(dir, "launchctl.log");
  script(bin, "launchctl", [
    `echo "$1" >> "${calls}"`,
    `rev="$(sed -n 's/^commit //p' "${base}/app/REVISION")"`,
    `if [ "$1" = bootstrap ] && [ "$rev" != "\${FAKE_NO_LINES_FOR:-none}" ]; then printf '%b' "${LINES.replace(/\n/g, "\\n")}" >> "${base}/server.log"; fi`,
  ].join("\n"));
  script(bin, "curl", [`[ -z "\${FAKE_ALL_UNHEALTHY:-}" ] || exit 7`, `rev="$(sed -n 's/^commit //p' "${base}/app/REVISION")"`, `[ "$rev" = "\${FAKE_UNHEALTHY_FOR:-none}" ] && exit 7`, "echo ok"].join("\n"));
  script(bin, "sleep", "exit 0");

  const run = (extra = {}, args = []) => {
    const r = spawnSync("bash", [path.join(here, "rc-deploy.sh"), ...args], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, RC_DEPLOY_TEST: "1", RC_DEPLOY_BASE: base, RC_DEPLOY_NODE: path.join(nodeDir, "node"), ...extra },
      encoding: "utf8",
    });
    const rev = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8").match(/^commit (\S+)/m)?.[1] : undefined);
    return {
      r,
      out: r.stdout + r.stderr,
      app: rev(path.join(base, "app", "REVISION")),
      prev: rev(path.join(base, "app.prev", "REVISION")),
      bad: rev(path.join(base, "app.bad", "REVISION")),
      calls: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : [],
      log: fs.existsSync(path.join(base, "rc-deploy.log")) ? fs.readFileSync(path.join(base, "rc-deploy.log"), "utf8") : "",
      seen: fs.existsSync(seen) ? Object.fromEntries(fs.readFileSync(seen, "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : undefined,
    };
  };
  return { run, base, dir, repo, old, next, nodeDir, short: (c) => c.slice(0, 7) };
}

test("rc-deploy builds the branch's latest commit, swaps it in, checks it and starts it, in one summary line", () => {
  const s = setup();
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.equal(r.out.trim().split("\n").length, 1, "one line");
  assert.match(r.out, new RegExp(`^rc-deploy: ${s.short(s.old)} -> ${s.short(s.next)} \\(example-main\\) deployed and checked: file by file, /healthz, sign-in and tools lines, in \\d+s\\.`));
  assert.equal(r.app, s.next);
  assert.equal(r.prev, s.old, "the previous app is kept");
  assert.deepEqual(r.calls, ["bootout", "bootstrap"]);
  const app = path.join(s.base, "app");
  assert.ok(fs.existsSync(path.join(app, "server.ts")) && fs.existsSync(path.join(app, "web", "dist", "index.html")) && fs.existsSync(path.join(app, "node_modules", "example", "index.js")));
  assert.match(fs.readFileSync(path.join(app, "REVISION"), "utf8"), /^built .* with npm ci --ignore-scripts/m);
  assert.equal(fs.statSync(path.join(app, "server.ts")).mode & 0o022, 0, "no write for the group or others");
  assert.ok(!fs.existsSync(path.join(s.base, ".rc-deploy.lock")), "the lock is gone");
});

test("rc-deploy changes nothing when the branch is at the running commit, or when the build fails", () => {
  const same = setup({ sameCommit: true }).run();
  assert.equal(same.r.status, 0, same.out);
  assert.match(same.out, /^rc-deploy: already at [0-9a-f]{7} \(example-main\)\. Nothing to do\.$/m);
  assert.deepEqual(same.calls, [], "the server is never stopped");

  const s = setup();
  fs.writeFileSync(path.join(s.dir, "tsc-fails"), "");
  const failed = s.run();
  assert.equal(failed.r.status, 1);
  assert.match(failed.out, /^rc-deploy: FAILED at build: the build failed \(the log says where\)\. Nothing changed\./);
  assert.match(failed.log, /type error/, "the build's output is in the log");
  assert.equal(failed.app, s.old);
  assert.deepEqual(failed.calls, []);
});

test("rc-deploy rolls back when the new server isn't healthy, or doesn't print the same start lines", () => {
  const s = setup();
  const sick = s.run({ FAKE_UNHEALTHY_FOR: s.next });
  assert.equal(sick.r.status, 1, sick.out + sick.log);
  assert.match(sick.out, new RegExp(`^rc-deploy: FAILED at start: /healthz did not answer ok within \\d+s\\. Rolled back to ${s.short(s.old)}, /healthz ok; the failed copy is app\\.bad\\.`));
  assert.equal(sick.app, s.old);
  assert.equal(sick.bad, s.next);
  assert.deepEqual(sick.calls, ["bootout", "bootstrap", "bootout", "bootstrap"]);

  const t = setup();
  const quiet = t.run({ FAKE_NO_LINES_FOR: t.next });
  assert.equal(quiet.r.status, 1, quiet.out + quiet.log);
  assert.match(quiet.out, /FAILED at start: the new start didn't print the same sign-in and tools lines as the last one\. Rolled back/);
  assert.equal(quiet.app, t.old);
});

test("rc-deploy reports a rollback that failed too, refuses a second run at once, and needs sudo", () => {
  const s = setup();
  const both = s.run({ FAKE_ALL_UNHEALTHY: "1" });
  assert.equal(both.r.status, 3, both.out + both.log);
  assert.match(both.out, new RegExp(`^rc-deploy: FAILED at start: /healthz did not answer ok within \\d+s, and the rollback to ${s.short(s.old)} failed too \\(/healthz did not answer ok within \\d+s\\)\\. Log: `));
  assert.equal(both.app, s.old, "the previous app is back in place, even so");

  const t = setup();
  fs.mkdirSync(path.join(t.base, ".rc-deploy.lock"));
  const locked = t.run();
  assert.equal(locked.r.status, 1);
  assert.match(locked.out, /another rc-deploy is running/);
  assert.equal(locked.app, t.old);

  if (process.getuid() !== 0) {
    const plain = spawnSync("bash", [path.join(here, "rc-deploy.sh")], { env: { ...process.env, RC_DEPLOY_TEST: "" }, encoding: "utf8" });
    assert.equal(plain.status, 2);
    assert.match(plain.stdout, /run it with sudo/);
  }
});

// sudo rc-clear refused a database after a deploy added a table rc-clear.mjs didn't list. rc-deploy
// now runs the same check on the build it is about to install, and warns.
test("a build that creates a table rc-clear doesn't list: a warning before the swap, and the deploy goes on", () => {
  const s = setup({ tables: "CREATE TABLE IF NOT EXISTS chats (id TEXT);\nCREATE TABLE IF NOT EXISTS tasks (id TEXT);\nCREATE TABLE IF NOT EXISTS example_notes (id TEXT);\n" });
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  const lines = r.out.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], `rc-deploy: warning: ${s.short(s.next)} creates tables rc-clear.mjs doesn't list (example_notes), so sudo rc-clear will refuse the database until the kit lists them. Update the kit, then run its recursicachat/install.sh.`);
  assert.match(lines[1], /^rc-deploy: [0-9a-f]{7} -> [0-9a-f]{7} \(example-main\) deployed and checked/);
  assert.equal(r.app, s.next, "deployed all the same");
  assert.match(r.log, /warning: [0-9a-f]{7} creates tables rc-clear\.mjs doesn't list: example_notes/);
  assert.ok(r.log.indexOf("doesn't list") < r.log.indexOf("starting"), "checked before the server starts again");
});

test("a build whose tables rc-clear all lists: no warning, and the log says it was checked", () => {
  const s = setup({ tables: "CREATE TABLE IF NOT EXISTS chats (id TEXT);\nCREATE TABLE IF NOT EXISTS task_progress (task_id TEXT);\n" });
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.equal(r.out.trim().split("\n").length, 1, "one line");
  assert.match(r.log, /rc-clear lists every table [0-9a-f]{7} creates/);
});

test("a build whose source isn't the server's: a warning that the check couldn't run, and the deploy goes on", () => {
  const s = setup({ tables: "CREATE TABLE IF NOT EXISTS example_only (id TEXT);\n" });
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.match(r.out, /^rc-deploy: warning: the rc-clear tables check could not run on [0-9a-f]{7} \(exit 2\): .*creates no chats table, so it is not the server's source\. The deploy goes on\. .*rc-deploy\.log has the whole error\.$/m);
  assert.equal(r.app, s.next);
});

// A deploy warned "creates tables rc-clear.mjs doesn't list (), so sudo rc-clear will refuse the
// database" on a build that added no table. The owner couldn't open /opt/recursicachat, so Node
// couldn't load rc-clear.mjs and exited 1, the code for unlisted tables. A check that fails now says
// so, with its error, and the table warning needs a table.
const SERVER_TABLES = "CREATE TABLE IF NOT EXISTS chats (id TEXT);\nCREATE TABLE IF NOT EXISTS task_progress (task_id TEXT);\n";
function withCheck(text) {
  const s = setup({ tables: SERVER_TABLES });
  fs.writeFileSync(path.join(s.base, "bin", "rc-clear.mjs"), text);
  return s;
}

test("a check that crashes: the warning says the check couldn't run, with its error, and names no table", () => {
  const r = withCheck('throw new Error("example failure");\n').run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.match(r.out, /^rc-deploy: warning: the rc-clear tables check could not run on [0-9a-f]{7} \(exit 1\): .*Error: example failure\. The deploy goes on\./m);
  assert.doesNotMatch(r.out, /doesn't list/);
  assert.match(r.log, /rc-clear tables check: .*example failure/, "the whole error is in the log");
});

test("a check that exits 1 with no table, or exits 0 with no result, couldn't run: no empty table list", () => {
  let r = withCheck("process.exitCode = 1;\n").run();
  assert.match(r.out, /could not run on [0-9a-f]{7} \(exit 1\): no error and no result\. The deploy goes on\./);
  assert.doesNotMatch(r.out, /doesn't list/);
  // A script Node never ran as its main module prints nothing and exits 0: no pass without the result line.
  r = withCheck("// nothing\n").run();
  assert.match(r.out, /could not run on [0-9a-f]{7} \(exit 0\): no error and no result\./);
  assert.doesNotMatch(r.log, /rc-clear lists every table/);
});

test("rc-clear.mjs the check can't read: the warning says so, and the deploy goes on", { skip: process.getuid?.() === 0 ? "root reads every file" : false }, () => {
  const s = setup({ tables: SERVER_TABLES });
  fs.chmodSync(path.join(s.base, "bin", "rc-clear.mjs"), 0o000);
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.equal(r.app, s.next);
  assert.match(r.out, /could not run on [0-9a-f]{7} \(exit 2\): .*[Pp]ermission denied/);
  assert.doesNotMatch(r.out, /doesn't list/);
});

/** Another server's REVISION, for --from. */
function fromFile(s, commit, branch = "example-main") {
  const f = path.join(s.dir, "other-REVISION");
  fs.writeFileSync(f, `commit ${commit}\nbranch ${branch}\nrepo ${s.repo}\nnode v24.0.0\n`);
  return f;
}

test("rc-deploy --from gives a server with no app its first one: that commit, not the branch's latest, checked by /healthz", () => {
  const s = setup();
  fs.rmSync(path.join(s.base, "app"), { recursive: true });
  const r = s.run({}, ["--from", fromFile(s, s.old)]);
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.match(r.out, new RegExp(`^rc-deploy: the first app, ${s.short(s.old)} \\(example-main\\), deployed and checked: file by file and /healthz, in \\d+s\\.$`, "m"));
  assert.equal(r.app, s.old, "the commit --from names, not the branch's latest");
  assert.equal(r.prev, undefined, "no previous app");
  assert.deepEqual(r.calls, ["bootout", "bootstrap"]);
});

test("rc-deploy --from on a running server builds the commit the other server runs, and nothing else", () => {
  const same = setup();
  const r = same.run({}, ["--from", fromFile(same, same.old)]);
  assert.equal(r.r.status, 0, r.out);
  assert.match(r.out, /already at [0-9a-f]{7} \(example-main\)\. Nothing to do\./, "the running commit: nothing to do");
  assert.deepEqual(r.calls, []);

  const t = setup();
  const up = t.run({}, ["--from", fromFile(t, t.next)]);
  assert.equal(up.r.status, 0, up.out + up.log);
  assert.equal(up.app, t.next);
  assert.equal(up.prev, t.old);
});

test("rc-deploy --from refuses a commit that isn't on the branch, and another branch or repository", () => {
  const s = setup();
  git(s.repo, "checkout", "-q", "-b", "example-side");
  fs.writeFileSync(path.join(s.repo, "side.ts"), "// side\n");
  git(s.repo, "add", ".");
  git(s.repo, "commit", "-q", "-m", "side");
  const side = git(s.repo, "rev-parse", "HEAD");
  git(s.repo, "checkout", "-q", "example-main");
  const off = s.run({}, ["--from", fromFile(s, side)]);
  assert.equal(off.r.status, 1, off.out);
  assert.match(off.out, /FAILED at build: the build failed/);
  assert.match(off.log, new RegExp(`${side} is not on example-main`));
  assert.equal(off.app, s.old);
  assert.deepEqual(off.calls, []);

  const other = s.run({}, ["--from", fromFile(s, side, "example-side")]);
  assert.equal(other.r.status, 1);
  assert.match(other.out, /FAILED at start: --from names example-side of \S+, and this server runs example-main of \S+; a server changes branch or repository only by hand\. Nothing changed\./);

  const usage = s.run({}, ["--from"]);
  assert.equal(usage.r.status, 2);
  assert.match(usage.out, /^usage: rc-deploy \[--from <another server's app>\/REVISION\]$/m);
});

test("rc-deploy --from: a first app that fails its start is stopped and kept as app.bad, with nothing to put back", () => {
  const s = setup();
  fs.rmSync(path.join(s.base, "app"), { recursive: true });
  const r = s.run({ FAKE_UNHEALTHY_FOR: s.old }, ["--from", fromFile(s, s.old)]);
  assert.equal(r.r.status, 1, r.out + r.log);
  assert.match(r.out, /FAILED at start: \/healthz did not answer ok within \d+s\. This was the server's first app, so there is none to put back: the server is stopped, and the failed copy is app\.bad\./);
  assert.equal(r.app, undefined);
  assert.equal(r.bad, s.old);
});

// rc-deploy never builds as the person who ran sudo. Every build step runs as the server's build
// account, in its own home, with its own npm cache and a clean environment. In the tests the build
// account is the test's own account, unless RC_DEPLOY_BUILD_ACCOUNT names another one.
test("every build step runs as the build account, in its home, with its own npm cache and none of the caller's variables", () => {
  const s = setup();
  const me = execFileSync("id", ["-un"], { encoding: "utf8" }).trim();
  const r = s.run({ FAKE_CALLER_VAR: "from the person who ran sudo" });
  assert.equal(r.r.status, 0, r.out + r.log);
  const home = path.join(s.base, "build");
  assert.deepEqual(
    { account: r.seen.account, home: r.seen.home, cache: r.seen.cache, caller: r.seen.caller },
    { account: me, home, cache: path.join(home, "npm-cache"), caller: "unset" },
  );
  assert.equal(r.seen.path, `${s.nodeDir}:/usr/bin:/bin:/usr/sbin:/sbin`, "root's Node's folder and the system's, nothing of the caller's");
  assert.match(fs.readFileSync(path.join(s.base, "app", "REVISION"), "utf8"), new RegExp(`^built \\S+ by ${me} with npm ci --ignore-scripts`, "m"));
  assert.match(r.log, new RegExp(`building as ${me} in ${home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(r.log, new RegExp(`built [0-9a-f]{7} as ${me}: \\d+ files`));
  assert.ok(!fs.existsSync(path.join(home, "work")), "the build folder is removed after the deploy");
  assert.ok(fs.existsSync(path.join(home, "npm-cache")), "the npm cache stays, the build account's own");
});

test("the guard: a build step that runs as any account but the build account stops the deploy before anything changes", () => {
  const s = setup();
  const r = s.run({ RC_DEPLOY_BUILD_ACCOUNT: "example-build" });
  assert.equal(r.r.status, 1, r.out + r.log);
  assert.match(r.out, /^rc-deploy: FAILED at build: a build step ran as an account other than the build account example-build \(the log names it\)\. Nothing changed\./);
  assert.match(r.log, /rc-deploy: a build step ran as \S+, not as the build account example-build/);
  assert.equal(r.seen, undefined, "no build step ran");
  assert.equal(r.app, s.old);
  assert.deepEqual(r.calls, [], "the server is never stopped");
});

// The script itself: the only command it runs as another account is the build account's, and every
// build command goes through as_build. A change that runs a build step as the person who ran sudo,
// or as root, fails here before it ships.
test("rc-deploy.sh runs nothing as the person who ran sudo, and every build command goes through as_build", () => {
  const text = fs.readFileSync(path.join(here, "rc-deploy.sh"), "utf8");
  const start = text.indexOf("<<'BUILD'");
  const end = text.indexOf("\nBUILD\n", start);
  assert.ok(start > 0 && end > start, "one build script, fed to the build account");
  const body = text.slice(text.indexOf("\n", start) + 1, end);
  const outside = (text.slice(0, text.indexOf("\n", start) + 1) + text.slice(end + "\nBUILD\n".length)).split("\n");
  // commands, not words in a message or a comment: quoted text left out
  const code = outside.filter((l) => !l.trim().startsWith("#")).map((l) => l.replace(/"[^"]*"/g, '""').replace(/'[^']*'/g, "''"));
  const sudo = code.filter((l) => /(^|[\s;&|(])sudo\s/.test(l));
  assert.deepEqual(sudo.map((l) => l.trim()), ['as_account() { sudo -u "" -H ""; }'], "one sudo, as the build account");
  assert.match(text, /^  as_account\(\) \{ sudo -u "\$BUILD_ACCOUNT" -H "\$@"; \}$/m);
  assert.doesNotMatch(text, /\bas_owner\b|\bOWNER=/, "no owner to run anything as");
  for (const l of outside.filter((l) => /SUDO_USER/.test(l))) assert.match(l, /^ {2}\[ "\$BUILD_ACCOUNT" != "\$\{SUDO_USER:-\}" \] \|\| before /, "SUDO_USER is only compared with the build account");
  // the build script runs as the build account, and so does every other build command
  assert.match(text.slice(text.lastIndexOf("\n", start) + 1, start), /^as_build bash -s -- /);
  for (const l of code) {
    if (/(^|[\s;&|(])(git|npm|npx)\s|"\$BUILD_NODE" ""|\btar -C "" -cf\b|\btee ""/.test(l)) assert.match(l, /\bas_build\b/, l.trim());
  }
  assert.match(body, /^npm ci --ignore-scripts /m, "the build script still runs npm ci with no install scripts");
  // root writes nothing in the build account's folder, and opens nothing there but through tar or as_build
  for (const l of outside.filter((l) => /"\$WORK[/"]/.test(l) && !l.trim().startsWith("#"))) {
    assert.ok(/as_build|^other="\$\(find "\$WORK" ! -user |^\[ -z "\$other" \] \|\| before /.test(l.trim()), `root touches the build folder: ${l.trim()}`);
    assert.doesNotMatch(l, />>?\s*"\$WORK/, `root writes in the build folder: ${l.trim()}`);
  }
  // the guard, and the check of who made each file before root takes the build
  assert.match(text, /^BUILD_GUARD='\[ "\$\(id -un\)" = "\$1" \] \|\| \{ echo "rc-deploy: a build step ran as/m);
  assert.match(text, /^other="\$\(find "\$WORK" ! -user "\$BUILD_ACCOUNT" -print/m);
  assert.match(text, /grep -qE "\^built \[\^ \]\+ by \$BUILD_ACCOUNT with " "\$ROOT_TMP\/REVISION"/);
});
