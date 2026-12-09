import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { namesIn, problems } from "./check-display-names.mjs";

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

function repo(runtimes) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "display-names-"));
  fs.mkdirSync(path.join(root, "agents"));
  fs.writeFileSync(path.join(root, "agents", "NAMES.md"), NAMES);
  for (const [handle, run] of Object.entries(runtimes)) {
    fs.mkdirSync(path.join(root, "agents", handle, "runtime"), { recursive: true });
    if (run) fs.writeFileSync(path.join(root, "agents", handle, "runtime", "recursicachat.json"), JSON.stringify(run));
  }
  return root;
}

test("namesIn reads only the table of agents people talk to", () => {
  assert.deepEqual([...namesIn(NAMES)], [
    ["writer", "Interview writer (Writer)"],
    ["reviewer", "Screen reviewer (Reviewer)"],
  ]);
});

test("problems: every runtime file's displayName matches NAMES.md; an agent with no runtime file needs none", () => {
  assert.deepEqual(problems(repo({ writer: { displayName: "Interview writer (Writer)" }, reviewer: null })), []);
  assert.deepEqual(problems(repo({ writer: { displayName: "Writer" } })), ['agents/writer/runtime/recursicachat.json: "displayName" is "Writer", and agents/NAMES.md says "Interview writer (Writer)"']);
  assert.deepEqual(problems(repo({ writer: { autonomy: "ask" } })), ['agents/writer/runtime/recursicachat.json: no "displayName"; agents/NAMES.md says "Interview writer (Writer)"']);
  assert.deepEqual(problems(repo({ labeler: { displayName: "Quote labeler (Labeler)" } })), ['agents/labeler/runtime/recursicachat.json: agents/NAMES.md has no row for `labeler` under "## Agents people talk to"'], "a helper's row is not an agent's");
});

test("the repository's own runtime files match agents/NAMES.md", () => {
  assert.deepEqual(problems(), []);
});
