// The sealed stack check (cluster/sealed-check.mjs), with a stand-in for the computer. ci/sealed-check.sh
// runs it as root on the macOS runner, with real accounts, folders, pf and a listener.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCheck, runChecks, report, rootsAlone, main } from "./sealed-check.mjs";

const FILE = `# a sealed stack
folder /opt/example-acme
outsider person-a
outsider _knowledgemcp
sealed-account _example_acme
main-file /srv/main/site.json
gateway /srv/acme/gateway.json
litellm /srv/acme/litellm.yaml
listen 3300 _example_acme
recursicachat 3400 example.com
forgejo 3300
`;
const GATEWAY = { cloud_allowed: false, log: "counts", agents: { "svc-a": { routes: ["general"], cloud: false } }, keys: {}, models: { m: { kind: "ollama" } } };
const LITELLM = { model_list: [{ model_name: "m", litellm_params: { model: "hosted_vllm/m", api_key: "none" } }], litellm_settings: { turn_off_message_logging: true, redact_messages_in_exceptions: true }, general_settings: { disable_spend_logs: true, disable_error_logs: true } };
const LOGIN = '<a href="/user/oauth2/google">Sign in with Google</a>';

function fakeSystem(change = {}) {
  const uids = { "person-a": 501, _knowledgemcp: 260, _example_acme: 270 };
  const files = { "/srv/main/site.json": '{"stacks":["main"]}', "/srv/acme/gateway.json": JSON.stringify(GATEWAY), "/srv/acme/litellm.yaml": JSON.stringify(LITELLM) };
  const pages = {
    "http://127.0.0.1:3400/api/state": { status: 200, body: JSON.stringify({ google: true, passwordSignIn: "off" }) },
    "http://127.0.0.1:3400/auth/google/start": { status: 302, location: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&hd=example.com", body: "" },
    "http://127.0.0.1:3300/explore/repos": { status: 303, location: "/user/login", body: "" },
    "http://127.0.0.1:3300/user/login": { status: 200, body: LOGIN },
    "http://127.0.0.1:3300/user/sign_up": { status: 200, body: LOGIN },
    "http://127.0.0.1:3300/api/v1/repos/search": { status: 401, body: "" },
    "http://127.0.0.1:3300/api/v1/user": { status: 401, body: "" },
  };
  const sys = {
    platform: "darwin",
    uid: (a) => uids[a] ?? null,
    canOpen: () => false,
    isFolder: (p) => p === "/opt/example-acme",
    files: (p) => (p in files ? [p] : null),
    read: (p) => files[p] ?? null,
    pfEnabled: () => true,
    pfRules: () => "block return in log quick on lo0 proto tcp from any to any port = 3300 user != 270\n",
    listeners: (p) => (p === 3300 ? [270] : []),
    get: async (url) => pages[url] ?? null,
    files_: files, pages, uids,
  };
  return Object.assign(sys, typeof change === "function" ? change(sys) : change);
}
const checks = (sys) => runChecks(parseCheck(FILE).check, sys);
const failed = async (sys) => (await checks(sys)).filter((r) => !r.ok).map((r) => `${r.label}: ${r.why}`);

test("the check file: every kind parses, a wrong line says which, and an empty file can't pass", () => {
  const { check, errors } = parseCheck(FILE);
  assert.deepEqual(errors, []);
  assert.deepEqual(check.listen, [{ port: 3300, account: "_example_acme" }]);
  assert.equal(check.anchor, "agentguard");
  assert.deepEqual(check.recursicachat, [{ port: 3400, domain: "example.com" }]);
  const bad = parseCheck("folder relative/path\nlisten 99999 x\nrecursicachat 3400 not_a_domain\nsomething else\nfolder /a /b\n").errors.join("\n");
  for (const want of [/line 1: folder needs an absolute path/, /line 2: 99999 is not a port/, /line 3: not_a_domain is not a domain/, /line 4: something is not a check/, /line 5: write "folder <path>"/]) assert.match(bad, want);
  const empty = parseCheck("# nothing\n").errors.join("\n");
  for (const k of ["folder", "outsider", "sealed-account", "main-file", "gateway", "litellm", "recursicachat"]) assert.match(empty, new RegExp(`no ${k} line`));
  assert.match(parseCheck("folder /opt/../etc\n").errors.join(), /absolute path/);
});

test("a sealed stack that holds passes every check", async () => {
  const r = await checks(fakeSystem());
  assert.deepEqual(r.filter((x) => !x.ok), []);
  assert.deepEqual(r.map((x) => x.label), ["account person-a", "account _knowledgemcp", "account _example_acme", "folder /opt/example-acme", "main-file /srv/main/site.json", "gateway /srv/acme/gateway.json", "litellm /srv/acme/litellm.yaml", "pf", "listen 3300", "recursicachat 3400", "forgejo 3300"]);
  const out = report(r);
  assert.equal(out.ok, true);
  assert.match(out.text, /^PASS: 11 checks$/m);
});

test("folders and accounts: an outsider who can open a folder, a missing folder, an unknown account", async () => {
  assert.deepEqual(await failed(fakeSystem({ canOpen: (a) => a === "_knowledgemcp" })), ["folder /opt/example-acme: _knowledgemcp can open it"]);
  assert.deepEqual(await failed(fakeSystem({ isFolder: () => false })), ["folder /opt/example-acme: missing, or not a folder"]);
  const f = await failed(fakeSystem((s) => ({ uid: (a) => (a === "person-a" ? null : s.uids[a]) })));
  assert.deepEqual(f, ["account person-a: no such account on this computer"]);
});

test("main files: one that names a sealed account fails, and the line names the file, not its text", async () => {
  const f = await failed(fakeSystem((s) => ({ read: (p) => (p === "/srv/main/site.json" ? '{"account":"_example_acme"}' : s.files_[p]) })));
  assert.deepEqual(f, ["main-file /srv/main/site.json: /srv/main/site.json names _example_acme"]);
  // A longer name that only contains the account is no hit.
  assert.deepEqual(await failed(fakeSystem((s) => ({ read: (p) => (p === "/srv/main/site.json" ? "_example_acme_two" : s.files_[p]) }))), []);
  assert.deepEqual(await failed(fakeSystem({ files: (p) => (p === "/srv/main/site.json" ? null : [p]) })), ["main-file /srv/main/site.json: missing"]);
});

test("the gateway and LiteLLM: counts-only, no cloud, no Kev, no message logs", async () => {
  const withGateway = (g, l = LITELLM) => fakeSystem((s) => ({ read: (p) => ({ ...s.files_, "/srv/acme/gateway.json": JSON.stringify(g), "/srv/acme/litellm.yaml": JSON.stringify(l) })[p] ?? null }));
  const g = await failed(withGateway({ ...GATEWAY, log: undefined, cloud_allowed: true, keys: { a: {} }, agents: { "svc-a": { kev: ["http://x"] } }, models: { c: { kind: "cloud" } } }));
  assert.deepEqual(g, ['gateway /srv/acme/gateway.json: log is not "counts"; cloud models are allowed; it has model keys; an agent has Kev; it has a cloud model']);
  const l = await failed(withGateway(GATEWAY, { model_list: [{ litellm_params: { api_key: "file:/run/key" } }] }));
  assert.deepEqual(l, ["litellm /srv/acme/litellm.yaml: message logging is on; errors keep messages; spend logs are on; error logs are on; a model has a cloud key"]);
});

test("pf: it must be on, the anchor must keep the port to the account, and that account must listen", async () => {
  assert.deepEqual(await failed(fakeSystem({ pfEnabled: () => false })), ["pf: pf is not enabled"]);
  assert.deepEqual(await failed(fakeSystem({ platform: "linux" })), ["pf: the loopback rules exist on a Mac only"]);
  assert.deepEqual(await failed(fakeSystem({ pfRules: () => "" })), ["listen 3300: the agentguard anchor has no rule keeping the port to _example_acme"]);
  assert.deepEqual(await failed(fakeSystem({ listeners: () => [270, 501] })), ["listen 3300: another account listens on it"]);
  assert.deepEqual(await failed(fakeSystem({ listeners: () => [] })), ["listen 3300: nothing listens on it"]);
  // pf may print the account's name instead of its number.
  assert.deepEqual(await failed(fakeSystem({ pfRules: () => "block return in log quick on lo0 proto tcp from any to any port = 3300 user != _example_acme\n" })), []);
  // A rule for another port, or off loopback, is no rule for this one.
  assert.deepEqual(await failed(fakeSystem({ pfRules: () => "block return in log quick on lo0 proto tcp from any to any port = 33000 user != 270\nblock return in quick on en0 proto tcp from any to any port = 3300 user != 270\n" })), ["listen 3300: the agentguard anchor has no rule keeping the port to _example_acme"]);
});

test("RecursicaChat: Google on, passwords off, and Google kept to the domain", async () => {
  const page = (url, v) => fakeSystem((s) => ({ get: async (u) => (u === url ? v : s.pages[u] ?? null) }));
  assert.deepEqual(await failed(page("http://127.0.0.1:3400/api/state", { status: 200, body: JSON.stringify({ google: true, passwordSignIn: "members" }) })), ["recursicachat 3400: password sign-in is not off"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3400/api/state", { status: 200, body: JSON.stringify({ google: false, passwordSignIn: "off" }) })), ["recursicachat 3400: sign-in with Google is off"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3400/api/state", null)), ["recursicachat 3400: no answer from /api/state"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3400/auth/google/start", { status: 302, location: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x", body: "" })), ["recursicachat 3400: Google sign-in is not kept to example.com"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3400/auth/google/start", { status: 302, location: "https://accounts.google.com/auth?hd=other.example", body: "" })), ["recursicachat 3400: Google sign-in is not kept to example.com"]);
});

test("Forgejo: open pages, a password field, an open API or basic auth each fail", async () => {
  const page = (url, v) => fakeSystem((s) => ({ get: async (u) => (u === url ? v : s.pages[u] ?? null) }));
  const pw = '<input type="password" name="password">';
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/explore/repos", { status: 200, body: "" })), ["forgejo 3300: a page shows without signing in"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/user/login", { status: 200, body: LOGIN + pw })), ["forgejo 3300: the sign-in page has a password field"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/user/login", { status: 200, body: "<form></form>" })), ["forgejo 3300: the sign-in page has no Google button"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/user/sign_up", { status: 200, body: pw })), ["forgejo 3300: the sign-up page has a password field"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/api/v1/repos/search", { status: 200, body: "[]" })), ["forgejo 3300: the API answers without signing in"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/api/v1/user", { status: 200, body: "{}" })), ["forgejo 3300: the API takes basic auth"]);
  assert.deepEqual(await failed(page("http://127.0.0.1:3300/explore/repos", null)), ["forgejo 3300: no answer"]);
});

test("the report: a line a check, then the whole, and exit codes", async () => {
  const r = report([{ ok: true, label: "a" }, { ok: false, label: "b", why: "c" }]);
  assert.equal(r.text, "PASS a\nFAIL b: c\nFAIL: 1 of 2 checks failed\n");
  assert.equal(r.ok, false);
  const root = { uid: 0, mode: 0o40755, isSymbolicLink: () => false };
  const lstat = () => root;
  let out = "";
  assert.equal(await main(["/etc/x/check.conf"], { out: (t) => { out += t; }, sys: fakeSystem(), getuid: () => 0, lstat, readFile: () => FILE }), 0);
  assert.match(out, /PASS: 11 checks/);
  out = "";
  assert.equal(await main(["/etc/x/check.conf"], { out: (t) => { out += t; }, sys: fakeSystem({ canOpen: () => true }), getuid: () => 0, lstat, readFile: () => FILE }), 1);
  assert.match(out, /^FAIL: 1 of 11 checks failed$/m);
  out = "";
  assert.equal(await main([], { out: (t) => { out += t; }, getuid: () => 501 }), 2);
  assert.match(out, /Run it as root/);
  out = "";
  assert.equal(await main(["/etc/x/check.conf"], { out: (t) => { out += t; }, sys: fakeSystem(), getuid: () => 0, lstat, readFile: () => "folder /a\n" }), 2);
  assert.match(out, /no outsider line/);
});

test("the check file and its folder must be root's alone", () => {
  const st = (uid, mode, link = false) => ({ uid, mode, isSymbolicLink: () => link });
  assert.equal(rootsAlone("/etc/x/c.conf", () => st(0, 0o100644)), null);
  assert.match(rootsAlone("/etc/x/c.conf", (p) => (p === "/etc/x" ? st(501, 0o40755) : st(0, 0o100644))), /\/etc\/x must belong to root/);
  assert.match(rootsAlone("/etc/x/c.conf", () => st(0, 0o100664)), /must belong to root, with no write for the group/);
  assert.match(rootsAlone("/etc/x/c.conf", (p) => st(0, 0o120777, p.endsWith(".conf"))), /is a link/);
  assert.match(rootsAlone("/etc/x/c.conf", () => { throw new Error("ENOENT"); }), /is missing/);
});
