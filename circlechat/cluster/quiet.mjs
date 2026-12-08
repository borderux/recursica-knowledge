// Updates that interrupt work wait until RecursicaChat 2.0 on this computer is quiet. Runs as root,
// in the update job (updater.mjs), which reads the server's database, read-only.
//
// Quiet means no agent work. Open web apps and people online don't count. Agent work is either:
//   - an agent turn running or queued: a delivery in state queued or injected;
//   - a run by a service that drives an agent (the server's service accounts): a request the
//     service has open, in state pending or taken (service_requests). The service marks the
//     request done or declined when the run ends. A request unchanged for OPEN_RUN_MS counts as
//     abandoned, so a service that crashed can't hold every update for good.
// A computer without a recursicachat block in site.json runs no server, and is always quiet. A
// database that can't be read counts as busy: an update waits rather than cut a turn short. A server
// too old to have service requests has no such runs.
// A post about an update that waits names the work, up to NAMED_ITEMS items: each agent, the task it
// works on or the chat, and how long the item has been open (openItems). The names and titles are
// people's text, so each is cut short and made safe for one Slack line (safeText). Only the cluster's
// own server, RecursicaChat on the cluster's own stack, is named (namesAllowed). Slack is a cloud
// service, so a sealed stack, a client, demo or trial stack, and any named server get counts only:
// their database is never read for a name, a title or a handle.
import fs from "node:fs";
import path from "node:path";
import { rcInstance, sealed } from "../kit/render.mjs";

// Homebrew formulae whose update interrupts work: Colima's and Lima's change the tools that run the
// owner's VM. Every other formula installs as before. Homebrew's Tailscale is only the owner's client:
// root never runs Homebrew's Tailscale, and a Homebrew update of it restarts no daemon. Homebrew's
// Ollama is only the owner's client too: the kit's model server runs its own pinned release
// (kit/ollama-mac.sh), which no Homebrew update touches.
export const DISRUPTIVE_BREWS = ["colima", "lima"];
export const disruptive = (name) => DISRUPTIVE_BREWS.includes(name);

// How long a service's open request counts as a run going: one day since the request last changed.
export const OPEN_RUN_MS = 24 * 60 * 60 * 1000;

// At most this many open items are named in a post; the rest are counted.
export const NAMED_ITEMS = 3;

// A name or a title from the server's database, safe for one Slack line: no line break, no
// mention, no link, at most 60 characters. The text is people's, so it is never trusted.
export function safeText(t, max = 60) {
  const one = String(t ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/[<>]/g, "").replace(/&/g, "and").replace(/@/g, "＠").replace(/"/g, "'");
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

// How long an item has been open: "4 min" or "2 h".
const ageText = (ms) => (ms < 3600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : `${Math.floor(ms / 3600_000)} h`);

// One open item, named: who, what, on which task or in which chat, and for how long.
export function itemText(i, now = Date.now()) {
  const who = i.handle ? `@${safeText(i.handle, 40)}` : "an agent the server no longer lists";
  const what = i.kind === "run" ? "has a service request open" : i.state === "injected" ? "is in a turn" : "has a message queued";
  const where = i.task ? ` on the task "${safeText(i.task)}"` : i.chat ? ` in the chat "${safeText(i.chat)}"` : "";
  return `${who} ${what}${where}, for ${ageText(Math.max(0, now - i.since))}`;
}

// Why the server is busy, or "" when it is quiet. work: { turns, runs }, or null when unread.
// items: the open items openItems names, oldest first; each kind's are listed after its count.
export function busyReason(work, items = [], now = Date.now()) {
  if (work === null) return "its database can't be read";
  const part = (count, words, kind) => {
    const mine = items.filter((i) => i.kind === kind);
    if (!mine.length) return `${count} ${words}`;
    const shown = mine.slice(0, NAMED_ITEMS).map((i) => itemText(i, now));
    const more = count - shown.length;
    return `${count} ${words}: ${shown.join("; ")}${more > 0 ? `; and ${more} more` : ""}`;
  };
  const why = [];
  if (work.turns > 0) why.push(part(work.turns, "agent message(s) queued or in a turn", "turn"));
  if (work.runs > 0) why.push(part(work.runs, "service request(s) open for a driven agent", "run"));
  return why.join(items.length ? ". And " : ", and ");
}

// The agent work in the server's database file: { turns, runs }, or null when unread.
export async function openWork(file, now = Date.now()) {
  try {
    if (!fs.existsSync(file)) return null;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const turns = db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE state IN ('queued', 'injected')").get().n;
      const hasRequests = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'service_requests'").get();
      const runs = hasRequests ? db.prepare("SELECT COUNT(*) AS n FROM service_requests WHERE state IN ('pending', 'taken') AND updated_at > ?").get(now - OPEN_RUN_MS).n : 0;
      return { turns, runs };
    } finally { db.close(); }
  } catch { return null; }
}

// The open items, oldest first, for a post that says what an update waits on: each one's kind
// ("turn" or "run"), state, agent handle, chat name, the agent's working task, and since when.
// The task is the agent's task in status working, in the item's chat first: a turn or a request
// names no task of its own. [] when the database can't be read or is too old to have the tables.
export async function openItems(file, now = Date.now(), limit = 20) {
  try {
    if (!fs.existsSync(file)) return [];
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const has = (t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));
      if (!has("agents") || !has("chats")) return [];
      const rows = [
        ...db.prepare(`SELECT 'turn' AS kind, d.state, d.agent_id, a.handle, d.chat_id, c.name AS chat, d.created_at AS since FROM deliveries d
          LEFT JOIN agents a ON a.id = d.agent_id LEFT JOIN chats c ON c.id = d.chat_id WHERE d.state IN ('queued', 'injected') ORDER BY d.created_at LIMIT ?`).all(limit),
        ...(has("service_requests") ? db.prepare(`SELECT 'run' AS kind, r.state, r.agent_id, a.handle, r.chat_id, c.name AS chat, r.created_at AS since FROM service_requests r
          LEFT JOIN agents a ON a.id = r.agent_id LEFT JOIN chats c ON c.id = r.chat_id WHERE r.state IN ('pending', 'taken') AND r.updated_at > ? ORDER BY r.created_at LIMIT ?`).all(now - OPEN_RUN_MS, limit) : []),
      ];
      let task = () => null;
      if (has("tasks")) {
        const q = db.prepare(`SELECT title FROM tasks WHERE assignee_type = 'agent' AND assignee_id = ? AND status = 'working' AND archived_at IS NULL
          ORDER BY (chat_id = ?) DESC, updated_at DESC LIMIT 1`);
        task = (agent, chat) => { try { return q.get(agent, chat)?.title ?? null; } catch { return null; } };
      }
      return rows.map((r) => ({ kind: r.kind, state: r.state, handle: r.handle ?? null, chat: r.chat ?? null, task: task(r.agent_id, r.chat_id), since: Number(r.since) || now }));
    } finally { db.close(); }
  } catch { return []; }
}

// Whether a post may name the work on the server site.json names: only for the cluster's own server,
// on the cluster's own stack. A stack with site.tenant (a client, demo or trial stack, sealed or not),
// a sealed stack, a site.kind other than internal, and a named server (recursicachat.instance, such
// as a demo environment's) all get counts only.
export function namesAllowed(site) {
  const t = site?.site ?? {};
  if (t.tenant !== undefined || sealed(site ?? {})) return false;
  if (t.kind !== undefined && t.kind !== "internal") return false;
  return site?.recursicachat?.instance === undefined;
}

// { quiet, why } for the RecursicaChat 2.0 server that site.json names. A busy server's why names
// each open item (openItems), so a post says which agent and task an update waits on, for the
// cluster's own server only (namesAllowed): any other gets counts only.
export async function serverQuiet(site, { work = openWork, items = openItems, now = Date.now() } = {}) {
  const rc = site?.recursicachat;
  if (!rc) return { quiet: true, why: "" };
  const file = path.join(rc.data ?? rcInstance(rc).data, "circlechat.db");
  const w = await work(file, now);
  const busy = busyReason(w);
  if (!busy) return { quiet: true, why: "" };
  if (!namesAllowed(site)) return { quiet: false, why: busy };
  const named = w === null ? [] : await items(file, now).catch(() => []);
  return { quiet: false, why: busyReason(w, named, now) };
}

// One agent's work on the server: { exists, turns, runs }, or null when the database can't be
// read. turns and runs count as openWork does, for this agent alone. An agent the server doesn't
// have, archived ones included, has exists false.
export async function agentWork(file, handle, now = Date.now()) {
  try {
    if (!fs.existsSync(file)) return null;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const agent = db.prepare("SELECT id FROM agents WHERE handle = ?").get(handle);
      if (!agent) return { exists: false, turns: 0, runs: 0 };
      const turns = db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE agent_id = ? AND state IN ('queued', 'injected')").get(agent.id).n;
      const hasRequests = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'service_requests'").get();
      const runs = hasRequests ? db.prepare("SELECT COUNT(*) AS n FROM service_requests WHERE agent_id = ? AND state IN ('pending', 'taken') AND updated_at > ?").get(agent.id, now - OPEN_RUN_MS).n : 0;
      return { exists: true, turns, runs };
    } finally { db.close(); }
  } catch { return null; }
}

// One agent's state on the RecursicaChat 2.0 server that site.json names, for a kev-engine key
// rotation (deploy/apply-secrets.sh), which restarts kev-engine only while Barb isn't running:
//   "none"      the server has no agent with the handle, or site.json names no server
//   "idle"      the agent has no turn queued or running, and no service request open
//   "busy: ..." the agent has work, and why
//   "unknown"   the server's database can't be read, which a rotation counts as busy
export async function agentState(site, handle, { work = agentWork } = {}) {
  const rc = site?.recursicachat;
  if (!rc) return "none";
  const w = await work(path.join(rc.data ?? rcInstance(rc).data, "circlechat.db"), handle);
  if (w === null) return "unknown";
  if (!w.exists) return "none";
  const why = busyReason(w);
  return why ? `busy: ${why}` : "idle";
}
