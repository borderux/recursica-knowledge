// kit/knowledge.mjs: site.json's knowledge block, the callers it gives the key step, and what the
// render writes for setup-host.sh. Pure: nothing here reaches a service.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { knowledgeAccounts, knowledgeCallers, knowledgeErrors, knowledgeInstance, knowledgeWarnings, main } from "./knowledge.mjs";
import { render, validate, warnings } from "./render.mjs";

const example = JSON.parse(fs.readFileSync(new URL("../site.example.json", import.meta.url), "utf8"));
const RC = { name: "recursicachat", agents: ["designer"] };
const withKnowledge = (callers = [{ name: "example-harness", account: "_example", file: "/opt/example/run/knowledge.key" }], extra = {}) => {
  const s = structuredClone(example);
  s.knowledge = { port: 4011, callers };
  return Object.assign(s, extra);
};
const out = () => { const o = { text: "", fn: (t) => { o.text += t; } }; return o; };

test("a knowledge block with a port and callers is valid, and the render passes the port to setup-host.sh", () => {
  const s = withKnowledge([
    { name: "example-harness", account: "_example", file: "/opt/example/run/knowledge.key" },
    { name: "kev", files: [{ account: "_example", file: "/opt/example/run/knowledge-kev.key" }, { account: "_other", file: "/opt/other/run/knowledge-kev.key" }] },
  ]);
  assert.deepEqual(validate(s), []);
  assert.match(render(s).tenantEnv, /^KNOWLEDGE_PORT=4011$/m);
  assert.match(render(example).tenantEnv, /^KNOWLEDGE_PORT=$/m, "no block, no server");
  assert.deepEqual(knowledgeCallers(s).map((c) => [c.name, c.files.length]), [["example-harness", 1], ["kev", 2]]);
});

test("the port must be free among the stack's other ports", () => {
  for (const [port, extra, why] of [
    [4000, {}, /site\.gateway_port/],
    [4001, {}, /port jobs on a Mac/],
    [4005, { site: { ...example.site, gateway_local_port: 4005 } }, /site\.gateway_local_port/],
    [4010, { github_apps: { betty: { app_id: 1, installation_id: 2, slug: "x" } } }, /GitHub token service/],
    [7400, {}, /outgoing filter/],
    [80, {}, /from 1024 to 65535/],
  ]) {
    const s = withKnowledge(undefined, extra);
    s.knowledge.port = port;
    assert.match(knowledgeErrors(s).join("\n"), why, String(port));
  }
});

test("each caller is checked: its name, its account, and a key file of its own", () => {
  const bad = (callers, extra) => knowledgeErrors(withKnowledge(callers, extra)).join("\n");
  assert.match(bad([]), /knowledge\.callers must list/);
  assert.match(bad([{ name: "Bad Name", account: "_example", file: "/opt/x/k" }]), /\.name must be 2 to 40/);
  assert.match(bad([{ name: "a1", account: "root", file: "/opt/x/k" }]), /not root/);
  assert.match(bad([{ name: "a1", account: "_example", file: "relative/k" }]), /absolute path/);
  assert.match(bad([{ name: "a1", account: "_example", file: "/opt/x/../k" }]), /absolute path/);
  assert.match(bad([{ name: "a1", account: "_example", file: "/var/lib/recursica-knowledge/a1.key" }]), /outside the knowledge server's folders/);
  assert.match(bad([{ name: "a1", account: "_a", file: "/opt/x/k" }, { name: "a2", account: "_b", file: "/opt/x/k" }]), /listed twice/);
  assert.match(bad([{ name: "a1", account: "_a", file: "/opt/x/k" }, { name: "a1", account: "_b", file: "/opt/y/k" }]), /a1 is listed twice/);
  assert.match(bad([{ name: "a1", account: "_a", file: "/opt/x/k", files: [] }]), /not both/);
  assert.match(bad([{ name: "a1", account: "_a", file: "/opt/x/k", key: "x" }]), /callers\[0\]\.key is not a setting/);
  const s = withKnowledge([{ name: "a1", account: "_a", file: "/opt/program/run/token" }]);
  s.recursicachat = { services: [{ name: "example-service", agents: ["designer"], account: "_a", file: "/opt/program/run/token" }] };
  assert.match(knowledgeErrors(s).join("\n"), /RecursicaChat session or service file/);
});

test("the recursicachat caller needs the server and the agents on it, and no account", () => {
  const s = withKnowledge([RC]);
  assert.match(knowledgeErrors(s).join("\n"), /needs a recursicachat block/);
  s.recursicachat = {};
  // An agent not on the server yet waits for its grant: no error.
  assert.deepEqual(knowledgeErrors(s), []);
  s.knowledge.callers = [{ ...RC, agents: ["designer", "designer", "Bad"] }];
  assert.match(knowledgeErrors(s).join("\n"), /"Bad" is not an agent's handle/);
  assert.match(knowledgeErrors(s).join("\n"), /lists an agent twice/);
  s.knowledge.callers = [{ ...RC, account: "_x" }];
  assert.match(knowledgeErrors(s).join("\n"), /account is not a setting of the recursicachat caller: name and agents/);
});

test("a recursicachat caller's builder still loads, and the config check warns that it is no longer read", () => {
  const s = withKnowledge([{ ...RC, builder: "agent-setup@example.com" }]);
  s.recursicachat = {};
  assert.deepEqual(knowledgeErrors(s), [], "no refusal");
  const w = "knowledge.callers[0].builder is no longer read: an admin registers the knowledge server on RecursicaChat, and the kit signs in as no one. Remove builder from site.json, and remove the account from RecursicaChat";
  assert.deepEqual(knowledgeWarnings(s), [w]);
  assert.ok(warnings(s).includes(w), "the config check prints it");
  assert.deepEqual(knowledgeWarnings(withKnowledge([RC])), []);
  assert.deepEqual(knowledgeWarnings({}), []);
  assert.deepEqual(knowledgeCallers(s)[0], { name: "recursicachat", files: [], agents: ["designer"] }, "nothing reads it");
});

test("without an instance, the block belongs to the cluster's own stack", () => {
  const s = withKnowledge();
  s.site.tenant = "acme";
  assert.match(knowledgeErrors(s).join("\n"), /knowledge needs knowledge\.instance on a stack with site\.tenant/);
  s.knowledge.instance = "acme";
  assert.deepEqual(knowledgeErrors(s), []);
  assert.match(knowledgeErrors({ knowledge: [] }).join("\n"), /must be an object/);
  assert.match(knowledgeErrors({ knowledge: { port: 4011, callers: [], extra: 1 } }).join("\n"), /knowledge\.extra is not a setting/);
});

test("the CLI gives setup and the key step their lines, and refuses a broken block", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-site-"));
  const file = path.join(dir, "site.json");
  const s = withKnowledge([{ name: "example-harness", account: "_example", file: "/opt/example/run/knowledge.key" }, RC]);
  s.recursicachat = {};
  s.agents.designer = { routes: ["local-large"], cloud: false, recursicachat: { model: "local-large", budget_usd: 5 } };
  fs.writeFileSync(file, JSON.stringify(s));
  let o = out();
  assert.equal(main(["settings", file], { out: o.fn, platform: "darwin" }), 0);
  assert.equal(o.text, "4011\n_knowledgemcp\n_knowledgeexport\n/var/lib/recursica-knowledge\nknowledge-mcp\n\n");
  assert.deepEqual(knowledgeAccounts("linux"), { server: "knowledge-mcp", exporter: "knowledge-export" });
  o = out();
  main(["callers", file], { out: o.fn });
  assert.equal(o.text, "example-harness\t_example\t/opt/example/run/knowledge.key\nrecursicachat\t-\t-\n");
  o = out();
  main(["recursicachat", file], { out: o.fn });
  assert.equal(o.text, "http://127.0.0.1:4011/mcp\tdesigner\n", "the URL and the agents, and no account");
  fs.writeFileSync(file, JSON.stringify(example));
  o = out();
  main(["settings", file], { out: o.fn });
  assert.equal(o.text, "\n", "no block: an empty first line");
  fs.writeFileSync(file, JSON.stringify({ ...example, knowledge: { port: 1 } }));
  const logs = [];
  assert.equal(main(["callers", file], { out: o.fn, log: (t) => logs.push(t) }), 2);
  assert.match(logs.join("\n"), /knowledge\.port must be a port number/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a second server: its own account, keys folder and service; the same exports; no error text on a sealed stack", () => {
  const s = withKnowledge();
  assert.deepEqual(knowledgeInstance(s, "darwin"), { name: "", server: "_knowledgemcp", exporter: "_knowledgeexport", state: "/var/lib/recursica-knowledge", unit: "knowledge-mcp", log: "" });
  s.site.tenant = "acme";
  s.knowledge.instance = "acme";
  assert.deepEqual(knowledgeInstance(s, "darwin"), { name: "acme", server: "_knowledgemcp_acme", exporter: "_knowledgeexport", state: "/var/lib/recursica-knowledge-acme", unit: "knowledge-mcp-acme", log: "" });
  assert.equal(knowledgeInstance(s, "linux").server, "knowledge-mcp-acme");
  s.site.sealed = true;
  assert.equal(knowledgeInstance(s, "darwin").log, "counts");
  for (const bad of ["A", "a", "acme-b", "1acme", 7]) assert.match(knowledgeErrors({ ...s, knowledge: { ...s.knowledge, instance: bad } }).join("\n"), /knowledge\.instance must be 2 to 16/, String(bad));
  const sealed = withKnowledge();
  sealed.site.sealed = true;
  assert.match(knowledgeErrors(sealed).join("\n"), /knowledge needs knowledge\.instance on a sealed stack/);
  // A key file inside the instance's own keys folder is refused, as inside the first server's.
  const inside = { ...s, knowledge: { ...s.knowledge, callers: [{ name: "example-harness", account: "_example", file: "/var/lib/recursica-knowledge-acme/x.key" }] } };
  assert.match(knowledgeErrors(inside).join("\n"), /must be outside the knowledge server's folders/);
  const rc = { ...s, recursicachat: {}, knowledge: { ...s.knowledge, callers: [{ name: "recursicachat", agents: ["designer"], builder: "agent-setup@example.com" }] } };
  assert.match(knowledgeErrors(rc).join("\n"), /a second server \(knowledge\.instance\) has no recursicachat caller yet/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-site-"));
  const file = path.join(dir, "site.json");
  fs.writeFileSync(file, JSON.stringify(s));
  const o = out();
  assert.equal(main(["settings", file], { out: o.fn, platform: "darwin" }), 0);
  assert.equal(o.text, "4011\n_knowledgemcp_acme\n_knowledgeexport\n/var/lib/recursica-knowledge-acme\nknowledge-mcp-acme\ncounts\n");
});

test("knowledge-mcp.sh as root: a second server only, from files no other account can change, and no first export", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const script = readFileSync(fileURLToPath(new URL("../knowledge-mcp.sh", import.meta.url)), "utf8");
  assert.match(script, /\[ -n "\$\{SITE_GIVEN:-\}" \] && \[ -n "\$KIT_NODE" \] \|\| \{ echo "As root, knowledge-mcp\.sh sets up a second server only/, "root needs SITE and KIT_NODE given");
  assert.match(script, /for p in "\$SITE" "\$\(dirname "\$SITE"\)" "\$KIT_NODE"; do\n    roots_alone "\$p" \|\|/, "each read path is root's alone");
  assert.match(script, /bad="\$\(find "\$HERE" ! -type l \\\( ! -user 0 -o -perm -g\+w -o -perm -o\+w \\\) -print/, "the kit is root's alone");
  assert.match(script, /if \[ -n "\$AS_ROOT" \] && \{ \[ -z "\$\{STATE:-\}" \] \|\| \[ "\$STATE" = \/var\/lib\/recursica-knowledge \]; \}; then/, "never the first server's, nor its removal");
  assert.match(script, /if \[ ! -e "\$EXPORTS\/current" \] && \[ -n "\$AS_ROOT" \]; then\n[^\n]*\n  exit 1\nelif/, "root makes no first export");
});
