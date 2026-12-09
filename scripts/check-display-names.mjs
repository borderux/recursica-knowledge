#!/usr/bin/env node
/**
 * Fails when an agent's display name in runtime/recursicachat.json differs from agents/NAMES.md,
 * or its folder isn't its display name as a folder name.
 *
 * agents/NAMES.md is the list people read. circlechat/rc-sync.sh sets each agent's name on a
 * RecursicaChat server from "displayName" in the agent's runtime file. So the two must agree, or
 * the chat shows a name the list doesn't.
 *
 * Every agent with a runtime/recursicachat.json needs a "displayName", and NAMES.md needs a row for
 * its handle in "## Agents people talk to": | Display name | `handle` | What it does |. The handle is
 * the `name` in the front matter of the agent's SKILL.md.
 *
 * Each agent NAMES.md lists keeps its files in a folder named by its display name, such as
 * agents/research-analyst-claire/ for "Research analyst (Claire)". The handle stays claire.
 *
 * So does each helper in a "## <Agent>'s helpers" table, | Display name | `id` | What it does |:
 * its folder is agents/<agent's folder>/subagents/<display name as a folder name>/, such as
 * subagents/persona-writer-percy/ for "Persona writer (Percy)", and its ID stays persona, by the
 * `id:` line in its SKILL.md's front matter. Kev is the one helper with no subagent folder: his
 * code is in tools/<display name as a folder name>/, tools/quick-qa-analyst-kev/.
 *
 * Usage: node scripts/check-display-names.mjs
 * Exit: 0 every name agrees, 1 a name differs or is missing.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The display names in NAMES.md's "## Agents people talk to" table, by handle. */
export function namesIn(markdown) {
  const out = new Map();
  let inSection = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("## ")) inSection = line.trim() === "## Agents people talk to";
    if (!inSection) continue;
    const m = /^\|\s*([^|]+?)\s*\|\s*`([a-z0-9_-]+)`\s*\|/.exec(line);
    if (m) out.set(m[2], m[1]);
  }
  return out;
}

/** The helpers in each "## <Agent>'s helpers" table: the agent's handle, the helper's ID and display name. */
export function helpersIn(markdown) {
  const out = [];
  let owner = null;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("## ")) owner = /^## (\S+)'s helpers\s*$/.exec(line.trim())?.[1].toLowerCase() ?? null;
    if (!owner) continue;
    const m = /^\|\s*([^|]+?)\s*\|\s*`([a-z0-9_-]+)`\s*\|/.exec(line);
    if (m) out.push({ owner, id: m[2], displayName: m[1] });
  }
  return out;
}

/** A subagent's ID: the `id:` line in its SKILL.md's front matter, or its folder's name. */
const idOf = (dir) => {
  const skill = path.join(dir, "SKILL.md");
  const fm = fs.existsSync(skill) ? /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(skill, "utf8"))?.[1] : undefined;
  return /^id:[ \t]*(\S+)/m.exec(fm ?? "")?.[1] ?? path.basename(dir);
};

/** A display name as a folder name: "Research analyst (Claire)" is research-analyst-claire. */
export const slugOf = (displayName) =>
  displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The handle in a SKILL.md's front matter, or null. */
const handleIn = (text) => /^---\n[\s\S]*?^name:\s*["']?([a-z][a-z0-9-]*)["']?\s*$/m.exec(text)?.[1] ?? null;

/**
 * Each problem, one line: an agent NAMES.md lists whose folder isn't its display name as a slug, a
 * runtime file with no display name, or one that NAMES.md doesn't list or names differently.
 */
export function problems(root = ROOT) {
  const listed = namesIn(fs.readFileSync(path.join(root, "agents", "NAMES.md"), "utf8"));
  const out = [];
  const agents = path.join(root, "agents");
  const folders = new Map();
  for (const d of fs.readdirSync(agents, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const skill = path.join(agents, d.name, "SKILL.md");
    const handle = (fs.existsSync(skill) && handleIn(fs.readFileSync(skill, "utf8"))) || d.name;
    folders.set(handle, d.name);
    const want = listed.get(handle);
    if (want !== undefined && d.name !== slugOf(want)) out.push(`agents/${d.name}/: the folder of \`${handle}\` is agents/${slugOf(want)}/, its display name "${want}" as a folder name`);
    const file = path.join(agents, d.name, "runtime", "recursicachat.json");
    if (!fs.existsSync(file)) continue;
    const at = `agents/${d.name}/runtime/recursicachat.json`;
    const name = JSON.parse(fs.readFileSync(file, "utf8")).displayName;
    if (want === undefined) out.push(`${at}: agents/NAMES.md has no row for \`${handle}\` under "## Agents people talk to"`);
    else if (name === undefined) out.push(`${at}: no "displayName"; agents/NAMES.md says "${want}"`);
    else if (name !== want) out.push(`${at}: "displayName" is "${name}", and agents/NAMES.md says "${want}"`);
  }
  for (const h of helpersIn(fs.readFileSync(path.join(root, "agents", "NAMES.md"), "utf8"))) {
    const want = slugOf(h.displayName);
    if (h.id === "kev") {
      if (!fs.existsSync(path.join(root, "tools", want, "bin", "kev.mjs"))) out.push(`tools/${want}/: no Kev here; Kev's code lives in tools/${want}/, "${h.displayName}" as a folder name`);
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
    if (found.length !== 1) out.push(`agents/${owner}/subagents/: ${found.length ? "more than one folder holds" : "no folder holds"} the helper \`${h.id}\`; "${h.displayName}" belongs in subagents/${want}/ with \`id: ${h.id}\``);
    else if (found[0] !== want) out.push(`agents/${owner}/subagents/${found[0]}/: the folder of the helper \`${h.id}\` is subagents/${want}/, its display name "${h.displayName}" as a folder name`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = problems();
  for (const l of p) console.error(l);
  if (p.length) process.exit(1);
  console.log("✓ Every agent's displayName and folder, and every helper's folder, match agents/NAMES.md.");
}
