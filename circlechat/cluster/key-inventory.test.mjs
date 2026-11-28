// The key and app inventory (key-inventory.mjs) and its config check (kit/key-inventory-config.mjs),
// from an invented site.json, an invented GitHub and invented file facts. Nothing here reaches GitHub,
// Slack, a real key file or the gateway's state.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FINE_GRAINED, appLine, fileCheck, gatewayLines, installationProblems, inventoryApps, keyInventory, liveExpiry, readIssued, tokenLine, validateKeyInventory } from "./key-inventory.mjs";
import { dailySummary } from "./daily-summary.mjs";

const TZ = "America/New_York";
const NOW = Date.parse("2026-11-28T15:00:00Z");
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs1", format: "pem" });
const FAKE_TOKEN = `github_pat_${"A".repeat(40)}`;

const site = () => ({
  site: { stack_name: "acme", timezone: TZ },
  routes: { judge: ["n/ollama/big"], reasoning: ["n/ollama/big"] },
  nodes: [{ name: "n", control: true, address: "host.docker.internal", model_memory_gb: 100, servers: [{ id: "ollama", kind: "ollama", port: 11434, models: [{ id: "big", model: "big:1b", memory_gb: 10 }] }] }],
  agents: { designer: { routes: ["judge"], cloud: false, recursicachat: { model: "judge" } } },
  recursicachat: { services: [{ name: "evals", account: "_evals", file: "/opt/example/run/evals.key", gateway: { routes: ["judge"], max_parallel: 4, daily_requests: 50000 } }] },
  github_apps: { porter: { app_id: 1, installation_id: 2, slug: "acme-porter", repos: ["acme/a", "acme/b"], permissions: { contents: "write", pull_requests: "write" } } },
  key_inventory: {
    github_apps: [{ name: "reader", slug: "acme-reader", app_id: 3, installation_id: 4, repos: ["acme/notes"], permissions: { contents: "read" }, key: "/opt/example/reader.pem", owner: "_example", mode: "0400" }],
    tokens: [{ name: "example-cli", expires: "2027-06-01", used_by: "gh on the control computer" }],
  },
});

const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...headers } });
// GitHub, invented: installation 2 matches site.json; installation 4 reaches one more repo and has one more permission.
function github({ expiration = "2027-06-01 08:00:00 UTC", rateStatus = 200 } = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const p = url.replace("https://api.github.com", "");
    calls.push({ method: init.method ?? "GET", path: p, auth: init.headers?.authorization, body: init.body });
    if (p === "/app/installations/2") return json({ permissions: { contents: "write", pull_requests: "write", metadata: "read" }, repository_selection: "selected", suspended_at: null });
    if (p === "/app/installations/4") return json({ permissions: { contents: "read", issues: "write", metadata: "read" }, repository_selection: "selected", suspended_at: null });
    if (p.endsWith("/access_tokens")) return json({ token: p.includes("/2/") ? "ghs_example_two" : "ghs_example_four" });
    if (p.startsWith("/installation/repositories")) {
      const two = init.headers.authorization.endsWith("two");
      return json(two ? { total_count: 2, repositories: [{ full_name: "acme/a" }, { full_name: "acme/b" }] } : { total_count: 2, repositories: [{ full_name: "acme/notes" }, { full_name: "acme/other" }] });
    }
    if (p === "/installation/token") return new Response(null, { status: 204 });
    if (p === "/rate_limit") return json({}, rateStatus, expiration ? { "github-authentication-token-expiration": expiration } : {});
    return json({}, 404);
  };
  return { fetchFn, calls };
}

const FILES = {
  "/var/lib/agent-stacks/github-apps/acme/porter.pem": { uid: 0, mode: 0o100600 },
  "/opt/example/reader.pem": { uid: 400, mode: 0o100400 },
  "/opt/example/run/evals.key": { uid: 300, mode: 0o100400 },
  "/opt/example/token": { uid: 0, mode: 0o100600 },
};
const lstatFrom = (files) => (f) => {
  const x = files[f];
  if (!x) throw Object.assign(new Error("no such file"), { code: "ENOENT" });
  return { ...x, isSymbolicLink: () => Boolean(x.link), isFile: () => !x.link && !x.dir };
};
const uidOf = (n) => ({ root: 0, _example: 400, _evals: 300 })[n] ?? null;
const io = (files = FILES) => ({ lstat: lstatFrom(files), uidOf, readKey: () => PEM, readToken: () => FAKE_TOKEN });

test("the config check: a full block passes, and each wrong setting gets its own message", () => {
  assert.deepEqual(validateKeyInventory(site()), []);
  assert.deepEqual(validateKeyInventory({}), []);
  assert.match(validateKeyInventory({ key_inventory: [] })[0], /must hold github_apps, tokens or both/);
  const errs = validateKeyInventory({
    github_apps: { porter: { slug: "acme-porter" } },
    key_inventory: {
      other: 1,
      github_apps: [{ name: "p", slug: "acme-porter", app_id: 0, installation_id: 2, repos: [], key: "relative.pem", owner: "root", mode: "0644" }],
      tokens: [{ name: "t", expires: "2027-02-30", used_by: "", owner: "root" }, { name: "t", expires: null, used_by: "x", file: "/opt/t", owner: "root", mode: "0640" }],
    },
  }).join("\n");
  for (const m of [/key_inventory\.other: key_inventory takes only/, /slug: acme-porter is one of the kit's apps/, /app_id must be/, /repos must list/, /key must be the full path/, /readable by its owner only/, /expires must be the token's expiry date/, /used_by must say/, /owner and mode are for the token's file/, /"t" is listed twice/, /token file must be readable by its owner only/]) assert.match(errs, m);
});

test("a key file: the right owner and mode pass; a missing file, a link, another owner or a wider mode need a look", () => {
  const files = { "/k/ok.pem": { uid: 0, mode: 0o100600 }, "/k/link.pem": { uid: 0, mode: 0o120777, link: true }, "/k/wide.pem": { uid: 501, mode: 0o100644 }, "/k/dir": { uid: 0, mode: 0o040700, dir: true } };
  const check = (f, want = { owner: "root", mode: 0o600 }) => fileCheck(f, want, { lstat: lstatFrom(files), uidOf });
  assert.deepEqual(check("/k/ok.pem"), { ok: true, text: "/k/ok.pem, root 0600" });
  assert.deepEqual(check("/k/none.pem"), { ok: false, text: "/k/none.pem: missing" });
  assert.equal(check("/k/link.pem").text, "/k/link.pem: a link, not a plain file");
  assert.equal(check("/k/dir").text, "/k/dir: not a plain file");
  assert.equal(check("/k/wide.pem").text, "/k/wide.pem: owner uid 501, not root, mode 0644, not 0600");
  assert.match(check("/k/ok.pem", { owner: "_nobody", mode: 0o600 }).text, /no account _nobody on this computer/);
});

test("the apps: the kit's apps with their key files, the Kev notes push's app, then key_inventory's", () => {
  const s = { ...site(), data: { repo: "acme/notes-data", github_app: { app_id: 5, installation_id: 6, slug: "acme-kev-data" } } };
  const apps = inventoryApps(s);
  assert.deepEqual(apps.map((a) => [a.slug, a.key, a.want.owner, a.want.mode]), [
    ["acme-porter", "/var/lib/agent-stacks/github-apps/acme/porter.pem", "root", 0o600],
    ["acme-kev-data", "/var/lib/agent-stacks/github-apps/acme/kev-data.pem", "root", 0o600],
    ["acme-reader", "/opt/example/reader.pem", "_example", 0o400],
  ]);
  assert.deepEqual(apps[1].repos, ["acme/notes-data"]);
});

test("an installation that differs from site.json: each difference is named", () => {
  const app = { repos: ["acme/a", "acme/b"], permissions: { contents: "write", pull_requests: "write" } };
  assert.deepEqual(installationProblems(app, { repos: ["acme/A", "acme/b"], permissions: { contents: "write", pull_requests: "write" }, selection: "selected", suspended: false }), [], "repo names compare without case");
  assert.deepEqual(installationProblems(app, { repos: ["acme/a", "acme/c"], permissions: { contents: "read", issues: "write" }, selection: "all", suspended: true }), [
    "GitHub suspended the installation",
    "the installation reaches every repo of its account, new ones too",
    "also reaches acme/c",
    "can't reach acme/b",
    "has issues write, which site.json doesn't give it",
    "has contents read, not write",
    "lacks pull_requests write",
  ]);
  assert.deepEqual(installationProblems({ repos: ["acme/a"] }, { repos: ["acme/a"], permissions: { issues: "write" }, selection: "selected" }), [], "an app with no permissions in site.json has none compared");
});

test("an app's line: GitHub is asked with a Metadata-only token, which is revoked, and no token is in the line", async () => {
  const { fetchFn, calls } = github();
  const [porter, reader] = inventoryApps(site());
  const ok = await appLine(porter, { fetchFn, now: NOW, ...io() });
  assert.deepEqual(ok, { ok: true, line: ":white_check_mark: acme-porter (app 1, installation 2): 2 repos, as site.json lists; contents write, pull_requests write; key /var/lib/agent-stacks/github-apps/acme/porter.pem, root 0600" });
  const mint = calls.find((c) => c.path === "/app/installations/2/access_tokens");
  assert.deepEqual(JSON.parse(mint.body), { permissions: { metadata: "read" } }, "the listing token can read metadata only");
  assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/installation/token" && c.auth === "Bearer ghs_example_two"), "the listing token is revoked");
  const bad = await appLine(reader, { fetchFn, now: NOW, ...io({ ...FILES, "/opt/example/reader.pem": { uid: 501, mode: 0o100644 } }) });
  assert.equal(bad.ok, false);
  assert.equal(bad.line, ":warning: acme-reader (app 3, installation 4): also reaches acme/other; has issues write, which site.json doesn't give it; key /opt/example/reader.pem: owner uid 501, not _example, mode 0644, not 0400");
  for (const l of [ok.line, bad.line]) assert.doesNotMatch(l, /ghs_|BEGIN/);
});

test("an app's line when GitHub can't be asked or the key can't be read", async () => {
  const [porter] = inventoryApps(site());
  const down = await appLine(porter, { fetchFn: async () => { throw new TypeError("fetch failed"); }, now: NOW, ...io() });
  assert.equal(down.line, ":warning: acme-porter (app 1, installation 2): couldn't check with GitHub: no answer from GitHub for the installation");
  const refused = await appLine(porter, { fetchFn: async () => json({}, 401), now: NOW, ...io() });
  assert.match(refused.line, /couldn't check with GitHub: GitHub answered 401 for the installation/);
  const noKey = await appLine(porter, { fetchFn: github().fetchFn, now: NOW, ...io({}), readKey: () => { throw new Error("ENOENT"); } });
  assert.equal(noKey.line, ":warning: acme-porter (app 1, installation 2): key /var/lib/agent-stacks/github-apps/acme/porter.pem: missing");
});

test("the gateway keys: routes, caps, the day issued and a program's key file; a key for a handle the config dropped needs a look", () => {
  const lines = gatewayLines(site(), { "svc-evals": { issued: "2026-11-23T10:00:00Z" }, "rc-gone": { issued: "2026-10-01T00:00:00Z" } }, { tz: TZ, lstat: lstatFrom(FILES), uidOf });
  assert.deepEqual(lines, [
    { ok: true, line: ":white_check_mark: designer: judge; no caps; no key issued" },
    { ok: true, line: ":white_check_mark: rc-designer: judge; no caps; no key issued" },
    { ok: true, line: ":white_check_mark: svc-evals: judge; 4 at once, 50,000 a day; issued Nov 23, 2026; key file /opt/example/run/evals.key, _evals 0400" },
    { ok: false, line: ":warning: rc-gone: the gateway holds a key for this handle, which the gateway's config no longer has. Revoke it: node circlechat/gateway/keys.mjs revoke <the stack's gateway-state folder> rc-gone" },
  ]);
  const wide = gatewayLines(site(), { "svc-evals": { issued: "2026-11-23T10:00:00Z" } }, { tz: TZ, lstat: lstatFrom({ "/opt/example/run/evals.key": { uid: 300, mode: 0o100644 } }), uidOf });
  assert.match(wide.find((l) => l.line.includes("svc-evals")).line, /^:warning: svc-evals: .*key file \/opt\/example\/run\/evals\.key: mode 0644, not 0400$/);
  const before = gatewayLines(site(), {}, { tz: TZ, lstat: lstatFrom({}), uidOf });
  assert.match(before.find((l) => l.line.includes("svc-evals")).line, /^:white_check_mark: .*no key issued; no key file yet, \/opt\/example\/run\/evals\.key$/, "no key issued yet, so no file yet");
});

test("agent-keys.json: the issued days are read and the hashes are left out", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "key-inventory-"));
  fs.mkdirSync(path.join(dir, "gateway-state"));
  fs.writeFileSync(path.join(dir, "gateway-state", "agent-keys.json"), JSON.stringify({ "rc-designer": { sha256: "ab".repeat(32), issued: "2026-11-19T00:00:00Z" } }));
  assert.deepEqual(readIssued(dir), { "rc-designer": { issued: "2026-11-19T00:00:00Z" } });
  assert.deepEqual(readIssued(path.join(dir, "missing")), {});
});

test("a token's line: 30 days or fewer, expired, or no expiry date needs a look", async () => {
  const line = (expires) => tokenLine({ name: "example-cli", expires, used_by: "gh" }, { now: NOW, tz: TZ });
  assert.deepEqual(await line("2027-06-01"), { ok: true, line: ":white_check_mark: example-cli (gh): expires Jun 1, 2027, in 185 days" });
  assert.deepEqual(await line("2026-12-28"), { ok: false, line: ":warning: example-cli (gh): expires Dec 28, 2026, in 30 days. Make a new token and update site.json" });
  assert.equal((await line("2026-12-29")).ok, true, "31 days is fine");
  assert.match((await line("2026-11-28")).line, /expires today, Nov 28, 2026/);
  assert.match((await line("2026-11-01")).line, /expired Nov 1, 2026\. Make a new token/);
  assert.match((await line(null)).line, /^:warning: example-cli \(gh\): no expiry date\. Make a new token with an expiry date/);
});

test("a token with a file: GitHub's expiry date is checked, and only a fine-grained token's text is ever sent", async () => {
  const t = { name: "example-job", expires: "2027-06-01", used_by: "a job", file: "/opt/example/token", owner: "root", mode: "0600" };
  const same = github();
  const checked = await tokenLine(t, { now: NOW, tz: TZ, fetchFn: same.fetchFn, ...io() });
  assert.deepEqual(checked, { ok: true, line: ":white_check_mark: example-job (a job): expires Jun 1, 2027, in 185 days, checked with GitHub" });
  assert.equal(same.calls[0].auth, `Bearer ${FAKE_TOKEN}`);
  const other = await tokenLine(t, { now: NOW, tz: TZ, fetchFn: github({ expiration: "2026-12-15 00:00:00 -0800" }).fetchFn, ...io() });
  assert.equal(other.line, ":warning: example-job (a job): expires Dec 15, 2026, in 17 days. Make a new token and update site.json; site.json says Jun 1, 2027, and GitHub says Dec 15, 2026: update site.json");
  const revoked = await tokenLine(t, { now: NOW, tz: TZ, fetchFn: github({ rateStatus: 401 }).fetchFn, ...io() });
  assert.match(revoked.line, /GitHub refuses the token: it expired or was revoked/);
  const never = await tokenLine(t, { now: NOW, tz: TZ, fetchFn: github({ expiration: null }).fetchFn, ...io() });
  assert.match(never.line, /no expiry date\. Make a new token .*GitHub says no expiry date/);
  const notOne = github();
  const classic = await tokenLine(t, { now: NOW, tz: TZ, fetchFn: notOne.fetchFn, ...io(), readToken: () => "ghp_classicExampleValue1234567890" });
  assert.match(classic.line, /doesn't hold a fine-grained token, so it went to nobody/);
  assert.equal(notOne.calls.length, 0, "a text of another form never reaches GitHub");
  for (const l of [checked, other, revoked, never, classic]) assert.doesNotMatch(l.line, /github_pat_|ghp_/);
  assert.ok(FINE_GRAINED.test(FAKE_TOKEN) && !FINE_GRAINED.test(`${FAKE_TOKEN}\nmore`));
});

test("GitHub's expiry header in its forms", async () => {
  const at = async (h) => (await liveExpiry(FAKE_TOKEN, { fetchFn: github({ expiration: h }).fetchFn, tz: TZ })).day;
  assert.equal(await at("2027-01-31 08:00:00 UTC"), "2027-01-31");
  assert.equal(await at("2027-01-31 02:00:00 UTC"), "2027-01-30", "the day in the cluster's time zone");
  assert.equal(await at("2027-01-31 00:00:00 -0800"), "2027-01-31");
  assert.equal(await at(null), null);
  await assert.rejects(liveExpiry(FAKE_TOKEN, { fetchFn: github({ expiration: "soon" }).fetchFn }), /unknown form/);
});

test("the section: a head line with the count, then the three groups; nothing to list gives null", async () => {
  const { fetchFn } = github();
  const text = await keyInventory({ site: site(), ccDir: "/nowhere", tz: TZ, now: NOW, fetchFn, ...io(), issued: { "svc-evals": { issued: "2026-11-23T10:00:00Z" } } });
  const lines = text.split("\n");
  assert.equal(lines[0], ":key: *Keys and apps:* 1 of 6 need a look.");
  assert.deepEqual(lines.filter((l) => l.startsWith("*")), ["*GitHub Apps*", "*Gateway keys*", "*Fine-grained tokens*"]);
  assert.doesNotMatch(text, /ghs_|github_pat_|BEGIN|sha256/);
  assert.equal(await keyInventory({ site: {}, ccDir: "/nowhere", tz: TZ, now: NOW, fetchFn, ...io(), issued: {} }), null);
});

test("the morning summary posts the inventory, even with no jobs, and a failed inventory adds one line", async () => {
  const base = { env: { COMPUTER: "n" }, now: Date.parse("2026-11-28T13:00:00Z"), installed: () => false, log: () => {}, tz: TZ };
  const posted = [];
  const post = async (t) => { posted.push(t); return { ok: true }; };
  assert.equal(await dailySummary({ ...base, state: {}, post, inventory: async () => ":key: *Keys and apps:* nothing needs a look." }), "posted");
  assert.equal(posted[0], ":key: *Keys and apps:* nothing needs a look.");
  assert.equal(await dailySummary({ ...base, state: {}, post, inventory: async () => { throw new Error("boom <@U1>"); } }), "posted");
  assert.equal(posted[1], ":warning: *Keys and apps:* the check failed (boom ‹@U1›). The rest of the summary is complete.");
  assert.equal(await dailySummary({ ...base, state: {}, post, inventory: async () => null }), "none", "nothing to list and no jobs: no post");
  assert.equal(await dailySummary({ ...base, state: {}, post }), "none");
});
