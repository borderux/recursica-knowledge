#!/usr/bin/env node
// Turn one site.json into everything the kit installs. No dependencies: node only.
//
//   node render.mjs <site.json> <out dir>
//
// Writes:
//   litellm.yaml          the model gateway: every node's models, every route, fallbacks in order
//   kev-engines.txt       Kev-engine URLs, best first, comma-separated (Kev fails over in order)
//   services/<node>.json  the long-running services each node runs (setup-node.sh installs them)
//   app.env               APP_REPO / APP_REPO_GITHUB: the app the preview serves
//   job-nodes.txt         job runner URLs, best first (Porter sends each adapter port to the first with room)
//   porter.env            PORTER_OWNER, JOBD_ALLOWED_REPOS
//   tenant.env            TENANT, SUFFIX, COMPOSE_PROJECT_NAME, ports and DOCKER_CONTEXT for this stack
//   gateway.json          the gateway's front door: each agent's routes, cloud switch and cloud key
//
// Any number of nodes. Nothing here is specific to one deployment: that all lives in site.json,
// which is kept outside the repository.
//
// One site.json is one stack. A computer can hold several stacks, one per client (a tenant), each
// in its own folder with its own files, secrets, model gateway and Slack channel. site.tenant
// names the stack, and every container, volume, port and background job of the stack carries that
// name, so two stacks never share one. A client, demo or trial stack (site.kind "client", "demo" or
// "trial") must also run in its own Docker VM (site.docker_context), so no stack shares a Docker
// socket or network with another.
//
// A client or demo stack runs on computers picked for it (site.computers): one computer from the
// cluster's site.json, which is then the stack's control computer, or the whole cluster, whose
// control computer then runs the stack's gateway. The stack's site.json lists only those
// computers, so the stack's agents, jobs, models and Kev's model use only them. kit/stack-site.mjs
// writes such a site.json from the cluster's. A chosen computer's limits (nodes[].limits) make it
// act like a smaller computer, and placeStack() leaves out each model that does not fit.
import { OLLAMA_MODEL_SETTINGS, OLLAMA_SETTINGS, digestErrors, linuxOllamaErrors, linuxOllamaSpec, ollamaEnv, ollamaModelErrors, ollamaModelParams, ollamaSettingErrors, trialServer } from "./ollama.mjs";
import fs from "node:fs";
import net from "node:net";
import { peerAddress } from "./peers.mjs";
import { isMain } from "./main-module.mjs";
import { colimaPathErrors } from "./colima-paths.mjs";
export { AGENT_PORT, agentPeers, peerAddress } from "./peers.mjs";
import path from "node:path";
import { repoOf } from "./kev-data.mjs";
import { excludedLabelsErrors } from "./kev-labels.mjs";
import { isKevEngine, kevEngineErrors } from "./kev-engine.mjs";
import { DEFAULT_TOKEN_PORT, hasApps, validateApps, validateDataApp } from "../github/apps.mjs";
import { rustdeskErrors, rustdeskSpec } from "../rustdesk/rustdesk.mjs";
import { DEFAULT_STALL_MINUTES, MODEL_USE_SETTING } from "../gateway/rc-tasks.mjs";
import { replyCapErrors, replyCapWarnings, routeReplyCap } from "../gateway/reply-caps.mjs";
import { knowledgeErrors } from "./knowledge.mjs";
import { validateKeyInventory } from "./key-inventory-config.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

// Who pays for a stack's cloud keys: "operator", the company that runs the cluster, with a virtual
// card made for the client, or "client-byok", the client's own key. "border-ramp", the older name
// for "operator", still passes, so an existing site.json keeps working.
export const PAYERS = ["operator", "client-byok"];
export const payerOk = (p) => PAYERS.includes(p) || p === "border-ramp";

// The cluster's own stack has no site.tenant. site.stack_name names that stack: the stack's GitHub
// environment, and the stack's name in backups, Slack messages and logs. With no stack_name, the
// stack is named "cluster".
export const DEFAULT_STACK_NAME = "cluster";
export const clusterStackName = (site) => site?.site?.stack_name || DEFAULT_STACK_NAME;
// A stack's name: site.tenant for a client or demo stack, site.stack_name for the cluster's own.
export const stackName = (site) => site?.site?.tenant || clusterStackName(site);
// The stack's GitHub environment, which the "Deploy secrets" workflow names.
export const githubEnvironment = (site) => (site?.site?.tenant ? `client-${site.site.tenant}` : clusterStackName(site));
// Settings that served CircleChat 1.x, which the kit no longer runs. A site.json that still sets
// one keeps loading: the config check warns, and nothing reads the setting.
export const RETIRED_SETTINGS = [
  ["site.circlechat", (s) => s.site?.circlechat],
  ["site.check_account", (s) => s.site?.check_account],
  ["cloud_approvers", (s) => s.cloud_approvers],
  ["notify.slack", (s) => s.notify?.slack],
  ["notify.events", (s) => s.notify?.events],
  ["notify.people", (s) => s.notify?.people],
];
// updates.follow: how the kit checkout on each computer moves. "releases", the default, installs
// only approved kit releases (cluster/release-gate.mjs). "main" fast-forwards the checkout to each
// verified commit on main (cluster/follow-main.mjs). Only the cluster's own site.json sets updates.follow.
export const followsMain = (site) => site?.updates?.follow === "main";

// A backend is a cloud model unless it names a model on a computer in this site.json.
export function isCloud(backend, site) {
  const names = new Set((site.nodes ?? []).map((n) => n.name));
  const [node] = String(backend).split("/");
  return !names.has(node);
}

// The cloud model providers the gateway accepts, each with the sites the provider's API answers on.
// A key holds one secret: MODEL_KEY_<NAME> in the stack's GitHub environment. Azure also needs
// the deployment's address (api_base), and Bedrock the AWS region; a Bedrock key's secret is
// "<access key id>:<secret access key>". Vertex AI signs in with a service account file, which no
// single secret holds, so a model key cannot use Vertex AI.
export const PROVIDERS = {
  anthropic: ["api.anthropic.com"], openai: ["api.openai.com"], xai: ["api.x.ai"],
  gemini: ["generativelanguage.googleapis.com"], mistral: ["api.mistral.ai"], groq: ["api.groq.com"],
  deepseek: ["api.deepseek.com"], openrouter: ["openrouter.ai"],
  azure: [".openai.azure.com", ".services.ai.azure.com"], bedrock: [".amazonaws.com"], vertex_ai: [".googleapis.com"],
};
export const CLOUD_PREFIXES = Object.keys(PROVIDERS).map((p) => `${p}/`);
const PROVIDER_HOSTS = PROVIDERS;
export const EGRESS_BASE = [".github.com", ".githubusercontent.com", "registry.npmjs.org", "pypi.org", "files.pythonhosted.org"];

// The sites a stack's agents and port jobs may reach through the outgoing filter: GitHub, the npm
// and Python package registries, each other computer of the stack, and the sites in
// site.egress.allow. No cloud model provider is ever on the list: agents and jobs reach cloud
// models only through the gateway, which holds the keys.
export function egressAllow(site) {
  const out = new Set(EGRESS_BASE);
  out.add("host.docker.internal");
  for (const n of site.nodes ?? []) {
    if (n.address && n.address !== "host.docker.internal") out.add(n.address);
    if (n.tailnet_address) out.add(n.tailnet_address);   // port jobs on other computers reach the gateway here
  }
  for (const h of site.egress?.allow ?? []) out.add(h);
  return [...out].sort();
}

// The model servers a computer runs. site.json lists each server under the node's "servers", with
// the models the server serves:
//   { "id": "mlx", "kind": "mlx-lm", "port": 8081, "models": [{ "id": "qwen-32b", "model": "<name>", "memory_gb": 20 }] }
// A model on an Ollama server may also set its own context_length and keep_alive (kit/ollama.mjs).
// A model that can't think sets "thinking": false, on a server of any kind (thinkingErrors).
// A route or an agent names one model as "<node>/<server id>/<model id>". An older site.json lists
// "models" on the node instead, each with its own port; each model is then named "<node>/<model id>",
// and the port 11434 counts as an Ollama server named ollama.
export const SERVER_KINDS = { ollama: ["linux", "macos", "windows"], "mlx-lm": ["macos"] };
export function clusterModels(site) {
  const out = new Map();
  for (const n of site.nodes ?? []) {
    for (const sv of n.servers ?? []) {
      for (const m of sv.models ?? []) out.set(`${n.name}/${sv.id}/${m.id}`, { n, server: sv, m });
    }
    for (const m of n.models ?? []) {
      const id = m.port === 11434 ? "ollama" : `port-${m.port}`;
      out.set(`${n.name}/${m.id}`, { n, server: { id, kind: m.port === 11434 ? "ollama" : "openai-compatible", port: m.port }, m });
    }
  }
  return out;
}
// The cluster models the gateway reaches: every cluster model but those on a trial server, a Linux
// helper's Ollama server on 127.0.0.1 (kit/ollama.mjs).
export function gatewayModels(site) {
  return new Map([...clusterModels(site)].filter(([, { n, server }]) => !trialServer(n, server)));
}

// An Ollama server's own settings (kit/ollama.mjs OLLAMA_SETTINGS). The kit's Ollama service runs
// with each setting the server sets: on a Mac control computer (kit/lib.sh mac_services), and on a
// Linux helper (kit/setup-ollama.sh). A setting left out keeps Ollama's default.
export { OLLAMA_SETTINGS };

// The control computer's Ollama server, for the kit's Ollama service on a Mac: the port, and each
// setting from site.json as NAME=value. An older site.json names the server by port 11434, with no
// settings. null when the control computer runs no Ollama server.
export function ollamaService(site) {
  const n = (site.nodes ?? []).find((x) => x.control) ?? {};
  const sv = (n.servers ?? []).find((x) => x.kind === "ollama");
  if (!sv) return (n.models ?? []).some((m) => m.port === 11434) ? { port: 11434, env: [] } : null;
  return { port: sv.port, env: ollamaEnv(sv) };
}

// The secret that holds a key's value, in GitHub and in the gateway's secrets file.
export const keySecret = (name) => `MODEL_KEY_${name.toUpperCase().replace(/-/g, "_")}`;
const splitModel = (provider, model) => (String(model).startsWith(`${provider}/`) ? String(model).slice(provider.length + 1) : String(model));

// The stack's cloud keys, from site.model_keys. A stack with no model_keys block keeps working:
// the first cloud model in its routes becomes the key named default, which every agent uses, and
// the stack's ANTHROPIC_API_KEY becomes that key's secret (MODEL_KEY_DEFAULT).
export function modelKeys(site) {
  if (!cloudAllowed(site)) return {};
  if (site.model_keys) {
    return Object.fromEntries(Object.entries(site.model_keys).map(([name, k]) => [name, {
      provider: k.provider, model: splitModel(k.provider, k.model), agents: k.agents ?? [], secret: keySecret(name),
      ...(k.api_base ? { api_base: k.api_base } : {}), ...(k.api_version ? { api_version: k.api_version } : {}), ...(k.region ? { region: k.region } : {}),
    }]));
  }
  const cloud = Object.values(site.routes ?? {}).flat().find((b) => CLOUD_PREFIXES.some((p) => String(b).startsWith(p)));
  if (!cloud) return {};
  const provider = cloud.split("/")[0];
  return { default: { provider, model: splitModel(provider, cloud), agents: [], secret: keySecret("default") } };
}

// The key an agent uses: the key whose agents list names the agent, or else the key named default.
export function agentKey(keys, handle) {
  for (const [name, k] of Object.entries(keys)) if (k.agents.includes(handle)) return name;
  return keys.default ? "default" : null;
}

// What the gateway needs to know about each agent: the routes the agent's key may use (all routes
// unless site.agents lists some), the agent's cloud switch (on unless site.agents turns it off),
// and the agent's cloud key. A handle site.json never names gets nothing: the fallback has no route
// and no cloud model, and the router refuses the handle outright.
//
// Each agent on the RecursicaChat 2.0 server (agents.<handle>.recursicachat) gets a gateway handle of
// its own, rc-<handle>, with the agent's routes and cloud switch. The server's key and a 1.x agent's
// key never share a handle, so issuing one never ends the other (kit/rc-gateway-key.mjs).
// The agents on the RecursicaChat 2.0 server, and the gateway handle and provider each one gets.
export const RC_PREFIX = "rc-";
export const rcHandle = (h) => `${RC_PREFIX}${h}`;
export const rcProvider = (h) => `gw-${h}`;
export function rcAgents(site) {
  return Object.entries(site.agents && typeof site.agents === "object" ? site.agents : {})
    .filter(([, a]) => a && typeof a === "object" && a.recursicachat !== undefined).map(([h]) => h);
}
// A program in recursicachat.services with a gateway block gets a gateway handle of its own,
// svc-<name>, with only its block's routes, no cloud model, and the block's two caps: requests at
// once (max_parallel) and requests per day in the cluster's time zone (daily_requests). The router
// enforces both (gateway/router.mjs), and circlechat/rc-service.sh issues the handle's key.
export const SVC_PREFIX = "svc-";
export const svcHandle = (name) => `${SVC_PREFIX}${name}`;
// A program that only asks models: an entry with a gateway block and no agents. It drives no agent,
// so the server gets no service and no token for it, and its file is its gateway key file.
export const gatewayOnly = (s) => s?.agents === undefined && s?.gateway !== undefined;
// The file that holds the service's gateway key: beside the service's token file, in the same folder
// that belongs to root, and like the token file, the service account's own, mode 400. A program that
// only asks models keeps its key in its own file.
export const svcKeyFile = (s) => (gatewayOnly(s) ? String(s.file) : `${String(s.file).replace(/\/[^/]*$/, "")}/${s.name}.gateway-key`);
export function gatewayServices(site) {
  const list = site.recursicachat?.services;
  return (Array.isArray(list) ? list : []).filter((s) => s && typeof s === "object" && s.gateway !== undefined);
}

// The gateway health check (cluster/gateway-health.mjs): a root job on the control computer that
// sends one small chat request each hour through the cluster's own gateway, with a key of its own.
// The key's handle is svc-gateway-health: one route, no cloud model, one request at a time, and a
// small daily cap. site.json may set gateway_health: { "route": "<route>", "daily_requests": <int> };
// the route defaults to the first of site.json's routes whose every model is a cluster model, and the
// cap to 48 a day. The cluster's own stack alone gets the handle, and only with
// site.gateway_local_port, where root reaches the gateway. A service may not be named gateway-health.
export const HEALTH_NAME = "gateway-health";
export const HEALTH_HANDLE = svcHandle(HEALTH_NAME);
export const HEALTH_DAILY = 48;
export const HEALTH_MAX_DAILY = 1000;
// The health check's key: root's alone, mode 400, never in the owner's folders.
export const HEALTH_KEY_FILE = "/var/lib/agent-cluster/gateway-health.key";
const routeOnCluster = (site, r) => {
  const bs = Object.hasOwn(site.routes ?? {}, r) ? site.routes[r] : null;
  const cluster = gatewayModels(site);
  return Array.isArray(bs) && bs.length > 0 && bs.every((b) => cluster.has(b));
};
/** The health check's { route, daily_requests, url }, or null for a stack that gets no health check. */
export function gatewayHealth(site = {}) {
  const t = site.site ?? {};
  if (t.tenant !== undefined || t.gateway_local_port === undefined) return null;
  const g = site.gateway_health && typeof site.gateway_health === "object" ? site.gateway_health : {};
  const route = g.route ?? Object.keys(site.routes ?? {}).find((r) => routeOnCluster(site, r));
  if (!route) return null;
  return { route, daily_requests: g.daily_requests ?? HEALTH_DAILY, url: `http://127.0.0.1:${t.gateway_local_port}/v1` };
}
export function gatewayHealthErrors(site = {}) {
  const g = site.gateway_health;
  if (g === undefined) return [];
  if (!g || typeof g !== "object" || Array.isArray(g)) return ["gateway_health must be an object: route and daily_requests"];
  const errs = [];
  for (const k of Object.keys(g)) if (!["route", "daily_requests"].includes(k)) errs.push(`gateway_health.${k} is not a setting: route and daily_requests`);
  if (site.site?.tenant !== undefined) errs.push("gateway_health is for the cluster's own site.json only: the health check asks the cluster's own gateway");
  if (g.route !== undefined && !routeOnCluster(site, g.route)) errs.push(`gateway_health.route: ${JSON.stringify(g.route)} must be one of site.json's routes, with cluster models only`);
  if (g.daily_requests !== undefined && !(Number.isInteger(g.daily_requests) && g.daily_requests >= 1 && g.daily_requests <= HEALTH_MAX_DAILY)) errs.push(`gateway_health.daily_requests must be a whole number from 1 to ${HEALTH_MAX_DAILY}`);
  return errs;
}

// The address a computer's Kev-engine listens on: the --host in its kev-engine service's args (or
// the command of a service from before the kev block), or the computer's address when the engine
// listens on every address or names none.
export function kevHost(n) {
  const svc = (Array.isArray(n?.services) ? n.services : []).find((x) => x?.name === "kev-engine");
  const host = String(svc?.args ?? svc?.command ?? "").match(/--host[= ](\S+)/)?.[1];
  return !host || host === "0.0.0.0" || host === "::" ? n.address : host;
}
const LOOPBACK = (h) => /^(127\.|localhost$|::1$|\[::1\]$)/.test(String(h));
export const kevEngineUrl = (n) => { const h = kevHost(n); return `http://${String(h).includes(":") && !String(h).startsWith("[") ? `[${h}]` : h}:${n.kev.port}`; };
// The address the gateway, in Docker, reaches a computer's Kev-engine at. On a Mac control computer,
// an engine that listens on the Mac's loopback only is reached at host.docker.internal, as LiteLLM
// reaches the Mac's Ollama and the router the RecursicaChat server's listener: Colima passes
// host.docker.internal to the Mac's 127.0.0.1. Anywhere else the engine's own address, as Kev's
// other callers use it (kevEngineUrl).
const loopbackOnMacControl = (n) => n?.control === true && n?.os === "macos" && LOOPBACK(kevHost(n));
export const gatewayKevUrl = (n) => (loopbackOnMacControl(n) ? `http://host.docker.internal:${n.kev.port}` : kevEngineUrl(n));
// A service's Kev computers (gateway.kev), as gateway.json's list of engine URLs in the block's order:
// the router sends the service's Kev-engine requests to them, best first (gateway/router.mjs).
function svcKev(s, site) {
  const names = s.gateway?.kev;
  if (!Array.isArray(names) || !names.length) return {};
  const byName = new Map((site.nodes ?? []).map((n) => [n.name, n]));
  return { kev: names.map((name) => gatewayKevUrl(byName.get(name))) };
}

// A task's "Model use" setting on the RecursicaChat 2.0 server. The kit declares the setting to the
// server in a task-settings file (taskSettings, which recursicachat/install.sh installs as
// /etc/recursicachat/task-settings.json), and the gateway reads each task's choice from the server's
// gateway listener (gateway/rc-tasks.mjs). "Local, then cloud if significantly delayed" moves a task
// to the cloud after site.cloud_models.stall_minutes (15 by default) with no answer from the cluster.
// The server's text about a stalled task names the same number.
export const RC_GATEWAY_LISTENER_PORT = 3101;
export const RC_GATEWAY_KEY = "rc-tasks.key";
export const stallMinutes = (site = {}) => site.site?.cloud_models?.stall_minutes ?? DEFAULT_STALL_MINUTES;
export function taskSettings(site = {}) {
  return { settings: [structuredClone(MODEL_USE_SETTING)], stall_minutes: stallMinutes(site) };
}
// Work roles on the RecursicaChat 2.0 server, such as Designer or Researcher: an admin gives each
// person any number of them on the People page, and a service's question can name the roles that
// may answer it. They are apart from an account's access role (owner, admin, builder or member).
// site.json's recursicachat.work_roles lists them: roles; new_people, the roles each new account
// gets; and unlisted, roles that answer the questions they're on like any other but are never shown on
// a task, such as a role every question lists. The kit writes them to the server's work-roles file (workRoles, which recursicachat/install.sh
// installs as /etc/recursicachat/work-roles.json, CIRCLECHAT_WORK_ROLES_FILE). With no block, the
// server shows no roles. The checks are the server's own: the server turns the roles off on a bad file.
export const WORK_ROLES_MAX = 32;
export const WORK_ROLE_MAX_LENGTH = 40;
export function workRolesErrors(rc = {}) {
  const w = rc.work_roles;
  if (w === undefined) return [];
  const at = "recursicachat.work_roles";
  if (!isPlainObject(w)) return [`${at} must be an object: roles, the work roles people can hold, new_people, the roles each new account gets, and unlisted, the roles never shown on a task`];
  const errs = [];
  for (const k of Object.keys(w)) if (!["roles", "new_people", "unlisted"].includes(k)) errs.push(`${at}.${k} is not a setting: roles, new_people and unlisted`);
  if (!Array.isArray(w.roles) || w.roles.length < 1 || w.roles.length > WORK_ROLES_MAX) {
    errs.push(`${at}.roles must list 1 to ${WORK_ROLES_MAX} work roles, such as ["Designer", "Researcher"]`);
    return errs;
  }
  const seen = new Map();
  w.roles.forEach((r, i) => {
    if (typeof r !== "string" || r.length < 1 || r.length > WORK_ROLE_MAX_LENGTH || r.trim() !== r || /[\u0000-\u001f\u007f]/.test(r)) {
      return void errs.push(`${at}.roles[${i}] must be a role's name of 1 to ${WORK_ROLE_MAX_LENGTH} characters, with no space at either end, such as "Designer"`);
    }
    const key = r.toLowerCase();
    if (seen.has(key)) errs.push(`${at}.roles[${i}] ${JSON.stringify(r)} repeats roles[${seen.get(key)}]: list each role once, in any case`);
    else seen.set(key, i);
  });
  if (w.new_people !== undefined) {
    if (!Array.isArray(w.new_people)) errs.push(`${at}.new_people must list roles from roles, such as ["Designer"], or be left out for none`);
    else {
      const given = new Set();
      w.new_people.forEach((r, i) => {
        if (typeof r !== "string" || !w.roles.includes(r)) errs.push(`${at}.new_people[${i}] ${JSON.stringify(r)} is not in roles: each role a new account gets is one of roles, spelled the same way`);
        else if (given.has(r)) errs.push(`${at}.new_people[${i}] ${JSON.stringify(r)} is listed twice`);
        else given.add(r);
      });
    }
  }
  if (w.unlisted !== undefined) {
    if (!Array.isArray(w.unlisted)) errs.push(`${at}.unlisted must list roles from roles, such as ["Designer"], or be left out for none`);
    else {
      const given = new Set();
      w.unlisted.forEach((r, i) => {
        if (typeof r !== "string" || !w.roles.includes(r)) errs.push(`${at}.unlisted[${i}] ${JSON.stringify(r)} is not in roles: each role kept off tasks is one of roles, spelled the same way`);
        else if (given.has(r)) errs.push(`${at}.unlisted[${i}] ${JSON.stringify(r)} is listed twice`);
        else given.add(r);
      });
    }
  }
  return errs;
}
// The work-roles file's text, exactly as the server reads it, or null with no block: run.sh then
// starts the server with the roles off.
export function workRoles(site = {}) {
  const w = site.recursicachat?.work_roles;
  if (w === undefined) return null;
  // unlisted only when given, so a file without it reads exactly as before
  return { roles: [...w.roles], newPeople: [...(w.new_people ?? [])], ...(w.unlisted?.length ? { unlisted: [...w.unlisted] } : {}) };
}
// Internal apps on the RecursicaChat 2.0 server: sites of the team's own, each on its own address,
// that a signed-in person with a work role opens from the sidebar with a short-lived ticket the server
// signs. site.json's recursicachat.app_tickets lists them: [{ name, label, url }]. The kit writes the
// list to the server's app-tickets file (appTickets, which recursicachat/install.sh installs as
// /etc/recursicachat/app-tickets.json, and run.sh hands the server as CIRCLECHAT_APP_TICKETS), and
// makes the key that signs the tickets (CIRCLECHAT_APP_TICKET_KEY). With no block, there are no app
// links. The checks are the server's own: the server turns the feature off on a bad list.
export const APP_TICKETS_MAX = 20;
export const APP_TICKET_LABEL_MAX = 40;
export const APP_TICKET_NAME = /^[a-z0-9-]{1,32}$/;
export function appTicketsErrors(rc = {}) {
  const list = rc.app_tickets;
  if (list === undefined) return [];
  const at = "recursicachat.app_tickets";
  if (!Array.isArray(list) || list.length < 1 || list.length > APP_TICKETS_MAX) {
    return [`${at} must list 1 to ${APP_TICKETS_MAX} internal apps, each { "name", "label", "url" }, such as [{ "name": "reports", "label": "Reports", "url": "https://reports.example.ts.net" }], or be left out for none`];
  }
  const errs = [], seen = new Map();
  list.forEach((a, i) => {
    const ai = `${at}[${i}]`;
    if (!isPlainObject(a)) return void errs.push(`${ai} must be { "name", "label", "url" }`);
    for (const k of Object.keys(a)) if (!["name", "label", "url"].includes(k)) errs.push(`${ai}.${k} is not a setting: name, label and url`);
    if (typeof a.name !== "string" || !APP_TICKET_NAME.test(a.name)) errs.push(`${ai}.name must be 1 to 32 lowercase letters, digits and -, such as "reports": the app's ticket names it, and so does its public key's file, <name>-ticket.pub.pem`);
    else if (seen.has(a.name)) errs.push(`${ai}.name ${JSON.stringify(a.name)} repeats app_tickets[${seen.get(a.name)}]: list each app once`);
    else seen.set(a.name, i);
    if (typeof a.label !== "string" || a.label.length < 1 || a.label.length > APP_TICKET_LABEL_MAX || a.label.trim() !== a.label || /[\u0000-\u001f\u007f]/.test(a.label)) {
      errs.push(`${ai}.label must be the sidebar's name for the app, 1 to ${APP_TICKET_LABEL_MAX} characters, with no space at either end, such as "Reports"`);
    }
    let u = null;
    try { u = typeof a.url === "string" ? new URL(a.url) : null; } catch { u = null; }
    if (!u || u.protocol !== "https:" || u.username || u.password || u.search || u.hash || u.pathname !== "/" || !(a.url === u.origin || a.url === `${u.origin}/`)) {
      errs.push(`${ai}.url must be the app's https address alone, with no path or query, such as https://reports.example.ts.net`);
    }
  });
  return errs;
}
// The app-tickets file's text, exactly as the server reads it (each url its origin alone), or null with
// no block: run.sh then starts the server with no app links.
export function appTickets(site = {}) {
  const list = site.recursicachat?.app_tickets;
  if (list === undefined) return null;
  return list.map((a) => ({ name: a.name, label: a.label, url: new URL(a.url).origin }));
}
// The gateway's side: the server's gateway listener, on the Mac's 127.0.0.1, as the gateway's
// container reaches it (host.docker.internal, as LiteLLM reaches the Mac's Ollama), the key file in
// the gateway's state folder, the stall, and each agent's gateway name and handle on the server.
export function rcTaskSource(site = {}) {
  if (!site.recursicachat || typeof site.recursicachat !== "object") return null;
  return {
    url: `http://host.docker.internal:${rcInstance(site.recursicachat).gatewayListenerPort}`,
    key_file: `/state/${RC_GATEWAY_KEY}`,
    stall_minutes: stallMinutes(site),
    handles: Object.fromEntries(rcAgents(site).map((h) => [rcHandle(h), h])),
  };
}

// Each agent's share of a cluster model's slots: "slots" on the model in site.json, such as
// { "barb": 3, "betty": 1 }. A name in slots is an agent in site.json's agents, or a program in
// recursicachat.services with a gateway block. The gateway (gateway/router.mjs) holds a request whose
// agent already has its share in flight on the model until one of the agent's requests on the model
// ends. slotsAgents maps each gateway handle to the name whose share the handle's requests use: an
// agent's own handle and rc-<agent> use the agent's share, and svc-<name> uses the program's own share
// when a model's slots name the program, or else the share of the one agent the program drives. A
// program that drives several agents uses no agent's share. A handle whose name no model's slots
// name gets none, so a site.json without slots renders the gateway.json it rendered before.
export function slotNames(site) {
  const out = new Set();
  for (const { m } of clusterModels(site).values()) if (isPlainObject(m.slots)) for (const k of Object.keys(m.slots)) out.add(k);
  return out;
}
export function slotsAgents(site) {
  const named = slotNames(site);
  const out = {};
  if (!named.size) return out;
  for (const h of Object.keys(site.agents ?? {})) if (named.has(h)) { out[h] = h; out[rcHandle(h)] = h; }
  for (const s of gatewayServices(site)) {
    const one = Array.isArray(s.agents) && s.agents.length === 1 ? s.agents[0] : null;
    const name = named.has(s.name) ? s.name : one !== null && named.has(one) ? one : null;
    if (name !== null) out[svcHandle(s.name)] = name;
  }
  return out;
}
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// The config check's problems with each model's slots: each share a whole number above 0, each name
// an agent or a program with a gateway block, and the shares together no more than the server's
// parallel slots, when the server sets parallel. An mlx-lm server has one slot.
function slotsErrors(site) {
  const errs = [];
  const agents = new Set(Object.keys(isPlainObject(site.agents) ? site.agents : {}));
  const programs = new Set(gatewayServices(site).map((s) => s.name));
  for (const [b, { n, server, m }] of clusterModels(site)) {
    if (m.slots === undefined) continue;
    const where = `${(n.servers ?? []).includes(server) ? `node ${n.name}, server ${server.id}` : `node ${n.name}`}, model ${m.id}`;
    if (!isPlainObject(m.slots) || !Object.keys(m.slots).length) { errs.push(`${where}: slots must name at least one agent and its share of the model's slots, such as { "barb": 3, "betty": 1 }`); continue; }
    let sum = 0;
    for (const [name, v] of Object.entries(m.slots)) {
      if (!agents.has(name) && !programs.has(name)) errs.push(`${where}: slots.${name} names neither an agent in agents nor a program with a gateway block in recursicachat.services`);
      if (!Number.isInteger(v) || v < 1) errs.push(`${where}: slots.${name} must be a whole number above 0: the requests ${name} may have in flight on ${b} at once`);
      else sum += v;
    }
    const parallel = server.parallel ?? (server.kind === "mlx-lm" ? 1 : null);
    const why = server.parallel !== undefined ? "the server's parallel" : "an mlx-lm server answers one request at a time";
    if (Number.isInteger(parallel) && sum > parallel) errs.push(`${where}: slots add up to ${sum}, more than the model has: ${parallel} (${why}). The shares split the model's slots`);
  }
  return errs;
}

export function gatewayConfig(site) {
  const keys = modelKeys(site);
  const cluster = gatewayModels(site);
  const local = (b) => cluster.has(b);
  const all = Object.keys(site.routes ?? {});
  const handles = new Set([...Object.keys(site.agents ?? {}), ...Object.values(keys).flatMap((k) => k.agents)]);
  const entry = (h) => ({ routes: site.agents?.[h]?.routes ?? all, cloud: site.agents?.[h]?.cloud !== false, key: agentKey(keys, h) });
  const health = gatewayHealth(site);
  const agents = Object.fromEntries([
    ...[...handles].map((h) => [h, entry(h)]),
    ...rcAgents(site).map((h) => [rcHandle(h), entry(h)]),
    ...gatewayServices(site).map((s) => [svcHandle(s.name), { routes: s.gateway.routes, cloud: false, key: null, service: true, max_parallel: s.gateway.max_parallel, daily_requests: s.gateway.daily_requests, ...svcKev(s, site) }]),
    // The gateway health check's key: one route, one request at a time, a small daily cap (gatewayHealth).
    ...(health ? [[HEALTH_HANDLE, { routes: [health.route], cloud: false, key: null, service: true, max_parallel: 1, daily_requests: health.daily_requests }]] : []),
  ].sort(([a], [b]) => a.localeCompare(b)));
  // The name whose share of a model's slots each handle's requests use (slotsAgents).
  for (const [h, name] of Object.entries(slotsAgents(site))) if (agents[h]) agents[h].slots_agent = name;
  const services = gatewayServices(site).length > 0 || health !== null;
  const rcTasks = rcTaskSource(site);
  return {
    // The stack's permission for cloud models. The gateway keeps every request on the cluster
    // without it, whatever a task's setting says.
    cloud_allowed: cloudAllowed(site),
    // A sealed stack's spend log keeps only the count and timing fields (gateway/router.mjs countsOnly),
    // and so does any other client or demo stack's own gateway (ownGateway): only root reads its log,
    // in the gateway's home folder, and nothing on the cluster sums it.
    ...(ownGateway(site) ? { log: "counts" } : {}),
    agents,
    // The day a service's daily_requests counts: midnight to midnight in the cluster's time zone,
    // site.timezone, or the control computer's own time zone, as for the cluster's reboot times.
    ...(services ? { timezone: site.site?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
    fallback: { routes: [], cloud: false, key: null },
    keys: Object.fromEntries(Object.entries(keys).map(([name, k]) => [name, { model: `key/${name}`, provider: k.provider }])),
    // Each route, and each cluster model, which an agent may also name as a route of its own.
    routes: Object.fromEntries([
      // a route's cluster models in order, for the spend log's estimate of the wait at a model server,
      // and the cap on a reply's length from site.json's reply_caps (gateway/reply-caps.mjs)
      ...Object.entries(site.routes ?? {}).map(([r, bs]) => [r, { local: bs.some(local), models: bs.filter(local), ...(bs.some(local) && routeReplyCap(site, r) !== undefined ? { reply_cap: routeReplyCap(site, r) } : {}) }]),
      // a cluster model an agent names as its route: the largest cap of the routes that list it
      ...[...cluster.keys()].map((b) => {
        const caps = Object.entries(site.routes ?? {}).filter(([, bs]) => bs.includes(b)).map(([r]) => routeReplyCap(site, r));
        return [b, { local: true, ...(caps.length && caps.every((c) => c !== undefined) ? { reply_cap: Math.max(...caps) } : {}) }];
      }),
    ]),
    // The server and the model behind each name LiteLLM reports, for the spend log.
    models: Object.fromEntries([
      // and the server's parallel setting, the slots a model has: an mlx-lm server answers one at a time
      // and a model that can't think, so the gateway drops a request to think on its routes,
      // and each agent's share of the model's slots, which the gateway enforces (slotsAgents)
      ...[...cluster].map(([b, { n, server, m }]) => [b, { server: `${n.name}/${server.id}`, kind: server.kind, model: m.model, parallel: server.parallel ?? (server.kind === "mlx-lm" ? 1 : null), ...(m.thinking === false ? { thinking: false } : {}), ...(isPlainObject(m.slots) ? { slots: { ...m.slots } } : {}) }]),
      ...Object.values(keys).map((k) => [`${k.provider}/${k.model}`, { server: k.provider, kind: "cloud", model: k.model }]),
    ]),
    // The other computers, whose port jobs use the gateway over Tailscale.
    nodes: (site.nodes ?? []).filter((n) => !n.control && n.address !== "host.docker.internal").map((n) => n.address),
    // Each task's Model use setting, from the RecursicaChat 2.0 server.
    ...(rcTasks ? { recursicachat_tasks: rcTasks } : {}),
  };
}

const AGENT = /^[a-z0-9][a-z0-9._-]{0,39}$/;
// The public knowledge repo. A client stack that still uses the public repo never gets Alan's push
// access, so no client detail reaches a public pull request.
const PUBLIC_KNOWLEDGE = /borderux\/recursica-knowledge(\.git)?$/;

// The ports agents and port jobs may use through the outgoing filter: web (80, 443), the job runner
// (7400), Kev's model (8009) and the gateway. A model server's own port is never on the list:
// Ollama's API, for one, deletes and downloads models. Only the gateway reaches a model server,
// and the gateway does not use the filter.
export const FILTER_PORTS = [80, 443, 7400, 8009];
export function modelServerPorts(site = {}) {
  const out = new Set();
  for (const n of site.nodes ?? []) for (const m of [...(n.servers ?? []), ...(n.models ?? [])]) if (Number.isInteger(m.port)) out.add(m.port);
  return out;
}
// The GitHub token service's port (github/token-service.mjs), for a stack with an agent's app or the Kev notes push's app.
export const tokenPort = (site = {}) => (hasApps(site) ? site.site?.github_token_port ?? DEFAULT_TOKEN_PORT : null);
export function filterPorts(site = {}) {
  const model = modelServerPorts(site);
  return [...new Set([...FILTER_PORTS, site.site?.gateway_port ?? 4000, tokenPort(site)])].filter((p) => p && !model.has(p));
}

// app.env, porter.env and tenant.env: one KEY=value line for each setting. The kit's shell scripts
// read each file with kit/env-file.sh, which never runs a value. A value with a line break would
// add a line of its own, so render refuses the value.
export class EnvValueError extends Error {}
export function envFile(lines) {
  for (const l of lines) {
    const key = l.slice(0, l.indexOf("="));
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new EnvValueError(`${key || l.slice(0, 40)} is not a setting name`);
    if (/[\r\n\0]/.test(l)) throw new EnvValueError(`the value for ${key} holds a line break: remove the line break from site.json`);
  }
  return lines.join("\n") + "\n";
}

// The config check's warnings: settings that still work, and that a later release removes, and a
// computer the other cluster agents can't reach. A warning never stops the setup.
export const warnings = (site = {}) => [
  ...replyCapWarnings(site, (b) => !CLOUD_PREFIXES.some((p) => String(b).startsWith(p))),
  ...RETIRED_SETTINGS.filter(([, get]) => get(site) !== undefined)
    .map(([name]) => `${name} is no longer read, since the kit no longer runs CircleChat 1.x. Remove ${name} from site.json`),
  ...((site.nodes ?? []).length > 1 ? site.nodes.filter((n) => !peerAddress(n)) : [])
    .map((n) => `node ${n.name}: no other computer's cluster agent can reach ${n.name}, so nothing watches ${n.name}. Set tailnet_address for ${n.name} to the computer's Tailscale address`),
];

export function squidConf(site = {}) {
  return `# Written by circlechat/kit/render.mjs. Each stack's outgoing filter.
http_port 3128
pid_filename none
acl allowed dstdomain "/etc/egress/allow.txt"
# IP addresses, such as another computer's Tailscale address (100.x): name rules never match one.
acl allowed_ips dst "/etc/egress/allow-ips.txt"
acl allow_once dstdomain "/etc/egress/allow-once.txt"
# The blocked page agents see lives in the templates folder; Squid looks there for every page.
error_directory /usr/share/squid/errors/templates
acl Safe_ports port ${filterPorts(site).join(" ")}
http_access deny !Safe_ports
http_access allow allowed
http_access allow allowed_ips
http_access allow allow_once
deny_info ERR_EGRESS_BLOCKED all
http_access deny all
logformat egress %ts %>a %rm %ru %>Hs %Ss
access_log stdio:/var/log/egress/access.log logformat=egress
cache deny all
via off
forwarded_for delete
`;
}

// Personal information masking: the model gateway removes names, email addresses, phone numbers
// and similar details from each request before the request reaches a cloud model (Presidio).
// On by default for a client stack with cloud models; then the agents reach cloud models only
// through the gateway, never directly.
export function maskPii(site) {
  if (!cloudAllowed(site)) return false;
  const v = site.privacy?.mask_pii;
  return v === undefined ? site.site?.kind === "client" : v === true;
}

// A stack may call cloud models unless it is a client or demo stack without a recorded permission.
// A cloud key comes with billing, so a demo needs the same record as a client: who granted the
// permission, the date and who pays.
export const NEEDS_PERMISSION = ["client", "demo"];
// site.sealed: true marks a stack whose material must stay on the cluster and reach no other stack.
// The site check then refuses everything that would carry any of it out: a cloud model or key, Kev,
// a usage export, Slack notices and backups. The gateway's spend log keeps a fixed list of count and
// timing fields, and LiteLLM logs no message (gatewayConfig, render).
export const sealed = (site) => site.site?.sealed === true;
// A client or demo stack's model gateway runs under an account of its own, in a Colima VM of its
// own, with every file of it in a folder of its own (gateway/install-tenant.sh), so the owner's
// account reads none of its traffic, keys or logs. Two kinds of stack get such a gateway: a sealed
// stack, and a client or demo stack that sets site.gateway_local_port, the port its own RecursicaChat
// server reaches the gateway at. setup-host.sh starts no gateway for either kind. The names, from
// site.tenant, such as "acme" (a dash in the tenant becomes an underscore in the account):
//   account  _gateway_acme
//   folder   /opt/gateway-acme                     root:wheel 755: bin/ and home/
//   home     /opt/gateway-acme/home                the account's own, mode 700: the VM and every file below
//   state    /opt/gateway-acme/home/state          the router's keys: the GW_STATE a caller passes to
//                                                  rc-sync.sh and rc-service.sh
//   logs     /opt/gateway-acme/home/logs           the spend log in gateway/, and the VM's colima.log
//   label    io.recursica.gateway-acme             the VM's launchd job is <label>-colima
//   profile  gw                                    the Colima VM, short for its socket paths (kit/colima-paths.mjs)
// The router's agents' port is site.gateway_local_port, on the Mac's 127.0.0.1 only.
export const ownGateway = (site = {}) => typeof site.site?.tenant === "string" && site.site.tenant !== "" && (sealed(site) || site.site?.gateway_local_port !== undefined);
export const SEALED_TENANT_MAX = 16;
/** The names of a client or demo stack's own gateway (ownGateway), or null for any other stack. */
export function tenantGateway(site = {}) {
  if (!ownGateway(site)) return null;
  const tenant = site.site.tenant;
  const base = `/opt/gateway-${tenant}`;
  const home = `${base}/home`;
  return {
    tenant,
    base,
    bin: `${base}/bin`,
    home,
    state: `${home}/state`,
    logs: `${home}/logs`,
    app: `${home}/app`,
    account: `_gateway_${tenant.replace(/-/g, "_")}`,
    label: `io.recursica.gateway-${tenant}`,
    // A short profile: the VM's socket paths have a length limit (kit/colima-paths.mjs).
    profile: "gw",
    port: site.site?.gateway_local_port ?? null,
  };
}
/** A sealed stack's gateway names (tenantGateway). Null for a stack that is not sealed. */
export const sealedGateway = (site = {}) => (sealed(site) ? tenantGateway(site) : null);
// A client or demo stack's own gateway that is not sealed (ownGateway). Unlike a sealed stack, the
// stack may reach Kev: a program's gateway.kev, and kev_labels, which stay in the stack
// (svcKevLabelsErrors). Like a sealed stack, the gateway holds no cloud key: install-tenant.sh gives
// it an empty secrets file, and the cluster's models only.
export function tenantGatewayErrors(site = {}) {
  if (!ownGateway(site) || sealed(site)) return [];
  const t = site.site;
  const errs = [];
  const why = "a client or demo stack's gateway under its own account (site.gateway_local_port, gateway/install-tenant.sh)";
  if (t.tenant.length > SEALED_TENANT_MAX) errs.push(`site.tenant must be at most ${SEALED_TENANT_MAX} characters with site.gateway_local_port: the gateway's account and folder carry it`);
  else for (const e of colimaPathErrors("site.tenant", tenantGateway(site).home, tenantGateway(site).profile)) errs.push(e);
  if (t.cloud_models?.allowed === true) errs.push(`site.cloud_models.allowed must not be true: ${why} uses the cluster's models only`);
  if (site.model_keys !== undefined) errs.push(`model_keys must be left out: ${why} has no cloud key`);
  for (const [r, bs] of Object.entries(site.routes ?? {})) for (const b of Array.isArray(bs) ? bs : []) if (CLOUD_PREFIXES.some((p) => String(b).startsWith(p))) errs.push(`routes.${r} names the cloud model ${b}, and ${why} has no cloud key`);
  if (site.privacy?.mask_pii === true) errs.push(`privacy.mask_pii must be left out: it masks cloud calls, and ${why} makes none`);
  return errs;
}
export function sealedErrors(site = {}) {
  const t = site.site ?? {};
  if (t.sealed === undefined) return [];
  if (typeof t.sealed !== "boolean") return ["site.sealed must be true or false"];
  if (!t.sealed) return [];
  const errs = [];
  const no = (what, why) => errs.push(`site.sealed: ${what} ${why}`);
  if (!t.tenant || !NEEDS_PERMISSION.includes(t.kind)) no("a sealed stack", "is a client or demo stack: set site.tenant and site.kind");
  // The gateway's account and folder carry the tenant, and the VM's socket paths have a length limit.
  if (typeof t.tenant === "string" && t.tenant.length > SEALED_TENANT_MAX) no("site.tenant", `must be at most ${SEALED_TENANT_MAX} characters: the gateway's account and folder carry it`);
  if (typeof t.tenant === "string" && t.tenant) {
    const g = sealedGateway(site);
    for (const e of colimaPathErrors("site.tenant", g.home, g.profile)) errs.push(`site.sealed: ${e}`);
  }
  if (t.gateway_local_port === undefined) no("site.gateway_local_port", "must be set: a sealed stack's gateway listens there, on 127.0.0.1 only (gateway/install-sealed.sh)");
  if (t.cloud_models?.allowed === true) no("site.cloud_models.allowed", "must not be true: a sealed stack uses the cluster's models only");
  if (site.model_keys !== undefined) no("model_keys", "must be left out: a sealed stack has no cloud key");
  for (const [r, bs] of Object.entries(site.routes ?? {})) for (const b of Array.isArray(bs) ? bs : []) if (CLOUD_PREFIXES.some((p) => String(b).startsWith(p))) no(`routes.${r}`, `names the cloud model ${b}`);
  if (site.privacy?.mask_pii === true) no("privacy.mask_pii", "must be left out: it masks cloud calls, and a sealed stack has none");
  if (site.backup !== undefined) no("backup", "must be left out: a sealed stack has no backups");
  if (t.slack_channel_id !== undefined) no("site.slack_channel_id", "must be left out: a sealed stack posts nothing to Slack");
  if (site.notify !== undefined) no("notify", "must be left out: a sealed stack posts nothing to Slack");
  // Its server lets in only Google accounts of one domain: the kit's run.sh turns password sign-in off.
  if (site.recursicachat && !site.recursicachat.google_domain) no("recursicachat.google_domain", "must be set: a sealed stack's server lets in only that domain's Google accounts, and no password");
  (site.recursicachat?.services ?? []).forEach((v, i) => {
    if (v?.gateway?.kev !== undefined) no(`recursicachat.services[${i}].gateway.kev`, "must be left out: nothing of a sealed stack reaches Kev");
    if (v?.health_report !== undefined) no(`recursicachat.services[${i}].health_report`, "must be left out: a sealed stack exports no usage");
    if (v?.kev_labels !== undefined) no(`recursicachat.services[${i}].kev_labels`, "must be left out: nothing of a sealed stack reaches Kev");
  });
  return errs;
}

// site.kind "trial": a short-lived stack for guests, in a VM of its own, made and torn down by the
// harness's trial setup. Nothing of a trial may leave it or outlive it, so the site check refuses,
// as a sealed stack's does, each setting that would carry any of it out or keep it: a cloud model
// or key, backups, Kev (a program's Kev-engine route and Kev labels), Slack (as a sealed stack's), a
// data repo and the usage export. Its RecursicaChat server has no Google sign-in: it runs inside the
// trial's VM, where guests sign in with generated passwords made through the admin API, and no one
// signs up (recursicachat/render.mjs TRIAL_REFUSED). Its Forgejo is local-only: no one signs in, and
// it is never served (forgejo/render.mjs). A trial is never sealed: its walls are its VM's.
export const trial = (site) => site?.site?.kind === "trial";
export function trialErrors(site = {}) {
  if (!trial(site)) return [];
  const errs = [];
  const no = (what, why) => errs.push(`site.kind trial: ${what} ${why}`);
  if (site.site?.cloud_models?.allowed === true) no("site.cloud_models.allowed", "must not be true: a trial uses the cluster's models only");
  if (site.model_keys !== undefined) no("model_keys", "must be left out: a trial has no cloud key");
  for (const [r, bs] of Object.entries(site.routes ?? {})) for (const b of Array.isArray(bs) ? bs : []) if (isCloud(b, site)) no(`routes.${r}`, `names the cloud model ${b}`);
  if (site.privacy?.mask_pii === true) no("privacy.mask_pii", "must be left out: it masks cloud calls, and a trial makes none");
  if (site.backup !== undefined) no("backup", "must be left out: a trial has no backups, and its teardown deletes it");
  if (site.recursicachat !== undefined && site.recursicachat?.backups !== false) no("recursicachat.backups", "must be false: a trial has no backups, and its teardown deletes it");
  if (site.site?.slack_channel_id !== undefined) no("site.slack_channel_id", "must be left out: a trial posts nothing to Slack");
  if (site.notify !== undefined) no("notify", "must be left out: a trial posts nothing to Slack");
  if (site.recursicachat?.google_client_id !== undefined) no("recursicachat.google_client_id", "must be left out: a trial's server has no Google sign-in; guests sign in with passwords");
  if (site.recursicachat?.google_domain !== undefined) no("recursicachat.google_domain", "must be left out: a trial's server has no Google sign-in; guests sign in with passwords");
  if (site.data !== undefined) no("data", "must be left out: a trial has no data repo, and nothing of it trains anything");
  (site.recursicachat?.services ?? []).forEach((v, i) => {
    if (v?.gateway?.kev !== undefined) no(`recursicachat.services[${i}].gateway.kev`, "must be left out: nothing of a trial reaches Kev");
    if (v?.kev_labels !== undefined) no(`recursicachat.services[${i}].kev_labels`, "must be left out: nothing of a trial reaches Kev");
    if (v?.health_report !== undefined) no(`recursicachat.services[${i}].health_report`, "must be left out: a trial exports no usage");
  });
  return errs;
}

export function cloudAllowed(site) {
  if (trial(site)) return false;
  if (!NEEDS_PERMISSION.includes(site.site?.kind)) return true;
  return site.site?.cloud_models?.allowed === true;
}
const kindWord = (site) => (["demo", "trial"].includes(site.site?.kind) ? site.site.kind : "client");

// "thinking": false marks a model that can't think. Ollama refuses a request to think for such a
// model, so the gateway drops a request's reasoning settings on the model's routes (gateway/router.mjs,
// REASONING_SETTINGS). A model that leaves it out, or sets true, gets them as sent.
const thinkingErrors = (m, where) => (m.thinking === undefined || typeof m.thinking === "boolean" ? [] : [`${where}: thinking must be true or false: false for a model that can't think, so the gateway drops a request to think`]);

// One node's model servers: each server's kind, port and models, and whether the models the
// node loads fit the memory the node gives its models (model_memory_gb).
function serverErrors(n, { leaveOut = false } = {}) {
  const errs = [];
  const servers = n.servers ?? [];
  if (n.servers !== undefined && !Array.isArray(n.servers)) return [`node ${n.name}: servers must be a list`];
  if (servers.length && n.models?.length) errs.push(`node ${n.name}: list the models under servers, not also under models`);
  const ids = new Set(), ports = new Map([[n.kev?.port, "kev"], [n.jobs?.port, "jobs"]]);
  for (const sv of servers) {
    const where = `node ${n.name}, server ${sv.id}`;
    if (!SLUG.test(sv.id ?? "")) errs.push(`node ${n.name}: server id "${sv.id}" must be a slug`);
    if (ids.has(sv.id)) errs.push(`node ${n.name}: server id "${sv.id}" is used twice`);
    ids.add(sv.id);
    if (!SERVER_KINDS[sv.kind]) errs.push(`${where}: kind must be ${Object.keys(SERVER_KINDS).join(" or ")}`);
    else if (!SERVER_KINDS[sv.kind].includes(n.os)) errs.push(`${where}: an ${sv.kind} server runs only on ${SERVER_KINDS[sv.kind].join(", ")}, and this node is ${n.os}`);
    if (!Number.isInteger(sv.port)) errs.push(`${where}: port must be a number`);
    else if (ports.has(sv.port)) errs.push(`${where}: port ${sv.port} is already used by ${ports.get(sv.port)}`);
    else ports.set(sv.port, `server ${sv.id}`);
    errs.push(...ollamaSettingErrors(n, sv, where));
    if (!Array.isArray(sv.models) || !sv.models.length) { errs.push(`${where}: models must list at least one model`); continue; }
    // mlx-lm's server holds one model at a time: run one server for each model.
    if (sv.kind === "mlx-lm" && sv.models.length > 1) errs.push(`${where}: an mlx-lm server serves one model. Run one mlx-lm server, on its own port, for each model`);
    const mids = new Set();
    for (const m of sv.models) {
      if (!SLUG.test(m.id ?? "")) errs.push(`${where}: model id "${m.id}" must be a slug`);
      if (mids.has(m.id)) errs.push(`${where}: model id "${m.id}" is used twice`);
      mids.add(m.id);
      if (!m.model) errs.push(`${where}, model ${m.id}: model is required, the name the server knows the model by`);
      if (!(m.memory_gb > 0)) errs.push(`${where}, model ${m.id}: memory_gb must be the memory the model needs, in GB`);
      errs.push(...ollamaModelErrors(sv, m, `${where}, model ${m.id}`));
      errs.push(...digestErrors(sv, m, `${where}, model ${m.id}`));
      errs.push(...thinkingErrors(m, `${where}, model ${m.id}`));
    }
  }
  for (const m of n.models ?? []) errs.push(...thinkingErrors(m, `node ${n.name}, model ${m.id}`));
  for (const m of n.models ?? []) errs.push(...digestErrors(null, m, `node ${n.name}, model ${m.id}`));
  // A model's own context_length and keep_alive need the model under an Ollama server.
  for (const m of n.models ?? []) {
    const set = OLLAMA_MODEL_SETTINGS.filter((k) => m[k] !== undefined);
    if (set.length) errs.push(`node ${n.name}, model ${m.id}: ${set.join(" and ")} ${set.length > 1 ? "need" : "needs"} the model under an Ollama server in servers, as circlechat/README.md, "Model servers", shows`);
  }
  errs.push(...linuxOllamaErrors(n));
  // Every model a node lists stays loaded, so agents can use several at once. The models must fit.
  // A model with its own keep_alive, which unloads when idle, still counts: each time the model
  // loads, it needs its memory beside the models that stay loaded. Without that room, Ollama
  // unloads another idle model to load it, even one set to stay loaded.
  // An Ollama server with max_loaded_models keeps only that many models loaded at one time, so the
  // check counts the server's largest max_loaded_models models.
  const kept = [];
  const held = (sv) => {
    const ms = (sv.models ?? []).map((m) => [`${sv.id}/${m.id}`, m.memory_gb]);
    const k = sv.kind === "ollama" && Number.isInteger(sv.max_loaded_models) && sv.max_loaded_models > 0 ? sv.max_loaded_models : null;
    if (!k || k >= ms.length) return ms;
    kept.push(`server ${sv.id} keeps ${k} of its ${ms.length} models loaded (max_loaded_models)`);
    return [...ms].sort((a, b) => (b[1] > 0 ? b[1] : 0) - (a[1] > 0 ? a[1] : 0)).slice(0, k);
  };
  const loaded = [...servers.flatMap(held), ...(n.models ?? []).map((m) => [m.id, m.memory_gb])];
  if (servers.length && !(n.model_memory_gb > 0)) errs.push(`node ${n.name}: model_memory_gb must be the memory, in GB, this computer gives its models`);
  // A stack on picked computers leaves out each model that does not fit, instead (placeStack).
  if (n.model_memory_gb > 0 && !leaveOut) {
    const sized = loaded.filter(([, gb]) => gb > 0);
    const total = sized.reduce((a, [, gb]) => a + gb, 0);
    if (total > n.model_memory_gb) {
      errs.push(`node ${n.name}: the loaded models need ${total} GB, and the node gives its models ${n.model_memory_gb} GB (model_memory_gb): ${sized.map(([id, gb]) => `${id} ${gb} GB`).join(", ")}${kept.length ? `. ${kept.join(", ")}` : ""}`);
    }
  }
  return errs;
}

// The computers picked for a client or demo stack (site.computers), and each one's limits. With the
// cluster's own site.json, also checks the stack's computers against the cluster's.
const LIMITS = { cpus: (v) => Number.isInteger(v) && v > 0, memory_gb: (v) => v > 0, model_memory_gb: (v) => v > 0 };
function computersErrors(site, cluster) {
  const errs = [];
  const t = site.site ?? {};
  const nodes = site.nodes ?? [];
  for (const n of nodes) {
    if (n.limits === undefined) continue;
    if (t.computers === undefined) { errs.push(`node ${n.name}: limits apply to a client or demo stack's computers, so set site.computers too`); continue; }
    if (typeof n.limits !== "object" || n.limits === null) { errs.push(`node ${n.name}: limits must be an object`); continue; }
    for (const [k, v] of Object.entries(n.limits)) {
      if (!LIMITS[k]) errs.push(`node ${n.name}: limits.${k} is not a limit. Use ${Object.keys(LIMITS).join(", ")}`);
      else if (!LIMITS[k](v)) errs.push(`node ${n.name}: limits.${k} must be a positive number${k === "cpus" ? " of whole cores" : ", in GB"}`);
    }
  }
  if (t.computers === undefined) return errs;
  if (!t.tenant) errs.push("site.computers is for a client or demo stack: set site.tenant too");
  const one = Array.isArray(t.computers) && t.computers.length === 1 && typeof t.computers[0] === "string";
  if (t.computers !== "cluster" && !one) return [...errs, 'site.computers must be "cluster", or a list of one computer\'s name, such as ["machine-1"]'];
  const names = nodes.map((n) => n.name);
  if (one) {
    const [name] = t.computers;
    const extra = names.filter((x) => x !== name);
    if (extra.length) errs.push(`site.computers picks ${name}, so list only ${name} in nodes, not ${extra.join(", ")}`);
    const me = nodes.find((n) => n.name === name);
    if (!me) errs.push(`site.computers picks ${name}, and nodes has no ${name}`);
    else if (!me.control) errs.push(`node ${name}: the stack's one computer is the stack's control computer, so set "control": true`);
  }
  if (!cluster) return errs;
  // The cluster's own site.json: the computers it lists, and what the cluster's own stack uses.
  const theirs = new Map((cluster.nodes ?? []).map((n) => [n.name, n]));
  for (const n of nodes) {
    const c = theirs.get(n.name);
    if (!c) { errs.push(`node ${n.name} is not a computer in the cluster's site.json`); continue; }
    if (n.jobs && c.jobs && n.jobs.port === c.jobs.port) errs.push(`node ${n.name}: jobs.port ${n.jobs.port} is the cluster's own job runner's port. Give the stack's job runner another port`);
  }
  if (t.computers === "cluster") {
    const missing = [...theirs.keys()].filter((x) => !names.includes(x));
    if (missing.length) errs.push(`site.computers is "cluster", so list every computer of the cluster: ${missing.join(", ")} missing`);
    const control = (cluster.nodes ?? []).find((n) => n.control)?.name;
    const mine = nodes.find((n) => n.control)?.name;
    if (control && mine && control !== mine) errs.push(`site.computers is "cluster", so the cluster's control computer, ${control}, is the stack's control computer, not ${mine}`);
  }
  const cs = cluster.site ?? {};
  const theirPorts = { port: cs.port ?? 8080, preview_port: cs.preview_port ?? 5173, gateway_port: cs.gateway_port ?? 4000 };
  for (const [k, v] of Object.entries(theirPorts)) if ((t[k] ?? theirPorts[k]) === v) errs.push(`site.${k} ${v} is the cluster's own stack's port. Give the stack another port`);
  // Two token services on one computer need two ports.
  if (hasApps(site) && hasApps(cluster) && tokenPort(site) === tokenPort(cluster)) errs.push(`site.github_token_port ${tokenPort(site)} is the cluster's own stack's port. Give the stack another port`);
  return errs;
}

// A client or demo stack's models on its picked computers. Each computer gives the stack's models
// the smaller of model_memory_gb and limits.model_memory_gb. Each model that does not fit, in the
// order site.json lists them, is left out, then each route and each agent's routes drop it.
// An agent whose routes all go uses every route the stack has left. Returns the stack's site.json
// without those models, a note for each one left out, and an error when no model is left.
export function placeStack(site) {
  const out = structuredClone(site);
  const notes = [], errs = [];
  if (!site.site?.computers) return { site: out, notes, errs };
  const gone = new Set();
  for (const n of out.nodes ?? []) {
    const rooms = [n.model_memory_gb, n.limits?.model_memory_gb].filter((v) => v > 0);
    if (!rooms.length) continue;
    const room = Math.min(...rooms);
    let used = 0;
    const fits = (backend, m) => {
      const gb = m.memory_gb > 0 ? m.memory_gb : 0;
      if (used + gb <= room) { used += gb; return true; }
      gone.add(backend);
      notes.push(`Left out ${backend}: the model needs ${gb} GB, and ${n.name} has ${room - used} GB left of the ${room} GB it gives this stack's models.`);
      return false;
    };
    for (const sv of n.servers ?? []) sv.models = (sv.models ?? []).filter((m) => fits(`${n.name}/${sv.id}/${m.id}`, m));
    if (n.servers) n.servers = n.servers.filter((sv) => sv.models.length);
    if (n.models) n.models = n.models.filter((m) => fits(`${n.name}/${m.id}`, m));
  }
  if (!gone.size) return { site: out, notes, errs };
  for (const [r, bs] of Object.entries(out.routes ?? {})) {
    out.routes[r] = bs.filter((b) => !gone.has(b));
    if (!out.routes[r].length) { delete out.routes[r]; notes.push(`Left out route ${r}: none of its models runs on this stack's computers.`); }
  }
  const left = clusterModels(out);
  for (const [h, a] of Object.entries(out.agents ?? {})) {
    if (!a?.routes) continue;
    a.routes = a.routes.filter((r) => out.routes?.[r] || left.has(r));
    if (!a.routes.length) { delete a.routes; notes.push(`Agent ${h}: every model in the agent's routes is left out, so ${h} uses the stack's other routes.`); }
  }
  if (!Object.keys(out.routes ?? {}).length && !left.size) errs.push("no model of this stack fits its computers. Pick a bigger computer, raise the limits, or list a smaller model");
  return { site: out, notes, errs };
}

// site.gateway_local_port: the gateway's agents' port (4000), published on 127.0.0.1 of the control
// computer for a RecursicaChat 2.0 server that runs on the computer itself, outside Docker. The port
// takes only an agent's gateway key, as port 4000 does for the agents. Only a stack with a server of
// its own sets the port: the cluster's own stack, which the first server serves, or a client or demo
// stack whose recursicachat block names a server of its own (recursicachat.instance), or a sealed
// stack. The gateway of a client or demo stack with the port runs under an account of its own and
// listens there (tenantGateway, gateway/install-tenant.sh).
export function gatewayLocalPortErrors(site = {}) {
  const t = site.site ?? {};
  const p = t.gateway_local_port;
  if (p === undefined) return [];
  if (!(Number.isInteger(p) && p >= 1024 && p <= 65535)) return ["site.gateway_local_port must be a port number from 1024 to 65535"];
  if (t.tenant !== undefined && site.recursicachat?.instance === undefined && !sealed(site)) return ["site.gateway_local_port is for the cluster's own stack only, for a client or demo stack whose recursicachat block names a server of its own (recursicachat.instance), or for a sealed stack"];
  const gw = t.gateway_port ?? 4000;
  const used = [
    ["site.port", t.port ?? 8080],
    ["site.preview_port", t.preview_port ?? 5173],
    ["site.gateway_port", gw],
    ["site.gateway_port + 1, the gateway's port for port jobs on a Mac", gw + 1],
    ["site.github_token_port", tokenPort(site)],
    ...FILTER_PORTS.map((x) => ["a port of the outgoing filter", x]),
    ...(site.recursicachat ? [["the RecursicaChat 2.0 server's gateway listener", rcInstance(site.recursicachat).gatewayListenerPort]] : []),
  ];
  for (const n of site.nodes ?? []) {
    for (const m of [...(n.servers ?? []), ...(n.models ?? [])]) used.push([`node ${n.name}'s model server`, m.port]);
    used.push([`node ${n.name}'s job runner`, n.jobs?.port], [`node ${n.name}'s Kev-engine`, n.kev?.port]);
  }
  const hit = used.find(([, x]) => x === p);
  return hit ? [`site.gateway_local_port (${p}) is already ${hit[0]}. Give the gateway's local port another number`] : [];
}

// site.recursicachat: the RecursicaChat 2.0 server on the control computer, whose agents circlechat/
// rc-sync.sh keeps in step with the kit (kit/rc-sync.mjs), through the server's root-only CLI. The sync
// signs in to nothing: `account`, the builder account earlier kits signed in as, is no longer used, and
// rc-sync.sh says so while site.json still names it. agents.<handle>.recursicachat
// holds what belongs to the stack: the model, one of the agent's routes, and the monthly budget in
// US dollars. On the server the agent's model is gw-<handle>:<route>, a provider of the agent's own
// that holds the gateway key of rc-<handle>. Only the cluster's own stack sets either.
export const RC_DEFAULTS = { url: "http://127.0.0.1:3100", app: "/opt/recursicachat/app", data: "/opt/recursicachat/data" };
// A second RecursicaChat 2.0 server on the same Mac: recursicachat.instance names it, and every name
// the server's install uses carries the name, so two servers share nothing. With no name, each value
// is today's. A named server sets its own url and gateway_listener_port, and runs no backups yet:
// the backup jobs would write to the same repository as the first server's.
export const RC_INSTANCE = /^[a-z][a-z0-9]{1,15}$/;
// The label the server's browser tab shows after "Recursica Chat - " (recursicachat.environment_label).
// run.sh holds the label in single quotes, so the label takes no quote, $ or backslash: 1 to 40
// letters, digits, spaces and . - & ( ) _, with no space first or last.
export const RC_ENVIRONMENT_LABEL = /^(?=.{1,40}$)[A-Za-z0-9.&()_-]([A-Za-z0-9 .&()_-]*[A-Za-z0-9.&()_-])?$/;
// Names that would give a server's own job the label of the first server's other jobs, or its folder
// and account the names of the first server's build account (rcInstance buildHome, buildAccount).
const RC_INSTANCE_RESERVED = ["colima", "backup", "build"];
export function rcInstance(rc = {}) {
  const name = typeof rc?.instance === "string" ? rc.instance : "";
  const suffix = name ? `-${name}` : "";
  const base = `/opt/recursicachat${suffix}`;
  return {
    name,
    suffix,
    base,
    etc: `/etc/recursicachat${suffix}`,
    log: `/var/log/recursicachat${suffix}`,
    account: name ? `_recursicachat_${name}` : "_recursicachat",
    label: `io.recursica.recursicachat${suffix}`,
    // The first server keeps its profile; another server's is short, because the VM's socket paths
    // have a length limit (kit/colima-paths.mjs).
    profile: name ? "rc" : "recursicachat",
    // The server account's home, which holds its Colima VM, and the Docker socket of that VM: the
    // skills step of circlechat/rc-sync.sh runs its containers there.
    home: `${base}/home`,
    socket: `${base}/home/.colima/${name ? "rc" : "recursicachat"}/docker.sock`,
    // The server's build account, which rc-deploy builds as, and its home, where it builds: never
    // root, never a person, and in no folder a person's account can write (recursicachat/install.sh).
    buildAccount: `${name ? `_recursicachat_${name}` : "_recursicachat"}_build`,
    buildHome: `${base}-build`,
    url: rc?.url ?? RC_DEFAULTS.url,
    app: name ? `${base}/app` : RC_DEFAULTS.app,
    data: name ? `${base}/data` : RC_DEFAULTS.data,
    gatewayListenerPort: rc?.gateway_listener_port ?? RC_GATEWAY_LISTENER_PORT,
    backups: rc?.backups !== false,
  };
}
// The server's own port, from its url.
export const rcPort = (rc = {}) => Number(new URL(rcInstance(rc).url).port || 80);
function rcInstanceErrors(rc) {
  const errs = [];
  if (rc.instance !== undefined && (typeof rc.instance !== "string" || !RC_INSTANCE.test(rc.instance) || RC_INSTANCE_RESERVED.includes(rc.instance))) errs.push(`recursicachat.instance must be 2 to 16 lowercase letters and digits, starting with a letter, and not ${RC_INSTANCE_RESERVED.join(" or ")}`);
  if (rc.backups !== undefined && typeof rc.backups !== "boolean") errs.push("recursicachat.backups must be true or false");
  const glp = rc.gateway_listener_port;
  if (glp !== undefined && !(Number.isInteger(glp) && glp >= 1024 && glp <= 65535)) errs.push("recursicachat.gateway_listener_port must be a port from 1024 to 65535");
  if (rc.instance === undefined) return errs;
  if (typeof rc.instance === "string" && RC_INSTANCE.test(rc.instance)) {
    const n = rcInstance(rc);
    errs.push(...colimaPathErrors("recursicachat.instance", n.home, n.profile));
  }
  if (rc.backups !== false) errs.push("recursicachat.instance: a named server runs no backups yet, so set recursicachat.backups to false");
  if (typeof rc.url !== "string" || !/^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/?$/.test(rc.url)) errs.push("recursicachat.instance: a named server needs its own recursicachat.url, http://127.0.0.1:<port>, a port no other server uses");
  else if (rcPort(rc) === rcPort({})) errs.push(`recursicachat.instance: recursicachat.url's port ${rcPort(rc)} is the first server's port`);
  if (glp === undefined) errs.push("recursicachat.instance: a named server needs its own recursicachat.gateway_listener_port, a port no other server uses");
  else if (glp === RC_GATEWAY_LISTENER_PORT) errs.push(`recursicachat.instance: recursicachat.gateway_listener_port ${glp} is the first server's port`);
  else if (typeof rc.url === "string" && /:[0-9]+/.test(rc.url) && glp === rcPort(rc)) errs.push("recursicachat.instance: the gateway listener needs a port of its own, not the server's");
  for (const k of ["app", "data"]) if (rc[k] !== undefined && rc[k] !== rcInstance(rc)[k]) errs.push(`recursicachat.${k} must be ${rcInstance(rc)[k]} for the server named ${rc.instance}, or left out`);
  // The first server's vault key would open the first server's secrets, never this server's.
  const first = rcInstance({});
  if (typeof rc.vault_key_file === "string" && [first.base, first.etc].some((d) => rc.vault_key_file.startsWith(`${d}/`))) errs.push(`recursicachat.vault_key_file is in the first server's folders. The server named ${rc.instance} keeps its vault key in ${rcInstance(rc).etc}/ or its data folder`);
  return errs;
}
// recursicachat.sessions: a program outside the server that uses the server's API as a member account
// gets that account's session in a file (circlechat/rc-session.sh). Each entry: the account's email,
// the macOS account that runs the program, and the file. The server refuses a session for an owner
// or an admin.
const RC_SESSION_ACCOUNT = /^_?[a-z][a-z0-9_-]{0,31}$/;
export function rcSessionErrors(rc) {
  if (rc.sessions === undefined) return [];
  if (!Array.isArray(rc.sessions)) return ["recursicachat.sessions must be a list"];
  const errs = [];
  const seen = new Set();
  const serverDirs = [rc.app ?? rcInstance(rc).app, rc.data ?? rcInstance(rc).data].map((d) => String(d).replace(/\/+$/, "") + "/");
  rc.sessions.forEach((s, i) => {
    const at = `recursicachat.sessions[${i}]`;
    if (!s || typeof s !== "object" || Array.isArray(s)) return void errs.push(`${at} must be an object`);
    for (const k of Object.keys(s)) if (!["email", "account", "file"].includes(k)) errs.push(`${at}.${k} is not a setting: email, account and file`);
    if (typeof s.email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email)) errs.push(`${at}.email must be the member account's email`);
    if (typeof s.account !== "string" || !RC_SESSION_ACCOUNT.test(s.account) || s.account === "root") errs.push(`${at}.account must be the macOS or Linux account that runs the program, not root`);
    if (typeof s.file !== "string" || !/^\/[A-Za-z0-9._/-]+$/.test(s.file) || s.file.includes("/../")) errs.push(`${at}.file must be an absolute path`);
    else {
      if (serverDirs.some((d) => s.file.startsWith(d))) errs.push(`${at}.file must be outside the server's folders`);
      if (seen.has(s.file)) errs.push(`${at}.file is listed twice`);
      seen.add(s.file);
    }
  });
  return errs;
}

// recursicachat.services: a program that drives agents on the server through a service account
// (circlechat/rc-service.sh). Each entry: the service's name, the agents it drives, the macOS account
// that runs the program, and the file that holds its token. An agent has at most one service.
// Two optional settings are for sudo rc-clear and sudo rc-snapshot (recursicachat/rc-clear.sh and
// rc-snapshot.sh): job, the program's launchd job, which rc-clear stops and starts, and state, the
// folder that holds only the program's state, which rc-clear copies aside and clears. An entry's name,
// job, account, state and kev_labels land in both root scripts, so each shape allows no space, quote,
// colon or dollar sign. rc-snapshot also saves and restores the kev_labels folder.
// A third optional setting, health_report: true, gives the program each finished day's usage in
// <state>/usage/<day>/ and its note in the morning summary (cluster/usage-export.mjs).
const RC_SERVICE_NAME = /^[a-z][a-z0-9-]{1,39}$/;
const RC_SERVICE_JOB = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
// The bounds of a service's gateway caps: requests at once, and requests per day.
export const SVC_MAX_PARALLEL = 64;
export const SVC_MAX_DAILY = 1_000_000;
// A service's gateway block: { "routes": [...], "max_parallel": <int>, "daily_requests": <int> }.
// Each route is one of site.json's routes whose every model is a cluster model, so the service's key
// never reaches a cloud model.
export function svcGatewayErrors(s, at, site = {}) {
  const g = s.gateway;
  if (!g || typeof g !== "object" || Array.isArray(g)) return [`${at}.gateway must be an object: routes, max_parallel, daily_requests and kev`];
  const errs = [];
  for (const k of Object.keys(g)) if (!["routes", "max_parallel", "daily_requests", "kev"].includes(k)) errs.push(`${at}.gateway.${k} is not a setting: routes, max_parallel, daily_requests and kev`);
  // gateway.kev: the computers whose Kev-engine the service's key may reach, best first. The gateway
  // runs in Docker, so an engine it reaches listens beyond the computer's loopback address, except
  // on a Mac control computer, where host.docker.internal reaches the Mac's loopback (gatewayKevUrl).
  if (g.kev !== undefined) {
    const byName = new Map((site.nodes ?? []).map((n) => [n?.name, n]));
    if (!Array.isArray(g.kev) || !g.kev.length) errs.push(`${at}.gateway.kev must list at least one computer that runs Kev-engine, such as ["${(site.nodes ?? []).find((n) => n?.kev)?.name ?? "m1"}"]`);
    else {
      if (new Set(g.kev).size !== g.kev.length) errs.push(`${at}.gateway.kev lists a computer twice`);
      for (const name of g.kev) {
        const n = byName.get(name);
        if (!n) errs.push(`${at}.gateway.kev: ${JSON.stringify(name)} is not one of site.json's nodes`);
        else if (!Number.isInteger(n.kev?.port)) errs.push(`${at}.gateway.kev: node ${name} runs no Kev-engine (nodes[].kev.port)`);
        else if (LOOPBACK(kevHost(n)) && !loopbackOnMacControl(n)) errs.push(`${at}.gateway.kev: node ${name}'s Kev-engine listens on ${kevHost(n)} only, which the gateway, in Docker, can't reach. Set the engine's --host to the computer's Tailscale address`);
      }
    }
  }
  if (typeof s.name === "string" && svcHandle(s.name).length > 40) errs.push(`${at}.name must be at most 36 characters with a gateway block, for the gateway handle ${svcHandle(s.name)}`);
  const cluster = clusterModels(site);
  if (!Array.isArray(g.routes) || !g.routes.length) errs.push(`${at}.gateway.routes must list at least one of site.json's routes`);
  else {
    if (new Set(g.routes).size !== g.routes.length) errs.push(`${at}.gateway.routes lists a route twice`);
    for (const r of g.routes) {
      const backends = typeof r === "string" && Object.hasOwn(site.routes ?? {}, r) ? site.routes[r] : null;
      if (!Array.isArray(backends)) errs.push(`${at}.gateway.routes: ${JSON.stringify(r)} is not one of site.json's routes`);
      else if (!backends.length || backends.some((b) => !cluster.has(b))) errs.push(`${at}.gateway.routes: route ${r} must list cluster models only, never a cloud model`);
    }
  }
  if (!Number.isInteger(g.max_parallel) || g.max_parallel < 1 || g.max_parallel > SVC_MAX_PARALLEL) errs.push(`${at}.gateway.max_parallel must be a whole number from 1 to ${SVC_MAX_PARALLEL}: the requests the service may have at once`);
  if (!Number.isInteger(g.daily_requests) || g.daily_requests < 1 || g.daily_requests > SVC_MAX_DAILY) errs.push(`${at}.gateway.daily_requests must be a whole number from 1 to ${SVC_MAX_DAILY}: the requests the service may send each day`);
  if (site.site?.gateway_local_port === undefined) errs.push(`${at}.gateway needs site.gateway_local_port: the service reaches the gateway there`);
  return errs;
}
// A service's kev_labels: the folder its harness writes Kev labels to, for the hourly push
// (push-data.sh, kev-labels.mjs). Only the cluster's own stack with data.repo pushes Kev's review
// data, so only there. The folder sits outside the server's folders, the program's state (sudo
// rc-clear clears it), and every checkout and stack folder, where a label could be committed or
// reach training without a person's review: the push itself also refuses a folder in a git checkout.
//
// A client or demo stack whose gateway runs under an account of its own and is not sealed
// (ownGateway, gateway/install-tenant.sh) may keep Kev labels too. The labels stay in the label
// folder, on the stack's side: the stack leaves data.repo out, so no push job sends them, and the
// cluster's push reads only the cluster's own site.json. Nothing of the stack reaches Kev's training.
// Whether a demo's labels may ever feed training is still open. To let them, change this rule
// (TENANT_KEV_LABELS_STAY) and give the stack a push of its own: nothing else sends them.
export const TENANT_KEV_LABELS_STAY = "a client or demo stack's Kev labels stay in the stack's label folders";
export const KEV_LABELS_NOT_IN = [".git", "recursica-knowledge", "recursica-stack", "circlechat", "recursica-workspace", "circlechat-workspace", "tenants", "kev-data-private", "kev-reviewed"];
export function svcKevLabelsErrors(s, at, site = {}, serverDirs = []) {
  const d = s.kev_labels;
  const errs = [];
  if (typeof d !== "string" || !/^\/[A-Za-z0-9._/-]+$/.test(d) || d.split("/").includes("..")) errs.push(`${at}.kev_labels must be the full path of the folder the program writes its Kev labels to, such as /opt/program/kev-labels`);
  else {
    const dir = `${d.replace(/\/+$/, "")}/`;
    if (dir === "/") errs.push(`${at}.kev_labels must be a folder of the program's own, not /`);
    if (serverDirs.some((x) => dir.startsWith(x))) errs.push(`${at}.kev_labels must be outside the server's folders`);
    const inside = d.split("/").find((p) => KEV_LABELS_NOT_IN.includes(p));
    if (inside) errs.push(`${at}.kev_labels must be outside every checkout and stack folder, and ${d} is in ${inside}`);
    if (typeof s.state === "string" && (dir.startsWith(`${s.state.replace(/\/+$/, "")}/`) || `${s.state.replace(/\/+$/, "")}/`.startsWith(dir))) errs.push(`${at}.kev_labels must be apart from state: sudo rc-clear clears state`);
  }
  if (ownGateway(site) && !sealed(site)) {
    if (site.data?.repo !== undefined) errs.push(`${at}.kev_labels: ${TENANT_KEV_LABELS_STAY}, so leave data.repo out`);
  } else if (site.site?.tenant !== undefined || ["client", "demo", "trial"].includes(site.site?.kind)) errs.push(`${at}.kev_labels is for the cluster's own stack only: review data from a client's or a demo's code never leaves its stack`);
  else if (!site.data?.repo) errs.push(`${at}.kev_labels needs data.repo: the labels go only to that private repo, for a person to review`);
  return errs;
}
export function rcServiceErrors(rc, site = {}) {
  if (rc.services === undefined) return [];
  if (!Array.isArray(rc.services)) return ["recursicachat.services must be a list"];
  const errs = [];
  const names = new Set();
  const driven = new Map();
  const files = new Set((Array.isArray(rc.sessions) ? rc.sessions : []).map((s) => s?.file));
  const serverDirs = [rc.app ?? rcInstance(rc).app, rc.data ?? rcInstance(rc).data].map((d) => String(d).replace(/\/+$/, "") + "/");
  const labelDirs = new Set();
  rc.services.forEach((s, i) => {
    const at = `recursicachat.services[${i}]`;
    if (!s || typeof s !== "object" || Array.isArray(s)) return void errs.push(`${at} must be an object`);
    for (const k of Object.keys(s)) if (!["name", "agents", "account", "file", "job", "state", "gateway", "health_report", "kev_labels"].includes(k)) errs.push(`${at}.${k} is not a setting: name, agents, account, file, job, state, gateway, health_report and kev_labels`);
    // health_report: the updater copies each day's usage into <state>/usage, as the account, and the
    // morning summary posts the program's note (cluster/usage-export.mjs, cluster/daily-summary.mjs).
    if (s.health_report !== undefined) {
      if (typeof s.health_report !== "boolean") errs.push(`${at}.health_report must be true or false: true gives the program each day's usage in its state folder, and its note in the morning summary`);
      else if (s.health_report) {
        if (s.state === undefined) errs.push(`${at}.health_report needs state, the program's folder that gets the usage export in usage/<day>/`);
        if (s.account === undefined) errs.push(`${at}.health_report needs account, the account that owns the usage export`);
      }
    }
    if (s.gateway !== undefined) errs.push(...svcGatewayErrors(s, at, site));
    if (s.kev_labels !== undefined) {
      errs.push(...svcKevLabelsErrors(s, at, site, serverDirs));
      const dir = `${String(s.kev_labels).replace(/\/+$/, "")}/`;
      if (labelDirs.has(dir)) errs.push(`${at}.kev_labels is another entry's folder: each service has a label folder of its own`);
      labelDirs.add(dir);
    }
    if (s.job !== undefined) {
      if (typeof s.job !== "string" || !RC_SERVICE_JOB.test(s.job)) errs.push(`${at}.job must be the program's launchd job, such as io.example.program`);
      else if (s.job.startsWith("io.recursica.recursicachat")) errs.push(`${at}.job must be the program's launchd job, not one of the server's own`);
    }
    if (s.state !== undefined) {
      if (typeof s.state !== "string" || !/^\/[A-Za-z0-9._/-]+$/.test(s.state) || s.state.split("/").includes("..")) errs.push(`${at}.state must be the absolute path of the folder that holds only the program's state`);
      else if (serverDirs.some((d) => `${s.state.replace(/\/+$/, "")}/`.startsWith(d))) errs.push(`${at}.state must be outside the server's folders`);
      if (s.job === undefined) errs.push(`${at}.state needs job, the launchd job rc-clear stops before the state is cleared`);
    }
    if (typeof s.name !== "string" || !RC_SERVICE_NAME.test(s.name)) errs.push(`${at}.name must be 2 to 40 of a-z, 0-9 and -, starting with a letter`);
    if (s.name === HEALTH_NAME) errs.push(`${at}.name: ${HEALTH_NAME} is the gateway health check's own name (gatewayHealth)`);
    else if (names.has(s.name)) errs.push(`${at}.name ${s.name} is listed twice`);
    else names.add(s.name);
    if (gatewayOnly(s)) { /* a program that only asks models drives no agent */ }
    else if (!Array.isArray(s.agents) || !s.agents.length) errs.push(`${at}.agents must list the handles of the agents it drives, or, for a program that only asks models, leave agents out and give a gateway block`);
    else
      for (const h of s.agents) {
        if (typeof h !== "string" || !/^[a-z0-9][a-z0-9_-]{0,36}$/.test(h)) errs.push(`${at}.agents: ${JSON.stringify(h)} is not an agent's handle`);
        else if (driven.has(h)) errs.push(`${at}.agents: @${h} is already driven by ${driven.get(h)}: an agent has at most one service`);
        else driven.set(h, s.name);
      }
    if (typeof s.account !== "string" || !RC_SESSION_ACCOUNT.test(s.account) || s.account === "root") errs.push(`${at}.account must be the macOS or Linux account that runs the program, not root`);
    if (typeof s.file !== "string" || !/^\/[A-Za-z0-9._/-]+$/.test(s.file) || s.file.includes("/../")) errs.push(`${at}.file must be an absolute path`);
    else {
      if (serverDirs.some((d) => s.file.startsWith(d))) errs.push(`${at}.file must be outside the server's folders`);
      if (files.has(s.file)) errs.push(`${at}.file is listed twice`);
      files.add(s.file);
      if (s.gateway !== undefined && typeof s.name === "string" && !gatewayOnly(s)) {
        if (files.has(svcKeyFile(s))) errs.push(`${at}: the gateway key file ${svcKeyFile(s)} is another entry's file`);
        files.add(svcKeyFile(s));
      }
    }
  });
  return errs;
}

export function recursicachatErrors(site = {}) {
  const errs = [];
  const rc = site.recursicachat;
  const synced = Object.entries(site.agents && typeof site.agents === "object" ? site.agents : {}).filter(([, a]) => a && typeof a === "object" && a.recursicachat !== undefined);
  // rc-<handle> belongs to an agent on the RecursicaChat 2.0 server, never to a 1.x agent.
  for (const h of Object.keys(site.agents && typeof site.agents === "object" ? site.agents : {})) {
    if (h.startsWith(RC_PREFIX)) errs.push(`agents.${h}: handles starting with ${RC_PREFIX} belong to the RecursicaChat 2.0 server's agents. Rename the agent`);
    // svc-<name> belongs to a program in recursicachat.services.
    if (h.startsWith(SVC_PREFIX)) errs.push(`agents.${h}: handles starting with ${SVC_PREFIX} belong to the programs in recursicachat.services. Rename the agent`);
  }
  for (const [name, k] of Object.entries(site.model_keys ?? {})) {
    for (const h of Array.isArray(k?.agents) ? k.agents : []) if (String(h).startsWith(RC_PREFIX)) errs.push(`model_keys.${name}.agents: ${h} starts with ${RC_PREFIX}, which belongs to the RecursicaChat 2.0 server's agents. Name the agent itself`);
    for (const h of Array.isArray(k?.agents) ? k.agents : []) if (String(h).startsWith(SVC_PREFIX)) errs.push(`model_keys.${name}.agents: ${h} starts with ${SVC_PREFIX}, which belongs to the programs in recursicachat.services, and a program's gateway key never reaches a cloud model`);
  }
  if (rc === undefined) {
    if (synced.length) errs.push(`agents.${synced[0][0]}.recursicachat needs a recursicachat block: the server's folders and the vault key file`);
    return errs;
  }
  if (!rc || typeof rc !== "object" || Array.isArray(rc)) return ["recursicachat must be an object"];
  // The first server serves the cluster's own stack; a client or demo stack names a server of its own.
  if (site.site?.tenant !== undefined && rc.instance === undefined) errs.push("recursicachat without recursicachat.instance is for the cluster's own stack only: a client or demo stack names a server of its own");
  if (rc.url !== undefined && !/^https?:\/\/[^\s/]+\/?$/.test(String(rc.url))) errs.push("recursicachat.url must be the server's address, such as http://127.0.0.1:3100");
  for (const k of ["app", "data", "vault_key_file", "node"]) {
    if (rc[k] !== undefined && (typeof rc[k] !== "string" || !/^\/\S+$/.test(rc[k]))) errs.push(`recursicachat.${k} must be an absolute path`);
  }
  errs.push(...rcInstanceErrors(rc));
  if (rc.agent_direct_messages !== undefined && typeof rc.agent_direct_messages !== "boolean") errs.push("recursicachat.agent_direct_messages must be true or false: false turns direct messages to agents off");
  if (rc.archive_only !== undefined && typeof rc.archive_only !== "boolean") errs.push("recursicachat.archive_only must be true or false: true makes the server refuse every delete, so nothing is ever deleted, only archived");
  if (rc.environment_label !== undefined && (typeof rc.environment_label !== "string" || !RC_ENVIRONMENT_LABEL.test(rc.environment_label))) errs.push("recursicachat.environment_label must be 1 to 40 letters, digits, spaces and . - & ( ) _, with no space first or last, such as Staging: the browser tab shows Recursica Chat - <label>");
  const serverDir = String(rc.app ?? rcInstance(rc).app).replace(/\/[^/]*\/?$/, "");
  if (typeof rc.node === "string" && serverDir && (rc.node + "/").startsWith(serverDir + "/")) errs.push(`recursicachat.node must be a Node outside the server's folder (${serverDir}), such as root's Node 24 in /opt/node`);
  if (synced.length && site.site?.gateway_local_port === undefined) errs.push("recursicachat needs site.gateway_local_port: the server reaches each agent's gateway handle there");
  errs.push(...rcSessionErrors(rc));
  errs.push(...rcServiceErrors(rc, site));
  errs.push(...workRolesErrors(rc));
  errs.push(...appTicketsErrors(rc));
  for (const [h, a] of synced) {
    const s = a.recursicachat;
    const at = `agents.${h}.recursicachat`;
    if (!/^[a-z0-9][a-z0-9_-]{0,36}$/.test(h)) errs.push(`${at}: the handle ${h} must be lowercase letters, digits, - and _, at most 37 characters, for the gateway handle ${rcHandle(h)} and the provider ${rcProvider(h)}`);
    if (!s || typeof s !== "object" || Array.isArray(s)) { errs.push(`${at} must be an object`); continue; }
    // The model is one of the agent's own routes, through the agent's own gateway handle. A provider
    // outside the gateway could be a cloud provider the gateway never sees.
    const routes = Array.isArray(a.routes) ? a.routes : Object.keys(site.routes ?? {});
    if (typeof s.model !== "string" || !routes.includes(s.model)) errs.push(`${at}.model must be one of ${h}'s routes (${routes.join(", ") || "none"}), such as ${routes[0] ?? "local-large"}. The sync sets ${rcProvider(h)}:<route> on the server`);
    if (typeof s.budget_usd !== "number" || !(s.budget_usd > 0) || s.budget_usd > 100000) errs.push(`${at}.budget_usd must be the monthly budget in US dollars, more than 0`);
    for (const k of Object.keys(s)) if (!["model", "budget_usd"].includes(k)) errs.push(`${at}.${k} is not a setting. autonomy and sandbox come from ${h}'s runtime/recursicachat.json in the kit's agents/ folder`);
  }
  return errs;
}

// security.serve: the list of what tailscale serve may serve on the control computer, which the
// nightly security check compares with tailscale serve status (cluster/security-check.mjs). Each
// entry is { "name": "svc:<service>" or "tcp:<port>", "to": "<the proxy or TCP forward target>" },
// each name once. Left out, the check has no list to compare with, and fails.
export const SERVE_NAME = /^(svc:[a-z0-9-]+|tcp:[0-9]{1,5})$/;
export function serveListErrors(serve) {
  if (serve === undefined) return [];
  if (!Array.isArray(serve)) return ["security.serve must be a list of { name, to }"];
  const errs = [], seen = new Set();
  serve.forEach((e, i) => {
    const at = `security.serve[${i}]`;
    if (!e || typeof e !== "object" || Array.isArray(e)) { errs.push(`${at} must be { "name": ..., "to": ... }`); return; }
    for (const k of Object.keys(e)) if (!["name", "to"].includes(k)) errs.push(`${at}.${k} is not a setting. An entry holds name and to`);
    if (typeof e.name !== "string" || !SERVE_NAME.test(e.name)) errs.push(`${at}.name must be svc:<service>, lowercase letters, digits and hyphens, or tcp:<port>`);
    else if (e.name.startsWith("tcp:") && !(Number(e.name.slice(4)) >= 1 && Number(e.name.slice(4)) <= 65535)) errs.push(`${at}.name: ${e.name} is not a port from 1 to 65535`);
    else if (seen.has(e.name)) errs.push(`${at}.name: ${e.name} is listed twice`);
    else seen.add(e.name);
    if (typeof e.to !== "string" || !e.to.trim()) errs.push(`${at}.to must be the target tailscale serve sends to, such as http://127.0.0.1:8080`);
  });
  return errs;
}

export function validate(site, { cluster } = {}) {
  const errs = [];
  const nodes = site.nodes ?? [];
  if (!site.site?.public_host) errs.push("site.public_host is required");
  const t = site.site ?? {};
  if (t.tenant !== undefined && (!SLUG.test(t.tenant) || t.tenant === "default")) errs.push(`site.tenant "${t.tenant}" must be lowercase letters, digits and hyphens, and not "default"`);
  if (t.kind !== undefined && !["internal", "client", "demo", "trial"].includes(t.kind)) errs.push("site.kind must be internal, client, demo or trial");
  errs.push(...computersErrors(site, cluster));
  for (const k of ["port", "preview_port", "gateway_port", "github_token_port"]) {
    if (t[k] !== undefined && !(Number.isInteger(t[k]) && t[k] >= 1024 && t[k] <= 65535)) errs.push(`site.${k} must be a port number from 1024 to 65535`);
  }
  const ports = ["port", "preview_port", "gateway_port", "github_token_port"].map((k) => t[k]).filter((v) => v !== undefined);
  if (new Set(ports).size !== ports.length) errs.push("site.port, site.preview_port, site.gateway_port and site.github_token_port must all differ");
  // Each agent's GitHub App (github/apps.mjs).
  errs.push(...validateApps(site), ...validateDataApp(site), ...validateKeyInventory(site));
  if (hasApps(site) && [t.port ?? 8080, t.preview_port ?? 5173, t.gateway_port ?? 4000, (t.gateway_port ?? 4000) + 1].includes(tokenPort(site))) errs.push(`site.github_token_port (${tokenPort(site)}) must differ from the stack's other ports and from site.gateway_port + 1`);
  // Alan opens pull requests only on the stack's own knowledge repo. A client stack that still uses
  // the public knowledge repo gives Alan no app, so no client detail reaches a public pull request.
  if (t.tenant && PUBLIC_KNOWLEDGE.test(site.repos?.knowledge ?? "") && site.github_apps?.alan) errs.push("github_apps.alan: this client stack uses the public knowledge repo. Point repos.knowledge at the client's own fork first");
  // On a Mac, the gateway's port for port jobs is 127.0.0.1:<gateway port + 1> (setup-host.sh).
  const jobsLocal = (t.gateway_port ?? 4000) + 1;
  if ((site.nodes ?? []).find((n) => n.control)?.os === "macos" && [t.port ?? 8080, t.preview_port ?? 5173].includes(jobsLocal)) {
    errs.push(`site.gateway_port + 1 (${jobsLocal}) is the gateway's port for port jobs on a Mac, and must differ from site.port and site.preview_port`);
  }
  errs.push(...gatewayLocalPortErrors(site));
  errs.push(...gatewayHealthErrors(site));
  errs.push(...recursicachatErrors(site));
  errs.push(...sealedErrors(site));
  errs.push(...trialErrors(site));
  errs.push(...tenantGatewayErrors(site));
  // Each agent's share of a model's slots (slotsAgents).
  errs.push(...slotsErrors(site));
  // The knowledge MCP server on the control computer (kit/knowledge.mjs).
  errs.push(...knowledgeErrors(site));
  if (t.docker_context !== undefined && !/^[A-Za-z0-9._-]+$/.test(t.docker_context)) errs.push("site.docker_context must be a Docker context name");
  // The cluster's time zone for reboot times in Slack (cluster/actions.mjs), an IANA name.
  if (t.timezone !== undefined) { try { new Intl.DateTimeFormat("en-US", { timeZone: t.timezone }); } catch { errs.push(`site.timezone "${t.timezone}" must be a time zone name, such as Europe/Berlin`); } }
  if (t.stack_name !== undefined) {
    if (t.tenant !== undefined) errs.push("site.stack_name names the cluster's own stack. A client or demo stack takes its name from site.tenant");
    else if (!SLUG.test(t.stack_name) || t.stack_name.startsWith("client-")) errs.push(`site.stack_name "${t.stack_name}" must be lowercase letters, digits and hyphens, and must not start with "client-"`);
  }
  if (t.slack_channel_id !== undefined && !/^[CG][A-Z0-9]{6,}$/.test(t.slack_channel_id)) errs.push("site.slack_channel_id must be a Slack channel ID, such as C0123ABCD");
  // Evidence from a lockdown is encrypted to this public key (age). The private key stays in the
  // password manager, so no computer can read the evidence it uploads.
  if (site.security?.evidence_recipient !== undefined && !/^age1[0-9a-z]{58}$/.test(site.security.evidence_recipient)) errs.push("security.evidence_recipient must be an age public key (age1...)");
  // What tailscale serve may serve on the control computer, for the nightly security check
  // (cluster/security-check.mjs).
  errs.push(...serveListErrors(site.security?.serve));
  // Nightly backups: restic, through an rclone remote such as "gdrive-backups:agent-backups".
  // Settings that differ by client: the git host, how agents get access to a repo, the HTTPS
  // address in front of the app preview, and automatic upgrades.
  if (site.git?.host !== undefined && !["github", "other"].includes(site.git.host)) errs.push('git.host must be "github" or "other"');
  if (site.repos?.access !== undefined && !["service-account", "github-app", "admin-token"].includes(site.repos.access)) errs.push('repos.access must be "service-account", "github-app" or "admin-token"');
  if (site.site?.proxy !== undefined && !["tailscale", "other"].includes(site.site.proxy)) errs.push('site.proxy must be "tailscale" or "other"');
  // site.app_preview "retired": a stack that has moved off CircleChat 1.x's always-on dev server
  // (betty-proto) and its tailscale serve rule. The setup starts neither (setup-host.sh).
  if (t.app_preview !== undefined && t.app_preview !== "retired") errs.push('site.app_preview must be "retired", or left out');
  if (site.upgrade?.auto !== undefined && typeof site.upgrade.auto !== "boolean") errs.push("upgrade.auto must be true or false");
  if (site.updates?.follow !== undefined && !["releases", "main"].includes(site.updates.follow)) errs.push('updates.follow must be "releases" or "main"');
  if (site.updates?.follow !== undefined && t.tenant !== undefined) errs.push("updates.follow is for the cluster's own site.json only. One kit checkout serves every stack on a computer");
  if (site.notify?.details !== undefined && typeof site.notify.details !== "boolean") errs.push("notify.details must be true or false");
  if (site.privacy?.mask_pii !== undefined && typeof site.privacy.mask_pii !== "boolean") errs.push("privacy.mask_pii must be true or false");
  if (site.privacy?.mask_pii === true && !cloudAllowed(site)) errs.push(`privacy.mask_pii applies to cloud model calls, and this ${kindWord(site)} stack has no recorded permission for cloud models`);
  if (site.egress !== undefined) {
    const e = site.egress;
    if (e.enabled !== undefined && typeof e.enabled !== "boolean") errs.push("egress.enabled must be true or false");
    for (const h of e.allow ?? []) if (!/^\.?[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(h)) errs.push(`egress.allow: "${h}" must be a host name or an IPv4 address, such as docs.example.com, .example.com for every subdomain, or 100.64.0.5`);
    for (const h of e.allow ?? []) if (Object.values(PROVIDER_HOSTS).flat().some((p) => h === p || h.endsWith(p))) errs.push(`egress.allow: "${h}" is a cloud model provider. Agents and port jobs reach cloud models only through the gateway`);
  }
  if (site.backup !== undefined) {
    const b = site.backup;
    if (!/^[A-Za-z0-9_-]+:\S*$/.test(b?.remote ?? "")) errs.push("backup.remote must be an rclone remote and folder, such as gdrive-backups:agent-backups");
    if (b?.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) errs.push("backup.time must be HH:MM, in the computer's time zone");
  }
  // Cloud models on a client or demo stack need a recorded permission. Without the permission,
  // the stack runs local open-weight models only: no cloud route.
  // stall_minutes: the wait before "Local, then cloud if significantly delayed" moves a task to the
  // cloud. The cluster's own stack may set it alone, since its permission needs no record.
  const cm = t.cloud_models;
  if (cm !== undefined) {
    const needsAllowed = NEEDS_PERMISSION.includes(t.kind) || cm?.stall_minutes === undefined || cm?.allowed !== undefined;
    if (typeof cm !== "object" || cm === null || Array.isArray(cm) || (needsAllowed && typeof cm.allowed !== "boolean")) errs.push("site.cloud_models must be an object with allowed: true or false");
    else if (cm.allowed) {
      if (!cm.granted_by || typeof cm.granted_by !== "string") errs.push("site.cloud_models.granted_by must name the person who granted the permission");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cm.granted_on ?? "")) errs.push("site.cloud_models.granted_on must be the date of the permission, as YYYY-MM-DD");
      if (!payerOk(cm.payer)) errs.push("site.cloud_models.payer must be operator or client-byok");
    }
    if (cm && typeof cm === "object" && cm.stall_minutes !== undefined && !(Number.isInteger(cm.stall_minutes) && cm.stall_minutes >= 1 && cm.stall_minutes <= 1440)) {
      errs.push("site.cloud_models.stall_minutes must be a whole number of minutes from 1 to 1440");
    }
  }
  if (["client", "demo", "trial"].includes(t.kind)) {
    if (!t.tenant) errs.push(`a ${t.kind} stack needs site.tenant, so its containers, ports and jobs never collide with another stack's`);
    if (!t.docker_context) errs.push(`a ${t.kind} stack needs site.docker_context: its own Docker VM (for example a Colima profile), so no stack shares a Docker socket or network with another`);
  }
  // Kev's review data goes to a private repo of its own, never to the knowledge repo.
  if (site.data?.kev_disagreements_branch) errs.push("data.kev_disagreements_branch is gone: the notes went to a branch of the public knowledge repo. Remove it, and set data.repo to a private repo, such as acme/recursica-kev-data");
  const dataRepo = site.data?.repo;
  if (dataRepo) {
    if (t.kind === "client") errs.push("a client stack cannot set data.repo: review data from a client's code never leaves the client's stack");
    if (typeof dataRepo !== "string" || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(dataRepo)) errs.push("data.repo must be owner/name, such as acme/recursica-kev-data");
    else if (repoOf(site.repos?.knowledge) === dataRepo.toLowerCase()) errs.push("data.repo cannot be the knowledge repo: Kev's review data goes to a private repo of its own");
  }
  // data.excluded_labels: labels kept in data.repo that never feed Kev's training (kev-labels.mjs).
  if (site.data?.excluded_labels !== undefined) {
    if (!dataRepo) errs.push("data.excluded_labels needs data.repo: it marks labels in that repo that never feed Kev's training");
    errs.push(...excludedLabelsErrors(site.data.excluded_labels));
  }
  if (NEEDS_PERMISSION.includes(t.kind) && !cloudAllowed(site)) {
    for (const [route, backends] of Object.entries(site.routes ?? {})) {
      for (const b of backends) if (isCloud(b, site)) errs.push(`route ${route}: "${b}" is a cloud model, and this ${t.kind} stack has no recorded permission for cloud models (site.cloud_models)`);
    }
  }
  for (const k of ["knowledge", "app", "app_dir", "app_github"]) if (!site.repos?.[k]) errs.push(`repos.${k} is required`);
  if (site.repos?.app_dir && !/^[A-Za-z0-9._-]+$/.test(site.repos.app_dir)) errs.push("repos.app_dir must be a plain folder name");
  if (site.repos?.app_github && !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(site.repos.app_github)) errs.push("repos.app_github must be owner/name");
  if (!nodes.length) errs.push("at least one node is required");
  const names = new Set();
  for (const n of nodes) {
    if (!SLUG.test(n.name ?? "")) errs.push(`node name "${n.name}" must be lowercase letters, digits and hyphens`);
    if (names.has(n.name)) errs.push(`node name "${n.name}" is used twice`);
    names.add(n.name);
    if (!n.address) errs.push(`node ${n.name}: address is required`);
    if (!["linux", "macos", "windows"].includes(n.os)) errs.push(`node ${n.name}: os must be linux, macos or windows`);
    // The router the computer's default route must lead to (cluster/network.mjs).
    if (n.router !== undefined && !net.isIP(String(n.router))) errs.push(`node ${n.name}: router must be an IP address, such as 192.0.2.1`);
    if (n.slack_icon !== undefined && !/^:[a-z0-9_+'-]+:$/.test(n.slack_icon)) errs.push(`node ${n.name}: slack_icon must be one emoji, such as :desktop_computer:`);
    const ids = new Set();
    for (const m of n.models ?? []) {
      if (!SLUG.test(m.id ?? "")) errs.push(`node ${n.name}: model id "${m.id}" must be a slug`);
      if (ids.has(m.id)) errs.push(`node ${n.name}: model id "${m.id}" is used twice`);
      ids.add(m.id);
      if (!m.port || !m.model) errs.push(`node ${n.name}/${m.id}: port and model are required`);
    }
    errs.push(...serverErrors(n, { leaveOut: Boolean(site.site?.computers) }));
    for (const m of [...(n.servers ?? []), ...(n.models ?? [])]) {
      if ([...FILTER_PORTS, site.site?.gateway_port ?? 4000].includes(m.port)) errs.push(`node ${n.name}: model server port ${m.port} is a port agents reach through the outgoing filter. Give the model server another port`);
    }
    if (n.jobs) {
      if (!Number.isInteger(n.jobs.port) || !Number.isInteger(n.jobs.slots) || n.jobs.slots < 1) errs.push(`node ${n.name}: jobs needs an integer port and slots >= 1`);
      if (!(n.jobs.memory_gb > 0)) errs.push(`node ${n.name}: jobs.memory_gb must be a positive number`);
    }
    for (const s of n.services ?? []) {
      if (!SLUG.test(s.name ?? "")) errs.push(`node ${n.name}: service name "${s.name}" must be a slug`);
      // A Kev engine runs from the kit's copy of the Kev code, so the kit picks the engine's folder and command.
      if (isKevEngine(s.name)) errs.push(...kevEngineErrors(n, s));
      else if (!s.command || !s.dir) errs.push(`node ${n.name}/${s.name}: command and dir are required`);
    }
  }
  const controls = nodes.filter((n) => n.control);
  if (controls.length !== 1) errs.push(`exactly one node must have "control": true (found ${controls.length})`);
  const known = new Set(clusterModels(site).keys());
  // A model on a trial server: the gateway cannot reach the server, so no route or agent names the model.
  const reached = gatewayModels(site);
  const trial = (b) => known.has(b) && !reached.has(b);
  const trialWhy = (b) => `"${b}" is on a trial Ollama server, which listens on 127.0.0.1 only, so the gateway cannot reach the server. Set the server's listen to the computer's address first`;
  for (const [route, backends] of Object.entries(site.routes ?? {})) {
    if (!SLUG.test(route)) errs.push(`route "${route}" must be a slug`);
    if (!Array.isArray(backends) || !backends.length) errs.push(`route ${route}: needs at least one backend`);
    for (const b of backends ?? []) {
      if (CLOUD_PREFIXES.some((p) => b.startsWith(p))) continue;
      if (trial(b)) errs.push(`route ${route}: ${trialWhy(b)}`);
      if (!known.has(b)) errs.push(`route ${route}: unknown backend "${b}" (use <node>/<server id>/<model id>, or a cloud model: ${CLOUD_PREFIXES.map((p) => `${p}<model>`).join(", ")})`);
    }
  }
  // Each route's cap on a reply's length: below the context of each model on the route.
  errs.push(...replyCapErrors(site, (b) => clusterModels(site).get(b)?.m?.context_length));
  // Cloud keys: each named key's provider, cloud model and agents. The key's value is never here.
  if (site.model_keys !== undefined) {
    const mk = site.model_keys;
    if (typeof mk !== "object" || mk === null || Array.isArray(mk)) errs.push("model_keys must be an object of named keys, such as { \"default\": { ... } }");
    else {
      if (!cloudAllowed(site) && Object.keys(mk).length) errs.push(`model_keys: this ${kindWord(site)} stack has no recorded permission for cloud models (site.cloud_models)`);
      const owner = new Map();
      for (const [name, k] of Object.entries(mk)) {
        const at = `model_keys.${name}`;
        if (!SLUG.test(name)) { errs.push(`${at}: the key name must be lowercase letters, digits and hyphens`); continue; }
        if (!k || typeof k !== "object") { errs.push(`${at} must be an object`); continue; }
        if (!PROVIDERS[k.provider]) errs.push(`${at}.provider must be one of ${Object.keys(PROVIDERS).filter((p) => p !== "vertex_ai").join(", ")}`);
        else if (k.provider === "vertex_ai") errs.push(`${at}: Vertex AI signs in with a service account file, which a model key cannot hold. Use another provider`);
        if (typeof k.model !== "string" || !k.model.trim()) errs.push(`${at}.model must name the cloud model, such as claude-sonnet-5-5`);
        else if (k.model.includes("/") && CLOUD_PREFIXES.some((p) => k.model.startsWith(p)) && !k.model.startsWith(`${k.provider}/`)) errs.push(`${at}.model "${k.model}" belongs to another provider than ${k.provider}`);
        if (k.agents !== undefined && (!Array.isArray(k.agents) || k.agents.some((a) => !AGENT.test(String(a))))) errs.push(`${at}.agents must be a list of agent handles`);
        for (const a of Array.isArray(k.agents) ? k.agents : []) {
          if (owner.has(a)) errs.push(`agent ${a} is in model_keys.${owner.get(a)} and ${at}: give each agent one key`);
          owner.set(a, name);
        }
        if (k.provider === "azure" && !/^https:\/\/\S+$/.test(k.api_base ?? "")) errs.push(`${at}.api_base must be the Azure deployment's https address`);
        if (k.provider === "bedrock" && !/^[a-z]{2}-[a-z]+-\d$/.test(k.region ?? "")) errs.push(`${at}.region must be an AWS region, such as us-east-1`);
      }
    }
  }
  // Each agent: the routes its gateway key may use, and its cloud switch (on by default).
  if (site.agents !== undefined) {
    if (typeof site.agents !== "object" || site.agents === null || Array.isArray(site.agents)) errs.push("agents must be an object keyed by agent handle");
    else for (const [h, a] of Object.entries(site.agents)) {
      if (!AGENT.test(h)) errs.push(`agents: "${h}" is not an agent handle`);
      if (!a || typeof a !== "object") { errs.push(`agents.${h} must be an object`); continue; }
      if (a.cloud !== undefined && typeof a.cloud !== "boolean") errs.push(`agents.${h}.cloud must be true or false`);
      if (a.routes !== undefined && (!Array.isArray(a.routes) || !a.routes.length)) errs.push(`agents.${h}.routes must list at least one route`);
      for (const r of Array.isArray(a.routes) ? a.routes : []) {
        if (!site.routes?.[r] && !known.has(r)) errs.push(`agents.${h}.routes: "${r}" is neither a route nor a cluster model (<node>/<server id>/<model id>)`);
        if (!site.routes?.[r] && trial(r)) errs.push(`agents.${h}.routes: ${trialWhy(r)}`);
      }
    }
  }
  // Routes list the cluster's models. A cloud model in a route would answer whenever the cluster
  // is busy or down, and a busy cluster is never a reason to call a cloud model. A stack with no
  // model_keys block may still name one cloud model in its routes: that model becomes the default key.
  const cloudInRoutes = Object.entries(site.routes ?? {}).flatMap(([r, bs]) => (Array.isArray(bs) ? bs : []).filter((b) => CLOUD_PREFIXES.some((p) => String(b).startsWith(p))).map((b) => [r, b]));
  if (site.model_keys) for (const [r, b] of cloudInRoutes) errs.push(`route ${r}: "${b}" is a cloud model. Routes list the cluster's models; cloud models come from model_keys`);
  else if (cloudInRoutes.length && cloudAllowed(site)) {
    const providers = new Set(cloudInRoutes.map(([, b]) => b.split("/")[0]));
    if (providers.has("vertex_ai")) errs.push("a route names a Vertex AI model, which a model key cannot hold. Add a model_keys block with another provider");
    if (new Set(cloudInRoutes.map(([, b]) => b)).size > 1) errs.push(`the routes name more than one cloud model (${[...new Set(cloudInRoutes.map(([, b]) => b))].join(", ")}). Add a model_keys block that names each key's model`);
  }
  // A port job on another computer reaches the gateway at the control computer's Tailscale address.
  const control = nodes.find((n) => n.control);
  if (control && nodes.some((n) => n.jobs && !n.control) && !control.tailnet_address) errs.push(`node ${control.name}: a job runner on another computer needs the control computer's tailnet_address, its Tailscale IP address`);
  for (const n of nodes) if (n.tailnet_address !== undefined && !/^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+)$/i.test(n.tailnet_address)) errs.push(`node ${n.name}: tailnet_address must be an IP address, such as 100.64.0.5`);
  // The cluster's RustDesk server (rustdesk/rustdesk.mjs).
  errs.push(...rustdeskErrors(site));
  if (site.porter) {
    const p = site.porter;
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(p.watch ?? "")) errs.push("porter.watch must be owner/name");
    if (!Array.isArray(p.targets) || !p.targets.length) errs.push("porter.targets needs at least one repository URL");
    for (const t of p.targets ?? []) if (!/^https:\/\/[^\s,]+$/.test(t)) errs.push(`porter.targets: "${t}" must be an https clone URL`);
    if (!nodes.some((n) => n.jobs)) errs.push("porter needs at least one node with a jobs block");
    // A port job asks for the coder route, never a model (jobd/porter-job/run.sh). The gateway sends a
    // name that is not one of the agent's routes to the agent's first route, so a missing route would
    // quietly send port jobs to another model.
    if (!site.routes?.coder?.length) errs.push("porter needs a coder route in routes: port jobs ask for the coder route, and site.json maps it to a model");
    const pr = site.agents?.porter?.routes;
    if (Array.isArray(pr) && !pr.includes("coder")) errs.push(`agents.porter.routes must include coder: port jobs ask for the coder route, and the gateway would send them to ${pr[0] ?? "no route"}`);
  }
  return errs;
}

const url = (n, port, suffix = "") => `http://${n.address}:${port}${suffix}`;

export function render(site) {
  const nodes = site.nodes;
  const byKey = gatewayModels(site);

  // A cluster model may take a long time to answer when the cluster is busy: the request waits.
  // hosted_vllm is LiteLLM's name for any server with the OpenAI chat API, which Ollama and mlx-lm
  // both serve at /v1. Unlike openai/, it also answers a request in Anthropic's format (a port
  // job's Claude Code) through that chat API.
  const WAIT = 86_400;
  // A model on an Ollama server that sets its own context_length or keep_alive gets them in every
  // request instead (kit/ollama.mjs, ollamaModelParams). Every other model keeps these parameters.
  const params = (b) => {
    const { n, server, m } = byKey.get(b);
    const base = { model: `hosted_vllm/${m.model}`, api_base: url(n, server.port, "/v1"), api_key: "none", timeout: WAIT, stream_timeout: WAIT };
    return ((n.servers ?? []).includes(server) && ollamaModelParams(server, m, base)) || base;
  };
  // LiteLLM names the model that answered in the x-litellm-model-id header: "<name>|<model>", where
  // <model> is the cluster model (<node>/<server id>/<model id>) or the cloud model
  // (<provider>/<model>). The gateway looks up the model's server in gateway.json.
  const entry = (name, b, p) => ({ model_name: name, litellm_params: p, model_info: { id: `${name}|${b}` } });
  // Every cluster model under its own name, and each route as an alias of its first cluster model,
  // with the route's other cluster models as fallbacks in order. Cloud models never join a route.
  // LiteLLM reads JSON as YAML.
  const model_list = [...byKey.keys()].map((b) => entry(b, b, params(b)));
  const fallbacks = [];
  for (const [route, backends] of Object.entries(site.routes ?? {})) {
    const local = backends.filter((b) => byKey.has(b));
    if (!local.length) continue;
    model_list.push(entry(route, local[0], params(local[0])));
    if (local.length > 1) fallbacks.push({ [route]: local.slice(1) });
  }
  // Each cloud key as the model key/<name>. "file:" values are placeholders: start-litellm.py fills
  // each one from the gateway's secrets file when the gateway starts, so no key is ever in this
  // file, in an environment variable or on a command line.
  for (const [name, k] of Object.entries(modelKeys(site))) {
    const p = { model: `${k.provider}/${k.model}` };
    if (k.provider === "bedrock") Object.assign(p, { aws_access_key_id: `file:${k.secret}#1`, aws_secret_access_key: `file:${k.secret}#2`, aws_region_name: k.region });
    else p.api_key = `file:${k.secret}`;
    if (k.api_base) p.api_base = k.api_base;
    if (k.api_version) p.api_version = k.api_version;
    model_list.push(entry(`key/${name}`, p.model, p));
  }
  // LiteLLM sits on a network only the gateway's front door (router.mjs) joins. start-litellm.py
  // adds the master key the router uses, from a file in the gateway's state folder.
  const litellm = {
    model_list,
    router_settings: { fallbacks, num_retries: 1, timeout: WAIT },
    ...(maskPii(site) ? { guardrails: [{ guardrail_name: "presidio-pii", litellm_params: { guardrail: "presidio", mode: "pre_call", default_on: true } }] } : {}),
    // A client or demo stack's own gateway, sealed or not (ownGateway): LiteLLM keeps no message in
    // its logs, and no spend or error log of its own.
    ...(ownGateway(site) ? { litellm_settings: { turn_off_message_logging: true, redact_messages_in_exceptions: true }, general_settings: { disable_spend_logs: true, disable_error_logs: true } } : {}),
  };

  const kev = nodes
    .filter((n) => n.kev?.port)
    .sort((a, b) => (a.kev.priority ?? 99) - (b.kev.priority ?? 99))
    .map((n) => url(n, n.kev.port));

  const jobNodes = nodes
    .filter((n) => n.jobs)
    .sort((a, b) => (a.jobs.priority ?? 99) - (b.jobs.priority ?? 99))
    // jobd listens on loopback and the Tailscale address only (setup-node.sh). Porter reaches the
    // control computer's jobd at the control computer's Tailscale address: host.docker.internal is
    // Docker's bridge address on Linux.
    .map((n) => url(n.control && n.tailnet_address ? { ...n, address: n.tailnet_address } : n, n.jobs.port));
  const p = site.porter;
  const porterEnv = p ? envFile([`PORTER_OWNER=${p.owner ?? ""}`, `JOBD_ALLOWED_REPOS=${p.targets.join(",")}`]) : "";
  // Port jobs send their model requests to the control computer's gateway: on the control computer
  // through the job network, and from another computer over Tailscale.
  const control = nodes.find((n) => n.control);
  const gatewayUrl = (n) => (n.control ? "http://cc-gateway:4000" : `http://${control?.tailnet_address}:${site.site?.gateway_port ?? 4000}`);
  // A computer's limits cap each job: no more memory than limits.memory_gb, no more jobs at once
  // than fit in it, and no more cores than limits.cpus.
  const jobs = (n) => {
    const j = { ...n.jobs, gateway_url: gatewayUrl(n),
      // A port job gets the push token for the job's repo from the token service over Tailscale.
      ...(site.github_apps?.porter && control?.tailnet_address ? { github_token_url: `http://${control.tailnet_address}:${tokenPort(site)}` } : {}) };
    const l = n.limits ?? {};
    if (l.memory_gb) {
      j.memory_gb = Math.min(j.memory_gb, l.memory_gb);
      j.slots = Math.max(1, Math.min(j.slots, Math.floor(l.memory_gb / j.memory_gb)));
    }
    if (l.cpus) j.cpus = l.cpus;
    return j;
  };
  const services = Object.fromEntries(nodes.map((n) => [n.name, { os: n.os, services: n.services ?? [], jobs: n.jobs ? jobs(n) : null, limits: n.limits ?? null, rustdesk: rustdeskSpec(site, n), ollama: linuxOllamaSpec(n) }]));
  const appEnv = envFile([`APP_REPO=${site.repos.app_dir}`, `APP_REPO_GITHUB=${site.repos.app_github}`]);
  // No tenant keeps the names a single-stack install has always used, so an existing install
  // keeps its containers, volumes and jobs.
  const st = site.site ?? {};
  const tenant = st.tenant ?? "";
  const tenantEnv = envFile([
    `TENANT=${tenant}`,
    `STACK_NAME=${stackName(site)}`,
    `TENANT_KIND=${st.kind ?? "internal"}`,
    `SUFFIX=${tenant ? `-${tenant}` : ""}`,
    // CircleChat 1.x's Compose project. Its networks keep the gateway on a computer that a person has
    // not moved to the kit's own network yet (setup-host.sh, circlechat/migrate-off-1x.sh).
    `COMPOSE_PROJECT_NAME=${tenant ? `cc-${tenant}` : "circlechat"}`,
    `PREVIEW_PORT=${st.preview_port ?? 5173}`,
    // "retired": the setup starts no app preview container and runs no tailscale serve rule for it.
    `APP_PREVIEW=${st.app_preview === "retired" ? "retired" : "on"}`,
    `GATEWAY_PORT=${st.gateway_port ?? 4000}`,
    `GATEWAY_LOCAL_PORT=${st.gateway_local_port ?? ""}`,
    // A client or demo stack's own gateway, sealed or not: setup-host.sh starts no gateway, and the
    // gateway's state folder is its own (tenantGateway, gateway/install-tenant.sh).
    `SEALED=${sealed(site) ? "on" : "off"}`,
    `OWN_GATEWAY=${ownGateway(site) ? "on" : "off"}`,
    `GATEWAY_STATE=${tenantGateway(site)?.state ?? ""}`,
    // The knowledge MCP server's port on 127.0.0.1, with a knowledge block (kit/knowledge.mjs).
    `KNOWLEDGE_PORT=${site.knowledge?.port ?? ""}`,
    `DOCKER_CONTEXT=${st.docker_context ?? ""}`,
    `CLOUD_MODELS=${cloudAllowed(site) ? "allowed" : "local-only"}`,
    `BACKUP_REMOTE=${site.backup?.remote ?? ""}`,
    `EGRESS=${site.egress?.enabled === false ? "off" : "on"}`,
    `MASK_PII=${maskPii(site) ? "on" : "off"}`,
    `GIT_HOST=${site.git?.host ?? "github"}`,
    `REPO_ACCESS=${site.repos?.access ?? "service-account"}`,
    `PROXY=${site.site?.proxy ?? "tailscale"}`,
    `UPGRADE_AUTO=${site.upgrade?.auto === true ? "on" : "off"}`,
    // Task details in Slack: on for the cluster's own stack and a demo; off for a client stack unless the client
    // allows details (notify.details), because Slack is an outside company. Always off for a trial,
    // which posts nothing to Slack (trialErrors refuses notify).
    `NOTIFY_DETAILS=${(site.notify?.details ?? !["client", "trial"].includes(st.kind)) ? "on" : "off"}`,
    `PUBLIC_KNOWLEDGE=${PUBLIC_KNOWLEDGE.test(site.repos?.knowledge ?? "") ? "yes" : "no"}`,
    // The GitHub token service: on with a github_apps block, and its port.
    `GITHUB_APPS=${hasApps(site) ? "on" : "off"}`,
    `GITHUB_TOKEN_PORT=${tokenPort(site) ?? ""}`,
    `BACKUP_TIME=${site.backup?.time ?? "02:00"}`,
    // Port jobs on other computers reach the gateway at this address, over Tailscale.
    `TAILNET_ADDRESS=${control?.tailnet_address ?? ""}`,
    // The control computer's limits: the most the stack's Docker VM may have (setup-host.sh checks).
    `LIMIT_CPUS=${control?.limits?.cpus ?? ""}`,
    `LIMIT_MEMORY_GB=${control?.limits?.memory_gb ?? ""}`,
    // The stack's control computer.
    `CONTROL_COMPUTER=${control?.name ?? ""}`,
  ]);
  const isIp = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":");
  const hosts = egressAllow(site);
  const ips = hosts.filter(isIp);
  // Squid refuses an empty list, so each list holds a placeholder that never matches.
  const egress = { allow: (hosts.filter((h) => !isIp(h)).join("\n") || "nothing.invalid") + "\n", allowIps: (ips.join("\n") || "192.0.2.1") + "\n", conf: squidConf(site) };
  return { litellm, kev, services, appEnv, jobNodes, porterEnv, tenantEnv, egress, gateway: gatewayConfig(site) };
}

if (isMain(import.meta.url)) {
  const [file, out] = process.argv.slice(2);
  if (!file || !out) { console.error("usage: render.mjs <site.json> <out dir>"); process.exit(2); }
  const given = JSON.parse(fs.readFileSync(file, "utf8"));
  // A client or demo stack's computers are checked against the cluster's own site.json.
  const cluster = process.env.CLUSTER_SITE && fs.existsSync(process.env.CLUSTER_SITE) ? JSON.parse(fs.readFileSync(process.env.CLUSTER_SITE, "utf8")) : undefined;
  const placed = placeStack(given);
  const errs = [...validate(given, { cluster }), ...placed.errs];
  if (errs.length) { console.error("site.json has problems:\n  - " + errs.join("\n  - ")); process.exit(1); }
  for (const note of placed.notes) console.log(note);
  for (const w of warnings(given)) console.log(`Warning: ${w}`);
  const site = placed.site;
  let r;
  try { r = render(site); } catch (e) {
    if (!(e instanceof EnvValueError)) throw e;
    console.error(`site.json has problems:\n  - ${e.message}`); process.exit(1);
  }
  fs.mkdirSync(path.join(out, "services"), { recursive: true });
  fs.writeFileSync(path.join(out, "litellm.yaml"), JSON.stringify(r.litellm, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "kev-engines.txt"), r.kev.join(",") + "\n");
  for (const [name, s] of Object.entries(r.services)) fs.writeFileSync(path.join(out, "services", `${name}.json`), JSON.stringify(s, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "app.env"), r.appEnv);
  fs.writeFileSync(path.join(out, "job-nodes.txt"), r.jobNodes.join(",") + "\n");
  fs.writeFileSync(path.join(out, "porter.env"), r.porterEnv);
  fs.writeFileSync(path.join(out, "tenant.env"), r.tenantEnv);
  fs.writeFileSync(path.join(out, "gateway.json"), JSON.stringify(r.gateway, null, 2) + "\n");
  fs.mkdirSync(path.join(out, "egress"), { recursive: true });
  fs.writeFileSync(path.join(out, "egress", "allow.txt"), r.egress.allow);
  fs.writeFileSync(path.join(out, "egress", "allow-ips.txt"), r.egress.allowIps);
  fs.writeFileSync(path.join(out, "egress", "squid.conf"), r.egress.conf);
  // One-time consents. Only CircleChat 1.x's filter took them, so nothing writes the list now. The
  // filter's settings still name the file, and Squid refuses an empty list, so the list holds a
  // name that never resolves.
  const once = path.join(out, "egress", "allow-once.txt");
  if (!fs.existsSync(once)) fs.writeFileSync(once, "nothing.invalid\n");
  console.log(`rendered: ${site.nodes.length} node(s), ${Object.keys(site.routes ?? {}).length} route(s), ${r.kev.length} Kev engine(s), ${r.jobNodes.length} job runner(s)`);
}
