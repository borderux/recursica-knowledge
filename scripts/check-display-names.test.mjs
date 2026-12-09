import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { folderOf, helpersIn, namesIn, problems, shown, slugOf } from "./check-display-names.mjs";

const NAMES = [
  "# Agents' names and jobs",
  "",
  "## Agents people talk to",
  "",
  "| Name | Job | Handle | What it does |",
  "|---|---|---|---|",
  "| Writer | Interview writer | `writer` | Writes interviews |",
  "| Reviewer | Screen reviewer | `reviewer` | Reviews screens |",
  "",
  "## Writer's helpers",
  "",
  "| Name | Job | ID | What it does |",
  "|---|---|---|---|",
  "| Labeler | Quote labeler | `labeler` | Labels quotes |",
].join("\n");

// NAMES.md with its agents' table and no helpers.
const AGENTS_ONLY = NAMES.slice(0, NAMES.indexOf("## Writer's helpers"));
const W = "interview-writer-writer";
const WRITER = { name: "Writer", job: "Interview writer" };

// A repository with agents/NAMES.md and one folder per entry: [handle, runtime settings or null, folder].
// Each helper is [agent folder, subagent folder, id line or null].
function repo(agents, { names = AGENTS_ONLY, helpers = [], kev = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "display-names-"));
  fs.mkdirSync(path.join(root, "agents"));
  fs.writeFileSync(path.join(root, "agents", "NAMES.md"), names);
  for (const [agent, folder, id] of helpers) {
    fs.mkdirSync(path.join(root, "agents", agent, "subagents", folder), { recursive: true });
    fs.writeFileSync(path.join(root, "agents", agent, "subagents", folder, "SKILL.md"), `---\n${id ? `id: ${id}\n` : ""}<!-- platform:front-matter -->\n---\n`);
  }
  if (kev) {
    fs.mkdirSync(path.join(root, "tools", kev, "bin"), { recursive: true });
    fs.writeFileSync(path.join(root, "tools", kev, "bin", "kev.mjs"), "");
  }
  for (const [handle, run, folder = handle] of agents) {
    fs.mkdirSync(path.join(root, "agents", folder, "runtime"), { recursive: true });
    fs.writeFileSync(path.join(root, "agents", folder, "SKILL.md"), `---\nname: ${handle}\ndescription: x\n---\n`);
    if (run) fs.writeFileSync(path.join(root, "agents", folder, "runtime", "recursicachat.json"), JSON.stringify(run));
  }
  return root;
}

test("namesIn reads the name and job of each agent people talk to, and nothing else", () => {
  assert.deepEqual([...namesIn(NAMES)], [
    ["writer", { name: "Writer", job: "Interview writer" }],
    ["reviewer", { name: "Reviewer", job: "Screen reviewer" }],
  ]);
});

test("helpersIn reads each agent's helpers table, with the agent's handle", () => {
  assert.deepEqual(helpersIn(NAMES), [{ owner: "writer", id: "labeler", name: "Labeler", job: "Quote labeler" }]);
});

test("shown, slugOf and folderOf: the name with the job in brackets, and the job and name as a folder name", () => {
  assert.equal(shown({ name: "Ada", job: "Research analyst" }), "Ada (Research analyst)");
  assert.equal(slugOf("UI designer Bo"), "ui-designer-bo");
  assert.equal(folderOf({ name: "Ada", job: "Research analyst" }), "research-analyst-ada", "the job first, as the folders are");
});

test("problems: each listed agent's folder is its job and name, and its runtime name and job match NAMES.md", () => {
  assert.deepEqual(problems(repo([["writer", WRITER, W], ["reviewer", null, "screen-reviewer-reviewer"], ["intake", null]])), []);
  assert.deepEqual(problems(repo([["writer", WRITER]])), ['agents/writer/: the folder of `writer` is agents/interview-writer-writer/, "Writer (Interview writer)" as a folder name']);
  assert.deepEqual(problems(repo([["writer", { ...WRITER, name: "Writer (Interview writer)" }, W]])), ['agents/interview-writer-writer/runtime/recursicachat.json: "name" is "Writer (Interview writer)", and agents/NAMES.md says "Writer"']);
  assert.deepEqual(problems(repo([["writer", { name: "Writer" }, W]])), ['agents/interview-writer-writer/runtime/recursicachat.json: no "job"; agents/NAMES.md says "Interview writer"']);
  assert.deepEqual(problems(repo([["writer", { ...WRITER, displayName: "Interview writer (Writer)" }, W]])), ['agents/interview-writer-writer/runtime/recursicachat.json: "displayName" is gone: give "name" and "job" instead']);
  assert.deepEqual(problems(repo([["writer", { autonomy: "ask" }, W]])), [
    'agents/interview-writer-writer/runtime/recursicachat.json: no "name"; agents/NAMES.md says "Writer"',
    'agents/interview-writer-writer/runtime/recursicachat.json: no "job"; agents/NAMES.md says "Interview writer"',
  ]);
  assert.deepEqual(problems(repo([["labeler", { name: "Labeler", job: "Quote labeler" }]])), ['agents/labeler/runtime/recursicachat.json: agents/NAMES.md has no row for `labeler` under "## Agents people talk to"'], "a helper's row is not an agent's");
});

test("problems: each helper's folder is its job and name, its ID kept by an id: line; Kev's is under tools/", () => {
  const KEV = `${NAMES}\n\n## Reviewer's helpers\n\n| Name | Job | ID | What it does |\n|---|---|---|---|\n| Kev | Quick checker | \`kev\` | Checks fast |\n`;
  const agents = [["writer", null, W], ["reviewer", null, "screen-reviewer-reviewer"]];
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "quote-labeler-labeler", "labeler"]], kev: "quick-checker-kev" })), []);
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "labeler", null]], kev: "quick-checker-kev" })), [
    `agents/${W}/subagents/labeler/: the folder of the helper \`labeler\` is subagents/quote-labeler-labeler/, "Labeler (Quote labeler)" as a folder name`,
  ]);
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "quote-labeler-labeler", null]], kev: "kev" })), [
    `agents/${W}/subagents/: no folder holds the helper \`labeler\`; "Labeler (Quote labeler)" belongs in subagents/quote-labeler-labeler/ with \`id: labeler\``,
    `tools/quick-checker-kev/: no Kev here; Kev's code lives in tools/quick-checker-kev/, "Kev (Quick checker)" as a folder name`,
  ]);
});

test("the repository's own folders and runtime files match agents/NAMES.md", () => {
  assert.deepEqual(problems(), []);
});
