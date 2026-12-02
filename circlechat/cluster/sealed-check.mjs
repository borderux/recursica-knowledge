#!/usr/bin/env node
// The sealed stack check: whether a sealed stack (site.sealed) is still walled off from the rest of
// the cluster. Root runs it, by hand before the stack takes real data and on a schedule after. It
// prints one PASS or FAIL line per check, then PASS or FAIL for the whole, and exits 0 or 1. A line
// names a folder, a file, an account or a port, never what a file holds.
//
// It reads a check file, root's alone, one check a line:
//
//   folder <path>                 a sealed folder: no outsider may read, write or enter it
//   outsider <account>            an account that must not open any sealed folder
//   sealed-account <account>      a sealed stack's account: no main-file may name it
//   main-file <path>              a file or folder of the other stacks, read for sealed accounts
//   gateway <gateway.json>        the sealed gateway's front door: counts-only log, no cloud, no Kev
//   litellm <litellm.yaml>        the sealed gateway's LiteLLM: no message logs, no cloud key
//   listen <port> <account>       a pf loopback rule keeps the port to the account, and it listens
//   anchor <name>                 the pf anchor that holds the loopback rules; agentguard if absent
//   recursicachat <port> <domain> sign-in with Google only, for the domain, with passwords off
//   forgejo <port>                no page without signing in, no password form, no sign-up
//
// Every kind but listen, anchor and forgejo must appear at least once, so an empty file can't pass.
//
//   sudo node sealed-check.mjs [<check file>]     /etc/agent-cluster/sealed-check.conf by default
//
// It imports nothing from the kit, only node's own modules, so root can run a root-owned copy.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const CHECK_FILE = "/etc/agent-cluster/sealed-check.conf";
const ACCOUNT = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;
const ABS = /^\/[A-Za-z0-9._/@+-]+$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const REQUIRED = ["folder", "outsider", "sealed-account", "main-file", "gateway", "litellm", "recursicachat"];

const port = (s) => (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 65535 ? Number(s) : null);
const absPath = (s) => ABS.test(s) && !s.split("/").includes("..");

/** The check file's checks, or errors that say which line is wrong. */
export function parseCheck(text) {
  const c = { folder: [], outsider: [], "sealed-account": [], "main-file": [], gateway: [], litellm: [], listen: [], anchor: "agentguard", recursicachat: [], forgejo: [] };
  const errors = [];
  const seen = new Set();
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) return;
    const [kind, ...v] = line.split(/\s+/);
    const at = `line ${i + 1}`;
    const takes = (n, shape) => (v.length === n ? true : (errors.push(`${at}: write "${kind} ${shape}"`), false));
    seen.add(kind);
    switch (kind) {
      case "folder": case "main-file": case "gateway": case "litellm":
        if (takes(1, "<path>")) absPath(v[0]) ? c[kind].push(v[0]) : errors.push(`${at}: ${kind} needs an absolute path`);
        break;
      case "outsider": case "sealed-account":
        if (takes(1, "<account>")) ACCOUNT.test(v[0]) ? c[kind].push(v[0]) : errors.push(`${at}: ${v[0]} is not an account name`);
        break;
      case "listen":
        if (takes(2, "<port> <account>")) {
          if (port(v[0]) === null) errors.push(`${at}: ${v[0]} is not a port from 1 to 65535`);
          else if (!ACCOUNT.test(v[1])) errors.push(`${at}: ${v[1]} is not an account name`);
          else c.listen.push({ port: port(v[0]), account: v[1] });
        }
        break;
      case "anchor":
        if (takes(1, "<name>")) /^[A-Za-z0-9_-]{1,64}$/.test(v[0]) ? (c.anchor = v[0]) : errors.push(`${at}: ${v[0]} is not an anchor name`);
        break;
      case "recursicachat":
        if (takes(2, "<port> <domain>")) {
          if (port(v[0]) === null) errors.push(`${at}: ${v[0]} is not a port from 1 to 65535`);
          else if (!DOMAIN.test(v[1])) errors.push(`${at}: ${v[1]} is not a domain`);
          else c.recursicachat.push({ port: port(v[0]), domain: v[1] });
        }
        break;
      case "forgejo":
        if (takes(1, "<port>")) port(v[0]) === null ? errors.push(`${at}: ${v[0]} is not a port from 1 to 65535`) : c.forgejo.push(port(v[0]));
        break;
      default:
        errors.push(`${at}: ${kind} is not a check`);
    }
  });
  for (const k of REQUIRED) if (!seen.has(k)) errors.push(`no ${k} line: every check file needs at least one`);
  return { check: c, errors };
}

const wholeWord = (name) => new RegExp(`(^|[^A-Za-z0-9_.-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_.-])`);

/**
 * Run every check. sys gives what the computer answers, so tests can stand in for it:
 * uid(account), canOpen(account, path), isFolder(path), files(path), read(path), pfEnabled(),
 * pfRules(anchor), listeners(port), get(url, headers), platform.
 */
export async function runChecks(c, sys) {
  const results = [];
  const pass = (label) => results.push({ ok: true, label });
  const fail = (label, why) => results.push({ ok: false, label, why });

  // Accounts. A name the computer doesn't have would pass every folder check, so it fails here.
  for (const a of [...new Set([...c.outsider, ...c["sealed-account"], ...c.listen.map((l) => l.account)])]) {
    sys.uid(a) === null ? fail(`account ${a}`, "no such account on this computer") : pass(`account ${a}`);
  }

  // 1. No outsider opens a sealed folder.
  for (const f of c.folder) {
    if (!sys.isFolder(f)) { fail(`folder ${f}`, "missing, or not a folder"); continue; }
    const open = c.outsider.filter((a) => sys.uid(a) !== null && sys.canOpen(a, f));
    open.length ? fail(`folder ${f}`, `${open.join(", ")} can open it`) : pass(`folder ${f}`);
  }

  // 2. No other stack's file names a sealed account.
  for (const m of c["main-file"]) {
    const files = sys.files(m);
    if (files === null) { fail(`main-file ${m}`, "missing"); continue; }
    const hits = [];
    for (const file of files) {
      const text = sys.read(file);
      if (text === null) continue;
      for (const a of c["sealed-account"]) if (wholeWord(a).test(text)) hits.push(`${file} names ${a}`);
    }
    hits.length ? fail(`main-file ${m}`, hits.join("; ")) : pass(`main-file ${m}`);
  }

  // 3. The gateway keeps counts only, and sends nothing off the cluster.
  for (const g of c.gateway) {
    const j = json(sys.read(g));
    if (!j) { fail(`gateway ${g}`, "missing, or not JSON"); continue; }
    const why = [];
    if (j.log !== "counts") why.push('log is not "counts"');
    if (j.cloud_allowed !== false) why.push("cloud models are allowed");
    if (Object.keys(j.keys ?? {}).length) why.push("it has model keys");
    if (Object.values(j.agents ?? {}).some((a) => a && a.kev !== undefined)) why.push("an agent has Kev");
    if (Object.values(j.models ?? {}).some((m) => m && m.kind === "cloud")) why.push("it has a cloud model");
    why.length ? fail(`gateway ${g}`, why.join("; ")) : pass(`gateway ${g}`);
  }
  for (const l of c.litellm) {
    const j = json(sys.read(l));
    if (!j) { fail(`litellm ${l}`, "missing, or not JSON"); continue; }
    const why = [];
    if (j.litellm_settings?.turn_off_message_logging !== true) why.push("message logging is on");
    if (j.litellm_settings?.redact_messages_in_exceptions !== true) why.push("errors keep messages");
    if (j.general_settings?.disable_spend_logs !== true) why.push("spend logs are on");
    if (j.general_settings?.disable_error_logs !== true) why.push("error logs are on");
    if ((j.model_list ?? []).some((m) => String(m?.litellm_params?.api_key ?? "").startsWith("file:"))) why.push("a model has a cloud key");
    why.length ? fail(`litellm ${l}`, why.join("; ")) : pass(`litellm ${l}`);
  }

  // 4. pf keeps each port to its account, and that account is the one listening.
  if (c.listen.length) {
    if (sys.platform !== "darwin") fail("pf", "the loopback rules exist on a Mac only");
    else if (!sys.pfEnabled()) fail("pf", "pf is not enabled");
    else {
      pass("pf");
      const rules = sys.pfRules(c.anchor) ?? "";
      for (const l of c.listen) {
        const uid = sys.uid(l.account);
        const rule = rules.split("\n").some((r) => /\bon lo0\b/.test(r) && new RegExp(`\\bport = ${l.port}\\b`).test(r) && userIs(r, l.account, uid));
        const who = sys.listeners(l.port);
        const why = [];
        if (!rule) why.push(`the ${c.anchor} anchor has no rule keeping the port to ${l.account}`);
        if (!who.length) why.push("nothing listens on it");
        else if (uid === null || who.some((u) => u >>> 0 !== uid >>> 0)) why.push("another account listens on it");
        why.length ? fail(`listen ${l.port}`, why.join("; ")) : pass(`listen ${l.port}`);
      }
    }
  }

  // 5. RecursicaChat: Google only, for the domain, with passwords off.
  for (const r of c.recursicachat) {
    const base = `http://127.0.0.1:${r.port}`;
    const label = `recursicachat ${r.port}`;
    const why = [];
    const state = await sys.get(`${base}/api/state`);
    const s = state ? json(state.body) : null;
    if (!s) why.push("no answer from /api/state");
    else {
      if (s.google !== true) why.push("sign-in with Google is off");
      if (s.passwordSignIn !== "off") why.push("password sign-in is not off");
    }
    const start = await sys.get(`${base}/auth/google/start`);
    let hd = null;
    try { hd = new URL(start?.location ?? "").searchParams.get("hd"); } catch { /* no address */ }
    if (hd !== r.domain) why.push(`Google sign-in is not kept to ${r.domain}`);
    why.length ? fail(label, why.join("; ")) : pass(label);
  }

  // 6. Forgejo: nothing without signing in, no password form, no sign-up, no basic auth.
  for (const p of c.forgejo) {
    const base = `http://127.0.0.1:${p}`;
    const why = [];
    const explore = await sys.get(`${base}/explore/repos`);
    if (!explore) why.push("no answer");
    else {
      if (![302, 303].includes(explore.status) || !String(explore.location ?? "").includes("/user/login")) why.push("a page shows without signing in");
      const login = await sys.get(`${base}/user/login`);
      if (!login || login.status !== 200) why.push("no sign-in page");
      else {
        if (/type="password"/.test(login.body)) why.push("the sign-in page has a password field");
        if (!login.body.includes("/user/oauth2/")) why.push("the sign-in page has no Google button");
      }
      const signUp = await sys.get(`${base}/user/sign_up`);
      if (signUp && /type="password"/.test(signUp.body)) why.push("the sign-up page has a password field");
      const api = await sys.get(`${base}/api/v1/repos/search`);
      if (!api || ![401, 403].includes(api.status)) why.push("the API answers without signing in");
      const basic = await sys.get(`${base}/api/v1/user`, { authorization: `Basic ${Buffer.from("sealed-check:not-a-password").toString("base64")}` });
      if (!basic || basic.status !== 401) why.push("the API takes basic auth");
    }
    why.length ? fail(`forgejo ${p}`, why.join("; ")) : pass(`forgejo ${p}`);
  }
  return results;
}

// pf prints a rule's account by name or by number, and macOS's nobody (-2) as 4294967294.
function userIs(rule, account, uid) {
  const names = [account, ...(uid === null ? [] : [String(uid), String(uid >>> 0)])];
  return names.some((n) => new RegExp(`\\buser != ${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(rule));
}

function json(text) {
  if (typeof text !== "string") return null;
  try { const v = JSON.parse(text); return v && typeof v === "object" ? v : null; } catch { return null; }
}

/** The report: a line a check, then the whole. */
export function report(results) {
  const failed = results.filter((r) => !r.ok);
  const lines = results.map((r) => (r.ok ? `PASS ${r.label}` : `FAIL ${r.label}: ${r.why}`));
  lines.push(failed.length ? `FAIL: ${failed.length} of ${results.length} checks failed` : `PASS: ${results.length} checks`);
  return { text: lines.join("\n") + "\n", ok: failed.length === 0 };
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", timeout: 30000 });

/** What this computer answers, for runChecks. */
export function realSystem() {
  const uids = new Map();
  return {
    platform: process.platform,
    uid(a) {
      if (!uids.has(a)) { const r = run("id", ["-u", a]); uids.set(a, r.status === 0 ? Number(r.stdout.trim()) : null); }
      return uids.get(a);
    },
    // As the account itself, so its groups and any ACL count: read, write or enter.
    canOpen: (a, p) => run("sudo", ["-n", "-u", a, "/bin/sh", "-c", 'test -r "$1" || test -w "$1" || test -x "$1"', "sh", p]).status === 0,
    isFolder(p) { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } },
    files(p) {
      let st;
      try { st = fs.lstatSync(p); } catch { return null; }
      if (st.isFile()) return [p];
      if (!st.isDirectory()) return [];
      const out = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (out.length >= 20000) return;
          const f = path.join(d, e.name);
          if (e.isDirectory() && e.name !== "node_modules" && e.name !== ".git") walk(f);
          else if (e.isFile()) out.push(f);
        }
      };
      walk(p);
      return out;
    },
    read(p) {
      try { return fs.statSync(p).size <= 5 * 1024 * 1024 ? fs.readFileSync(p, "utf8") : null; } catch { return null; }
    },
    pfEnabled: () => /Status: Enabled/.test(run("pfctl", ["-s", "info"]).stdout ?? ""),
    pfRules: (anchor) => run("pfctl", ["-a", anchor, "-s", "rules"]).stdout ?? "",
    listeners(p) {
      const r = run("lsof", ["-nP", `-iTCP:${p}`, "-sTCP:LISTEN", "-Fu"]);
      return [...new Set((r.stdout ?? "").split("\n").filter((l) => /^u-?\d+$/.test(l)).map((l) => Number(l.slice(1))))];
    },
    async get(url, headers = {}) {
      try {
        const res = await fetch(url, { redirect: "manual", headers, signal: AbortSignal.timeout(10000) });
        return { status: res.status, location: res.headers.get("location"), body: await res.text() };
      } catch { return null; }
    },
  };
}

/** The check file must be root's alone, like the folder it sits in: nobody else may change a check. */
export function rootsAlone(file, lstat = fs.lstatSync) {
  for (const p of [file, path.dirname(file)]) {
    let st;
    try { st = lstat(p); } catch { return `${p} is missing`; }
    if (st.isSymbolicLink()) return `${p} is a link`;
    if (st.uid !== 0 || (st.mode & 0o022) !== 0) return `${p} must belong to root, with no write for the group or others`;
  }
  return null;
}

export async function main(argv = process.argv.slice(2), { out = (t) => process.stdout.write(t), sys = realSystem(), getuid = () => process.getuid?.(), lstat = fs.lstatSync, readFile = (f) => fs.readFileSync(f, "utf8") } = {}) {
  const file = argv[0] ?? CHECK_FILE;
  if (getuid() !== 0) { out("Run it as root: it opens each sealed folder as each outsider.\n"); return 2; }
  const owner = rootsAlone(file, lstat);
  if (owner) { out(`FAIL: ${owner}\n`); return 2; }
  const { check, errors } = parseCheck(readFile(file));
  if (errors.length) { out(errors.map((e) => `FAIL: ${file} ${e}`).join("\n") + "\n"); return 2; }
  const r = report(await runChecks(check, sys));
  out(r.text);
  return r.ok ? 0 : 1;
}

const started = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname); } catch { return false; } })();
if (started) {
  process.exitCode = await main();
}
