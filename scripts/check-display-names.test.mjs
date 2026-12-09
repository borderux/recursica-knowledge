import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { helpersIn, namesIn, problems, slugOf } from "./check-display-names.mjs";

const NAMES = [
  "# Agents' display names",
  "",
  "## Agents people talk to",
  "",
  "| Display name | Handle | What it does |",
  "|---|---|---|",
  "| Interview writer (Writer) | `writer` | Writes interviews |",
  "| Screen reviewer (Reviewer) | `reviewer` | Reviews screens |",
  "",
  "## Writer's helpers",
  "",
  "| Display name | ID | What it does |",
  "|---|---|---|",
  "| Quote labeler (Labeler) | `labeler` | Labels quotes |",
].join("\n");

// NAMES.md with its agents' table and no helpers.
const AGENTS_ONLY = NAMES.slice(0, NAMES.indexOf("## Writer's helpers"));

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

test("namesIn reads only the table of agents people talk to", () => {
  assert.deepEqual([...namesIn(NAMES)], [
    ["writer", "Interview writer (Writer)"],
    ["reviewer", "Screen reviewer (Reviewer)"],
  ]);
});

test("helpersIn reads each agent's helpers table, with the agent's handle", () => {
  assert.deepEqual(helpersIn(NAMES), [{ owner: "writer", id: "labeler", displayName: "Quote labeler (Labeler)" }]);
});

test("problems: each helper's folder is its display name as a folder name, its ID kept by an id: line; Kev's is under tools/", () => {
  const W = "interview-writer-writer";
  const KEV = `${NAMES}\n\n## Reviewer's helpers\n\n| Display name | ID | What it does |\n|---|---|---|\n| Quick checker (Kev) | \`kev\` | Checks fast |\n`;
  const agents = [["writer", null, W], ["reviewer", null, "screen-reviewer-reviewer"]];
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "quote-labeler-labeler", "labeler"]], kev: "quick-checker-kev" })), []);
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "labeler", null]], kev: "quick-checker-kev" })), [
    `agents/${W}/subagents/labeler/: the folder of the helper \`labeler\` is subagents/quote-labeler-labeler/, its display name "Quote labeler (Labeler)" as a folder name`,
  ]);
  assert.deepEqual(problems(repo(agents, { names: KEV, helpers: [[W, "quote-labeler-labeler", null]], kev: "kev" })), [
    `agents/${W}/subagents/: no folder holds the helper \`labeler\`; "Quote labeler (Labeler)" belongs in subagents/quote-labeler-labeler/ with \`id: labeler\``,
    `tools/quick-checker-kev/: no Kev here; Kev's code lives in tools/quick-checker-kev/, "Quick checker (Kev)" as a folder name`,
  ]);
});

test("slugOf: a display name as a folder name", () => {
  assert.equal(slugOf("Research analyst (Ada)"), "research-analyst-ada");
  assert.equal(slugOf("UI designer (Bo)"), "ui-designer-bo");
});

test("problems: each listed agent's folder is its display name as a slug, and its displayName matches NAMES.md", () => {
  const W = "interview-writer-writer";
  assert.deepEqual(problems(repo([["writer", { displayName: "Interview writer (Writer)" }, W], ["reviewer", null, "screen-reviewer-reviewer"], ["intake", null]])), []);
  assert.deepEqual(problems(repo([["writer", { displayName: "Interview writer (Writer)" }]])), ["agents/writer/: the folder of `writer` is agents/interview-writer-writer/, its display name \"Interview writer (Writer)\" as a folder name"]);
  assert.deepEqual(problems(repo([["writer", { displayName: "Writer" }, W]])), ['agents/interview-writer-writer/runtime/recursicachat.json: "displayName" is "Writer", and agents/NAMES.md says "Interview writer (Writer)"']);
  assert.deepEqual(problems(repo([["writer", { autonomy: "ask" }, W]])), ['agents/interview-writer-writer/runtime/recursicachat.json: no "displayName"; agents/NAMES.md says "Interview writer (Writer)"']);
  assert.deepEqual(problems(repo([["labeler", { displayName: "Quote labeler (Labeler)" }]])), ['agents/labeler/runtime/recursicachat.json: agents/NAMES.md has no row for `labeler` under "## Agents people talk to"'], "a helper's row is not an agent's");
});

test("the repository's own folders and runtime files match agents/NAMES.md", () => {
  assert.deepEqual(problems(), []);
});
