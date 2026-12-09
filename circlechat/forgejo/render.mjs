// A self-hosted Forgejo on the control Mac: the stack's git server, in its own Colima VM, under its own
// hidden account. Sign-in is Google only, for one Google Workspace domain: no password form, no
// password over the API, no sign-up except through Google. install.sh runs this file as root and
// installs what it writes.
//
// site.json's forgejo block:
//
//   "forgejo": {
//     "instance": "acme",                     optional: every name below carries it
//     "url": "https://git.example.ts.net",    where people open it, such as a Tailscale Service
//     "port": 3300,                           Forgejo's port on the Mac's 127.0.0.1
//     "google_client_id": "123-abc.apps.googleusercontent.com",
//     "google_domain": "example.com",         only Google accounts whose hd claim is this domain
//     "admins": ["person-a@example.com"],     made as admins before their first sign-in
//     "vm": { "cpu": 2, "memory": 4, "disk": 40 }   optional, the VM's size in cores and GiB
//   }
//
// The names, with no instance and with "acme":
//   folder   /opt/forgejo                  /opt/forgejo-acme
//   keys     /etc/forgejo                  /etc/forgejo-acme
//   account  _forgejo                      _forgejo_acme
//   label    io.recursica.forgejo          io.recursica.forgejo-acme      (the VM's job: <label>-colima)
//   profile  forgejo                       fj                             (the Colima VM, kit/colima-paths.mjs)
//
// It writes app.ini (Forgejo's settings), the VM's launchd job, and forgejo.env, the names and values
// install.sh reads as checked text.
//
// A trial's Forgejo (site.kind "trial", kit/render.mjs trial) is local-only: no one signs in, and it
// is never served. Its block sets port, and instance and vm if it likes, and leaves out url,
// google_client_id, google_domain and admins. Its app.ini turns off sign-up as well as every
// sign-in, and takes bot users' addresses only: the agents use bot users' tokens. It runs inside the
// trial's VM, set up by the harness's trial setup from this app.ini; install.sh refuses it.
//
//   node render.mjs --site <site.json> --out <dir>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../kit/main-module.mjs";
import { colimaPathErrors } from "../kit/colima-paths.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// The pinned image: Forgejo's long-term-support line, by digest, so a tag that moves changes nothing.
export const IMAGE = "data.forgejo.org/forgejo/forgejo:15.0.12@sha256:9a95f97ccfdf374472c96d958f6e3788d54076e0349fdce7af56ba8541d066b2";
export const TEMPLATES = ["app.ini", "io.recursica.forgejo-colima.plist"];
const INSTANCE = /^[a-z][a-z0-9]{1,15}$/;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// The ports the cluster's own services hold on 127.0.0.1 (kit/render.mjs): the first RecursicaChat
// 2.0 server and its gateway listener, Ollama, and the gateway's defaults.
const TAKEN = [3100, 3101, 4000, 4001, 11434];
export const VM_DEFAULTS = { cpu: 2, memory: 4, disk: 40 };

/** The names one Forgejo uses, from its instance. */
export function forgejoNames(f = {}) {
  const name = typeof f?.instance === "string" ? f.instance : "";
  const suffix = name ? `-${name}` : "";
  return {
    name,
    suffix,
    base: `/opt/forgejo${suffix}`,
    etc: `/etc/forgejo${suffix}`,
    account: name ? `_forgejo_${name}` : "_forgejo",
    label: `io.recursica.forgejo${suffix}`,
    // The first Forgejo keeps its profile; another's is short, because the VM's socket paths have a
    // length limit (kit/colima-paths.mjs).
    profile: name ? "fj" : "forgejo",
  };
}

/** A trial's Forgejo: local-only, with no sign-in for people, never served. */
export const localOnly = (site = {}) => site?.site?.kind === "trial";
const PEOPLE = ["url", "google_client_id", "google_domain", "admins"];

// The settings for people's sign-in, which a Forgejo that people use needs: where it is served, and
// Google sign-in for one domain, with its admins.
function peopleErrors(f) {
  const errs = [];
  if (typeof f.url !== "string" || !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?\/?$/.test(f.url)) errs.push("forgejo.url must be the https address people open Forgejo at, such as https://git.example.ts.net");
  if (typeof f.google_client_id !== "string" || !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(f.google_client_id)) errs.push("forgejo.google_client_id must be a Google client ID, such as 123456-abc.apps.googleusercontent.com");
  if (typeof f.google_domain !== "string" || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(f.google_domain)) errs.push("forgejo.google_domain must be the Google Workspace domain people sign in with, such as example.com: Forgejo has no other sign-in");
  if (!Array.isArray(f.admins) || !f.admins.length) errs.push("forgejo.admins must list at least one email address: nobody can sign in with a password, so an admin must sign in with Google");
  else {
    for (const a of f.admins) {
      if (typeof a !== "string" || !EMAIL.test(a)) errs.push(`forgejo.admins: ${JSON.stringify(a)} is not an email address`);
      else if (typeof f.google_domain === "string" && !a.toLowerCase().endsWith(`@${f.google_domain}`)) errs.push(`forgejo.admins: ${a} is not in forgejo.google_domain, so it could never sign in`);
    }
    if (new Set(f.admins.map((a) => String(a).toLowerCase())).size !== f.admins.length) errs.push("forgejo.admins lists an address twice");
  }
  return errs;
}

/** What is wrong with site.json's forgejo block, as a list. */
export function forgejoErrors(site = {}) {
  const f = site.forgejo;
  if (f === undefined) return [];
  if (!f || typeof f !== "object" || Array.isArray(f)) return ["forgejo must be an object"];
  const errs = [];
  for (const k of Object.keys(f)) if (!["instance", "url", "port", "google_client_id", "google_domain", "admins", "vm"].includes(k)) errs.push(`forgejo.${k} is not a setting`);
  if (f.instance !== undefined && (typeof f.instance !== "string" || !INSTANCE.test(f.instance) || f.instance === "colima")) errs.push("forgejo.instance must be 2 to 16 lowercase letters and digits, starting with a letter, and not colima");
  else {
    // The account's home, <folder>/home (forgejo/install.sh), holds the VM.
    const n = forgejoNames(f);
    errs.push(...colimaPathErrors("forgejo.instance", `${n.base}/home`, n.profile));
  }
  if (!(Number.isInteger(f.port) && f.port >= 1024 && f.port <= 65535)) errs.push("forgejo.port must be a port from 1024 to 65535, Forgejo's port on the Mac's 127.0.0.1");
  else if (TAKEN.includes(f.port)) errs.push(`forgejo.port ${f.port} is a port the cluster's own services use`);
  if (!localOnly(site)) errs.push(...peopleErrors(f));
  else for (const k of PEOPLE) if (f[k] !== undefined) errs.push(`forgejo.${k} must be left out: a trial's Forgejo is local-only, so no one signs in and it is never served`);
  if (f.vm !== undefined) {
    if (!f.vm || typeof f.vm !== "object" || Array.isArray(f.vm)) errs.push("forgejo.vm must be an object: cpu, memory and disk");
    else {
      for (const k of Object.keys(f.vm)) if (!["cpu", "memory", "disk"].includes(k)) errs.push(`forgejo.vm.${k} is not a setting`);
      const range = { cpu: [1, 8], memory: [2, 32], disk: [10, 500] };
      for (const [k, [lo, hi]] of Object.entries(range)) if (f.vm[k] !== undefined && !(Number.isInteger(f.vm[k]) && f.vm[k] >= lo && f.vm[k] <= hi)) errs.push(`forgejo.vm.${k} must be a whole number from ${lo} to ${hi}`);
    }
  }
  // Two services on one port: a RecursicaChat 2.0 server named in the same site.json.
  const rcPort = typeof site.recursicachat?.url === "string" ? Number(new URL(site.recursicachat.url).port) : null;
  if (rcPort && f.port === rcPort) errs.push(`forgejo.port ${f.port} is recursicachat.url's port`);
  if (site.recursicachat?.gateway_listener_port !== undefined && f.port === site.recursicachat.gateway_listener_port) errs.push(`forgejo.port ${f.port} is recursicachat.gateway_listener_port`);
  return errs;
}

/** The token values, after the block passes its check. */
export function values(site) {
  const errs = forgejoErrors(site);
  if (site.forgejo === undefined) errs.push("site.json has no forgejo block");
  if (errs.length) throw new Error(errs.join("\n"));
  const f = site.forgejo;
  const n = forgejoNames(f);
  const vm = { ...VM_DEFAULTS, ...(f.vm ?? {}) };
  const local = localOnly(site);
  // A local-only Forgejo is never served: its own address is its port on 127.0.0.1, and it has no
  // Google domain, client or admins.
  const url = local ? `http://127.0.0.1:${f.port}/` : f.url.replace(/\/+$/, "") + "/";
  return {
    FJ_BASE: n.base, FJ_ETC: n.etc, FJ_ACCOUNT: n.account, FJ_LABEL: n.label, FJ_PROFILE: n.profile,
    FJ_URL: url,
    FJ_DOMAIN: local ? "" : f.google_domain,
    // The bot users' address domain, <instance>.invalid (forgejo.invalid with no instance): a caller
    // that makes a bot user gives it <user>@<this domain>, which app.ini's allowlist takes.
    FJ_BOT_DOMAIN: `${n.name || "forgejo"}.invalid`,
    FJ_HOST: new URL(url).hostname,
    FJ_PORT: String(f.port),
    FJ_CLIENT_ID: local ? "" : f.google_client_id,
    FJ_ADMINS: local ? "" : f.admins.map((a) => a.toLowerCase()).join(" "),
    FJ_CPU: String(vm.cpu), FJ_MEMORY: String(vm.memory), FJ_DISK: String(vm.disk),
    FJ_IMAGE: IMAGE,
    // google: people sign in with Google, and install.sh sets it up. none: local-only, a trial's,
    // which install.sh refuses.
    FJ_SIGNIN: local ? "none" : "google",
  };
}

/** app.ini's own values: the sign-up switch and the address allowlist, which hold a comma. */
export function iniValues(site) {
  const v = values(site);
  const local = v.FJ_SIGNIN === "none";
  return {
    ...v,
    // A local-only Forgejo takes no new account but the bot users an admin makes from the CLI.
    FJ_DISABLE_REGISTRATION: local ? "true" : "false",
    FJ_EMAIL_ALLOWLIST: local ? v.FJ_BOT_DOMAIN : `${v.FJ_DOMAIN}, ${v.FJ_BOT_DOMAIN}`,
  };
}

export function fill(text, v) {
  return text.replace(/@([A-Z_]+)@/g, (m, k) => {
    if (!(k in v)) throw new Error(`no value for ${m}`);
    return v[k];
  });
}

// The installed name of a template: the VM's job is named by its label.
export const outName = (name, v) => name.replace(/^io\.recursica\.forgejo(?=[-.])/, v.FJ_LABEL);

export function render(site) {
  const v = values(site);
  const ini = iniValues(site);
  const files = {};
  for (const name of TEMPLATES) files[outName(name, v)] = fill(readFileSync(join(here, name), "utf8"), ini);
  // install.sh reads this as text, line by line: each value has a checked shape.
  files["forgejo.env"] = Object.entries(v).map(([k, x]) => `${k}=${x}`).join("\n") + "\n";
  return files;
}

if (isMain(import.meta.url)) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  try {
    const files = render(JSON.parse(readFileSync(arg("--site"), "utf8")));
    const out = arg("--out");
    mkdirSync(out, { recursive: true, mode: 0o700 });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text, { mode: 0o600 });
  } catch (e) {
    console.error(`forgejo/render.mjs: ${e.message}`);
    process.exit(1);
  }
}
