// A sealed stack's gateway (gateway/sealed.mjs and install-sealed.sh): the rendered files, the names
// the installer reads, the installer's refusal of a stack that is not sealed, and how the installer
// starts the containers. install-sealed.sh runs install-tenant.sh, which does the install, so the
// code checks read install-tenant.sh. The installer runs only on a Mac, as root; the refusal test
// runs it with stand-ins for uname, id, stat and dscl, and it stops before any of them changes a thing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { IMAGES, TEMPLATE, VM, render, sealedSiteErrors } from "./sealed.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const example = JSON.parse(fs.readFileSync(path.join(here, "..", "site.example.json"), "utf8"));
const install = fs.readFileSync(path.join(here, "install-tenant.sh"), "utf8");
const sealedSite = () => {
  const s = structuredClone(example);
  Object.assign(s.site, { tenant: "acme", kind: "client", docker_context: "colima-acme", port: 8180, preview_port: 5273, gateway_port: 4100, gateway_local_port: 4110, sealed: true });
  s.site.cloud_models = { allowed: false };
  delete s.data;
  delete s.model_keys;
  return s;
};
const env = (text) => Object.fromEntries(text.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("the render writes the kit's own gateway files, the names, and the VM's job", () => {
  const { files } = render(sealedSite());
  assert.deepEqual(Object.keys(files).sort(), ["gateway.env", "gateway.json", "io.recursica.gateway-acme-colima.plist", "litellm.yaml"]);
  const gw = JSON.parse(files["gateway.json"]);
  assert.equal(gw.log, "counts", "the spend log keeps only count and timing fields");
  assert.equal(gw.cloud_allowed, false);
  assert.deepEqual(gw.keys, {});
  const litellm = JSON.parse(files["litellm.yaml"]);
  assert.deepEqual(litellm.litellm_settings, { turn_off_message_logging: true, redact_messages_in_exceptions: true });
  assert.deepEqual(litellm.general_settings, { disable_spend_logs: true, disable_error_logs: true });
  assert.ok(!litellm.model_list.some((m) => m.model_name.startsWith("key/")), "no cloud key");
  const plist = files["io.recursica.gateway-acme-colima.plist"];
  assert.match(plist, /<key>Label<\/key><string>io\.recursica\.gateway-acme-colima<\/string>/);
  assert.match(plist, /<key>UserName<\/key><string>_gateway_acme<\/string>/);
  assert.match(plist, /<string>\/opt\/gateway-acme\/bin\/colima-service\.sh<\/string>\s*<string>gw<\/string>/);
  assert.match(plist, /<key>HOME<\/key><string>\/opt\/gateway-acme\/home<\/string>/);
  assert.match(plist, /<key>StandardOutPath<\/key><string>\/opt\/gateway-acme\/home\/logs\/colima\.log<\/string>/);
  assert.doesNotMatch(plist, /\/Users\/|tenants\//, "nothing in the owner's home");
  for (const [name, text] of Object.entries(files)) assert.doesNotMatch(text, /@[A-Z_]+@/, name);
  assert.ok(fs.existsSync(path.join(here, TEMPLATE)));
});

test("gateway.env: the names and values the installer reads, each a shape its reader takes", () => {
  const text = render(sealedSite()).files["gateway.env"];
  for (const l of text.trim().split("\n")) assert.match(l, /^GW_[A-Z_]+=[A-Za-z0-9._/:@+-]*$/, l);
  const v = env(text);
  assert.deepEqual(v, {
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
    GW_SEALED: "yes",
    GW_KEV: "no",
  });
  for (const k of Object.keys(v)) assert.ok(install.includes(`${k} |`) || install.includes(`| ${k})`), `install-tenant.sh takes ${k}`);
});

test("the render refuses a stack that is not sealed, and a sealed stack the kit's site check refuses", () => {
  const open = sealedSite();
  open.site.sealed = false;
  assert.match(sealedSiteErrors(open).join("\n"), /not a sealed stack's/);
  assert.throws(() => render(open), /not a sealed stack's/);
  assert.throws(() => render(example), /not a sealed stack's/);
  const noPort = sealedSite();
  delete noPort.site.gateway_local_port;
  assert.throws(() => render(noPort), /site\.gateway_local_port must be set/);
  const cloud = sealedSite();
  cloud.model_keys = example.model_keys;
  assert.throws(() => render(cloud), /model_keys must be left out/);
  assert.deepEqual(sealedSiteErrors(sealedSite()), []);
});

test("install-sealed.sh refuses a stack that is not sealed, before it makes an account or a folder", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-sealed-"));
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
    const run = (site) => {
      const file = path.join(dir, "site.json");
      fs.writeFileSync(file, JSON.stringify(site));
      fs.rmSync(log, { force: true });
      return spawnSync("bash", [path.join(here, "install-sealed.sh")], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SUDO_USER: "owner", SITE: file, GATEWAY_NODE: process.execPath }, encoding: "utf8" });
    };
    const open = sealedSite();
    open.site.sealed = false;
    for (const site of [open, example]) {
      const r = run(site);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /not a sealed stack's/);
      const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
      assert.doesNotMatch(calls, /^(dscl \. -create|install |launchctl|sudo)/m, "nothing changes");
    }
    const noSite = spawnSync("bash", [path.join(here, "install-sealed.sh")], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SUDO_USER: "owner", SITE: "" }, encoding: "utf8" });
    assert.equal(noSite.status, 1);
    assert.match(noSite.stderr, /set SITE to the sealed stack's site\.json/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("install-sealed.sh runs install-tenant.sh as itself, and the install starts the router with node router.mjs alone, on 127.0.0.1 only, from pinned images", () => {
  const router = install.slice(install.indexOf('"$DOCKER" run -d --name "$ROUTER"'), install.indexOf('echo "started'));
  assert.match(router, /"\$NODE_IMAGE" node router\.mjs >\/dev\/null/);
  assert.doesNotMatch(install, /npm (install|ci)/, "no package install at any start");
  assert.deepEqual(router.match(/-p "[^"]*"/g), ['-p "127.0.0.1:$GW_PORT:4000"'], "one port, the agents' port, on 127.0.0.1");
  assert.doesNotMatch(install, /:4001"|TAILNET|tailscale serve/, "no port for port jobs, and no Tailscale port");
  const litellm = install.slice(install.indexOf('"$DOCKER" run -d --name "$LITELLM"'), install.indexOf('"$DOCKER" run -d --name "$ROUTER"'));
  assert.doesNotMatch(litellm, / -p /, "LiteLLM publishes no port");
  assert.match(litellm, /--add-host host\.docker\.internal:host-gateway/, "LiteLLM reaches the Mac's Ollama as the kit's gateway does");
  assert.match(litellm, /LITELLM_LOCAL_MODEL_COST_MAP=True/, "LiteLLM's start fetches no price list");
  assert.match(install, /LITELLM_IMAGE="\$\(pin "\$GW_LITELLM_IMAGE"\)"/);
  assert.match(install, /NODE_IMAGE="\$\(pin "\$GW_NODE_IMAGE"\)"/);
  // Every mount is in the gateway's home folder, never the owner's.
  for (const m of install.slice(install.indexOf("# 7. The containers")).matchAll(/-v "([^":]+)[:"]/g)) assert.match(m[1], /^\$(GW_HOME|GW_APP|GW_STATE|GW_LOGS)(\/|$)/, m[1]);
  assert.doesNotMatch(install, /\$CC_DIR|OWNER_HOME\/|tenants\//, "no gateway file in the owner's folders");
  // The router needs no package: its code imports only Node's own modules and its own files.
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8")).dependencies, {});
  for (const f of fs.readdirSync(here).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && !["sealed.mjs", "tenant.mjs"].includes(f))) {
    for (const m of fs.readFileSync(path.join(here, f), "utf8").matchAll(/^import .* from "([^"]+)";$/gm)) assert.match(m[1], /^(node:|\.\/)/, `${f} imports ${m[1]}`);
  }
  assert.match(install, /bash "\$HERE\/check\.sh" "\$GW_PORT" "\$GW_HOME" "\$OWNER"/, "the installer runs the check at the end");
  // install-sealed.sh is the same install, for a sealed stack only, rendered with sealed.mjs.
  const wrapper = fs.readFileSync(path.join(here, "install-sealed.sh"), "utf8");
  assert.match(wrapper, /^GATEWAY_INSTALLER=install-sealed\.sh exec \/bin\/bash "\$HERE\/install-tenant\.sh" "\$@"$/m);
  assert.match(install, /if \[ "\$INSTALLER" = install-sealed\.sh \]; then\n  \[ "\$kind" = sealed \] \|\| fail "[^"]*not a sealed stack's[^"]*"\n  RENDER=sealed\.mjs/);
});
