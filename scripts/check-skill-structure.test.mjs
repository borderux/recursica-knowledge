/**
 * Tests for the skill structure check.
 *
 * The table tests are built from the two defects that shipped: a two-column table with a
 * three-column separator, and a table with a paragraph directly under it. Both passed the
 * formatting hook, rendered wrongly on GitHub, and went unnoticed across 18 skills.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkFrontmatter,
  checkComponentShape,
  checkReferences,
  checkTables,
  cells,
  checkAll,
  checkLoadLinks,
  checkConfirmedList,
  checkImpacts,
  COMPONENT_ROLES,
} from "./check-skill-structure.mjs";
import {
  checklistItems,
  flexibilityChanges,
  splitImpact,
  splitTags,
} from "./lib/skill-sections.mjs";

const fm = (body) => `---\n${body}\n---\n\n# X\n`;
const component = (sections) =>
  sections.map((s) => `## ${s}\n\nText.\n`).join("\n");
const a11y =
  "## Accessibility\n\n### Screen readers\n\n- a\n\n### Keyboard and non-mouse navigation\n\n- b\n";
/** A heading of each role, the way a skill about a widget writes them. */
const SECTIONS = [
  "When to use a widget",
  "When not to use a widget",
  "Variants",
  "Rules",
  "Accessibility",
  "Styling set by tokens",
  "Related skills",
  "Open questions",
  "Pre-flight checklist",
];
const full = () =>
  SECTIONS.map((s) =>
    s === "Accessibility" ? a11y : `## ${s}\n\nText.\n`,
  ).join("\n");

test("frontmatter: a matching name and a short description pass", () => {
  assert.deepEqual(
    checkFrontmatter(
      fm("name: recursica-skill-x\ndescription: Use it — for x."),
      "recursica-skill-x",
    ),
    [],
  );
});

test("frontmatter: an unquoted colon-space breaks YAML, and the check says so", () => {
  const [p] = checkFrontmatter(
    fm("name: recursica-skill-x\ndescription: Use it: for x: and y"),
    "recursica-skill-x",
  );
  assert.match(p.message, /not valid YAML/);
});

test("frontmatter: a name that differs from the folder, and an over-long description, are reported", () => {
  const long = "a".repeat(1025);
  const messages = checkFrontmatter(
    fm(`name: recursica-skill-y\ndescription: ${long}`),
    "recursica-skill-x",
  ).map((p) => p.message);
  assert.equal(messages.length, 2);
  assert.match(messages[0], /folder is "recursica-skill-x"/);
  assert.match(messages[1], /1025 characters; the house limit is 450/);
});

test("component shape: the test fixture names one heading per role, in order", () => {
  assert.equal(SECTIONS.length, COMPONENT_ROLES.length);
  COMPONENT_ROLES.forEach((r, i) => {
    assert.ok(r.match(SECTIONS[i]), `${r.role}: ${SECTIONS[i]}`);
  });
});

test("component shape: all nine sections in order, extra sections between them allowed", () => {
  // Between "When not to use" and the inventory, as the card skill has.
  const text = full().replace(
    "## Variants",
    "## An extra section\n\nText.\n\n## Variants",
  );
  assert.deepEqual(checkComponentShape(text), []);
});

test("component shape: a missing Variants section is reported", () => {
  const missing = checkComponentShape(
    full().replace("## Variants\n\nText.\n", ""),
  ).map((p) => p.message);
  assert.equal(missing.length, 1, missing.join("\n"));
  assert.match(missing[0], /missing section `## Variants`/);
});

test("component shape: a missing section and a swapped pair are both reported", () => {
  const order = [...SECTIONS];
  [order[3], order[5]] = [order[5], order[3]];
  const swapped = checkComponentShape(
    component(order.filter((s) => s !== "Accessibility")) + a11y,
  );
  assert.ok(swapped.some((p) => /out of order/.test(p.message)));
  const missing = checkComponentShape(
    full().replace("## Related skills\n\nText.\n", ""),
  );
  assert.deepEqual(
    missing.map((p) => p.message),
    ["missing section `## Related skills`"],
  );
});

test("component shape: Accessibility needs exactly its two subsections", () => {
  const text = full().replace(
    "### Keyboard and non-mouse navigation",
    "### Keyboard",
  );
  assert.match(
    checkComponentShape(text)[0].message,
    /found `### Screen readers`, `### Keyboard`/,
  );
});

test("references: an unknown skill name and a broken relative link are reported; code is skipped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "structure-"));
  const file = path.join(dir, "SKILL.md");
  fs.writeFileSync(path.join(dir, "real.md"), "");
  const text =
    "See `recursica-skill-real` and `recursica-skill-gone`, [ok](real.md), [bad](nope.md), [web](https://x.y).\n```\nrecursica-skill-in-code\n```\n";
  const messages = checkReferences(
    text,
    file,
    new Set(["recursica-skill-real"]),
  ).map((p) => p.message);
  assert.deepEqual(messages, [
    "`recursica-skill-gone` is not a skill",
    "link target `nope.md` does not exist",
  ]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cells splits on unescaped pipes only, the way GitHub does", () => {
  assert.equal(cells("| a | b |"), 2);
  assert.equal(cells("| a \\| b | c |"), 2);
  assert.equal(
    cells("| `x|y` | c |"),
    3,
    "a pipe inside a code span still splits a GitHub table cell",
  );
});

test("tables: the separator-count defect that shipped in 18 skills is caught", () => {
  const [p] = checkTables("| A | B |\n| --- | --- | --- |\n| 1 | 2 |\n");
  assert.match(p.message, /separator row has 3 cells, header has 2/);
});

test("tables: a paragraph straight after a table is caught", () => {
  const [p] = checkTables(
    "| A | B |\n| --- | --- |\n| 1 | 2 |\n**Next paragraph.**\n",
  );
  assert.equal(p.line, 4);
  assert.match(p.message, /no blank line after the table/);
});

test("tables: a short row, and pipes with no separator, are caught; a correct table is not", () => {
  assert.match(
    checkTables("| A | B |\n| --- | --- |\n| 1 |\n")[0].message,
    /row has 1 cells/,
  );
  assert.match(
    checkTables("| not | a table |\n| still | not |\n")[0].message,
    /no separator row/,
  );
  assert.deepEqual(
    checkTables("| A | B |\n| :-- | --: |\n| 1 | 2 |\n\nText.\n"),
    [],
  );
});

test("every skill in the repository passes", () => {
  const { skills, problems } = checkAll();
  assert.ok(skills >= 60, `expected the whole family, read ${skills}`);
  assert.deepEqual(
    problems.map((p) => `${p.file}:${p.line} ${p.message}`),
    [],
  );
});

test("Related skills: a link, a stray heading, and a design-rules skill under 'only if used' are caught", () => {
  const comps = new Set(["recursica-skill-card"]);
  const ok =
    "## Related skills\n\n- `recursica-skill-forms` — why.\n\n### Only if used on the same screen\n\n- `recursica-skill-card` — alt.\n\n## Open questions\n\n### Not checked\n";
  assert.deepEqual(checkLoadLinks(ok, comps), []);
  const bad =
    "## Related skills\n\n- [`recursica-skill-forms`](../forms/SKILL.md) — why.\n\n### Maybe\n\n### Only if used on the same screen\n\n- `recursica-skill-tables` — rules.\n";
  const messages = checkLoadLinks(bad, comps).map((p) => p.message);
  assert.equal(messages.length, 3, messages.join("\n"));
});

const CONFIRMED = "### Confirmed with the user, not in the code";
/** A skill whose checklist ends with `tail`, and an Open questions section before the checklist. */
const withChecklist = (tail, after = "") =>
  `## Open questions\n\n- Count limits.\n\n## Pre-flight checklist\n\nCheck every item.\n\n- [ ] Each badge shows a status.\n\n${tail}${after}`;
const messages = (text) => checkConfirmedList(text).map((p) => p.message);

test("confirmed sub-list: a checklist without the sub-list, and one ending with it, pass", () => {
  assert.deepEqual(messages(withChecklist("")), []);
  assert.deepEqual(
    messages(
      withChecklist(
        `${CONFIRMED}\n\n- [ ] The user confirmed the object map.\n- [ ] Each label came from the user,\n  not from a guess.\n`,
      ),
    ),
    [],
  );
  assert.deepEqual(
    messages(
      withChecklist(
        `${CONFIRMED}\n\n- [ ] The user confirmed the object map.\n`,
        "\n## Notes\n\nText.\n",
      ),
    ),
    [],
  );
});

test("confirmed sub-list: outside the checklist, it is refused", () => {
  const text = `## Rules\n\n${CONFIRMED}\n\n- [ ] The user confirmed the object map.\n\n${withChecklist("")}`;
  const [p, ...rest] = checkConfirmedList(text);
  assert.equal(rest.length, 0);
  assert.equal(p.line, 3);
  assert.match(p.message, /is outside `## Pre-flight checklist`/);
});

test("confirmed sub-list: with no items, it is refused", () => {
  assert.match(
    messages(withChecklist(`${CONFIRMED}\n`)).join("\n"),
    /has no `- \[ \]` items/,
  );
  assert.match(
    messages(withChecklist(`${CONFIRMED}\n\n- A plain bullet.\n`)).join("\n"),
    /has no `- \[ \]` items/,
  );
});

test("confirmed sub-list: other content after the items in the checklist is refused", () => {
  for (const after of [
    "\nCheck these with the user.\n",
    "\n- [x] A ticked item.\n",
    "\n```\ncode\n```\n",
    "\n### More items\n\n- [ ] One more.\n",
  ]) {
    const text = withChecklist(
      `${CONFIRMED}\n\n- [ ] The user confirmed the object map.\n${after}`,
    );
    assert.match(
      messages(text).join("\n"),
      /other content follows the items/,
      JSON.stringify(after),
    );
  }
});

test("confirmed sub-list: twice in one checklist is refused", () => {
  const item = "\n\n- [ ] The user confirmed the object map.\n\n";
  const text = withChecklist(`${CONFIRMED}${item}${CONFIRMED}${item}`);
  assert.match(messages(text).join("\n"), /appears more than once/);
});

test("confirmed sub-list: another sub-heading in the checklist is refused", () => {
  const text = withChecklist(
    "### Confirmed with the user\n\n- [ ] The user confirmed the object map.\n",
  );
  assert.match(
    messages(text).join("\n"),
    /unexpected heading in `## Pre-flight checklist`/,
  );
});

test("confirmed sub-list: the heading inside a code block is not a heading", () => {
  const text = `## Rules\n\n\`\`\`\n${CONFIRMED}\n\`\`\`\n\n${withChecklist("")}`;
  assert.deepEqual(messages(text), []);
});

/** A checklist holding `items`, each a raw item line or lines, under `## Pre-flight checklist`. */
const checklistOf = (...items) =>
  `## Rules\n\nText.\n\n## Pre-flight checklist\n\nCheck every item.\n\n${items.join("\n")}\n\n## After\n\nText.\n`;
const impactMessages = (text) => checkImpacts(text).map((p) => p.message);

test("impact: an item tagged at the end of its last line passes, the confirmed sub-list included", () => {
  const text = checklistOf(
    "- [ ] Each badge shows a status. `impact: medium`",
    "- [ ] No badge is clickable,\n  even in a table row. `impact: high`",
    `\n${CONFIRMED}\n`,
    "- [ ] The user confirmed the object map. `impact: low`",
  );
  assert.deepEqual(impactMessages(text), []);
});

test("impact: an item with no tag is refused, on the item's last line", () => {
  const problems = checkImpacts(
    checklistOf("- [ ] Each badge shows a status. `impact: low`", "- [ ] No badge is clickable,\n  even in a row."),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /has no impact/);
  assert.equal(problems[0].line, 11);
});

test("impact: two tags, an unknown value, and a tag before the end are refused", () => {
  assert.match(
    impactMessages(checklistOf("- [ ] One badge. `impact: low` `impact: high`")).join("\n"),
    /2 impact tags/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge. `impact: critical`")).join("\n"),
    /unknown impact `impact: critical`/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge. `Impact: High`")).join("\n"),
    /unknown impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge `impact: low` per row.")).join("\n"),
    /not the last thing/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge `impact: low`\n  per row.")).join("\n"),
    /not the last thing/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge.  `impact: low`")).join("\n"),
    /not the last thing/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge.`impact: low`")).join("\n"),
    /not the last thing/,
  );
});

test("impact: a list outside the checklist needs no tag", () => {
  const text = `## Rules\n\n- [ ] A task list in the rules.\n\n${checklistOf("- [ ] One badge. `impact: low`")}`;
  assert.deepEqual(impactMessages(text), []);
});

test("impact: the parser strips the tag from the text and returns the impact", () => {
  const text = checklistOf(
    "- [ ] Each badge shows a status. `impact: medium`",
    "- [ ] No badge is clickable,\n  even in a table row. `impact: high`",
    `\n${CONFIRMED}\n`,
    "- [ ] The user confirmed the object map. `impact: low`",
  );
  assert.deepEqual(
    checklistItems(text).map(({ text: t, impact, confirmed }) => [t, impact, confirmed]),
    [
      ["Each badge shows a status.", "medium", false],
      ["No badge is clickable, even in a table row.", "high", false],
      ["The user confirmed the object map.", "low", true],
    ],
  );
  assert.deepEqual(splitImpact("A `code` span stays. `impact: low`"), {
    text: "A `code` span stays.",
    impact: "low",
  });
  assert.deepEqual(splitImpact("No tag here."), { text: "No tag here.", impact: null });
  assert.deepEqual(splitImpact("A tag `impact: low` in the middle."), {
    text: "A tag `impact: low` in the middle.",
    impact: null,
  });
});

test("flexibility: a flexibility right after the impact passes, with or without one on other items", () => {
  const text = checklistOf(
    "- [ ] Each badge shows a status. `impact: medium` `flexibility: 0.3`",
    "- [ ] No badge is clickable,\n  even in a table row. `impact: high` `flexibility: 0.0`",
    "- [ ] Badges sit in a row. `impact: low` `flexibility: 1.0`",
    "- [ ] An item scored later. `impact: low`",
    "",
    CONFIRMED,
    "",
    "- [ ] The user confirmed the object map. `impact: low` `flexibility: 0.7`",
  );
  assert.deepEqual(impactMessages(text), []);
});

test("flexibility: every value that is not one decimal from 0.0 to 1.0 is refused", () => {
  for (const bad of ["0.35", "1", "0", "1.1", "-0.1", ".5", "0.5.1", "high", "", "00.5", "1.00"]) {
    const messages = impactMessages(
      checklistOf(`- [ ] One badge. \`impact: low\` \`flexibility: ${bad}\``),
    ).join("\n");
    assert.match(messages, /unknown flexibility/, `flexibility: ${bad}`);
    assert.match(messages, /such as `flexibility: 0\.3`/);
  }
  assert.match(
    impactMessages(checklistOf("- [ ] One badge. `impact: low` `Flexibility: 0.3`")).join("\n"),
    /unknown flexibility/,
  );
});

test("flexibility: two tags, a tag before the impact, a tag alone, and a wrong gap are refused", () => {
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: low` `flexibility: 0.1` `flexibility: 0.2`")).join("\n"),
    /2 flexibility tags/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `flexibility: 0.3` `impact: low`")).join("\n"),
    /not right after the impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One badge `flexibility: 0.3` per row. `impact: low`")).join("\n"),
    /not right after the impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: low`  `flexibility: 0.3`")).join("\n"),
    /not right after the impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: low`\n  `flexibility: 0.3`")).join("\n"),
    /not right after the impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `flexibility: 0.3`")).join("\n"),
    /has no impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: low` `flexibility: 0.3` and more.")).join("\n"),
    /not right after the impact/,
  );
});

test("flexibility: a bad impact is still refused when a flexibility follows it", () => {
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: critical` `flexibility: 0.3`")).join("\n"),
    /unknown impact/,
  );
  assert.match(
    impactMessages(checklistOf("- [ ] One. `impact: low` `impact: high` `flexibility: 0.3`")).join("\n"),
    /2 impact tags/,
  );
});

test("flexibility: the parser strips both tags and returns the flexibility as a number", () => {
  assert.deepEqual(splitTags("A `code` span stays. `impact: low` `flexibility: 0.3`"), {
    text: "A `code` span stays.",
    impact: "low",
    flexibility: 0.3,
  });
  assert.deepEqual(splitTags("Scored zero. `impact: high` `flexibility: 0.0`"), {
    text: "Scored zero.",
    impact: "high",
    flexibility: 0,
  });
  assert.deepEqual(splitTags("No flexibility. `impact: low`"), {
    text: "No flexibility.",
    impact: "low",
    flexibility: null,
  });
  assert.deepEqual(splitTags("No tags."), { text: "No tags.", impact: null, flexibility: null });
  // A flexibility is only a tag when the impact comes first and both end the item.
  assert.equal(splitTags("One. `flexibility: 0.3` `impact: low`").flexibility, null);
  assert.deepEqual(splitImpact("One. `impact: low` `flexibility: 0.3`"), { text: "One.", impact: "low" });
  const items = checklistItems(
    checklistOf("- [ ] Each badge shows a status. `impact: medium` `flexibility: 0.3`", "- [ ] Two. `impact: low`"),
  );
  assert.deepEqual(
    items.map(({ text, impact, flexibility }) => [text, impact, flexibility]),
    [
      ["Each badge shows a status.", "medium", 0.3],
      ["Two.", "low", null],
    ],
  );
});

test("flexibility: a flexibility added or changed is counted, and an unchanged or removed one is not", () => {
  const list = (a, b) =>
    checklistOf(`- [ ] One. \`impact: low\`${a}`, `- [ ] Two. \`impact: high\`${b}`);
  const none = list("", "");
  const some = list(" `flexibility: 0.1`", " `flexibility: 0.9`");
  assert.equal(flexibilityChanges(none, some), 2);
  assert.equal(flexibilityChanges(some, some), 0);
  assert.equal(flexibilityChanges(some, list(" `flexibility: 0.2`", " `flexibility: 0.9`")), 1);
  assert.equal(flexibilityChanges(some, none), 0);
  assert.equal(flexibilityChanges(none, checklistOf("- [ ] Reworded. `impact: low` `flexibility: 0.5`")), 0);
});
