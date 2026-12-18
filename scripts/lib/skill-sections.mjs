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
/** The impact tag at the end of an item, with the space before it. */
export const IMPACT_TAG = /\s*`impact: (high|medium|low)`\s*$/;

/** An item's text without the trailing impact tag: `{ text, impact }`, impact null when untagged. */
export function splitImpact(item) {
  const m = item.match(IMPACT_TAG);
  return m
    ? { text: item.slice(0, m.index).trimEnd(), impact: m[1] }
    : { text: item.trimEnd(), impact: null };
}

/**
 * The items of a skill's `## Pre-flight checklist`: `{ line, text, confirmed, impact }`, with
 * `line` 1-based. An item is a "- [ ] …" line and the indented lines that continue the item, and
 * `text` joins the lines with single spaces. `confirmed` marks an item under CONFIRMED_HEADING.
 * The impact tag is stripped from `text` and returned as `impact`.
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
    ...splitImpact(raw),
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
