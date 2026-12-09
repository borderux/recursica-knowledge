// rc-snapshot.sh run as a plain account in a folder laid out like /opt/recursicachat, with the
// stand-ins rc-clear.test.mjs uses: launchctl that keeps a file for each loaded job, curl that answers
// /healthz while the server's job is loaded, sleep that returns at once, and docker that maps a
// Hermes volume to a folder and runs each container's script on it. The test's own account stands in
// for root and for each program's account. The script runs with /bin/bash, as its first line says:
// on a Mac, the bash that macOS ships. The server's CLI is a stand-in too: a script that writes down how
// it was run, and prints the line post-open-questions prints.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const here = path.dirname(fileURLToPath(import.meta.url));

// The server's tables these tests need, each one rc-clear.mjs lists. The agent runs Hermes in a
// Docker sandbox, so it has a Hermes volume.
const SCHEMA = `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT NOT NULL, engine TEXT NOT NULL DEFAULT 'hermes', sandbox TEXT NOT NULL DEFAULT 'docker');
CREATE TABLE chats (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE messages (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id), body TEXT NOT NULL DEFAULT '');
CREATE TABLE tasks (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id), plan_id TEXT NOT NULL DEFAULT '');
CREATE TABLE files (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id));
CREATE TABLE triggers (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
`;
// A trigger that points at a chat: rc-clear refuses one, and rc-snapshot saves it like any row.
const ROWS = `
INSERT INTO settings VALUES ('workspace', 'acme');
INSERT INTO users VALUES ('u_1', 'person-a@example.com');
INSERT INTO agents(id, handle) VALUES ('a_1', 'designer');
INSERT INTO chats VALUES ('c_1', 'General');
INSERT INTO messages VALUES ('msg_1', 'c_1', 'hello'), ('msg_2', 'c_1', 'the plan is ready');
INSERT INTO tasks VALUES ('t_1', 'c_1', 'p_1');
INSERT INTO files VALUES ('f_one', 'c_1');
INSERT INTO triggers VALUES ('tr_1', 'c_1');
`;
const TABLES = ["settings", "users", "agents", "chats", "messages", "tasks", "files", "triggers"];
/** Every row of every table, as plain objects. */
function rowsOf(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all().map((r) => ({ ...r }))]));
  } finally {
    db.close();
  }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rc-snapshot-"));
function script(dir, name, body) {
  fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
  fs.chmodSync(path.join(dir, name), 0o755);
}
/** A folder's names, sorted. Empty when the folder is missing or is not a folder. */
const ls = (d) => (fs.existsSync(d) && fs.statSync(d).isDirectory() ? fs.readdirSync(d).sort() : []);
/** Each file under a folder, with its text, by its path in the folder. Empty when the folder is missing. */
function tree(d, skip = []) {
  const out = {};
  const walk = (rel) => {
    for (const e of ls(path.join(d, rel))) {
      const r = rel ? `${rel}/${e}` : e;
      if (skip.includes(r)) continue;
      const st = fs.lstatSync(path.join(d, r));
      if (st.isDirectory()) walk(r);
      else if (st.isFile()) out[r] = fs.readFileSync(path.join(d, r), "utf8");
    }
  };
  walk("");
  return out;
}
const modeOf = (f) => fs.statSync(f).mode & 0o777;
const write = (f, text, mode) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  if (mode) fs.chmodSync(f, mode);
};
const me = os.userInfo().username;
const LISTED = ["example-one", "example-two"];
const JOBS = ["test.one", "test.two", "test.other"];
const STOPPED = ["bootout test.one", "bootout test.two", "bootout test.other", "bootout test.rc-snapshot"];
const STARTED = ["bootstrap test.rc-snapshot", "bootstrap test.one", "bootstrap test.two", "bootstrap test.other"];

/**
 * A demo environment's server, instance acme, of a stack whose kind is demo: save and reset are for
 * such a server only. A server folder with work in it, one Hermes agent, three programs (two listed,
 * each with a state folder, and the first with a Kev label folder), every job loaded, the
 * environment's pause and the listed programs' marks in runs/acme/, an empty save folder in
 * saves/acme/, and the stand-ins. `runs` and `saves` are the environment's own folders; `macRuns` and
 * `savesRoot` are the Mac's.
 */
function setup({ more = "" } = {}) {
  const dir = tmp();
  const base = path.join(dir, "base");
  const data = path.join(base, "data");
  const copies = path.join(base, "copies");
  const loaded = path.join(dir, "loaded");
  const macRuns = path.join(dir, "runs");
  const runs = path.join(macRuns, "acme");
  const savesRoot = path.join(dir, "saves");
  const saves = path.join(savesRoot, "acme");
  const save = path.join(saves, "demo-1");
  for (const d of [path.join(data, "files"), path.join(base, "daemons"), copies, loaded, runs, saves]) fs.mkdirSync(d, { recursive: true });
  fs.chmodSync(saves, 0o700);
  fs.mkdirSync(save);
  fs.chmodSync(save, 0o700);

  const db = new DatabaseSync(path.join(data, "circlechat.db"));
  db.exec(SCHEMA + ROWS + more);
  db.close();
  write(path.join(data, "files", "f_one"), "an upload\n");
  write(path.join(data, "files", "notes.txt"), "not a stored file\n");
  const agent = path.join(data, "agents", "a_1");
  write(path.join(agent, "session.log.jsonl"), '{"kind":"lifecycle","text":"started"}\n');
  write(path.join(agent, "home", "work", "draft.md"), "a draft\n");
  write(path.join(agent, "home", ".hermes", "config.yaml"), "model: local\n");

  // The programs' folders. Each state folder is 0750 and each file 0644, so a restore shows it keeps
  // the folder's mode and sets each file's.
  const folder = (name) => path.join(dir, name);
  write(path.join(folder("one"), "state", "state.db"), "one's plans\n");
  write(path.join(folder("one"), "state", "work", "proto.md"), "a prototype\n");
  write(path.join(folder("one"), "kev-labels", "labels.jsonl"), '{"label":"example"}\n', 0o640);
  write(path.join(folder("two"), "state", "state.db"), "two's plans\n");
  write(path.join(folder("other"), "state", "state.db"), "other's plans\n");
  for (const d of ["one/state", "two/state", "other/state", "one/kev-labels"]) fs.chmodSync(folder(d), 0o750);

  // The Hermes agent's volume: its history beside its settings.
  const vols = path.join(dir, "volumes");
  const home = path.join(vols, "cc-a1-hermes", "home");
  write(path.join(home, "state.db"), "conversations\n");
  write(path.join(home, "sessions", "s1.json"), "{}\n");
  write(path.join(home, "config.yaml"), "model: local\n");

  for (const job of ["test.rc-snapshot", ...JOBS]) {
    fs.writeFileSync(path.join(base, "daemons", `${job}.plist`), "<plist/>\n");
    fs.writeFileSync(path.join(loaded, job), "");
  }
  // The pause, and each listed program's mark. example-two's process is pid 1, which runs as another
  // account: kill -0 says "not permitted", and that counts as running. example-other is not listed,
  // so it needs no mark.
  fs.writeFileSync(path.join(runs, "pause"), "");
  const mark = (name, pid) => fs.writeFileSync(path.join(runs, `${name}.paused`), `${JSON.stringify({ service: name, pid, since: "2026-12-07T08:00:00Z", held: 0 })}\n`);
  mark("example-one", process.pid);
  mark("example-two", 1);

  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const calls = path.join(dir, "launchctl.log");
  script(
    bin,
    "launchctl",
    [
      'case "$1" in',
      `  print) [ -e "${loaded}/\${2#system/}" ] ;;`,
      "  bootout)",
      `    echo "bootout \${2#system/}" >> "${calls}"`,
      `    [ -e "${loaded}/\${2#system/}" ] || exit 3`,
      `    rm -f "${loaded}/\${2#system/}" ;;`,
      "  bootstrap)",
      '    job="$(basename "$3" .plist)"',
      `    echo "bootstrap $job" >> "${calls}"`,
      `    touch "${loaded}/$job" ;;`,
      "esac",
    ].join("\n"),
  );
  script(bin, "curl", [`[ -e "${loaded}/test.rc-snapshot" ] || exit 7`, '[ -z "${FAKE_UNHEALTHY:-}" ] || exit 7', "echo ok"].join("\n"));
  script(bin, "sleep", "exit 0");
  const running = path.join(dir, "running");
  script(
    bin,
    "docker",
    [
      'case "$1" in',
      "  version) exit 0 ;;",
      `  volume) [ "$2" = inspect ] && [ -d "${vols}/$3" ]; exit ;;`,
      `  ps) [ -f "${running}" ] && cat "${running}"; exit 0 ;;`,
      "  run)",
      '    shift; mount=""; script=""; args=()',
      '    while [ $# -gt 0 ]; do case "$1" in -v) mount="$2"; shift 2 ;; -c) script="$2"; shift 2; args=("$@"); break ;; --entrypoint|--user|--network) shift 2 ;; *) shift ;; esac; done',
      `    dir="${vols}/\${mount%%:*}"`,
      '    script="${script//\\/v\\//$dir/}"',
      '    exec /bin/sh -c "$script" "${args[@]}" ;;',
      "esac",
    ].join("\n"),
  );

  // The server's CLI: the vault key in its file, and a stand-in that writes down each run, with its
  // arguments, whether it got the key and the data folder, the names in its environment, the jobs
  // launchd had loaded and the chats in the database then, and prints the counts the real command prints.
  const keyFile = path.join(base, "master.key");
  write(keyFile, "test-vault-key\n", 0o400);
  const cliLog = path.join(dir, "cli.log");
  const cli = path.join(dir, "cli.mjs");
  const standIn = (file, body) =>
    write(
      file,
      [
        'import fs from "node:fs";',
        'import { DatabaseSync } from "node:sqlite";',
        'const chatsIn = (d) => { const db = new DatabaseSync(d + "/circlechat.db"); try { return db.prepare("SELECT id FROM chats ORDER BY id").all().map((r) => r.id); } finally { db.close(); } };',
        `fs.appendFileSync(${JSON.stringify(cliLog)}, JSON.stringify({ args: process.argv.slice(2), key: process.env.CIRCLECHAT_MASTER_KEY, data: process.env.CIRCLECHAT_DATA, env: Object.keys(process.env), loaded: fs.readdirSync(${JSON.stringify(loaded)}).sort(), chats: chatsIn(process.env.CIRCLECHAT_DATA) }) + "\\n");`,
        body,
      ].join("\n"),
    );
  standIn(cli, 'if (process.argv[2] !== "post-open-questions") { console.error("usage: cli.ts post-open-questions"); process.exit(2); }\nconsole.log("posted 2; skipped 4: 1 already in the chat, 1 answered, 1 on a task done, canceled or archived, 0 in an archived chat, 0 whose agent left the chat, 1 asked in the last 30 seconds");');
  const cliRuns = () => (fs.existsSync(cliLog) ? fs.readFileSync(cliLog, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);

  const programs = [
    `example-one:test.one:${me}:${folder("one/state")}:${folder("one/kev-labels")}`,
    `example-two:test.two:${me}:${folder("two/state")}:`,
    `example-other:test.other:${me}:${folder("other/state")}:`,
  ].join(" ");
  const run = (args = ["save", save, ...LISTED], extra = {}) => {
    fs.rmSync(calls, { force: true });
    const r = spawnSync("/bin/bash", [path.join(here, "rc-snapshot.sh"), ...args], {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RC_SNAPSHOT_TEST: "1",
        RC_SNAPSHOT_BASE: base,
        RC_SNAPSHOT_NODE: process.execPath,
        RC_SNAPSHOT_TOOL: path.join(here, "rc-clear.mjs"),
        RC_SNAPSHOT_PROGRAMS: programs,
        RC_SNAPSHOT_RUNS: macRuns,
        RC_SNAPSHOT_SAVES: savesRoot,
        RC_SNAPSHOT_INSTANCE: "acme",
        RC_SNAPSHOT_KIND: "demo",
        RC_SNAPSHOT_DOCKER: path.join(bin, "docker"),
        RC_SNAPSHOT_CLI: cli,
        RC_SNAPSHOT_KEY_FILE: keyFile,
        ...extra,
      },
      encoding: "utf8",
    });
    return {
      r,
      out: r.stdout + r.stderr,
      calls: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : [],
      loaded: ls(loaded),
      copies: ls(copies),
      log: fs.existsSync(path.join(base, "rc-snapshot.log")) ? fs.readFileSync(path.join(base, "rc-snapshot.log"), "utf8") : "",
    };
  };
  /** Everything a save holds, and the folders it leaves alone, as they are now. */
  const now = () => ({
    db: rowsOf(path.join(data, "circlechat.db")),
    dataFolder: ls(data),
    files: tree(path.join(data, "files")),
    agents: tree(path.join(data, "agents"), ["a_1/home/.hermes"]),
    hermes: tree(home, ["config.yaml"]),
    one: tree(folder("one/state")),
    labels: tree(folder("one/kev-labels")),
    two: tree(folder("two/state")),
    other: tree(folder("other/state")),
    hermesSettings: tree(home, ["state.db", "sessions"]),
    engineSettings: tree(path.join(agent, "home", ".hermes")),
  });
  /** A demo: changes every part a save holds, and the parts it leaves alone. */
  const demo = () => {
    const d = new DatabaseSync(path.join(data, "circlechat.db"));
    d.exec("DELETE FROM messages WHERE id = 'msg_1'; INSERT INTO chats VALUES ('c_2', 'Demo'); INSERT INTO messages VALUES ('msg_3', 'c_2', 'a demo message'); INSERT INTO files VALUES ('f_two', 'c_2');");
    d.close();
    fs.rmSync(path.join(data, "files", "f_one"));
    write(path.join(data, "files", "f_two"), "a demo upload\n");
    fs.appendFileSync(path.join(agent, "session.log.jsonl"), '{"kind":"lifecycle","text":"a demo turn"}\n');
    fs.rmSync(path.join(agent, "home", "work", "draft.md"));
    write(path.join(agent, "home", "work", "demo.md"), "made in the demo\n");
    write(path.join(agent, "home", ".hermes", "config.yaml"), "model: changed\n");
    write(path.join(home, "state.db"), "conversations and a demo\n");
    write(path.join(home, "sessions", "s2.json"), '{"demo":true}\n');
    write(path.join(home, "config.yaml"), "model: changed\n");
    write(path.join(folder("one/state"), "state.db"), "one's plans, moved on\n");
    fs.rmSync(path.join(folder("one/state"), "work", "proto.md"));
    write(path.join(folder("one/state"), "work", "next.md"), "the next version\n");
    write(path.join(folder("one/kev-labels"), "labels-2.jsonl"), '{"label":"demo"}\n', 0o640);
    fs.rmSync(path.join(folder("two/state"), "state.db"));
    write(path.join(folder("other/state"), "other.txt"), "the other program's own work\n");
  };
  return { run, now, demo, dir, base, data, save, saves, savesRoot, runs, macRuns, copies, loaded, running, folder, standIn, cliRuns, keyFile, rc: path.join(save, "rc") };
}

test("save, a demo, then restore: the work, the Hermes history and the listed programs' state and Kev labels come back exactly", () => {
  const s = setup();
  const before = s.now();
  const saved = s.run();
  assert.equal(saved.r.status, 0, saved.out + saved.log);
  assert.equal(saved.out.trim().split("\n").length, 1, "one line");
  assert.match(saved.out, new RegExp(`^rc-snapshot: saved the database \\(\\d+ bytes\\), 2 stored files, the Watch view and working folder of 1 agent, the Hermes history of 1 agent, and the state of example-one, example-two to ${s.rc}\\. The server answers ok; started example-one, example-two, example-other\\.\\n$`));
  assert.deepEqual(saved.calls, [...STOPPED, ...STARTED]);
  assert.deepEqual(saved.loaded, ["test.one", "test.other", "test.rc-snapshot", "test.two"]);
  assert.deepEqual(s.now(), before, "a save changes nothing, and leaves no working copy in the data folder");
  assert.ok(!fs.existsSync(path.join(s.base, ".rc-snapshot.lock")), "the lock is gone");
  assert.deepEqual(s.cliRuns(), [], "a save posts no question");

  // The save, root's own, with a manifest.
  assert.deepEqual(ls(s.rc), ["agents", "agents.list", "circlechat.db", "files", "hermes-cc-a1-hermes.tar", "kev-labels-example-one", "manifest.txt", "state-example-one", "state-example-two"]);
  assert.equal(modeOf(s.rc), 0o700);
  assert.equal(fs.readFileSync(path.join(s.rc, "agents.list"), "utf8"), "agents/a_1/session.log.jsonl\nagents/a_1/home/work\n");
  const manifest = fs.readFileSync(path.join(s.rc, "manifest.txt"), "utf8").trim().split("\n");
  assert.deepEqual(manifest.slice(-2), ["program example-one", "program example-two"]);
  assert.ok(manifest.slice(0, -2).every((l) => /^[0-9a-f]{64} \d+ \S/.test(l)), manifest.join("\n"));
  assert.ok(manifest.some((l) => / kev-labels-example-one\/labels\.jsonl$/.test(l)));
  assert.ok(manifest.some((l) => / state-example-one\/work\/proto\.md$/.test(l)));
  assert.ok(!manifest.some((l) => /example-other|\.hermes/.test(l)), "no unlisted program, and no engine's settings");

  s.demo();
  const demo = s.now();
  for (const k of ["db", "files", "agents", "hermes", "one", "labels", "two", "other"]) assert.notDeepEqual(demo[k], before[k], k);

  const restored = s.run(["restore", s.save, ...LISTED]);
  assert.equal(restored.r.status, 0, restored.out + restored.log);
  assert.equal(restored.out.trim().split("\n").length, 1, "one line");
  const m = restored.out.match(new RegExp(`^rc-snapshot: restored ${s.rc}: the database, 2 stored files, the Watch view and working folder of 1 agent, the Hermes history of 1 agent, and the state of example-one, example-two\\. The server answers ok; started example-one, example-two, example-other\\. Posted 2 open questions in the chats that lacked them\\. The copy of the state before the restore is (\\S+)\\.\\n$`));
  assert.ok(m, restored.out);
  // The server's CLI posted the open questions once, on the saved database, before the server and the
  // programs started, as root with the vault key and the data folder and nothing else from the
  // caller's environment. The log has its counts.
  const runs = s.cliRuns();
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].args, ["post-open-questions"]);
  assert.equal(runs[0].key, "test-vault-key");
  assert.equal(runs[0].data, s.data);
  assert.deepEqual(runs[0].loaded, [], "before the server and the programs start");
  assert.deepEqual(runs[0].chats, ["c_1"], "on the saved database, not the demo's");
  assert.deepEqual(runs[0].env.filter((k) => /^(RC_SNAPSHOT_|FAKE_)/.test(k) || k === "HOME"), [], "a clean environment");
  assert.match(restored.log, /post-open-questions: posted 2; skipped 4: 1 already in the chat, /);
  assert.deepEqual(restored.calls, [...STOPPED, ...STARTED]);

  const after = s.now();
  for (const k of ["db", "files", "agents", "hermes", "one", "labels", "two", "dataFolder"]) assert.deepEqual(after[k], before[k], k);
  assert.deepEqual(after.other, demo.other, "a program that isn't listed keeps its state");
  assert.deepEqual(after.hermesSettings, demo.hermesSettings, "a Hermes agent's settings aren't in a save");
  assert.deepEqual(after.engineSettings, demo.engineSettings, "an engine's settings aren't in a save");
  // Each folder keeps its mode; each state file is 0600 and each Kev label file 0640.
  for (const d of ["one/state", "two/state", "one/kev-labels"]) assert.equal(modeOf(s.folder(d)), 0o750, d);
  assert.equal(modeOf(path.join(s.folder("one/state"), "state.db")), 0o600);
  assert.equal(modeOf(path.join(s.folder("one/state"), "work", "proto.md")), 0o600);
  assert.equal(modeOf(path.join(s.folder("two/state"), "state.db")), 0o600);
  assert.equal(modeOf(path.join(s.folder("one/kev-labels"), "labels.jsonl")), 0o640);

  // The copy of the state before the restore: the demo's, whole, in rc-work-<time>.
  const aside = m[1];
  assert.equal(path.dirname(aside), s.copies);
  assert.match(path.basename(aside), /^rc-work-\d{8}-\d{6}(-\d)?$/);
  assert.equal(modeOf(aside), 0o700);
  assert.deepEqual(rowsOf(path.join(aside, "circlechat.db")), demo.db);
  assert.deepEqual(tree(path.join(aside, "state-example-one")), demo.one);
  assert.deepEqual(tree(path.join(aside, "kev-labels-example-one")), demo.labels);
  assert.deepEqual(tree(path.join(aside, "files")), demo.files);
  assert.ok(fs.existsSync(path.join(aside, "manifest.txt")), "the copy is whole, and a restore can take it");
});

test("both commands refuse without a pause: no pause file, one that root does not own, or a link", () => {
  for (const cmd of ["save", "restore"]) {
    const s = setup();
    const before = s.now();
    const args = [cmd, s.save, ...LISTED];
    fs.rmSync(path.join(s.runs, "pause"));
    const none = s.run(args);
    assert.equal(none.r.status, 1, none.out);
    assert.match(none.out, /^rc-snapshot: REFUSED\. There is no pause: \S+\/pause is missing, or is not a file\. Nothing changed\.\n$/);

    fs.writeFileSync(path.join(s.runs, "pause"), "");
    // The test's account stands in for root: another uid is someone else.
    const notRoots = s.run(args, { RC_SNAPSHOT_ROOT_UID: String(process.getuid() + 1) });
    assert.equal(notRoots.r.status, 1, notRoots.out);
    assert.match(notRoots.out, /^rc-snapshot: REFUSED\. \S+\/pause does not belong to root, so it pauses nothing\. Nothing changed\.\n$/);

    fs.rmSync(path.join(s.runs, "pause"));
    fs.writeFileSync(path.join(s.dir, "elsewhere"), "");
    fs.symlinkSync(path.join(s.dir, "elsewhere"), path.join(s.runs, "pause"));
    const link = s.run(args);
    assert.equal(link.r.status, 1, link.out);
    assert.match(link.out, /There is no pause/);

    for (const r of [none, notRoots, link]) assert.deepEqual(r.calls, [], "nothing is stopped");
    assert.deepEqual(s.now(), before);
    assert.deepEqual(ls(s.save), [], "nothing is saved");
  }
});

test("both commands refuse until each listed program has paused: no mark, a mark with no process, or a process that does not run", () => {
  const s = setup();
  const before = s.now();
  const mark = path.join(s.runs, "example-one.paused");
  fs.rmSync(mark);
  const missing = s.run();
  assert.equal(missing.r.status, 1, missing.out);
  assert.match(missing.out, /^rc-snapshot: REFUSED\. example-one has not paused yet: there is no \S+\/example-one\.paused\. Wait for its step to end\. Nothing changed\.\n$/);

  fs.writeFileSync(mark, "{}\n");
  const noPid = s.run();
  assert.equal(noPid.r.status, 1, noPid.out);
  assert.match(noPid.out, /example-one\.paused names no process\. Nothing changed\./);

  // A process that has ended: a mark left from an earlier run.
  const ended = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(mark, `${JSON.stringify({ service: "example-one", pid: ended, since: "2026-12-07T08:00:00Z", held: 0 })}\n`);
  const dead = s.run(["restore", s.save, ...LISTED]);
  assert.equal(dead.r.status, 1, dead.out);
  assert.match(dead.out, new RegExp(`^rc-snapshot: REFUSED\\. example-one has not paused: the process ${ended} that \\S+ names does not run\\. Nothing changed\\.\\n$`));

  for (const r of [missing, noPid, dead]) assert.deepEqual(r.calls, []);
  assert.deepEqual(s.now(), before);
  assert.deepEqual(ls(s.save), []);
});

test("a listed program that launchd does not run needs no mark, and a program that isn't listed never does", () => {
  const s = setup();
  fs.rmSync(path.join(s.loaded, "test.two"));
  fs.rmSync(path.join(s.runs, "example-two.paused"));
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.match(r.log, /example-two does not run, so it has no step to end/);
  assert.deepEqual(r.loaded, ["test.one", "test.other", "test.rc-snapshot", "test.two"], "every program starts after the save");
});

test("rc-snapshot refuses a program it doesn't know, a program listed twice, and a wrong command line", () => {
  const s = setup();
  const unknown = s.run(["save", s.save, "example-one", "example-nope"]);
  assert.equal(unknown.r.status, 1);
  assert.equal(unknown.out, "rc-snapshot: REFUSED. example-nope is not a program in site.json's recursicachat.services with a job. Nothing changed.\n");
  const twice = s.run(["save", s.save, "example-one", "example-one"]);
  assert.equal(twice.r.status, 1);
  assert.match(twice.out, /REFUSED\. example-one is listed twice\./);
  const bad = s.run(["save", s.save, "Example One"]);
  assert.match(bad.out, /REFUSED\. "Example One" is not a program's name\./);
  for (const args of [["save", s.save], ["copy", s.save, "example-one"], []]) {
    const usage = s.run(args);
    assert.equal(usage.r.status, 2, args.join(" "));
    assert.match(usage.out, /^usage: rc-snapshot save\|restore <dir> <program>\.\.\./);
  }
  assert.deepEqual(ls(s.save), []);
});

test("the save's folder is a real folder directly in the saves folder, root's own, mode 700, with no save in it yet", () => {
  const s = setup();
  const outside = path.join(s.dir, "elsewhere");
  fs.mkdirSync(outside, { mode: 0o700 });
  assert.match(s.run(["save", outside, ...LISTED]).out, /REFUSED\. \S+ is not a folder in \S+\. Nothing changed\./);
  const inner = path.join(s.save, "inner");
  fs.mkdirSync(inner, { mode: 0o700 });
  assert.match(s.run(["save", inner, ...LISTED]).out, /REFUSED\. \S+ is not a folder directly in \S+\. Nothing changed\./);
  fs.rmdirSync(inner);
  const link = path.join(s.saves, "link");
  fs.symlinkSync(s.save, link);
  assert.match(s.run(["save", link, ...LISTED]).out, /REFUSED\. \S+ is missing, or is not a real folder\./);
  assert.match(s.run(["save", path.join(s.saves, "missing"), ...LISTED]).out, /is missing, or is not a real folder/);
  fs.chmodSync(s.save, 0o755);
  assert.match(s.run().out, /REFUSED\. \S+ must belong to root, with mode 700\./);
  fs.chmodSync(s.save, 0o700);
  assert.match(s.run(["restore", s.save, ...LISTED]).out, /REFUSED\. \S+\/rc is not a whole save: it has no manifest\.txt\./);

  assert.equal(s.run([`save`, `${s.save}/`, ...LISTED]).r.status, 0, "a trailing slash is the same folder");
  const again = s.run();
  assert.equal(again.r.status, 1);
  assert.match(again.out, /REFUSED\. \S+ holds a save already: \S+\/rc\./);
  assert.deepEqual(again.calls, []);
});

test("a restore refuses a save that is not whole, or that is of other programs, and changes nothing", () => {
  const s = setup();
  assert.equal(s.run().r.status, 0);
  s.demo();
  const demo = s.now();
  const restore = (programs = LISTED) => s.run(["restore", s.save, ...programs]);
  const NOT_WHOLE = /^rc-snapshot: REFUSED\. The save in \S+ is not whole: a file is missing or extra, or its size or SHA-256 differs from manifest\.txt\. Nothing changed\.\n$/;

  // A changed byte, with the size the same.
  const file = path.join(s.rc, "state-example-one", "state.db");
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, text.replace("one", "One"));
  const changed = restore();
  assert.equal(changed.r.status, 1, changed.out);
  assert.match(changed.out, NOT_WHOLE);
  fs.writeFileSync(file, text);

  // A file the manifest doesn't name, and a file it names that is gone.
  write(path.join(s.rc, "files", "f_extra"), "extra\n");
  assert.match(restore().out, NOT_WHOLE);
  fs.rmSync(path.join(s.rc, "files", "f_extra"));
  const label = path.join(s.rc, "kev-labels-example-one", "labels.jsonl");
  const labelText = fs.readFileSync(label);
  fs.rmSync(label);
  assert.match(restore().out, NOT_WHOLE);
  fs.writeFileSync(label, labelText);

  // The programs listed must be the save's.
  const fewer = restore(["example-one"]);
  assert.equal(fewer.r.status, 1);
  assert.match(fewer.out, /REFUSED\. The save in \S+ is of the programs example-one example-two, not of the programs listed\./);
  fs.writeFileSync(path.join(s.runs, "example-other.paused"), `${JSON.stringify({ service: "example-other", pid: process.pid, since: "2026-12-07T08:00:00Z", held: 0 })}\n`);
  const other = restore(["example-one", "example-two", "example-other"]);
  assert.match(other.out, /not of the programs listed/);

  // A save with no manifest is not whole.
  fs.renameSync(path.join(s.rc, "manifest.txt"), path.join(s.dir, "manifest.txt"));
  assert.match(restore().out, /is not a whole save: it has no manifest\.txt/);
  fs.renameSync(path.join(s.dir, "manifest.txt"), path.join(s.rc, "manifest.txt"));

  assert.deepEqual(s.now(), demo, "nothing changed");
  assert.deepEqual(s.run(["restore", s.save, ...LISTED]).r.status, 0, "the save is whole again");
});

test("a failure before the stop changes nothing: rc-deploy, rc-clear or another rc-snapshot runs, the setup is wrong, or a table is not listed", () => {
  const cases = [
    [(s) => fs.mkdirSync(path.join(s.base, ".rc-clear.lock")), /^rc-snapshot: rc-clear is running\. Nothing changed\.\n$/],
    [(s) => fs.mkdirSync(path.join(s.base, ".rc-deploy.lock")), /^rc-snapshot: rc-deploy is running\. Nothing changed\.\n$/],
    [(s) => fs.mkdirSync(path.join(s.base, ".rc-snapshot.lock")), /^rc-snapshot: another rc-snapshot is running/],
    [(s) => fs.rmSync(path.join(s.base, "daemons", "test.other.plist")), /^rc-snapshot: FAILED at start: example-other has no \S+test\.other\.plist\. Nothing changed\./],
    [(s) => fs.rmSync(s.folder("one/kev-labels"), { recursive: true }), /FAILED at start: example-one's Kev label folder \S+ is missing, is a link, or does not belong to \S+\. Nothing changed\./],
    [(s) => fs.rmSync(s.folder("two/state"), { recursive: true }), /FAILED at start: example-two's state folder \S+ is missing/],
    [() => {}, /^rc-snapshot: REFUSED\. The database has a table rc-clear does not list: example_notes\. .* Nothing changed\.\n$/, "CREATE TABLE example_notes (id TEXT PRIMARY KEY);"],
  ];
  for (const [change, why, more] of cases) {
    const s = setup({ more });
    change(s);
    const before = s.now();
    const r = s.run();
    assert.equal(r.r.status, 1, r.out + r.log);
    assert.match(r.out, why);
    assert.deepEqual(r.calls, [], "nothing is stopped");
    assert.deepEqual(r.loaded, ["test.one", "test.other", "test.rc-snapshot", "test.two"]);
    assert.deepEqual(ls(s.save), [], "nothing is saved");
    assert.deepEqual(s.now(), before);
  }
});

test("a save that fails after the stop removes its folder and starts everything again", () => {
  const s = setup();
  fs.writeFileSync(s.running, "c0ffee\n");
  const engine = s.run();
  assert.equal(engine.r.status, 1, engine.out + engine.log);
  assert.match(engine.out, /^rc-snapshot: FAILED at stop: an agent's engine still runs after 3s\. Nothing was saved; the server and the programs were started again\. Log: \S+\n$/);
  assert.deepEqual(engine.calls, [...STOPPED, ...STARTED]);
  assert.deepEqual(ls(s.save), []);
  fs.rmSync(s.running);

  if (process.getuid() !== 0) {
    // A state folder its account cannot read: the copy fails once the save's folder is made.
    fs.chmodSync(s.folder("two/state"), 0o000);
    const copy = s.run();
    fs.chmodSync(s.folder("two/state"), 0o750);
    assert.equal(copy.r.status, 1, copy.out + copy.log);
    assert.match(copy.out, /^rc-snapshot: FAILED at copy: could not copy example-two's state\. Nothing was saved; the server and the programs were started again\./);
    assert.deepEqual(ls(s.save), [], "the half-made save is removed");
    assert.deepEqual(copy.loaded, ["test.one", "test.other", "test.rc-snapshot", "test.two"]);
  }
});

test("a restore that fails after the stop starts nothing and names the step and the copy; the same restore then finishes", { skip: process.getuid() === 0 && "root writes in any folder" }, () => {
  const s = setup();
  const before = s.now();
  assert.equal(s.run().r.status, 0);
  s.demo();
  // example-two's state folder takes no new file.
  fs.chmodSync(s.folder("two/state"), 0o500);
  const failed = s.run(["restore", s.save, ...LISTED]);
  assert.equal(failed.r.status, 3, failed.out + failed.log);
  const m = failed.out.match(/^rc-snapshot: FAILED at state: could not put example-two's state back\. The restore stopped the server and the programs, and started nothing again\. Run the same restore again: it puts every file in place again\. The copy of the state before the restore is (\S+)\. Log: \S+\n$/);
  assert.ok(m, failed.out);
  assert.deepEqual(failed.calls, STOPPED, "nothing is started");
  assert.deepEqual(failed.loaded, []);
  assert.deepEqual(s.cliRuns(), [], "a restore that starts nothing posts no question");
  assert.ok(fs.existsSync(path.join(m[1], "manifest.txt")));

  // The programs are stopped: launchd runs none of them, so none needs a mark.
  fs.chmodSync(s.folder("two/state"), 0o750);
  for (const n of LISTED) fs.rmSync(path.join(s.runs, `${n}.paused`));
  const again = s.run(["restore", s.save, ...LISTED]);
  assert.equal(again.r.status, 0, again.out + again.log);
  assert.deepEqual(again.calls, [...STOPPED, ...STARTED]);
  const after = s.now();
  for (const k of ["db", "files", "agents", "hermes", "one", "labels", "two"]) assert.deepEqual(after[k], before[k], k);
});

test("a restore whose start fails leaves the restored files, and exits 3", () => {
  const s = setup();
  assert.equal(s.run().r.status, 0);
  s.demo();
  const r = s.run(["restore", s.save, ...LISTED], { FAKE_UNHEALTHY: "1" });
  assert.equal(r.r.status, 3, r.out + r.log);
  assert.match(r.out, /^rc-snapshot: FAILED at start: \/healthz did not answer ok within 4s\. The save is in place, and the server or a program did not start\. The copy of the state before the restore is \S+\. Log: \S+\n$/);
  assert.deepEqual(r.calls, [...STOPPED, "bootstrap test.rc-snapshot"], "the programs wait for the server");
  assert.equal(s.cliRuns().length, 1, "the open questions were posted before the start");
  assert.match(r.log, /post-open-questions: posted 2; /);
});

test("a demo environment's server takes its own pause, or the Mac's, its programs' marks in its own folder, and its saves in their own folder", () => {
  const s = setup();
  const saved = s.run();
  assert.equal(saved.r.status, 0, saved.out + saved.log);
  assert.ok(fs.existsSync(path.join(s.save, "rc", "manifest.txt")));
  s.demo();
  // the Mac's pause holds every program, so it counts too; the marks are still the environment's
  fs.renameSync(path.join(s.runs, "pause"), path.join(s.macRuns, "pause"));
  const restored = s.run(["restore", s.save, ...LISTED]);
  assert.equal(restored.r.status, 0, restored.out + restored.log);
});

test("a demo environment's server refuses another environment's pause, marks outside its own folder, and a save outside its own saves", () => {
  const s = setup();
  const before = s.now();
  fs.rmSync(path.join(s.runs, "pause"));
  fs.mkdirSync(path.join(s.macRuns, "globex"));
  fs.writeFileSync(path.join(s.macRuns, "globex", "pause"), "");
  const other = s.run();
  assert.equal(other.r.status, 1, other.out);
  assert.match(other.out, /There is no pause: \S+\/acme\/pause is missing/);

  fs.writeFileSync(path.join(s.runs, "pause"), "");
  for (const f of ["example-one.paused", "example-two.paused"]) fs.renameSync(path.join(s.runs, f), path.join(s.macRuns, f));
  const marks = s.run();
  assert.equal(marks.r.status, 1, marks.out);
  assert.match(marks.out, /example-one has not paused yet: there is no \S+\/acme\/example-one\.paused/);
  for (const f of ["example-one.paused", "example-two.paused"]) fs.renameSync(path.join(s.macRuns, f), path.join(s.runs, f));

  const cluster = path.join(s.savesRoot, "demo-2");
  fs.mkdirSync(cluster, { mode: 0o700 });
  const outside = s.run(["save", cluster, ...LISTED]);
  assert.equal(outside.r.status, 1, outside.out);
  assert.match(outside.out, /REFUSED\. \S+\/demo-2 is not a folder in \S+\/saves\/acme\./);

  for (const r of [other, marks, outside]) assert.deepEqual(r.calls, [], "nothing is stopped");
  assert.deepEqual(s.now(), before);
});

// Save and reset are for a demo environment's own server only. RC, the cluster's own server, is where
// the team works, and a restore there would wipe the team's work.
const RC_REFUSAL = /^rc-snapshot: REFUSED\. The server is RC, the cluster's own server, where the team works\. Save and reset are for a demo environment's server only: run sudo rc-snapshot-<env>\. Nothing changed\.\n$/;

test("rc-snapshot refuses RC, the cluster's own server, a server with no instance, and changes nothing", () => {
  const s = setup();
  // the Mac's pause and every mark in place, as RC's programs would have them
  fs.writeFileSync(path.join(s.macRuns, "pause"), "");
  for (const f of ["example-one.paused", "example-two.paused"]) fs.copyFileSync(path.join(s.runs, f), path.join(s.macRuns, f));
  const atRoot = path.join(s.savesRoot, "demo-1");
  fs.mkdirSync(atRoot, { mode: 0o700 });
  assert.equal(s.run().r.status, 0, "a save to restore");
  const before = s.now();
  for (const cmd of ["save", "restore"]) {
    for (const [dirArg, extra] of [[atRoot, { RC_SNAPSHOT_INSTANCE: "" }], [s.save, { RC_SNAPSHOT_INSTANCE: "" }]]) {
      const r = s.run([cmd, dirArg, ...LISTED], extra);
      assert.equal(r.r.status, 1, r.out);
      assert.match(r.out, RC_REFUSAL);
      assert.deepEqual(r.calls, [], "nothing is stopped");
    }
  }
  assert.deepEqual(s.now(), before);
  assert.deepEqual(ls(atRoot), [], "nothing is saved");
});

test("a script filled with RC's folder, job or port refuses, whatever instance and kind it is told", () => {
  const s = setup();
  const template = fs.readFileSync(path.join(here, "rc-snapshot.sh"), "utf8");
  const before = s.now();
  const rc = { "@RC_BASE@": "/opt/recursicachat", "@RC_LABEL@": "io.recursica.recursicachat", "@RC_PORT@": "3100" };
  for (const [token, value] of Object.entries(rc)) {
    const file = path.join(s.dir, `rc-snapshot-${token.replace(/@/g, "")}.sh`);
    fs.writeFileSync(file, template.replaceAll(token, value));
    const r = spawnSync("/bin/bash", [file, "save", s.save, ...LISTED], {
      env: { ...process.env, RC_SNAPSHOT_TEST: "1", RC_SNAPSHOT_BASE: s.base, RC_SNAPSHOT_NODE: process.execPath, RC_SNAPSHOT_TOOL: path.join(here, "rc-clear.mjs"), RC_SNAPSHOT_RUNS: s.macRuns, RC_SNAPSHOT_SAVES: s.savesRoot, RC_SNAPSHOT_INSTANCE: "acme", RC_SNAPSHOT_KIND: "demo" },
      encoding: "utf8",
    });
    assert.equal(r.status, 1, `${token}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, RC_REFUSAL, token);
  }
  assert.deepEqual(s.now(), before);
  assert.deepEqual(ls(s.save), [], "nothing is saved");
});

test("rc-snapshot refuses a server whose stack is not a demo, and changes nothing", () => {
  const s = setup();
  const before = s.now();
  for (const kind of ["client", "internal", "trial", ""]) {
    const r = s.run(undefined, { RC_SNAPSHOT_KIND: kind });
    assert.equal(r.r.status, 1, r.out);
    assert.equal(r.out, `rc-snapshot: REFUSED. The server acme belongs to a stack of kind "${kind}". Save and reset are for a demo environment's server only. Nothing changed.\n`);
    assert.deepEqual(r.calls, []);
  }
  assert.deepEqual(s.now(), before);
  assert.deepEqual(ls(s.save), []);
});

test("a pause file with a second name, a hard link to a file of root's, pauses nothing", () => {
  const s = setup();
  fs.rmSync(path.join(s.runs, "pause"));
  fs.writeFileSync(path.join(s.dir, "elsewhere"), "");
  fs.linkSync(path.join(s.dir, "elsewhere"), path.join(s.runs, "pause"));
  const r = s.run();
  assert.equal(r.r.status, 1, r.out);
  assert.match(r.out, /pause has a second name, a hard link, so it pauses nothing\. Nothing changed\./);
  assert.deepEqual(r.calls, []);
});

test("rc-snapshot needs sudo", { skip: process.getuid() === 0 && "root" }, () => {
  const plain = spawnSync("/bin/bash", [path.join(here, "rc-snapshot.sh"), "save", "/tmp/x", "example-one"], { env: { ...process.env, RC_SNAPSHOT_TEST: "" }, encoding: "utf8" });
  assert.equal(plain.status, 2);
  assert.match(plain.stdout, /run it with sudo/);
});

test("a restore is done whatever the open questions' step finds: an older server's CLI, a CLI that fails, or no vault key", () => {
  const s = setup();
  const saved = s.run();
  assert.equal(saved.r.status, 0, saved.out + saved.log);
  const restore = () => s.run(["restore", s.save, ...LISTED]);
  const done = (r) => {
    assert.equal(r.r.status, 0, r.out + r.log);
    assert.equal(r.out.trim().split("\n").length, 1, "one line");
    assert.match(r.out, /^rc-snapshot: restored /);
    assert.deepEqual(r.loaded, ["test.one", "test.other", "test.rc-snapshot", "test.two"], "everything started");
  };

  // An older server: its CLI names no post-open-questions, so it isn't run at all.
  s.standIn(path.join(s.dir, "cli.mjs"), 'console.error("usage: cli.ts export | backup | state"); process.exit(2);');
  const older = restore();
  done(older);
  assert.match(older.out, / The server's CLI has no post-open-questions, so no open question was posted\. The copy of the state before the restore is /);
  assert.match(older.log, /the server's CLI has no post-open-questions, so no open question was posted/);
  assert.deepEqual(s.cliRuns(), [], "the older CLI never ran");

  // A server with no CLI file at all.
  fs.rmSync(path.join(s.dir, "cli.mjs"));
  const none = restore();
  done(none);
  assert.match(none.out, / The server's CLI has no post-open-questions, so no open question was posted\. /);

  // A CLI that fails, and one that prints something else.
  s.standIn(path.join(s.dir, "cli.mjs"), '// post-open-questions\nconsole.error("database is locked"); process.exit(3);');
  const failed = restore();
  done(failed);
  assert.match(failed.out, / Posting the open questions in the chats failed: the log says why\. The copy of the state before the restore is /);
  assert.match(failed.log, /database is locked\n[^\n]* post-open-questions FAILED with exit 3\n/);
  s.standIn(path.join(s.dir, "cli.mjs"), '// post-open-questions\nconsole.log("something else");');
  const odd = restore();
  done(odd);
  assert.match(odd.out, / Posting the open questions in the chats failed: the log says why\. /);
  assert.match(odd.log, /post-open-questions FAILED with exit 0: something else\n/);

  // No vault key: the CLI never starts.
  s.standIn(path.join(s.dir, "cli.mjs"), 'console.log("posted 0; post-open-questions");');
  const before = s.cliRuns().length;
  fs.rmSync(s.keyFile, { force: true });
  const nokey = restore();
  done(nokey);
  assert.match(nokey.out, / Posting the open questions in the chats failed: the log says why\. /);
  assert.match(nokey.log, /The vault key file \S+ is missing, or root cannot read it\./);
  assert.equal(s.cliRuns().length, before, "the CLI never started");
});
