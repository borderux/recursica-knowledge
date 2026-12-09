import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { namesIn, problems, slugOf } from "./check-display-names.mjs";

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

// A repository with agents/NAMES.md and one folder per entry: [handle, runtime settings or null, folder].
function repo(agents) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "display-names-"));
  fs.mkdirSync(path.join(root, "agents"));
  fs.writeFileSync(path.join(root, "agents", "NAMES.md"), NAMES);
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
