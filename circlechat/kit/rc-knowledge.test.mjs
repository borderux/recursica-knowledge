// kit/rc-knowledge.mjs: an admin's steps from the server's stored view. Nothing here reaches a server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STORED, formSteps, main, ruleNotes, toolKey } from "./rc-knowledge.mjs";

const KEY = `ckm_${"5".repeat(48)}`;
const URL_ = "http://127.0.0.1:4011/mcp";
const agents = { designer: "ag_1", reviewer: "ag_2" };
const server = (extra = {}) => ({ id: "mcp_1", name: STORED, transport: "http", url: URL_, env_secrets: JSON.stringify({ AUTHORIZATION: "sec_1" }), status: "ok", tools: JSON.stringify([{ name: "router" }]), ...extra });

test("the stored name and tool names are the server's own", () => {
  assert.equal(STORED, "recursica_knowledge");
  assert.equal(toolKey("skill_text"), "recursica_knowledge__skill_text");
});

// The kit signs in as no one, on every server, so each change is a step for an admin in
// Settings > MCP servers.
test("formSteps: an admin's steps, with no record and never the key", () => {
  const keyFile = "/var/lib/recursica-knowledge/recursicachat.key";
  const w = { url: URL_, handles: ["designer", "reviewer"], keyFile };
  const add = `add an MCP server: name recursica-knowledge, transport HTTP, URL ${URL_}, and the secret AUTHORIZATION set to "Bearer " and the key in ${keyFile}, which only root reads`;
  const grant = "grant recursica-knowledge to @designer, @reviewer alone, and to no chat or workspace";
  assert.deepEqual(formSteps({ server: null, grants: [], agents, want: w }), { steps: [add, grant], notes: [] });
  // An admin registered it, or an earlier kit did: no record, and still nothing to do once it is granted.
  assert.deepEqual(formSteps({ server: server(), grants: ["ag_1", "ag_2"], agents, policies: { [toolKey("router")]: "allow" }, want: w }), { steps: [], notes: [] });
  assert.deepEqual(formSteps({ server: server(), grants: ["ag_1"], agents, policies: { [toolKey("router")]: "allow" }, want: w }).steps, [grant]);
  assert.match(formSteps({ server: server({ url: "http://127.0.0.1:9999/mcp" }), grants: [], agents, want: w }).steps[0], /^its address is http:\/\/127\.0\.0\.1:9999\/mcp, not .*: remove recursica-knowledge, then add an MCP server/);
  assert.match(formSteps({ server: server({ env_secrets: "{}" }), grants: ["ag_1", "ag_2"], agents, want: w }).steps[0], /^it has no AUTHORIZATION secret: remove recursica-knowledge, then add/);
  assert.match(formSteps({ server: server({ status: "error", error: "refused" }), grants: ["ag_1", "ag_2"], agents, want: w }).steps.join("\n"), /its status is error \(refused\): list its tools again/);
  const one = formSteps({ server: null, grants: [], agents: { designer: "ag_1" }, want: w });
  assert.deepEqual(one.notes, ["@reviewer is not on the server yet: an admin adds @reviewer on the Add an agent form, and grants recursica-knowledge to it after"]);
  assert.ok(!JSON.stringify(formSteps({ server: null, grants: [], agents, want: w })).includes(KEY), "the key is never read or printed");
});

test("formSteps: a tool not yet allowed is a note for an admin", () => {
  const w = { url: URL_, handles: ["designer", "reviewer"], keyFile: "/var/lib/recursica-knowledge/recursicachat.key" };
  const notes = formSteps({ server: server(), grants: ["ag_1", "ag_2"], agents, want: w }).notes.join("\n");
  assert.match(notes, /an admin sets each of these to Allow .*recursica_knowledge__router/);
  assert.deepEqual(ruleNotes([{ name: "router" }], { [toolKey("router")]: "allow" }), []);
});

test("rc-knowledge.mjs has no check or apply: the kit never signs in to register the server", async () => {
  for (const argv of [
    ["check", "/nowhere/circlechat.db", URL_, "designer", "/nowhere/key", "/nowhere/record.json"],
    ["apply", "http://127.0.0.1:3100", URL_, "designer", "/nowhere/key", "/nowhere/record.json"],
    ["form", "/nowhere/circlechat.db", URL_, "designer", "/nowhere/key", "/nowhere/record.json"],
  ]) {
    const lines = [];
    assert.equal(await main(argv, { log: (t) => lines.push(t) }), 2, argv[0]);
    assert.match(lines.join("\n"), /^usage: rc-knowledge\.mjs form <database> <knowledge url> <agents> <key file>$/m);
  }
});
