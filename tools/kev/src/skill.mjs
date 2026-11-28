// Two component headings name the component — "When to use a button" — and are matched by shape;
// the rest are fixed words, as in scripts/lib/skill-sections.mjs. Kev runs on its own and does not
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

// Checklist items are "- [ ] ..." with indented continuation lines: `{ text, confirmed }`, where
// `confirmed` marks an item under CONFIRMED_HEADING. scripts/check-skill-structure.mjs keeps that
// sub-list at the end of the checklist, so every item after the sub-heading is in the sub-list.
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
  return items;
}

// Every checklist item's text, the confirmed sub-list included.
export function checklistItems(text) {
  return checklist(text).map((item) => item.text);
}

// The indexes into `checklistItems` of the items Kev asks the engine about. Kev sets aside each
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
    askable: askable(list),
    uncovered: uncovered ? uncovered.trim() : null,
  };
}
