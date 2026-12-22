/**
 * The headings of a component skill, and how to find each section.
 *
 * Most headings are fixed words: "Variants", "Rules", "Related skills". Two name the component —
 * "When to use a button", "When not to use a button" — so they are matched by shape.
 */

export const LOAD_HEADING = "Related skills";
export const IF_USED_HEADING = "### Only if used on the same screen";
export const UNCOVERED_HEADING = "Open questions";
export const CHECKLIST_HEADING = "Pre-flight checklist";
/**
 * The sub-heading of the last block in `## Pre-flight checklist`. The items under the sub-heading
 * are about how the design was made: what the user confirmed or asked, the object map, where a
 * decision came from. No screen's code can show them, so a code check such as the QA decision model sets them aside.
 * The items are still checklist items, and every count of a skill's items counts them.
 */
export const CONFIRMED_HEADING = "### Confirmed with the user, not in the code";

/**
 * Every checklist item ends with an impact tag, a code span such as `` `impact: high` ``, after
 * one space at the end of the item's last line. The impact says how much breaking the item hurts
 * a persona, and a review weighs each finding by the impact. The tag is not part of the item's
 * text: code that matches an item word for word, such as the QA decision model's labels, reads the text without it.
 */
export const IMPACTS = ["high", "medium", "low"];
/**
 * An item may also carry a flexibility tag, a code span right after the impact, such as
 * `` `flexibility: 0.3` ``. The flexibility says how far a team may change the item and still
 * follow good UI and UX practice: 0.0 is an objective truth, and 1.0 is a preference that
 * different teams may follow or change. The value is a number from 0.0 to 1.0 with one decimal.
 * The tag is optional, and like the impact it is not part of the item's text.
 */
export const FLEXIBILITY_TAG = /`flexibility: (0\.[0-9]|1\.0)`/;
/** The tags at the end of an item, with the space before them: an impact, then a flexibility if any. */
export const IMPACT_TAG =
  /\s*`impact: (high|medium|low)`(?: `flexibility: (0\.[0-9]|1\.0)`)?\s*$/;

/**
 * An item's text without the trailing tags: `{ text, impact, flexibility }`. The impact is null when
 * the item has no tag, and the flexibility is null when it has no flexibility tag, else a number.
 */
export function splitTags(item) {
  const m = item.match(IMPACT_TAG);
  return m
    ? {
        text: item.slice(0, m.index).trimEnd(),
        impact: m[1],
        flexibility: m[2] === undefined ? null : Number(m[2]),
      }
    : { text: item.trimEnd(), impact: null, flexibility: null };
}

/** An item's text without the trailing tags: `{ text, impact }`, impact null when untagged. */
export function splitImpact(item) {
  const { text, impact } = splitTags(item);
  return { text, impact };
}

/**
 * The items of a skill's `## Pre-flight checklist`: `{ line, text, confirmed, impact, flexibility }`, with
 * `line` 1-based. An item is a "- [ ] …" line and the indented lines that continue the item, and
 * `text` joins the lines with single spaces. `confirmed` marks an item under CONFIRMED_HEADING.
 * The impact and flexibility tags are stripped from `text` and returned as `impact` and `flexibility`.
 */
export function checklistItems(text) {
  const head = h2s(text).find((h) => h.title === CHECKLIST_HEADING);
  if (!head) return [];
  const lines = text.split("\n");
  const next = h2s(text).find((h) => h.line > head.line);
  const end = next ? next.line - 1 : lines.length;
  const items = [];
  let confirmed = false;
  let current = null;
  for (let i = head.line; i < end; i++) {
    const l = lines[i];
    if (l.trimEnd() === CONFIRMED_HEADING) {
      confirmed = true;
      current = null;
    } else if (/^- \[ \]\s/.test(l)) {
      current = { line: i + 1, raw: l.replace(/^- \[ \]\s+/, "").trim(), confirmed };
      items.push(current);
    } else if (current && /^\s+\S/.test(l)) {
      current.raw += " " + l.trim();
    } else if (l.trim()) {
      current = null;
    }
  }
  return items.map(({ line, raw, confirmed: c }) => ({
    line,
    ...splitTags(raw),
    confirmed: c,
  }));
}

/** The nine sections of a component skill, in order. */
export const COMPONENT_ROLES = [
  {
    role: "use",
    label: "When to use <a component>",
    match: (t) => /^When to use .+/.test(t),
  },
  {
    role: "avoid",
    label: "When not to use <a component>",
    match: (t) => /^When not to use .+/.test(t),
  },
  {
    role: "inventory",
    label: "Variants",
    match: (t) => t === "Variants",
  },
  {
    role: "rules",
    label: "Rules",
    match: (t) => t === "Rules",
  },
  {
    role: "accessibility",
    label: "Accessibility",
    match: (t) => t === "Accessibility",
  },
  {
    role: "styling",
    label: "Styling set by tokens",
    match: (t) => t === "Styling set by tokens",
  },
  { role: "load", label: LOAD_HEADING, match: (t) => t === LOAD_HEADING },
  {
    role: "uncovered",
    label: UNCOVERED_HEADING,
    match: (t) => t === UNCOVERED_HEADING,
  },
  {
    role: "checklist",
    label: CHECKLIST_HEADING,
    match: (t) => t === CHECKLIST_HEADING,
  },
];

/** Every `## ` heading outside fenced code: `{ title, line, index }`, line 1-based, index in text. */
export function h2s(text) {
  const out = [];
  let fenced = false;
  let index = 0;
  text.split("\n").forEach((l, i) => {
    if (/^\s*```/.test(l)) fenced = !fenced;
    const m = !fenced && l.match(/^## (.+?)\s*$/);
    if (m) out.push({ title: m[1], line: i + 1, index });
    index += l.length + 1;
  });
  return out;
}

/** The heading that plays `role` in a component skill, or undefined. */
export function headingFor(text, role) {
  const heads = h2s(text);
  const r = COMPONENT_ROLES.find((x) => x.role === role);
  return heads.find((h) => r.match(h.title));
}

/** The body of the section that plays `role`, without its heading, or "" if there is none. */
export function sectionBody(text, role) {
  const heads = h2s(text);
  const h = headingFor(text, role);
  if (!h) return "";
  const next = heads.find((x) => x.index > h.index);
  const start = text.indexOf("\n", h.index) + 1;
  return text.slice(start, next ? next.index : text.length);
}

/**
 * The number of checklist items whose impact was added or changed between two versions of a
 * skill. Items are matched by their text without the impact tag, so a new impact on an unchanged
 * item counts, and a reworded item counts as a different item.
 */
export function impactChanges(before, after) {
  const was = new Map(checklistItems(before).map((i) => [i.text, i.impact]));
  return checklistItems(after).filter(
    (i) => was.has(i.text) && i.impact && was.get(i.text) !== i.impact,
  ).length;
}

/**
 * The number of checklist items whose flexibility was added or changed between two versions of a
 * skill, matched by text as `impactChanges` matches. Removing a flexibility tag does not count.
 */
export function flexibilityChanges(before, after) {
  const was = new Map(checklistItems(before).map((i) => [i.text, i.flexibility]));
  return checklistItems(after).filter(
    (i) => was.has(i.text) && i.flexibility !== null && was.get(i.text) !== i.flexibility,
  ).length;
}
