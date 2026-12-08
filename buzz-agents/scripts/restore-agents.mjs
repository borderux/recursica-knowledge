#!/usr/bin/env node
/**
 * Rebuild the agents in this directory inside a Buzz community.
 *
 * Prints the `buzz` commands needed to recreate each agent. Nothing is created
 * silently: `buzz agents draft-create` and `draft-update` open a prefilled form in
 * the owner's Buzz Desktop, and the owner has to review and save. That review step
 * is the point — an agent definition arriving from a git branch should be looked at
 * before it starts answering people.
 *
 * Stored prompts carry `{{TOKEN}}` markers in place of anything specific to one
 * installation. Those are filled from a values file before the prompt is sent, and
 * a prompt with an unresolved token is never sent — an agent whose instructions
 * still say `{{BQ_PROJECT}}` would go looking for a project by that literal name.
 *
 * Usage:
 *   node buzz-agents/scripts/restore-agents.mjs --channel <uuid> [--owner <name>]
 *                                               [--no-owner] [--agent <name>]
 *                                               [--values <file>] [--run]
 *   node buzz-agents/scripts/restore-agents.mjs --help
 *
 *   --channel            target channel UUID in the new community (required)
 *   --owner <name>       whose install this is; creates them as `Claire (Alex)` so a
 *                        channel holding several operators' agents stays readable.
 *                        Defaults to the first word of this checkout's
 *                        `git config user.name`
 *   --no-owner           create bare `Claire`. Only for a community that will hold
 *                        exactly one set of these agents, ever
 *   --agent <name>       restore just one agent (repeatable)
 *   --values <file>      token values for the target community
 *                        (default: buzz-agents/local-values.json)
 *   --run                execute the commands instead of printing them
 *
 * Requires the `buzz` CLI on PATH with BUZZ_RELAY_URL, BUZZ_PRIVATE_KEY and
 * BUZZ_AUTH_TAG set for the target community. BUZZ_AUTH_TAG is what authorises
 * opening owner-review drafts; without it both draft commands fail.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  loadPlaceholders,
  loadValues,
  localValuesPath,
  detokenize,
  deriveValues,
} from "../lib/placeholders.mjs";
import { ownedDisplayName, resolveOwner } from "../lib/agent-names.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const agentsDir = path.join(__dirname, "..", "agents");

const argv = process.argv.slice(2);
function flag(name) {
  return argv.includes(name);
}
function opt(name) {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
}
function optAll(name) {
  const out = [];
  argv.forEach((a, i) => {
    if (a === name && argv[i + 1]) out.push(argv[i + 1]);
  });
  return out;
}

/**
 * Enforced by the relay, not by us: `buzz agents draft-create` rejects a longer prompt.
 * Same ceiling `draft-update` enforces, and `sync-prompts.mjs` documents it against the
 * live CLI — 20,001 characters refused, 19,999 accepted.
 *
 * Checked here because this is the script a first install runs, and Claire's resolved
 * prompt sits a few hundred characters below the ceiling. Without it, an over-length
 * prompt surfaces as a raw relay rejection partway through creating four agents, on
 * someone's first day.
 */
const PROMPT_LIMIT = 20000;

/** Warn while there is still room to act, rather than only once it is too late. */
const HEADROOM_WARN = 500;

// Printed for --help, and after the error when --channel is missing — that was the only
// output in that case, which read as a bug rather than as a missing argument.
const usage = `Usage: node buzz-agents/scripts/restore-agents.mjs --channel <uuid> [options]

  --channel <uuid>   target channel UUID (required). Find it with: buzz channels list
  --owner <name>     whose install this is; creates them as \`Claire (Alex)\`.
                     Defaults to the first word of git config user.name
  --no-owner         create bare \`Claire\`. Only for a community that will hold
                     exactly one set of these agents, ever
  --agent <name>     restore just one agent (repeatable)
  --values <file>    token values file (default: buzz-agents/local-values.json)
  --run              execute the commands instead of printing them
  --help

Nothing is created silently: each command opens a prefilled draft in the owner's Buzz
Desktop that they review and save.`;

if (flag("--help") || flag("-h")) {
  console.log(usage);
  process.exit(0);
}

const channel = opt("--channel");
const only = optAll("--agent").map((s) => s.toLowerCase());
const run = flag("--run");
const valuesFile = opt("--values") ?? localValuesPath;
if (!channel) {
  console.error(`Missing --channel <uuid>. Find it with: buzz channels list\n\n${usage}`);
  process.exit(1);
}

if (flag("--no-owner") && opt("--owner")) {
  console.error(
    "--owner and --no-owner contradict each other. Pass one; they name the agents differently.",
  );
  process.exit(1);
}

/**
 * Omitting the owner used to mean bare `Claire`, silently — the one outcome the suffix
 * exists to prevent, reached by forgetting a flag. So it is derived when absent, and a
 * derivation that fails stops rather than falling back to the bad default. `--no-owner`
 * is how you ask for the bare name deliberately.
 */
const { owner, source } = flag("--no-owner")
  ? { owner: null, source: "--no-owner" }
  : resolveOwner({
      explicit: opt("--owner"),
      cwd: path.join(__dirname, "..", ".."),
    });

if (!owner && !flag("--no-owner")) {
  console.error(`Could not work out whose install this is, so these would be created as
bare \`Claire\`, \`Janice\` and so on. In a community where a second operator ever runs
this repo, that leaves several agents sharing one name and no way to address a
particular one.

  --owner <name>   the name for the parentheses, e.g. --owner Alex
  --no-owner       deliberately create bare names

Or set it once for this checkout: git config user.name "Your Name"`);
  process.exit(1);
}

const { tokens } = loadPlaceholders();
// Derived the same way bootstrap derives them. Janice's prompt carries {{TRANSCRIPT_DIR}},
// which operators are told to leave blank, so without this she is the one agent whose
// draft never opens.
const values = deriveValues(loadValues(valuesFile) ?? {});

// Resolved prompts are written here so the printed commands are runnable as shown.
// Gitignored — they hold the very identifiers the stored prompts leave out.
const resolvedDir = path.join(__dirname, "..", ".resolved");

let dirs = fs
  .readdirSync(agentsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

if (only.length) dirs = dirs.filter((d) => only.includes(d));

const commands = [];
const unresolved = [];
const overLimit = [];
const tight = [];

for (const dir of dirs) {
  const base = path.join(agentsDir, dir);
  const config = JSON.parse(
    fs.readFileSync(path.join(base, "agent.json"), "utf8"),
  );
  const promptPath = path.join(base, config.system_prompt_file);

  // A community holds one of these per operator. Without the owner in the name, a channel
  // with two installs shows two agents called `Claire` and no way to tell whose is whose.
  // Stored definitions stay canonical; the suffix is added here, at creation, only.
  const displayName = ownedDisplayName(config.display_name, owner);

  const stored = fs.readFileSync(promptPath, "utf8");
  const { text: resolved, missing } = detokenize(stored, values);
  if (missing.length) {
    unresolved.push({ agent: displayName, tokens: missing });
    continue;
  }

  // Measured on the resolved text, because that is the copy the relay receives. The
  // stored one is a different length — `{{BQ_PROJECT}}` is 14 characters and a project
  // id is usually more — so checking it would be checking the wrong string.
  if (resolved.length > PROMPT_LIMIT) {
    overLimit.push({
      agent: displayName,
      chars: resolved.length,
      over: resolved.length - PROMPT_LIMIT,
    });
    continue;
  }
  if (PROMPT_LIMIT - resolved.length < HEADROOM_WARN) {
    tight.push({ agent: displayName, headroom: PROMPT_LIMIT - resolved.length });
  }

  fs.mkdirSync(resolvedDir, { recursive: true });
  const resolvedPath = path.join(resolvedDir, `${dir}.md`);
  fs.writeFileSync(resolvedPath, resolved);

  // draft-create accepts only channel, display name and prompt.
  commands.push({
    label: `create ${displayName}`,
    argv: [
      "agents",
      "draft-create",
      "--channel",
      channel,
      "--display-name",
      displayName,
      "--system-prompt",
      "-",
    ],
    stdin: resolvedPath,
  });

  // Everything draft-update can also carry. Runtime and respond_to are the two
  // that change behaviour, so they are worth a second owner-reviewed pass.
  const updateArgs = [
    "agents",
    "draft-update",
    "--channel",
    channel,
    "--agent-name",
    displayName,
  ];
  if (config.runtime) updateArgs.push("--runtime", config.runtime);
  if (config.provider) updateArgs.push("--provider", config.provider);
  if (config.model) updateArgs.push("--model", config.model);
  if (config.respond_to) updateArgs.push("--respond-to", config.respond_to);
  if (updateArgs.length > 5) {
    commands.push({
      label: `settings ${displayName}`,
      argv: updateArgs,
      stdin: null,
      after: true,
    });
  }

  // Fields with no CLI surface at all. Silently dropping them would make a
  // restored agent look identical while behaving differently, so name them.
  const manual = [];
  // The avatar has to exist on the target relay before it can be pointed at, so the
  // upload comes with it. A restored agent with a blank face is not the same agent
  // to the people talking to it.
  if (config.avatar_file) {
    const avatar = path.relative(
      process.cwd(),
      path.join(base, config.avatar_file),
    );
    manual.push(`avatar = ${avatar}`);
    manual.push(`  upload it first: buzz upload file --file ${avatar}`);
    manual.push("  then set the returned URL as the agent's picture");
  }
  if (config.parallelism != null && config.parallelism !== 1)
    manual.push(`parallelism = ${config.parallelism}`);
  if (config.turn_timeout_seconds != null)
    manual.push(`turn timeout = ${config.turn_timeout_seconds}s`);
  if (config.idle_timeout_seconds != null)
    manual.push(`idle timeout = ${config.idle_timeout_seconds}s`);
  if (config.max_turn_duration_seconds != null)
    manual.push(`max turn duration = ${config.max_turn_duration_seconds}s`);
  if (config.agent_args?.length)
    manual.push(`agent args = ${JSON.stringify(config.agent_args)}`);
  if (config.agent_command_override)
    manual.push(`command override = ${config.agent_command_override}`);
  if (config.respond_to_allowlist?.length)
    manual.push(`allowlist = ${config.respond_to_allowlist.join(", ")}`);
  if (manual.length) commands.push({ label: `MANUAL ${displayName}`, manual });
}

// Sending a prompt that still contains `{{BQ_PROJECT}}` would install an agent that
// treats the token as a literal name. Stop instead, and say exactly what is missing.
if (unresolved.length) {
  const needed = [...new Set(unresolved.flatMap((u) => u.tokens))];
  console.error("Cannot restore — these prompts still have unfilled values:\n");
  for (const u of unresolved) {
    console.error(`  ${u.agent}: ${u.tokens.join(", ")}`);
  }
  const rel = path.relative(process.cwd(), valuesFile);
  console.error(
    `\nSupply them in ${rel.startsWith("..") ? valuesFile : rel}:\n`,
  );
  for (const token of needed) {
    const meta = tokens[token];
    console.error(`  "${token}": ""`);
    if (meta?.description) console.error(`      ${meta.description}`);
    if (meta?.howToFind)
      console.error(`      Where to find it: ${meta.howToFind}`);
    if (meta?.example) console.error(`      Example: ${meta.example}`);
  }
  console.error(
    "\nSee buzz-agents/placeholders.json for the full list, and README.md for why they are not stored.",
  );
  process.exit(1);
}

// The relay refuses these outright, so printing the command would be handing over one
// that cannot work. Stop for the same reason an unresolved token stops the run.
if (overLimit.length) {
  console.error("Cannot restore — these prompts are longer than the relay accepts:\n");
  for (const o of overLimit) {
    console.error(
      `  ${o.agent}: ${o.chars} characters, ${o.over} over the ${PROMPT_LIMIT} limit`,
    );
  }
  console.error(`
Move a whole section out to a GUIDES/*.md the agent is told to read, rather than
shaving prose — nest/GUIDES/JANICE_REVIEW_CHECKLIST.md covers how. Keep every safety
rule in the prompt itself.`);
  process.exit(1);
}

if (!commands.length) {
  console.log("# Nothing to restore.");
  process.exit(0);
}

// Not a failure — but the next edit to one of these is the one that breaks an install,
// and the person who makes it is usually not the person who reads this line.
if (tight.length) {
  for (const t of tight) {
    console.log(
      `# NOTE ${t.agent}: ${t.headroom} characters left of the ${PROMPT_LIMIT} prompt limit.`,
    );
  }
  console.log("#");
}

console.log(
  owner
    ? `# Creating as "<agent> (${owner})" — owner from ${source}.\n` +
      `# Wrong name? Re-run with --owner <name>. It is what people will @mention.`
    : `# Creating bare names (--no-owner). Nothing tells these apart from another\n` +
      `# operator's set if one is ever installed in this community.`,
);

for (const cmd of commands) {
  if (cmd.manual) {
    console.log(
      `\n# ${cmd.label}: set these in Buzz Desktop — no CLI flag exists for them`,
    );
    for (const m of cmd.manual) console.log(`#   ${m}`);
    continue;
  }

  if (!run) {
    const shown = cmd.argv
      .map((a) =>
        /[^\w@%+=:,./-]/.test(a) ? `'${a.replace(/'/g, `'\\''`)}'` : a,
      )
      .join(" ");
    console.log(`\n# ${cmd.label}`);
    console.log(
      cmd.stdin
        ? `buzz ${shown} < ${path.relative(process.cwd(), cmd.stdin)}`
        : `buzz ${shown}`,
    );
    continue;
  }

  console.log(`\n→ ${cmd.label}`);
  try {
    const out = execFileSync("buzz", cmd.argv, {
      input: cmd.stdin ? fs.readFileSync(cmd.stdin) : undefined,
      encoding: "utf8",
    });
    console.log(out.trim());
  } catch (err) {
    console.error(`  failed: ${err.stderr?.toString().trim() || err.message}`);
    console.error(
      "  Stopping — fix this before continuing so the rest is not half-applied.",
    );
    process.exit(1);
  }
}

if (!run) {
  console.log("\n# Review the above, then re-run with --run to execute.");
  console.log(
    "# Each command opens a form in Buzz Desktop that the owner must save.",
  );
}
