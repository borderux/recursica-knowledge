#!/usr/bin/env node
/**
 * Fails when an agent's display name in agents/<handle>/runtime/recursicachat.json differs from
 * agents/NAMES.md.
 *
 * agents/NAMES.md is the list people read. circlechat/rc-sync.sh sets each agent's name on a
 * RecursicaChat server from "displayName" in the agent's runtime file. So the two must agree, or
 * the chat shows a name the list doesn't.
 *
 * Every agent with a runtime/recursicachat.json needs a "displayName", and NAMES.md needs a row for
 * its handle in "## Agents people talk to": | Display name | `handle` | What it does |.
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

/** Each problem, one line: a runtime file with no display name, or one that NAMES.md doesn't list. */
export function problems(root = ROOT) {
  const listed = namesIn(fs.readFileSync(path.join(root, "agents", "NAMES.md"), "utf8"));
  const out = [];
  const agents = path.join(root, "agents");
  for (const d of fs.readdirSync(agents, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const file = path.join(agents, d.name, "runtime", "recursicachat.json");
    if (!fs.existsSync(file)) continue;
    const at = `agents/${d.name}/runtime/recursicachat.json`;
    const name = JSON.parse(fs.readFileSync(file, "utf8")).displayName;
    const want = listed.get(d.name);
    if (want === undefined) out.push(`${at}: agents/NAMES.md has no row for \`${d.name}\` under "## Agents people talk to"`);
    else if (name === undefined) out.push(`${at}: no "displayName"; agents/NAMES.md says "${want}"`);
    else if (name !== want) out.push(`${at}: "displayName" is "${name}", and agents/NAMES.md says "${want}"`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = problems();
  for (const l of p) console.error(l);
  if (p.length) process.exit(1);
  console.log("✓ Every agent's displayName matches agents/NAMES.md.");
}
