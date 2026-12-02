#!/usr/bin/env node
// The knowledge MCP server as a service on the control computer, from site.json's knowledge block
// (circlechat/README.md, "The knowledge MCP server"). Every agent and every program that reads the
// skills reads them from this one server: tools/knowledge-mcp/server.mjs in its HTTP mode.
//
//   "knowledge": {
//     "instance": "acme",                optional: a second server, for a stack of its own
//     "port": 4011,
//     "callers": [
//       { "name": "example-harness", "account": "_example", "file": "/opt/example/run/knowledge.key" },
//       { "name": "kev", "files": [{ "account": "_example", "file": "/opt/example/run/knowledge-kev.key" }] },
//       { "name": "recursicachat", "agents": ["betty", "barb"] }
//     ]
//   }
//
// - instance: a second server on the same computer, for a stack whose callers must not share the
//   cluster's server. It has its own account (_knowledgemcp_<instance>), its own folder for the keys
//   (/var/lib/recursica-knowledge-<instance>), its own service (knowledge-mcp-<instance>) and its own
//   port, and serves the same read-only export. A stack with site.tenant needs one. On a sealed stack
//   (kit/render.mjs sealed), the server's log keeps no error text, since an error can quote a lookup.
// - port: the server's port on 127.0.0.1. Without an instance, only the cluster's own stack sets the
//   block.
// - callers: one key each. A caller's key file belongs to the caller's account, mode 400, in a
//   folder that belongs to root. A caller whose runs happen under several accounts, such as Kev,
//   lists each account's own copy under files. The key is the same in each copy.
// - recursicachat: the RecursicaChat 2.0 server's own key, which the kit keeps. An admin registers
//   the knowledge server on RecursicaChat with that key, and grants it to the agents listed. The
//   agent sync (circlechat/rc-sync.sh) signs in as no one: it prints each step the admin takes.
//   builder, the account earlier kits signed in as, is no longer read: the config check warns.
//
// The paths are fixed:
//   /opt/recursica-knowledge/<commit>/   an export of one commit of the knowledge repo, read-only
//   /opt/recursica-knowledge/current     the export the server serves (cluster/knowledge-export.mjs)
//   /var/lib/recursica-knowledge/        keys.json, the callers' key hashes; recursicachat.key; the
//                                        export account's work folder
//
//   node knowledge.mjs settings <site.json>       port, server account, export account, keys folder,
//                                                 service, and log ("counts" or empty), one a line;
//                                                 an empty first line for no knowledge block
//   node knowledge.mjs callers <site.json>        name, account, file, tab-separated, one key file a
//                                                 line; "-" for the account and file of recursicachat
//   node knowledge.mjs recursicachat <site.json>  the knowledge server's URL and the agents,
//                                                 comma-separated, tab-separated; nothing without a
//                                                 recursicachat caller
// Exit 2 for a site.json with problems.
import fs from "node:fs";
import { FILTER_PORTS, RC_DEFAULTS, rcInstance, tokenPort } from "./render.mjs";
import { isMain } from "./main-module.mjs";

export const KNOWLEDGE_EXPORTS = "/opt/recursica-knowledge";
export const KNOWLEDGE_STATE = "/var/lib/recursica-knowledge";
export const KNOWLEDGE_KEYS = `${KNOWLEDGE_STATE}/keys.json`;
export const RC_KEY_FILE = `${KNOWLEDGE_STATE}/recursicachat.key`;
// The launchd job or systemd service (kit/lib.sh install_unit).
export const KNOWLEDGE_UNIT = "knowledge-mcp";
// The RecursicaChat caller: its key stays with the kit, which gives it to the server.
export const RC_CALLER = "recursicachat";
// The server's name on RecursicaChat. The server stores it as recursica_knowledge.
export const RC_SERVER_NAME = "recursica-knowledge";

/** The two accounts: the server's, which reads the exports, and the one that writes each export. */
export function knowledgeAccounts(platform = process.platform) {
  return platform === "darwin"
    ? { server: "_knowledgemcp", exporter: "_knowledgeexport" }
    : { server: "knowledge-mcp", exporter: "knowledge-export" };
}

const INSTANCE = /^[a-z][a-z0-9]{1,15}$/;
/**
 * The names one knowledge server uses: its server account, its keys folder, its service and its log.
 * The export account and the exports are the same for every server.
 */
export function knowledgeInstance(site = {}, platform = process.platform) {
  const name = typeof site.knowledge?.instance === "string" ? site.knowledge.instance : "";
  const a = knowledgeAccounts(platform);
  return {
    name,
    server: name ? (platform === "darwin" ? `${a.server}_${name}` : `${a.server}-${name}`) : a.server,
    exporter: a.exporter,
    state: name ? `${KNOWLEDGE_STATE}-${name}` : KNOWLEDGE_STATE,
    unit: name ? `${KNOWLEDGE_UNIT}-${name}` : KNOWLEDGE_UNIT,
    log: site.site?.sealed === true ? "counts" : "",
  };
}

export const knowledgeUrl = (site) => `http://127.0.0.1:${site.knowledge.port}/mcp`;

const NAME = /^[a-z][a-z0-9-]{1,39}$/;
const ACCOUNT = /^_?[a-z][a-z0-9_-]{0,31}$/;
const FILE = /^\/[A-Za-z0-9._/-]+$/;
const HANDLE = /^[a-z0-9][a-z0-9_-]{0,36}$/;

/** Each caller as { name, files: [{ account, file }], agents? }. */
export function knowledgeCallers(site) {
  return (site.knowledge?.callers ?? []).map((c) => {
    if (c.name === RC_CALLER) return { name: c.name, files: [], agents: c.agents };
    return { name: c.name, files: c.files ?? [{ account: c.account, file: c.file }] };
  });
}

/** The ports of the control computer that the server's port must differ from. */
function usedPorts(site) {
  const t = site.site ?? {};
  const gw = t.gateway_port ?? 4000;
  const used = [
    ["site.port", t.port ?? 8080],
    ["site.preview_port", t.preview_port ?? 5173],
    ["site.gateway_port", gw],
    ["site.gateway_port + 1, the gateway's port for port jobs on a Mac", gw + 1],
    ["site.gateway_local_port", t.gateway_local_port],
    ["site.github_token_port, the GitHub token service's port", tokenPort(site)],
    ...FILTER_PORTS.map((x) => ["a port of the outgoing filter", x]),
  ];
  if (site.recursicachat) {
    const api = Number(new URL(site.recursicachat.url ?? RC_DEFAULTS.url).port || 80);
    used.push(["the RecursicaChat 2.0 server's port", api], ["the RecursicaChat 2.0 server's gateway listener", rcInstance(site.recursicachat).gatewayListenerPort]);
  }
  for (const n of site.nodes ?? []) {
    if (!n?.control) continue;
    for (const m of [...(n.servers ?? []), ...(n.models ?? [])]) used.push([`node ${n.name}'s model server`, m?.port]);
    used.push([`node ${n.name}'s job runner`, n.jobs?.port], [`node ${n.name}'s Kev-engine`, n.kev?.port]);
  }
  return used;
}

/** The problems with site.json's knowledge block, or none. */
export function knowledgeErrors(site = {}) {
  const k = site.knowledge;
  if (k === undefined) return [];
  if (!k || typeof k !== "object" || Array.isArray(k)) return ["knowledge must be an object: port and callers"];
  const errs = [];
  for (const key of Object.keys(k)) if (!["instance", "port", "callers"].includes(key)) errs.push(`knowledge.${key} is not a setting: instance, port and callers`);
  if (k.instance !== undefined && (typeof k.instance !== "string" || !INSTANCE.test(k.instance))) errs.push("knowledge.instance must be 2 to 16 lowercase letters and digits, starting with a letter");
  if (site.site?.tenant !== undefined && k.instance === undefined) errs.push("knowledge needs knowledge.instance on a stack with site.tenant: the cluster's own server serves the cluster's callers, and another stack's callers get a server of their own");
  if (site.site?.sealed === true && k.instance === undefined) errs.push("knowledge needs knowledge.instance on a sealed stack: its callers get a server of their own");
  const state = typeof k.instance === "string" && INSTANCE.test(k.instance) ? `${KNOWLEDGE_STATE}-${k.instance}` : KNOWLEDGE_STATE;
  if (!(Number.isInteger(k.port) && k.port >= 1024 && k.port <= 65535)) errs.push("knowledge.port must be a port number from 1024 to 65535: the server's port on 127.0.0.1");
  else {
    const hit = usedPorts(site).find(([, x]) => x === k.port);
    if (hit) errs.push(`knowledge.port (${k.port}) is already ${hit[0]}. Give the knowledge MCP server another port`);
  }
  if (!Array.isArray(k.callers) || !k.callers.length) return [...errs, "knowledge.callers must list each program that reads the skills, with the file for its key"];
  const names = new Set();
  const files = new Set();
  const taken = new Set([
    ...(site.recursicachat?.sessions ?? []).map((s) => s?.file),
    ...(site.recursicachat?.services ?? []).flatMap((s) => [s?.file, s?.file && `${String(s.file).replace(/\/[^/]*$/, "")}/${s.name}.gateway-key`]),
  ].filter(Boolean));
  k.callers.forEach((c, i) => {
    const at = `knowledge.callers[${i}]`;
    if (!c || typeof c !== "object" || Array.isArray(c)) return void errs.push(`${at} must be an object`);
    if (typeof c.name !== "string" || !NAME.test(c.name)) errs.push(`${at}.name must be 2 to 40 of a-z, 0-9 and -, starting with a letter`);
    else if (names.has(c.name)) errs.push(`${at}.name ${c.name} is listed twice`);
    else names.add(c.name);
    if (c.name === RC_CALLER) {
      // builder is no longer read, and knowledgeWarnings says so.
      for (const key of Object.keys(c)) if (!["name", "agents", "builder"].includes(key)) errs.push(`${at}.${key} is not a setting of the ${RC_CALLER} caller: name and agents. The kit keeps the server's key`);
      if (!site.recursicachat) errs.push(`${at}: the ${RC_CALLER} caller needs a recursicachat block, the server the kit registers the knowledge server on`);
      if (k.instance !== undefined) errs.push(`${at}: a second server (knowledge.instance) has no ${RC_CALLER} caller yet: the agent sync reads the first server's key`);
      if (!Array.isArray(c.agents) || !c.agents.length) errs.push(`${at}.agents must list the handles of the agents the knowledge server is granted to, such as ["betty"]`);
      // An agent the server doesn't have yet is no error: the sync grants the server to the agent once
      // the agent is on the server, and says so until then.
      else for (const h of c.agents) if (typeof h !== "string" || !HANDLE.test(h)) errs.push(`${at}.agents: ${JSON.stringify(h)} is not an agent's handle`);
      if (Array.isArray(c.agents) && new Set(c.agents).size !== c.agents.length) errs.push(`${at}.agents lists an agent twice`);
      return;
    }
    for (const key of Object.keys(c)) if (!["name", "account", "file", "files"].includes(key)) errs.push(`${at}.${key} is not a setting: name, and account and file, or files`);
    const copies = c.files !== undefined ? c.files : [{ account: c.account, file: c.file }];
    if (c.files !== undefined && (c.account !== undefined || c.file !== undefined)) errs.push(`${at}: give account and file, or files, not both`);
    if (!Array.isArray(copies) || !copies.length) return void errs.push(`${at}.files must list each account's { account, file }`);
    const accounts = new Set();
    copies.forEach((f, j) => {
      const fat = c.files !== undefined ? `${at}.files[${j}]` : at;
      if (!f || typeof f !== "object") return void errs.push(`${fat} must be { account, file }`);
      if (typeof f.account !== "string" || !ACCOUNT.test(f.account) || f.account === "root") errs.push(`${fat}.account must be the macOS or Linux account that runs the program, not root`);
      else if (accounts.has(f.account)) errs.push(`${fat}.account ${f.account} is listed twice`);
      else accounts.add(f.account);
      if (typeof f.file !== "string" || !FILE.test(f.file) || f.file.split("/").includes("..")) errs.push(`${fat}.file must be an absolute path`);
      else if (f.file.startsWith(`${KNOWLEDGE_EXPORTS}/`) || f.file.startsWith(`${KNOWLEDGE_STATE}/`) || f.file.startsWith(`${state}/`)) errs.push(`${fat}.file must be outside the knowledge server's folders`);
      else if (files.has(f.file)) errs.push(`${fat}.file is listed twice`);
      else if (taken.has(f.file)) errs.push(`${fat}.file is a RecursicaChat session or service file. Give the key a file of its own`);
      else files.add(f.file);
    });
  });
  return errs;
}

/**
 * The config check's warnings about the knowledge block: settings that still load, and that nothing
 * reads. The recursicachat caller's builder named the account earlier kits signed in as, to register
 * the knowledge server. Now only an admin registers it, and the kit signs in as no one.
 */
export function knowledgeWarnings(site = {}) {
  const callers = Array.isArray(site.knowledge?.callers) ? site.knowledge.callers : [];
  return callers.flatMap((c, i) => (c?.name === RC_CALLER && c.builder !== undefined
    ? [`knowledge.callers[${i}].builder is no longer read: an admin registers the knowledge server on RecursicaChat, and the kit signs in as no one. Remove builder from site.json, and remove the account from RecursicaChat`]
    : []));
}

function readSite(file) {
  if (!file || !fs.existsSync(file)) throw new Error(`No site.json at ${file ?? "(none given)"}.`);
  const site = JSON.parse(fs.readFileSync(file, "utf8"));
  const errs = knowledgeErrors(site);
  if (errs.length) throw new Error(`site.json: ${errs.join("; ")}`);
  return site;
}

export function main(argv = process.argv.slice(2), { out = (t) => process.stdout.write(t), log = console.error, platform = process.platform } = {}) {
  const [cmd, file] = argv;
  try {
    const site = readSite(file);
    if (cmd === "settings") {
      const i = knowledgeInstance(site, platform);
      out(site.knowledge ? `${site.knowledge.port}\n${i.server}\n${i.exporter}\n${i.state}\n${i.unit}\n${i.log}\n` : "\n");
      return 0;
    }
    if (cmd === "callers") {
      for (const c of knowledgeCallers(site)) {
        if (!c.files.length) out(`${c.name}\t-\t-\n`);
        for (const f of c.files) out(`${c.name}\t${f.account}\t${f.file}\n`);
      }
      return 0;
    }
    if (cmd === "recursicachat") {
      const c = knowledgeCallers(site).find((x) => x.name === RC_CALLER);
      if (c) out(`${knowledgeUrl(site)}\t${c.agents.join(",")}\n`);
      return 0;
    }
    log("usage: knowledge.mjs settings|callers|recursicachat <site.json>");
    return 2;
  } catch (e) {
    log(e.message);
    return 2;
  }
}

if (isMain(import.meta.url)) process.exitCode = main();
