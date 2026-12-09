// setup-host.sh and setup-node.sh, run with stand-ins for docker and sudo: the settings each
// script writes, and the containers and services each script starts.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const here = path.dirname(new URL(import.meta.url).pathname);
const example = JSON.parse(fs.readFileSync(path.join(here, "site.example.json"), "utf8"));
import { stackSite } from "./kit/stack-site.mjs";
import { OLLAMA_MAC_RELEASE } from "./kit/ollama.mjs";

// A missing folder of live-run markers for every script a test runs, so a live run on the computer
// that runs the tests never stops a setup here (kit/live-runs.mjs). A test with its own folder sets
// RECURSICA_RUNS_DIR again.
process.env.RECURSICA_RUNS_DIR = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "setup-runs-")), "none");

// On a Mac, the kit's Ollama server answers the cloud check's request with cloud off, as Ollama
// does with OLLAMA_NO_CLOUD=1 (kit/lib.sh ollama_cloud_check). The pattern matches curl's arguments.
const OLLAMA_STATUS_URL = "http://127.0.0.1:*/api/status";
const OLLAMA_CLOUD_OFF = `echo '{"cloud":{"disabled":true,"source":"env"}}'; exit 0`;

// A computer with stand-ins for docker, sudo and the rest.
//   layout: "new", the stack's folder ~/recursica-stack, or "old", CircleChat 1.x's ~/circlechat
//   networks: the Docker networks that exist, such as CircleChat 1.x's circlechat_models
function sandbox(site, { tenant, system, dockerContext = "default", layout = "new", networks = [] } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "setup-"));
  const bin = path.join(home, "bin"), log = path.join(home, "calls.log"), units = path.join(home, "units");
  fs.mkdirSync(bin); fs.mkdirSync(units);
  const stub = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  stub("docker", `case "$1 $2" in "volume inspect") exit 1 ;; "network inspect") case " ${networks.join(" ")} " in *" $3 "*) exit 0 ;; esac; exit 1 ;; "context inspect") exit 0 ;; "context show") echo ${dockerContext} ;; "image inspect") echo "\${@: -1}@sha256:0123abcd" ;; "info --format") echo "\${FAKE_DOCKER_INFO:-}" ;; "info ") [ -z "\${FAKE_DOCKER_DOWN:-}" ]; exit ;; esac; exit 0`);
  if (system) stub("uname", `[ "$1" = -s ] || [ $# -eq 0 ] && { echo ${system}; exit 0; }; PATH=/usr/bin:/bin exec uname "$@"`);
  stub("sudo", `if [ "$1" = tee ]; then cat > "${units}/$(basename "$2")"; exit 0; fi; if [ "$1" = -n ] || [ "$1" = -u ]; then exit 0; fi; exit 0`);
  const own = layout === "old" ? "circlechat" : "recursica-stack";
  const cc = tenant ? path.join(home, "tenants", tenant, layout === "old" ? "circlechat" : "stack") : path.join(home, own);
  fs.mkdirSync(cc, { recursive: true });
  fs.writeFileSync(path.join(cc, "site.json"), JSON.stringify(site));
  // RECURSICA_RUNS_DIR: an empty folder of live-run markers, so a live run on the computer that runs
  // the tests never stops a setup here. KEV_CODE_ROOT: a Kev engine's copy of the Kev code goes in
  // the sandbox, never in /opt.
  const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, RECURSICA_RUNS_DIR: path.join(home, "runs"), KEV_CODE_ROOT: path.join(home, "opt-kev"), ...(tenant ? { TENANT: tenant } : {}) };
  // On a Mac, the kit's Ollama server runs its own pinned release (kit/ollama-mac.sh). The release is
  // already in a temp folder, with its .sha256, so nothing is downloaded, and the server's account
  // already exists. curl's stand-in answers the cloud check, and sends every other request to the
  // real curl.
  if (system === "Darwin") {
    const release = path.join(home, "opt-ollama", OLLAMA_MAC_RELEASE.version);
    fs.mkdirSync(release, { recursive: true });
    fs.writeFileSync(path.join(release, ".sha256"), `${OLLAMA_MAC_RELEASE.sha256}\n`);
    Object.assign(env, { OLLAMA_MAC_ROOT: path.dirname(release), OLLAMA_MAC_STATE: path.join(home, "ollama-state"), OLLAMA_OLD_MODELS: path.join(home, ".ollama", "models") });
    stub("id", `[ "$1 $2" = "-u _recursicaollama" ] && { echo 450; exit 0; }; PATH=/usr/bin:/bin exec id "$@"`);
    stub("curl", `case "$*" in *${OLLAMA_STATUS_URL}) ${OLLAMA_CLOUD_OFF} ;; esac; PATH=/usr/bin:/bin exec curl "$@"`);
  }
  // The cluster's own site.json, which a client or demo stack's computers are checked against.
  if (tenant) { fs.mkdirSync(path.join(home, own), { recursive: true }); fs.writeFileSync(path.join(home, own, "site.json"), JSON.stringify(example)); }
  const run = (script, ...args) => spawnSync("bash", [path.join(here, script), ...args], { env, encoding: "utf8", cwd: home });
  const dotenv = () => Object.fromEntries(fs.readFileSync(path.join(cc, ".env"), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  return { home, cc, env, run, dotenv, stub, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : ""), units };
}

// The site with no Kev engine, for a test of setup-node.sh about something else: a Kev engine's
// setup builds a copy of the Kev code and checks model files (the Kev engine tests below).
function noKev(site) {
  const s = structuredClone(site);
  for (const n of s.nodes) if (n.services) n.services = n.services.filter((v) => !/^kev-engine(-|$)/.test(v.name));
  return s;
}

test("setup-host --secrets-only starts the gateway on the gateway's own network, and writes no CircleChat setting", () => {
  const s = sandbox(example);
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const e = s.dotenv();
  for (const k of ["COMPOSE_FILE", "COMPOSE_PROJECT_NAME", "PUBLIC_BASE_URL", "CC_API_BASE", "CC_AGENT_NETWORK", "CC_AGENT_MCP_SERVERS", "CC_HERMES_IMAGE", "SESSION_SECRET", "APPROVE_RISK_AT", "HERMES_HOMES_DIR"]) assert.equal(e[k], undefined, k);
  assert.match(e.JOBD_TOKEN, /^[0-9a-f]{48}$/);
  for (const f of ["compose.egress.yml", "compose.privacy.yml", "compose.images.yml", "compose.workspace.yml", "compose.cloud-approvals.yml", "hermes-homes", "notify-state"]) assert.equal(fs.existsSync(path.join(s.cc, f)), false, f);
  // The gateway: LiteLLM alone on the gateway's network, with the keys from the secrets file and no
  // environment file; the router in front, on the same network, reachable over Tailscale for port
  // jobs on other computers.
  const calls = s.calls();
  // The setup looks for CircleChat 1.x's networks, and uses none.
  const changes = calls.split("\n").filter((l) => !l.startsWith("docker network inspect ")).join("\n");
  assert.doesNotMatch(changes, /docker compose|psql|cc-slack-notify|cc-cloud-requests|docker run -d --name cc-egress |circlechat_/);
  const litellm = calls.split("\n").find((l) => l.startsWith("docker run -d --name cc-litellm "));
  assert.match(litellm, /--network gateway-models /);
  assert.match(litellm, /-v .*\/model-keys\.env:\/run\/secrets\/model-keys\.env:ro/);
  assert.match(litellm, /--entrypoint python ghcr\.io\/berriai\/litellm:main-stable@sha256:0123abcd \/kit\/start-litellm\.py/);
  // LiteLLM runs the stack's copy of start-litellm.py, which Colima's VM sees on a Mac.
  assert.ok(litellm.includes(` -v ${s.cc}/litellm-app/start-litellm.py:/kit/start-litellm.py:ro `), litellm);
  assert.equal(fs.readFileSync(path.join(s.cc, "litellm-app/start-litellm.py"), "utf8"), fs.readFileSync(path.join(here, "gateway/start-litellm.py"), "utf8"));
  assert.doesNotMatch(litellm, /--env-file|-p /, "LiteLLM gets no environment file and publishes no port");
  // LiteLLM reaches the model servers directly, not through the outgoing filter.
  assert.match(litellm, /--add-host host\.docker\.internal:host-gateway /);
  assert.doesNotMatch(litellm, /_PROXY=|_proxy=/, "LiteLLM does not use the outgoing filter");
  assert.match(calls, /docker network create gateway-models\n/, "the gateway's network has a route out");
  const router = calls.split("\n").find((l) => l.startsWith("docker create --name cc-gateway "));
  // With the filter on, only the port for port jobs is published, on the Tailscale address.
  assert.match(router, /--network gateway-models -p 100\.64\.0\.1:4000:4001 -v /);
  assert.match(router, /LITELLM_URL=http:\/\/cc-litellm:4000/);
  assert.doesNotMatch(router, /--env-file|ANTHROPIC|DATABASE_URL|postgres:\/\//);
  // The router reaches the RecursicaChat server's gateway listener on the computer's 127.0.0.1, as LiteLLM reaches Ollama.
  assert.match(router, /--add-host host\.docker\.internal:host-gateway /);
  assert.doesNotMatch(calls, /docker network connect/, "the router needs no second network, and no port jobs' network exists here");
  assert.ok(fs.existsSync(path.join(s.cc, "gateway-app/router.mjs")));
  assert.equal(fs.existsSync(path.join(s.units, "db.url")), false, "no database role");
  assert.equal(e.LITELLM_MASTER_KEY, undefined, "no agent gets a master key");
  const lock = JSON.parse(fs.readFileSync(path.join(s.cc, "images.lock"), "utf8"));
  assert.equal(lock["ghcr.io/berriai/litellm:main-stable"].ref, "ghcr.io/berriai/litellm:main-stable@sha256:0123abcd");
  assert.equal(lock["nousresearch/hermes-agent:latest"], undefined, "no Hermes image");
});

// On a Mac, Docker runs in Colima's VM, which sees the owner's home folder but not the kit's folder
// in /opt. Docker makes an empty folder in the VM for a file mounted from the kit's folder, and
// the container's program fails. So each container mounts a copy in the stack, never the kit's file.
test("no container the setups start mounts a file from the kit's folder, and LiteLLM's script is copied before LiteLLM starts", () => {
  for (const script of ["setup-host.sh", "setup-node.sh"]) {
    const lines = fs.readFileSync(path.join(here, script), "utf8").replace(/\\\n/g, " ").split("\n");
    const runs = lines.filter((l) => /\b(docker|dk) (run|create)\b/.test(l));
    assert.ok(runs.length, `${script} starts a container`);
    for (const line of runs) {
      for (const m of line.matchAll(/(?:-v|--volume)[ =]"?([^"\s:]+)/g)) {
        assert.doesNotMatch(m[1], /^\$\{?(HERE|KIT|KIT_RUN)\b/, `${script}: ${line.trim()}`);
      }
    }
  }
  const text = fs.readFileSync(path.join(here, "setup-host.sh"), "utf8");
  const cp = text.indexOf('as_owner cp "$HERE/gateway/start-litellm.py" "$CC_DIR/litellm-app/"'), run = text.indexOf('docker run -d --name "cc-litellm$SUFFIX"');
  assert.ok(cp > 0 && run > cp, "the copy comes before LiteLLM starts");
});

test("a computer set up while CircleChat 1.x ran keeps the gateway on 1.x's networks, in every mode", () => {
  for (const mode of ["--secrets-only", "--upgrade"]) {
    const s = sandbox(example, { layout: "old", networks: ["circlechat_default", "circlechat_models", "circlechat_agents"] });
    const r = s.run("setup-host.sh", mode);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(s.cc, path.join(s.home, "circlechat"));
    assert.ok(fs.existsSync(path.join(s.cc, "kit-out/gateway.json")), `${mode}: the old folder holds the rendered files`);
    const calls = s.calls();
    assert.match(calls.split("\n").find((l) => l.startsWith("docker run -d --name cc-litellm ")), /--network circlechat_models /, mode);
    assert.match(calls.split("\n").find((l) => l.startsWith("docker create --name cc-gateway ")), /--network circlechat_default /, mode);
    assert.match(calls, /docker create --name cc-gateway (.*\n)*docker network connect circlechat_models cc-gateway\n(.*\n)*docker start cc-gateway\n/, mode);
    const changes = calls.split("\n").filter((l) => !l.startsWith("docker network inspect ")).join("\n");
    assert.doesNotMatch(changes, /docker network (create|rm)|circlechat_agents|gateway-models/, `${mode}: no network moves or is made`);
    assert.match(r.stdout, /The gateway keeps CircleChat 1\.x's networks circlechat_default and circlechat_models\. To move it, run circlechat\/migrate-off-1x\.sh\./);
  }
});

test("once the kit's own network exists, the gateway uses it, though 1.x's networks are still there", () => {
  const s = sandbox(example, { networks: ["gateway-models", "circlechat_default", "circlechat_models"] });
  assert.equal(s.run("setup-host.sh", "--secrets-only").status, 0);
  const calls = s.calls();
  assert.match(calls.split("\n").find((l) => l.startsWith("docker create --name cc-gateway ")), /--network gateway-models /);
  assert.doesNotMatch(calls, /circlechat_|docker network create/);
});

test("with the filter on, the router joins the port jobs' network on this computer as cc-gateway, before it starts", () => {
  const s = sandbox(example, { networks: ["jobs-egress"] });
  assert.equal(s.run("setup-host.sh", "--upgrade").status, 0);
  assert.match(s.calls(), /docker create --name cc-gateway (.*\n)*docker network connect --alias cc-gateway jobs-egress cc-gateway\n(.*\n)*docker start cc-gateway\n/);
  const off = structuredClone(example);
  off.egress = { ...(off.egress ?? {}), enabled: false };
  const t = sandbox(off, { networks: ["jobs-egress"] });
  assert.equal(t.run("setup-host.sh", "--upgrade").status, 0);
  assert.doesNotMatch(t.calls(), /jobs-egress/);
});

test("on a Mac, setup-host gives the gateway's secrets file and state folder to the owner, and on Linux leaves both to root", () => {
  const me = os.userInfo().username;
  for (const [system, owned] of [["Darwin", true], ["Linux", false]]) {
    const s = sandbox(example, { system });
    const r = s.run("setup-host.sh", "--secrets-only");
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const calls = s.calls().split("\n");
    const gw = path.join(s.cc, "gateway-state");
    assert.equal(calls.includes(`sudo /usr/sbin/chown -h -R ${me} ${path.join(s.cc, "model-keys.env")} ${gw}`), owned, system);
    assert.equal(calls.some((l) => /^sudo \S*chown/.test(l)), owned, `${system}: no other chown`);
  }
});

test("setup-host --upgrade recreates the gateway, and starts no CircleChat container and no agents' filter", () => {
  const s = sandbox(example);
  const r = s.run("setup-host.sh", "--upgrade");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Upgrade applied: gateway recreated\./);
  assert.match(s.calls(), /^docker create --name cc-gateway /m);
  assert.doesNotMatch(s.calls(), /docker compose|docker run -d --name cc-egress /);
});

test("a client stack with cloud models runs the masking services and passes them to the gateway", () => {
  const site = structuredClone(example);
  Object.assign(site.site, { tenant: "acme", kind: "client", docker_context: "colima-acme", port: 8180, preview_port: 5273, gateway_port: 4100 });
  site.site.cloud_models = { allowed: true, granted_by: "Person A, acme.com", granted_on: "2026-10-20", payer: "client-byok" };
  delete site.data; delete site.porter;
  const s = sandbox(site, { tenant: "acme" });
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.cc, path.join(s.home, "tenants/acme/stack"));
  const calls = s.calls();
  for (const svc of ["presidio-analyzer", "presidio-anonymizer"]) {
    assert.match(calls, new RegExp(`^docker run -d --name cc-${svc}-acme --restart unless-stopped --network gateway-models-acme --network-alias ${svc} mcr\\.microsoft\\.com/${svc}:latest@sha256:0123abcd$`, "m"));
  }
  assert.match(calls, /docker run -d --name cc-litellm-acme .*--network gateway-models-acme .*PRESIDIO_ANALYZER_API_BASE=http:\/\/presidio-analyzer:3000/);
  assert.equal(fs.existsSync(path.join(s.cc, "compose.privacy.yml")), false);
});

// A sealed stack (site.sealed): its gateway runs under its own account, in its own VM
// (gateway/install-sealed.sh), so setup-host.sh starts none in the owner's Docker context.
const sealedStack = () => {
  const site = structuredClone(example);
  Object.assign(site.site, { tenant: "acme", kind: "client", docker_context: "colima-acme", port: 8180, preview_port: 5273, gateway_port: 4100, gateway_local_port: 4110, sealed: true });
  site.site.cloud_models = { allowed: false };
  delete site.data; delete site.porter; delete site.model_keys;
  return site;
};

test("setup-host starts no gateway for a sealed stack, keeps no gateway file in the stack's folder, and names the installer", () => {
  for (const mode of ["--secrets-only", "--upgrade"]) {
    const s = sandbox(sealedStack(), { tenant: "acme" });
    const r = s.run("setup-host.sh", mode);
    assert.equal(r.status, 0, `${mode}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /Sealed stack: the gateway runs under its own account and is installed with: sudo SITE=\S+\/tenants\/acme\/stack\/site\.json \S+\/gateway\/install-sealed\.sh\. This setup starts no gateway\./, mode);
    assert.match(r.stdout, /\(stack: acme\): no gateway here \(sealed stack\)\./, mode);
    const calls = s.calls();
    assert.doesNotMatch(calls, /cc-litellm|cc-gateway|cc-presidio|docker network create|gateway-models/, `${mode}: nothing of the gateway in the owner's Docker`);
    assert.doesNotMatch(calls, /gateway-state|model-keys\.env|chown/, `${mode}: no gateway file in the stack's folder`);
    for (const f of ["gateway-state", "gateway-app", "litellm-app", "gateway-logs", "model-keys.env"]) assert.equal(fs.existsSync(path.join(s.cc, f)), false, `${mode}: ${f}`);
    // The kit's render still runs, so a broken site.json stops here as for any stack.
    assert.ok(fs.existsSync(path.join(s.cc, "kit-out", "tenant.env")), mode);
  }
});

// A demo stack with site.gateway_local_port and a server of its own: its gateway runs under its own
// account, in its own VM (gateway/install-tenant.sh), so setup-host.sh starts none in the owner's
// Docker context, as for a sealed stack.
const tenantStack = () => {
  const site = sealedStack();
  delete site.site.sealed;
  delete site.site.cloud_models;
  site.site.kind = "demo";
  site.recursicachat = { instance: "acme", backups: false, url: "http://127.0.0.1:3200", gateway_listener_port: 3201 };
  return site;
};

test("setup-host starts no gateway for a demo stack with site.gateway_local_port, keeps no gateway file in the stack's folder, and names install-tenant.sh", () => {
  for (const mode of ["--secrets-only", "--upgrade"]) {
    const s = sandbox(tenantStack(), { tenant: "acme" });
    const r = s.run("setup-host.sh", mode);
    assert.equal(r.status, 0, `${mode}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /Stack with site\.gateway_local_port: the gateway runs under its own account and is installed with: sudo SITE=\S+\/tenants\/acme\/stack\/site\.json \S+\/gateway\/install-tenant\.sh\. This setup starts no gateway\./, mode);
    assert.match(r.stdout, /\(stack: acme\): no gateway here \(its own account's, gateway\/install-tenant\.sh\)\./, mode);
    const calls = s.calls();
    assert.doesNotMatch(calls, /cc-litellm|cc-gateway|cc-presidio|docker network create|gateway-models/, `${mode}: nothing of the gateway in the owner's Docker`);
    assert.doesNotMatch(calls, /gateway-state|model-keys\.env|chown/, `${mode}: no gateway file in the stack's folder`);
    for (const f of ["gateway-state", "gateway-app", "gateway-logs", "model-keys.env"]) assert.equal(fs.existsSync(path.join(s.cc, f)), false, `${mode}: ${f}`);
    const env = fs.readFileSync(path.join(s.cc, "kit-out", "tenant.env"), "utf8");
    assert.match(env, /^SEALED=off$/m, mode);
    assert.match(env, /^OWN_GATEWAY=on$/m, mode);
    assert.match(env, /^GATEWAY_STATE=\/opt\/gateway-acme\/home\/state$/m, mode);
  }
});

test("setup-host passes a client or demo stack's own gateway state folder to the RecursicaChat steps, and nothing new for any other stack", () => {
  const text = fs.readFileSync(path.join(here, "setup-host.sh"), "utf8");
  assert.match(text, /if \[ "\$\{OWN_GATEWAY:-off\}" = on \]; then\n  GW_STATE="\$GATEWAY_STATE"\n  OWN_GATEWAY_ENVS=" GW_STATE=\$GW_STATE"\nfi/);
  assert.match(text, /^ENVS=".*OWNER_HOME=\$OWNER_HOME\$OWN_GATEWAY_ENVS"$/m);
  assert.match(text, /CC_DIR="\$CC_DIR" SITE="\$SITE" GW_STATE="\$GW_STATE" "\$HERE\/rc-sync\.sh"/);
  assert.match(text, /GW_STATE="\$GW_STATE" KIT_NODE="\$ROOT_NODE" \/bin\/bash "\$KIT_RUN_SH" \/bin\/bash circlechat\/rc-service\.sh/);
  // Any other stack keeps the state folder in the stack's folder, as before.
  assert.match(text, /^GW_STATE="\$CC_DIR\/gateway-state"$/m);
});

test("setup-host moves an old ANTHROPIC_API_KEY out of .env, and stops on another cloud key there", () => {
  const s = sandbox(example);
  fs.writeFileSync(path.join(s.cc, ".env"), "ANTHROPIC_API_KEY=sk-ant-old\n");
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.dotenv().ANTHROPIC_API_KEY, undefined);
  assert.match(r.stdout, /Moved ANTHROPIC_API_KEY from \.env to the gateway's secrets file/);
  fs.appendFileSync(path.join(s.cc, ".env"), "XAI_API_KEY=xai-abc\n");
  const again = s.run("setup-host.sh", "--secrets-only");
  assert.notEqual(again.status, 0);
  assert.match(again.stdout, /XAI_API_KEY is in .*\.env, which holds no cloud key/);
});

// A service's live model run, which a restart would cut short (kit/live-runs.mjs). The marker names
// this test's own process, which runs.
test("setup-host restarts nothing while a model run is live, names the run and the override, and goes on with the override", () => {
  const s = sandbox(example);
  const runs = path.join(s.home, "runs");
  fs.mkdirSync(runs);
  fs.writeFileSync(path.join(runs, "example-review.live"), JSON.stringify({ service: "example-review", pid: process.pid, startedAt: "2026-11-28T20:00:00Z", what: "a review of one screen", host: os.hostname() }));
  for (const mode of ["--secrets-only", "--upgrade"]) {
    const r = s.run("setup-host.sh", mode);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /^A model run is live, so setup-host\.sh restarts nothing:$/m);
    assert.match(r.stderr, /^ {2}- example-review: a review of one screen, since 2026-11-28T20:00:00\.000Z \(pid \d+ on /m);
    assert.match(r.stderr, /RECURSICA_IGNORE_LIVE_RUNS=1/);
    assert.doesNotMatch(s.calls(), /^docker (rm|run|create|start)/m, `${mode}: no container stopped or started`);
  }
  const r = spawnSync("bash", [path.join(here, "setup-host.sh"), "--secrets-only"], { env: { ...s.env, RECURSICA_RUNS_DIR: runs, RECURSICA_IGNORE_LIVE_RUNS: "1" }, encoding: "utf8", cwd: s.home });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /^RECURSICA_IGNORE_LIVE_RUNS=1: setup-host\.sh goes on, though a model run is live:$/m);
  assert.match(s.calls(), /^docker run -d --name cc-litellm /m, "the gateway restarts with the override");
});

test("setup-node restarts nothing while a model run is live, and goes on with the override", () => {
  const s = sandbox(noKev(example), { system: "Linux" });
  fs.writeFileSync(path.join(s.home, ".recursica-node.env"), "JOBD_TOKEN=t\n");
  const runs = path.join(s.home, "runs");
  fs.mkdirSync(runs);
  fs.writeFileSync(path.join(runs, "example-review.live"), JSON.stringify({ service: "example-review", pid: process.pid, startedAt: "2026-11-28T20:00:00Z", what: "a review of one screen", host: os.hostname() }));
  const run = (extra = {}) => spawnSync("bash", [path.join(here, "setup-node.sh"), "machine-1"], { env: { ...s.env, SYSTEMD_UNIT_DIR: s.units, RECURSICA_RUNS_DIR: runs, RECURSICA_IGNORE_LIVE_RUNS: "", ...extra }, encoding: "utf8", cwd: s.home });
  const r = run();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^A model run is live, so setup-node\.sh restarts nothing:$/m);
  assert.match(r.stderr, /^ {2}- example-review: a review of one screen, since 2026-11-28T20:00:00\.000Z \(pid \d+ on /m);
  assert.match(r.stderr, /RECURSICA_IGNORE_LIVE_RUNS=1/);
  assert.doesNotMatch(s.calls(), /^(docker|sudo) /m, "no container or service changed");
  assert.deepEqual(fs.readdirSync(s.units), [], "no unit written");
  const go = run({ RECURSICA_IGNORE_LIVE_RUNS: "1" });
  assert.equal(go.status, 0, go.stdout + go.stderr);
  assert.match(go.stderr, /^RECURSICA_IGNORE_LIVE_RUNS=1: setup-node\.sh goes on, though a model run is live:$/m);
  assert.ok(fs.existsSync(path.join(s.units, "jobd.service")), "jobd installs with the override");
});

test("setup-host stops when TENANT and site.tenant disagree", () => {
  const s = sandbox(example);
  fs.mkdirSync(path.join(s.home, "tenants/acme/stack"), { recursive: true });
  fs.copyFileSync(path.join(s.cc, "site.json"), path.join(s.home, "tenants/acme/stack/site.json"));
  const r = spawnSync("bash", [path.join(here, "setup-host.sh"), "--secrets-only"], { env: { ...s.env, TENANT: "acme" }, encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /TENANT=acme but .* has site.tenant <none>/);
});

test("setup-node gives a client stack its own job runner, filter, job folder and secrets file", () => {
  const site = noKev(example);
  Object.assign(site.site, { tenant: "acme", kind: "client", docker_context: "colima-acme" });
  site.site.cloud_models = { allowed: true, granted_by: "Person A", granted_on: "2026-10-20", payer: "client-byok" };
  delete site.data;
  // machine-1 is a Linux node, so the test runs as Linux on every computer.
  const s = sandbox(site, { tenant: "acme", system: "Linux" });
  fs.writeFileSync(path.join(s.home, "tenants/acme/node.env"), "JOBD_TOKEN=t\n");
  const node = site.nodes.find((n) => n.jobs).name;
  const r = s.run("setup-node.sh", node);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const unit = fs.readFileSync(path.join(s.units, "jobd-acme.service"), "utf8");
  assert.match(unit, /JOBD_NETWORK=jobs-egress-acme JOBD_PROXY=http:\/\/egress:3128/);
  assert.match(unit, new RegExp(`JOBD_DIR=${s.home}/tenants/acme/jobs`));
  assert.match(unit, /tenants\/acme\/node\.env/);
  assert.match(unit, /DOCKER_CONTEXT=colima-acme/);
  assert.match(s.calls(), /docker run -d --name cc-jobs-egress-acme /);
  assert.match(unit, node === "machine-1" ? /JOBD_GATEWAY_URL=http:\/\/cc-gateway:4000 / : /JOBD_GATEWAY_URL=http:\/\/100\.64\.0\.1:4000 /);
});

test("setup-node refuses a cloud key in the job runner's secrets file", () => {
  const s = sandbox(noKev(example), { system: "Linux" });
  fs.writeFileSync(path.join(s.home, ".recursica-node.env"), "JOBD_TOKEN=t\nANTHROPIC_API_KEY=k\n");
  const r = s.run("setup-node.sh", "machine-1");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /holds a cloud key. Port jobs reach cloud models only through the gateway/);
});

test("a demo stack on one computer leaves out the models that don't fit, and stops on a Docker VM bigger than its limits", () => {
  const tenantsDir = fs.mkdtempSync(path.join(os.tmpdir(), "tenants-"));
  const site = stackSite(example, { stack: "acme", kind: "demo", computers: "machine-2", limits: { cpus: 4, memory_gb: 24, model_memory_gb: 48 }, cloud: null, tenantsDir });
  const s = sandbox(site, { tenant: "acme" });
  const big = s.run("setup-host.sh", "--secrets-only");
  assert.match(big.stdout, /Left out machine-2\/mlx\/large-mlx: the model needs 40 GB, and machine-2 has 8 GB left of the 48 GB it gives this stack's models\./);
  const tooBig = spawnSync("bash", [path.join(here, "setup-host.sh"), "--secrets-only"], { env: { ...s.env, TENANT: "acme", FAKE_DOCKER_INFO: "8 17179869184" }, encoding: "utf8" });
  assert.notEqual(tooBig.status, 0);
  assert.match(tooBig.stdout, /has 8 cores, and limits.cpus is 4/);
  assert.equal(big.status, 0, big.stdout + big.stderr);
  const gw = JSON.parse(fs.readFileSync(path.join(s.cc, "kit-out", "gateway.json"), "utf8"));
  assert.equal(gw.routes["machine-2/mlx/large-mlx"], undefined, "the gateway never offers the left-out model");
});

test("a stack's job runner on its one computer gets its own port and the computer's limits", () => {
  const tenantsDir = fs.mkdtempSync(path.join(os.tmpdir(), "tenants-"));
  const site = stackSite(example, { stack: "acme", kind: "demo", computers: "machine-1", limits: { cpus: 2, memory_gb: 8, model_memory_gb: 12 }, cloud: null, tenantsDir });
  const s = sandbox(site, { tenant: "acme", system: "Linux" });
  fs.writeFileSync(path.join(s.home, "tenants/acme/node.env"), "JOBD_TOKEN=t\n");
  const r = s.run("setup-node.sh", "machine-1");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const unit = fs.readFileSync(path.join(s.units, "jobd-acme.service"), "utf8");
  assert.match(unit, /JOBD_PORT=7410 JOBD_SLOTS=1 JOBD_MEMORY_GB=8 JOBD_CPUS=2 /);
  assert.ok(!fs.existsSync(path.join(s.units, "kev-engine.service")), "the cluster's own stack starts the shared Kev's model");
  const other = s.run("setup-node.sh", "machine-2");
  assert.notEqual(other.status, 0);
  assert.match(other.stdout, /No node "machine-2" .* lists only the computers picked for the stack/);
});

// A Kev engine's world: machine-1 with a Kev engine and one other service, a stand-in for git that
// clones an empty checkout, a stand-in for uv that writes a stand-in Python into the venv, and a
// stand-in Python whose download copies the model files into the cache. A sudo that runs each
// command but chown, a stand-in for systemctl and a sandbox folder for the units. The copy belongs
// to the account that runs the tests (KEV_CODE_OWNER), since a test can't give a file to root.
const KEV_COMMIT = "c".repeat(40), KEV_REV = "1".repeat(40), KEV_BASE_REV = "2".repeat(40);
const KEV_MODEL = `example/kev-small@${KEV_REV}`, KEV_BASE = `example/base@${KEV_BASE_REV}`;
const KEV_FILES = [[KEV_MODEL, "head.pt", "head"], [KEV_MODEL, "adapter_model.safetensors", "adapter"], [KEV_BASE, "model.safetensors", "base"]];
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");
const esc = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
// Model files as huggingface_hub writes them: snapshots/<revision>/<file>, a link into blobs/.
const snapshot = (hub, ref, file) => path.join(hub, `models--${ref.split("@")[0].replace("/", "--")}`, "snapshots", ref.split("@")[1], file);
function hubFiles(hub, files) {
  for (const [ref, file, text] of files) {
    const blob = path.join(hub, `models--${ref.split("@")[0].replace("/", "--")}`, "blobs", sha256(text));
    fs.mkdirSync(path.dirname(blob), { recursive: true });
    fs.writeFileSync(blob, text);
    const link = snapshot(hub, ref, file);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(path.relative(path.dirname(link), blob), link);
  }
}
function kevWorld() {
  const site = structuredClone(example);
  const m1 = site.nodes.find((n) => n.name === "machine-1");
  delete m1.jobs;
  const s = sandbox(site, { system: "Linux" });
  const kev = m1.services.find((v) => v.name === "kev-engine");
  kev.kev = { code: { repo: "https://github.com/example/kev", commit: KEV_COMMIT }, model: KEV_MODEL, weights: {} };
  for (const [ref, file, text] of KEV_FILES) (kev.kev.weights[ref] ??= {})[file] = sha256(text);
  m1.services.push({ name: "example-helper", command: "sleep 600", dir: s.home });
  const writeSite = () => fs.writeFileSync(path.join(s.cc, "site.json"), JSON.stringify(site));
  writeSite();
  const root = path.join(s.home, "opt-kev"), copy = path.join(root, KEV_COMMIT), hub = path.join(s.home, ".cache/huggingface/hub");
  const log = path.join(s.home, "calls.log"), fill = path.join(s.home, "fill"), python = path.join(s.home, "fake-python");
  hubFiles(fill, KEV_FILES);
  fs.writeFileSync(python, `#!/usr/bin/env bash
echo "python $* HF_HOME=$HF_HOME HF_HUB_CACHE=$HF_HUB_CACHE HF_HUB_OFFLINE=\${HF_HUB_OFFLINE:-} TRANSFORMERS_OFFLINE=\${TRANSFORMERS_OFFLINE:-}" >> "${log}"
case "$3" in
  fill) mkdir -p "$HF_HUB_CACHE" && cp -R "\${FAKE_FILL:-${fill}}"/. "$HF_HUB_CACHE"/ ;;
  offline) exit "\${FAKE_OFFLINE:-0}" ;;
esac
`, { mode: 0o755 });
  s.stub("sudo", `[ "$1" = chown ] && exit 0; exec "$@"`);
  s.stub("systemctl", `[ "$1" != is-active ] || exit "\${FAKE_ACTIVE:-0}"`);
  s.stub("git", `d=.
while [ $# -gt 0 ]; do case "$1" in -C) d="$2"; shift 2 ;; -c) shift 2 ;; --no-optional-locks) shift ;; *) break ;; esac; done
case "$1" in
  clone) t="\${*: -1}"; mkdir -p "$t/.git"; [ -n "\${FAKE_NO_LOCK:-}" ] || echo lock > "$t/uv.lock" ;;
  checkout) echo "\${*: -1}" > "$d/.git/fake-head" ;;
  rev-parse) cat "$d/.git/fake-head" 2>/dev/null ;;
  status) cat "$d/.git/fake-status" 2>/dev/null ;;
esac
exit 0`);
  s.stub("uv", `echo "uv-env $PWD $UV_PROJECT_ENVIRONMENT $UV_PYTHON_INSTALL_DIR $UV_PYTHON_PREFERENCE $UV_LINK_MODE $UV_COMPILE_BYTECODE" >> "${log}"
mkdir -p "$UV_PROJECT_ENVIRONMENT/bin" && cp "${python}" "$UV_PROJECT_ENVIRONMENT/bin/python"`);
  fs.writeFileSync(path.join(s.home, ".recursica-node.env"), "KEV_API_KEY=first\n");
  const run = (extra = {}) => {
    const before = s.calls().length;
    const r = spawnSync("bash", ["-c", 'umask 022 && exec bash "$0" machine-1', path.join(here, "setup-node.sh")], {
      env: { ...s.env, SYSTEMD_UNIT_DIR: s.units, KEV_CODE_ROOT: root, KEV_CODE_OWNER: os.userInfo().username, ...extra },
      encoding: "utf8", cwd: s.home,
    });
    return { status: r.status, out: r.stdout + r.stderr, calls: s.calls().slice(before) };
  };
  return { s, kev, writeSite, run, copy, hub, unit: path.join(s.units, "kev-engine.service"), helper: path.join(s.units, "example-helper.service") };
}

test("setup-node builds a Kev engine's own copy of the Kev code, fills and checks the model files, and runs the engine offline from the copy", () => {
  const w = kevWorld();
  let r = w.run();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`^kev-engine: building a copy of the Kev code at ${KEV_COMMIT} in ${esc(w.copy)}\\.$`, "m"));
  // The build, in order: a fresh folder, the checkout at the commit, the lock's packages, then root takes the copy.
  const lines = r.calls.split("\n");
  let last = -1;
  for (const re of [
    new RegExp(`^sudo rm -rf ${esc(w.copy)}$`),
    new RegExp(`^git clone --quiet https://github\\.com/example/kev ${esc(w.copy)}/src$`),
    new RegExp(`^git -C ${esc(w.copy)}/src -c advice\\.detachedHead=false checkout --quiet --detach ${KEV_COMMIT}$`),
    /^uv sync --frozen --extra serve$/,
    new RegExp(`^sudo chown -R -h root:root ${esc(w.copy)}$`),
    new RegExp(`^sudo chmod -R go-w ${esc(w.copy)}$`),
    new RegExp(`^python -I \\S+/kit/kev-hub\\.py fill ${KEV_MODEL} ${KEV_BASE} HF_HOME=${esc(w.s.home)}/\\.cache/huggingface HF_HUB_CACHE=${esc(w.hub)} HF_HUB_OFFLINE= `),
    new RegExp(`^python -I \\S+/kit/kev-hub\\.py offline ${KEV_MODEL} ${KEV_BASE} HF_HOME=\\S+ HF_HUB_CACHE=${esc(w.hub)} HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1$`),
    /^systemctl restart kev-engine\.service$/,
  ]) {
    const i = lines.findIndex((l, k) => k > last && re.test(l));
    assert.ok(i > last, `${re} after line ${last}:\n${r.calls}`);
    last = i;
  }
  // uv builds the venv at its final path, with uv's own Python in the copy and no links into uv's cache.
  assert.match(r.calls, new RegExp(`^uv-env ${esc(w.copy)}/src ${esc(w.copy)}/venv ${esc(w.copy)}/python only-managed copy 1$`, "m"));
  const unit = fs.readFileSync(w.unit, "utf8");
  assert.match(unit, new RegExp(`^WorkingDirectory=${esc(w.copy)}/src$`, "m"));
  assert.match(unit, new RegExp(`^ExecStart=/bin/bash -lc 'set -a; \\. "${esc(w.s.home)}/\\.recursica-node\\.env"; set \\+a; KEV_FUSED="0" KEV_CUDA_GRAPHS="0" HF_HOME="${esc(w.s.home)}/\\.cache/huggingface" HF_HUB_CACHE="${esc(w.hub)}" HF_HUB_OFFLINE="1" TRANSFORMERS_OFFLINE="1" ${esc(w.copy)}/venv/bin/python -m kev\\.serve --run ${KEV_MODEL} --port 8009 --host 0\\.0\\.0\\.0'$`, "m"));
  assert.doesNotMatch(unit, /\buv\b/, "no uv at run time");
  assert.ok(fs.existsSync(w.helper));

  // A good copy and a full cache: nothing is built or downloaded, and the engine keeps running.
  r = w.run();
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.calls, /^(git clone|uv |sudo rm|sudo chown)/m, "a good copy is left alone");
  assert.doesNotMatch(r.calls, /kev-hub\.py fill/, "a full cache downloads nothing");
  assert.match(r.calls, /kev-hub\.py offline/);
  assert.match(r.out, /kev-engine is running and unchanged/);

  // A changed checkout, or a folder others may write, is built again.
  for (const change of [() => fs.writeFileSync(path.join(w.copy, "src/.git/fake-status"), " M kev/serve.py\n"), () => fs.chmodSync(path.join(w.copy, "src"), 0o777)]) {
    change();
    r = w.run();
    assert.equal(r.status, 0, r.out);
    assert.match(r.calls, new RegExp(`^sudo rm -rf ${esc(w.copy)}$(.*\\n)*git clone `, "m"));
  }
  // A Kev repo with no uv.lock builds nothing.
  fs.writeFileSync(path.join(w.copy, "src/.git/fake-status"), "?? x\n");
  r = w.run({ FAKE_NO_LOCK: "1" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /The Kev code at c{40} has no uv\.lock, so the packages can't be pinned\./);
  assert.match(r.out, /^kev-engine: the copy in .* failed to build\. The unit of kev-engine stays as it was\.$/m);
});

test("setup-node refuses a Kev engine whose model files are missing or differ from site.json, and installs the other services", () => {
  const w = kevWorld();
  assert.equal(w.run().status, 0);
  const first = fs.readFileSync(w.unit, "utf8");
  // A change to the unit, which a refused engine never gets, even when the engine doesn't run.
  w.kev.args = "--port 8009 --host 127.0.0.1";
  w.writeSite();
  fs.writeFileSync(fs.realpathSync(snapshot(w.hub, KEV_BASE, "model.safetensors")), "changed");
  let r = w.run({ FAKE_ACTIVE: "3" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, new RegExp(`^kev-engine: mismatch ${KEV_BASE} model\\.safetensors: expected ${sha256("base")}, found ${sha256("changed")}$`, "m"));
  assert.match(r.out, /^kev-engine: refused: the model files above are missing or differ from the SHA-256 in site\.json\. The unit of kev-engine stays as it was\.$/m);
  assert.match(r.out, /^Refused: kev-engine on machine-1\. The lines above say why\. The other services are installed\.$/m);
  assert.doesNotMatch(r.calls, /kev-hub\.py fill/, "a wrong file is never downloaded again");
  assert.doesNotMatch(r.calls, /kev-engine\.service/);
  assert.equal(fs.readFileSync(w.unit, "utf8"), first);
  assert.match(r.calls, /example-helper\.service/, "the other services still install");

  // A missing file that the download doesn't bring.
  fs.writeFileSync(fs.realpathSync(snapshot(w.hub, KEV_BASE, "model.safetensors")), "base");
  const head = snapshot(w.hub, KEV_MODEL, "head.pt"), headBlob = fs.readlinkSync(head);
  fs.rmSync(head);
  r = w.run({ FAKE_ACTIVE: "3", FAKE_FILL: fs.mkdtempSync(path.join(os.tmpdir(), "empty-")) });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^kev-engine: downloading the missing model files into .*\/\.cache\/huggingface\/hub\.$/m);
  assert.match(r.out, new RegExp(`^kev-engine: missing  ${KEV_MODEL} head\\.pt: expected ${sha256("head")}, found missing$`, "m"));
  assert.equal(fs.readFileSync(w.unit, "utf8"), first);

  // Models that don't resolve from the cache with HF_HUB_OFFLINE=1.
  fs.symlinkSync(headBlob, head);
  r = w.run({ FAKE_ACTIVE: "3", FAKE_OFFLINE: "1" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^kev-engine: refused: the models don't resolve from .*\/\.cache\/huggingface\/hub with HF_HUB_OFFLINE=1\. The unit of kev-engine stays as it was\.$/m);
  assert.equal(fs.readFileSync(w.unit, "utf8"), first);

  // Every check passes: the engine that doesn't run gets the new unit.
  r = w.run({ FAKE_ACTIVE: "3" });
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(w.unit, "utf8"), /--host 127\.0\.0\.1'$/m);
});

test("the update job's run builds no copy and downloads no model: the engine waits for a person, and the run passes", () => {
  const w = kevWorld();
  const hold = { KIT_HOLD_NETWORK: "1" };
  let r = w.run(hold);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(`^Held for a person: kev-engine needs a copy of the Kev code at ${KEV_COMMIT} in ${esc(w.copy)}, and the update job builds no copy\\. To build the copy, run: /\\S+/circlechat/setup-node\\.sh machine-1$`, "m"));
  assert.doesNotMatch(r.calls, /^(git |uv |python )/m);
  assert.ok(!fs.existsSync(w.unit));
  assert.ok(fs.existsSync(w.helper), "the other services install");

  // A person builds the copy, and the download brings nothing.
  assert.equal(w.run({ FAKE_FILL: fs.mkdtempSync(path.join(os.tmpdir(), "empty-")) }).status, 1);
  r = w.run(hold);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /^Held for a person: model files of kev-engine are missing from \S+\/\.cache\/huggingface\/hub, and the update job downloads no model\. To download them, run: \/\S+\/circlechat\/setup-node\.sh machine-1$/m);
  assert.doesNotMatch(r.calls, /^(git clone|uv |python \S+ \S+ fill)/m);
  assert.ok(!fs.existsSync(w.unit));

  // A person's run downloads the files and starts the engine.
  r = w.run();
  assert.equal(r.status, 0, r.out);
  assert.match(fs.readFileSync(w.unit, "utf8"), /HF_HUB_OFFLINE="1"/);
});

// A Kev engine never stops on its own (kev_held in setup-node.sh, unit_held in kit/lib.sh).
test("setup-node holds a running Kev engine's restart for a person, records the held change, and restarts the engine only with KIT_RESTART_KEV=1", () => {
  const w = kevWorld();
  const secrets = path.join(w.s.home, ".recursica-node.env");
  const record = path.join(w.s.home, ".recursica-kit/held-restarts/kev-engine");
  const run = (extra = {}) => { const r = w.run(extra); assert.equal(r.status, 0, r.out); return r; };
  const held = /^Held for a person: kev-engine runs, and the unit of kev-engine would change \(the secrets file the engine reads, .*\.recursica-node\.env\)\. setup-node\.sh never stops a Kev engine on its own, so kev-engine keeps running with the old unit\. To restart kev-engine with the change, when the engine is idle, run: KIT_RESTART_KEV=1 \/.*\/circlechat\/setup-node\.sh machine-1$/m;

  // A new engine installs and starts.
  let r = run();
  assert.match(r.calls, /systemctl restart kev-engine\.service/);
  assert.ok(!fs.existsSync(record));
  const first = fs.readFileSync(w.unit, "utf8");

  // A changed secrets file: the engine keeps running with the old unit, by hand and in the update job's run.
  fs.writeFileSync(secrets, "KEV_API_KEY=second\n");
  for (const extra of [{}, { KIT_HOLD_NETWORK: "1" }, { KIT_HOLD_NETWORK: "1", KIT_RESTART_KEV: "1" }]) {
    r = run(extra);
    assert.match(r.out, held, JSON.stringify(extra));
    assert.doesNotMatch(r.out, /second/, "the line holds no secret");
    assert.doesNotMatch(r.calls, /systemctl (restart|daemon-reload)/, JSON.stringify(extra));
    assert.equal(fs.readFileSync(w.unit, "utf8"), first);
    assert.match(fs.readFileSync(record, "utf8"), /^want=[0-9a-f]{16}\nwhat=settings\n$/);
  }

  // A person applies the change: the engine restarts once, and the record clears.
  r = run({ KIT_RESTART_KEV: "1" });
  assert.match(r.calls, /systemctl restart kev-engine\.service/);
  assert.doesNotMatch(r.out, /Held for a person/);
  assert.notEqual(fs.readFileSync(w.unit, "utf8"), first);
  assert.ok(!fs.existsSync(record));
  r = run();
  assert.match(r.out, /kev-engine is running and unchanged/);

  // An engine that doesn't run gets the new command and starts, with no hold.
  w.kev.args += " --log-level info";
  w.writeSite();
  r = run({ FAKE_ACTIVE: "3" });
  assert.doesNotMatch(r.out, /Held for a person/);
  assert.match(r.calls, /systemctl restart kev-engine\.service/);
  assert.match(fs.readFileSync(w.unit, "utf8"), /--log-level info/);
  assert.ok(!fs.existsSync(record));

  // A new commit of the Kev code is a new command: held while the engine runs, and the old copy stays.
  const old = w.copy;
  w.kev.kev.code.commit = "d".repeat(40);
  w.writeSite();
  r = run();
  assert.match(r.out, /^Held for a person: kev-engine runs, and the unit of kev-engine would change \(the command; the unit's other lines\)\./m);
  assert.ok(fs.existsSync(path.join(old, "venv/bin/python")), "the copy of the old commit stays");
  assert.ok(fs.existsSync(path.join(path.dirname(old), "d".repeat(40), "venv/bin/python")));
});

// tailscale serve status --json after the full setup: the app preview on 5173, on 127.0.0.1,
// tailnet only.
const host = example.site.public_host;
const siteServe = (extra = {}) => ({ Web: { [`${host}:5173`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } } }, ...extra });
// A stand-in for tailscale that records each call and answers serve status with the given status.
const tailscaleStub = (s, status = siteServe()) => s.stub("tailscale", `[ "$1 $2" = "serve status" ] && echo '${JSON.stringify(status)}'; exit 0`);
// A full setup, with stand-ins for git, so the run clones nothing, and for the Mac's model and VM
// services, so the run never reaches the computer's own Ollama, Colima or Homebrew.
function fullSetup(s, status) {
  s.stub("git", `[ "$1" = clone ] && mkdir -p "\${@: -1}/.git"; exit 0`);
  for (const t of ["ollama", "colima", "brew"]) s.stub(t, "exit 0");
  tailscaleStub(s, status);
  return s.run("setup-host.sh");
}

// launchd's pid for the kit's Colima service, with the service's own colima start among the pid's
// child processes, so the setup's wait for the VM ends at once (kit/lib.sh colima_service_started).
function colimaServiceRuns(s) {
  s.stub("launchctl", `printf 'system/io.recursica.colima = {\\n\\tpid = 4242\\n}\\n'`);
  s.stub("ps", `echo "4242 /opt/homebrew/bin/colima start -f --profile default"`);
}

// A Mac whose Docker runs in Colima: an office network address, and Tailscale's address. Each
// gateway check gets the answer the test names.
function colimaMac({ site = example, serveStatus = siteServe({ TCP: { 4000: { TCPForward: "127.0.0.1:4001" } } }), jobsAnswer = "401", officeAnswers = false } = {}) {
  const s = sandbox(site, { system: "Darwin", dockerContext: "colima" });
  s.stub("tailscale", `[ "$1 $2" = "serve status" ] && echo '${JSON.stringify(serveStatus)}'; exit 0`);
  s.stub("ifconfig", `printf 'lo0: flags\\n\\tinet 127.0.0.1 netmask 0xff000000\\nen0: flags\\n\\tinet 192.168.1.20 netmask 0xffffff00\\nutun4: flags\\n\\tinet 100.64.0.1 --> 100.64.0.1\\n'`);
  s.stub("curl", `case "$*" in *${OLLAMA_STATUS_URL}) ${OLLAMA_CLOUD_OFF} ;; *127.0.0.1:4001*) printf ${jobsAnswer} ;; *192.168.1.20*) ${officeAnswers ? "printf 401" : "printf 000; exit 7"} ;; *) printf 000; exit 7 ;; esac`);
  s.stub("sleep", "");
  return s;
}

test("on a Mac with Colima, the gateway's port for port jobs is on 127.0.0.1, and tailscale serve gives the port to the tailnet", () => {
  const s = colimaMac();
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = s.calls();
  const router = calls.split("\n").find((l) => l.startsWith("docker create --name cc-gateway "));
  assert.match(router, /--network gateway-models -p 127\.0\.0\.1:4001:4001 -v /);
  assert.doesNotMatch(router, /100\.64\.0\.1/, "Docker publishes nothing on the Tailscale address");
  assert.match(calls, /^tailscale serve --bg --tcp=4000 tcp:\/\/127\.0\.0\.1:4001$/m);
  // A request without a task key is refused, and the office network gets no answer on either port.
  assert.match(calls, /^curl .*http:\/\/127\.0\.0\.1:4001\/health$/m);
  assert.match(calls, /^curl .*http:\/\/192\.168\.1\.20:4000\/health$/m);
  assert.match(calls, /^curl .*http:\/\/192\.168\.1\.20:4001\/health$/m);
  assert.doesNotMatch(calls, /curl .*(127\.0\.0\.1|100\.64\.0\.1):4000/, "only other addresses are checked for the gateway port");
  assert.match(r.stdout, /Gateway for port jobs: Tailscale port 4000 only, and a task key is required/);
});

// tailscale serve as the owner failed. sudo may retry only with a Tailscale command root alone can
// change, by its full path: on a Mac, root's own build (kit/tailscale-mac.sh), which the test's
// computer has not. The tailscale the owner's PATH finds, Homebrew's on a Mac, never runs as root.
test("on a Mac, when tailscale serve fails as the owner, sudo never runs the tailscale the owner's PATH finds", () => {
  const s = colimaMac();
  s.stub("tailscale", `[ "$1 $2" = "serve status" ] && { echo '{}'; exit 0; }; [ "$1 $2" = "serve --bg" ] && exit 1; exit 0`);
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const calls = s.calls();
  assert.match(calls, /^tailscale serve --bg --tcp=4000 tcp:\/\/127\.0\.0\.1:4001$/m);
  assert.doesNotMatch(calls, /^sudo .*tailscale/m);
  assert.match(r.stderr, /tailscale serve failed as \S+, and sudo has no Tailscale command that only root can change to retry with: \/opt\/recursica-tools\/bin\/tailscale is missing/);
  assert.match(r.stdout, /tailscale serve failed, so port jobs on other computers cannot reach the gateway\./);
});

test("on a Mac with Colima, the setup stops when the gateway answers on the office network, without a task key, or outside tailscale serve", () => {
  const office = colimaMac({ officeAnswers: true }).run("setup-host.sh", "--secrets-only");
  assert.equal(office.status, 1);
  assert.match(office.stdout, /The gateway answers on 192\.168\.1\.20:4000, outside Tailscale/);
  const open = colimaMac({ jobsAnswer: "200" }).run("setup-host.sh", "--secrets-only");
  assert.equal(open.status, 1, open.stdout + open.stderr);
  assert.match(open.stdout, /answered 200 without a task key, not 401/);
  const unserved = colimaMac({ serveStatus: {} }).run("setup-host.sh", "--secrets-only");
  assert.equal(unserved.status, 1);
  assert.match(unserved.stdout, /tailscale serve does not pass port 4000 to 127\.0\.0\.1:4001/);
});

// With KIT_HOLD_NETWORK=1, as the update job runs the setups (cluster/follow-main.mjs), no tailscale
// serve rule changes. Every other step runs.
test("with KIT_HOLD_NETWORK=1, setup-host.sh on a Mac with Colima starts the gateway and changes no tailscale serve rule", () => {
  const s = colimaMac({ serveStatus: {} });
  const r = spawnSync("bash", [path.join(here, "setup-host.sh"), "--secrets-only"], { env: { ...s.env, KIT_HOLD_NETWORK: "1" }, encoding: "utf8", cwd: s.home });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^Held for a person, with KIT_HOLD_NETWORK=1: tailscale serve for the gateway's port for port jobs\.$/m);
  assert.ok(s.calls().split("\n").some((l) => l.startsWith("docker create --name cc-gateway ")));
  assert.doesNotMatch(s.calls(), /^tailscale serve --bg/m);
  assert.doesNotMatch(r.stdout, /Gateway for port jobs/);
});

test("the full setup-host.sh adds the tailnet addresses and records its kit commit, and with KIT_HOLD_NETWORK=1 does neither", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  for (const hold of [false, true]) {
    const s = sandbox(example, { system: "Linux" });
    s.stub("git", `[ "$1" = clone ] && mkdir -p "\${@: -1}/.git"; [ "$3" = rev-parse ] && echo ${sha}; exit 0`);
    for (const t of ["ollama", "colima", "brew"]) s.stub(t, "exit 0");
    tailscaleStub(s);
    const r = spawnSync("bash", [path.join(here, "setup-host.sh")], { env: { ...s.env, ...(hold ? { KIT_HOLD_NETWORK: "1" } : {}) }, encoding: "utf8", cwd: s.home });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const marker = path.join(s.home, ".recursica-kit/network-applied/setup-host.sh");
    if (hold) {
      assert.doesNotMatch(s.calls(), /^tailscale serve --bg/m);
      assert.match(r.stdout, /tailscale serve for the app preview waits for a person: run setup-host\.sh by hand\./);
      assert.match(r.stdout, /^Held for a person, with KIT_HOLD_NETWORK=1: removing CircleChat 1\.x's jobs \(circlechat-boot, backup, restore-test, release-watch, agents-sync\), which can stop work that runs\.$/m);
      assert.equal(fs.existsSync(marker), false);
    } else {
      assert.match(s.calls(), /^tailscale serve --bg --https=5173 http:\/\/127\.0\.0\.1:5173$/m);
      assert.doesNotMatch(s.calls(), /--https=443/, "CircleChat 1.x gets no address");
      assert.doesNotMatch(r.stdout, /Held for a person/);
      assert.equal(fs.readFileSync(marker, "utf8"), `${sha}\n`);
    }
  }
});

test("on Linux, and on a Mac with another Docker, Docker publishes the port for port jobs on the Tailscale address", () => {
  for (const [system, dockerContext] of [["Linux", "default"], ["Darwin", "orbstack"]]) {
    const s = sandbox(example, { system, dockerContext });
    s.stub("tailscale", "");
    const r = s.run("setup-host.sh", "--secrets-only");
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const router = s.calls().split("\n").find((l) => l.startsWith("docker create --name cc-gateway "));
    assert.match(router, /-p 100\.64\.0\.1:4000:4001 -v /, system);
    assert.doesNotMatch(s.calls(), /tailscale serve/, system);
  }
});

// site.gateway_local_port: the gateway's agents' port on 127.0.0.1, for a RecursicaChat 2.0 server on
// the control computer. health: what /health answers on 127.0.0.1; noKey: what a model request with no
// gateway key gets; elsewhere: whether the port also answers on the office network.
function localPortMac({ health = "200", noKey = "401", elsewhere = false } = {}) {
  const site = structuredClone(example);
  site.site.gateway_local_port = 4002;
  const s = colimaMac({ site });
  s.stub("curl", `case "$*" in *127.0.0.1:4001*) printf 401 ;; *127.0.0.1:4002/health*) printf ${health} ;; *127.0.0.1:4002/v1/*) printf ${noKey} ;; *192.168.1.20:4002*) ${elsewhere ? "printf 200" : "printf 000; exit 7"} ;; *) printf 000; exit 7 ;; esac`);
  return s;
}

test("site.gateway_local_port publishes the gateway's agents' port on 127.0.0.1 only, with the filter on, and checks the port", () => {
  const s = localPortMac();
  const r = s.run("setup-host.sh", "--secrets-only");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = s.calls();
  const router = calls.split("\n").find((l) => l.startsWith("docker create --name cc-gateway "));
  assert.match(router, / -p 127\.0\.0\.1:4002:4000 /);
  assert.deepEqual(router.match(/-p \S+:4000 /g), ["-p 127.0.0.1:4002:4000 "], "the agents' port is published once, on 127.0.0.1");
  assert.doesNotMatch(router, /(100\.64\.0\.1|192\.168\.1\.20|0\.0\.0\.0):4002/);
  assert.match(calls, /^curl .*http:\/\/127\.0\.0\.1:4002\/health$/m);
  assert.match(calls, /^curl .*-X POST .*http:\/\/127\.0\.0\.1:4002\/v1\/chat\/completions$/m);
  assert.match(calls, /^curl .*http:\/\/192\.168\.1\.20:4002\/health$/m, "the office network is checked");
  assert.match(calls, /^curl .*http:\/\/100\.64\.0\.1:4002\/health$/m, "Tailscale's address is checked too");
  assert.match(r.stdout, /Gateway's local port: 127\.0\.0\.1:4002 only, and an agent's gateway key is required/);
});

test("without site.gateway_local_port, the filter keeps the gateway's agents' port off the computer", () => {
  const s = colimaMac();
  assert.equal(s.run("setup-host.sh", "--secrets-only").status, 0);
  const router = s.calls().split("\n").find((l) => l.startsWith("docker create --name cc-gateway "));
  assert.doesNotMatch(router, /-p \S+:4000 /);
  assert.doesNotMatch(s.calls(), /Gateway's local port/);
});

test("the setup stops when the gateway's local port is down, answers without a key, or answers on another address", () => {
  const down = localPortMac({ health: "000" }).run("setup-host.sh", "--secrets-only");
  assert.equal(down.status, 1, down.stdout + down.stderr);
  assert.match(down.stdout, /local port 4002 answered 000 on 127\.0\.0\.1, not 200/);
  const open = localPortMac({ noKey: "200" }).run("setup-host.sh", "--secrets-only");
  assert.equal(open.status, 1, open.stdout + open.stderr);
  assert.match(open.stdout, /answered 200 to a request with no gateway key, not 401/);
  const wide = localPortMac({ elsewhere: true }).run("setup-host.sh", "--secrets-only");
  assert.equal(wide.status, 1, wide.stdout + wide.stderr);
  assert.match(wide.stdout, /answers on 192\.168\.1\.20:4002, not only on 127\.0\.0\.1/);
});

test("on a Mac, the full setup runs Colima and Ollama as the kit's services, with the Ollama settings from site.json", () => {
  const site = structuredClone(example);
  Object.assign(site.nodes.find((n) => n.control).servers.find((sv) => sv.kind === "ollama"), { context_length: 131072, parallel: 4, keep_alive: "-1" });
  // colimaMac stands in for tailscale serve and its checks.
  const s = colimaMac({ site });
  s.stub("git", `[ "$1" = clone ] && mkdir -p "\${@: -1}/.git"; exit 0`);
  for (const t of ["ollama", "colima", "brew"]) s.stub(t, "exit 0");
  colimaServiceRuns(s);
  const daemons = path.join(s.home, "LaunchDaemons");
  fs.mkdirSync(daemons);
  const r = spawnSync("bash", [path.join(here, "setup-host.sh")], { env: { ...s.env, LAUNCH_DAEMONS_DIR: daemons }, encoding: "utf8", cwd: s.home });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(s.units, "io.recursica.colima.plist")));
  assert.match(fs.readFileSync(path.join(s.units, "io.recursica.ollama.plist"), "utf8"),
    / OLLAMA_HOST=127\.0\.0\.1:11434 OLLAMA_MODELS=\S+\/ollama-state\/models OLLAMA_NO_CLOUD=1 OLLAMA_CONTEXT_LENGTH=131072 OLLAMA_NUM_PARALLEL=4 OLLAMA_KEEP_ALIVE=-1 exec \S+\/opt-ollama\/[0-9.]+\/ollama serve/);
});

test("on a Mac whose Colima VM is stopped, with only the default Docker context, the full setup installs the kit's Colima service for the VM in ~/.colima", () => {
  const s = sandbox(example, { system: "Darwin" });
  s.stub("git", `[ "$1" = clone ] && mkdir -p "\${@: -1}/.git"; exit 0`);
  for (const t of ["ollama", "colima", "brew"]) s.stub(t, "exit 0");
  tailscaleStub(s);
  s.stub("sleep", "");
  colimaServiceRuns(s);
  fs.mkdirSync(path.join(s.home, ".colima/default"), { recursive: true });
  fs.writeFileSync(path.join(s.home, ".colima/default/colima.yaml"), "cpu: 4\n");
  const daemons = path.join(s.home, "LaunchDaemons");
  fs.mkdirSync(daemons);
  // The default context points at no Docker, so docker info gets no answer.
  const r = spawnSync("bash", [path.join(here, "setup-host.sh")], { env: { ...s.env, LAUNCH_DAEMONS_DIR: daemons, COLIMA_HOME: "", FAKE_DOCKER_DOWN: "1" }, encoding: "utf8", cwd: s.home });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(fs.readFileSync(path.join(s.units, "io.recursica.colima.plist"), "utf8"), /exec \S*\/colima-service\.sh default</);
  const calls = s.calls();
  assert.match(calls, /^sudo launchctl bootstrap system \/Library\/LaunchDaemons\/io\.recursica\.colima\.plist\n(.*\n)*docker --context colima info$/m, "the setup waits for the VM's own Docker context");
});

test("on a Mac, the full setup stops and changes nothing while a LaunchDaemon outside the kit runs Colima or Ollama", () => {
  const s = sandbox(example, { system: "Darwin", dockerContext: "colima" });
  for (const t of ["ollama", "colima", "brew", "tailscale", "git"]) s.stub(t, "exit 0");
  // A plain-text stand-in for each daemon's plist, and for plutil, which reads it.
  const daemons = path.join(s.home, "LaunchDaemons");
  fs.mkdirSync(daemons);
  fs.writeFileSync(path.join(daemons, "local.colima.plist"), `Label=local.colima\nProgramArguments=["/bin/bash","-c","colima start -f"]\n`);
  s.stub("plutil", `f="\${@: -1}"; sed -n "s/^$2=//p" "$f" | grep . || exit 1`);
  const r = spawnSync("bash", [path.join(here, "setup-host.sh")], { env: { ...s.env, LAUNCH_DAEMONS_DIR: daemons }, encoding: "utf8", cwd: s.home });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /A LaunchDaemon outside the kit already runs Colima or Ollama/);
  assert.match(r.stdout, new RegExp(`colima: sudo launchctl bootout system/local\\.colima && sudo rm ${daemons}/local\\.colima\\.plist`));
  assert.doesNotMatch(s.calls(), /^(sudo|brew|colima|ollama|git) |^docker (run|rm|compose|network|context use)/m, "nothing ran that changes the computer");
  assert.equal(fs.readdirSync(s.units).length, 0, "no service was installed");
  assert.ok(!fs.existsSync(path.join(s.cc, "kit-out")), "the setup stopped before the render");
  assert.ok(!fs.existsSync(path.join(s.cc, ".env")));
});

test("the full setup gives the app preview a tailnet-only address with tailscale serve, and starts no CircleChat", () => {
  const s = sandbox(example, { system: "Linux" });
  const r = fullSetup(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = s.calls();
  assert.match(calls, /^tailscale serve --bg --https=5173 http:\/\/127\.0\.0\.1:5173$/m);
  assert.doesNotMatch(calls, /^tailscale serve .*--https=443/m);
  assert.doesNotMatch(calls, /^tailscale funnel/m, "the setup never turns on Funnel");
  assert.doesNotMatch(calls, /docker compose|kb-proposals/);
  assert.match(calls, /^docker run -d --name betty-proto /m);
  assert.match(r.stdout, /tailscale serve, tailnet only: https:\/\/stack\.example\.ts\.net:5173 passes to http:\/\/127\.0\.0\.1:5173 for the app preview\./);
  assert.ok(fs.existsSync(path.join(s.home, "recursica-workspace", example.repos.app_dir, ".git")), "the workspace has the new name");
  // Every agent and program reads the skills from the knowledge MCP server, so the workspace holds no knowledge checkout.
  assert.equal(fs.existsSync(path.join(s.home, "recursica-workspace", "recursica-knowledge")), false);
  assert.doesNotMatch(calls, /^git clone .*recursica-knowledge/m);
  assert.equal(fs.existsSync(path.join(s.cc, "hermes-homes")), false);
  for (const u of ["agents-sync.service", "release-watch.service", "circlechat-boot.service", "backup.service"]) assert.equal(fs.existsSync(path.join(s.units, u)), false, u);
});

test("the full setup stops when a serve rule is missing, or when Funnel serves a port to the internet", () => {
  const noPreview = siteServe(); delete noPreview.Web[`${host}:5173`];
  for (const [status, message] of [
    [noPreview, /HTTPS port 5173 does not pass to http:\/\/127\.0\.0\.1:5173/],
    [siteServe({ AllowFunnel: { [`${host}:5173`]: true } }), /Funnel serves HTTPS port 5173 to the internet\. Turn Funnel off: tailscale funnel --https=5173 off/],
  ]) {
    const r = fullSetup(sandbox(example, { system: "Linux" }), status);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, message);
  }
});

test("with site.proxy other, the full setup leaves tailscale serve alone and names the preview's local port", () => {
  const site = structuredClone(example);
  site.site.proxy = "other";
  const s = sandbox(site, { system: "Linux" });
  const r = fullSetup(s);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(s.calls(), /^tailscale serve --bg --https/m);
  assert.match(r.stdout, /Point an HTTPS reverse proxy on this computer at http:\/\/127\.0\.0\.1:5173 for the app preview\./);
});

// The setup's tailscale calls never name a Tailscale Service: a Service another program runs on the
// computer stays as it is.
const SERVICE_CALL = /^(sudo (-n )?)?tailscale serve (.*--service|advertise|drain|clear|reset)/m;

test("with site.app_preview retired, the full setup starts no betty-proto and runs no serve rule for it, and touches no Service", () => {
  const site = structuredClone(example);
  site.site.app_preview = "retired";
  const s = sandbox(site, { system: "Linux" });
  const noPreview = siteServe(); delete noPreview.Web[`${host}:5173`];
  const r = fullSetup(s, noPreview);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = s.calls();
  assert.doesNotMatch(calls, /^docker (run|rm|create|start)\b.*betty-proto/m, "the setup neither starts nor removes the container");
  assert.doesNotMatch(calls, /^(sudo (-n )?)?tailscale serve --bg --https=5173/m);
  assert.doesNotMatch(calls, /^(sudo (-n )?)?tailscale serve .*\boff\b/m, "the setup removes no rule");
  assert.doesNotMatch(calls, SERVICE_CALL);
  assert.match(r.stdout, /The app preview is retired on this stack \(site\.app_preview\): no container, and no tailscale serve rule for port 5173\./);
  assert.doesNotMatch(r.stdout, /is still there|still passes HTTPS port/);
  // The app's checkout stays: agents work in it.
  assert.ok(fs.existsSync(path.join(s.home, "recursica-workspace", example.repos.app_dir, ".git")));
});

test("with site.app_preview retired, the full setup names the container and the rule left from before, and removes neither", () => {
  const site = structuredClone(example);
  site.site.app_preview = "retired";
  const s = sandbox(site, { system: "Linux" });
  // docker ps -a lists the old container.
  const docker = path.join(s.home, "bin", "docker");
  const lines = fs.readFileSync(docker, "utf8").split("\n");
  lines.splice(2, 0, `[ "$1 $2" = "ps -a" ] && { echo betty-proto; exit 0; }`);
  fs.writeFileSync(docker, lines.join("\n"));
  const r = fullSetup(s, siteServe());
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /The container betty-proto is still there\. Remove it: docker rm -f betty-proto/);
  assert.match(r.stdout, /tailscale serve still passes HTTPS port 5173\. Turn it off: tailscale serve --https=5173 off/);
  const calls = s.calls();
  assert.doesNotMatch(calls, /^docker (run|rm)\b.*betty-proto/m);
  assert.doesNotMatch(calls, /^(sudo (-n )?)?tailscale serve .*\boff\b/m);
  assert.doesNotMatch(calls, SERVICE_CALL);
});

test("the full setup with the app preview on names no Tailscale Service either", () => {
  const s = sandbox(example, { system: "Linux" });
  assert.equal(fullSetup(s).status, 0);
  assert.doesNotMatch(s.calls(), SERVICE_CALL);
});

test("with the secrets helper, --secrets-only takes only the Docker steps, and the owner needs no sudo", () => {
  for (const system of ["Linux", "Darwin"]) {
    const s = sandbox(example, { system });
    // The owner's sudo asks for a password, as on a computer with no password-free sudo.
    s.stub("sudo", `echo "sudo: a password is required" >&2; exit 1`);
    const pw = "0123456789abcdef0123456789abcdef0123456789abcdef";
    // KIT_SECRETS_HELPER, the older name of KIT_ROOT_STEPS, from a secrets helper installed before.
    const r = spawnSync("bash", [path.join(here, "setup-host.sh"), "--secrets-only"], { env: { ...s.env, KIT_SECRETS_HELPER: "1" }, input: `${pw}\n`, encoding: "utf8", cwd: s.home });
    assert.equal(r.status, 0, system + r.stdout + r.stderr);
    assert.match(r.stdout, /Secrets applied: gateway recreated\./);
    const calls = s.calls();
    assert.doesNotMatch(calls, /^sudo /m, `${system}: no sudo`);
    assert.doesNotMatch(calls, /psql|docker compose/, "no database role");
    assert.match(calls, /^docker create --name cc-gateway /m);
    assert.match(calls, /^docker run -d --name cc-litellm /m);
    assert.ok(!fs.existsSync(path.join(s.units, "db.url")));
    assert.doesNotMatch(calls, /key-check\.mjs/);
  }
});

test("with root's steps, --upgrade takes only the Docker steps, and the owner needs no sudo", () => {
  for (const system of ["Linux", "Darwin"]) {
    const s = sandbox(example, { system });
    s.stub("sudo", `echo "sudo: a password is required" >&2; exit 1`);
    // A root process from this kit passes nothing on stdin.
    const r = spawnSync("bash", [path.join(here, "setup-host.sh"), "--upgrade"], { env: { ...s.env, KIT_ROOT_STEPS: "1" }, input: "", encoding: "utf8", cwd: s.home });
    assert.equal(r.status, 0, system + r.stdout + r.stderr);
    assert.match(r.stdout, /Upgrade applied: gateway recreated\./);
    const calls = s.calls();
    assert.doesNotMatch(calls, /^sudo /m, `${system}: no sudo`);
    assert.doesNotMatch(calls, /docker compose|psql|docker run -d --name cc-egress /);
    assert.match(calls, /^docker create --name cc-gateway /m);
    assert.doesNotMatch(calls, /key-check\.mjs/);
  }
});

test("root's steps run only with --secrets-only or --upgrade, under either name", () => {
  const s = sandbox(example, { system: "Linux" });
  for (const name of ["KIT_ROOT_STEPS", "KIT_SECRETS_HELPER"]) {
    const r = spawnSync("bash", [path.join(here, "setup-host.sh")], { env: { ...s.env, [name]: "1" }, input: "x\n", encoding: "utf8", cwd: s.home });
    assert.equal(r.status, 1, name);
    assert.match(r.stdout, /KIT_ROOT_STEPS needs --secrets-only or --upgrade/);
  }
});

test("the job runner listens on loopback and the computer's Tailscale addresses, never on every interface", () => {
  for (const [ts, want] of [
    [`[ "$1 $2" = "ip -4" ] && echo 100.64.0.2; [ "$1 $2" = "ip -6" ] && echo fd7a:115c:a1e0::2; exit 0`, "127.0.0.1,100.64.0.2,fd7a:115c:a1e0::2"],
    ["exit 1", "127.0.0.1"],
  ]) {
    const site = noKev(example);
    Object.assign(site.site, { tenant: "acme", kind: "client", docker_context: "colima-acme" });
    site.site.cloud_models = { allowed: true, granted_by: "Person A", granted_on: "2026-10-20", payer: "client-byok" };
    delete site.data;
    const s = sandbox(site, { tenant: "acme", system: "Linux" });
    s.stub("tailscale", ts); s.stub("tailscale.exe", "exit 1");
    fs.writeFileSync(path.join(s.home, "tenants/acme/node.env"), "JOBD_TOKEN=t\n");
    const r = s.run("setup-node.sh", site.nodes.find((n) => n.jobs).name);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const unit = fs.readFileSync(path.join(s.units, "jobd-acme.service"), "utf8");
    assert.match(unit, new RegExp(` JOBD_HOST=${want.replace(/\./g, "\\.")} JOBD_PORT=`));
    assert.equal(/listens on 127\.0\.0\.1 only/.test(r.stdout), want === "127.0.0.1");
  }
});

test("setup-node.sh reads porter.env without running a value, whatever porter.owner holds", () => {
  const site = noKev(example);
  const s = sandbox(site, { system: "Linux" });
  const ran = path.join(s.home, "ran");
  // Balanced quotes: with the old ". porter.env", bash ran this value.
  site.porter = { ...site.porter, owner: `acme$(touch ${ran});"q"'x'\`touch ${ran}\`` };
  fs.writeFileSync(path.join(s.cc, "site.json"), JSON.stringify(site));
  fs.writeFileSync(path.join(s.home, ".recursica-node.env"), "JOBD_TOKEN=t\n");
  const r = s.run("setup-node.sh", site.nodes.find((n) => n.jobs).name);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!fs.existsSync(ran), "a value in porter.env ran");
});
