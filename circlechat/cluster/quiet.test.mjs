import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { agentState, agentWork, busyReason, disruptive, itemText, NAMED_ITEMS, namesAllowed, OPEN_RUN_MS, openItems, openWork, safeText, serverQuiet } from "./quiet.mjs";

test("the server is busy with agent work queued, with a service's run open, or with a database that can't be read", () => {
  assert.equal(busyReason({ turns: 0, runs: 0 }), "");
  assert.match(busyReason({ turns: 2, runs: 0 }), /^2 agent message\(s\) queued or in a turn$/);
  assert.match(busyReason({ turns: 0, runs: 1 }), /^1 service request\(s\) open for a driven agent$/);
  assert.match(busyReason({ turns: 1, runs: 1 }), /in a turn, and 1 service request/);
  assert.match(busyReason(null), /can't be read/);
});

test("only Colima and Lima interrupt work among Homebrew's updates", () => {
  for (const n of ["colima", "lima"]) assert.ok(disruptive(n), n);
  // Homebrew's Tailscale and Ollama are only the owner's clients: root runs neither, and the kit's
  // model server runs its own pinned release.
  for (const n of ["gh", "node@22", "uv", "docker", "ollama", "tailscale"]) assert.ok(!disruptive(n), n);
});

test("serverQuiet reads only the server's database; a computer with no server is always quiet", async () => {
  const site = { recursicachat: { data: "/srv/acme-data" } };
  let file = "";
  const q = await serverQuiet(site, { work: async (f) => { file = f; return { turns: 0, runs: 0 }; } });
  assert.deepEqual(q, { quiet: true, why: "" });
  assert.equal(file, "/srv/acme-data/circlechat.db");
  assert.equal((await serverQuiet(site, { work: async () => ({ turns: 1, runs: 0 }) })).quiet, false);
  assert.equal((await serverQuiet(site, { work: async () => ({ turns: 0, runs: 1 }) })).quiet, false);
  assert.deepEqual(await serverQuiet(site, { work: async () => null }), { quiet: false, why: "its database can't be read" });
  assert.deepEqual(await serverQuiet({}, { work: async () => { throw new Error("never read"); } }), { quiet: true, why: "" });
});

// A stand-in for the server's database, with the two tables the check reads.
function database(dir, { requests = true } = {}) {
  const file = path.join(dir, "circlechat.db");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE deliveries (id TEXT PRIMARY KEY, state TEXT NOT NULL)");
  if (requests) db.exec("CREATE TABLE service_requests (id TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at INTEGER NOT NULL)");
  return { file, db };
}

test("openWork counts turns queued or running, and each service request still open", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const now = 1_000_000_000_000;
    const { file, db } = database(dir);
    assert.deepEqual(await openWork(file, now), { turns: 0, runs: 0 });
    const d = db.prepare("INSERT INTO deliveries VALUES (?, ?)");
    for (const [id, state] of [["d1", "queued"], ["d2", "injected"], ["d3", "answered"], ["d4", "failed"], ["d5", "dropped"]]) d.run(id, state);
    const r = db.prepare("INSERT INTO service_requests VALUES (?, ?, ?)");
    r.run("r1", "pending", now - 60_000);
    r.run("r2", "taken", now - 60_000);
    r.run("r3", "done", now - 60_000);
    r.run("r4", "declined", now - 60_000);
    // a request taken more than a day ago: its service never finished it, so it holds nothing
    r.run("r5", "taken", now - OPEN_RUN_MS - 1);
    db.close();
    assert.deepEqual(await openWork(file, now), { turns: 2, runs: 2 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("openWork: a server with no service requests has no runs; a missing database is unread", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const { file, db } = database(dir, { requests: false });
    db.close();
    assert.deepEqual(await openWork(file), { turns: 0, runs: 0 });
    assert.equal(await openWork(path.join(dir, "none.db")), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("agentWork counts one agent's turns and open service requests, and names an agent the server doesn't have", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const now = 1_000_000_000_000;
    const file = path.join(dir, "circlechat.db");
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL)");
    db.exec("CREATE TABLE deliveries (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, state TEXT NOT NULL)");
    db.exec("CREATE TABLE service_requests (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, state TEXT NOT NULL, updated_at INTEGER NOT NULL)");
    db.prepare("INSERT INTO agents VALUES (?, ?)").run("a1", "barb");
    db.prepare("INSERT INTO agents VALUES (?, ?)").run("a2", "loki");
    const d = db.prepare("INSERT INTO deliveries VALUES (?, ?, ?)");
    for (const [id, agent, state] of [["d1", "a1", "answered"], ["d2", "a2", "injected"], ["d3", "a2", "queued"]]) d.run(id, agent, state);
    db.prepare("INSERT INTO service_requests VALUES (?, ?, ?, ?)").run("r1", "a2", "taken", now - 60_000);
    assert.deepEqual(await agentWork(file, "barb", now), { exists: true, turns: 0, runs: 0 }, "another agent's work doesn't count");
    assert.deepEqual(await agentWork(file, "loki", now), { exists: true, turns: 2, runs: 1 });
    assert.deepEqual(await agentWork(file, "betty", now), { exists: false, turns: 0, runs: 0 });
    d.run("d4", "a1", "injected");
    db.close();
    assert.deepEqual(await agentWork(file, "barb", now), { exists: true, turns: 1, runs: 0 });
    assert.equal(await agentWork(path.join(dir, "none.db"), "barb"), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("agentState: none, idle, busy with the reason, or unknown when the database can't be read", async () => {
  const site = { recursicachat: { data: "/srv/acme-data" } };
  let read = [];
  const work = (w) => async (f, h) => { read = [f, h]; return w; };
  assert.equal(await agentState(site, "barb", { work: work({ exists: false, turns: 0, runs: 0 }) }), "none");
  assert.deepEqual(read, ["/srv/acme-data/circlechat.db", "barb"]);
  assert.equal(await agentState(site, "barb", { work: work({ exists: true, turns: 0, runs: 0 }) }), "idle");
  assert.equal(await agentState(site, "barb", { work: work({ exists: true, turns: 1, runs: 0 }) }), "busy: 1 agent message(s) queued or in a turn");
  assert.equal(await agentState(site, "barb", { work: work(null) }), "unknown");
  assert.equal(await agentState({}, "barb", { work: async () => { throw new Error("never read"); } }), "none");
});

// A stand-in for the server's tables that name the work: agents, chats, tasks, turns and requests.
function namedDatabase(dir) {
  const file = path.join(dir, "circlechat.db");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE agents (id TEXT PRIMARY KEY, handle TEXT);
    CREATE TABLE chats (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE tasks (id TEXT PRIMARY KEY, chat_id TEXT, title TEXT, assignee_type TEXT, assignee_id TEXT, status TEXT, updated_at INTEGER, archived_at INTEGER);
    CREATE TABLE deliveries (id TEXT PRIMARY KEY, agent_id TEXT, chat_id TEXT, state TEXT NOT NULL, created_at INTEGER);
    CREATE TABLE service_requests (id TEXT PRIMARY KEY, agent_id TEXT, chat_id TEXT, state TEXT NOT NULL, created_at INTEGER, updated_at INTEGER NOT NULL);`);
  return { file, db };
}

test("openItems names each open turn and request: the agent, its working task or the chat, and since when", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const now = Date.parse("2026-12-08T15:00:00Z");
    const { file, db } = namedDatabase(dir);
    db.exec(`INSERT INTO agents VALUES ('a1', 'designer'), ('a2', 'reviewer');
      INSERT INTO chats VALUES ('c1', 'Demo prep'), ('c2', 'Questions');
      INSERT INTO tasks VALUES ('t1', 'c2', 'An older task elsewhere', 'agent', 'a1', 'working', ${now - 9e6}, NULL),
        ('t2', 'c1', 'Write the brief', 'agent', 'a1', 'working', ${now - 9e6}, NULL),
        ('t3', 'c1', 'Done already', 'agent', 'a1', 'done', ${now}, NULL),
        ('t4', 'c1', 'Archived', 'agent', 'a1', 'working', ${now}, ${now});
      INSERT INTO deliveries VALUES ('d1', 'a1', 'c1', 'injected', ${now - 5 * 60_000}), ('d2', 'a2', 'c2', 'queued', ${now - 60_000}), ('d3', 'a2', 'c2', 'answered', ${now});
      INSERT INTO service_requests VALUES ('r1', 'a1', 'c1', 'taken', ${now - 2 * 3600_000}, ${now - 60_000}), ('r2', 'a2', 'c1', 'taken', ${now - 3 * 86400_000}, ${now - OPEN_RUN_MS - 1});`);
    db.close();
    assert.deepEqual(await openItems(file, now), [
      { kind: "turn", state: "injected", handle: "designer", chat: "Demo prep", task: "Write the brief", since: now - 5 * 60_000 },
      { kind: "turn", state: "queued", handle: "reviewer", chat: "Questions", task: null, since: now - 60_000 },
      { kind: "run", state: "taken", handle: "designer", chat: "Demo prep", task: "Write the brief", since: now - 2 * 3600_000 },
    ], "the task in the item's chat first; done and archived tasks and an abandoned request left out");
    assert.deepEqual(await openItems(path.join(dir, "none.db"), now), []);
    // The post's words, through serverQuiet.
    const q = await serverQuiet({ recursicachat: { data: dir } }, { now });
    assert.equal(q.quiet, false);
    assert.equal(q.why, '2 agent message(s) queued or in a turn: @designer is in a turn on the task "Write the brief", for 5 min; @reviewer has a message queued in the chat "Questions", for 1 min. And 1 service request(s) open for a driven agent: @designer has a service request open on the task "Write the brief", for 2 h');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a server too old for the named tables still counts its work, with no names", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const { file, db } = database(dir);
    db.prepare("INSERT INTO deliveries VALUES (?, ?)").run("d1", "queued");
    db.close();
    assert.deepEqual(await openItems(file), []);
    assert.deepEqual(await serverQuiet({ recursicachat: { data: dir } }), { quiet: false, why: "1 agent message(s) queued or in a turn" });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the names in a post: at most a few, the rest counted, and no text that pings, links or breaks the line", () => {
  const now = Date.parse("2026-12-08T15:00:00Z");
  const items = Array.from({ length: 5 }, (_, i) => ({ kind: "turn", state: "queued", handle: `agent-${i}`, chat: "c", task: null, since: now - 60_000 }));
  const why = busyReason({ turns: 5, runs: 0 }, items, now);
  assert.equal(why.match(/@agent-/g).length, NAMED_ITEMS);
  assert.ok(why.endsWith("; and 2 more"), why);
  assert.equal(safeText('Ping <!channel> & @here\nnow "quoted"'), "Ping !channel and ＠here now 'quoted'");
  assert.equal(safeText("x".repeat(80)).length, 60);
  assert.equal(itemText({ kind: "run", state: "pending", handle: null, chat: null, task: null, since: now - 3 * 3600_000 }, now), "an agent the server no longer lists has a service request open, for 3 h");
});

test("names reach a post only from the cluster's own server: a sealed, client, demo or trial stack, or a named server, gets counts only", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quiet-"));
  try {
    const now = Date.parse("2026-12-08T15:00:00Z");
    const { db } = namedDatabase(dir);
    db.exec(`INSERT INTO agents VALUES ('a1', 'scuba-designer');
      INSERT INTO chats VALUES ('c1', 'Scuba launch room');
      INSERT INTO tasks VALUES ('t1', 'c1', 'Scuba launch plan', 'agent', 'a1', 'working', ${now}, NULL);
      INSERT INTO deliveries VALUES ('d1', 'a1', 'c1', 'injected', ${now - 60_000});
      INSERT INTO service_requests VALUES ('r1', 'a1', 'c1', 'taken', ${now - 60_000}, ${now - 60_000});`);
    db.close();
    const rc = { data: dir };
    const counts = "1 agent message(s) queued or in a turn, and 1 service request(s) open for a driven agent";
    const stacks = {
      "a sealed stack, Scuba's kind": { site: { tenant: "scuba", sealed: true, kind: "client" }, recursicachat: rc },
      "a client stack": { site: { tenant: "acme", kind: "client" }, recursicachat: rc },
      "a demo stack": { site: { tenant: "demo", kind: "demo" }, recursicachat: { ...rc, instance: "demo" } },
      "a trial copy": { site: { tenant: "demotemp", kind: "demo" }, recursicachat: { ...rc, instance: "demotemp" } },
      "a trial stack": { site: { tenant: "acme", kind: "trial" }, recursicachat: { ...rc, instance: "acme" } },
      "a trial kind with no tenant": { site: { kind: "trial" }, recursicachat: rc },
      "sealed with no tenant": { site: { sealed: true }, recursicachat: rc },
      "a named server on the cluster's stack": { site: {}, recursicachat: { ...rc, instance: "trial" } },
      "a cluster stack of another kind": { site: { kind: "demo" }, recursicachat: rc },
    };
    for (const [what, site] of Object.entries(stacks)) {
      assert.equal(namesAllowed(site), false, what);
      let read = false;
      const q = await serverQuiet(site, { now, items: async (...a) => { read = true; return openItems(...a); } });
      assert.deepEqual(q, { quiet: false, why: counts }, what);
      assert.doesNotMatch(q.why, /scuba|launch|designer|@/i, `${what}: no name, title or handle reaches the post`);
      assert.equal(read, false, `${what}: the database is never read for names`);
    }
    // The cluster's own server, RecursicaChat on the cluster's own stack, is named.
    for (const site of [{ site: {}, recursicachat: rc }, { site: { kind: "internal" }, recursicachat: rc }]) {
      assert.equal(namesAllowed(site), true);
      assert.match((await serverQuiet(site, { now })).why, /@scuba-designer is in a turn on the task "Scuba launch plan"/);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
