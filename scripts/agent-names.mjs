#!/usr/bin/env node
/**
 * Builds agents/NAMES.md from agents/names.json.
 *
 * agents/names.json is the one place a helper's Name and an agent's default Name live, with each
 * one's permanent ID and job. agents/NAMES.md is the same list for a person to read, with the rule
 * for IDs and Names. Nobody edits NAMES.md by hand.
 *
 * Usage: node scripts/agent-names.mjs           write agents/NAMES.md
 *        node scripts/agent-names.mjs --check   change nothing; exit 1 if NAMES.md is out of date
 *
 * `npm run agents:names:check` (check-display-names.mjs) makes the same check, with the others.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const NAMES_JSON = path.join("agents", "names.json");
export const NAMES_MD = path.join("agents", "NAMES.md");

/** The entries of agents/names.json under `root`. */
export function readNames(root = ROOT) {
  const agents = JSON.parse(fs.readFileSync(path.join(root, NAMES_JSON), "utf8")).agents;
  if (!Array.isArray(agents)) throw new Error(`${NAMES_JSON} must hold { "agents": [...] }`);
  return agents;
}

const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const row = (e) => [`\`${e.id}\``, e.name, e.job, `\`${e.was}\``, e.what];
const HEAD = ["ID", "Name", "Job", "Old ID", "What it does"];

const INTRO = `<!-- Built from agents/names.json by \`npm run agents:names\`. Never edit this file. -->

# Agents' IDs, names and jobs

**Each agent and each helper has a permanent ID, from its job.** The ID never changes. Folders, configs, keys, installs, accounts and code use the ID, never a name. Until the move to the new IDs, they keep the old ID in the tables below.

**The Name is a label.** Changing a Name changes nothing else, and needs no reinstall.

- **An agent's Name is on the agent's page in RecursicaChat.** An admin changes the Name there, and the agent's @mention follows. The Name below is the default, for an agent a server does not have yet.
- **A helper's Name is in \`agents/names.json\`.** Change the Name there, run \`npm run agents:names\`, and open a pull request.

## Where a name goes

- **No prompt, document or code holds a name.** Each one says the job, such as "the research analyst".
- **Code that shows a name reads the name.** An agent's Name comes from the chat server, and a helper's Name comes from the knowledge server's \`agent_names\` tool. When code cannot read the Name, the code shows the job, never an old name and never the ID.
- **A name and a job shown together are the name with the job in brackets.**
- **\`runtime/recursicachat.json\` holds each agent's default Name and job for now**, because the cluster's sync reads both there. \`npm run agents:names:check\` fails when either differs from \`agents/names.json\`.
- **An agent's or a helper's folder is the ID.** A folder that still ends with an old name is fine until the folder moves.
`;

/** agents/NAMES.md's text for these entries. */
export function namesMarkdown(entries) {
  const named = entries.filter((e) => e.name);
  const jobOf = (id) => entries.find((e) => e.id === id)?.job;
  const owners = [...new Set(entries.filter((e) => e.of).map((e) => e.of))];
  const parts = [INTRO, "## Agents people talk to\n", `${table(HEAD, named.filter((e) => !e.of && e.job).map(row))}\n`];
  for (const o of owners) {
    const rows = named.filter((e) => e.of === o && e.job).map(row);
    if (rows.length) parts.push(`## The ${lower(jobOf(o))}'s helpers\n`, `${table(HEAD, rows)}\n`);
  }
  const jobless = named.filter((e) => !e.job);
  if (jobless.length) parts.push("## Steps with a name and no job\n", `${table(["ID", "Name", "Old ID", "What it does"], jobless.map((e) => [`\`${e.id}\``, e.name, `\`${e.was}\``, e.what]))}\n`);
  const nameless = entries.filter((e) => !e.name);
  if (nameless.length)
    parts.push(
      "## Helpers with no name\n",
      "Each one has an ID under its agent's ID. A label for one is its skill alone, the part after the slash.\n",
      `${table(["ID", "Old ID", "What it does"], nameless.map((e) => [`\`${e.id}\``, `\`${e.was}\``, e.what]))}\n`,
    );
  return parts.join("\n");
}

/** A job inside a sentence: "Research analyst" is "research analyst", and "UI designer" stays. */
const lower = (job) => (/^[A-Z][a-z]/.test(job) ? job[0].toLowerCase() + job.slice(1) : job);

/** Whether agents/NAMES.md under `root` is what names.json builds. */
export const isCurrent = (root = ROOT) => {
  const file = path.join(root, NAMES_MD);
  return fs.existsSync(file) && fs.readFileSync(file, "utf8") === namesMarkdown(readNames(root));
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    if (!isCurrent()) {
      console.error("agents/NAMES.md is out of date: run `npm run agents:names`");
      process.exit(1);
    }
    console.log("✓ agents/NAMES.md matches agents/names.json.");
  } else {
    fs.writeFileSync(path.join(ROOT, NAMES_MD), namesMarkdown(readNames()));
    console.log("✓ Wrote agents/NAMES.md.");
  }
}
