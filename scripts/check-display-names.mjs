#!/usr/bin/env node
/**
 * Holds the repository to agents/names.json: the one list of each agent's and helper's permanent
 * ID, old ID, Name and job. It fails when:
 *
 *   - an entry of names.json is malformed, or an ID, an old ID or a Name is there twice;
 *   - agents/NAMES.md isn't what names.json builds (scripts/agent-names.mjs);
 *   - "name" or "job" in an agent's runtime/recursicachat.json differs from its entry. The cluster's
 *     rc-sync still reads both there;
 *   - an agent or helper in agents/ has no entry, or an entry has no folder;
 *   - a folder is neither the ID nor the folder the agent or helper has today.
 *
 * An agent is found by the `name` in its SKILL.md's front matter, and a helper by the `id:` line in
 * its own, or by its folder's name. Each may be the old ID or the new one, so the move to folders
 * named by the ID passes one folder at a time.
 *
 * Usage: node scripts/check-display-names.mjs
 * Exit: 0 everything agrees, 1 something differs.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isCurrent, readNames } from "./agent-names.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Today's folder of each entry whose folder isn't its old ID. An entry goes when its folder moves to the ID. */
export const TODAYS_FOLDERS = {
  "research-analyst": "research-analyst-claire",
  "ui-designer": "ui-designer-betty",
  "ui-design-reviewer": "ui-design-reviewer-barb",
  "project-librarian": "project-librarian-stu",
  "interview-writer": "synthetic-interview-writer-loki",
  "knowledge-maintainer": "knowledge-maintainer-alan",
  "writing-editor": "writing-editor-edie",
  "adapter-dev": "adapter-dev-porter",
  "transcript-recorder": "transcript-recorder-scribe",
  "dictionary-maintainer": "dictionary-maintainer-lexicon",
  "quote-labeler": "quote-labeler-tagger",
  "theme-finder": "theme-finder-analyst",
  "persona-writer": "persona-writer-percy",
  "qa-decision-model": "quick-qa-analyst-kev",
  "skill-checker": "skill-checker-checker",
  "finding-challenger": "finding-challenger-feisty",
  "question-writer": "question-writer-explainer",
  "token-validator": "theme-validator-val",
};

/** Entries that run from another repository, so they have no folder here. */
export const ELSEWHERE = new Set(["improvement-analyst", "pii-screener", "adapter-updater"]);

/** The one helper whose files are a program under tools/, not a prompt under its agent's folder. */
const TOOL = "qa-decision-model";

/** The folder names an entry may have: its ID (for `ui-designer/forms`, the part after the slash), or today's. */
export const foldersOf = (e) => [e.id.split("/").at(-1), TODAYS_FOLDERS[e.id] ?? e.was];

/** The handle in a SKILL.md's front matter, or null. */
const handleIn = (text) => /^---\n[\s\S]*?^name:\s*["']?([a-z][a-z0-9-]*)["']?\s*$/m.exec(text)?.[1] ?? null;

/** A subagent's ID: the `id:` line in its SKILL.md's front matter, or its folder's name. */
const idOf = (dir) => {
  const skill = path.join(dir, "SKILL.md");
  const fm = fs.existsSync(skill) ? /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(skill, "utf8"))?.[1] : undefined;
  return /^id:[ \t]*(\S+)/m.exec(fm ?? "")?.[1] ?? path.basename(dir);
};

const dirsIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

/** What's wrong with names.json's own entries, one line each. */
export function entryProblems(entries) {
  const out = [];
  const seen = { id: new Map(), was: new Map(), name: new Map() };
  const keys = new Set(["id", "was", "name", "job", "of", "what"]);
  for (const e of entries) {
    const at = `agents/names.json: ${e.id ?? JSON.stringify(e)}`;
    if (!/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)?$/.test(e.id ?? "")) out.push(`${at}: "id" must be lower case letters, digits and hyphens, with at most one slash`);
    if (!/^[a-z][a-z0-9-]*$/.test(e.was ?? "")) out.push(`${at}: "was" must be the old ID`);
    if (typeof e.what !== "string" || !e.what) out.push(`${at}: "what" must say what it does`);
    for (const k of Object.keys(e)) if (!keys.has(k)) out.push(`${at}: "${k}" is not a field of names.json`);
    for (const k of ["name", "job"]) if (e[k] !== null && (typeof e[k] !== "string" || !e[k])) out.push(`${at}: "${k}" must be text, or null where there is none`);
    if (e.of !== undefined && !entries.some((o) => o.id === e.of && o.of === undefined)) out.push(`${at}: "of" is ${JSON.stringify(e.of)}, which is no agent's ID`);
    if (String(e.id).includes("/") && e.id.split("/")[0] !== e.of) out.push(`${at}: the part before the slash must be its "of"`);
    for (const k of ["id", "was", "name"]) {
      const v = typeof e[k] === "string" ? e[k].toLowerCase() : null;
      if (v === null) continue;
      if (seen[k].has(v)) out.push(`${at}: "${k}" is ${JSON.stringify(e[k])}, and so is ${seen[k].get(v)}'s`);
      else seen[k].set(v, e.id);
    }
  }
  return out;
}

/** Each problem in the repository at `root`, one line each. */
export function problems(root = ROOT) {
  const entries = readNames(root);
  const out = entryProblems(entries);
  if (!isCurrent(root)) out.push("agents/NAMES.md: not what agents/names.json builds. Run `npm run agents:names`");
  const find = (key, of) => entries.find((e) => (e.was === key || e.id === key || (e.of !== undefined && e.id === `${e.of}/${key}`)) && e.of === of);
  const found = new Set();
  const folder = (e, name, at) => {
    found.add(e.id);
    const ok = foldersOf(e);
    if (!ok.includes(name)) out.push(`${at}/${name}/: the folder of \`${e.id}\` is ${[...new Set(ok)].join("/ or ")}/`);
  };
  const agents = path.join(root, "agents");
  for (const d of dirsIn(agents)) {
    const skill = path.join(agents, d, "SKILL.md");
    const handle = (fs.existsSync(skill) && handleIn(fs.readFileSync(skill, "utf8"))) || d;
    const e = find(handle, undefined);
    if (!e) {
      out.push(`agents/${d}/: agents/names.json has no agent \`${handle}\``);
      continue;
    }
    folder(e, d, "agents");
    const file = path.join(agents, d, "runtime", "recursicachat.json");
    if (fs.existsSync(file)) {
      const run = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const k of ["name", "job"]) {
        if (run[k] !== e[k]) out.push(`agents/${d}/runtime/recursicachat.json: "${k}" is ${JSON.stringify(run[k]) ?? "missing"}, and agents/names.json says ${JSON.stringify(e[k])}`);
      }
    }
    for (const s of dirsIn(path.join(agents, d, "subagents"))) {
      const id = idOf(path.join(agents, d, "subagents", s));
      const h = find(id, e.id);
      if (!h) out.push(`agents/${d}/subagents/${s}/: agents/names.json has no helper \`${id}\` of \`${e.id}\``);
      else if (found.has(h.id)) out.push(`agents/${d}/subagents/${s}/: a second folder for \`${h.id}\``);
      else folder(h, s, `agents/${d}/subagents`);
    }
  }
  for (const e of entries) {
    if (found.has(e.id) || ELSEWHERE.has(e.id)) continue;
    if (e.id === TOOL && foldersOf(e).some((f) => fs.existsSync(path.join(root, "tools", f, "package.json")))) continue;
    out.push(`agents/names.json: \`${e.id}\` has no folder here`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = problems();
  for (const l of p) console.error(l);
  if (p.length) process.exit(1);
  console.log("✓ agents/NAMES.md, every folder, and every runtime file's name and job match agents/names.json.");
}
