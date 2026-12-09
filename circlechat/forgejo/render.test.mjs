// Forgejo's render (forgejo/render.mjs): the site check, the names an instance gives, and app.ini's
// sign-in settings. ci/forgejo-settings.sh runs the rendered app.ini in the pinned image.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { IMAGE, forgejoErrors, forgejoNames, localOnly, render } from "./render.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const SITE = { forgejo: { url: "https://git.example.ts.net", port: 3300, google_client_id: "123456-abc123.apps.googleusercontent.com", google_domain: "example.com", admins: ["person-a@example.com"] } };
const ini = (files) => {
  const out = {};
  let sec = "";
  for (const l of files["app.ini"].split("\n")) {
    const s = l.match(/^\[([^\]]+)\]$/);
    if (s) { sec = s[1]; continue; }
    const kv = l.match(/^([A-Z_]+) = (.*)$/);
    if (kv) out[`${sec}.${kv[1]}`] = kv[2];
  }
  return out;
};

test("the image is pinned by digest", () => {
  assert.match(IMAGE, /^data\.forgejo\.org\/forgejo\/forgejo:[0-9.]+@sha256:[0-9a-f]{64}$/);
});

test("no instance gives the plain names; an instance puts itself in every name", () => {
  assert.deepEqual(forgejoNames({}), { name: "", suffix: "", base: "/opt/forgejo", etc: "/etc/forgejo", account: "_forgejo", label: "io.recursica.forgejo", profile: "forgejo" });
  assert.deepEqual(forgejoNames({ instance: "acme" }), { name: "acme", suffix: "-acme", base: "/opt/forgejo-acme", etc: "/etc/forgejo-acme", account: "_forgejo_acme", label: "io.recursica.forgejo-acme", profile: "fj" });
  const files = render({ forgejo: { ...SITE.forgejo, instance: "acme" } });
  assert.deepEqual(Object.keys(files).sort(), ["app.ini", "forgejo.env", "io.recursica.forgejo-acme-colima.plist"]);
  const plist = files["io.recursica.forgejo-acme-colima.plist"];
  assert.match(plist, /<key>Label<\/key><string>io\.recursica\.forgejo-acme-colima<\/string>/);
  assert.match(plist, /<key>UserName<\/key><string>_forgejo_acme<\/string>/);
  assert.match(plist, /<string>\/opt\/forgejo-acme\/bin\/colima-service\.sh<\/string>\s*<string>fj<\/string>/);
  for (const [name, text] of Object.entries(files)) assert.doesNotMatch(text, /@[A-Z_]+@/, name);
  // A named Forgejo's bot users have addresses at <instance>.invalid, and its allowlist takes them.
  assert.match(files["forgejo.env"], /^FJ_BOT_DOMAIN=acme\.invalid$/m);
  assert.match(files["app.ini"], /^EMAIL_DOMAIN_ALLOWLIST = example\.com, acme\.invalid$/m);
});

test("app.ini: Google only, for the domain; nothing visible without signing in; nothing leaves the computer", () => {
  const v = ini(render(SITE));
  const want = {
    "service.ENABLE_INTERNAL_SIGNIN": "false",
    "service.ENABLE_BASIC_AUTHENTICATION": "false",
    "service.DISABLE_REGISTRATION": "false",
    "service.ALLOW_ONLY_EXTERNAL_REGISTRATION": "true",
    "service.SHOW_REGISTRATION_BUTTON": "false",
    "service.REQUIRE_SIGNIN_VIEW": "true",
    "service.EMAIL_DOMAIN_ALLOWLIST": "example.com, forgejo.invalid",
    "service.explore.REQUIRE_SIGNIN_VIEW": "true",
    "openid.ENABLE_OPENID_SIGNIN": "false",
    "openid.ENABLE_OPENID_SIGNUP": "false",
    "oauth2_client.ENABLE_AUTO_REGISTRATION": "true",
    "oauth2_client.ACCOUNT_LINKING": "auto",
    "repository.FORCE_PRIVATE": "true",
    "repository.DISABLE_MIGRATIONS": "true",
    "server.OFFLINE_MODE": "true",
    "server.DISABLE_SSH": "true",
    "server.START_SSH_SERVER": "false",
    "server.ROOT_URL": "https://git.example.ts.net/",
    "server.DOMAIN": "git.example.ts.net",
    "mirror.ENABLED": "false",
    "mailer.ENABLED": "false",
    "picture.DISABLE_GRAVATAR": "true",
    "federation.ENABLED": "false",
    "webhook.ALLOWED_HOST_LIST": "loopback",
    "cron.update_checker.ENABLED": "false",
    "actions.DEFAULT_ACTIONS_URL": "self",
    "security.INSTALL_LOCK": "true",
    "security.SECRET_KEY_URI": "file:///data/secrets/secret-key",
    "security.INTERNAL_TOKEN_URI": "file:///data/secrets/internal-token",
    "oauth2.JWT_SECRET_URI": "file:///data/secrets/jwt-secret",
  };
  for (const [k, x] of Object.entries(want)) assert.equal(v[k], x, k);
  // No secret is written into the file itself.
  for (const k of ["security.SECRET_KEY", "security.INTERNAL_TOKEN", "oauth2.JWT_SECRET"]) assert.equal(v[k], undefined, k);
});

test("forgejo.env: the names and values install.sh reads, each a shape its reader takes", () => {
  const env = render(SITE)["forgejo.env"];
  const lines = env.trim().split("\n");
  for (const l of lines) assert.match(l, /^FJ_[A-Z_]+=[A-Za-z0-9._/:@+ -]*$/, l);
  const v = Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  assert.equal(v.FJ_ACCOUNT, "_forgejo");
  assert.equal(v.FJ_PORT, "3300");
  assert.equal(v.FJ_DOMAIN, "example.com");
  assert.equal(v.FJ_BOT_DOMAIN, "forgejo.invalid");
  assert.equal(v.FJ_ADMINS, "person-a@example.com");
  assert.equal(v.FJ_IMAGE, IMAGE);
  assert.deepEqual([v.FJ_CPU, v.FJ_MEMORY, v.FJ_DISK], ["2", "4", "40"]);
  const install = readFileSync(join(here, "install.sh"), "utf8");
  for (const k of Object.keys(v)) assert.ok(install.includes(`${k} |`) || install.includes(`| ${k})`), `install.sh takes ${k}`);
});

test("the site check: each setting's shape, and Google sign-in is required", () => {
  const errs = (change) => { const f = { ...SITE.forgejo }; change(f); return forgejoErrors({ forgejo: f }).join("\n"); };
  assert.equal(errs(() => {}), "");
  assert.deepEqual(forgejoErrors({}), []);
  assert.match(forgejoErrors({ forgejo: [] }).join(), /forgejo must be an object/);
  assert.match(errs((f) => { f.password_signin = true; }), /forgejo\.password_signin is not a setting/);
  assert.match(errs((f) => { f.instance = "Acme"; }), /forgejo\.instance must be/);
  assert.match(errs((f) => { f.instance = "colima"; }), /forgejo\.instance must be/);
  assert.match(errs((f) => { f.url = "http://git.example.ts.net"; }), /forgejo\.url must be the https address/);
  assert.match(errs((f) => { f.port = 80; }), /forgejo\.port must be a port from 1024/);
  assert.match(errs((f) => { f.port = 3100; }), /3100 is a port the cluster's own services use/);
  assert.match(errs((f) => { delete f.google_client_id; }), /forgejo\.google_client_id must be a Google client ID/);
  assert.match(errs((f) => { delete f.google_domain; }), /forgejo\.google_domain must be the Google Workspace domain/);
  assert.match(errs((f) => { f.admins = []; }), /forgejo\.admins must list at least one email address/);
  assert.match(errs((f) => { f.admins = ["not an address"]; }), /is not an email address/);
  assert.match(errs((f) => { f.admins = ["person-b@other.example"]; }), /is not in forgejo\.google_domain/);
  assert.match(errs((f) => { f.admins = ["person-a@example.com", "Person-A@example.com"]; }), /lists an address twice/);
  assert.match(errs((f) => { f.vm = { cpu: 0 }; }), /forgejo\.vm\.cpu must be a whole number from 1 to 8/);
  assert.match(errs((f) => { f.vm = { swap: 1 }; }), /forgejo\.vm\.swap is not a setting/);
  assert.match(forgejoErrors({ forgejo: SITE.forgejo, recursicachat: { url: "http://127.0.0.1:3300" } }).join(), /recursicachat\.url's port/);
  assert.throws(() => render({}), /no forgejo block/);
});

// A trial's Forgejo (site.kind "trial") is local-only: no one signs in, and it is never served.
test("a trial's Forgejo: no sign-in for people, no sign-up, bot users only, and install.sh refuses it", () => {
  const TRIAL = { site: { kind: "trial" }, forgejo: { instance: "acme", port: 3302 } };
  assert.ok(localOnly(TRIAL));
  assert.equal(localOnly(SITE), false);
  assert.deepEqual(forgejoErrors(TRIAL), []);
  for (const k of ["url", "google_client_id", "google_domain", "admins"]) {
    assert.match(forgejoErrors({ ...TRIAL, forgejo: { ...TRIAL.forgejo, [k]: SITE.forgejo[k] } }).join("\n"), new RegExp(`forgejo\\.${k} must be left out: a trial's Forgejo is local-only`), k);
  }
  assert.match(forgejoErrors({ ...TRIAL, forgejo: { instance: "acme" } }).join("\n"), /forgejo\.port must be a port/);
  const files = render(TRIAL);
  for (const [name, text] of Object.entries(files)) assert.doesNotMatch(text, /@[A-Z_]+@/, name);
  const v = ini(files);
  const want = {
    "service.ENABLE_INTERNAL_SIGNIN": "false",
    "service.ENABLE_BASIC_AUTHENTICATION": "false",
    "service.DISABLE_REGISTRATION": "true",
    "service.REQUIRE_SIGNIN_VIEW": "true",
    "service.EMAIL_DOMAIN_ALLOWLIST": "acme.invalid",
    "openid.ENABLE_OPENID_SIGNIN": "false",
    "server.ROOT_URL": "http://127.0.0.1:3302/",
    "server.DOMAIN": "127.0.0.1",
    "server.OFFLINE_MODE": "true",
    "repository.FORCE_PRIVATE": "true",
  };
  for (const [k, x] of Object.entries(want)) assert.equal(v[k], x, k);
  assert.doesNotMatch(files["app.ini"], /googleusercontent|example\.com/);
  const env = Object.fromEntries(files["forgejo.env"].trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  assert.equal(env.FJ_SIGNIN, "none");
  assert.deepEqual([env.FJ_DOMAIN, env.FJ_CLIENT_ID, env.FJ_ADMINS], ["", "", ""]);
  // Every other Forgejo keeps Google sign-in, and its app.ini is as before.
  assert.match(render(SITE)["forgejo.env"], /^FJ_SIGNIN=google$/m);
  assert.equal(ini(render(SITE))["service.DISABLE_REGISTRATION"], "false");
  const install = readFileSync(join(here, "install.sh"), "utf8");
  assert.match(install, /^\[ "\$FJ_SIGNIN" = google \] \|\| fail /m, "install.sh refuses a local-only Forgejo");
  const check = readFileSync(join(here, "check.sh"), "utf8");
  assert.match(check, /if \[ "\$MODE" = local-only \]; then/, "check.sh has a local-only mode");
});
