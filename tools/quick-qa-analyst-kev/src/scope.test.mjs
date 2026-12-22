// Component mode's scope (src/scope.mjs): the caller's list of in-scope items, matched to the skill's
// checklist by key, and refused when it names an item the skill doesn't have. Pure: no packages.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inScope, itemKey, readItems } from "./scope.mjs";
import { KnowledgeError } from "./knowledge.mjs";

const ITEMS = ["Every size is one the theme lists.", "Escape dismisses the `widget`.", "The close control has an accessible name.", "The persona needs the dashboard beside the widget."];

test("an item's key drops the box, case, quotes and extra space, as the review harness's does", () => {
  assert.equal(itemKey("- [ ] Escape dismisses   the `widget`."), "escape dismisses the widget.");
  assert.equal(itemKey("“Quoted” Item"), "quoted item");
});

test("the scope keeps only the named items, by text or by key; an empty list keeps none", () => {
  assert.deepEqual([...inScope(ITEMS, ["escape dismisses the widget.", "Every size is one the theme lists."])].sort(), [0, 1]);
  assert.deepEqual([...inScope(ITEMS, [])], []);
});

test("a named item the skill doesn't have fails the run: the scope and the skill disagree", () => {
  assert.throws(() => inScope(ITEMS, ["Escape dismisses the widget.", "A rule this skill never had."]), (e) => e instanceof KnowledgeError && /names 1 item\(s\) the skill's checklist doesn't have.*"A rule this skill never had\."\)\. The QA decision model checked nothing\./.test(e.message));
});

test("the scope file is a JSON list of items; anything else is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kev-scope-"));
  try {
    const f = path.join(dir, "items.json");
    fs.writeFileSync(f, JSON.stringify(ITEMS.slice(0, 2)));
    assert.deepEqual(readItems(f), ITEMS.slice(0, 2));
    fs.writeFileSync(f, JSON.stringify({ items: ITEMS }));
    assert.throws(() => readItems(f), /must be a JSON list of checklist items/);
    fs.writeFileSync(f, "not json");
    assert.throws(() => readItems(f), /isn't a JSON list of checklist items/);
    assert.throws(() => readItems(path.join(dir, "none.json")), /ENOENT/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
