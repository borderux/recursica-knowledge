import { test } from "node:test";
import assert from "node:assert/strict";
import { HOLD_MIN, scoreKev, UNSURE_CREDIT } from "./score.mjs";

const item = (item, status, where = null, p = 0.5) => ({ item, status, where, p });
const finding = (skill, checklistItem, line = 10) => ({ skill, checklistItem, file: "src/routes/Users.jsx", line });

// One screen: four UI design reviewer findings, each meeting a different QA decision model verdict, plus one lead the UI design reviewer
// refuted and one item the QA decision model could not check.
const kev = {
  skills: [
    { slug: "recursica-skill-button", items: [
      item("One primary button per page, panel, or modal.", "lead", "routes/Users.jsx:1-40", 0.9),
      item("The button label names the action.", "unsure", "routes/Users.jsx:41-80", 0.3),
      item("A disabled button says why.", "lead", "routes/Users.jsx:81-120", 0.7),
    ] },
    { slug: "recursica-skill-textarea", items: [
      item("The textarea has a visible label.", "clear", null, 0.05),
      item("The focus border shows on focus.", "not-checkable", null, null),
    ] },
  ],
  skipped: [{ slug: "recursica-skill-table", p: 0.1 }],
};
const barb = [
  finding("recursica-skill-button", "One primary button per page, panel, or modal.", 12),
  finding("recursica-skill-button", "The `button label` names the action.", 200),
  finding("recursica-skill-textarea", "The textarea has a visible label."),
  finding("recursica-skill-textarea", "The focus border shows on focus."),
  finding("recursica-skill-table", "A table row that opens a record is clickable."),
  finding("recursica-skill-button", "Checklist text from another skill version."),
];

test("catch gives a lead full credit, an unsure item partial credit, and the rest none", () => {
  const r = scoreKev(kev, barb);
  // five scored findings: lead 1, unsure 0.5, clear 0, not-checkable 0, skipped 0
  assert.equal(r.scores.catch, (1 + UNSURE_CREDIT) / 5);
  assert.equal(r.counts.scored, 5);
  assert.equal(r.counts.unmatched, 1, "a checklist text from another version is not scored");
});

test("hold counts a clear and a skipped skill against the QA decision model and leaves not-checkable out", () => {
  const r = scoreKev(kev, barb);
  // four held-or-not findings: lead 1, unsure 1, clear 0, skipped 0
  assert.equal(r.scores.hold, 2 / 4);
  assert.equal(r.safe, false);
  assert.deepEqual(
    r.findings.map((x) => [x.verdict, x.hold]),
    [["lead", 1], ["unsure", 1], ["clear", 0], ["not-checkable", null], ["skipped", 0]],
  );
});

test("quiet is the share of the QA decision model's leads that the UI design reviewer confirmed", () => {
  const r = scoreKev(kev, barb);
  assert.equal(r.scores.quiet, 1 / 2);
  assert.equal(r.counts.leads, 2);
  assert.equal(r.counts.leadsConfirmed, 1);
  assert.deepEqual(r.leads.filter((l) => !l.confirmed).map((l) => l.it.item), ["A disabled button says why."]);
});

test("a cited range counts as located only when the range holds the UI design reviewer's line", () => {
  const r = scoreKev(kev, barb);
  // the lead's range 1-40 holds line 12; the unsure item's range 41-80 misses line 200
  assert.equal(r.counts.located, 1);
});

test("the QA decision model is safe only when every finding the QA decision model could check was held", () => {
  const held = barb.slice(0, 2);
  const r = scoreKev(kev, held);
  assert.equal(r.scores.hold, 1);
  assert.equal(r.scores.hold >= HOLD_MIN, true);
  assert.equal(r.safe, true);
});

test("a score with nothing behind it is null, and null is never safe", () => {
  const r = scoreKev({ skills: [] }, []);
  assert.deepEqual(r.scores, { catch: null, hold: null, quiet: null });
  assert.equal(r.safe, false);
  const onlyUnchecked = scoreKev(kev, [barb[3]]);
  assert.equal(onlyUnchecked.scores.hold, null);
  assert.equal(onlyUnchecked.scores.catch, 0);
  assert.equal(onlyUnchecked.safe, false);
});

test("a finding that copied the item's impact tag still matches the item", () => {
  const tagged = barb.map((f) => ({ ...f, checklistItem: `${f.checklistItem} \`impact: high\`` }));
  const r = scoreKev(kev, tagged);
  assert.deepEqual(r.scores, scoreKev(kev, barb).scores);
  assert.equal(r.counts.unmatched, 1);
});
