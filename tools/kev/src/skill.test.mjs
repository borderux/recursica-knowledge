// How Kev reads a skill's checklist. Pure: each test reads a skill's text from a string.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askable, checklist, checklistItems, CONFIRMED_HEADING, loadSkill } from "./skill.mjs";

const SKILL = [
  "---",
  "name: recursica-skill-widget",
  "description: Use a widget for x.",
  "---",
  "",
  "## Open questions",
  "",
  "- Count limits.",
  "",
  "## Pre-flight checklist",
  "",
  "Check every item.",
  "",
  "- [ ] Each widget shows one value.",
  "- [ ] No widget is clickable,",
  "  even in a table row.",
  "",
  "### Confirmed with the user, not in the code",
  "",
  "- [ ] The user confirmed the object map.",
  "- [ ] Each label came from the user,",
  "  not from a guess.",
  "",
].join("\n");

test("the sub-heading is the one scripts/lib/skill-sections.mjs states", async () => {
  const { CONFIRMED_HEADING: shared } = await import("../../../scripts/lib/skill-sections.mjs");
  assert.equal(CONFIRMED_HEADING, shared);
});

test("items under the confirmed sub-heading are still checklist items", () => {
  assert.deepEqual(checklistItems(SKILL), [
    "Each widget shows one value.",
    "No widget is clickable, even in a table row.",
    "The user confirmed the object map.",
    "Each label came from the user, not from a guess.",
  ]);
  assert.deepEqual(
    checklist(SKILL).map((item) => item.confirmed),
    [false, false, true, true],
  );
});

test("Kev asks the engine about items above the sub-heading only", () => {
  const skill = loadSkill({ slug: "recursica-skill-widget", path: "skills/x/SKILL.md", text: SKILL });
  assert.equal(skill.items.length, 4);
  assert.deepEqual(skill.askable, [0, 1]);
});

test("a checklist without the sub-heading is asked about in full", () => {
  const text = SKILL.split(`${CONFIRMED_HEADING}\n`).join("");
  const skill = loadSkill({ slug: "recursica-skill-widget", path: "skills/x/SKILL.md", text });
  assert.deepEqual(skill.askable, [0, 1, 2, 3]);
  assert.deepEqual(askable([]), []);
});

test("a heading with other words sets nothing aside", () => {
  const text = SKILL.replace(CONFIRMED_HEADING, "### Confirmed with the user");
  assert.deepEqual(loadSkill({ slug: "s", path: "p", text }).askable, [0, 1, 2, 3]);
});
