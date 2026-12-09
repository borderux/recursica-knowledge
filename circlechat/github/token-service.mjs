#!/usr/bin/env node
// The GitHub token service: one root service for each stack, on the stack's control computer
// (setup-host.sh installs the service when site.json has a github_apps block).
//
//   - The service reads each agent's private key from a root-owned file (apps.mjs, keyFile), which
//     the secrets helper writes. No agent, container, .env file or backup holds a private key.
//   - Each minute, the service checks each agent's installation token. A token that ends within 15
//     minutes is replaced. Each token covers only the agent's repos and permissions, and is valid
//     for at most one hour.
//   - An agent's token reaches only a port job of the agent, through POST /token below. CircleChat
//     1.x's agents also got a token in their Hermes homes. With 1.x gone, no home gets one.
//   - The Kev notes push has an app of the push's own (site.json's data.github_app). The push's
//     token covers only data.repo, and goes to $CC_DIR/kev-data.env as KEV_DATA_GITHUB_TOKEN, with
//     the app's bot identity. The push's two jobs read that file (kit/kev-data-auth.sh).
//   - A port job on another computer asks for a token over Tailscale:
//       POST /token   Authorization: Bearer <the job's task key>   { "repo": "<owner/name>" }
//     The task key must be a valid key from the stack's gateway (gateway/keys.mjs). The token covers
//     only the requested repo, which must be one of the task's agent's repos.
//
// Settings, from the environment: CC_DIR (the stack's folder), STACK (the stack's GitHub
// environment), TOKEN_HOSTS (the addresses to listen on), TOKEN_PORT.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { KEV_DATA, KEYS_ROOT, botIdentity, dataApp, envLines, keyFile, mintToken, setLines } from "./apps.mjs";
import { loadKeys, taskSecret, verify } from "../gateway/keys.mjs";
import { readFile, writeFile } from "../kit/safe-files.mjs";
import { stackSiteFile } from "../kit/stack-paths.mjs";
import { isMain } from "../kit/main-module.mjs";

const MINUTE = 60_000;
export const RENEW_BEFORE = 15 * MINUTE;

// Loopback, and Tailscale's IPv4 and IPv6 ranges. Every other source is refused.
const CLUSTER = new net.BlockList();
CLUSTER.addSubnet("127.0.0.0", 8, "ipv4");
CLUSTER.addSubnet("100.64.0.0", 10, "ipv4");
CLUSTER.addAddress("::1", "ipv6");
CLUSTER.addSubnet("fd7a:115c:a1e0::", 48, "ipv6");
export function fromCluster(address = "") {
  const a = String(address).replace(/^::ffff:/, "");
  return CLUSTER.check(a, net.isIPv6(a) ? "ipv6" : "ipv4");
}

export class TokenService {
  // site: the stack's site.json; ccDir: the stack's folder, which holds the gateway's state folder
  // (for the task keys) and kev-data.env; fetchFn and api: GitHub's API, for the tests
  constructor({ site, stack, ccDir, keysRoot = KEYS_ROOT, fetchFn = fetch, api = "https://api.github.com", now = () => Date.now(), log = console.log }) {
    Object.assign(this, { site, stack, ccDir, keysRoot, fetchFn, api, now, log });
    this.gatewayState = path.join(ccDir, "gateway-state");
    this.tokens = {};       // agent -> { token, expiresAt }
    this.who = {};          // agent -> { name, email }
  }
  apps() { return this.site.github_apps ?? {}; }

  // The private key, from the root-owned file, never through a symlink.
  pem(agent) {
    const f = keyFile(this.stack, agent, this.keysRoot);
    const fd = fs.openSync(f, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try { return fs.readFileSync(fd, "utf8"); } finally { fs.closeSync(fd); }
  }

  async mint(agent, repos) {
    const app = agent === KEV_DATA ? dataApp(this.site) : this.apps()[agent];
    return mintToken({ app, pem: this.pem(agent), repos, fetchFn: this.fetchFn, api: this.api, now: this.now() });
  }

  // Each minute: the tokens that end within 15 minutes are renewed. Returns the names renewed.
  async tick() {
    return (await this.tickData()) ? [KEV_DATA] : [];
  }

  // The Kev notes push's token, in $CC_DIR/kev-data.env. The stack's owner
  // can change the stack's folder, so the write never follows a symlink. A new file goes to the
  // folder's owner, who runs the push.
  async tickData() {
    const app = dataApp(this.site);
    if (!app) return false;
    const t = this.tokens[KEV_DATA];
    if (t && t.expiresAt - this.now() > RENEW_BEFORE) return false;
    const file = path.join(this.ccDir, "kev-data.env");
    try {
      const fresh = await this.mint(KEV_DATA);
      this.who[KEV_DATA] ??= await botIdentity({ slug: app.slug, token: fresh.token, fetchFn: this.fetchFn, api: this.api });
      const old = readFile(this.ccDir, file);
      if (old === null) {
        const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
        try { const { uid, gid } = fs.statSync(this.ccDir); fs.fchownSync(fd, uid, gid); } catch { /* not root: the file stays the service's */ } finally { fs.closeSync(fd); }
      }
      // envLines names the token KEV_DATA_GITHUB_TOKEN (apps.mjs tokenName).
      writeFile(this.ccDir, file, setLines(old, envLines(KEV_DATA, fresh.token, this.who[KEV_DATA])), { mode: 0o600 });
      this.tokens[KEV_DATA] = fresh;
      return true;
    } catch (e) { this.log(`github token for the Kev notes push: ${e.message}`); return false; }
  }

  // POST /token for a port job.
  async handle(req, res) {
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    try {
      if (!fromCluster(req.socket.remoteAddress)) return send(403, { error: "outside_cluster" });
      if (req.method !== "POST" || new URL(req.url, "http://x").pathname !== "/token") return send(404, { error: "not_found" });
      const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
      // The gateway makes the secret that signs task keys. Without the secret, no task key is valid.
      if (!fs.existsSync(path.join(this.gatewayState, "task-key.secret"))) return send(503, { error: "no_gateway", detail: "The stack's gateway has not started yet." });
      const who = verify(auth, loadKeys(this.gatewayState), taskSecret(this.gatewayState));
      if (!who?.task) return send(401, { error: "task_key_needed", detail: "Send the job's task key." });
      const app = this.apps()[who.agent];
      if (!app) return send(403, { error: "no_app", detail: `Agent ${who.agent} has no GitHub App in site.json.` });
      let raw = ""; for await (const c of req) { raw += c; if (raw.length > 10_000) return send(413, { error: "too_large" }); }
      let repo; try { repo = JSON.parse(raw || "{}").repo; } catch { return send(400, { error: "bad_json" }); }
      // A repo may come as a clone URL, such as https://github.com/owner/name.git.
      repo = String(repo ?? "").replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
      if (!app.repos.some((r) => r.toLowerCase() === repo.toLowerCase())) return send(403, { error: "repo_not_allowed", detail: `${repo} is not one of ${who.agent}'s repos.` });
      const t = await this.mint(who.agent, [repo]);
      this.who[who.agent] ??= await botIdentity({ slug: app.slug, token: t.token, fetchFn: this.fetchFn, api: this.api });
      this.log(`github token for a port job: agent ${who.agent}, task ${who.task}, repo ${repo}`);
      return send(200, { token: t.token, expires_at: new Date(t.expiresAt).toISOString(), ...this.who[who.agent] });
    } catch (e) { return send(500, { error: "internal", detail: e.message }); }
  }
}

if (isMain(import.meta.url)) {
  const env = process.env;
  // Root runs the service only from a kit checkout outside the agents' workspace.
  const { requireKit } = await import("../cluster/kit-check.mjs");
  requireKit(env.KIT, env);
  const ccDir = env.CC_DIR;
  const site = JSON.parse(fs.readFileSync(stackSiteFile(ccDir, { env }), "utf8"));
  const svc = new TokenService({ site, stack: env.STACK, ccDir });
  const loop = () => svc.tick().catch((e) => console.error(e.message));
  loop(); setInterval(loop, MINUTE);
  for (const host of String(env.TOKEN_HOSTS ?? "127.0.0.1").split(",").map((h) => h.trim()).filter(Boolean)) {
    const srv = http.createServer((req, res) => svc.handle(req, res));
    srv.on("error", (e) => { console.error(`token service cannot listen on ${host}: ${e.message}`); process.exit(1); });
    srv.listen(Number(env.TOKEN_PORT ?? 4010), host);
  }
  const names = [...Object.keys(site.github_apps ?? {}), ...(dataApp(site) ? ["the Kev notes push"] : [])];
  console.log(`github token service for stack ${env.STACK}: ${names.join(", ") || "no apps"}`);
}
