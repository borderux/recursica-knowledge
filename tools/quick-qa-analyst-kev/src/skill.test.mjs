// How the QA decision model reads a skill's checklist. Pure: each test reads a skill's text from a string.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askable, checklist, checklistItems, CONFIRMED_HEADING, IMPACT_TAG, IMPACTS, loadSkill, splitImpact, splitTags } from "./skill.mjs";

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

test("the QA decision model asks the engine about items above the sub-heading only", () => {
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

// The same skill with an impact on every item.
const TAGGED = SKILL.replace("Each widget shows one value.", "Each widget shows one value. `impact: low`")
  .replace("  even in a table row.", "  even in a table row. `impact: high`")
  .replace("The user confirmed the object map.", "The user confirmed the object map. `impact: medium`")
  .replace("  not from a guess.", "  not from a guess. `impact: medium`");

test("the impact tag is the one scripts/lib/skill-sections.mjs states", async () => {
  const shared = await import("../../../scripts/lib/skill-sections.mjs");
  assert.equal(IMPACT_TAG.source, shared.IMPACT_TAG.source);
  assert.deepEqual(IMPACTS, shared.IMPACTS);
  for (const raw of ["One. `impact: low`", "A `code` span. `impact: high`", "No tag.", "A `impact: low` inside."])
    assert.deepEqual(splitImpact(raw), shared.splitImpact(raw));
});

test("the QA decision model reads each item's words without the impact tag, and keeps the impact", () => {
  assert.deepEqual(checklistItems(TAGGED), checklistItems(SKILL));
  assert.deepEqual(
    checklist(TAGGED).map((item) => item.impact),
    ["low", "high", "medium", "medium"],
  );
  const skill = loadSkill({ slug: "recursica-skill-widget", path: "skills/x/SKILL.md", text: TAGGED });
  assert.deepEqual(skill.items, checklistItems(SKILL));
  assert.deepEqual(skill.impacts, ["low", "high", "medium", "medium"]);
  assert.deepEqual(skill.askable, [0, 1]);
});

test("an item with no tag has a null impact", () => {
  assert.deepEqual(checklist(SKILL).map((item) => item.impact), [null, null, null, null]);
});

// The same skill with a flexibility after each impact.
const SCORED = TAGGED.replace("`impact: low`", "`impact: low` `flexibility: 0.2`")
  .replace("`impact: high`", "`impact: high` `flexibility: 0.0`")
  .replace("The user confirmed the object map. `impact: medium`", "The user confirmed the object map. `impact: medium` `flexibility: 1.0`");

test("a flexibility tag is read the way scripts/lib/skill-sections.mjs reads it", async () => {
  const shared = await import("../../../scripts/lib/skill-sections.mjs");
  for (const raw of [
    "One. `impact: low` `flexibility: 0.3`",
    "A `code` span. `impact: high` `flexibility: 1.0`",
    "Zero. `impact: high` `flexibility: 0.0`",
    "Bad value. `impact: low` `flexibility: 0.35`",
    "Wrong order. `flexibility: 0.3` `impact: low`",
    "No flexibility. `impact: low`",
  ]) {
    assert.deepEqual(splitTags(raw), shared.splitTags(raw), raw);
    assert.deepEqual(splitImpact(raw), shared.splitImpact(raw), raw);
  }
});

test("Kev reads each item's words without either tag, and keeps the flexibility", () => {
  assert.deepEqual(checklistItems(SCORED), checklistItems(SKILL));
  assert.deepEqual(
    checklist(SCORED).map((item) => item.impact),
    ["low", "high", "medium", "medium"],
  );
  assert.deepEqual(
    checklist(SCORED).map((item) => item.flexibility),
    [0.2, 0, 1, null],
  );
  const skill = loadSkill({ slug: "recursica-skill-widget", path: "skills/x/SKILL.md", text: SCORED });
  assert.deepEqual(skill.items, checklistItems(SKILL));
  assert.deepEqual(skill.flexibilities, [0.2, 0, 1, null]);
  assert.deepEqual(skill.askable, [0, 1]);
  assert.deepEqual(checklist(SKILL).map((item) => item.flexibility), [null, null, null, null]);
});
