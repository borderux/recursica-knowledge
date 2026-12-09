// kit/agent-folders.mjs: an agent's folder from its handle, in a kit of folders made here. Nothing
// here reaches a server, a model or the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { agentFolder } from "./agent-folders.mjs";

const here = path.dirname(new URL(import.meta.url).pathname);

function kit(folders) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-folders-"));
  for (const [folder, name] of Object.entries(folders)) {
    fs.mkdirSync(path.join(root, "agents", folder), { recursive: true });
    if (name !== null) fs.writeFileSync(path.join(root, "agents", folder, "SKILL.md"), `---\nname: ${name}\ndescription: x\n---\n\nBody.\n`);
  }
  return root;
}

test("agentFolder: the folder whose SKILL.md names the handle, whatever the folder is called", () => {
  const root = kit({ "interview-writer-writer": "writer", "screen-reviewer-reviewer": "reviewer", intake: "intake" });
  assert.equal(agentFolder(root, "writer"), "agents/interview-writer-writer");
  assert.equal(agentFolder(root, "reviewer"), "agents/screen-reviewer-reviewer");
  assert.equal(agentFolder(root, "intake"), "agents/intake", "a folder named the handle");
  assert.equal(agentFolder(root, "nobody"), null);
});

test("agentFolder: with no SKILL.md, the folder named the handle, or the one folder ending in -<handle>", () => {
  assert.equal(agentFolder(kit({ writer: null }), "writer"), "agents/writer");
  assert.equal(agentFolder(kit({ "interview-writer-writer": null }), "writer"), "agents/interview-writer-writer");
  assert.equal(agentFolder(kit({ "a-writer": null, "b-writer": null }), "writer"), null, "two folders end with it: none is guessed");
  assert.equal(agentFolder(fs.mkdtempSync(path.join(os.tmpdir(), "agent-folders-")), "writer"), null, "no agents folder");
});

test("agentFolder finds each agent of this kit that has RecursicaChat settings", () => {
  const root = path.resolve(here, "..", "..");
  for (const folder of fs.readdirSync(path.join(root, "agents"))) {
    if (!fs.existsSync(path.join(root, "agents", folder, "runtime", "recursicachat.json"))) continue;
    const handle = /^name:\s*(\S+)/m.exec(fs.readFileSync(path.join(root, "agents", folder, "SKILL.md"), "utf8"))[1];
    assert.equal(agentFolder(root, handle), `agents/${folder}`, handle);
  }
});
