#!/usr/bin/env node
// The gateway health check, on the control computer. A root job runs it each hour from root's copy
// of the kit (install-cluster.sh, unit cluster-gateway-health), so a gateway that stops answering
// can't go unnoticed. Each run:
//
//   1. Reads the state of the cluster's own gateway containers, cc-gateway and cc-litellm, as the
//      owner, the way setup-host.sh runs Docker. Each must be running: a container that is
//      restarting, has exited or is missing fails the run.
//   2. Sends one small chat request through the gateway at site.gateway_local_port, with a key made
//      only for this check: the handle svc-gateway-health, with one route, one request at a time
//      and a small daily cap (kit/render.mjs gatewayHealth). The key is root's alone, mode 400, in
//      /var/lib/agent-cluster/gateway-health.key. The run issues the key when the file doesn't hold
//      the key the gateway records, and checks it on the gateway's model list first, as
//      kit/rc-gateway-key.mjs does for a service's key. A reply with a choice passes.
//
// The gateway reads its settings when it starts, so a gateway started before the handle existed
// gives the key no route. Until the gateway's next restart, the run checks the containers and the
// router's /health alone, and the cluster's channel hears that once (notice.mjs).
//
// After two failed runs in a row, the cluster's channel gets one post with the reason. Once the
// gateway passes again, the channel gets one more post. A post that fails is tried again the next
// hour. Each run records its result for the morning summary and the nightly security check, which
// notices a check that stopped running (kit/job-status.mjs, job gateway-health). A Slack line names
// a container, a status code or a route, never a key.
//
//   node gateway-health.mjs     the hourly run, as root. Exits 0 when the gateway passes, 1 when
//                               it fails, and 2 when not run as root.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { STATUS_DIR, writeStatus } from "../kit/job-status.mjs";
import { isMain } from "../kit/main-module.mjs";
import { issueChecked, keyFileCurrent } from "../kit/rc-gateway-key.mjs";
import { HEALTH_HANDLE, HEALTH_KEY_FILE, gatewayHealth } from "../kit/render.mjs";
import { clusterSiteFile, stackDir } from "../kit/stack-paths.mjs";
import { notice } from "./notice.mjs";
import { ownerPath } from "./owner-path.mjs";

export const JOB = "gateway-health";
export const STATE_FILE = "/var/lib/agent-cluster/gateway-health.json";
export const CONTAINERS = ["cc-gateway", "cc-litellm"];
// Failed runs in a row before the post: one bad hour, such as a restart, posts nothing.
export const FAILS_TO_POST = 2;
export const REQUEST_MS = 120_000;
const MINUTE = 60_000;

const oneLine = (t, max = 160) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * What is wrong with the containers, from each one's `docker inspect` answer: { ok, out } where out
 * is "<status> <restarting>", such as "running false". [] when both run.
 */
export function containerProblems(inspect, names = CONTAINERS) {
  const out = [];
  for (const name of names) {
    const r = inspect(name);
    const [status, restarting] = String(r?.out ?? "").trim().split(/\s+/);
    if (!r?.ok) out.push(/no such (object|container)/i.test(r?.out ?? "") ? `${name} is missing` : `${name} could not be read (${oneLine(r?.out, 80) || "docker failed"})`);
    else if (restarting === "true" || status === "restarting") out.push(`${name} is restarting`);
    else if (status !== "running") out.push(`${name} is ${status || "in no known state"}, not running`);
  }
  return out;
}

/**
 * The check's key: the key file's key when the gateway records it, or a new one.
 *   returns { key } or { waiting: why } when the running gateway gives the handle no route yet, or
 *   { problem: why }.
 *   deps: current(dir, handle, file), issue({ dir, handle, url, model, routes }), read(file),
 *   write(file, key): the file, root's alone, mode 400, written whole or not at all
 */
export async function healthKey({ dir, health, file = HEALTH_KEY_FILE, deps }) {
  if (deps.current(dir, HEALTH_HANDLE, file)) {
    try { return { key: String(deps.read(file)).trim() }; } catch (e) { return { problem: `${file} could not be read (${e.code ?? e.message})` }; }
  }
  let key;
  try {
    key = await deps.issue({ dir, handle: HEALTH_HANDLE, url: health.url, model: health.route, routes: [health.route] });
  } catch (e) {
    const why = String(e?.message ?? e);
    // A gateway started before the handle existed: its settings name no route for the key yet.
    if (/gives \S+ no route|not every route of the service/.test(why)) return { waiting: "the running gateway has no route for the health check's key yet. It gets one at the gateway's next restart, which setup-host.sh does" };
    return { problem: `the health check's key could not be made: ${oneLine(why.replace(/^\S+'s new key failed the check, and is revoked: /, ""))}` };
  }
  try { deps.write(file, key); } catch (e) { return { problem: `${file} could not be written (${e.code ?? e.message})` }; }
  return { key };
}

/** One small chat request through the gateway: null when a reply with a choice comes back, or why not. */
export async function chatProblem({ url, key, route, fetchImpl = globalThis.fetch, timeout = REQUEST_MS }) {
  let r;
  try {
    r = await fetchImpl(`${url}/chat/completions`, {
      method: "POST", signal: AbortSignal.timeout(timeout),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: route, messages: [{ role: "user", content: "Reply with the word OK." }], max_tokens: 16, stream: false }),
    });
  } catch (e) {
    return e?.name === "TimeoutError" ? `the chat request on route ${route} got no answer in ${timeout / 1000} seconds` : `the gateway did not answer the chat request (${oneLine(e?.cause?.code ?? e?.message, 80)})`;
  }
  let j = null;
  try { j = await r.json(); } catch {}
  if (!r.ok) {
    const msg = oneLine(j?.error?.message ?? j?.message ?? "", 120);
    return `the gateway answered the chat request on route ${route} with ${r.status}${msg ? `: ${msg}` : ""}`;
  }
  return Array.isArray(j?.choices) && j.choices.length ? null : `the gateway answered the chat request on route ${route} with no reply`;
}

/** The router's own /health: null when it answers 200, or why not. */
export async function routerProblem({ url, fetchImpl = globalThis.fetch }) {
  const base = String(url).replace(/\/v1\/?$/, "");
  try {
    const r = await fetchImpl(`${base}/health`, { signal: AbortSignal.timeout(15_000) });
    return r.status === 200 ? null : `the gateway's /health answered ${r.status}`;
  } catch (e) { return `the gateway's /health did not answer (${oneLine(e?.cause?.code ?? e?.message, 80)})`; }
}

/**
 * One check: { ok, problems, waiting }. Every outside effect comes through deps:
 *   inspect(name): { ok, out } of docker inspect as the owner; site: the cluster's site.json;
 *   dir: the gateway's state folder; fetchImpl; current, issue, read, write: for healthKey
 */
export async function check({ site, dir, deps }) {
  const health = gatewayHealth(site);
  const problems = containerProblems(deps.inspect);
  if (!health) {
    problems.push("site.json gives the health check no gateway to ask: it needs site.gateway_local_port and a route with cluster models only");
    return { ok: false, problems, waiting: "" };
  }
  const k = await healthKey({ dir, health, deps });
  if (k.problem) problems.push(k.problem);
  if (k.waiting) {
    const p = await routerProblem({ url: health.url, fetchImpl: deps.fetchImpl });
    if (p) problems.push(p);
  } else if (k.key) {
    const p = await chatProblem({ url: health.url, key: k.key, route: health.route, fetchImpl: deps.fetchImpl, timeout: deps.timeout });
    if (p) problems.push(p);
  }
  return { ok: problems.length === 0, problems, waiting: k.waiting ?? "" };
}

const clock = (t, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));

/**
 * The posts one result calls for, and the state after them. state: { fails, since, reason, posted }.
 * After FAILS_TO_POST failed runs in a row: one post. After that post, one more when the gateway passes.
 *   post(text): { ok } of one post in the cluster's channel. A failed post changes no record, so the
 *   next run tries again.
 */
export async function report({ computer, result, state, post, now = Date.now(), tz = "UTC" }) {
  const reason = result.problems.join("; ");
  if (!result.ok) {
    state.fails = (state.fails ?? 0) + 1;
    state.since ??= now;
    state.reason = reason;
    if (state.fails >= FAILS_TO_POST && !state.posted) {
      const r = await post(`:rotating_light: Gateway on ${computer}: the hourly health check failed ${state.fails} times in a row, since ${clock(state.since, tz)}. ${reason}.`).catch(() => ({ ok: false }));
      if (r?.ok !== false) state.posted = now;
    }
  } else {
    if (state.posted) {
      const r = await post(`:white_check_mark: Gateway on ${computer} answers again: the health check passed at ${clock(now, tz)}, after failing since ${clock(state.since ?? state.posted, tz)}.`).catch(() => ({ ok: false }));
      if (r?.ok === false) return state;
    }
    for (const k of ["fails", "since", "reason", "posted"]) delete state[k];
  }
  // The key that waits for the gateway's restart: once, then again after 24 hours (notice.mjs).
  if (result.waiting) await notice(state, "waiting", "route", `:information_source: Gateway on ${computer}: ${result.waiting}. Until then the hourly health check reads the containers and the gateway's /health, and sends no chat request.`, post, now);
  else delete state.waiting;
  return state;
}

// The real effects. Runs as root.
export function realDeps({ env, ccDir, spawn = spawnSync, fsx = fs }) {
  let context = "";
  try { context = (/^DOCKER_CONTEXT=(.*)$/m.exec(fsx.readFileSync(path.join(ccDir, "kit-out/tenant.env"), "utf8")) ?? [])[1] ?? ""; } catch {}
  return {
    inspect: (name) => {
      const r = spawn("/usr/bin/sudo", ["-u", env.OWNER, "-H", "/usr/bin/env", `PATH=${ownerPath()}`, ...(context ? [`DOCKER_CONTEXT=${context}`] : []),
        "docker", "inspect", "-f", "{{.State.Status}} {{.State.Restarting}}", name], { encoding: "utf8", timeout: MINUTE, cwd: "/" });
      return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    },
    current: keyFileCurrent,
    issue: (o) => issueChecked(o),
    read: (file) => {
      const fd = fsx.openSync(file, fsx.constants.O_RDONLY | fsx.constants.O_NOFOLLOW);
      try { return fsx.readFileSync(fd, "utf8"); } finally { fsx.closeSync(fd); }
    },
    // A new file beside the key's, root's alone from the start, then one rename.
    write: (file, key) => {
      const tmp = `${file}.${process.pid}.tmp`;
      const fd = fsx.openSync(tmp, fsx.constants.O_WRONLY | fsx.constants.O_CREAT | fsx.constants.O_EXCL | fsx.constants.O_NOFOLLOW, 0o400);
      try { fsx.writeSync(fd, `${key}\n`); } finally { fsx.closeSync(fd); }
      fsx.chmodSync(tmp, 0o400);
      fsx.renameSync(tmp, file);
    },
    fetchImpl: globalThis.fetch,
  };
}

export async function main({ env = process.env, getuid = () => process.getuid?.(), out = console.log } = {}) {
  if (getuid() !== 0) { out("gateway-health: run as root"); return 2; }
  const { makeChannel } = await import("./channel.mjs");
  const { clusterTz } = await import("./actions.mjs");
  const chat = makeChannel(env);
  const computer = env.COMPUTER || "this computer";
  const ccDir = stackDir(env.OWNER_HOME);
  let site = {}; try { site = JSON.parse(fs.readFileSync(clusterSiteFile(env.OWNER_HOME, { env }), "utf8")); } catch {}
  let state = {}; try { state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch {}
  const result = await check({ site, dir: path.join(ccDir, "gateway-state"), deps: realDeps({ env, ccDir }) });
  out(`${new Date().toISOString()} gateway health on ${computer}: ${result.ok ? "pass" : `FAIL: ${result.problems.join("; ")}`}${result.waiting ? ` (${result.waiting})` : ""}`);
  state = await report({ computer, result, state, tz: clusterTz(env), post: (text) => chat.post(env.SLACK_CHANNEL_ID, "info", text) });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state), { mode: 0o600 });
  const detail = result.ok ? (result.waiting ? "containers and /health pass; the chat request waits for the gateway's restart" : "containers run, and the chat request passes") : result.problems.join("; ");
  try { writeStatus(STATUS_DIR, JOB, result.ok, detail); } catch (e) { out(`status: could not record ${JOB}: ${e.message}`); }
  return result.ok ? 0 : 1;
}

if (isMain(import.meta.url)) process.exitCode = await main();
