import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { agentState, agentWork, busyReason, disruptive, OPEN_RUN_MS, openWork, serverQuiet } from "./quiet.mjs";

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
