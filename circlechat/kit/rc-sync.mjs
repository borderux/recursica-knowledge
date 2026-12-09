#!/usr/bin/env node
// Keeps each agent on a RecursicaChat 2.0 server in step with the kit and the stack's site.json.
// circlechat/rc-sync.sh runs it, at setup and from the hourly job, and hands what it prints to the
// server's root-only CLI. Nothing of it runs inside the server, and it signs in to nothing.
//
// <folder> is the agent's folder in agents/: its job and name as a folder name, such as
// research-analyst-claire for @claire (kit/agent-folders.mjs finds it from the handle).
//
// For each agent with agents.<handle>.recursicachat in site.json, the agent is managed on the server
// (cli.ts manage): the API refuses changes to these five settings, and the sync sets them through the
// CLI (cli.ts agent-set, JSON on stdin):
//   instructions  portable/recursicachat/agents/<handle>/INSTRUCTIONS.md, which scripts/build-agents.mjs
//                 builds from agents/<folder>/SKILL.md and platform/recursicachat.md
//   autonomy      agents/<folder>/runtime/recursicachat.json
//   sandbox       agents/<folder>/runtime/recursicachat.json
//   model         gw-<handle>:<route>, with the route from agents.<handle>.recursicachat.model in
//                 site.json. gw-<handle> is the agent's own provider on the server, which rc-sync.sh
//                 sets first, with the key of the gateway handle rc-<handle>
//   budget        agents.<handle>.recursicachat.budget_usd in site.json, a monthly budget in US dollars
//   name          "name" in agents/<folder>/runtime/recursicachat.json, the agent's Name, such as
//                 "Claire", as agents/NAMES.md lists it. The handle never changes. A server too old to
//                 take a name doesn't print one in agent-get, and rc-sync.sh then leaves the name and
//                 the job out (want --no-name), with one warning.
//   job           "job" in the same file, the agent's Job, such as "Research analyst": the server's
//                 roleTitle. The chat shows "Claire (Research analyst)" over each message. A server too
//                 old to take a job doesn't print a roleTitle in agent-get, and rc-sync.sh then leaves
//                 the job out and sets the Name to "Claire (Research analyst)" (want --no-job), with
//                 one warning.
// and the agent's starters, the suggestions an empty chat with the agent shows: "starters" in
// agents/<folder>/runtime/recursicachat.json, a list of one-line texts. With none, the server shows
// its generic ones. A starter with [placeholders] opens a fill-in dialog, one field per placeholder,
// instead of sending. A server too old to keep starters doesn't print them in agent-get, and rc-sync.sh then
// leaves them out (want --no-starters).
// The CLI sets only the settings that differ. The server restarts an agent when the model or the
// sandbox changes, so a sync with nothing to change restarts nothing. The sync never adds an agent:
// an agent missing on the server is a failure, and the other agents still sync.
//
//   node rc-sync.mjs settings <site.json>        the wrapper's settings, one per line
//   node rc-sync.mjs server <site.json>          the server's own names, one per line (serverSettings)
//   node rc-sync.mjs agents <site.json>          for the key step: handle, gateway handle, provider,
//                                                model and routes, tab-separated, one agent per line
//   node rc-sync.mjs want <site.json> <handle> [--no-starters] [--no-name] [--no-job]
//                                                the agent's settings as JSON, for cli.ts agent-set;
//                                                --no-starters leaves the starters out, --no-name the
//                                                name and the job, and --no-job the job, with the job
//                                                in brackets after the name instead
//   node rc-sync.mjs form <site.json> <handle>   for a named server: what an admin enters on the server's
//                                                Add an agent form, for an agent not on the server yet
//   node rc-sync.mjs warn <site.json>            reads cli.ts agent-models on stdin; prints a warning
//                                                for each agent whose model can use another's key
// Exit 1 when the agent's settings could not be made, 2 on a usage or setup error.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rcInstance, rcAgents, rcHandle, rcProvider, recursicachatErrors, svcHandle, svcKeyFile } from "./render.mjs";
import { KNOWLEDGE_STATE, RC_KEY_FILE } from "./knowledge.mjs";
import { isMain } from "./main-module.mjs";
import { agentFolder } from "./agent-folders.mjs";

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// The server's CLI refuses longer instructions (MAX_INSTRUCTIONS in the server's managed.ts).
export const MAX_INSTRUCTIONS = 20_000;
// The server's CLI refuses more starters, or a longer one (MAX_STARTERS and MAX_STARTER_LENGTH in the
// server's starters.ts).
export const MAX_STARTERS = 8;
export const MAX_STARTER_LENGTH = 200;
// The server's CLI refuses a longer name or job (MAX_NAME and MAX_ROLE_TITLE in the server's managed.ts).
export const MAX_NAME = 40;
export const MAX_JOB = 60;

class SetupError extends Error {}

// The wrapper's settings: app, data, vault key file, the CLI's Node, the gateway's address for the
// server, and "account" when site.json still names the sync account the kit no longer uses, one per
// line. An empty first line means site.json has no recursicachat block.
export function wrapperSettings(site) {
  const rc = site.recursicachat;
  if (rc === undefined) return ["", "", "", "", "", ""];
  const port = site.site?.gateway_local_port;
  return [rc.app ?? rcInstance(rc).app, rc.data ?? rcInstance(rc).data, rc.vault_key_file ?? "", rc.node ?? "", port ? `http://127.0.0.1:${port}/v1` : "", rc.account !== undefined ? "account" : ""].map(String);
}

// The server's own names, for the wrappers, one per line (kit/render.mjs rcInstance): the instance's
// name, empty for the first server; the server account's home and its Colima VM's Docker socket, for
// rc-sync.sh's skills step; the server's address, for rc-check-agent.sh; and the knowledge MCP
// server's key for RecursicaChat and the record of what the sync registered on this server, for
// rc-sync.sh's knowledge step. Each server keeps a record of its own: rc-registered.json for the
// first, rc-registered-<instance>.json for a named one. Last, the server's account, which runs
// Docker's command for rc-sync.sh's skills step. Empty lines without a recursicachat block.
export function serverSettings(site) {
  const rc = site.recursicachat;
  if (rc === undefined) return ["", "", "", "", "", "", ""];
  const i = rcInstance(rc);
  return [i.name, i.home, i.socket, i.url, RC_KEY_FILE, `${KNOWLEDGE_STATE}/rc-registered${i.suffix}.json`, i.account];
}

// Each member session circlechat/rc-session.sh keeps fresh: the email, the account and the file.
export function rcSessions(site) {
  return (site.recursicachat?.sessions ?? []).map((s) => [s.email, s.account, s.file]);
}

// Each service circlechat/rc-service.sh sets up: the name, the account, the file and the agents it
// drives, comma-separated; then its gateway handle, the file for its gateway key, and the routes of
// its gateway block, comma-separated, last, so a service with no block ends its line with nothing.
// A program that only asks models drives no agent: its agents are "-", never an empty field, because
// bash's read merges two tabs in a row and every later field would move one place.
export function rcServices(site) {
  return (site.recursicachat?.services ?? []).map((s) => [s.name, s.account, s.file, (s.agents ?? []).join(",") || "-",
    svcHandle(s.name), svcKeyFile(s), (s.gateway?.routes ?? []).join(",")]);
}

// What the root step needs for each agent: the handle, the gateway handle, the provider, the model
// (a route) and every route the agent's key may use.
export function rootAgents(site) {
  const all = Object.keys(site.routes ?? {});
  return rcAgents(site).map((h) => {
    const a = site.agents[h];
    return [h, rcHandle(h), rcProvider(h), a.recursicachat.model, (Array.isArray(a.routes) ? a.routes : all).join(",")];
  });
}

// What the kit and site.json want for one agent. Throws with a message for the operator.
export function wanted(site, handle, kitRoot = KIT_ROOT) {
  const s = site.agents?.[handle]?.recursicachat;
  if (!s) throw new Error(`site.json has no agents.${handle}.recursicachat`);
  const file = path.join(kitRoot, "portable", "recursicachat", "agents", handle, "INSTRUCTIONS.md");
  const folder = agentFolder(kitRoot, handle) ?? `agents/${handle}`;
  if (!fs.existsSync(file)) throw new Error(`the kit has no RecursicaChat instructions for ${handle}. Add ${folder}/platform/recursicachat.md and recursicachat to the agent's targets, then run npm run agents:build`);
  const instructions = fs.readFileSync(file, "utf8");
  if (instructions.length > MAX_INSTRUCTIONS) throw new Error(`${handle}'s instructions are ${instructions.length} characters, and the server keeps only ${MAX_INSTRUCTIONS}. Shorten the instructions`);
  const token = /\{\{[A-Z0-9_]+\}\}|@[A-Z0-9_]+@/.exec(instructions);
  if (token) throw new Error(`${handle}'s instructions still hold the token ${token[0]}, and RecursicaChat fills in no token`);
  const runAt = `${folder}/runtime/recursicachat.json`;
  const runFile = path.join(kitRoot, ...runAt.split("/"));
  if (!fs.existsSync(runFile)) throw new Error(`the kit has no ${runAt}, for the agent's autonomy and sandbox`);
  const run = JSON.parse(fs.readFileSync(runFile, "utf8"));
  if (!["ask", "act", "auto"].includes(run.autonomy)) throw new Error(`${runAt}: autonomy must be ask, act or auto`);
  if (!["docker", "local"].includes(run.sandbox)) throw new Error(`${runAt}: sandbox must be docker or local`);
  const starters = startersIn(run.starters, runAt);
  const name = lineIn(run.name, "name", MAX_NAME, runAt);
  const job = lineIn(run.job, "job", MAX_JOB, runAt);
  if (job !== undefined && name === undefined) throw new Error(`${runAt}: a "job" needs a "name"`);
  if (job !== undefined && withJob(name, job).length > MAX_NAME)
    throw new Error(`${runAt}: "${withJob(name, job)}" is ${withJob(name, job).length} characters, and a server too old to take a job keeps a name of at most ${MAX_NAME}`);
  return { ...(name ? { name } : {}), ...(job ? { roleTitle: job } : {}), instructions, model: `${rcProvider(handle)}:${s.model}`, autonomy: run.autonomy, sandbox: run.sandbox, budgetCents: Math.round(s.budget_usd * 100), starters };
}

// The name or the job from the runtime file, checked as the server checks it; undefined when the
// file has none.
export function lineIn(value, key, max, at) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) throw new Error(`${at}: "${key}" must be one line of text`);
  if (value.trim().length > max) throw new Error(`${at}: "${key}" is ${value.trim().length} characters, and the server keeps at most ${max}`);
  return value.trim();
}

// The name with the job in brackets, as the chat shows it over a message: "Claire (Research analyst)".
export const withJob = (name, job) => `${name} (${job})`;

// The starters from the runtime file, checked as the server checks them; none when it names none.
export function startersIn(list, at) {
  if (list === undefined) return [];
  const bad = (why) => new Error(`${at}: ${why}`);
  if (!Array.isArray(list)) throw bad('"starters" must be a list of one-line texts');
  if (list.length > MAX_STARTERS) throw bad(`"starters" has ${list.length}, and the server keeps at most ${MAX_STARTERS}`);
  const out = list.map((x, k) => {
    if (typeof x !== "string" || !x.trim() || /[\r\n]/.test(x)) throw bad(`starter ${k + 1} must be one line of text`);
    if (x.trim().length > MAX_STARTER_LENGTH) throw bad(`starter ${k + 1} is ${x.trim().length} characters, and the server keeps at most ${MAX_STARTER_LENGTH}`);
    return x.trim();
  });
  if (new Set(out).size !== out.length) throw bad("each starter must differ from the others");
  return out;
}

// The labels of the server's Add an agent form (web/src/screens/Agent.tsx in the server).
const AUTONOMY_LABELS = { ask: "Asks first", act: "Does it, then tells me", auto: "Fully on its own" };
const SANDBOX_LABELS = { docker: "docker, its own container", local: "local, a process on the server" };

// For a server named by recursicachat.instance, the sync adds no agent and signs in as no one:
// agents are added only by an admin, on the server's Add an agent form. For an agent not on the
// server yet, rc-sync.sh prints these lines, skips the agent, and keeps the rest. Once the agent is
// on the server, the next sync gives it its gateway provider and key, marks it managed, and sets
// the five settings and the starters, as for every agent. The sync makes the agent's gateway provider
// before it prints these lines (rc-sync.sh step 0), so the form offers the agent's own model: the form
// lists only the server's providers, and the server's CLI changes only a provider it made (cli.ts
// set-provider), never one an admin adds in the app. Throws as wanted does.
export function formLines(site, handle, instance, kitRoot = KIT_ROOT) {
  const w = wanted(site, handle, kitRoot);
  const [, , provider, , routes] = rootAgents(site).find((r) => r[0] === handle);
  const name = w.name ?? handle.charAt(0).toUpperCase() + handle.slice(1);
  const dollars = (w.budgetCents / 100).toFixed(2);
  return [
    `skipped: @${handle} is not on the server named ${instance}. The sync adds no agent and signs in as no one: an admin adds @${handle} on the server's Add an agent form first, with:`,
    `  Name: ${name}, with the handle ${handle} (select the handle under the name to change it)`,
    ...(w.roleTitle ? [`  Job: ${w.roleTitle}`] : []),
    "  Engine: Hermes Agent",
    `  Model: ${w.model} (the provider ${provider}, which this sync made, with the models ${routes})`,
    `  Pick no other model and add no provider: every other gw- provider is another agent's key, and an agent with no provider named runs on the server's first one. When ${w.model} isn't in the list, the sync couldn't make ${provider}: the lines above say why`,
    `  Sandbox: ${SANDBOX_LABELS[w.sandbox]}`,
    `  How much it does on its own: ${AUTONOMY_LABELS[w.autonomy]}`,
    `  Instructions: leave them empty. The sync sets them from portable/recursicachat/agents/${handle}/INSTRUCTIONS.md`,
    `  Then, on the agent's page: Monthly budget $${dollars}`,
    `then the next sync gives @${handle} the provider ${provider} with its own gateway key, marks @${handle} managed, and sets its name, job, instructions, model, autonomy, sandbox, monthly budget and starters`,
  ];
}

// Warnings about agents whose model can use another agent's key, from cli.ts agent-models: an agent
// whose model names no provider takes the server's first provider of its kind, which can be an
// agent's gateway provider; and one whose model names another agent's gw- provider uses that key.
export function warnings(models) {
  const out = [];
  for (const line of String(models).split("\n")) {
    const [handle, model = ""] = line.split("\t");
    if (!handle) continue;
    const pid = model.includes(":") ? model.split(":")[0] : "";
    if (!pid) out.push(`warning: @${handle}'s model names no provider, so the server gives @${handle} the first provider of its kind. Set a model as <provider>:<model>.`);
    else if (pid.startsWith("gw-") && pid !== rcProvider(handle)) out.push(`warning: @${handle}'s model uses ${pid}, another agent's gateway key. Give @${handle} a provider of its own.`);
  }
  return out;
}

function readSite(file) {
  if (!file || !fs.existsSync(file)) throw new SetupError(`No site.json at ${file ?? "(none given)"}.`);
  const site = JSON.parse(fs.readFileSync(file, "utf8"));
  const errs = recursicachatErrors(site);
  if (errs.length) throw new SetupError(`site.json: ${errs.join("; ")}`);
  return site;
}

async function readAll(stream) {
  let text = "";
  for await (const chunk of stream) text += chunk;
  return text;
}

export async function main(argv = process.argv.slice(2), { stdin = process.stdin, out = (t) => process.stdout.write(t), log = console.error, kitRoot = KIT_ROOT } = {}) {
  const [cmd, file, handle, flag] = argv;
  const flags = argv.slice(3);
  try {
    if (cmd === "settings") {
      out(wrapperSettings(readSite(file)).join("\n") + "\n");
      return 0;
    }
    if (cmd === "server") {
      out(serverSettings(readSite(file)).join("\n") + "\n");
      return 0;
    }
    if (cmd === "sessions") {
      for (const row of rcSessions(readSite(file))) out(row.join("\t") + "\n");
      return 0;
    }
    if (cmd === "services") {
      for (const row of rcServices(readSite(file))) out(row.join("\t") + "\n");
      return 0;
    }
    if (cmd === "agents") {
      for (const row of rootAgents(readSite(file))) out(row.join("\t") + "\n");
      return 0;
    }
    if (cmd === "want" && handle && flags.every((f) => ["--no-starters", "--no-name", "--no-job"].includes(f)) && new Set(flags).size === flags.length) {
      const site = readSite(file);
      try {
        const w = wanted(site, handle, kitRoot);
        if (flags.includes("--no-starters")) delete w.starters;
        if (flags.includes("--no-name")) {
          delete w.name;
          delete w.roleTitle;
        } else if (flags.includes("--no-job") && w.roleTitle) {
          w.name = withJob(w.name, w.roleTitle);
          delete w.roleTitle;
        }
        out(JSON.stringify(w) + "\n");
        return 0;
      } catch (e) {
        log(e.message);
        return 1;
      }
    }
    if (cmd === "form" && handle && flag === undefined) {
      const site = readSite(file);
      const name = site.recursicachat?.instance;
      if (typeof name !== "string") throw new SetupError("form is for a server named by recursicachat.instance");
      try {
        for (const l of formLines(site, handle, name, kitRoot)) out(`${handle}: ${l}\n`);
        return 0;
      } catch (e) {
        log(e.message);
        return 1;
      }
    }
    if (cmd === "warn") {
      readSite(file);
      for (const w of warnings(await readAll(stdin))) out(w + "\n");
      return 0;
    }
    throw new SetupError("usage: rc-sync.mjs settings <site.json> | server <site.json> | sessions <site.json> | services <site.json> | agents <site.json> | want <site.json> <handle> [--no-starters] [--no-name] [--no-job] | form <site.json> <handle> | warn <site.json> < models");
  } catch (e) {
    log(e instanceof SetupError ? e.message : `The sync stopped: ${e.message}`);
    return 2;
  }
}

if (isMain(import.meta.url)) process.exitCode = await main();
