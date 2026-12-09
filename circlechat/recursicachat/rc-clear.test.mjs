// rc-clear.mjs on a real SQLite database, and rc-clear.sh run as a plain account in a folder laid
// out like /opt/recursicachat, with stand-ins: launchctl that keeps a file for each loaded job,
// curl that answers /healthz while the server's job is loaded, and sleep that returns at once.
// The script runs with /bin/bash, as its first line says: on a Mac, the bash that macOS ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { WORK, KEPT, Refusal, refusals, summary, clear, copy, main, HERMES_HISTORY, HERMES_KEPT, hermesVolume, hermesVolumes, unlisted, schemaTables, unlistedTables } from "./rc-clear.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// The server's tables, with the columns these tests need. A child names its parent with no
// ON DELETE CASCADE, so a delete in the wrong order fails. tool_calls counts its own rows, which
// makes SQLite's own sqlite_sequence table.
const SCHEMA = `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id));
CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT NOT NULL);
CREATE TABLE secrets (id TEXT PRIMARY KEY);
CREATE TABLE service_accounts (id TEXT PRIMARY KEY);
CREATE TABLE grants (resource_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL DEFAULT '');
CREATE TABLE triggers (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
CREATE TABLE bridges (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
CREATE TABLE usage (agent_id TEXT NOT NULL, day TEXT NOT NULL);
CREATE TABLE tool_calls (seq INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL DEFAULT '');
CREATE TABLE memories (id TEXT PRIMARY KEY, scope TEXT NOT NULL, scope_id TEXT NOT NULL DEFAULT '');
CREATE TABLE chats (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE chat_members (chat_id TEXT NOT NULL REFERENCES chats(id), member_id TEXT NOT NULL);
CREATE TABLE chat_reads (chat_id TEXT NOT NULL, user_id TEXT NOT NULL);
CREATE TABLE messages (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id), body TEXT NOT NULL DEFAULT '');
CREATE TABLE tasks (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id), plan_id TEXT NOT NULL DEFAULT '');
CREATE TABLE task_progress (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, progress TEXT NOT NULL);
CREATE TABLE task_settings (task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE, key TEXT, value TEXT, PRIMARY KEY (task_id, key));
CREATE TABLE task_setting_changes (id TEXT PRIMARY KEY, task_id TEXT, key TEXT, old_value TEXT, new_value TEXT, by_type TEXT, by_id TEXT, at INTEGER);
CREATE TABLE task_cloud_switches (task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE, n INTEGER, reason TEXT, at INTEGER, PRIMARY KEY (task_id, n));
CREATE TABLE task_status_by (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, status TEXT NOT NULL, by_type TEXT NOT NULL, by_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE task_comments (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, author_type TEXT NOT NULL CHECK (author_type IN ('user','agent')), author_id TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, deleted_at INTEGER, deleted_by TEXT NOT NULL DEFAULT '');
CREATE TABLE task_answered (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, answer_id TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE task_stopped (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, status TEXT NOT NULL, summary TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', retry TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, retried_by TEXT, retried_at INTEGER);
CREATE TABLE task_details (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, description TEXT NOT NULL DEFAULT '', plan_group_id TEXT NOT NULL DEFAULT '');
CREATE TABLE plan_groups (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE plan_group_plans (plan_id TEXT PRIMARY KEY, group_id TEXT NOT NULL, chat_id TEXT NOT NULL, added_at INTEGER NOT NULL);
CREATE TABLE plan_group_namings (group_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, message_id TEXT NOT NULL, chat_id TEXT NOT NULL, suggested TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, answered_at INTEGER);
CREATE TABLE files (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id), message_id TEXT REFERENCES messages(id));
CREATE TABLE file_texts (file_id TEXT PRIMARY KEY, text TEXT NOT NULL DEFAULT '');
CREATE TABLE deliveries (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
CREATE TABLE service_requests (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL);
CREATE TABLE service_instructions (delivery_id TEXT PRIMARY KEY, service_id TEXT NOT NULL, private INTEGER NOT NULL DEFAULT 0, fresh INTEGER NOT NULL DEFAULT 0);
CREATE TABLE service_replies (delivery_id TEXT PRIMARY KEY, service_id TEXT NOT NULL, chat_id TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE approvals (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL DEFAULT '');
CREATE TABLE agent_sessions (agent_id TEXT NOT NULL, scope TEXT NOT NULL);
CREATE TABLE trigger_runs (id TEXT PRIMARY KEY, trigger_id TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '');
CREATE TABLE agent_status (message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE, service_id TEXT NOT NULL, agent_id TEXT NOT NULL, chat_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE agent_status_requests (message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, helper_id TEXT NOT NULL, request TEXT NOT NULL CHECK (request IN ('stop','background')), by_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (message_id, helper_id));
`;
const ROWS = `
INSERT INTO settings VALUES ('workspace', 'acme');
INSERT INTO users VALUES ('u_1', 'person-a@example.com'), ('u_2', 'person-b@example.com');
INSERT INTO sessions VALUES ('s_1', 'u_1');
INSERT INTO agents(id, handle) VALUES ('a_1', 'designer');
INSERT INTO secrets VALUES ('k_1');
INSERT INTO service_accounts VALUES ('sv_1');
INSERT INTO grants VALUES ('mcp_1', 'workspace', ''), ('mcp_1', 'agent', 'a_1');
INSERT INTO usage(agent_id, day) VALUES ('a_1', '2026-01-01');
INSERT INTO tool_calls(chat_id) VALUES ('c_1'), ('c_2');
INSERT INTO memories VALUES ('m_chat', 'chat', 'c_1'), ('m_team', 'team', ''), ('m_agent', 'agent', 'a_1');
INSERT INTO chats VALUES ('c_1', 'General'), ('c_2', 'A direct chat');
INSERT INTO chat_members VALUES ('c_1', 'u_1'), ('c_1', 'a_1'), ('c_2', 'u_2');
INSERT INTO chat_reads VALUES ('c_1', 'u_1');
INSERT INTO messages VALUES ('msg_1', 'c_1', 'hello'), ('msg_2', 'c_1', 'a plan'), ('msg_3', 'c_2', 'hi');
INSERT INTO tasks VALUES ('t_1', 'c_1', 'p_1');
INSERT INTO task_progress VALUES ('t_1', 'Step 17 of 43');
INSERT INTO task_settings VALUES ('t_1', 'speed', 'fast');
INSERT INTO task_setting_changes VALUES ('tc_1', 't_1', 'speed', 'slow', 'fast', 'user', 'u_1', 1);
INSERT INTO task_cloud_switches VALUES ('t_1', 1, 'stalled', 2);
INSERT INTO task_status_by VALUES ('t_1', 'cancelled', 'user', 'u_1', 3);
INSERT INTO task_comments VALUES ('tcm_1', 't_1', 'user', 'u_1', 'Use the blue palette.', 4, NULL, ''), ('tcm_2', 't_1', 'agent', 'a_1', '', 5, 6, 'u_1');
INSERT INTO task_answered VALUES ('t_1', 'tcm_1', 'working', 7);
INSERT INTO task_stopped VALUES ('t_1', 'todo', 'The checks failed three times.', 'check: 3 of 3 runs failed', 'map example-app', 8, 'u_1', 9);
INSERT INTO task_details VALUES ('t_1', 'Plan the week', 'pg_1');
INSERT INTO plan_groups VALUES ('pg_1', 'design:example-app', 'Example app', 'sv_1', 1);
INSERT INTO plan_group_plans VALUES ('p_1', 'pg_1', 'c_1', 2);
INSERT INTO plan_group_namings VALUES ('pg_1', 'u_1', 'msg_1', 'c_1', 'Example app', 'hello', 'pending', 3, NULL);
INSERT INTO files VALUES ('f_one', 'c_1', 'msg_1'), ('f_two', 'c_1', NULL);
INSERT INTO file_texts VALUES ('f_one', 'the text of an upload');
INSERT INTO deliveries VALUES ('d_1', 'c_1');
INSERT INTO service_requests VALUES ('r_1', 'c_1');
INSERT INTO service_instructions VALUES ('d_1', 'sv_1', 1, 1);
INSERT INTO service_replies VALUES ('d_1', 'sv_1', 'c_1', 'a reply for the service alone');
INSERT INTO approvals VALUES ('ap_1', 'c_1');
INSERT INTO agent_sessions VALUES ('a_1', 'c_1');
INSERT INTO trigger_runs VALUES ('tr_run_1', 'tr_gone', 'what the trigger was given');
INSERT INTO agent_status VALUES ('msg_2', 'sv_1', 'a_1', 'c_1', 7);
INSERT INTO agent_status_requests VALUES ('msg_2', 'h_1', 'stop', 'u_1', 8), ('msg_2', 'h_2', 'background', 'u_1', 9);
`;
// A kept table whose rows name a chat, for the tests of a delete that fails or reaches too far.
const USAGE = "CREATE TABLE usage (agent_id TEXT NOT NULL, day TEXT NOT NULL);";
const usageNamesAChat = (rule = "") => SCHEMA.replace(USAGE, `CREATE TABLE usage (agent_id TEXT NOT NULL, day TEXT NOT NULL, chat_id TEXT REFERENCES chats(id)${rule});`);
const NAMES_A_CHAT = "UPDATE usage SET chat_id = 'c_1';";
const WORK_LINE = "2 chats, 3 messages, 1 task and 2 files";
const KEPT_LINE = "2 people, 1 agent, 1 secret and 1 service";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rc-clear-"));
/** A database file with the server's tables and rows, changed by `more`. */
function makeDb(file, { schema = SCHEMA, more = "" } = {}) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(schema);
  db.exec(ROWS);
  db.exec(more);
  return db;
}
const count = (db, table, where = "") => db.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).get().n;
const tableNames = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
const workTables = WORK.map(([t]) => t).filter((t) => t !== "memories");

test("the fixture has every table rc-clear lists as work, and no table rc-clear does not list", () => {
  const db = makeDb(path.join(tmp(), "t.db"));
  const have = tableNames(db).filter((t) => !t.startsWith("sqlite_"));
  for (const [t] of WORK) assert.ok(have.includes(t), t);
  for (const t of have) assert.ok(WORK.some(([w]) => w === t) || KEPT.includes(t), t);
  assert.deepEqual(refusals(db), []);
  db.close();
});

test("clear deletes the work's rows, children first, keeps the rest, and drops no table", () => {
  const db = makeDb(path.join(tmp(), "t.db"));
  const tablesBefore = tableNames(db);
  assert.deepEqual(summary(db), { work: WORK_LINE, kept: KEPT_LINE });

  assert.deepEqual(clear(db), { emptied: WORK_LINE, kept: KEPT_LINE });

  for (const t of workTables) assert.equal(count(db, t), 0, t);
  assert.deepEqual(tableNames(db), tablesBefore, "every table is still there");
  assert.equal(count(db, "memories", "WHERE scope = 'chat'"), 0, "chat memories are work");
  assert.equal(count(db, "trigger_runs"), 0, "a trigger's runs are work");
  assert.equal(count(db, "memories"), 2, "the team's and an agent's memories stay");
  assert.equal(count(db, "users"), 2);
  assert.equal(count(db, "sessions"), 1, "people stay signed in");
  assert.equal(count(db, "agents"), 1);
  assert.equal(count(db, "secrets"), 1);
  assert.equal(count(db, "service_accounts"), 1);
  assert.equal(count(db, "grants"), 2);
  assert.equal(count(db, "tool_calls"), 2, "the tool log stays whole");
  assert.equal(count(db, "usage"), 1);
  assert.equal(count(db, "settings"), 1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  db.close();
});

test("clear refuses a trigger, a bridge or a chat grant, and deletes nothing", () => {
  const cases = [
    ["INSERT INTO triggers VALUES ('tr_1', 'c_1');", "1 trigger"],
    ["INSERT INTO bridges VALUES ('b_1', 'c_1'), ('b_2', 'c_2');", "2 bridges"],
    ["INSERT INTO grants VALUES ('mcp_1', 'chat', 'c_1');", "1 chat grant"],
    ["INSERT INTO triggers VALUES ('tr_1', 'c_1'); INSERT INTO grants VALUES ('mcp_1', 'chat', 'c_1');", "1 trigger and 1 chat grant"],
  ];
  for (const [more, named] of cases) {
    const db = makeDb(path.join(tmp(), "t.db"), { more });
    assert.deepEqual(refusals(db), [`Rows that rc-clear keeps point at chats: ${named}. Remove each one first.`]);
    assert.throws(() => clear(db), Refusal, named);
    assert.deepEqual(summary(db), { work: WORK_LINE, kept: KEPT_LINE }, named);
    db.close();
  }
});

test("an agent's starters are settings: a database with them is not refused, and clear keeps them", () => {
  // the server keeps each agent's starters in a table of its own (the server's starters.ts)
  const more = "CREATE TABLE agent_starters (agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE, starters TEXT NOT NULL);\nINSERT INTO agent_starters VALUES ('a_1', '[\"What can you do?\"]');";
  const db = makeDb(path.join(tmp(), "t.db"), { more });
  assert.ok(KEPT.includes("agent_starters"));
  assert.deepEqual(refusals(db), []);
  assert.deepEqual(clear(db), { emptied: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual(db.prepare("SELECT agent_id, starters FROM agent_starters").all().map((r) => ({ ...r })), [{ agent_id: "a_1", starters: '["What can you do?"]' }]);
  db.close();
});

test("clear refuses a table rc-clear does not list, and deletes nothing", () => {
  const db = makeDb(path.join(tmp(), "t.db"), { more: "CREATE TABLE example_notes (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL); CREATE TABLE example_tags (id TEXT PRIMARY KEY);" });
  assert.deepEqual(refusals(db), ["The database has a table rc-clear does not list: example_notes, example_tags. Add each one to rc-clear.mjs first, as work or as kept."]);
  assert.throws(() => clear(db), Refusal);
  assert.equal(count(db, "messages"), 3);
  db.close();

  const other = new DatabaseSync(path.join(tmp(), "other.db"));
  other.exec("CREATE TABLE notes (id TEXT PRIMARY KEY);");
  assert.match(refusals(other)[0], /no chats table/, "not the server's database");
  other.close();
});

test("a table the server has not made yet is no problem", () => {
  const schema = SCHEMA.split("\n")
    .filter((l) => !/CREATE TABLE (file_texts|service_requests|service_instructions|service_replies|service_accounts|bridges|agent_status|agent_status_requests) /.test(l))
    .join("\n");
  const db = new DatabaseSync(path.join(tmp(), "t.db"));
  db.exec(schema);
  db.exec("INSERT INTO chats VALUES ('c_1', 'General'); INSERT INTO messages VALUES ('msg_1', 'c_1', 'hello'); INSERT INTO users VALUES ('u_1', 'person-a@example.com');");
  assert.deepEqual(refusals(db), []);
  assert.deepEqual(clear(db), { emptied: "1 chat, 1 message, 0 tasks and 0 files", kept: "1 person, 0 agents, 0 secrets and 0 services" });
  assert.equal(count(db, "chats"), 0);
  db.close();
});

test("a failure inside the transaction undoes every delete", () => {
  assert.notEqual(usageNamesAChat(), SCHEMA);
  // A kept row names a chat, so the chat cannot be deleted.
  const blocks = makeDb(path.join(tmp(), "t.db"), { schema: usageNamesAChat(), more: NAMES_A_CHAT });
  assert.throws(
    () => clear(blocks),
    (e) => !(e instanceof Refusal) && /FOREIGN KEY/i.test(e.message),
  );
  assert.deepEqual(summary(blocks), { work: WORK_LINE, kept: KEPT_LINE });
  assert.equal(count(blocks, "file_texts"), 1, "the first delete is undone too");
  assert.equal(count(blocks, "memories"), 3);
  blocks.close();

  // A kept row goes when its chat goes: the transaction notices, and undoes itself.
  const cascades = makeDb(path.join(tmp(), "t.db"), { schema: usageNamesAChat(" ON DELETE CASCADE"), more: NAMES_A_CHAT });
  assert.throws(() => clear(cascades), /deleting the work also changed usage, which rc-clear keeps/);
  assert.deepEqual(summary(cascades), { work: WORK_LINE, kept: KEPT_LINE });
  assert.equal(count(cascades, "usage"), 1);
  cascades.close();
});

test("copy writes a whole copy that holds the rows, and never writes over a file", () => {
  const dir = tmp();
  const db = makeDb(path.join(dir, "t.db"));
  const to = path.join(dir, "copy.db");
  const bytes = copy(db, to);
  assert.equal(bytes, fs.statSync(to).size);
  const made = new DatabaseSync(to, { readOnly: true });
  assert.deepEqual(summary(made), { work: WORK_LINE, kept: KEPT_LINE });
  made.close();
  assert.throws(() => copy(db, to), /is already there/);
  db.close();
});

test("the command line: check reads only, and the exit code says what happened", () => {
  const dir = tmp();
  const file = path.join(dir, "t.db");
  makeDb(file).close();
  const run = (...args) => {
    const out = [];
    const err = [];
    return { code: main(args, (l) => out.push(l), (l) => err.push(l)), out: out.join("\n"), err: err.join("\n") };
  };
  assert.deepEqual(run("check", file), { code: 0, out: `work ${WORK_LINE}\nkept ${KEPT_LINE}`, err: "" });
  assert.deepEqual(run("clear", file), { code: 0, out: `emptied ${WORK_LINE}\nkept ${KEPT_LINE}`, err: "" });
  assert.equal(run("check", file).out, `work 0 chats, 0 messages, 0 tasks and 0 files\nkept ${KEPT_LINE}`);

  const again = new DatabaseSync(file);
  again.exec("INSERT INTO chats VALUES ('c_9', 'General'); INSERT INTO triggers VALUES ('tr_1', 'c_9');");
  again.close();
  for (const cmd of ["check", "clear"]) {
    const refused = run(cmd, file);
    assert.equal(refused.code, 3, cmd);
    assert.match(refused.out, /^Rows that rc-clear keeps point at chats: 1 trigger\. Remove each one first\.$/, cmd);
  }

  const missing = run("clear", path.join(dir, "none.db"));
  assert.equal(missing.code, 1);
  assert.match(missing.err, /no database at/);
  assert.ok(!fs.existsSync(path.join(dir, "none.db")), "a missing database is never made");
  assert.equal(run("copy", file).code, 2, "copy needs a place for the copy");
  assert.equal(run("empty", file).code, 2);
});

// rc-snapshot copies the whole database, so it refuses only a database rc-clear does not know: not the
// server's, or with a table neither list names. A trigger that points at a chat is no reason to refuse.
test("the command line: tables refuses only an unknown database or table, and reads only", () => {
  const dir = tmp();
  const file = path.join(dir, "t.db");
  makeDb(file, { more: "INSERT INTO triggers VALUES ('tr_1', 'c_1');" }).close();
  const run = (...args) => {
    const out = [];
    const err = [];
    return { code: main(args, (l) => out.push(l), (l) => err.push(l)), out: out.join("\n"), err: err.join("\n") };
  };
  assert.equal(run("check", file).code, 3, "rc-clear refuses the trigger");
  assert.deepEqual(run("tables", file), { code: 0, out: `work ${WORK_LINE}\nkept ${KEPT_LINE}`, err: "" });

  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE example_notes (id TEXT PRIMARY KEY);");
  db.close();
  const unknown = run("tables", file);
  assert.equal(unknown.code, 3);
  assert.equal(unknown.out, "The database has a table rc-clear does not list: example_notes. Add each one to rc-clear.mjs first, as work or as kept.");

  const other = path.join(dir, "other.db");
  const o = new DatabaseSync(other);
  o.exec("CREATE TABLE notes (id TEXT PRIMARY KEY);");
  o.close();
  assert.match(run("tables", other).out, /no chats table/);
  assert.equal(run("tables", path.join(dir, "none.db")).code, 1);
  assert.ok(!fs.existsSync(path.join(dir, "none.db")), "a missing database is never made");
});

// ---- rc-clear.sh ----

function script(dir, name, body) {
  fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
  fs.chmodSync(path.join(dir, name), 0o755);
}
const DAY = 24 * 60 * 60 * 1000;
/** A folder's names, sorted. Empty when the folder is missing or is not a folder. */
const ls = (d) => (fs.existsSync(d) && fs.statSync(d).isDirectory() ? fs.readdirSync(d).sort() : []);

/** A server folder with work in it, one program with a state folder, both jobs loaded, and the stand-ins. With `agents`, the agents' folders too. */
function setup({ more = "", schema = SCHEMA, programs, agents = false } = {}) {
  const dir = tmp();
  const base = path.join(dir, "base");
  const data = path.join(base, "data");
  const state = path.join(dir, "program", "state");
  const copies = path.join(base, "copies");
  const loaded = path.join(dir, "loaded");
  for (const d of [path.join(data, "files"), path.join(base, "daemons"), copies, state, loaded]) fs.mkdirSync(d, { recursive: true });
  makeDb(path.join(data, "circlechat.db"), { schema, more }).close();
  for (const f of ["f_one", "f_two", "notes.txt"]) fs.writeFileSync(path.join(data, "files", f), `${f}\n`);
  for (const f of ["state.db", "state.db-wal"]) fs.writeFileSync(path.join(state, f), `${f}\n`);
  // the program's Kev label folder, the fifth field of its entry: rc-clear leaves it alone
  const labels = path.join(dir, "program", "kev-labels");
  fs.mkdirSync(labels, { recursive: true });
  fs.writeFileSync(path.join(labels, "labels.jsonl"), '{"label":"example"}\n');
  if (agents) {
    // a_1: a Watch view, a working folder with a draft and a folder in it, and the engine's settings
    const a1 = path.join(data, "agents", "a_1");
    fs.mkdirSync(path.join(a1, "home", "work", "drafts"), { recursive: true });
    fs.mkdirSync(path.join(a1, "home", ".hermes"), { recursive: true });
    fs.writeFileSync(path.join(a1, "session.log.jsonl"), '{"kind":"lifecycle","text":"example-program: interview 1, exchange 3, try 1: passed"}\n');
    fs.writeFileSync(path.join(a1, "home", "work", "draft.md"), "a draft\n");
    fs.writeFileSync(path.join(a1, "home", "work", "drafts", "two.md"), "another\n");
    fs.writeFileSync(path.join(a1, "home", ".hermes", "config.yaml"), "model: local\n");
    // a_2: a Watch view only
    fs.mkdirSync(path.join(data, "agents", "a_2"), { recursive: true });
    fs.writeFileSync(path.join(data, "agents", "a_2", "session.log.jsonl"), '{"kind":"lifecycle","text":"started"}\n');
    // a_3: a Watch view and a working folder that are links to somewhere else, never followed
    const elsewhere = path.join(dir, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "keep.txt"), "not the server's\n");
    fs.mkdirSync(path.join(data, "agents", "a_3", "home"), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(data, "agents", "a_3", "home", "work"));
    fs.symlinkSync(path.join(elsewhere, "keep.txt"), path.join(data, "agents", "a_3", "session.log.jsonl"));
  }
  for (const job of ["test.rc-clear", "test.program"]) {
    fs.writeFileSync(path.join(base, "daemons", `${job}.plist`), "<plist/>\n");
    fs.writeFileSync(path.join(loaded, job), "");
  }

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
      `    [ "\${2#system/}" = "\${FAKE_WONT_STOP:-}" ] || rm -f "${loaded}/\${2#system/}" ;;`,
      "  bootstrap)",
      '    job="$(basename "$3" .plist)"',
      `    echo "bootstrap $job" >> "${calls}"`,
      '    [ "$job" != "${FAKE_WONT_START:-}" ] || exit 5',
      `    touch "${loaded}/$job" ;;`,
      "esac",
    ].join("\n"),
  );
  script(bin, "curl", [`[ -e "${loaded}/test.rc-clear" ] || exit 7`, '[ -z "${FAKE_UNHEALTHY:-}" ] || exit 7', "echo ok"].join("\n"));
  script(bin, "sleep", "exit 0");

  const me = os.userInfo().username;
  const run = (extra = {}) => {
    const r = spawnSync("/bin/bash", [path.join(here, "rc-clear.sh")], {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RC_CLEAR_TEST: "1",
        RC_CLEAR_BASE: base,
        RC_CLEAR_NODE: process.execPath,
        RC_CLEAR_TOOL: path.join(here, "rc-clear.mjs"),
        RC_CLEAR_PROGRAMS: programs ?? `example-program:test.program:${me}:${state}:${labels}`,
        ...extra,
      },
      encoding: "utf8",
    });
    const db = new DatabaseSync(path.join(data, "circlechat.db"), { readOnly: true });
    const now = summary(db);
    db.close();
    return {
      r,
      out: r.stdout + r.stderr,
      now,
      calls: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n") : [],
      copies: ls(copies),
      stored: ls(path.join(data, "files")),
      state: ls(state),
      dataFolder: ls(data).filter((f) => !f.startsWith("circlechat.db")),
      loaded: ls(loaded),
      log: fs.existsSync(path.join(base, "rc-clear.log")) ? fs.readFileSync(path.join(base, "rc-clear.log"), "utf8") : "",
    };
  };
  return { run, base, data, state, labels, copies, dir };
}
const UNTOUCHED = { stored: ["f_one", "f_two", "notes.txt"], state: ["state.db", "state.db-wal"] };
const STOPPED_AND_STARTED = ["bootout test.program", "bootout test.rc-clear", "bootstrap test.rc-clear", "bootstrap test.program"];

test("rc-clear stops the program then the server, copies aside, empties the work, and starts both, in one summary line", () => {
  const s = setup();
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.equal(r.out.trim().split("\n").length, 1, "one line");
  assert.deepEqual(r.calls, STOPPED_AND_STARTED);
  assert.deepEqual(r.loaded, ["test.program", "test.rc-clear"]);
  assert.deepEqual(r.now, { work: "0 chats, 0 messages, 0 tasks and 0 files", kept: KEPT_LINE });

  assert.equal(r.copies.length, 1);
  assert.match(r.copies[0], /^rc-work-\d{8}-\d{6}$/);
  const copyDir = path.join(s.copies, r.copies[0]);
  assert.equal(r.out.trim(), `rc-clear: emptied ${WORK_LINE}; kept ${KEPT_LINE}. The server answers ok; started example-program. The copy is ${copyDir}.`);
  assert.equal(fs.statSync(copyDir).mode & 0o077, 0, "only its owner opens the copy");

  // the copy holds what was removed
  const saved = new DatabaseSync(path.join(copyDir, "circlechat.db"), { readOnly: true });
  assert.deepEqual(summary(saved), { work: WORK_LINE, kept: KEPT_LINE });
  saved.close();
  assert.deepEqual(fs.readdirSync(path.join(copyDir, "files")).sort(), UNTOUCHED.stored);
  assert.equal(fs.readFileSync(path.join(copyDir, "files", "f_one"), "utf8"), "f_one\n");
  assert.deepEqual(fs.readdirSync(path.join(copyDir, "state-example-program")).sort(), UNTOUCHED.state);

  // the stored files are gone and their folder stays; the program's state is cleared
  assert.deepEqual(r.stored, ["notes.txt"], "only the server's stored files go");
  assert.deepEqual(r.state, []);
  assert.deepEqual(r.dataFolder, ["files"], "no working copy is left in the data folder");
  assert.deepEqual(ls(s.labels), ["labels.jsonl"], "the program's Kev labels stay");
  assert.ok(!fs.existsSync(path.join(s.base, ".rc-clear.lock")), "the lock is gone");
  assert.match(r.log, /copied the database \(\d+ bytes\), 3 stored files/);
});

test("rc-clear empties each agent's Watch view and working folder, copied aside first; the rest of an agent's folder stays, and a link is never followed", () => {
  const s = setup({ agents: true });
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  const copyDir = path.join(s.copies, r.copies[0]);
  assert.equal(r.out.trim(), `rc-clear: emptied ${WORK_LINE}, and the Watch view and working folder of 2 agents; kept ${KEPT_LINE}. The server answers ok; started example-program. The copy is ${copyDir}.`);
  assert.match(r.log, /copied the database \(\d+ bytes\), 3 stored files, 4 files of 2 agents' Watch views and working folders, and the programs' state/);

  // the copy holds each Watch view and working folder, and nothing else of the agents' folders
  const a1 = path.join(s.data, "agents", "a_1");
  const saved = path.join(copyDir, "agents", "a_1");
  assert.match(fs.readFileSync(path.join(saved, "session.log.jsonl"), "utf8"), /exchange 3, try 1: passed/);
  assert.equal(fs.readFileSync(path.join(saved, "home", "work", "draft.md"), "utf8"), "a draft\n");
  assert.equal(fs.readFileSync(path.join(saved, "home", "work", "drafts", "two.md"), "utf8"), "another\n");
  assert.ok(!fs.existsSync(path.join(saved, "home", ".hermes")), "the engine's settings aren't work");
  assert.ok(fs.existsSync(path.join(copyDir, "agents", "a_2", "session.log.jsonl")));
  assert.ok(!fs.existsSync(path.join(copyDir, "agents", "a_3")), "a link isn't copied");

  // the Watch views are gone, so the server starts each one afresh; the working folders stay, empty
  assert.ok(!fs.existsSync(path.join(a1, "session.log.jsonl")));
  assert.ok(!fs.existsSync(path.join(s.data, "agents", "a_2", "session.log.jsonl")));
  assert.deepEqual(ls(path.join(a1, "home", "work")), []);
  assert.equal(fs.readFileSync(path.join(a1, "home", ".hermes", "config.yaml"), "utf8"), "model: local\n", "the engine's settings stay");
  // the links stay, and so does what they point at
  assert.ok(fs.lstatSync(path.join(s.data, "agents", "a_3", "session.log.jsonl")).isSymbolicLink());
  assert.ok(fs.lstatSync(path.join(s.data, "agents", "a_3", "home", "work")).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(s.dir, "elsewhere", "keep.txt"), "utf8"), "not the server's\n");
});

test("a failure before the delete leaves every Watch view and working folder as it was", () => {
  const s = setup({ agents: true });
  const r = s.run({ FAKE_UNHEALTHY: "1", FAKE_WONT_STOP: "test.rc-clear" });
  assert.notEqual(r.r.status, 0);
  assert.match(r.out, /No work was deleted/);
  assert.ok(fs.existsSync(path.join(s.data, "agents", "a_1", "session.log.jsonl")));
  assert.equal(fs.readFileSync(path.join(s.data, "agents", "a_1", "home", "work", "draft.md"), "utf8"), "a draft\n");
});

test("rc-clear deletes its copies older than 7 days, and no other folder", () => {
  const s = setup();
  const aged = (name, days) => {
    const d = path.join(s.copies, name);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, "circlechat.db"), "old\n");
    const then = new Date(Date.now() - days * DAY);
    fs.utimesSync(d, then, then);
  };
  aged("rc-work-20200101-000000", 8);
  aged("rc-work-20200102-000000", 30);
  aged("rc-work-20200103-000000", 6);
  aged("rc-work-notes", 30);
  aged("other-folder", 30);
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.match(r.out, /The copy is \S+\. Copies older than 7 days deleted: 2\.\n$/);
  assert.equal(r.copies.length, 4);
  assert.deepEqual(r.copies.filter((c) => !/^rc-work-\d{8}-\d{6}$/.test(c) || c.startsWith("rc-work-2020")), ["other-folder", "rc-work-20200103-000000", "rc-work-notes"]);
});

test("rc-clear refuses before it stops anything, when a kept row points at a chat or a table is not listed", () => {
  const pointed = setup({ more: "INSERT INTO triggers VALUES ('tr_1', 'c_1');" }).run();
  assert.equal(pointed.r.status, 1, pointed.out + pointed.log);
  assert.equal(pointed.out, "rc-clear: REFUSED. Rows that rc-clear keeps point at chats: 1 trigger. Remove each one first. Nothing changed.\n");
  assert.deepEqual(pointed.calls, [], "nothing is stopped");
  assert.deepEqual(pointed.copies, []);
  assert.deepEqual(pointed.now, { work: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual({ stored: pointed.stored, state: pointed.state }, UNTOUCHED);

  const unknown = setup({ more: "CREATE TABLE example_notes (id TEXT PRIMARY KEY);" }).run();
  assert.equal(unknown.r.status, 1);
  assert.match(unknown.out, /^rc-clear: REFUSED\. The database has a table rc-clear does not list: example_notes\. .* Nothing changed\.\n$/);
  assert.deepEqual(unknown.calls, []);
});

test("a failure after the stop deletes no work, and starts the server and the program again", () => {
  const AGAIN = "No work was deleted; the server and the programs were started again\\. Log: \\S+\\n$";

  // the program does not stop
  const stuck = setup().run({ FAKE_WONT_STOP: "test.program" });
  assert.equal(stuck.r.status, 1, stuck.out + stuck.log);
  assert.match(stuck.out, new RegExp(`^rc-clear: FAILED at stop: example-program did not stop within 3s\\. ${AGAIN}`));
  assert.deepEqual(stuck.calls, ["bootout test.program"], "the server is never stopped");
  assert.deepEqual(stuck.loaded, ["test.program", "test.rc-clear"]);
  assert.deepEqual(stuck.now, { work: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual(stuck.copies, []);

  // the copy cannot be made: the copies folder is a file
  const s = setup();
  fs.rmSync(s.copies, { recursive: true });
  fs.writeFileSync(s.copies, "not a folder\n");
  const r = s.run();
  assert.equal(r.r.status, 1, r.out + r.log);
  assert.match(r.out, new RegExp(`^rc-clear: FAILED at copy: could not make \\S+\\. ${AGAIN}`));
  assert.deepEqual(r.calls, STOPPED_AND_STARTED);
  assert.deepEqual(r.loaded, ["test.program", "test.rc-clear"]);
  assert.deepEqual(r.now, { work: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual({ stored: r.stored, state: r.state }, UNTOUCHED);

  // the delete fails inside its transaction: a kept row names a chat
  const undone = setup({ schema: usageNamesAChat(), more: NAMES_A_CHAT }).run();
  assert.equal(undone.r.status, 1, undone.out + undone.log);
  assert.match(undone.out, new RegExp(`^rc-clear: FAILED at delete: the delete failed and was undone \\(the log says why\\)\\. ${AGAIN}`));
  assert.match(undone.log, /FOREIGN KEY/i, "the reason is in the log");
  assert.deepEqual(undone.calls, STOPPED_AND_STARTED);
  assert.deepEqual(undone.now, { work: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual(undone.copies, [], "the copy of a run that deleted nothing is removed");
  assert.deepEqual({ stored: undone.stored, state: undone.state }, UNTOUCHED);
  assert.deepEqual(undone.dataFolder, ["files"]);
});

test("a restart that fails is reported: after the delete with the copy's path, before it with exit 3", () => {
  const s = setup();
  const after = s.run({ FAKE_UNHEALTHY: "1" });
  assert.equal(after.r.status, 1, after.out + after.log);
  assert.equal(after.copies.length, 1);
  assert.match(after.out, new RegExp(`^rc-clear: emptied ${WORK_LINE}; kept ${KEPT_LINE}\\. FAILED after the delete: /healthz did not answer ok within 4s\\. Log: \\S+ The copy is ${path.join(s.copies, after.copies[0])}\\.\\n$`));
  assert.deepEqual(after.calls, ["bootout test.program", "bootout test.rc-clear", "bootstrap test.rc-clear"], "the program waits for the server");
  assert.deepEqual(after.now.work, "0 chats, 0 messages, 0 tasks and 0 files");

  const before = setup().run({ FAKE_WONT_STOP: "test.program", FAKE_UNHEALTHY: "1" });
  assert.equal(before.r.status, 3, before.out + before.log);
  assert.match(before.out, /^rc-clear: FAILED at stop: example-program did not stop within 3s\. No work was deleted, and the restart failed too \(\/healthz did not answer ok within 4s\)\. Log: \S+\n$/);
  assert.deepEqual(before.now, { work: WORK_LINE, kept: KEPT_LINE });
});

test("rc-clear with no program, and with a program that keeps no state", () => {
  const alone = setup({ programs: "" }).run();
  assert.equal(alone.r.status, 0, alone.out + alone.log);
  assert.match(alone.out, /kept 2 people, 1 agent, 1 secret and 1 service\. The server answers ok\. The copy is /);
  assert.deepEqual(alone.calls, ["bootout test.rc-clear", "bootstrap test.rc-clear"]);
  assert.deepEqual(alone.state, UNTOUCHED.state, "a program rc-clear does not know keeps its state");

  const s = setup({ programs: `example-program:test.program:${os.userInfo().username}:` });
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  assert.deepEqual(r.calls, STOPPED_AND_STARTED);
  assert.deepEqual(r.state, UNTOUCHED.state);
  assert.deepEqual(fs.readdirSync(path.join(s.copies, r.copies[0])).sort(), ["circlechat.db", "files"]);
});

test("rc-clear checks its setup first, refuses a second run at once, waits for rc-deploy, and needs sudo", () => {
  const s = setup();
  fs.rmSync(path.join(s.base, "daemons", "test.program.plist"));
  const noJob = s.run();
  assert.equal(noJob.r.status, 1);
  assert.match(noJob.out, /^rc-clear: FAILED at start: example-program has no \S+test\.program\.plist\. Nothing changed\./);
  assert.deepEqual(noJob.calls, []);

  const t = setup();
  fs.rmSync(t.state, { recursive: true });
  const noState = t.run();
  assert.equal(noState.r.status, 1);
  assert.match(noState.out, /FAILED at start: example-program's state folder \S+ is missing, is a link, or does not belong to \S+\. Nothing changed\./);
  assert.deepEqual(noState.calls, []);

  const u = setup();
  fs.mkdirSync(path.join(u.base, ".rc-clear.lock"));
  const locked = u.run();
  assert.equal(locked.r.status, 1);
  assert.match(locked.out, /another rc-clear is running/);
  assert.deepEqual(locked.calls, []);
  assert.ok(fs.existsSync(path.join(u.base, ".rc-clear.lock")), "another run's lock stays");

  const v = setup();
  fs.mkdirSync(path.join(v.base, ".rc-deploy.lock"));
  const deploying = v.run();
  assert.equal(deploying.r.status, 1);
  assert.equal(deploying.out, "rc-clear: rc-deploy is running. Nothing changed.\n");
  assert.deepEqual(deploying.now, { work: WORK_LINE, kept: KEPT_LINE });

  const w = setup();
  fs.mkdirSync(path.join(w.base, ".rc-snapshot.lock"));
  const snapshotting = w.run();
  assert.equal(snapshotting.r.status, 1);
  assert.equal(snapshotting.out, "rc-clear: rc-snapshot is running. Nothing changed.\n");
  assert.deepEqual(snapshotting.calls, []);
  assert.deepEqual(snapshotting.now, { work: WORK_LINE, kept: KEPT_LINE });

  if (process.getuid() !== 0) {
    // The cluster's own server's values filled in, as render.mjs fills them: then only sudo is missing.
    const filled = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rc-clear-filled-")), "rc-clear.sh");
    fs.writeFileSync(filled, fs.readFileSync(path.join(here, "rc-clear.sh"), "utf8").replace('"@SITE_KIND@"', '"internal"').replace('"@SEALED@"', '"0"').replace('"@ARCHIVE_ONLY@"', '"0"'));
    const plain = spawnSync("/bin/bash", [filled], { env: { ...process.env, RC_CLEAR_TEST: "" }, encoding: "utf8" });
    assert.equal(plain.status, 2);
    assert.match(plain.stdout, /run it with sudo/);
  }
});

// ---- Never on a client's, sealed or archive-only server ----
// rc-clear deletes work. A client's server, a sealed one and one set to archive only keep every piece of
// work, archived, never deleted, so rc-clear refuses there at its very start, before it reads, stops or
// copies anything. render.mjs doesn't render it for such a server (clearServer), and install.sh removes
// an earlier copy; this refusal holds even for a copy left behind.

test("rc-clear refuses on a client's server, a sealed one, one set to archive only, and with its values unfilled, before anything", () => {
  const cases = [
    [{ RC_CLEAR_SITE_KIND: "client" }, "kind client, sealed 0, archive only 0"],
    [{ RC_CLEAR_SEALED: "1" }, "kind internal, sealed 1, archive only 0"],
    [{ RC_CLEAR_SITE_KIND: "demo", RC_CLEAR_SEALED: "1" }, "kind demo, sealed 1, archive only 0"],
    [{ RC_CLEAR_ARCHIVE_ONLY: "1" }, "kind internal, sealed 0, archive only 1"],
    [{ RC_CLEAR_SITE_KIND: "other" }, "kind other, sealed 0, archive only 0"],
  ];
  for (const [extra, said] of cases) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "rc-clear-refuse-"));
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "rc-clear-refuse-bin-"));
    const calls = path.join(base, "calls");
    // Any command it ran would leave a line here.
    for (const c of ["launchctl", "curl", "sudo", "docker", "node", "cp", "rm", "mkdir"]) script(bin, c, `echo "${c}" >> "${calls}"`);
    const r = spawnSync("/bin/bash", [path.join(here, "rc-clear.sh")], {
      env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, RC_CLEAR_TEST: "1", RC_CLEAR_BASE: base, RC_CLEAR_NODE: process.execPath, RC_CLEAR_TOOL: path.join(here, "rc-clear.mjs"), ...extra },
      encoding: "utf8",
    });
    assert.equal(r.status, 2, JSON.stringify(extra));
    assert.equal(r.stdout, `rc-clear: REFUSED. This server's work is never deleted, only archived: rc-clear runs only on the cluster's own server or a demo's, never sealed or archive-only (this one: ${said}). Nothing changed.\n`);
    assert.deepEqual(fs.readdirSync(base), [], "nothing ran and nothing was written");
  }
  // The template itself, with its values unfilled, as root would find a copy that render.mjs never filled.
  const raw = spawnSync("/bin/bash", [path.join(here, "rc-clear.sh")], { env: { ...process.env, RC_CLEAR_TEST: "" }, encoding: "utf8" });
  assert.equal(raw.status, 2);
  assert.match(raw.stdout, /^rc-clear: REFUSED\. .*kind @SITE_KIND@, sealed @SEALED@, archive only @ARCHIVE_ONLY@\)\. Nothing changed\.$/m);
});

// ---- Hermes history ----
// Each Hermes agent's home is in a Docker volume. rc-clear empties its history with the engine
// stopped, and leaves its settings, skills, memories and runtime files. A stand-in docker maps a
// volume to a folder and runs each container's script on it.

test("the Hermes lists: history and kept never overlap, and state.db goes with its -wal and -shm", () => {
  for (const h of HERMES_HISTORY) assert.ok(!HERMES_KEPT.includes(h), h);
  for (const f of ["state.db", "state.db-wal", "state.db-shm"]) assert.ok(HERMES_HISTORY.includes(f), f);
  for (const k of [".env", "config.yaml", "SOUL.md", "skills", "memories", "state", ".curator_backups"]) assert.ok(HERMES_KEPT.includes(k), k);
  assert.deepEqual(unlisted([".env", "state.db", "sessions", "runtime", "gateway.pid", "gateway_state.json", "recordings", ""]), ["recordings"]);
  assert.equal(hermesVolume("a_Xy7Example_1"), "cc-axy7example1-hermes");
});

test("the Hermes volumes: each agent that runs Hermes in a Docker sandbox, archived ones too; none on a server without the columns", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT, engine TEXT, sandbox TEXT, archived INTEGER NOT NULL DEFAULT 0)");
  db.exec("INSERT INTO agents VALUES ('a_2', 'writer', 'hermes', 'docker', 0), ('a_1', 'old', 'hermes', 'docker', 1), ('a_3', 'local', 'hermes', 'local', 0), ('a_4', 'coder', 'codex', 'docker', 0)");
  assert.deepEqual(hermesVolumes(db), ["cc-a1-hermes", "cc-a2-hermes"]);
  const old = new DatabaseSync(":memory:");
  old.exec("CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT)");
  assert.deepEqual(hermesVolumes(old), []);
});

const HERMES_SCHEMA = SCHEMA.replace("CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT NOT NULL);", "CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT NOT NULL, engine TEXT NOT NULL DEFAULT 'hermes', sandbox TEXT NOT NULL DEFAULT 'docker');");
/** setup() with a Hermes agent: its volume as a folder, and a stand-in docker that runs each container's script on it. */
function hermesSetup() {
  const s = setup({ schema: HERMES_SCHEMA });
  const vols = path.join(s.dir, "volumes");
  const home = path.join(vols, "cc-a1-hermes", "home");
  const files = {
    "state.db": "sessions", "state.db-wal": "wal", "sessions/s1.json": "{}", "logs/agent.log": "a turn",
    "runtime/active_sessions.json": "[]", "runtime/other.json": "{}", "cron/output/run.txt": "ran",
    "config.yaml": "model: local", ".env": "OPENAI_API_KEY=none", "SOUL.md": "persona", "skills/mine/SKILL.md": "# mine",
    "memories/.keep": "", "state/gateway.heartbeat": "1", "gateway.pid": "42", "recordings/r.txt": "unknown",
  };
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
    fs.writeFileSync(path.join(home, f), text);
  }
  const bin = path.join(s.dir, "docker-bin");
  fs.mkdirSync(bin);
  const calls = path.join(s.dir, "docker.log");
  const running = path.join(s.dir, "running");
  fs.writeFileSync(path.join(bin, "docker"), [
    "#!/usr/bin/env bash",
    'case "$1" in',
    "  version) exit 0 ;;",
    `  volume) [ "$2" = inspect ] && [ -d "${vols}/$3" ]; exit ;;`,
    `  ps) [ -f "${running}" ] && cat "${running}"; exit 0 ;;`,
    "  run)",
    '    shift; mount=""; script=""; args=()',
    '    while [ $# -gt 0 ]; do case "$1" in -v) mount="$2"; shift 2 ;; -c) script="$2"; shift 2; args=("$@"); break ;; --entrypoint|--user|--network) shift 2 ;; *) shift ;; esac; done',
    `    echo "run $mount" >> "${calls}"`,
    `    dir="${vols}/\${mount%%:*}"`,
    '    script="${script//\\/v\\//$dir/}"',
    '    exec /bin/sh -c "$script" "${args[@]}" ;;',
    "esac",
  ].join("\n"));
  fs.chmodSync(path.join(bin, "docker"), 0o755);
  const run = (extra = {}) => s.run({ RC_CLEAR_DOCKER: path.join(bin, "docker"), ...extra });
  return { ...s, run, home, calls, running };
}
const exists = (home, f) => fs.existsSync(path.join(home, f));

test("rc-clear empties each Hermes agent's history, copied aside first, with the engine stopped; its settings, skills, memories and runtime files stay", () => {
  const s = hermesSetup();
  const r = s.run();
  assert.equal(r.r.status, 0, r.out + r.log);
  const copyDir = path.join(s.copies, r.copies[0]);
  assert.equal(r.out.trim(), `rc-clear: emptied ${WORK_LINE}, and the Hermes history of 1 agent; kept ${KEPT_LINE}. The server answers ok; started example-program. The copy is ${copyDir}.`);
  // the copy: exactly the history
  const listed = spawnSync("tar", ["-tf", path.join(copyDir, "hermes-cc-a1-hermes.tar")], { encoding: "utf8" }).stdout.split("\n").filter((l) => l && !l.endsWith("/")).sort();
  assert.deepEqual(listed, ["cron/output/run.txt", "logs/agent.log", "runtime/active_sessions.json", "sessions/s1.json", "state.db", "state.db-wal"]);
  // the history is gone, its folders stay, empty
  for (const f of ["state.db", "state.db-wal", "runtime/active_sessions.json"]) assert.ok(!exists(s.home, f), f);
  for (const d of ["sessions", "logs", "cron"]) assert.deepEqual(ls(path.join(s.home, d)), [], d);
  // the rest stays
  for (const f of ["config.yaml", ".env", "SOUL.md", "skills/mine/SKILL.md", "memories/.keep", "state/gateway.heartbeat", "gateway.pid", "runtime/other.json", "recordings/r.txt"]) assert.ok(exists(s.home, f), f);
  assert.match(r.log, /cc-a1-hermes holds recordings which rc-clear neither empties nor lists as kept: left as it is/);
  assert.match(r.log, /copied the Hermes history of 1 agents to \S+, as hermes-<volume>\.tar/);
  // the reads mount the volume read-only; only the clear mounts it to write
  const mounts = fs.readFileSync(s.calls, "utf8").trim().split("\n");
  assert.ok(mounts.slice(0, -1).every((m) => m === "run cc-a1-hermes:/v:ro"), mounts.join("\n"));
  assert.equal(mounts.at(-1), "run cc-a1-hermes:/v");
});

test("an engine that still runs after the stop: no Hermes history and no row is touched, and the server starts again", () => {
  const s = hermesSetup();
  fs.writeFileSync(s.running, "c0ffee\n");
  const r = s.run();
  assert.notEqual(r.r.status, 0);
  assert.match(r.out, /FAILED at stop: an agent's engine still runs after 3s\. No work was deleted/);
  assert.ok(exists(s.home, "state.db") && exists(s.home, "sessions/s1.json"));
  assert.deepEqual(r.now, { work: WORK_LINE, kept: KEPT_LINE });
  assert.deepEqual(r.loaded, ["test.program", "test.rc-clear"], "started again");
});

// sudo rc-clear refused "The database has a table rc-clear does not list: task_progress." after the
// server added a task's progress line. task_progress is work, and the schema check below catches the
// next such table in the kit's CI, before a deploy.
test("a task's progress line is work: cleared with its task, before the task", () => {
  assert.ok(WORK.findIndex(([t]) => t === "task_progress") < WORK.findIndex(([t]) => t === "tasks"), "children first");
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_progress"), 1);
  clear(db);
  assert.equal(count(db, "task_progress"), 0);
  db.close();
});

// rc-deploy warned "723940a creates tables rc-clear.mjs doesn't list (agent_status, agent_status_requests)",
// so sudo rc-clear refused the database. An agent's status message and the Stop and Background requests
// people made on it belong to the message, so they are work: cleared before the messages, and the
// people and agents stay. The server makes both tables on first use, so a database may have neither.
test("agents' status messages and people's Stop and Background requests are work: cleared before the messages", () => {
  const messages = WORK.findIndex(([t]) => t === "messages");
  for (const t of ["agent_status_requests", "agent_status"]) {
    const i = WORK.findIndex(([w]) => w === t);
    assert.ok(i >= 0 && i < messages, `${t} is work, before messages`);
    assert.ok(!KEPT.includes(t), `${t} is not kept`);
  }
  assert.deepEqual(unlistedTables(["messages", "agent_status", "agent_status_requests"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "agent_status"), 1);
  assert.equal(count(db, "agent_status_requests"), 2);
  assert.deepEqual(clear(db), { emptied: WORK_LINE, kept: KEPT_LINE });
  assert.equal(count(db, "agent_status"), 0);
  assert.equal(count(db, "agent_status_requests"), 0);
  assert.equal(count(db, "messages"), 0);
  assert.equal(count(db, "users"), 2, "the person who asked stays");
  assert.equal(count(db, "agents"), 1, "the agent stays");
  assert.equal(count(db, "service_accounts"), 1, "the service stays");
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  db.close();
});

// The server keeps each task's settings, their changes and the task's moves to a cloud model in
// three tables of its own. Each goes with its task.
test("a task's settings, their changes and its cloud switches are work: cleared before the task", () => {
  const tasks = WORK.findIndex(([t]) => t === "tasks");
  for (const t of ["task_settings", "task_setting_changes", "task_cloud_switches"]) {
    const i = WORK.findIndex(([w]) => w === t);
    assert.ok(i >= 0 && i < tasks, `${t} is work, before tasks`);
  }
  assert.deepEqual(unlistedTables(["tasks", "task_settings", "task_setting_changes", "task_cloud_switches"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  clear(db);
  for (const t of ["task_settings", "task_setting_changes", "task_cloud_switches"]) assert.equal(count(db, t), 0, t);
  db.close();
});

// The server keeps the person who last set each task's status in a table of its own. It goes with
// its task, and the person stays.
test("who last set a task's status is work: cleared before the task, and the person stays", () => {
  const i = WORK.findIndex(([t]) => t === "task_status_by");
  assert.ok(i >= 0 && i < WORK.findIndex(([t]) => t === "tasks"), "task_status_by is work, before tasks");
  assert.deepEqual(unlistedTables(["tasks", "task_status_by"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_status_by"), 1);
  clear(db);
  assert.equal(count(db, "task_status_by"), 0);
  assert.equal(count(db, "users"), 2, "the person who set it stays");
  db.close();
});

// The server keeps each task's comments in a table of its own. They go with their task, and the
// people and agents who wrote them stay.
test("a task's comments are work: cleared before the task, and their authors stay", () => {
  const i = WORK.findIndex(([t]) => t === "task_comments");
  assert.ok(i >= 0 && i < WORK.findIndex(([t]) => t === "tasks"), "task_comments is work, before tasks");
  assert.deepEqual(unlistedTables(["tasks", "task_comments"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_comments"), 2);
  clear(db);
  assert.equal(count(db, "task_comments"), 0);
  assert.equal(count(db, "users"), 2, "the person who wrote one stays");
  assert.equal(count(db, "agents"), 1, "the agent who wrote one stays");
  db.close();
});

// The server records the answer that moved a task from Needs you on, in a table of its own. It goes
// with its task.
test("the answer that moved a task on is work: cleared before the task", () => {
  const i = WORK.findIndex(([t]) => t === "task_answered");
  assert.ok(i >= 0 && i < WORK.findIndex(([t]) => t === "tasks"), "task_answered is work, before tasks");
  assert.deepEqual(unlistedTables(["tasks", "task_answered"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_answered"), 1);
  clear(db);
  assert.equal(count(db, "task_answered"), 0);
  assert.equal(count(db, "users"), 2, "the person who answered stays");
  db.close();
});

// The server keeps a step that stopped on a task, with the person who asked to try again, in a table of
// its own. It goes with its task.
test("a step that stopped on a task is work: cleared before the task", () => {
  const i = WORK.findIndex(([t]) => t === "task_stopped");
  assert.ok(i >= 0 && i < WORK.findIndex(([t]) => t === "tasks"), "task_stopped is work, before tasks");
  assert.deepEqual(unlistedTables(["tasks", "task_stopped"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_stopped"), 1);
  clear(db);
  assert.equal(count(db, "task_stopped"), 0);
  assert.equal(count(db, "users"), 2, "the person who asked to try again stays");
  db.close();
});

// The server keeps a task's description, and the plan group a person added it to from the board, in a
// table of its own. It goes with its task.
test("a task's description is work: cleared before the task", () => {
  const i = WORK.findIndex(([t]) => t === "task_details");
  assert.ok(i >= 0 && i < WORK.findIndex(([t]) => t === "tasks"), "task_details is work, before tasks");
  assert.deepEqual(unlistedTables(["tasks", "task_details"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  assert.equal(count(db, "task_details"), 1);
  clear(db);
  assert.equal(count(db, "task_details"), 0);
  db.close();
});

// The server groups plans for one piece of work, such as one prototype or one study, in plan groups, and
// asks a person to name a group that starts from their message. Groups belong to the plans, so they are
// work: a clear empties them, before the tasks, and keeps the people.
test("plan groups, their plans and their namings are work: cleared before the tasks, and the people stay", () => {
  const tables = ["plan_group_namings", "plan_group_plans", "plan_groups"];
  const tasks = WORK.findIndex(([t]) => t === "tasks");
  for (const t of tables) {
    const i = WORK.findIndex(([w]) => w === t);
    assert.ok(i >= 0 && i < tasks, `${t} is work, before tasks`);
    assert.ok(!KEPT.includes(t), `${t} is not kept`);
  }
  assert.deepEqual(unlistedTables(["tasks", ...tables]), []);
  // the fixture holds a group, a plan in it and a pending naming
  const db = makeDb(path.join(tmp(), "t.db"));
  assert.deepEqual(refusals(db), []);
  for (const t of tables) assert.equal(count(db, t), 1, `${t} has its row`);
  clear(db);
  for (const t of tables) assert.equal(count(db, t), 0, `${t} is empty`);
  assert.equal(count(db, "users"), 2, "the people stay");
  db.close();
});

// The server keeps the domain Google verified at each person's sign-in in a table of its own, one row
// per person. The row belongs to the person, not to the work, so a clear keeps it.
test("a person's verified domain is kept, like the person", () => {
  assert.ok(KEPT.includes("user_verified_domains"), "user_verified_domains is kept");
  assert.ok(!WORK.some(([t]) => t === "user_verified_domains"), "user_verified_domains is not work");
  assert.deepEqual(unlistedTables(["users", "user_verified_domains"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  db.exec("CREATE TABLE user_verified_domains (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, domain TEXT, verified_at INTEGER NOT NULL);");
  db.exec("INSERT INTO user_verified_domains SELECT id, 'example.com', 1 FROM users LIMIT 1;");
  assert.deepEqual(refusals(db), []);
  clear(db);
  assert.equal(count(db, "user_verified_domains"), 1, "the verified domain stays");
  assert.equal(count(db, "users"), 2, "the person stays");
  db.close();
});

// The server keeps each person's work roles, such as Designer, in a table of its own, one row per
// person and role. The rows belong to the person, not to the work, so a clear keeps them.
test("a person's work roles are kept, like the person", () => {
  assert.ok(KEPT.includes("user_work_roles"), "user_work_roles is kept");
  assert.ok(!WORK.some(([t]) => t === "user_work_roles"), "user_work_roles is not work");
  assert.deepEqual(unlistedTables(["users", "user_work_roles"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  db.exec("CREATE TABLE user_work_roles (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (user_id, role));");
  db.exec("INSERT INTO user_work_roles SELECT id, 'Designer' FROM users LIMIT 1;");
  db.exec("INSERT INTO user_work_roles SELECT id, 'Researcher' FROM users LIMIT 1;");
  assert.deepEqual(refusals(db), []);
  clear(db);
  assert.equal(count(db, "user_work_roles"), 2, "the work roles stay");
  assert.equal(count(db, "users"), 2, "the person stays");
  db.close();
});

// The server's audit log: one row for each person removed, chat archived, agent deleted, role changed
// and agent setting changed, with who and when. The server's triggers refuse an update, and a delete
// while there are people, so a clear that touched a row would fail. rc-clear keeps every row.
test("the audit log is kept: clear never empties it, and a database without it is no problem", () => {
  assert.ok(KEPT.includes("audit_log"), "audit_log is kept");
  assert.ok(!WORK.some(([t]) => t === "audit_log"), "audit_log is not work");
  assert.deepEqual(unlistedTables(["chats", "audit_log"]), []);
  const db = makeDb(path.join(tmp(), "t.db"));
  db.exec(`CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor_type TEXT NOT NULL, actor_id TEXT NOT NULL DEFAULT '', actor_name TEXT NOT NULL DEFAULT '', actor_handle TEXT NOT NULL DEFAULT '', event TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, target_name TEXT NOT NULL DEFAULT '', target_handle TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '{}');
    CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
    CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log WHEN EXISTS (SELECT 1 FROM users) BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
    INSERT INTO audit_log(at, actor_type, actor_id, actor_name, event, target_type, target_id, target_name, detail)
      VALUES (1, 'user', 'u_1', 'Person A', 'member_removed_from_chat', 'user', 'u_2', 'Person B', '{"chat":{"id":"c_1","name":"General"}}'),
             (2, 'user', 'u_1', 'Person A', 'chat_archived', 'chat', 'c_2', 'A direct chat', '{}'),
             (3, 'cli', 'example-admin', 'server command line', 'agent_settings_changed', 'agent', 'a_1', 'Designer', '{"changed":["model"]}');`);
  const before = db.prepare("SELECT * FROM audit_log ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(refusals(db), []);
  assert.deepEqual(clear(db), { emptied: WORK_LINE, kept: KEPT_LINE });
  assert.equal(count(db, "chats"), 0, "the chats the rows name are gone");
  assert.deepEqual(db.prepare("SELECT * FROM audit_log ORDER BY id").all().map((r) => ({ ...r })), before, "every row stays, as it was");
  db.close();

  // the fixture has no audit_log, as a server from before it: listed but absent is no refusal
  const older = makeDb(path.join(tmp(), "older.db"));
  assert.ok(!tableNames(older).includes("audit_log"));
  assert.deepEqual(refusals(older), []);
  assert.deepEqual(clear(older), { emptied: WORK_LINE, kept: KEPT_LINE });
  older.close();
});

test("schemaTables: each table the server's code creates, without a migration's passing name", () => {
  const code = [
    "CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY);",
    "db.exec(`CREATE TABLE   tasks (id TEXT)`);",
    'CREATE TABLE IF NOT EXISTS "agent_starters" (agent_id TEXT);',
    "CREATE VIRTUAL TABLE example_search USING fts5(body);",
    "CREATE TABLE tasks_new (id TEXT); INSERT INTO tasks_new SELECT * FROM tasks; DROP TABLE tasks; ALTER TABLE tasks_new RENAME TO tasks;",
    "create table if not exists lower_case (x);",
  ].join("\n");
  assert.deepEqual(schemaTables(code), ["agent_starters", "chats", "example_search", "lower_case", "tasks"]);
  assert.deepEqual(unlistedTables(["chats", "tasks", "task_progress", "example_notes"]), ["example_notes"]);
});

test("rc-clear.mjs schema: reads the server's source folder, names each table neither list has, and fails", () => {
  const src = tmp();
  fs.mkdirSync(path.join(src, "agents"));
  fs.writeFileSync(path.join(src, "db.ts"), "CREATE TABLE IF NOT EXISTS chats (id TEXT);\nCREATE TABLE IF NOT EXISTS tasks (id TEXT);");
  fs.writeFileSync(path.join(src, "agents", "notes.ts"), "db.exec(`CREATE TABLE IF NOT EXISTS task_progress (task_id TEXT)`);");
  // a test file's tables and node_modules are left out
  fs.writeFileSync(path.join(src, "db.test.ts"), "CREATE TABLE scratch_only (x);");
  fs.mkdirSync(path.join(src, "node_modules"));
  fs.writeFileSync(path.join(src, "node_modules", "dep.js"), "CREATE TABLE someone_elses (x);");
  const run = (dir) => {
    const out = [];
    const err = [];
    const code = main(["schema", dir], (l) => out.push(l), (l) => err.push(l));
    return { code, out, err };
  };
  assert.deepEqual(run(src), { code: 0, out: ["rc-clear lists every table the server creates: 3 tables."], err: [] });
  fs.writeFileSync(path.join(src, "notes.ts"), "CREATE TABLE IF NOT EXISTS example_notes (id TEXT);");
  const r = run(src);
  assert.equal(r.code, 1);
  assert.deepEqual(r.out, ["example_notes: the server creates it, and rc-clear.mjs lists it neither as work nor as kept"]);
  assert.match(r.err[0], /Add each table to WORK or KEPT/);
  assert.equal(run(tmp()).code, 2, "a folder with no chats table isn't the server's source");
  assert.equal(run(path.join(src, "missing")).code, 2);
});
