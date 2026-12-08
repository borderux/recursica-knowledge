// A client or demo stack's gateway under its own account that is not sealed (gateway/tenant.mjs and
// install-tenant.sh): the rendered files, Kev's engines and key, the counts-only spend log, and the
// refusals. install-tenant.sh runs only on a Mac, as root; the refusal test runs it with stand-ins for
// uname, id, stat and dscl, and it stops before any of them changes a thing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { IMAGES, VM, render, tenantSiteErrors } from "./tenant.mjs";
import { rcServiceErrors, validate } from "../kit/render.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const example = JSON.parse(fs.readFileSync(path.join(here, "..", "site.example.json"), "utf8"));
const install = fs.readFileSync(path.join(here, "install-tenant.sh"), "utf8");
const service = { name: "example-review", account: "_example", file: "/opt/example/run/example-review.gateway-key", job: "io.example.review", state: "/opt/example/home/state", kev_labels: "/opt/example/kev-labels", gateway: { routes: ["local-small"], max_parallel: 2, daily_requests: 500, kev: ["machine-1"] } };
const demoSite = ({ services = [service] } = {}) => {
  const s = structuredClone(example);
  Object.assign(s.site, { tenant: "acme", kind: "demo", docker_context: "colima-acme", port: 8180, preview_port: 5273, gateway_port: 4100, gateway_local_port: 4110 });
  delete s.data;
  delete s.porter;
  delete s.model_keys;
  s.recursicachat = { instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201, services };
  return s;
};
const env = (text) => Object.fromEntries(text.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("a demo stack's gateway: the kit's own files, the sealed stack's names, Kev's engine, and no cloud key", () => {
  assert.deepEqual(tenantSiteErrors(demoSite()), []);
  const { files } = render(demoSite());
  assert.deepEqual(Object.keys(files).sort(), ["gateway.env", "gateway.json", "io.recursica.gateway-acme-colima.plist", "litellm.yaml"]);
  const gw = JSON.parse(files["gateway.json"]);
  assert.equal(gw.log, "counts", "the spend log keeps only count and timing fields, as a sealed stack's");
  assert.equal(gw.cloud_allowed, false);
  assert.deepEqual(gw.keys, {});
  // machine-1 is the control computer, so the router reaches its Kev-engine at host.docker.internal.
  assert.deepEqual(gw.agents["svc-example-review"].kev, ["http://host.docker.internal:8009"]);
  const litellm = JSON.parse(files["litellm.yaml"]);
  assert.deepEqual(litellm.litellm_settings, { turn_off_message_logging: true, redact_messages_in_exceptions: true });
  assert.ok(!litellm.model_list.some((m) => m.model_name.startsWith("key/")), "no cloud key");
  assert.deepEqual(env(files["gateway.env"]), {
    GW_TENANT: "acme",
    GW_SUFFIX: "-acme",
    GW_BASE: "/opt/gateway-acme",
    GW_HOME: "/opt/gateway-acme/home",
    GW_STATE: "/opt/gateway-acme/home/state",
    GW_LOGS: "/opt/gateway-acme/home/logs",
    GW_APP: "/opt/gateway-acme/home/app",
    GW_ACCOUNT: "_gateway_acme",
    GW_LABEL: "io.recursica.gateway-acme",
    GW_PROFILE: "gw",
    GW_PORT: "4110",
    GW_CPU: String(VM.cpu),
    GW_MEMORY: String(VM.memory),
    GW_DISK: String(VM.disk),
    GW_LITELLM_IMAGE: IMAGES.litellm,
    GW_NODE_IMAGE: IMAGES.node,
    GW_SEALED: "no",
    GW_KEV: "yes",
  });
  assert.match(files["io.recursica.gateway-acme-colima.plist"], /<key>UserName<\/key><string>_gateway_acme<\/string>/);
  // Without gateway.kev, no Kev key.
  const noKev = demoSite({ services: [{ ...service, gateway: { routes: ["local-small"], max_parallel: 2, daily_requests: 500 } }] });
  assert.equal(env(render(noKev).files["gateway.env"]).GW_KEV, "no");
});

test("the render refuses the cluster's own stack, a demo stack without site.gateway_local_port, and a cloud key", () => {
  assert.throws(() => render(example), /not a client or demo stack's \(no site\.tenant\)/);
  const noPort = demoSite();
  delete noPort.site.gateway_local_port;
  assert.throws(() => render(noPort), /site\.gateway_local_port must be set/);
  const keys = demoSite();
  keys.model_keys = example.model_keys;
  assert.throws(() => render(keys), /model_keys must be left out/);
  const cloud = demoSite();
  cloud.site.cloud_models = { allowed: true, granted_by: "Person A, acme.com", granted_on: "2026-10-20", payer: "operator" };
  assert.throws(() => render(cloud), /site\.cloud_models\.allowed must not be true/);
  const mask = demoSite();
  mask.privacy = { mask_pii: true };
  assert.match(validate(mask).join("\n"), /privacy\.mask_pii must be left out/);
  const long = demoSite();
  long.site.tenant = "abcdefghijklmnopq";
  assert.match(validate(long).join("\n"), /site\.tenant must be at most 16 characters with site\.gateway_local_port/);
});

test("a demo stack's Kev labels stay in the stack: kev_labels without data.repo, and never with it", () => {
  const site = demoSite();
  assert.deepEqual(rcServiceErrors(site.recursicachat, site), []);
  const pushed = demoSite();
  pushed.data = { repo: "acme/kev-data" };
  assert.match(rcServiceErrors(pushed.recursicachat, pushed).join("\n"), /kev_labels: a client or demo stack's Kev labels stay in the stack's label folders, so leave data\.repo out/);
  // A demo stack without its own gateway still keeps no labels.
  const shared = demoSite();
  delete shared.site.gateway_local_port;
  assert.match(rcServiceErrors(shared.recursicachat, shared).join("\n"), /kev_labels is for the cluster's own stack only/);
  // A sealed stack still reaches no Kev.
  const sealedSite = demoSite();
  Object.assign(sealedSite.site, { sealed: true, kind: "client", cloud_models: { allowed: false } });
  sealedSite.recursicachat.google_domain = "example.com";
  assert.match(validate(sealedSite).join("\n"), /gateway\.kev must be left out/);
});

test("install-tenant.sh refuses the cluster's own stack, before it makes an account or a folder", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-tenant-"));
  try {
    const bin = path.join(dir, "bin"), log = path.join(dir, "calls.log"), home = path.join(dir, "home");
    fs.mkdirSync(bin);
    fs.mkdirSync(home);
    const stub = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
    stub("uname", `[ "$1" = -s ] && { echo Darwin; exit 0; }; PATH=/usr/bin:/bin exec uname "$@"`);
    stub("id", `[ "$*" = -u ] && { echo 0; exit 0; }; exit 1`);
    stub("stat", `echo "root 755"`);
    stub("dscl", `[ "$2" = -read ] && echo "NFSHomeDirectory: ${home}"; exit 0`);
    for (const t of ["install", "launchctl", "plutil", "sudo"]) stub(t, "exit 0");
    const run = (site, extra = {}) => {
      const file = path.join(dir, "site.json");
      fs.writeFileSync(file, JSON.stringify(site));
      fs.rmSync(log, { force: true });
      return spawnSync("bash", [path.join(here, "install-tenant.sh")], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SUDO_USER: "owner", SITE: file, GATEWAY_NODE: process.execPath, ...extra }, encoding: "utf8" });
    };
    const r = run(example);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^gateway\/install-tenant\.sh: .* is not a client or demo stack's site\.json \(no site\.tenant\)/m);
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    assert.doesNotMatch(calls, /^(dscl \. -create|install |launchctl|sudo)/m, "nothing changes");
    const odd = run(demoSite(), { GATEWAY_INSTALLER: "other.sh" });
    assert.equal(odd.status, 1);
    assert.match(odd.stderr, /GATEWAY_INSTALLER must be install-tenant\.sh or install-sealed\.sh/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("install-tenant.sh puts Kev-engine's key in the state folder as the account, from the owner's read of the cluster's .env", () => {
  const kev = install.slice(install.indexOf('if [ "$GW_KEV" = yes ]; then'), install.indexOf("# 4. The files"));
  assert.match(kev, /\/usr\/bin\/sudo -u "\$OWNER" \/bin\/cat "\$CLUSTER_ENV"/, "root reads the .env as the owner");
  assert.match(kev, /sed -n 's\/\^KEV_ENGINE_KEY=\/\/p'/, "only the one line");
  assert.match(kev, /printf '%s\\n' "\$kev_key" \| as_gw \/bin\/sh -c 'umask 077 && cat > "\$1\.new" && mv -f "\$1\.new" "\$1"' sh "\$GW_STATE\/kev-engine\.key"/, "the account writes the key, from standard input");
  assert.doesNotMatch(kev, /echo "[^"]*\$kev_key/, "the key is never printed");
  assert.match(kev, /as_gw rm -f "\$GW_STATE\/kev-engine\.key"/, "a stack without gateway.kev keeps no key");
  assert.match(install, /^CLUSTER_ENV="\$\(stack_dir "\$OWNER_HOME"\)\/\.env"$/m);
  // A sealed stack never gets Kev, whatever gateway.env says.
  assert.match(install, /\[ "\$GW_SEALED" = no \] \|\| \[ "\$GW_KEV" = no \] \|\| fail/);
  // The render's own file stays out of the router's code, like sealed.mjs.
  assert.match(install, /case "\$f" in \*\.test\.mjs \| \*\/sealed\.mjs \| \*\/tenant\.mjs\) continue ;; esac/);
});
