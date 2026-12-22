#!/usr/bin/env node
/**
 * The structural rules AGENT.md states for skills, checked instead of remembered.
 *
 * Each of these was a sentence a reviewer had to recall: frontmatter that parses, a `name` that
 * matches its folder, a description under the limit, the nine sections of a component skill in
 * order, cross-references that point at something real. All of them held when this was written —
 * except tables. Nineteen of them rendered as raw pipes for months, through a formatting hook that
 * ran on every commit, because a two-column table with a three-column separator is valid enough
 * for a formatter and invalid for GitHub. So the table rules are the ones with a known history.
 *
 *   node scripts/check-skill-structure.mjs      # exit 1 on any problem
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import {
  CHECKLIST_HEADING,
  COMPONENT_ROLES,
  CONFIRMED_HEADING,
  IF_USED_HEADING,
  IMPACTS,
  LOAD_HEADING,
  h2s,
  headingFor,
} from "./lib/skill-sections.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS = path.join(ROOT, "skills");

/**
 * AGENT.md, "The shape of a component skill": the nine sections, by role. Two headings name the
 * component ("When to use a button"), so they are matched by shape; the rest are fixed words.
 * Other `##` sections may sit between them.
 */
export { COMPONENT_ROLES };
export const ACCESSIBILITY_SUBSECTIONS = [
  "Screen readers",
  "Keyboard and non-mouse navigation",
];
export const DESCRIPTION_LIMIT = 1024;
/**
 * The house limit, well under the format's. A description is loaded to choose a skill — every
 * session in some hosts, every list_skills call over MCP — so its length is paid whether or not
 * the skill is used. They were cut from about 950 characters to about 350 with no loss in
 * routing (scripts/routing-eval.mjs), and this keeps them there.
 */
export const DESCRIPTION_TARGET = 450;

/** Every skill: `{ slug, category, file }`, found the way the packager and MCP server find them. */
export function listSkills(dir = SKILLS) {
  const out = [];
  const walk = (d, category) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(d, entry.name);
      const file = path.join(full, "SKILL.md");
      if (fs.existsSync(file)) out.push({ slug: entry.name, category, file });
      else walk(full, entry.name);
    }
  };
  walk(dir, null);
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Blank out fenced code, keeping line numbers, so examples inside it are not checked. */
function withoutCode(lines) {
  let fenced = false;
  return lines.map((l) => {
    if (/^\s*```/.test(l)) {
      fenced = !fenced;
      return "";
    }
    return fenced ? "" : l;
  });
}

/** Frontmatter: parses, has a `name` equal to the folder, and a description within the limit. */
export function checkFrontmatter(text, slug) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return [{ line: 1, message: "no frontmatter block" }];
  let data;
  try {
    data = YAML.parse(m[1]);
  } catch (e) {
    return [
      {
        line: 1,
        message: `frontmatter is not valid YAML — ${e.message.split("\n")[0]}`,
      },
    ];
  }
  const problems = [];
  if (data?.name !== slug)
    problems.push({
      line: 1,
      message: `frontmatter \`name\` is "${data?.name}", but the folder is "${slug}"`,
    });
  if (typeof data?.description !== "string" || !data.description.trim()) {
    problems.push({ line: 1, message: "frontmatter has no `description`" });
  } else if (data.description.length > DESCRIPTION_TARGET) {
    problems.push({
      line: 1,
      message: `\`description\` is ${data.description.length} characters; the house limit is ${DESCRIPTION_TARGET} (the format allows ${DESCRIPTION_LIMIT}) — say what it covers, when to use it, and what to use instead, then rerun scripts/routing-eval.mjs`,
    });
  }
  return problems;
}

/**
 * Where each role's heading sits in a component skill's `##` headings: `{ role, label, at }`, with
 * `at` the index into `h2s(text)`, or -1 when the skill has no such section.
 */
export function locateRoles(text) {
  const heads = h2s(text);
  return COMPONENT_ROLES.map((r) => ({
    ...r,
    at: heads.findIndex((h) => r.match(h.title)),
  }));
}

/** A component skill has the nine sections in order, and Accessibility has its two subsections. */
export function checkComponentShape(text) {
  const lines = withoutCode(text.split("\n"));
  const problems = [];
  const heads = h2s(text);
  const roles = locateRoles(text);
  for (const r of roles) {
    if (r.at >= 0) continue;
    problems.push({
      line: 1,
      message: `missing section \`## ${r.label}\``,
    });
  }
  const found = roles.filter((r) => r.at >= 0);
  const inOrder = [...found].sort((x, y) => x.at - y.at);
  const first = inOrder.find((r, i) => r !== found[i]);
  if (first) {
    const expected = found[inOrder.indexOf(first)];
    problems.push({
      line: heads[first.at].line,
      message: `sections are out of order — expected \`## ${expected.label}\` here`,
    });
  }
  const a11y = heads.find((h) => h.title === "Accessibility");
  if (a11y) {
    const next = heads.find((h) => h.line > a11y.line);
    const sub = lines
      .slice(a11y.line, next ? next.line - 1 : lines.length)
      .map((l) => l.match(/^### (.+?)\s*$/)?.[1])
      .filter(Boolean);
    if (sub.join("\n") !== ACCESSIBILITY_SUBSECTIONS.join("\n")) {
      problems.push({
        line: a11y.line,
        message: `\`## Accessibility\` should hold exactly ${ACCESSIBILITY_SUBSECTIONS.map((s) => `\`### ${s}\``).join(" and ")}, in that order — found ${sub.length ? sub.map((s) => `\`### ${s}\``).join(", ") : "none"}`,
      });
    }
  }
  return problems;
}

/** Every `recursica-skill-*` name and every relative link resolves to something on disk. */
export function checkReferences(text, file, slugs) {
  const problems = [];
  const lines = text.split("\n");
  const body = withoutCode(lines);
  body.forEach((l, i) => {
    for (const m of l.matchAll(/recursica-skill-[a-z0-9-]*[a-z0-9]/g)) {
      if (!slugs.has(m[0]))
        problems.push({ line: i + 1, message: `\`${m[0]}\` is not a skill` });
    }
    for (const m of l.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split("#")[0];
      if (!target || /^[a-z]+:/i.test(target)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(file), target))) {
        problems.push({
          line: i + 1,
          message: `link target \`${m[1]}\` does not exist`,
        });
      }
    }
  });
  return problems;
}

/**
 * A component's `## Related skills`: skill names only, and its "only if used" list names other
 * components. A design-rules skill there would be skipped by every loader, and a component's
 * rules would arrive without the design rules that govern them.
 */
export function checkLoadLinks(text, components) {
  const head = h2s(text).find((h) => h.title === LOAD_HEADING);
  if (!head) return [];
  const line0 = head.line;
  const rest = text.slice(head.index);
  const end = rest.slice(1).search(/^## /m);
  const body = end < 0 ? rest : rest.slice(0, end + 1);
  const problems = [];
  let conditional = false;
  body.split("\n").forEach((l, i) => {
    if (l.startsWith("### ")) {
      conditional = l.trim() === IF_USED_HEADING;
      if (!conditional)
        problems.push({
          line: line0 + i,
          message: `unexpected heading in \`## ${LOAD_HEADING}\` — the only one allowed is \`${IF_USED_HEADING}\``,
        });
    }
    if (/\]\(/.test(l))
      problems.push({
        line: line0 + i,
        message: `a link in \`## ${LOAD_HEADING}\` — write the skill name alone; a relative path means nothing outside this repository`,
      });
    if (conditional) {
      for (const m of l.matchAll(/recursica-skill-[a-z0-9-]*[a-z0-9]/g)) {
        if (!components.has(m[0]))
          problems.push({
            line: line0 + i,
            message: `\`${m[0]}\` is not a component, so it cannot be "only if the screen also uses those components" — move it above the heading`,
          });
      }
    }
  });
  return problems;
}

/**
 * The "confirmed with the user" sub-list: items no screen's code can show, which a code check sets
 * aside. The QA decision model reads the items after the sub-heading up to the next `## ` heading, so the sub-list
 * must be the last block of `## Pre-flight checklist`, hold at least one `- [ ]` item, and appear
 * once. Anywhere else, the heading would set aside items that are not in the checklist, or leave
 * set-aside items in the checklist. A sub-heading in the checklist with other words is refused too,
 * because a misspelled sub-heading sets aside nothing.
 */
export function checkConfirmedList(text) {
  const raw = text.split("\n");
  const lines = withoutCode(raw);
  const heads = h2s(text);
  const checklist = heads.find((h) => h.title === CHECKLIST_HEADING);
  // Indexes into `lines`: the checklist's body runs from the line after its heading to the line
  // before the next `## ` heading.
  const from = checklist ? checklist.line : -1;
  const next = checklist && heads.find((h) => h.line > checklist.line);
  const to = next ? next.line - 1 : lines.length;
  const inChecklist = (i) => checklist && i >= from && i < to;
  const problems = [];
  const at = [];
  lines.forEach((l, i) => {
    const heading = l.trimEnd();
    if (heading === CONFIRMED_HEADING) {
      if (inChecklist(i)) at.push(i);
      else
        problems.push({
          line: i + 1,
          message: `\`${CONFIRMED_HEADING}\` is outside \`## ${CHECKLIST_HEADING}\` — the sub-list belongs only at the end of that section`,
        });
    } else if (inChecklist(i) && /^#{3,6} /.test(heading)) {
      problems.push({
        line: i + 1,
        message: `unexpected heading in \`## ${CHECKLIST_HEADING}\` — the only one allowed is \`${CONFIRMED_HEADING}\``,
      });
    }
  });
  for (const i of at.slice(1))
    problems.push({
      line: i + 1,
      message: `\`${CONFIRMED_HEADING}\` appears more than once — put every such item in one sub-list`,
    });
  if (!at.length) return problems;
  let items = 0;
  let inItem = false;
  // Raw lines here, so a block of code after the items counts as other content.
  for (let i = at[0] + 1; i < to; i++) {
    const l = raw[i];
    if (at.includes(i) || !l.trim()) continue;
    if (/^- \[ \]\s/.test(l)) {
      items++;
      inItem = true;
    } else if (inItem && /^\s+\S/.test(l)) {
      continue;
    } else {
      problems.push({
        line: i + 1,
        message: `other content follows the items under \`${CONFIRMED_HEADING}\` — the sub-list must be the last block of \`## ${CHECKLIST_HEADING}\`, holding only \`- [ ]\` items`,
      });
      break;
    }
  }
  if (!items)
    problems.push({
      line: at[0] + 1,
      message: `\`${CONFIRMED_HEADING}\` has no \`- [ ]\` items — remove the empty sub-heading`,
    });
  return problems;
}

/**
 * Every checklist item ends with exactly one impact tag: one space, then `` `impact: high` ``,
 * `` `impact: medium` `` or `` `impact: low` `` as the last thing on the item's last line. A review
 * weighs each finding by its item's impact, and code that matches an item word for word strips
 * exactly that trailing tag. An item with no tag, two tags, another value, or a tag anywhere else
 * would be weighed wrong or matched as different words, so the check refuses each one.
 *
 * An item may carry one flexibility tag, `` `flexibility: 0.3` ``, a number from 0.0 to 1.0 with one
 * decimal, in the same code span style. It goes right after the impact, separated by one space, so
 * the two tags end the item together. The tag is optional. A second flexibility, an unknown value,
 * or a flexibility anywhere but right after the impact is refused for the same reason.
 */
export function checkImpacts(text) {
  const raw = text.split("\n");
  const heads = h2s(text);
  const checklist = heads.find((h) => h.title === CHECKLIST_HEADING);
  if (!checklist) return [];
  const next = heads.find((h) => h.line > checklist.line);
  const to = next ? next.line - 1 : raw.length;
  const items = [];
  let current = null;
  for (let i = checklist.line; i < to; i++) {
    const l = raw[i];
    if (/^- \[ \]\s/.test(l)) items.push((current = { line: i + 1, lines: [l] }));
    else if (current && /^\s+\S/.test(l)) current.lines.push(l);
    else if (l.trim()) current = null;
  }
  const problems = [];
  const values = IMPACTS.map((v) => `\`impact: ${v}\``).join(", ");
  for (const item of items) {
    const whole = item.lines.join("\n");
    const tags = [...whole.matchAll(/`\s*impact\s*:[^`]*`/gi)];
    let last = item.lines[item.lines.length - 1];
    const at = item.line + item.lines.length - 1;
    const flex = [...whole.matchAll(/`\s*flexibility\s*:[^`]*`/gi)];
    if (flex.length) {
      const form = "a number from 0.0 to 1.0 with one decimal, such as `flexibility: 0.3`";
      let flexProblem = null;
      if (flex.length > 1) {
        flexProblem = `checklist item has ${flex.length} flexibility tags — keep one, right after the impact`;
      } else if (!/^`flexibility: (0\.[0-9]|1\.0)`$/.test(flex[0][0])) {
        flexProblem = `checklist item has an unknown flexibility ${flex[0][0]} — use ${form}`;
      } else if (
        tags.length === 1 &&
        /^`impact: (high|medium|low)`$/.test(tags[0][0]) &&
        !/\S `impact: (high|medium|low)` `flexibility: (0\.[0-9]|1\.0)`$/.test(last)
      ) {
        // Only a flexibility next to a good impact is judged here; a missing or bad impact is
        // reported by the impact checks below, which name the real mistake.
        flexProblem =
          "the flexibility tag is not right after the impact — end the item's last line with the impact, one space, then the flexibility";
      }
      if (flexProblem) {
        problems.push({ line: at, message: flexProblem });
        continue;
      }
      // A well-placed flexibility ends the item with the impact; the impact checks read the rest.
      last = last.replace(/(?<=`impact: (?:high|medium|low)`) `flexibility: (?:0\.[0-9]|1\.0)`$/, "");
    }
    if (!tags.length) {
      problems.push({
        line: at,
        message: `checklist item has no impact — end the item with one of ${values}`,
      });
    } else if (tags.length > 1) {
      problems.push({
        line: at,
        message: `checklist item has ${tags.length} impact tags — keep one, at the end of the item`,
      });
    } else if (!/^`impact: (high|medium|low)`$/.test(tags[0][0])) {
      problems.push({
        line: at,
        message: `checklist item has an unknown impact ${tags[0][0]} — use one of ${values}`,
      });
    } else if (!/\S `impact: (high|medium|low)`$/.test(last)) {
      problems.push({
        line: at,
        message: "the impact tag is not the last thing in the checklist item — put it after one space at the end of the item's last line",
      });
    }
  }
  return problems;
}

/** Cells in a table row as GitHub splits them: on every pipe not escaped with a backslash. */
export function cells(row) {
  const parts = row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/);
  return parts.length;
}
const isRow = (l) => l.trimStart().startsWith("|");
const isSeparator = (l) =>
  isRow(l) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l);

/**
 * Tables that GitHub will not render the way they read:
 *   - a separator row whose cell count differs from the header — the whole table shows as text
 *   - a body row with a different cell count — cells are dropped or padded silently
 *   - a pipe-led block with no separator row at all — shows as text
 *   - a line straight after a table with no blank line — GitHub pulls it into the table as a row
 */
export function checkTables(text) {
  const lines = withoutCode(text.split("\n"));
  const problems = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isRow(lines[i]) || (i > 0 && isRow(lines[i - 1]))) continue;
    const header = cells(lines[i]);
    if (!isSeparator(lines[i + 1] ?? "")) {
      problems.push({
        line: i + 1,
        message:
          "a line starting with `|` that is not a table — no separator row under it",
      });
      while (isRow(lines[i + 1] ?? "")) i++;
      continue;
    }
    const sep = cells(lines[i + 1]);
    if (sep !== header)
      problems.push({
        line: i + 2,
        message: `separator row has ${sep} cells, header has ${header} — the table will not render`,
      });
    let j = i + 2;
    for (; j < lines.length && isRow(lines[j]); j++) {
      const n = cells(lines[j]);
      if (n !== header)
        problems.push({
          line: j + 1,
          message: `row has ${n} cells, header has ${header}`,
        });
    }
    if (j < lines.length && lines[j].trim() !== "") {
      problems.push({
        line: j + 1,
        message:
          "no blank line after the table — this line renders as a table row",
      });
    }
    i = j - 1;
  }
  return problems;
}

/** Run every check on every skill. */
export function checkAll({ skills = SKILLS } = {}) {
  const list = listSkills(skills);
  const slugs = new Set(list.map((s) => s.slug));
  const components = new Set(
    list.filter((s) => s.category === "components").map((s) => s.slug),
  );
  const problems = [];
  for (const { slug, category, file } of list) {
    const text = fs.readFileSync(file, "utf8");
    const found = [
      ...checkFrontmatter(text, slug),
      ...(category === "components"
        ? [...checkComponentShape(text), ...checkLoadLinks(text, components)]
        : []),
      ...checkReferences(text, file, slugs),
      ...checkConfirmedList(text),
      ...checkImpacts(text),
      ...checkTables(text),
    ];
    for (const p of found)
      problems.push({ file: path.relative(ROOT, file), ...p });
  }
  return { skills: list.length, problems };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { skills, problems } = checkAll();
  for (const p of problems) console.log(`${p.file}:${p.line}  ${p.message}`);
  if (problems.length) {
    console.log(
      `\n✗ ${problems.length} structural problem(s) across ${skills} skills.`,
    );
    process.exit(1);
  }
  console.log(
    `✓ ${skills} skills: frontmatter, component sections, references, checklist sub-lists, impacts, and tables.`,
  );
}
