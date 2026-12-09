#!/usr/bin/env node
// The model gateway's front door. Every agent turn and every port job sends its model requests
// here, with its own gateway key. The router picks the model for each request from the task's
// "Cloud models" setting (policy.mjs), then passes the request to LiteLLM, which talks to the
// cluster's models and to the cloud providers. LiteLLM sits on a network only the router joins, and
// only LiteLLM holds the cloud keys.
//
//   GET  /health
//   GET  /health/slots       slots and failures, from 127.0.0.1 only (below)
//   GET  /v1/models          the routes the key's agent may use
//   POST /v1/chat/completions, /v1/completions, /v1/messages
//                            a model request (OpenAI or Anthropic format); "model" names a route
//   POST /task-key           an agent key asks for a task key (port jobs): for { "task": "<id>" }, a
//                            task the agent created or is assigned to; with no body, the task of
//                            the agent's one running turn
// Every other path gets 404, whatever the key: LiteLLM's own endpoints, such as key and model
// management, stay out of reach.
//
// A task's setting and an agent's running turns come from a task source (createGateway's db). With a
// recursicachat_tasks block in gateway.json, the source is the RecursicaChat 2.0 server's gateway
// listener (rc-tasks.mjs): each task's "Model use" setting, for the agents named rc-<handle>. Without
// the block, or for any other agent, no task source answers (noTasks()): each request without a task
// key is outside a task, and cluster only, and /task-key finds no task.
//
// gateway.json's cloud_allowed is the stack's permission for cloud models (kit/render.mjs
// cloudAllowed). Without it, every request stays on the cluster, whatever the task's setting says.
//
// Each move of a task to the cloud is a switch. When a request the router places in its task goes to
// the agent's cloud key, and no cluster answer for the task came since its last switch, the router raises the task's switch
// count n in clocks.json and reports the switch to the task source (db.cloudSwitch(task, n, reason),
// reason "cloud_from_start" for cloud_now and "stalled" for cloud_after_wait). A report that fails
// stays in clocks.json, and the router sends it again each minute; the server keeps one row per
// switch, so a second report of one switch changes nothing. The spend log line of the request that
// made the switch records it as switch: { n, reason }.
//
// The router listens on two ports. Port 4000 serves the stack's own containers. Port 4001 is the
// port for port jobs on other computers, which setup-host.sh publishes only on the control
// computer's Tailscale address. On port 4001 every request needs a task key, /health included.
//
// A program's key (svc-<name>, from recursicachat.services in site.json) has two caps in gateway.json:
// max_parallel, the requests the key may have in flight at once, and daily_requests, the requests the
// key may send each day, midnight to midnight in the cluster's time zone (gateway.json's timezone).
// A request past either cap gets 429 at once, with a JSON error that names the cap. A key without
// caps, such as every agent's, has no such limit. A program's key reaches only its own routes, never a
// cloud model, and never a task: each of its requests is outside a task, so cluster only.
// A program's key may also name a group (gateway.json's group, such as "trials"), whose cap is shared:
// groups.<group>.max_parallel, the requests every key in the group may have in flight at once,
// together, on top of each key's own max_parallel. A request past the group's cap gets 429 at once,
// as past the key's own, with the error type group_too_many_at_once. A key that names a group with no
// settings, or a group cap that is not a whole number above 0, stops the gateway at its start
// (groupErrors), so no key ever runs without its group's cap.
//
// A cluster model may split its slots between agents: site.json's `slots` on the model, such as
// { "barb": 3, "betty": 1 }, which gateway.json carries on the model. Each gateway handle names the
// agent whose share the handle's requests use, as slots_agent in gateway.json: an agent's own handle
// and rc-<agent>, and a program's svc-<name> (kit/render.mjs slotsAgents). A request to the cluster
// whose agent already has its share in flight on the route's first cluster model waits at the
// gateway, oldest first, until one of the agent's requests on the model ends, for up to
// SHARE_WAIT_MS in all, then gets 429. The wait is part of gateway_wait_ms, and the spend log line
// names the share in `slots`. The task's wait and the caller's hang-up end the wait for a slot as
// they end any wait at the gateway.
// An agent the model's slots leave out, and every model without slots, go at once, as before.
//
// A program's key may also reach Kev-engine, the model Kev asks its yes/no questions of, when its
// gateway block in site.json lists Kev's computers (gateway.kev). Kev-engine speaks its own API, not
// a model API, so LiteLLM never sees these requests: POST /v1/systemone goes to the engines in
// gateway.json's list for the key, best first, with the engines' own key from <state>/kev-engine.key
// in place of the program's key. The router reads that file at each request, so a new engine key
// applies without a restart. An engine that can't be reached, or answers 429 or 5xx, passes the
// request to the next one. The program's caps count these requests too.
//
// Every request to a cluster model carries a cap on the reply's length: max_tokens, which Ollama
// takes as num_predict and stops at. Ollama goes on generating after a caller hangs up, so the cap
// travels with the request; nothing at the gateway can stop a generation once it is sent. The cap is
// the route's reply_cap in gateway.json (site.json's reply_caps, kit/render.mjs), or DEFAULT_REPLY_CAP
// (reply-caps.mjs).
// A caller's own lower max_tokens stands. A caller's num_predict is dropped, so the cap is the one
// limit. The spend log line names the cap as reply_cap when the gateway's cap was the limit, and
// at_reply_cap: true for a reply that stopped there (finish reason "length" or "max_tokens"). A caller
// that hangs up before the answer ends gets a line with status 499, since the model may go on to the
// cap. The morning summary lists both (cluster/daily-summary.mjs).
//
// Settings come from gateway.json (written by kit/render.mjs from site.json). State lives in the
// state folder: agent-keys.json (hashes only), task-key.secret, clocks.json (each task's first
// request, first cluster answer, switches and unsent switch reports) and service-counts.json (each capped key's day
// and the requests it sent that day, written at each request, so a restart keeps the count). The
// spend log gets one line per request:
// the time, the task, the agent, the key's name, the route, the server and the model that
// answered, the status and the token counts. The log holds no prompt and no answer.
//
// A failed try to the cluster gets a spend log line of its own, with try_failed: true, the status
// (502 when LiteLLM didn't answer, or the cluster's own status), a reason and the back-off before the
// next try. A cluster that answers 429 is busy, and the request goes on trying for as long as the
// cluster needs. When LiteLLM itself fails, by a refused or broken connection or a 5xx answer, for
// LITELLM_DOWN_MS in a row across every request, the gateway stops trying and answers 503 with the
// last error. Any answer from LiteLLM ends the run of failures. A request that waits for its agent's
// share of a model's slots longer than SHARE_WAIT_MS gets 429 with retry-after, its place in the
// queue, and a spend log line.
//
// Every slot a request holds is freed when the request ends, however it ends: a program key's cap
// slot when the response closes, and the agent's share slot when a try fails, the answer ends or
// the caller goes. Both are kept in memory, so a restart starts with every slot free.
//
//   GET /health/slots    from 127.0.0.1 inside the container only: each handle's requests in flight
//                        and caps, each share's busy and waiting requests, and whether LiteLLM is
//                        failing. No key, prompt or answer.
//
// gateway.json's log "counts" (a sealed stack, kit/render.mjs sealed) keeps only countsOnly's fields:
// names from site.json, numbers and timings. Error text and the caller's own words, such as the model
// name a request asked for, are dropped, since either can quote the request.
import dns from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { decide, settingFromRow } from "./policy.mjs";
import { loadKeys, taskKey, taskSecret, verify } from "./keys.mjs";
import { createAgentSlots, createLanes, waitFields } from "./waits.mjs";
import { SWITCH_REASONS, rcTasks } from "./rc-tasks.mjs";
import { DEFAULT_REPLY_CAP, withReplyCap } from "./reply-caps.mjs";

const MINUTE = 60_000;
export const SETTING_CACHE_MS = MINUTE;
// How long LiteLLM may keep failing, across every request, before a request gets 503 instead of
// another try: a refused or broken connection, or a 5xx answer. A 429, a busy cluster, never counts.
export const LITELLM_DOWN_MS = 2 * MINUTE;
// How long a request may wait for its agent's share of a model's slots before it gets 429.
export const SHARE_WAIT_MS = 10 * MINUTE;
// The retry-after on a 503 for a failing LiteLLM, and on a 429 for a full share, in seconds.
export const RETRY_AFTER_S = 60;
// The longest back-off between two tries to the cluster.
const MAX_BACKOFF_MS = MINUTE;
// A span of time for a person: "10 minutes", "1 minute", "45 seconds" or "0.2 seconds".
export function span(ms) {
  const round = (n) => Math.round(n * 10) / 10;
  if (ms >= MINUTE) { const m = round(ms / MINUTE); return `${m} minute${m === 1 ? "" : "s"}`; }
  const sec = round(ms / 1000);
  return `${sec} second${sec === 1 ? "" : "s"}`;
}
// The only LiteLLM paths a key reaches.
export const MODEL_PATHS = new Set(["/v1/chat/completions", "/v1/completions", "/v1/messages"]);
// Settings that load, unload or resize a model on its server: Ollama's keep_alive and its load
// options. site.json sets them for each model (kit/ollama.mjs), and the gateway's LiteLLM adds them to
// every request for the model. A caller's own values are dropped: at the top of the request, in its
// `options` and in its `extra_body`. So no client can unload a model the cluster keeps loaded, or load
// one with another context length. Other settings, such as temperature, pass through.
export const LOAD_SETTINGS = ["keep_alive", "num_ctx", "num_batch", "num_gpu", "main_gpu", "num_thread", "numa", "use_mmap", "use_mlock", "low_vram", "f16_kv", "num_keep"];
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A copy of the body without the named settings, at the top and inside extra_body, and with
// `options` also inside options and extra_body.options; and the paths it dropped, for the spend log.
function withoutSettings(body, names, { options = false } = {}) {
  const dropped = [];
  const strip = (o, at) => {
    const out = { ...o };
    for (const k of names) if (Object.hasOwn(out, k)) { dropped.push(at + k); delete out[k]; }
    return out;
  };
  let out = strip(body, "");
  for (const k of options ? ["options", "extra_body"] : ["extra_body"]) {
    if (!isObject(out[k])) continue;
    const inner = strip(out[k], `${k}.`);
    if (options && k === "extra_body" && isObject(inner.options)) inner.options = strip(inner.options, "extra_body.options.");
    out = { ...out, [k]: inner };
  }
  return { body: out, dropped };
}
export const withoutLoadSettings = (body) => withoutSettings(body, LOAD_SETTINGS, { options: true });
// Settings that ask a model to think before it answers: OpenAI's reasoning_effort and reasoning,
// Ollama's think, and Anthropic's thinking. Ollama refuses each of them for a model that can't think,
// with 400 "<model> does not support thinking", on its OpenAI-compatible chat API and on /api/chat
// (Ollama 0.40.16, server/routes.go). A model that site.json marks "thinking": false (kit/render.mjs)
// gets none of them: for a route with such a model, the gateway drops them at the top of the request
// and inside its extra_body before the request goes to the cluster. The spend log lists them in
// `dropped`. A route whose models think, and a request that goes to a cloud model, keep them.
export const REASONING_SETTINGS = ["reasoning_effort", "reasoning", "think", "thinking"];
export const withoutReasoning = (body) => withoutSettings(body, REASONING_SETTINGS);

// Ollama's own name for the reply's length (an option, or at the top of the request). Dropped, so the
// gateway's max_tokens is the one limit.
export const LENGTH_SETTINGS = ["num_predict"];
const withoutLengthSettings = (body) => withoutSettings(body, LENGTH_SETTINGS, { options: true });
// A reply's finish reasons that mean it stopped at its length limit: OpenAI's and Anthropic's.
const AT_LIMIT = new Set(["length", "max_tokens"]);

// Kev-engine's one path, for a program's key with Kev's computers in its gateway block.
// The fields a sealed stack's spend log keeps, each with a checked shape. Anything else is dropped.
const LOG_NAME = /^[A-Za-z0-9._:/@+-]{1,160}$/;
const LOG_NAMES = ["task", "agent", "group", "route", "key", "server", "model", "backend"];
const LOG_NUMBERS = ["status", "input_tokens", "output_tokens", "reply_cap", "gateway_wait_ms", "upstream_ms", "server_wait_ms", "tries", "ahead", "retry_in_ms"];
// What went wrong, on a line for a failed try or a request the gateway gave up on: a fixed word,
// so a sealed stack's log keeps it while the reason's text goes.
export const FAILURES = new Set(["litellm_unreachable", "cluster_error", "cluster_busy", "litellm_down", "share_wait", "answer_broke_off", "gateway_error"]);
export function countsOnly(line) {
  const name = (v) => (typeof v === "string" && LOG_NAME.test(v) ? v : null);
  const out = {};
  if (typeof line.time === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(line.time)) out.time = line.time;
  for (const k of LOG_NAMES) if (k in line) out[k] = name(line[k]);
  for (const k of LOG_NUMBERS) if (Number.isFinite(line[k])) out[k] = line[k];
  if (line.at_reply_cap === true) out.at_reply_cap = true;
  if (line.try_failed === true) out.try_failed = true;
  if (FAILURES.has(line.failure)) out.failure = line.failure;
  // a request the router could not place in one task: how many tasks it could have been
  if (Array.isArray(line.tasks)) out.task_count = line.tasks.length;
  if (line.slots && typeof line.slots === "object") {
    out.slots = { agent: name(line.slots.agent) };
    for (const k of ["cap", "wait_ms", "ahead"]) if (Number.isFinite(line.slots[k])) out.slots[k] = line.slots[k];
  }
  if (Number.isInteger(line.switch?.n)) out.switch = { n: line.switch.n };
  return out;
}

export const KEV_PATH = "/v1/systemone";
export const KEV_KEY_FILE = "kev-engine.key";

// --- addresses -----------------------------------------------------------------------------------
function ipToBig(ip) {
  if (net.isIPv4(ip)) return { v: 4, n: ip.split(".").reduce((a, x) => (a << 8n) + BigInt(Number(x)), 0n) };
  if (!net.isIPv6(ip)) return null;
  let [head, tail = ""] = ip.split("::");
  const parts = (s) => (s ? s.split(":") : []);
  let h = parts(head), t = parts(tail);
  const v4 = (arr) => { const last = arr[arr.length - 1]; if (last && last.includes(".")) { const b = ipToBig(last).n; arr.splice(-1, 1, (b >> 16n).toString(16), (b & 0xffffn).toString(16)); } };
  v4(h); v4(t);
  const fill = ip.includes("::") ? Array(8 - h.length - t.length).fill("0") : [];
  return { v: 6, n: [...h, ...fill, ...t].reduce((a, x) => (a << 16n) + BigInt(parseInt(x || "0", 16)), 0n) };
}
// "::ffff:172.18.0.5" is an IPv4 address.
export const plainIp = (ip) => String(ip ?? "").replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, "$1").replace(/%.*$/, "");
export function inCidr(ip, cidr) {
  const [base, bits] = cidr.split("/");
  const a = ipToBig(plainIp(ip)), b = ipToBig(base);
  if (!a || !b || a.v !== b.v) return false;
  const width = a.v === 4 ? 32n : 128n;
  const n = bits === undefined ? width : BigInt(bits);
  const shift = width - n;
  return a.n >> shift === b.n >> shift;
}

// Who may use a key: this container's own networks (such as the job filter's on this computer),
// the computer itself, and the stack's other computers from site.json.
export async function allowedSources(nodeAddresses, resolve = (h) => dns.lookup(h, { all: true })) {
  const out = ["127.0.0.0/8", "::1/128"];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list ?? []) if (i.cidr) out.push(i.cidr);
  for (const a of nodeAddresses ?? []) {
    if (net.isIP(a)) { out.push(a); continue; }
    try { for (const r of await resolve(a)) out.push(r.address); } catch { /* a name the container cannot resolve: use the computer's Tailscale IP in site.json */ }
  }
  return out;
}

// --- state ---------------------------------------------------------------------------------------
function jsonFile(file, fallback) {
  let data; try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch { data = fallback; }
  let timer = null;
  return {
    data,
    save() {
      if (timer) return;
      timer = setTimeout(() => { timer = null; fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); }, 200);
      timer.unref?.();
    },
  };
}

// The day a moment falls on in a time zone, as YYYY-MM-DD. An unknown time zone counts in UTC.
export function dayIn(ms, timeZone = "UTC") {
  let f;
  try { f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }); } catch { f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// The caps of each key that has some (gateway.json's max_parallel and daily_requests): the requests
// in flight, kept in memory, and each day's count, kept in <state>/service-counts.json. The count is
// written before the request goes on, so a restart never forgets a request. A key's group (groups,
// gateway.json's groups) caps the requests in flight of every key in the group together.
export function createCaps({ stateDir, timeZone = "UTC", now = Date.now, groups = {} }) {
  const file = path.join(stateDir, "service-counts.json");
  let counts = {};
  try { counts = JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { /* no count yet */ }
  const inFlight = new Map();
  const groupInFlight = new Map();
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(counts)); fs.renameSync(`${file}.tmp`, file); };
  return {
    // { ok: true, release } for a request within the caps, or { ok: false, type, message }.
    take(handle, { max_parallel: parallel, daily_requests: daily, group }) {
      const day = dayIn(now(), timeZone);
      const used = counts[handle]?.day === day ? counts[handle].requests : 0;
      if (Number.isInteger(daily) && used >= daily) {
        return { ok: false, type: "daily_limit", message: `${handle} has sent its ${daily} requests for ${day} (${timeZone}). The count starts again at midnight in ${timeZone}.` };
      }
      const busy = inFlight.get(handle) ?? 0;
      if (Number.isInteger(parallel) && busy >= parallel) {
        return { ok: false, type: "too_many_at_once", retryAfter: 1, message: `${handle} already has ${busy} requests in flight, its max_parallel. Send the next one when one finishes.` };
      }
      const shared = group === undefined ? null : groups[group]?.max_parallel;
      const groupBusy = groupInFlight.get(group) ?? 0;
      if (shared !== null && groupBusy >= shared) {
        return { ok: false, type: "group_too_many_at_once", group, retryAfter: 1, message: `${handle}'s group ${group} already has ${groupBusy} requests in flight, the group's max_parallel, shared by every key in the group. Send the next one when one finishes.` };
      }
      if (Number.isInteger(daily)) { counts[handle] = { day, requests: used + 1 }; save(); }
      inFlight.set(handle, busy + 1);
      if (shared !== null) groupInFlight.set(group, groupBusy + 1);
      let done = false;
      return { ok: true, release() {
        if (done) return;
        done = true;
        inFlight.set(handle, inFlight.get(handle) - 1);
        if (shared !== null) groupInFlight.set(group, groupInFlight.get(group) - 1);
      } };
    },
    inFlight: (handle) => inFlight.get(handle) ?? 0,
    groupInFlight: (group) => groupInFlight.get(group) ?? 0,
    count: (handle) => (counts[handle]?.day === dayIn(now(), timeZone) ? counts[handle].requests : 0),
  };
}
const capped = (agent) => agent?.max_parallel !== undefined || agent?.daily_requests !== undefined || agent?.group !== undefined;

// What in gateway.json's groups and the keys' group settings stops the gateway at its start, as a
// list: a key that names a group with no settings, or a group cap that is not a whole number above 0.
export function groupErrors(config) {
  const groups = config.groups ?? {};
  if (!groups || typeof groups !== "object" || Array.isArray(groups)) return ["groups must be an object: each group's name, and its max_parallel"];
  const errs = [];
  for (const [g, v] of Object.entries(groups)) {
    if (!Number.isInteger(v?.max_parallel) || v.max_parallel < 1) errs.push(`groups.${g}.max_parallel must be a whole number above 0: the requests every key in the group may have in flight at once, together`);
  }
  for (const [h, a] of Object.entries(config.agents ?? {})) {
    if (a?.group === undefined) continue;
    if (typeof a.group !== "string" || !Object.hasOwn(groups, a.group)) errs.push(`agents.${h}.group: ${JSON.stringify(a.group)} has no settings in groups. Add groups.${a.group}.max_parallel, or take the group off the key`);
  }
  return errs;
}

// --- the gateway ---------------------------------------------------------------------------------
// createGateway({ config, db, litellm, litellmKey, stateDir, spendLog, now, allow, refreshAllow })
//   db          the task source: { runTasks(handle) -> the task id of each of the agent's running
//                 turns (null for a turn outside a task), onTask(handle, task) -> true when the
//                 agent created or is assigned to the task, setting(task) -> row or null }. The
//                 default, noTasks(), knows no task. An optional cloudSwitch(task, n, reason)
//                 takes each switch report: "recorded", "duplicate" or "refused", or throws to be
//                 asked again after switchRetryMs.
//   litellm     LiteLLM's base URL, such as http://cc-litellm:4000
//   litellmKey  LiteLLM's master key. Only the router holds the master key, never an agent.
//   allow    the address ranges allowed to use a key (allowedSources)
//   refreshAllow  reads the address ranges again (allowedSources), for a network the container
//                 joined after the gateway started
//   retryMs, litellmDownMs, shareWaitMs  the first back-off, LITELLM_DOWN_MS and SHARE_WAIT_MS, for the tests
export function createGateway({ config, db = noTasks(), litellm, litellmKey = "", stateDir, spendLog, now = Date.now, allow = ["127.0.0.0/8", "::1/128"], refreshAllow = null, retryMs = 5000, switchRetryMs = MINUTE, litellmDownMs = LITELLM_DOWN_MS, shareWaitMs = SHARE_WAIT_MS }) {
  // setup-host.sh starts the gateway on one network and connects its other networks after the
  // start. A source outside the ranges read so far makes the gateway
  // read its networks again, at most every 5 seconds, before it refuses the key.
  let allowed = allow, readAt = -Infinity;
  const listed = (ip) => allowed.some((c) => inCidr(ip, c.includes("/") ? c : `${c}/${net.isIPv4(c) ? 32 : 128}`));
  async function insideCluster(ip) {
    if (listed(ip)) return true;
    if (!refreshAllow || now() - readAt < 5000) return false;
    readAt = now();
    try { allowed = await refreshAllow(); } catch { /* keep the ranges read before */ }
    return listed(ip);
  }
  // A key whose group has no cap would run without it: the gateway refuses to start instead.
  const refused = groupErrors(config);
  if (refused.length) throw new Error(`gateway.json: ${refused.join("; ")}`);
  fs.mkdirSync(stateDir, { recursive: true });
  const secret = taskSecret(stateDir);
  const clocks = jsonFile(path.join(stateDir, "clocks.json"), {});
  const caps = createCaps({ stateDir, timeZone: config.timezone ?? "UTC", now, groups: config.groups ?? {} });
  // Each cluster model's slots, for the spend log's estimate of a request's wait at its model server
  // (waits.mjs): the server's parallel setting from gateway.json, or none when site.json leaves it to
  // the server. A route names its models in order; a request is counted on the first.
  const lanes = createLanes((m) => config.models?.[m]?.parallel ?? null);
  // Each agent's share of a cluster model's slots (site.json's slots on the model), enforced.
  const shares = createAgentSlots((m, a) => config.models?.[m]?.slots?.[a] ?? null);
  // A route's cluster models in order; an agent may also name one cluster model as its route.
  const clusterOf = (route) => config.routes?.[route]?.models ?? (config.models?.[route] ? [route] : []);
  const backendOf = (route) => clusterOf(route)[0] ?? null;
  // A route with a model that can't think: LiteLLM may send a request to any of the route's models.
  const cantThink = (route) => clusterOf(route).some((b) => config.models?.[b]?.thinking === false);
  // The route's reply cap (gateway.json's reply_cap on the route), or the default.
  const capOf = (route) => {
    const v = config.routes?.[route]?.reply_cap;
    return Number.isInteger(v) && v > 0 ? v : DEFAULT_REPLY_CAP;
  };
  // LiteLLM's run of failures, across every request: since when, how many tries, and the last error.
  // Any answer from LiteLLM, a 429 included, ends the run.
  const down = { since: null, tries: 0, last: null };
  const litellmAnswered = () => { down.since = null; down.tries = 0; down.last = null; };
  const litellmFailed = (why) => { down.since ??= now(); down.tries++; down.last = why; };
  // Each handle's model requests in flight, for /health/slots: counted from arrival to the close of
  // the response.
  const active = new Map();
  const track = (handle, res) => {
    active.set(handle, (active.get(handle) ?? 0) + 1);
    res.once("close", () => active.set(handle, active.get(handle) - 1));
  };
  const settings = new Map();
  let keys = {}, keysAt = null;
  const keyFile = path.join(stateDir, "agent-keys.json");
  const currentKeys = () => {
    // rc-gateway-key.mjs and keys.mjs change the file while the gateway runs: a revoke applies at once.
    // Each save replaces the file, so a new inode marks a change even within one clock tick.
    let m = ""; try { const st = fs.statSync(keyFile); m = `${st.ino}:${st.mtimeMs}:${st.size}`; } catch { /* no keys yet */ }
    if (m !== keysAt) { keys = loadKeys(stateDir); keysAt = m; }
    return keys;
  };

  async function settingOf(task) {
    const hit = settings.get(task);
    if (hit && now() - hit.at < SETTING_CACHE_MS) return hit.setting;
    let setting;
    try { setting = settingFromRow(await db.setting(task)); } catch { setting = hit?.setting ?? { mode: "cluster_only" }; }
    settings.set(task, { setting, at: now() });
    return setting;
  }

  // Switch reports: each task's unsent reports wait in clocks.json (clock.reports) until the task
  // source takes them. A report the source refuses, or one older than a week, is dropped.
  const sending = new Set();
  async function sendSwitches() {
    if (typeof db.cloudSwitch !== "function") return;
    for (const [task, clock] of Object.entries(clocks.data)) {
      for (const r of [...(clock?.reports ?? [])]) {
        const id = `${task}:${r.n}`;
        if (sending.has(id)) continue;
        sending.add(id);
        let done = now() - r.at > 7 * 24 * 60 * MINUTE;
        if (!done) { try { done = Boolean(await db.cloudSwitch(task, r.n, r.reason)); } catch { /* asked again later */ } }
        sending.delete(id);
        if (done) { clock.reports = clock.reports.filter((x) => x.n !== r.n); if (!clock.reports.length) delete clock.reports; clocks.save(); }
      }
    }
  }
  if (typeof db.cloudSwitch === "function") {
    const timer = setInterval(() => { sendSwitches().catch(() => {}); }, switchRetryMs);
    timer.unref?.();
    // Reports a restart left unsent.
    setImmediate(() => { sendSwitches().catch(() => {}); });
  }
  // A request for the task goes to the cloud: a new switch unless the task's last request did too.
  function switchTo(task, clock, mode) {
    if (!clock || clock.onCloud) return null;
    const n = (clock.switches ?? 0) + 1;
    const reason = SWITCH_REASONS[mode] ?? "stalled";
    Object.assign(clock, { switches: n, onCloud: true });
    (clock.reports ??= []).push({ n, reason, at: now() });
    clocks.save();
    setImmediate(() => { sendSwitches().catch(() => {}); });
    return { n, reason };
  }

  function log(entry) {
    if (!spendLog) return;
    const line = { time: new Date(now()).toISOString(), ...entry };
    fs.appendFile(spendLog, JSON.stringify(config.log === "counts" ? countsOnly(line) : line) + "\n", () => {});
  }

  // Send one request to LiteLLM. Resolves once LiteLLM answers with headers, or rejects.
  function upstream(req, pathname, body, signal) {
    return new Promise((resolve, reject) => {
      const u = new URL(pathname, litellm);
      const payload = Buffer.from(JSON.stringify(body));
      const headers = { "content-type": "application/json", "content-length": payload.length, ...(litellmKey ? { authorization: `Bearer ${litellmKey}` } : {}) };
      for (const h of ["anthropic-version", "anthropic-beta", "accept"]) if (req.headers[h]) headers[h] = req.headers[h];
      const r = http.request(u, { method: "POST", headers, signal }, resolve);
      r.on("error", reject);
      r.end(payload);
    });
  }

  // Pass LiteLLM's answer to the caller, and read the model and token counts on the way past.
  function relay(res, up, entry, timing = null, gone = null) {
    const skip = new Set(["connection", "transfer-encoding", "keep-alive", "content-length"]);
    res.writeHead(up.statusCode, Object.fromEntries(Object.entries(up.headers).filter(([k]) => !skip.has(k))));
    // LiteLLM's x-litellm-model-id header is "<name>|<model that answered>" (kit/render.mjs), and
    // gateway.json names that model's server: "<node>/<server id>" for a cluster model, or the
    // provider for a cloud model.
    const id = String(up.headers["x-litellm-model-id"] ?? "");
    const answered = id.includes("|") ? id.slice(id.indexOf("|") + 1) : null;
    const info = answered ? config.models?.[answered] : null;
    const seen = { model: null, input: null, output: null, stop: null };
    let whole = "", pending = "";
    const read = (o) => {
      if (!o || typeof o !== "object") return;
      seen.model = o.model ?? o.message?.model ?? seen.model;
      // why the reply stopped: OpenAI's finish_reason, Anthropic's stop_reason (in a stream, the message_delta's)
      seen.stop = o.choices?.find?.((c) => c?.finish_reason)?.finish_reason ?? o.stop_reason ?? o.delta?.stop_reason ?? o.message?.stop_reason ?? seen.stop;
      const u = o.usage ?? o.message?.usage;
      if (u) {
        seen.input = u.prompt_tokens ?? u.input_tokens ?? seen.input;
        seen.output = u.completion_tokens ?? u.output_tokens ?? seen.output;
      }
    };
    up.on("data", (c) => {
      res.write(c);
      const text = c.toString("utf8");
      if (whole.length < 2_000_000) whole += text;
      // A streamed answer sends one JSON object per "data:" line.
      const lines = (pending + text).split("\n");
      pending = lines.pop();
      for (const l of lines) {
        const v = l.startsWith("data:") ? l.slice(5).trim() : "";
        if (v && v !== "[DONE]") { try { read(JSON.parse(v)); } catch { /* not JSON */ } }
      }
    });
    let ended = false;
    up.on("end", () => {
      if (!seen.model && whole.trim().startsWith("{")) { try { read(JSON.parse(whole)); } catch { /* not JSON */ } }
      ended = true;
      res.end();
      const endAt = now();
      if (timing?.ticket) lanes.leave(timing.ticket, endAt);
      timing?.slot?.release();
      // a reply that stopped at the gateway's cap: its finish reason says so, or it used the whole cap
      const atCap = entry.reply_cap !== undefined && up.statusCode < 300 && (AT_LIMIT.has(seen.stop) || (Number.isInteger(seen.output) && seen.output >= entry.reply_cap));
      log({ ...entry, server: info?.server ?? null, model: info?.model ?? answered ?? seen.model, backend: answered, status: up.statusCode, input_tokens: seen.input, output_tokens: seen.output, ...(atCap ? { at_reply_cap: true } : {}), ...(timing ? waitFields({ ...timing, endAt }) : {}) });
    });
    // LiteLLM's answer broke off: the caller's connection is closed, and the log says why.
    let broke = false;
    up.on("error", (e) => {
      if (timing?.ticket) lanes.leave(timing.ticket, now());
      timing?.slot?.release();
      if (!ended && !gone?.aborted) {
        broke = true;
        log({ ...entry, server: info?.server ?? null, model: info?.model ?? answered ?? seen.model, backend: answered, status: 502, failure: "answer_broke_off", reason: `LiteLLM's answer broke off: ${e?.code ?? e?.message ?? "no detail"}`, output_tokens: seen.output });
      }
      res.destroy();
    });
    // The caller hung up before the answer ended: the model may go on to the reply's cap (Ollama
    // doesn't stop when the caller goes), so the spend log keeps the request as a 499.
    res.once("close", () => {
      if (ended || broke) return;
      if (timing?.ticket) lanes.leave(timing.ticket, now());
      timing?.slot?.release();
      log({ ...entry, server: info?.server ?? null, model: info?.model ?? answered ?? seen.model, backend: answered, status: 499, reason: "the caller hung up before the answer ended", output_tokens: seen.output });
    });
  }

  const fail = (res, code, type, message, headers = {}) => {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify({ error: { type, message } }));
  };
  // A back-off that ends early when the caller goes, and leaves no listener behind on the signal.
  const wait = (ms, signal) => new Promise((r) => {
    const done = () => { clearTimeout(t); signal.removeEventListener("abort", done); r(); };
    const t = setTimeout(done, Math.max(0, ms ?? 0));
    signal.addEventListener("abort", done, { once: true });
  });

  async function modelRequest(req, res, pathname, who) {
    const receivedAt = now();
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 50_000_000) return fail(res, 413, "too_large", "The request is too large."); }
    let body; try { body = JSON.parse(raw); } catch { return fail(res, 400, "bad_json", "The request body is not JSON."); }
    if (!isObject(body)) return fail(res, 400, "bad_json", "The request body is not a JSON object.");
    const loading = withoutLoadSettings(body);
    body = loading.body;
    // A key for a handle site.json does not list gets no route and no cloud model: the gateway fails
    // closed, whatever an older gateway.json says about a fallback.
    const agent = config.agents?.[who.agent];
    if (!agent) return fail(res, 403, "unknown_agent", `Agent ${who.agent} is not in site.json's agents, so the agent's key reaches no model.`);
    track(who.agent, res);
    const routes = agent.routes ?? [];
    let route = body.model;
    // An agent asks for a route by its role, never a model. A name that is no route, such as a
    // model's name, goes to the agent's first route, and the spend log keeps the name as `asked`, so
    // an agent or a tool that still names a model shows up there.
    let asked = null;
    if (!routes.includes(route)) {
      if (config.routes?.[route] || String(route).startsWith("key/")) return fail(res, 403, "route_not_allowed", `Agent ${who.agent} may use ${routes.join(", ") || "no route"}, not ${route}.`);
      asked = body.model == null ? "(none)" : String(body.model).slice(0, 80);
      route = routes[0];
    }
    const askedField = asked === null ? {} : { asked };
    if (!route) return fail(res, 403, "no_route", `Agent ${who.agent} has no route in site.json.`);
    // What goes to the cluster: without a request to think, for a route with a model that can't, and
    // with the route's reply cap, which the model stops at whether or not the caller stays.
    const reasoning = cantThink(route) ? withoutReasoning(body) : { body, dropped: [] };
    const length = withoutLengthSettings(reasoning.body);
    const replyCap = withReplyCap(length.body, capOf(route));
    const clusterBody = replyCap.body;
    const capField = replyCap.cap === null ? {} : { reply_cap: replyCap.cap };
    // A key with caps: refused at once past any cap, its group's included, and counted otherwise. The
    // slot is free again when the answer ends or the caller goes.
    if (capped(agent)) {
      const slot = caps.take(who.agent, agent);
      if (!slot.ok) {
        log({ task: null, agent: who.agent, ...(slot.group ? { group: slot.group } : {}), route, ...askedField, key: null, model: null, status: 429, reason: slot.type });
        return fail(res, 429, slot.type, slot.message, slot.retryAfter ? { "retry-after": String(slot.retryAfter) } : {});
      }
      res.once("close", slot.release);
    }
    // The request's task: the task key's task, or the task of the agent's running turn. With more
    // than one running turn the router cannot tell which task the request belongs to, so the
    // request stays on the cluster, whatever the tasks' settings say. A program's key has no task.
    let tasks = [who.task];
    if (agent.service) tasks = [null];
    else if (!who.task) { try { tasks = [...new Set(await db.runTasks(who.agent))]; } catch { tasks = [null]; } }
    if (tasks.length === 0) tasks = [null];
    const unsure = tasks.length > 1;
    // The stack's permission for cloud models, the agent's cloud switch and the agent's key all
    // decide before any task setting does (policy.mjs).
    const view = { stack: config.cloud_allowed === true, cloud: agent.cloud !== false, key: agent.key ?? null, local: Boolean(config.routes?.[route]?.local) };
    const options = [];
    for (const t of tasks) {
      const setting = t ? await settingOf(t) : { mode: "cluster_only" };
      // A clock starts only for a request the router can place in its task.
      let clock = t ? clocks.data[t] ?? null : null;
      if (t && !unsure && !clock) { clock = clocks.data[t] = { firstRequestAt: now(), mode: setting.mode }; clocks.save(); }
      // A changed setting starts the task's clock again, so its stall counts from now and a task
      // turned down to the cluster first tries the cluster again. The switch count keeps counting.
      if (clock && !unsure && clock.mode !== setting.mode) {
        if (clock.mode !== undefined) { clock.firstRequestAt = now(); delete clock.startedAt; clock.onCloud = false; }
        clock.mode = setting.mode;
        clocks.save();
      }
      options.push({ task: t, clock, setting, d: decide({ task: t, setting, agent: view, clock, now: now() }) });
    }
    const picked = strictest(options);
    const { task, clock, setting } = picked;
    // A request the router cannot place in one task never goes to the cloud: every move to the
    // cloud is a switch, and a switch belongs to one task.
    const UNPLACED = "the request could not be placed in one task";
    const d = !unsure ? picked.d : view.local ? { target: "cluster", reason: UNPLACED } : { target: "fail", reason: `no cluster model, and ${UNPLACED}` };
    const entry = { task, agent: who.agent, route, ...(unsure ? { tasks, reason: d.reason } : {}), ...(loading.dropped.length ? { dropped: loading.dropped } : {}) };
    // the tries the gateway sends for this request, the cloud's included
    let tries = 0;
    const gone = new AbortController();
    res.on("close", () => { if (!res.writableEnded) gone.abort(); });
    Object.assign(entry, askedField);

    let cloudTry = false;
    const toCloud = async (reason) => {
      cloudTry = true;
      const model = config.keys?.[view.key]?.model;
      const sw = switchTo(task, clock, setting?.mode);
      tries++;
      const sentAt = now();
      const up = await upstream(req, pathname, { ...body, model }, gone.signal);
      relay(res, up, { ...entry, key: view.key, reason, ...(sw ? { switch: sw } : {}) }, { receivedAt, sentAt, tries }, gone.signal);
    };

    if (d.target === "fail") {
      const text = `The model gateway cannot run this task: ${d.reason}. Add a cluster model to the stack's site.json, or change the task's Cloud models setting.`;
      log({ ...entry, key: null, model: null, status: 409, reason: d.reason });
      return fail(res, 409, "no_cluster_model", text);
    }
    try {
      if (d.target === "cloud") return await toCloud(d.reason);
      // The cluster. A busy cluster (429) means try again for as long as the cluster needs, never the
      // cloud. A failing LiteLLM (no connection, or 5xx) means try again until LiteLLM has failed for
      // litellmDownMs in a row, then 503. Only the task's wait (d.until) moves the request to the cloud.
      // Each failed try gets a spend log line.
      let delay = retryMs;
      const backend = backendOf(route);
      // The agent's share of the backend's slots: held from a try's send to the answer's end, and
      // given back when the try fails, so a back-off never holds a slot. The caller's hang-up gives
      // it back too. slotWait sums the waits for a slot over the request's tries, and a request that
      // waits longer than shareWaitMs in all gets 429.
      const slotsAgent = agent.slots_agent ?? null;
      let held = null, slotWait = 0, slotAhead = 0;
      res.once("close", () => held?.release());
      const clusterFields = () => ({ ...entry, key: "cluster", ...capField, model: null, tries, gateway_wait_ms: Math.max(0, now() - receivedAt) });
      for (;;) {
        if (gone.signal.aborted) return;
        const left = d.until === undefined ? null : d.until - now();
        if (left !== null && left <= 0) return await toCloud("the task passed its wait");
        if (!view.local) { await wait(left, gone.signal); continue; }
        const stop = new AbortController();
        const onGone = () => stop.abort();
        gone.signal.addEventListener("abort", onGone, { once: true });
        let waitRanOut = false, shareFull = false, shareTimer = null;
        const timer = left === null ? null : setTimeout(() => { waitRanOut = true; stop.abort(); }, left);
        let ticket = null, sent = false, failed = null;
        const place = {};
        try {
          const queued = now();
          shareTimer = setTimeout(() => { shareFull = true; stop.abort(); }, Math.max(0, shareWaitMs - slotWait));
          held = await shares.take(backend, slotsAgent, stop.signal, place);
          clearTimeout(shareTimer);
          slotWait += now() - queued;
          // The caller hung up, the task's wait ran out, or the share stayed full too long.
          if (!held) throw new Error("the request left the queue for its agent's slots");
          shareFull = false;
          slotAhead = Math.max(slotAhead, held.ahead);
          tries++;
          const sentAt = now();
          ticket = backend ? lanes.enter(backend, sentAt) : null;
          sent = true;
          let up;
          try { up = await upstream(req, pathname, { ...clusterBody, model: route }, stop.signal); } catch (e) {
            if (!stop.signal.aborted) {
              const why = String(e?.code ?? e?.message ?? "no detail").slice(0, 200);
              failed = { status: 502, failure: "litellm_unreachable", reason: `LiteLLM didn't answer: ${why}`, down: why };
            }
            throw e;
          }
          if (timer) clearTimeout(timer);
          if (up.statusCode >= 500 || up.statusCode === 429) {
            up.resume();
            if (up.statusCode === 429) litellmAnswered();
            failed = up.statusCode === 429
              ? { status: 429, failure: "cluster_busy", reason: "the cluster answered 429: the model server is busy" }
              : { status: up.statusCode, failure: "cluster_error", reason: `the cluster answered ${up.statusCode}`, down: `the cluster answered ${up.statusCode}` };
            throw new Error(failed.reason);
          }
          litellmAnswered();
          // The cluster's answer starts the task, and ends the task's time on the cloud: the task's
          // next move to the cloud is a new switch.
          if (clock && !unsure && up.statusCode < 300 && (!clock.startedAt || clock.onCloud)) { clock.startedAt ??= now(); clock.onCloud = false; clocks.save(); }
          const dropped = [...loading.dropped, ...reasoning.dropped, ...length.dropped];
          const share = held.cap ? { slots: { agent: slotsAgent, cap: held.cap, wait_ms: slotWait, ...(slotAhead ? { ahead: slotAhead } : {}) } } : {};
          return relay(res, up, { ...entry, key: "cluster", ...capField, ...(dropped.length ? { dropped } : {}), ...share }, { receivedAt, sentAt, ticket, tries, slot: held }, gone.signal);
        } catch {
          if (ticket) lanes.leave(ticket, now());
          held?.release();
          held = null;
          if (timer) clearTimeout(timer);
          clearTimeout(shareTimer);
          // the caller hung up after the request went to the model: it may still generate, to the cap
          if (gone.signal.aborted) { if (sent) log({ ...entry, key: "cluster", ...capField, model: null, status: 499, reason: "the caller hung up before the model answered" }); return; }
          if (waitRanOut) continue;   // the task's wait ran out: the loop moves to the cloud
          if (shareFull) {
            // The agent's share stayed full: 429, with the share and the request's place in its queue.
            const cap = shares.state(backend, slotsAgent).cap;
            const reason = `${slotsAgent}'s share of ${backend} (${cap} slot${cap === 1 ? "" : "s"}) stayed full for ${span(slotWait)}. The request was number ${place.place ?? place.ahead ?? 1} in the share's queue, and came in at number ${place.ahead ?? 1}.`;
            log({ ...clusterFields(), status: 429, failure: "share_wait", reason, slots: { agent: slotsAgent, cap, wait_ms: slotWait, ...(place.ahead ? { ahead: place.ahead } : {}) } });
            return fail(res, 429, "share_full", `${reason} Send the request again later.`, { "retry-after": String(RETRY_AFTER_S) });
          }
          if (stop.signal.aborted) continue;
          let next = left === null ? delay : Math.min(delay, left);
          if (failed?.down) {
            litellmFailed(failed.down);
            const downFor = now() - down.since;
            if (downFor >= litellmDownMs) {
              const reason = `LiteLLM, the model server's front, isn't answering: ${down.last}. LiteLLM has failed ${down.tries} tr${down.tries === 1 ? "y" : "ies"} in a row over ${span(downFor)}.`;
              log({ ...clusterFields(), status: 503, failure: "litellm_down", reason });
              return fail(res, 503, "litellm_down", `${reason} Send the request again later.`, { "retry-after": String(RETRY_AFTER_S) });
            }
            // the next try comes no later than the end of the bound, so the 503 comes on time
            next = Math.min(next, litellmDownMs - downFor);
          }
          if (failed) log({ ...clusterFields(), status: failed.status, failure: failed.failure, reason: failed.reason, try_failed: true, retry_in_ms: next });
          await wait(next, gone.signal);
          delay = Math.min(delay * 2, MAX_BACKOFF_MS);
        } finally {
          gone.signal.removeEventListener("abort", onGone);
        }
      }
    } catch (e) {
      if (gone.signal.aborted || res.headersSent) return;
      const why = String(e?.code ?? e?.message ?? "no detail").slice(0, 200);
      log({ ...entry, key: cloudTry ? view.key : "cluster", model: null, status: 502, failure: "gateway_error", reason: `the model gateway could not reach a model: ${why}`, tries });
      fail(res, 502, "gateway_error", `The model gateway could not reach a model: ${e.message}`);
    }
  }

  // A Kev-engine request (KEV_PATH): only for a program's key whose gateway block lists Kev's
  // computers. The body goes on unread, to each engine in turn, best first.
  function kevUpstream(engine, raw, key, signal) {
    return new Promise((resolve, reject) => {
      const headers = { "content-type": "application/json", "content-length": raw.length, authorization: `Bearer ${key}` };
      const r = http.request(new URL(KEV_PATH, engine), { method: "POST", headers, signal }, resolve);
      r.on("error", reject);
      r.end(raw);
    });
  }
  async function kevRequest(req, res, who) {
    const agent = config.agents?.[who.agent];
    if (!agent) return fail(res, 403, "unknown_agent", `Agent ${who.agent} is not in site.json's agents, so the agent's key reaches no model.`);
    const engines = Array.isArray(agent.kev) ? agent.kev : [];
    if (!agent.service || !engines.length) return fail(res, 403, "route_not_allowed", `${who.agent} may not use Kev-engine: only a program whose gateway block lists Kev's computers (gateway.kev) may.`);
    track(who.agent, res);
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 50_000_000) return fail(res, 413, "too_large", "The request is too large."); chunks.push(c); }
    const raw = Buffer.concat(chunks);
    let key = "";
    try { key = fs.readFileSync(path.join(stateDir, KEV_KEY_FILE), "utf8").trim(); } catch { /* no key yet */ }
    if (!key) return fail(res, 503, "no_kev_key", `The gateway has no Kev-engine key yet (${KEV_KEY_FILE} in its state folder). Deploy KEV_ENGINE_KEY to the control computer.`);
    if (capped(agent)) {
      const slot = caps.take(who.agent, agent);
      if (!slot.ok) {
        log({ task: null, agent: who.agent, ...(slot.group ? { group: slot.group } : {}), route: "kev", key: null, model: null, status: 429, reason: slot.type });
        return fail(res, 429, slot.type, slot.message, slot.retryAfter ? { "retry-after": String(slot.retryAfter) } : {});
      }
      res.once("close", slot.release);
    }
    const gone = new AbortController();
    res.on("close", () => { if (!res.writableEnded) gone.abort(); });
    const tried = [];
    // The caller hung up before an engine answered, such as a Kev run that stopped on another
    // request's error: logged as the caller's cancel, never as an engine that failed.
    const hungUp = () => log({ task: null, agent: who.agent, route: "kev", key: null, model: null, status: 499, reason: "the caller hung up before a Kev-engine answered" });
    for (const engine of engines) {
      if (gone.signal.aborted) return hungUp();
      let up;
      try { up = await kevUpstream(engine, raw, key, gone.signal); } catch (e) {
        if (gone.signal.aborted) return hungUp();
        tried.push(`${engine}: ${e.code ?? e.message}`);
        continue;
      }
      if (up.statusCode >= 500 || up.statusCode === 429) { up.resume(); tried.push(`${engine}: ${up.statusCode}`); continue; }
      const skip = new Set(["connection", "transfer-encoding", "keep-alive", "content-length"]);
      res.writeHead(up.statusCode, Object.fromEntries(Object.entries(up.headers).filter(([k]) => !skip.has(k))));
      up.on("data", (c) => res.write(c));
      up.on("end", () => { res.end(); log({ task: null, agent: who.agent, route: "kev", key: "cluster", server: engine, model: "kev-engine", status: up.statusCode }); });
      up.on("error", () => res.destroy());
      return;
    }
    // each engine's own failure, in the log as in the answer: the log is where a person looks later
    log({ task: null, agent: who.agent, route: "kev", key: null, model: null, status: 502, reason: `no Kev-engine answered: ${tried.join("; ")}` });
    if (!res.headersSent) fail(res, 502, "kev_unavailable", `No Kev-engine answered: ${tried.join("; ")}.`);
  }

  // What /health/slots shows: each handle's requests in flight and caps, each group's requests in
  // flight and shared cap, each share's busy and waiting requests, and LiteLLM's run of failures.
  // Names from site.json and numbers only.
  function slotsReport() {
    const handles = {};
    for (const [h, a] of Object.entries(config.agents ?? {})) {
      const row = { in_flight: active.get(h) ?? 0 };
      if (Number.isInteger(a?.max_parallel)) row.max_parallel = a.max_parallel;
      if (Number.isInteger(a?.daily_requests)) { row.daily_requests = a.daily_requests; row.sent_today = caps.count(h); }
      if (typeof a?.group === "string") row.group = a.group;
      handles[h] = row;
    }
    const groupRows = Object.entries(config.groups ?? {}).map(([g, v]) => ({ group: g, max_parallel: v.max_parallel, in_flight: caps.groupInFlight(g) }));
    const shareRows = [];
    for (const [m, info] of Object.entries(config.models ?? {})) {
      for (const a of Object.keys(info?.slots ?? {})) shareRows.push({ model: m, agent: a, ...shares.state(m, a) });
    }
    const litellmRow = down.since === null
      ? { failing: false }
      : { failing: true, failing_since: new Date(down.since).toISOString(), failed_tries: down.tries, last_error: down.last, answers_503_after_s: Math.round(litellmDownMs / 1000) };
    return { ok: true, litellm: litellmRow, handles, ...(groupRows.length ? { groups: groupRows } : {}), shares: shareRows, share_wait_limit_s: Math.round(shareWaitMs / 1000) };
  }

  async function serve(req, res, jobsPort) {
    try {
      const { pathname } = new URL(req.url, "http://gateway");
      if (pathname === "/health" && !jobsPort) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ok":true}'); }
      // For a person on the control computer: docker exec into the gateway, then 127.0.0.1:4000.
      if (pathname === "/health/slots" && !jobsPort && req.method === "GET") {
        const ip = req.socket.remoteAddress;
        if (!inCidr(ip, "127.0.0.0/8") && !inCidr(ip, "::1/128")) return fail(res, 403, "loopback_only", "/health/slots answers only 127.0.0.1 inside the gateway's container.");
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify(slotsReport()));
      }
      if (!(await insideCluster(req.socket.remoteAddress))) {
        return fail(res, 403, "outside_cluster", "A gateway key works only inside the cluster.");
      }
      const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") || String(req.headers["x-api-key"] ?? "");
      const who = verify(auth, currentKeys(), secret);
      if (!who) return fail(res, 401, "invalid_key", "Unknown or revoked gateway key.");
      if (jobsPort && !who.task) return fail(res, 401, "task_key_needed", "This port takes only a port job's task key.");
      if (pathname === "/health") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ok":true}'); }
      if (req.method === "POST" && pathname === "/task-key") {
        if (who.task) return fail(res, 403, "agent_key_needed", "Only an agent key gets a task key.");
        if (config.agents?.[who.agent]?.service) return fail(res, 403, "agent_key_needed", "A program's key gets no task key: only an agent key does.");
        let raw = ""; for await (const c of req) { raw += c; if (raw.length > 10_000) break; }
        let asked = null; try { asked = raw.trim() ? JSON.parse(raw).task ?? null : null; } catch { return fail(res, 400, "bad_json", "The request body is not JSON."); }
        let task = null;
        if (asked !== null) {
          if (typeof asked !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(asked)) return fail(res, 400, "bad_task", "task must be a task id.");
          let ok = false; try { ok = await db.onTask(who.agent, asked); } catch { /* no database: no task */ }
          if (!ok) return fail(res, 403, "not_on_task", `Agent ${who.agent} neither created task ${asked} nor is assigned to the task.`);
          task = asked;
        } else {
          let running = [];
          try { running = [...new Set(await db.runTasks(who.agent))]; } catch { /* no database: no task */ }
          if (running.length > 1) return fail(res, 409, "many_tasks", `Agent ${who.agent} has more than one running turn. Name the task: {"task": "<task id>"}.`);
          task = running[0] ?? null;
        }
        if (!task) return fail(res, 409, "no_task", `Agent ${who.agent} has no running task. Name the task: {"task": "<task id>"}.`);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ key: taskKey(secret, currentKeys(), who.agent, task), task }));
      }
      if (req.method === "GET" && pathname === "/v1/models") {
        const routes = config.agents?.[who.agent]?.routes ?? [];
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ object: "list", data: routes.map((id) => ({ id, object: "model", owned_by: "cluster" })) }));
      }
      if (req.method === "POST" && MODEL_PATHS.has(pathname)) return await modelRequest(req, res, pathname, who);
      if (req.method === "POST" && pathname === KEV_PATH && !jobsPort) return await kevRequest(req, res, who);
      return fail(res, 404, "not_found", "The gateway passes on only model requests: POST /v1/chat/completions, /v1/completions or /v1/messages, and POST /v1/systemone for Kev-engine.");
    } catch (e) {
      if (!res.headersSent) fail(res, 500, "internal", e.message);
    }
  }
  const handler = (req, res) => serve(req, res, false);
  // The handler for port 4001, the port for port jobs.
  handler.jobs = (req, res) => serve(req, res, true);
  // Sends each unsent switch report now, for the tests.
  handler.sendSwitches = sendSwitches;
  return handler;
}

// The strictest of several decisions, for a request the router cannot place in one task: the task the
// spend log names. The request itself stays on the cluster (modelRequest). Cluster
// only (or a failure for want of a cluster model) beats any cloud use; a later move to the cloud
// beats an earlier one; cloud now comes last. Each option is { task, clock, setting, d }.
export function strictest(options) {
  const late = ({ d }) => (d.target === "cloud" ? -Infinity : d.until ?? Infinity);
  return options.reduce((a, b) => (late(b) > late(a) || (late(b) === late(a) && b.d.target === "fail") ? b : a));
}

// The task source when none runs: each lookup fails at once, as with a source the router cannot
// reach. So each request without a task key is outside a task, and cluster only.
export function noTasks() {
  const none = async () => { throw new Error("no task source"); };
  return { runTasks: none, setting: none, onTask: none };
}

// The task source gateway.json names: the RecursicaChat 2.0 server's gateway listener, with
// recursicachat_tasks { url, key_file, stall_minutes, handles }, or none. RC_TASKS_URL and
// RC_TASKS_KEY_FILE replace the block's url and key_file.
export function taskSource(config, env = {}) {
  const rc = config.recursicachat_tasks;
  const url = env.RC_TASKS_URL || rc?.url;
  const keyFile = env.RC_TASKS_KEY_FILE || rc?.key_file;
  if (!rc || typeof rc !== "object" || !url || !keyFile) return Object.assign(noTasks(), { describe: "task source: none, so every request is outside a task, and cluster only" });
  const source = rcTasks({ url, keyFile, handles: rc.handles ?? {}, stallMinutes: rc.stall_minutes });
  let hasKey = false;
  try { hasKey = fs.readFileSync(keyFile, "utf8").trim() !== ""; } catch { /* no key yet */ }
  const note = hasKey ? "" : `; no key in ${keyFile} yet, so every request stays on the cluster until the key is there`;
  return Object.assign(source, { describe: `task source: RecursicaChat at ${url}, for ${Object.keys(rc.handles ?? {}).length} agent(s)${note}` });
}

// Whether node was started with this file, compared after every link: the gateway's files are copied
// alone into its app folder, so the check is here, not in kit/main-module.mjs.
const isMain = (url) => { try { return fs.realpathSync(process.argv[1] ?? "") === fs.realpathSync(new URL(url)); } catch { return false; } };
if (isMain(import.meta.url)) {
  const env = process.env;
  const config = JSON.parse(fs.readFileSync(env.GATEWAY_CONFIG ?? "/etc/gateway/gateway.json", "utf8"));
  const allow = await allowedSources(config.nodes);
  const db = taskSource(config, env);
  const handler = createGateway({
    config, db, litellm: env.LITELLM_URL ?? "http://cc-litellm:4000",
    litellmKey: fs.readFileSync(env.LITELLM_KEY_FILE ?? "/state/litellm-master.key", "utf8").trim(),
    stateDir: env.GATEWAY_STATE ?? "/state", spendLog: env.SPEND_LOG ?? "/logs/spend.jsonl", allow,
    refreshAllow: () => allowedSources(config.nodes),
  });
  // A turn can wait for the cluster for as long as the turn runs.
  for (const [port, h] of [[4000, handler], [4001, handler.jobs]]) {
    const server = http.createServer(h);
    server.requestTimeout = 0; server.headersTimeout = 0; server.keepAliveTimeout = 65_000;
    server.listen(port, "0.0.0.0");
  }
  console.log(`gateway on :4000, and :4001 for port jobs; ${Object.keys(config.agents ?? {}).length} agent(s) in site.json`);
  for (const [m, info] of Object.entries(config.models ?? {})) {
    if (info?.slots) console.log(`slots on ${m}: ${Object.entries(info.slots).map(([a, n]) => `${a} ${n}`).join(", ")} of ${info.parallel ?? "the server's own number of"} slots`);
  }
  for (const [g, v] of Object.entries(config.groups ?? {})) {
    const members = Object.values(config.agents ?? {}).filter((a) => a?.group === g).length;
    console.log(`group ${g}: ${v.max_parallel} request(s) at once across its ${members} key(s)`);
  }
  console.log(db.describe);
}
