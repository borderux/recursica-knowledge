// The key and app inventory: once a day, the morning summary on the control computer
// (daily-summary.mjs) gets one section on each key the cluster holds, and on each key that needs a
// person.
//
//   GitHub Apps    each app the cluster uses: the kit's own apps (site.json's github_apps, and
//                  data.github_app for the Kev notes push), and each app of a program outside the
//                  kit, from key_inventory.github_apps. For each app: the repos and permissions its
//                  installation has on GitHub, and its key file.
//   Deploy keys    each read-only deploy key in key_inventory.deploy_keys: its key file, the .pub
//                  beside the key, and on GitHub that the key is read-only on its repo.
//   Gateway keys   each handle in the gateway's config (render.mjs gatewayConfig): its routes and
//                  caps, the day its key was issued, and a program's key file.
//   Tokens         each fine-grained token in key_inventory.tokens, with its expiry date.
//
// A line needs a look when:
//   - a token expires within 30 days, has expired, or has no expiry date;
//   - a key file is missing, isn't a plain file, or has another owner or mode than it should;
//   - a deploy key's .pub is missing or doesn't match the key, the key isn't on its repo or is
//     write-enabled there, or the repo has a deploy key site.json doesn't list;
//   - an installation reaches other repos or has other permissions than site.json says, reaches
//     every repo of its account, or is suspended;
//   - the gateway holds a key for a handle that the gateway's config no longer has;
//   - GitHub can't be asked.
//
// No secret is printed, logged or posted. An app's key is read only to sign in to GitHub. The token
// that lists an installation's repos has only Metadata read, and is revoked once the list is read.
// A token file is read only when its text has a fine-grained token's form, and goes only to GitHub.
// A deploy key's private key is never read here: ssh-keygen gives its public key, and the line shows
// only the SHA256 fingerprint.
//
// GitHub has no API that lists a person's fine-grained tokens. So key_inventory.tokens names each one,
// with the expiry date GitHub showed when the token was made. For a token whose file the entry names,
// GitHub gives the real expiry date in its answer's github-authentication-token-expiration header.
//
//   "key_inventory": {
//     "github_apps": [{ "name": "reader", "slug": "acme-reader", "app_id": 1, "installation_id": 2,
//                       "repos": ["acme/notes"], "permissions": { "contents": "read" },
//                       "key": "/opt/example/reader.pem", "owner": "_example", "mode": "0400" }],
//     "deploy_keys": [{ "name": "harness-deploy", "repo": "acme/example-harness",
//                       "key": "/opt/example-build/.ssh/harness-deploy", "owner": "_example-build", "mode": "0600" }],
//     "tokens": [{ "name": "example-cli", "expires": "2027-01-31", "used_by": "gh on the control computer" }]
//   }
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { KEV_DATA, KEV_DATA_PERMISSIONS, appJwt, dataApp, keyFile } from "../github/apps.mjs";
import { HEALTH_HANDLE, HEALTH_KEY_FILE, gatewayConfig, gatewayHealth, gatewayServices, githubEnvironment, svcHandle, svcKeyFile } from "../kit/render.mjs";
export { validateKeyInventory } from "../kit/key-inventory-config.mjs";

const DAY = 86_400_000;
export const WARN_DAYS = 30;
export const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;
const MAX_PAGES = 10;

// The modes the kit writes: an app's key, root's own (deploy/apply-secrets.sh), and a program's
// gateway key file, the program account's own (rc-service.sh).
export const KIT_APP_KEY = { owner: "root", mode: 0o600 };
export const SVC_KEY_MODE = 0o400;

// A fine-grained token's form. A file whose text has another form is never sent to GitHub.
export const FINE_GRAINED = /^github_pat_[A-Za-z0-9_]{20,255}$/;
const TOKEN_FILE_MAX = 4096;

const octal = (m) => `0${(m & 0o777).toString(8).padStart(3, "0")}`;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** An account's user id on this computer, or null when the account doesn't exist. */
export function accountUid(name) {
  if (name === "root") return 0;
  const r = spawnSync("id", ["-u", name], { encoding: "utf8" });
  const uid = r.status === 0 ? Number(r.stdout.trim()) : NaN;
  return Number.isInteger(uid) ? uid : null;
}

/**
 * A key file's check, without reading the file: { ok, text }.
 *   want: { owner, mode }, the account that should own the file and its mode as a number
 */
export function fileCheck(file, want, { lstat = fs.lstatSync, uidOf = accountUid } = {}) {
  let st;
  try { st = lstat(file); } catch (e) { return { ok: false, text: `${file}: ${e.code === "ENOENT" ? "missing" : `can't be read (${e.code ?? e.message})`}` }; }
  if (st.isSymbolicLink()) return { ok: false, text: `${file}: a link, not a plain file` };
  if (!st.isFile()) return { ok: false, text: `${file}: not a plain file` };
  const problems = [];
  const uid = uidOf(want.owner);
  if (uid === null) problems.push(`no account ${want.owner} on this computer`);
  else if (st.uid !== uid) problems.push(`owner uid ${st.uid}, not ${want.owner}`);
  if ((st.mode & 0o777) !== want.mode) problems.push(`mode ${octal(st.mode)}, not ${octal(want.mode)}`);
  return problems.length ? { ok: false, text: `${file}: ${problems.join(", ")}` } : { ok: true, text: `${file}, ${want.owner} ${octal(want.mode)}` };
}

/** Reads a small file without following a link, or throws. */
function readSmall(file, max) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > max) throw new Error("not a small plain file");
    return fs.readFileSync(fd, "utf8");
  } finally { fs.closeSync(fd); }
}

const headers = (auth) => ({ authorization: `Bearer ${auth}`, accept: "application/vnd.github+json", "user-agent": "recursica-key-inventory", "x-github-api-version": "2022-11-28" });

/** One call to GitHub's API with a time limit. Throws with GitHub's status, never with a key. */
async function call(fetchFn, url, init, what) {
  let r;
  try { r = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch (e) { throw new Error(`no answer from GitHub for ${what}${e?.name === "TimeoutError" ? " in 15 s" : ""}`); }
  if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status} for ${what}`), { status: r.status });
  return r;
}

/**
 * What GitHub says about an app's installation: { permissions, selection, suspended, repos }.
 * The repos come from a token with only Metadata read, revoked once the list is read.
 */
export async function installation(app, pem, { fetchFn = fetch, api = API, now = Date.now() } = {}) {
  const jwt = appJwt(app.app_id, pem, now);
  const inst = await (await call(fetchFn, `${api}/app/installations/${app.installation_id}`, { headers: headers(jwt) }, "the installation")).json();
  const t = await (await call(fetchFn, `${api}/app/installations/${app.installation_id}/access_tokens`, {
    method: "POST",
    headers: { ...headers(jwt), "content-type": "application/json" },
    body: JSON.stringify({ permissions: { metadata: "read" } }),
  }, "a listing token")).json();
  const repos = [];
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const j = await (await call(fetchFn, `${api}/installation/repositories?per_page=100&page=${page}`, { headers: headers(t.token) }, "the installation's repos")).json();
      const names = (j.repositories ?? []).map((r) => r.full_name);
      repos.push(...names);
      if (!names.length || repos.length >= (j.total_count ?? 0)) break;
    }
  } finally {
    await fetchFn(`${api}/installation/token`, { method: "DELETE", headers: headers(t.token), signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {});
  }
  const { metadata, ...permissions } = inst.permissions ?? {};
  return { permissions, selection: inst.repository_selection, suspended: Boolean(inst.suspended_at), repos };
}

const RANK = { read: 1, write: 2, admin: 3 };

/** How an installation differs from what site.json says: a list of short phrases, empty when it matches. */
export function installationProblems(app, got) {
  const out = [];
  if (got.suspended) out.push("GitHub suspended the installation");
  if (got.selection === "all") out.push("the installation reaches every repo of its account, new ones too");
  const want = new Set(app.repos.map((r) => r.toLowerCase()));
  const have = new Set(got.repos.map((r) => r.toLowerCase()));
  const extra = got.repos.filter((r) => !want.has(r.toLowerCase()));
  const missing = app.repos.filter((r) => !have.has(r.toLowerCase()));
  if (extra.length) out.push(`also reaches ${extra.join(", ")}`);
  if (missing.length) out.push(`can't reach ${missing.join(", ")}`);
  if (app.permissions) {
    for (const [k, v] of Object.entries(got.permissions)) {
      if (!app.permissions[k]) out.push(`has ${k} ${v}, which site.json doesn't give it`);
      else if ((RANK[v] ?? 9) > RANK[app.permissions[k]]) out.push(`has ${k} ${v}, not ${app.permissions[k]}`);
    }
    for (const [k, v] of Object.entries(app.permissions)) {
      if (!got.permissions[k]) out.push(`lacks ${k} ${v}`);
      else if ((RANK[got.permissions[k]] ?? 0) < RANK[v]) out.push(`has ${k} ${got.permissions[k]}, not ${v}`);
    }
  }
  return out;
}

const permissionText = (p) => (Object.keys(p).length ? Object.entries(p).sort().map(([k, v]) => `${k} ${v}`).join(", ") : "no permissions");

/** The apps the inventory checks: the kit's apps, then key_inventory's. */
export function inventoryApps(site) {
  const stack = githubEnvironment(site);
  const kit = Object.entries(site.github_apps ?? {}).map(([agent, a]) => ({ ...a, name: agent, key: keyFile(stack, agent), want: KIT_APP_KEY }));
  const data = dataApp(site);
  if (data) kit.push({ ...data, name: KEV_DATA, permissions: KEV_DATA_PERMISSIONS, key: keyFile(stack, KEV_DATA), want: KIT_APP_KEY });
  const more = (site.key_inventory?.github_apps ?? []).map((a) => ({ ...a, want: { owner: a.owner, mode: parseInt(a.mode, 8) } }));
  return [...kit, ...more];
}

/** One app's line: { ok, line }. */
export async function appLine(app, { fetchFn = fetch, api = API, now = Date.now(), lstat, uidOf, readKey = readKeyFile } = {}) {
  const head = `${app.slug} (app ${app.app_id}, installation ${app.installation_id})`;
  const file = fileCheck(app.key, app.want, { lstat, uidOf });
  const problems = file.ok ? [] : [`key ${file.text}`];
  let facts = "";
  let pem = null;
  try { pem = readKey(app.key); } catch { /* the file check above says why */ }
  if (pem) {
    try {
      const got = await installation(app, pem, { fetchFn, api, now });
      problems.unshift(...installationProblems(app, got));
      facts = `${plural(got.repos.length, "repo")}${problems.length ? "" : ", as site.json lists"}; ${permissionText(got.permissions)}`;
    } catch (e) {
      problems.unshift(`couldn't check with GitHub: ${e.message}`);
    }
  } else if (file.ok) problems.unshift("the key file can't be read");
  if (problems.length) return { ok: false, line: `:warning: ${head}: ${problems.join("; ")}` };
  return { ok: true, line: `:white_check_mark: ${head}: ${facts}; key ${file.text}` };
}

const readKeyFile = (f) => readSmall(f, 16 * 1024);

/**
 * An SSH public key's SHA256 fingerprint, as ssh-keygen -l -E sha256 prints it, from a public key's
 * line ("ssh-ed25519 AAAA… comment"), or null when the text isn't one.
 */
export function sshFingerprint(text) {
  const m = String(text ?? "").trim().match(/^([a-z0-9@.-]+)\s+([A-Za-z0-9+/]+={0,2})(?:\s|$)/);
  if (!m) return null;
  const blob = Buffer.from(m[2], "base64");
  if (blob.length < 4) return null;
  const n = blob.readUInt32BE(0);
  if (n < 1 || 4 + n > blob.length || blob.toString("latin1", 4, 4 + n) !== m[1]) return null;
  return `SHA256:${crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
}

const SSH_KEYGEN = "/usr/bin/ssh-keygen";

/**
 * A private key's public key line, from ssh-keygen -y. This program never reads the private key:
 * ssh-keygen does, and prints only the public key. A key with a passphrase fails, with no prompt.
 */
export function sshPublicKey(file) {
  const r = spawnSync(fs.existsSync(SSH_KEYGEN) ? SSH_KEYGEN : "ssh-keygen", ["-y", "-P", "", "-f", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, maxBuffer: 64 * 1024 });
  if (r.status !== 0) throw new Error("ssh-keygen can't read the key");
  return r.stdout;
}

/**
 * A deploy key's local check: the key file's owner and mode, and the .pub beside the key, which must
 * hold the key's public key. { problems, fingerprint, file }; the fingerprint is the key's own, or the
 * .pub's when ssh-keygen can't read the key, or null.
 */
export function deployKeyLocal(d, { lstat = fs.lstatSync, uidOf, readPub = readKeyFile, derivePublic = sshPublicKey } = {}) {
  const file = fileCheck(d.key, { owner: d.owner, mode: parseInt(d.mode, 8) }, { lstat, uidOf });
  const problems = file.ok ? [] : [`key ${file.text}`];
  const pub = `${d.key}.pub`;
  let pubPrint = null;
  let st = null;
  try { st = lstat(pub); } catch (e) { problems.push(`${pub}: ${e.code === "ENOENT" ? "missing" : `can't be read (${e.code ?? e.message})`}`); }
  if (st && (st.isSymbolicLink() || !st.isFile())) problems.push(`${pub}: not a plain file`);
  else if (st) {
    try { pubPrint = sshFingerprint(readPub(pub)); } catch { /* said below */ }
    if (!pubPrint) problems.push(`${pub} holds no public key`);
  }
  // ssh-keygen reads the key only when the key is a plain file, never through a link.
  let plain = false;
  try { const k = lstat(d.key); plain = k.isFile() && !k.isSymbolicLink(); } catch { /* the file check says why */ }
  let keyPrint = null;
  if (plain) {
    try { keyPrint = sshFingerprint(derivePublic(d.key)); } catch { /* said below */ }
    if (!keyPrint) problems.push("ssh-keygen can't read the key, so the .pub isn't compared");
    else if (pubPrint && pubPrint !== keyPrint) problems.push(`${pub} doesn't match the key: the .pub is ${pubPrint}, the key ${keyPrint}`);
  }
  return { problems, fingerprint: keyPrint ?? pubPrint, file };
}

/** The app that can list a repo's deploy keys: one whose site.json entry reaches the repo with Administration read. */
export const deployKeyReader = (apps, repo) => apps.find((a) => (a.repos ?? []).some((r) => r.toLowerCase() === repo.toLowerCase()) && ["read", "write"].includes(a.permissions?.administration));

/**
 * A repo's deploy keys on GitHub: [{ title, read_only, fingerprint }]. The token can read the one
 * repo's Administration and nothing else, and is revoked once the list is read.
 */
export async function repoDeployKeys(app, repo, pem, { fetchFn = fetch, api = API, now = Date.now() } = {}) {
  const jwt = appJwt(app.app_id, pem, now);
  const t = await (await call(fetchFn, `${api}/app/installations/${app.installation_id}/access_tokens`, {
    method: "POST",
    headers: { ...headers(jwt), "content-type": "application/json" },
    body: JSON.stringify({ repositories: [repo.split("/")[1]], permissions: { administration: "read" } }),
  }, "a token to list deploy keys")).json();
  const keys = [];
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const j = await (await call(fetchFn, `${api}/repos/${repo}/keys?per_page=100&page=${page}`, { headers: headers(t.token) }, `${repo}'s deploy keys`)).json();
      if (!Array.isArray(j)) throw new Error(`GitHub's list of ${repo}'s deploy keys has an unknown form`);
      keys.push(...j.map((k) => ({ title: String(k?.title ?? ""), read_only: k?.read_only === true, fingerprint: sshFingerprint(k?.key) })));
      if (j.length < 100) break;
    }
  } finally {
    await fetchFn(`${api}/installation/token`, { method: "DELETE", headers: headers(t.token), signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {});
  }
  return keys;
}

/** A repo's deploy keys, { keys }, or why GitHub can't be asked, { cant }. */
async function repoCheck(repo, apps, { fetchFn, api, now, readKey }) {
  const app = deployKeyReader(apps, repo);
  if (!app) return { cant: `the kit's apps have no Administration read on ${repo}` };
  let pem = null;
  try { pem = readKey(app.key); } catch { /* said below */ }
  if (!pem) return { cant: `the key file of ${app.slug} can't be read` };
  try { return { keys: await repoDeployKeys(app, repo, pem, { fetchFn, api, now }) }; } catch (e) {
    if ([403, 404, 422].includes(e.status)) return { cant: `${e.message}. ${app.slug} needs Administration read on ${repo}` };
    return { cant: e.message };
  }
}

// A deploy key's title, written by a person on GitHub, as plain text for the summary.
const titleText = (t) => t.replace(/[^\w .()-]/g, "").trim().slice(0, 60);

/**
 * The deploy keys' lines: one per key in key_inventory.deploy_keys, then one per deploy key on those
 * repos that is write-enabled or that site.json doesn't list.
 *
 * GitHub lets one deploy key sit on one repository only: adding a key that is on another repo fails.
 * So finding the key on its repo, read-only, shows the key reads exactly that repo and nothing else.
 */
export async function deployKeyLines(site, { fetchFn = fetch, api = API, now = Date.now(), lstat, uidOf, readKey = readKeyFile, readPub, derivePublic } = {}) {
  const entries = site.key_inventory?.deploy_keys ?? [];
  if (!entries.length) return [];
  const local = entries.map((d) => ({ d, ...deployKeyLocal(d, { lstat, uidOf, readPub, derivePublic }) }));
  const apps = inventoryApps(site);
  const repos = new Map();
  for (const d of entries) if (!repos.has(d.repo.toLowerCase())) repos.set(d.repo.toLowerCase(), d.repo);
  const listed = new Map(await Promise.all([...repos].map(async ([k, repo]) => [k, await repoCheck(repo, apps, { fetchFn, api, now, readKey })])));
  const out = [];
  for (const { d, problems, fingerprint, file } of local) {
    const got = listed.get(d.repo.toLowerCase());
    if (got.cant) problems.push(`can't check on GitHub: ${got.cant}`);
    else if (fingerprint) {
      const k = got.keys.find((x) => x.fingerprint === fingerprint);
      if (!k) problems.push(`not among ${d.repo}'s deploy keys on GitHub`);
      else if (!k.read_only) problems.push("write-enabled on GitHub. Delete the deploy key on GitHub and add the key again with write access off");
    }
    if (problems.length) out.push({ ok: false, line: `:warning: ${d.name} (${d.repo}): ${problems.join("; ")}${fingerprint ? `; ${fingerprint}` : ""}` });
    else out.push({ ok: true, line: `:white_check_mark: ${d.name}: read-only on ${d.repo}; ${fingerprint}; key ${file.text}` });
  }
  for (const [k, repo] of repos) {
    const got = listed.get(k);
    if (!got.keys) continue;
    const mine = local.filter((x) => x.d.repo.toLowerCase() === k);
    const known = new Set(mine.map((x) => x.fingerprint).filter(Boolean));
    // When an entry's fingerprint is unknown, any key could be that entry's, so only a write-enabled one is named.
    const allKnown = mine.every((x) => x.fingerprint);
    for (const g of got.keys) {
      if (g.fingerprint && known.has(g.fingerprint)) continue;
      const what = [];
      if (allKnown) what.push("site.json doesn't list it");
      if (!g.read_only) what.push("write-enabled");
      if (!what.length) continue;
      const title = titleText(g.title);
      out.push({ ok: false, line: `:warning: ${repo}: deploy key ${title ? `"${title}", ` : ""}${g.fingerprint ?? "of an unknown type"}: ${what.join("; ")}` });
    }
  }
  return out;
}

/** The day an agent key was issued, as "Nov 3, 2026", from agent-keys.json's ISO time. */
const issuedText = (iso, tz) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" }).format(new Date(t)) : null;
};

/**
 * The gateway keys' lines: each handle in the gateway's config, then each key the gateway holds for
 * a handle the config no longer has. issued: agent-keys.json, { handle: { issued } }.
 */
export function gatewayLines(site, issued, { tz = "UTC", lstat, uidOf } = {}) {
  const agents = gatewayConfig(site).agents ?? {};
  const files = new Map(gatewayServices(site).map((s) => [svcHandle(s.name), { file: svcKeyFile(s), owner: s.account }]));
  // The gateway health check's key is root's alone (cluster/gateway-health.mjs).
  if (gatewayHealth(site)) files.set(HEALTH_HANDLE, { file: HEALTH_KEY_FILE, owner: "root" });
  const out = [];
  for (const [h, a] of Object.entries(agents).sort(([x], [y]) => x.localeCompare(y))) {
    const parts = [a.routes?.length ? a.routes.join(", ") : "no routes"];
    const caps = [];
    if (a.max_parallel) caps.push(`${a.max_parallel} at once`);
    if (a.daily_requests) caps.push(`${a.daily_requests.toLocaleString("en-US")} a day`);
    parts.push(caps.length ? caps.join(", ") : "no caps");
    if (a.cloud && a.key) parts.push(`cloud key ${a.key}`);
    const when = issued[h] ? issuedText(issued[h].issued, tz) : null;
    parts.push(when ? `issued ${when}` : "no key issued");
    const f = files.get(h);
    if (f && f.owner) {
      const c = fileCheck(f.file, { owner: f.owner, mode: SVC_KEY_MODE }, { lstat, uidOf });
      // A program whose key was never issued has no file yet: that's no problem of the file's.
      if (!issued[h] && !c.ok && c.text.endsWith(": missing")) parts.push(`no key file yet, ${f.file}`);
      else if (!c.ok) { out.push({ ok: false, line: `:warning: ${h}: ${parts.join("; ")}; key file ${c.text}` }); continue; }
      else parts.push(`key file ${c.text}`);
    }
    out.push({ ok: true, line: `:white_check_mark: ${h}: ${parts.join("; ")}` });
  }
  for (const h of Object.keys(issued).filter((x) => !agents[x]).sort()) {
    out.push({ ok: false, line: `:warning: ${h}: the gateway holds a key for this handle, which the gateway's config no longer has. Revoke it: node circlechat/gateway/keys.mjs revoke <the stack's gateway-state folder> ${h}` });
  }
  return out;
}

/** The day (YYYY-MM-DD) of a time in the time zone. */
const dayIn = (t, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const dayText = (d) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${d}T00:00:00Z`));

/**
 * The expiry date GitHub gives for a token, from the github-authentication-token-expiration header,
 * such as "2027-01-31 08:00:00 UTC" or "2027-01-31 00:00:00 -0800". { day } in the time zone, or
 * { day: null } when GitHub gives none: a token with no expiry date.
 */
export async function liveExpiry(token, { fetchFn = fetch, api = API, tz = "UTC" } = {}) {
  let r;
  try { r = await fetchFn(`${api}/rate_limit`, { headers: headers(token), signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch (e) { throw new Error(`no answer from GitHub${e?.name === "TimeoutError" ? " in 15 s" : ""}`); }
  if (r.status === 401) throw new Error("GitHub refuses the token: it expired or was revoked");
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const h = r.headers.get("github-authentication-token-expiration");
  if (!h) return { day: null };
  const m = h.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|Z|[+-]\d{4})?$/);
  if (!m) throw new Error("GitHub's expiry date has an unknown form");
  const zone = !m[3] || m[3] === "UTC" || m[3] === "Z" ? "Z" : `${m[3].slice(0, 3)}:${m[3].slice(3)}`;
  const t = Date.parse(`${m[1]}T${m[2]}${zone}`);
  if (!Number.isFinite(t)) throw new Error("GitHub's expiry date has an unknown form");
  return { day: dayIn(t, tz) };
}

/** One token's line: { ok, line }. */
export async function tokenLine(t, { now = Date.now(), tz = "UTC", fetchFn = fetch, api = API, lstat, uidOf, readToken = (f) => readSmall(f, TOKEN_FILE_MAX) } = {}) {
  const head = `${t.name} (${t.used_by})`;
  const problems = [];
  let day = t.expires;
  let source = "";
  if (t.file) {
    const c = fileCheck(t.file, { owner: t.owner, mode: parseInt(t.mode, 8) }, { lstat, uidOf });
    if (!c.ok) problems.push(`token file ${c.text}`);
    let text = null;
    try { text = String(readToken(t.file)).trim(); } catch { if (c.ok) problems.push("the token file can't be read"); }
    if (text !== null && !FINE_GRAINED.test(text)) problems.push("the token file doesn't hold a fine-grained token, so it went to nobody");
    else if (text !== null) {
      try {
        const live = await liveExpiry(text, { fetchFn, api, tz });
        if (live.day !== t.expires) problems.push(`site.json says ${t.expires === null ? "no expiry date" : dayText(t.expires)}, and GitHub says ${live.day === null ? "no expiry date" : dayText(live.day)}: update site.json`);
        day = live.day;
        source = ", checked with GitHub";
      } catch (e) {
        problems.push(e.message);
      }
    }
  }
  if (day === null) {
    problems.unshift("no expiry date. Make a new token with an expiry date, and delete this one");
    return { ok: false, line: `:warning: ${head}: ${problems.join("; ")}` };
  }
  const left = daysBetween(dayIn(now, tz), day);
  const when = left < 0 ? `expired ${dayText(day)}` : left === 0 ? `expires today, ${dayText(day)}` : `expires ${dayText(day)}, in ${plural(left, "day")}`;
  if (left <= WARN_DAYS) problems.unshift(`${when}. Make a new token and update site.json`);
  if (problems.length) return { ok: false, line: `:warning: ${head}: ${problems.join("; ")}` };
  return { ok: true, line: `:white_check_mark: ${head}: ${when}${source}` };
}

/** agent-keys.json in the stack's gateway-state folder: { handle: { issued } }, without the hashes. */
export function readIssued(ccDir) {
  try {
    const j = JSON.parse(readSmall(path.join(ccDir, "gateway-state", "agent-keys.json"), 1024 * 1024));
    return Object.fromEntries(Object.entries(j ?? {}).map(([h, v]) => [h, { issued: v?.issued ?? null }]));
  } catch { return {}; }
}

/**
 * The inventory's section of the morning summary, or null when there's nothing to list.
 *   site: the cluster's site.json; ccDir: the stack's folder; tz: the cluster's time zone
 */
export async function keyInventory({ site, ccDir, tz = "UTC", now = Date.now(), fetchFn = fetch, api = API, lstat, uidOf, readKey, readToken, readPub, derivePublic, issued = readIssued(ccDir) }) {
  const apps = await Promise.all(inventoryApps(site).map((a) => appLine(a, { fetchFn, api, now, lstat, uidOf, readKey })));
  const deploy = await deployKeyLines(site, { fetchFn, api, now, lstat, uidOf, readKey, readPub, derivePublic });
  const keys = gatewayLines(site, issued, { tz, lstat, uidOf });
  const tokens = await Promise.all((site.key_inventory?.tokens ?? []).map((t) => tokenLine(t, { now, tz, fetchFn, api, lstat, uidOf, readToken })));
  const all = [...apps, ...deploy, ...keys, ...tokens];
  if (!all.length) return null;
  const bad = all.filter((l) => !l.ok).length;
  const head = bad ? `:key: *Keys and apps:* ${bad} of ${all.length} need a look.` : `:key: *Keys and apps:* nothing needs a look.`;
  const group = (title, lines) => (lines.length ? [`*${title}*`, ...lines.map((l) => l.line)] : []);
  return [head, ...group("GitHub Apps", apps), ...group("Deploy keys", deploy), ...group("Gateway keys", keys), ...group("Fine-grained tokens", tokens)].join("\n");
}
