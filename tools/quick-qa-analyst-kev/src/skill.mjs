// Two component headings name the component — "When to use a button" — and are matched by shape;
// the rest are fixed words, as in scripts/lib/skill-sections.mjs. The QA decision model runs on its own and does not
// import from scripts/, so the headings are repeated here.
export const UNCOVERED_HEADING = "Open questions";
// The last block of a checklist may be a sub-list under this sub-heading. Its items are about how
// the design was made, such as what the user confirmed, and no screen's code can show them.
export const CONFIRMED_HEADING = "### Confirmed with the user, not in the code";
// The inventory is the section headed "Variants".
export const INVENTORY = Symbol("inventory");

const titles = (text) => [...text.matchAll(/^## (.+?)[ \t]*$/gm)].map((m) => m[1]);

// The heading `want` names in this skill: an exact title, a RegExp, or INVENTORY.
export function findHeading(text, want) {
  const all = titles(text);
  if (want === INVENTORY) return all.includes("Variants") ? "Variants" : null;
  if (want instanceof RegExp) return all.find((t) => want.test(t)) ?? null;
  return all.includes(want) ? want : null;
}

// Same section rule as the manifest script, so both read a skill the same way. `heading` is
// anything findHeading takes.
export function section(text, heading) {
  const title = findHeading(text, heading);
  if (title === null) return null;
  const start = text.indexOf(`\n## ${title}\n`);
  if (start === -1) return null;
  const from = start + title.length + 5;
  const next = text.indexOf("\n## ", from);
  return next === -1 ? text.slice(from) : text.slice(from, next);
}

// Every checklist item ends with an impact tag, such as `impact: high` in a code span, which says
// how much breaking the item hurts a persona. The tag is not part of the item's words: the QA decision model's labels
// and the UI design reviewer's findings key an item by its text without the tag. scripts/lib/skill-sections.mjs
// states the same tag.
export const IMPACTS = ["high", "medium", "low"];
// An item may also end with a flexibility tag right after the impact, such as `flexibility: 0.3`:
// 0.0 is an objective truth of good UI and UX, and 1.0 is a preference a team may change.
export const IMPACT_TAG = /\s*`impact: (high|medium|low)`(?: `flexibility: (0\.[0-9]|1\.0)`)?\s*$/;

// An item's text without the trailing tags: `{ text, impact, flexibility }`. The impact is null when
// the item has none, and the flexibility is null when it has none, else a number.
export function splitTags(item) {
  const m = item.match(IMPACT_TAG);
  return m
    ? { text: item.slice(0, m.index).trimEnd(), impact: m[1], flexibility: m[2] === undefined ? null : Number(m[2]) }
    : { text: item.trimEnd(), impact: null, flexibility: null };
}

// An item's text without the trailing tags: `{ text, impact }`, impact null when the item has none.
export function splitImpact(item) {
  const { text, impact } = splitTags(item);
  return { text, impact };
}

// Checklist items are "- [ ] ..." with indented continuation lines: `{ text, confirmed, impact }`,
// where `confirmed` marks an item under CONFIRMED_HEADING and `impact` is the item's impact tag,
// stripped from `text`. scripts/check-skill-structure.mjs keeps the sub-list at the end of the
// checklist, so every item after the sub-heading is in the sub-list.
export function checklist(text) {
  const body = section(text, "Pre-flight checklist");
  if (!body) return [];
  const items = [];
  let confirmed = false;
  for (const line of body.split("\n")) {
    if (line.trimEnd() === CONFIRMED_HEADING) confirmed = true;
    else if (/^- \[ \]\s/.test(line)) items.push({ text: line.replace(/^- \[ \]\s+/, "").trim(), confirmed });
    else if (items.length && /^\s+\S/.test(line)) items[items.length - 1].text += " " + line.trim();
  }
  return items.map(({ text: raw, confirmed: c }) => ({ ...splitTags(raw), confirmed: c }));
}

// Every checklist item's text, the confirmed sub-list included.
export function checklistItems(text) {
  return checklist(text).map((item) => item.text);
}

// The indexes into `checklistItems` of the items the QA decision model asks the engine about. The QA decision model sets aside each
// item under CONFIRMED_HEADING without a question, the way it sets aside an item the "checkable
// from source" question rejects.
export function askable(items) {
  return items.flatMap((item, i) => (item.confirmed ? [] : [i]));
}

// A compact version of the skill for per-chunk questions.
export function brief(text, sections, cap) {
  const parts = [];
  for (const h of sections) {
    const body = section(text, h);
    if (body) parts.push(`## ${findHeading(text, h)}\n${body.trim()}`);
  }
  const out = parts.length ? parts.join("\n\n") : text;
  return out.length > cap ? out.slice(0, cap) + "\n…(truncated)" : out;
}

// One skill, from its text as the knowledge server's skill_text gives it.
export function loadSkill({ slug, path, text }) {
  const uncovered = section(text, UNCOVERED_HEADING);
  const desc = (text.match(/^description:\s*(.+)$/m) ?? [])[1] ?? slug;
  const list = checklist(text);
  return {
    slug,
    path,
    text,
    description: desc.trim(),
    items: list.map((item) => item.text),
    impacts: list.map((item) => item.impact),
    flexibilities: list.map((item) => item.flexibility),
    askable: askable(list),
    uncovered: uncovered ? uncovered.trim() : null,
  };
}
