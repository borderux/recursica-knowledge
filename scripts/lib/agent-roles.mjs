/**
 * An agent's instructions refer to an agent by its role, never by a name.
 *
 * A person can rename an agent on the agents page at any time, so a name in the instructions goes
 * stale the moment someone does. An agent finds its own Name, and another agent's mention, from the
 * server at runtime. The build quotes each role the first time an artifact uses it, such as the
 * "research analyst", and refuses an artifact that holds a name. scripts/agent-instructions.test.mjs
 * holds every source and every built artifact to the same rule.
 *
 * Agent IDs and folder paths keep the old IDs, such as `claire` and `agents/ui-designer-betty/`: they
 * are lowercase, and the names below are matched with a capital letter, as words.
 */

import fs from "node:fs";
import path from "node:path";

/**
 * Every name an agent or a helper has had, current or old, that is a name and not an English word.
 * A helper named with a word, such as Split or Persona, can't be told apart from the word in a
 * sentence, so it is in COMMON_WORDS instead. The test holds this list to agents/names.json, so a new
 * name in that file fails until it is here or there.
 */
export const AGENT_NAMES = [
  // the agents: old names, then current ones
  "Claire", "Betty", "Barb", "Stu", "Loki", "Alan", "Edie", "Porter", "Otto", "Kev",
  "Reno", "Tampa", "Omaha", "Aspen", "Kona", "Plano", "Mesa", "Bend", "Napa", "Milan", "Tulsa",
  // the helpers that have names
  "Scribe", "Lexicon", "Tagger", "Percy", "Feisty", "Val",
  "Osaka", "Perth", "Hanoi", "Goa", "Bali", "Cork", "Porto", "Dover",
];

/** Helpers' names that are ordinary words in a sentence ("Split a sentence…"): not checked. */
export const COMMON_WORDS = ["Split", "Persona", "Analyst", "Checker", "Explainer", "Comparer", "Auditor", "Intaker", "Intake", "Screener", "Updater"];

/**
 * The roles an instruction refers to agents by, the way a sentence says them. The jobs in
 * agents/names.json, with a lowercase first letter except in UI and QA. The adapter dev is the
 * "adapter developer" in a sentence.
 */
export const ROLES = [
  "research analyst",
  "UI designer",
  "UI design reviewer",
  "project librarian",
  "synthetic interview writer",
  "knowledge maintainer",
  "writing editor",
  "adapter developer",
  "app developer",
  "improvement analyst",
  "transcript recorder",
  "dictionary maintainer",
  "quote labeler",
  "theme finder",
  "persona writer",
  "QA decision model",
  "skill checker",
  "finding challenger",
  "question writer",
  "theme validator",
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAMED = new RegExp(`\\b(?:${AGENT_NAMES.map(esc).join("|")})\\b`, "g");
/** A mention typed into the text, such as an @ and an old handle, in any case. */
const MENTIONED = new RegExp(`@(?:${AGENT_NAMES.map(esc).join("|")})\\b`, "gi");

/** Each name in the text, with its line: `[{ line, name }]`. Empty when the text names no agent. */
export function agentNamesIn(text) {
  const out = [];
  for (const [i, l] of text.split("\n").entries()) {
    for (const m of l.matchAll(NAMED)) out.push({ line: i + 1, name: m[0] });
    for (const m of l.matchAll(MENTIONED)) if (!out.some((o) => o.line === i + 1 && `@${o.name}` === m[0])) out.push({ line: i + 1, name: m[0] });
  }
  return out;
}

/** The front matter at the top of a file, kept as it is: it holds IDs and a description, not a sentence's roles. */
const FRONT = /^---\n[\s\S]*?\n---\n/;

/**
 * The first time a role is used, as "the <role>", it is in quotes: the "research analyst". Never inside
 * code (a span or a fenced block), never in the front matter, and never a second time. A role already
 * in quotes is left as it is.
 */
export function quoteRoles(text) {
  const front = FRONT.exec(text)?.[0] ?? "";
  let body = text.slice(front.length);
  // the places code holds: fenced blocks, then spans, as [start, end) pairs
  const code = [];
  for (const m of body.matchAll(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm)) code.push([m.index, m.index + m[0].length]);
  for (const m of body.matchAll(/`[^`\n]+`/g)) code.push([m.index, m.index + m[0].length]);
  const inCode = (i) => code.some(([a, b]) => i >= a && i < b);
  const firsts = [];
  // the longest first, so "UI design reviewer" is never read as "UI designer"
  for (const role of [...ROLES].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`\\b([Tt]he) (")?(${esc(role)})\\b(")?`, "g");
    for (const m of body.matchAll(re)) {
      const at = m.index + m[1].length + 1;
      if (inCode(m.index) || firsts.some((f) => at >= f.at && at < f.at + f.length)) continue;
      if (!m[2]) firsts.push({ at, length: role.length });
      break;
    }
  }
  for (const f of firsts.sort((a, b) => b.at - a.at)) body = `${body.slice(0, f.at)}"${body.slice(f.at, f.at + f.length)}"${body.slice(f.at + f.length)}`;
  return front + body;
}

/** The files an agent's instructions are written in: every method file and platform fragment under agents/. */
export function instructionSources(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^SKILL(\.[a-z]+)?\.md$/.test(e.name) || (path.basename(dir) === "platform" && e.name.endsWith(".md"))) out.push(path.relative(root, p));
    }
  };
  walk(path.join(root, "agents"));
  return out.sort();
}

/** The built instructions and prompts: every file under portable/<target>/agents/. */
export function instructionArtifacts(root) {
  const out = [];
  for (const target of fs.readdirSync(path.join(root, "portable"))) {
    const dir = path.join(root, "portable", target, "agents");
    if (!fs.existsSync(dir)) continue;
    for (const rel of fs.readdirSync(dir, { recursive: true })) if (String(rel).endsWith(".md")) out.push(path.join("portable", target, "agents", String(rel)));
  }
  return out.sort();
}

/** The text with each quoted role as plain words again: for comparing a built prompt with its source, word for word. */
export function unquoteRoles(text) {
  return text.replace(new RegExp(`"(${ROLES.map(esc).join("|")})"`, "g"), "$1");
}
