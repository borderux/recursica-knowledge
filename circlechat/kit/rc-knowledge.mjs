#!/usr/bin/env node
// The knowledge MCP server on the stack's RecursicaChat 2.0 server: registered as an HTTP MCP
// server, with the recursicachat caller's key (kit/knowledge-keys.mjs), and granted to the agents
// that caller lists, such as @betty and @barb (kit/knowledge.mjs).
//
// The kit signs in to the server as no one. An admin registers the MCP server in Settings > MCP
// servers, as an admin adds each agent on the server's Add an agent form. circlechat/rc-sync.sh runs
// form as root, each hour: it reads the server's database, read-only, changes nothing, and prints
// each step the admin takes (formSteps). It exits 10 while a step is left. It never reads the key:
// it names the key file, which only root reads. The kit can't see the key an admin entered, so it
// can't tell whether the stored key is the current one. After a new key, the admin replaces the
// AUTHORIZATION secret. The tools' rules are an admin's too: a new server's tools start off, so form
// prints each tool whose rule is not Allow yet.
//
//   node rc-knowledge.mjs form <database> <knowledge url> <agents,...> <key file>
//
// Earlier kits signed in as a builder account to register the server, and kept a record of it in
// /var/lib/recursica-knowledge/rc-registered.json. Nothing reads the record now.
import { pathToFileURL } from "node:url";
import { RC_SERVER_NAME } from "./knowledge.mjs";

// The name the server stores: lowercase, each run of other characters as one "_" (the server's slug()).
export const STORED = RC_SERVER_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
// A tool's name on the server: <server>__<tool>, as the server names it (gateway.ts).
export const toolKey = (tool) => `${STORED}__${tool}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
const json = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

/**
 * The steps an admin takes in Settings > MCP servers, where the kit signs in as no one. Pure, for
 * the tests.
 *   want: { url, handles, keyFile }
 *   returns { steps: [text], notes: [text] }
 */
export function formSteps({ server, grants, agents, policies = {}, want }) {
  const steps = [], notes = [];
  for (const h of want.handles.filter((x) => !agents[x])) notes.push(`@${h} is not on the server yet: an admin adds @${h} on the Add an agent form, and grants ${RC_SERVER_NAME} to it after`);
  const add = `add an MCP server: name ${RC_SERVER_NAME}, transport HTTP, URL ${want.url}, and the secret AUTHORIZATION set to "Bearer " and the key in ${want.keyFile}, which only root reads`;
  const granted = want.handles.filter((h) => agents[h]).map((h) => `@${h}`);
  const grant = `grant ${RC_SERVER_NAME} to ${granted.join(", ") || "nobody"} alone, and to no chat or workspace`;
  if (!server) return { steps: [add, ...(granted.length ? [grant] : [])], notes };
  if (server.transport !== "http" || server.url !== want.url) steps.push(`its address is ${server.url || server.command}, not ${want.url}: remove ${RC_SERVER_NAME}, then ${add}`);
  else if (!Object.keys(json(server.env_secrets, {})).includes("AUTHORIZATION")) steps.push(`it has no AUTHORIZATION secret: remove ${RC_SERVER_NAME}, then ${add}`);
  if (steps.length) return { steps: granted.length ? [...steps, grant] : steps, notes };
  const wanted = new Set(want.handles.filter((h) => agents[h]).map((h) => agents[h]));
  const have = new Set(grants);
  if (wanted.size !== have.size || [...wanted].some((x) => !have.has(x))) steps.push(grant);
  if (server.status !== "ok") steps.push(`its status is ${server.status}${server.error ? ` (${server.error})` : ""}: list its tools again (Refresh)`);
  notes.push(...ruleNotes(json(server.tools, []), policies));
  return { steps, notes };
}

/** A line for each tool whose rule is not Allow: an admin sets the rule. */
export function ruleNotes(tools, policies) {
  const todo = tools.map((t) => t.name).filter((n) => (policies[toolKey(n)] ?? "off") !== "allow");
  return todo.length ? [`an admin sets each of these to Allow in Settings > MCP servers > ${STORED}: ${todo.map(toolKey).join(", ")}. Every one only reads the skills`] : [];
}

/** The database's view, read-only. */
export async function readServer(dbFile) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const server = db.prepare("SELECT * FROM mcp_servers WHERE name = ?").get(STORED) ?? null;
    const agents = Object.fromEntries(db.prepare("SELECT id, handle FROM agents WHERE archived = 0").all().map((r) => [r.handle, r.id]));
    const grants = server ? db.prepare("SELECT target_id FROM grants WHERE resource_type = 'mcp' AND resource_id = ? AND target_type = 'agent'").all(server.id).map((r) => r.target_id) : [];
    const others = server ? db.prepare("SELECT COUNT(*) AS n FROM grants WHERE resource_type = 'mcp' AND resource_id = ? AND target_type != 'agent'").get(server.id).n : 0;
    const policies = server ? Object.fromEntries(db.prepare("SELECT tool, decision FROM policies WHERE resource_type = 'mcp' AND resource_id = ?").all(server.id).map((r) => [r.tool, r.decision])) : {};
    // A grant to the workspace or a chat is one the steps never ask for: one more reason to set them.
    return { server, agents, grants: others ? [...grants, "(a workspace or chat grant)"] : grants, policies };
  } finally { db.close(); }
}

export async function main(argv = process.argv.slice(2), { log = console.log } = {}) {
  const [cmd, where, url, agentList, keyFile, extra] = argv;
  const handles = String(agentList ?? "").split(",").filter(Boolean);
  try {
    if (cmd === "form" && where && url && handles.length && keyFile && extra === undefined) {
      const db = await readServer(where);
      const { steps, notes } = formSteps({ ...db, want: { url, handles, keyFile } });
      for (const n of notes) log(`${STORED}: ${n}`);
      if (!steps.length) { log(`${STORED}: registered and granted (an admin keeps its key current)`); return 0; }
      log(`${STORED}: the kit signs in to this server as no one, so an admin takes each step in Settings > MCP servers:`);
      for (const st of steps) log(`${STORED}:   ${st}`);
      return 10;
    }
    log("usage: rc-knowledge.mjs form <database> <knowledge url> <agents> <key file>");
    return 2;
  } catch (e) {
    log(`${STORED}: FAILED: ${e.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main();
