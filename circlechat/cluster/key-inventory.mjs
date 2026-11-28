// The key and app inventory: once a day, the morning summary on the control computer
// (daily-summary.mjs) gets one section on each key the cluster holds, and on each key that needs a
// person.
//
//   GitHub Apps    each app the cluster uses: the kit's own apps (site.json's github_apps, and
//                  data.github_app for the Kev notes push), and each app of a program outside the
//                  kit, from key_inventory.github_apps. For each app: the repos and permissions its
//                  installation has on GitHub, and its key file.
//   Gateway keys   each handle in the gateway's config (render.mjs gatewayConfig): its routes and
//                  caps, the day its key was issued, and a program's key file.
//   Tokens         each fine-grained token in key_inventory.tokens, with its expiry date.
//
// A line needs a look when:
//   - a token expires within 30 days, has expired, or has no expiry date;
//   - a key file is missing, isn't a plain file, or has another owner or mode than it should;
//   - an installation reaches other repos or has other permissions than site.json says, reaches
//     every repo of its account, or is suspended;
//   - the gateway holds a key for a handle that the gateway's config no longer has;
//   - GitHub can't be asked.
//
// No secret is printed, logged or posted. An app's key is read only to sign in to GitHub. The token
// that lists an installation's repos has only Metadata read, and is revoked once the list is read.
// A token file is read only when its text has a fine-grained token's form, and goes only to GitHub.
//
// GitHub has no API that lists a person's fine-grained tokens. So key_inventory.tokens names each one,
// with the expiry date GitHub showed when the token was made. For a token whose file the entry names,
// GitHub gives the real expiry date in its answer's github-authentication-token-expiration header.
//
//   "key_inventory": {
//     "github_apps": [{ "name": "reader", "slug": "acme-reader", "app_id": 1, "installation_id": 2,
//                       "repos": ["acme/notes"], "permissions": { "contents": "read" },
//                       "key": "/opt/example/reader.pem", "owner": "_example", "mode": "0400" }],
//     "tokens": [{ "name": "example-cli", "expires": "2027-01-31", "used_by": "gh on the control computer" }]
//   }
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { KEV_DATA, KEV_DATA_PERMISSIONS, appJwt, dataApp, keyFile } from "../github/apps.mjs";
import { gatewayConfig, gatewayServices, githubEnvironment, svcHandle, svcKeyFile } from "../kit/render.mjs";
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
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${what}`);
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
export async function appLine(app, { fetchFn = fetch, api = API, now = Date.now(), lstat, uidOf, readKey = (f) => readSmall(f, 16 * 1024) } = {}) {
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
export async function keyInventory({ site, ccDir, tz = "UTC", now = Date.now(), fetchFn = fetch, api = API, lstat, uidOf, readKey, readToken, issued = readIssued(ccDir) }) {
  const apps = await Promise.all(inventoryApps(site).map((a) => appLine(a, { fetchFn, api, now, lstat, uidOf, readKey })));
  const keys = gatewayLines(site, issued, { tz, lstat, uidOf });
  const tokens = await Promise.all((site.key_inventory?.tokens ?? []).map((t) => tokenLine(t, { now, tz, fetchFn, api, lstat, uidOf, readToken })));
  const all = [...apps, ...keys, ...tokens];
  if (!all.length) return null;
  const bad = all.filter((l) => !l.ok).length;
  const head = bad ? `:key: *Keys and apps:* ${bad} of ${all.length} need a look.` : `:key: *Keys and apps:* nothing needs a look.`;
  const group = (title, lines) => (lines.length ? [`*${title}*`, ...lines.map((l) => l.line)] : []);
  return [head, ...group("GitHub Apps", apps), ...group("Gateway keys", keys), ...group("Fine-grained tokens", tokens)].join("\n");
}
