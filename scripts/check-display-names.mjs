#!/usr/bin/env node
/**
 * Fails when an agent's name or job in runtime/recursicachat.json differs from agents/NAMES.md, or
 * a folder isn't the agent's or helper's job and name as a folder name.
 *
 * agents/NAMES.md is the list people read. The cluster's rc-sync sets each agent's Name and Job on a
 * RecursicaChat server from "name" and "job" in the agent's runtime file. So the two must agree, or
 * the chat shows a name the list doesn't.
 *
 * Every agent with a runtime/recursicachat.json needs a "name" and a "job", and NAMES.md needs a row
 * for its handle in "## Agents people talk to": | Name | Job | `handle` | What it does |. The handle
 * is the `name` in the front matter of the agent's SKILL.md.
 *
 * Each agent NAMES.md lists keeps its files in a folder named by its job and name, such as
 * agents/research-analyst-claire/ for Claire, the Research analyst. The handle stays claire.
 *
 * So does each helper in a "## <Agent>'s helpers" table, | Name | Job | `id` | What it does |: its
 * folder is agents/<agent's folder>/subagents/<job and name as a folder name>/, such as
 * subagents/persona-writer-percy/ for Percy, the Persona writer, and its ID stays persona, by the
 * `id:` line in its SKILL.md's front matter. Kev is the one helper with no subagent folder: his code
 * is in tools/<job and name as a folder name>/, tools/quick-qa-analyst-kev/.
 *
 * Usage: node scripts/check-display-names.mjs
 * Exit: 0 every name agrees, 1 a name differs or is missing.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Each table row under the sections `inSection` picks: | Name | Job | `key` | ... |, with the section's heading. */
function rows(markdown, inSection) {
  const out = [];
  let section = null;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("## ")) section = inSection(line.trim()) ? line.trim() : null;
    if (!section) continue;
    const m = /^\|\s*([^|`]+?)\s*\|\s*([^|`]+?)\s*\|\s*`([a-z0-9_-]+)`\s*\|/.exec(line);
    if (m) out.push({ section, name: m[1], job: m[2], key: m[3] });
  }
  return out;
}

/** The names and jobs in NAMES.md's "## Agents people talk to" table, by handle. */
export function namesIn(markdown) {
  return new Map(rows(markdown, (h) => h === "## Agents people talk to").map((r) => [r.key, { name: r.name, job: r.job }]));
}

/** The helpers in each "## <Agent>'s helpers" table: the agent's handle, the helper's ID, name and job. */
export function helpersIn(markdown) {
  return rows(markdown, (h) => /^## \S+'s helpers$/.test(h)).map((r) => ({
    owner: /^## (\S+)'s helpers$/.exec(r.section)[1].toLowerCase(),
    id: r.key,
    name: r.name,
    job: r.job,
  }));
}

/** The name with the job in brackets, as the chat shows it over a message: "Claire (Research analyst)". */
export const shown = ({ name, job }) => `${name} (${job})`;

/** Text as a folder name: "Research analyst Claire" is research-analyst-claire. */
export const slugOf = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** An agent's or helper's folder: its job, then its name, as a folder name. */
export const folderOf = ({ name, job }) => slugOf(`${job} ${name}`);

/** The handle in a SKILL.md's front matter, or null. */
const handleIn = (text) => /^---\n[\s\S]*?^name:\s*["']?([a-z][a-z0-9-]*)["']?\s*$/m.exec(text)?.[1] ?? null;

/** A subagent's ID: the `id:` line in its SKILL.md's front matter, or its folder's name. */
const idOf = (dir) => {
  const skill = path.join(dir, "SKILL.md");
  const fm = fs.existsSync(skill) ? /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(skill, "utf8"))?.[1] : undefined;
  return /^id:[ \t]*(\S+)/m.exec(fm ?? "")?.[1] ?? path.basename(dir);
};

/**
 * Each problem, one line: an agent or helper NAMES.md lists whose folder isn't its job and name as a
 * folder name, a runtime file with no name or job, or one that NAMES.md doesn't list or lists
 * differently.
 */
export function problems(root = ROOT) {
  const md = fs.readFileSync(path.join(root, "agents", "NAMES.md"), "utf8");
  const listed = namesIn(md);
  const out = [];
  const agents = path.join(root, "agents");
  const folders = new Map();
  for (const d of fs.readdirSync(agents, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const skill = path.join(agents, d.name, "SKILL.md");
    const handle = (fs.existsSync(skill) && handleIn(fs.readFileSync(skill, "utf8"))) || d.name;
    folders.set(handle, d.name);
    const want = listed.get(handle);
    if (want !== undefined && d.name !== folderOf(want)) out.push(`agents/${d.name}/: the folder of \`${handle}\` is agents/${folderOf(want)}/, "${shown(want)}" as a folder name`);
    const file = path.join(agents, d.name, "runtime", "recursicachat.json");
    if (!fs.existsSync(file)) continue;
    const at = `agents/${d.name}/runtime/recursicachat.json`;
    const run = JSON.parse(fs.readFileSync(file, "utf8"));
    if (want === undefined) {
      out.push(`${at}: agents/NAMES.md has no row for \`${handle}\` under "## Agents people talk to"`);
      continue;
    }
    if (run.displayName !== undefined) out.push(`${at}: "displayName" is gone: give "name" and "job" instead`);
    for (const key of ["name", "job"]) {
      if (run[key] === undefined) out.push(`${at}: no "${key}"; agents/NAMES.md says "${want[key]}"`);
      else if (run[key] !== want[key]) out.push(`${at}: "${key}" is "${run[key]}", and agents/NAMES.md says "${want[key]}"`);
    }
  }
  for (const h of helpersIn(md)) {
    const want = folderOf(h);
    if (h.id === "kev") {
      if (!fs.existsSync(path.join(root, "tools", want, "bin", "kev.mjs"))) out.push(`tools/${want}/: no Kev here; Kev's code lives in tools/${want}/, "${shown(h)}" as a folder name`);
      continue;
    }
    const owner = folders.get(h.owner);
    if (owner === undefined) {
      out.push(`agents/NAMES.md: "## ${h.owner}'s helpers" names no agent in agents/`);
      continue;
    }
    const subs = path.join(agents, owner, "subagents");
    const dirs = fs.existsSync(subs) ? fs.readdirSync(subs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
    const found = dirs.filter((d) => idOf(path.join(subs, d)) === h.id);
    if (found.length !== 1) out.push(`agents/${owner}/subagents/: ${found.length ? "more than one folder holds" : "no folder holds"} the helper \`${h.id}\`; "${shown(h)}" belongs in subagents/${want}/ with \`id: ${h.id}\``);
    else if (found[0] !== want) out.push(`agents/${owner}/subagents/${found[0]}/: the folder of the helper \`${h.id}\` is subagents/${want}/, "${shown(h)}" as a folder name`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = problems();
  for (const l of p) console.error(l);
  if (p.length) process.exit(1);
  console.log("✓ Every agent's name, job and folder, and every helper's folder, match agents/NAMES.md.");
}
