import { test } from "node:test";
import assert from "node:assert/strict";

import { classify, otherFiles } from "./skill-versions.mjs";

const skill = ({
  description = "Rules for the thing.",
  body = "",
  checklist = [],
} = {}) =>
  `---\nname: recursica-skill-thing\ndescription: ${description}\nmetadata:\n  version: 0.1.0\n---\n\n# Thing\n\n## Rules\n\n${body}\n\n## Pre-flight checklist\n\n${checklist.map((c) => `- [ ] ${c}`).join("\n")}\n`;

const base = skill({
  body: "**Never put a form in a card.** A card holds one object.",
  checklist: ["No form is in a card.", "Every card has a peer."],
});

test("an unchanged skill gets no bump", () => {
  assert.equal(classify(base, base), null);
});

test("a wording change is a patch", () => {
  const after = base.replace(
    "A card holds one object.",
    "A card shows one object.",
  );
  assert.deepEqual(classify(base, after), {
    bump: "patch",
    why: "wording only",
  });
});

test("a removed checklist item is major", () => {
  const after = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: ["No form is in a card."],
  });
  assert.equal(classify(base, after).bump, "major");
});

test("a dropped rule word is major", () => {
  const after = base.replace(
    "**Never put a form in a card.**",
    "**Avoid a form in a card.**",
  );
  assert.equal(classify(base, after).bump, "major");
});

test("a rule word that changes form but not count is not major", () => {
  const before = base.replace(
    "**Never put a form in a card.**",
    "**A form must not go in a card.**",
  );
  assert.notEqual(classify(before, base).bump, "major");
});

test("an added checklist item is minor", () => {
  const after = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: [
      "No form is in a card.",
      "Every card has a peer.",
      "Cards come in sets.",
    ],
  });
  assert.equal(classify(base, after).bump, "minor");
});

test("a changed description is minor", () => {
  const after = base.replace(
    "Rules for the thing.",
    "Rules for the thing and its parts.",
  );
  assert.deepEqual(classify(base, after), {
    bump: "minor",
    why: "description changed",
  });
});

test("removal outranks addition when both happen", () => {
  const after = skill({
    description: "A new description.",
    body: "A card holds one object.",
    checklist: [
      "No form is in a card.",
      "Every card has a peer.",
      "Cards come in sets.",
    ],
  });
  assert.equal(classify(base, after).bump, "major");
});

test("a change to the version line alone gets no bump", () => {
  assert.equal(
    classify(base, base.replace("version: 0.1.0", "version: 0.2.0")),
    null,
  );
});

test("a changed file in a skill's folder besides SKILL.md is a patch to that skill", () => {
  const lines = [
    "M\tskills/design-rules/acme-skill/templates/hero/desktop.png",
    "A\tskills/design-rules/acme-skill/templates/hero/phone.png",
    "M\tskills/design-rules/acme-skill/SKILL.md",
    "M\tskills/meta/GLOSSARY.md",
    "D\tskills/components/gone-skill/notes.md",
  ];
  const exists = (dir) => dir !== "skills/components/gone-skill";
  assert.deepEqual(otherFiles(lines, exists), {
    "acme-skill": {
      bump: "patch",
      why: "2 other file(s) in the skill's folder changed",
    },
  });
});

test("an impact added to every item is minor, and the reason names the impacts", () => {
  const after = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: ["No form is in a card. `impact: medium`", "Every card has a peer. `impact: low`"],
  });
  assert.deepEqual(classify(base, after), {
    bump: "minor",
    why: "impact added or changed on 2 checklist item(s)",
  });
});

test("a changed impact is minor, and a reworded item keeps its count", () => {
  const tagged = (a, b) =>
    skill({
      body: "**Never put a form in a card.** A card holds one object.",
      checklist: [`No form is in a card. \`impact: ${a}\``, `Every card has a peer. \`impact: ${b}\``],
    });
  assert.deepEqual(classify(tagged("medium", "low"), tagged("high", "low")), {
    bump: "minor",
    why: "impact added or changed on 1 checklist item(s)",
  });
  const reworded = tagged("medium", "low").replace("has a peer", "sits beside a peer");
  assert.equal(classify(tagged("medium", "low"), reworded).bump, "patch");
});

test("an item removed while impacts are added is still major", () => {
  const after = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: ["No form is in a card. `impact: medium`"],
  });
  assert.equal(classify(base, after).bump, "major");
});

test("a flexibility added to every item is minor, and the reason names the flexibilities", () => {
  const tagged = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: ["No form is in a card. `impact: medium`", "Every card has a peer. `impact: low`"],
  });
  const scored = skill({
    body: "**Never put a form in a card.** A card holds one object.",
    checklist: [
      "No form is in a card. `impact: medium` `flexibility: 0.2`",
      "Every card has a peer. `impact: low` `flexibility: 0.8`",
    ],
  });
  assert.deepEqual(classify(tagged, scored), {
    bump: "minor",
    why: "flexibility added or changed on 2 checklist item(s)",
  });
  assert.equal(classify(scored, scored), null);
});
