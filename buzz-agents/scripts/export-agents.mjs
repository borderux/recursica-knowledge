#!/usr/bin/env node
/**
 * Export Buzz agent personas from Buzz Desktop's local state into this repo.
 *
 * Reads Buzz Desktop's `managed-agents.json` and writes one folder per agent under
 * `buzz-agents/agents/<name>/`, containing:
 *
 *   agent.json        portable settings only
 *   SYSTEM_PROMPT.md  the prompt as real markdown, so it diffs and branches
 *   avatar.png        the agent's picture, pulled off the relay
 *
 * The prompt is deliberately NOT stored inside agent.json. A prompt embedded as a
 * JSON string is a single line of escaped `\n`s — unreviewable in a PR and useless
 * to `git blame`. Versioning the prompt properly is the whole point of this
 * directory, so it gets its own file.
 *
 * SECRETS: fields are copied by ALLOWLIST (`PORTABLE_FIELDS`), never by denylist.
 * `managed-agents.json` contains `auth_tag`, a live relay credential. If Buzz adds
 * a new secret field in a future release, an allowlist ignores it by default; a
 * denylist would publish it. Do not convert this to a denylist.
 *
 * IDENTIFIERS: values specific to this installation — the cloud project, the repos —
 * are replaced with `{{TOKEN}}` markers before anything is written. The real values
 * come from the gitignored `local-values.json` and are supplied again at install
 * time by `restore-agents.mjs`. Nothing is written if a configured value survives
 * into the output.
 *
 * Usage:
 *   node buzz-agents/scripts/export-agents.mjs [--input <path>] [--check]
 *
 *   --check  exit 1 if the export would change anything (for CI drift detection)
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import {
  loadPlaceholders,
  loadValues,
  localValuesPath,
  loadLocalRedactions,
  localRedactionsPath,
  findLiteralLeaks,
  tokenize,
  applyRedactions,
  findLeaks,
  findStaleRedactions,
  deriveValues,
} from "../lib/placeholders.mjs";
import { canonicalAgentName, portableAgentName } from "../lib/agent-names.mjs";
import {
  AVATAR_FILE,
  describeAvatar,
  fetchAvatar,
  renderAvatar,
} from "../lib/avatars.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const agentsDir = path.join(__dirname, "..", "agents");
const repoRoot = path.join(__dirname, "..", "..");

function getAllTextFiles(dir) {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // `dist` joins node_modules here now that an agent can ship an app: a built bundle is
      // megabytes of minified generated text, and scanning it for leaks reports the source
      // file's problem twice, or invents one out of a mangled identifier.
      if (
        entry.name === ".resolved" ||
        entry.name === "node_modules" ||
        entry.name === "dist"
      )
        continue;
      files.push(...getAllTextFiles(fullPath));
    } else if (
      // The gitignored local files hold the real values on purpose — they are the
      // answer key, not repository content. Scanning them reports every value as a
      // leak in the one place it is supposed to live, and buries the real findings.
      entry.name === "local-values.json" ||
      entry.name === "local-redactions.json"
    ) {
      continue;
    } else if (entry.isFile()) {
      if (
        entry.name.endsWith(".png") ||
        entry.name.endsWith(".jpg") ||
        entry.name.endsWith(".jpeg") ||
        entry.name === "toolbox" ||
        entry.name === "local-values.json" ||
        entry.name === "local-values.example.json" ||
        entry.name === "placeholders.json" ||
        // Recursica token files, written into an app's web/ by npm install. Generated, gitignored,
        // 2.7 MB between them, and nothing a redaction rule could ever have to say about them.
        entry.name.startsWith("recursica_") ||
        entry.name === "recursica.json" ||
        entry.name === "package-lock.json"
      )
        continue;
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Settings that describe WHAT the agent is. These recreate the agent anywhere.
 * Everything absent from this list is either machine-local (pubkey, relay_url,
 * persona_id, runtime_pid, backend_agent_id, provider_binary_path, timestamps,
 * last_* status, is_active, avatar_url) or secret (auth_tag).
 *
 * avatar_url is excluded on purpose — it names the community it was uploaded to and
 * means nothing in a different one. The image behind it is stored instead, as
 * `avatar.png`; see ../lib/avatars.mjs.
 */
const PORTABLE_FIELDS = [
  "name",
  "display_name",
  "is_builtin",
  "runtime",
  "provider",
  "model",
  "respond_to",
  "respond_to_allowlist",
  "parallelism",
  "turn_timeout_seconds",
  "idle_timeout_seconds",
  "max_turn_duration_seconds",
  "start_on_app_launch",
  "auto_restart_on_config_change",
  "agent_args",
  "agent_command_override",
  "acp_command",
  "mcp_command",
  "backend",
];

function defaultInputPath() {
  const appSupport = path.join(
    os.homedir(),
    "Library",
    "Application Support",
    "xyz.block.buzz.app",
    "agents",
    "managed-agents.json",
  );
  if (fs.existsSync(appSupport)) return appSupport;
  // Linux / non-macOS Buzz Desktop
  return path.join(
    os.homedir(),
    ".config",
    "xyz.block.buzz.app",
    "agents",
    "managed-agents.json",
  );
}

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const inputIdx = args.indexOf("--input");
const inputPath = inputIdx !== -1 ? args[inputIdx + 1] : defaultInputPath();

let entries = [];
if (fs.existsSync(inputPath)) {
  const parsed = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  if (Array.isArray(parsed)) entries = parsed;
} else if (!checkOnly) {
  console.error(`No managed-agents.json at ${inputPath}`);
  console.error(
    "Pass --input <path> if Buzz Desktop stores its state elsewhere.",
  );
  process.exit(1);
}

const { tokens, redactions } = loadPlaceholders();
const localValues = loadValues(localValuesPath);

/**
 * Literal redactions — client slug, participant names, transcript filenames — come from
 * a gitignored file, because writing them down in a versioned one publishes the very
 * thing they exist to remove.
 *
 * A missing file used to be a warning. It cannot be: this script WRITES prompts into the
 * repository, and with no local redactions loaded the only rules left are the structural
 * ones in placeholders.json, which by design name nobody. So an export with the file
 * absent is precisely an unguarded export, and it printed one line of warning before
 * doing exactly what it would have done anyway. It now refuses.
 *
 * --check still runs, because a read-only report writing nothing cannot leak anything,
 * and CI on a clone with no dataset behind it should still be able to detect drift. It
 * says loudly that the guard was off.
 */
const localRedactions = loadLocalRedactions();
if (localRedactions.length === 0) {
  const how = [
    `  no local-redactions.json at ${localRedactionsPath}`,
    "",
    "      Write people and clients by copying buzz-agents/local-redactions.example.json",
    "      (buzz-agents/NAMES-LIST.md says what goes in it), and generate participants:",
    "        node buzz-agents/scripts/refresh-local-redactions.mjs --key <key> --dataset <dataset>",
    "      On the Studio, the list's owner keeps a copy for every clone; the file is gitignored.",
  ].join("\n");

  if (checkOnly) {
    console.warn(`  ! ${how}\n`);
    console.warn(
      "      --check writes nothing, so this is a warning. A real export will refuse.\n",
    );
  } else {
    console.error(
      `\n\x1b[31m✗ Refusing to export with no literal redactions loaded.\x1b[0m\n\n${how}\n`,
    );
    process.exit(1);
  }
}
const allRedactions = [...redactions, ...localRedactions];

if (!checkOnly && Object.keys(tokens).length > 0 && localValues === null) {
  console.error(`No local-values.json at ${localValuesPath}`);
  console.error(
    "placeholders.json declares tokens, so their values are needed to replace them.",
  );
  console.error(
    "Copy buzz-agents/local-values.example.json to local-values.json and fill it in.",
  );
  process.exit(1);
}

// Derived values must be tokenized on the way out, not just resolved on the way in.
// Janice's live prompt holds an absolute path under the operator's home directory; if
// TRANSCRIPT_DIR is not among the values, tokenize() leaves it alone and findLeaks() has
// no value to look for either — so the export would commit someone's real home path into
// a public repository, with both guards reporting clean.
//
// `portableOnly` tokens are excluded. They appear only in the artifacts under `portable/`,
// never in a prompt Buzz receives, so no operator will ever have a value for one and this
// warning would fire on every export forever. A warning that is always present is read as
// decoration, and the next one — the one about a real missing value — gets read the same way.
const values = deriveValues(localValues ?? {});
const unset = Object.keys(tokens).filter((t) => !values[t] && !tokens[t].portableOnly);
if (unset.length) {
  console.warn(
    `  ! local-values.json has no value for: ${unset.join(", ")} — those tokens cannot be applied.`,
  );
}

/**
 * The file holds two kinds of entry:
 *   persona  — the definition; has `slug`, and `persona_id` is null
 *   instance — a persona bound to this community; has `pubkey` and `persona_id`
 * Only personas are portable, so those are what we export.
 */
const allPersonas = entries.filter((e) => e.slug && !e.persona_id);
const instances = entries.filter((e) => e.persona_id);

/**
 * Built-in agents ship with Buzz itself. They are not ours to version: every
 * community already has them, storing them here would imply we maintain them, and
 * a Buzz upgrade would show up as an unexplained diff. Filtering on `is_builtin`
 * rather than a name list means a new agent of ours is picked up automatically.
 */
const personas = allPersonas.filter((p) => !p.is_builtin);
const builtins = allPersonas.filter((p) => p.is_builtin).map((p) => p.name);

/**
 * Every agent name the repository already holds, which is what tells `portableAgentName`
 * which half of a bracketed name is the agent. Directory names alone are enough here: the
 * export derives its directory from this, so an agent with no directory yet is a new one
 * and the outer half of its name is the right answer for it.
 */
const storedAgentNames = fs.existsSync(agentsDir)
  ? fs
      .readdirSync(agentsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [];

if (allPersonas.length === 0) {
  console.error(
    "Found no persona entries (an entry with `slug` set and `persona_id` null).",
  );
  process.exit(1);
}

if (builtins.length) {
  console.log(`  Skipping Buzz built-ins: ${builtins.join(", ")}`);
}

if (personas.length === 0) {
  console.error("Found no non-built-in agents to export.");
  process.exit(1);
}

const changed = [];
const rawPrompts = [];

// Canonical, so `Claire (Alex)` exports to agents/claire/ and updates the definition she
// came from. Without stripping the owner suffix this wrote agents/claire-alex/ beside it —
// a duplicate of the same agent, one per operator who ever exported.
//
// `portableAgentName` because an operator running one Claire per client names them the
// other way round — `acme (Claire)` — and stripping the brackets from that yields the
// client, so the export would have written agents/acme/ beside agents/claire/. Same bug as
// the one that made sync-prompts blind to those installs; see that function for how the
// repo's own list decides which half is the agent.
const dirFor = (persona) =>
  portableAgentName(persona.name || persona.display_name, storedAgentNames)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Directories more than one install wants to write, disagreeing about what to put there.
 *
 * Resolving the inverted form correctly is what creates this: four Claires that used to
 * scatter into agents/<client>/ now all name agents/claire/, and the loop below writes as
 * it goes, so the last one silently becomes the committed definition. Which of four is the
 * real one is not a thing this script can know — and the export exists precisely to capture
 * edits that live nowhere else, so picking wrong loses the work it was run to save.
 *
 * Compared in stored form, not raw. Installs of one agent differ by exactly the values the
 * tokenizer replaces, so raw prompts disagree for every fenced install and a raw comparison
 * would contest every directory that has more than one. Identical stored forms mean the
 * choice does not matter and the export proceeds.
 */
const storedForm = (persona) => {
  let t = persona.system_prompt ?? "";
  if (!t.endsWith("\n")) t += "\n";
  return applyRedactions(tokenize(t, values), allRedactions);
};

const contested = new Set();
{
  const byDir = new Map();
  for (const p of personas) {
    const d = dirFor(p);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(p);
  }
  for (const [d, group] of byDir) {
    if (group.length < 2) continue;
    if (new Set(group.map(storedForm)).size > 1) contested.add(d);
  }
}

const contestedNames = new Map();

for (const persona of personas) {
  const dirName = dirFor(persona);

  if (contested.has(dirName)) {
    if (!contestedNames.has(dirName)) contestedNames.set(dirName, []);
    contestedNames.get(dirName).push(persona.display_name ?? persona.name);
    continue;
  }

  const outDir = path.join(agentsDir, dirName);

  const config = {};
  for (const field of PORTABLE_FIELDS) {
    if (persona[field] !== undefined) config[field] = persona[field];
  }
  // The owner suffix is local to one install. Storing `Claire (Alex)` would put one
  // operator's name in the definition every other operator restores from. The inverted
  // form carries a client name, which must reach the repository even less.
  for (const field of ["name", "display_name"]) {
    if (config[field] !== undefined)
      config[field] = portableAgentName(config[field], storedAgentNames);
  }
  config.system_prompt_file = "SYSTEM_PROMPT.md";

  /**
   * Avatars are fetched only when the relay's copy has actually changed. The hash in
   * the media URL is the hash of the bytes, so the recorded `avatar_source_sha256`
   * answers "is this current?" without a download — and, because the stored file is
   * downscaled, without the re-encode ever being mistaken for drift.
   */
  const avatar = describeAvatar(persona.avatar_url);
  const avatarPath = path.join(outDir, AVATAR_FILE);
  let avatarBytes = null;

  if (avatar) {
    const priorPath = path.join(outDir, "agent.json");
    const prior = fs.existsSync(priorPath)
      ? JSON.parse(fs.readFileSync(priorPath, "utf8"))
      : null;
    const current =
      prior?.avatar_source_sha256 === avatar.hash && fs.existsSync(avatarPath);

    if (current || checkOnly) {
      if (!current) changed.push(path.relative(repoRoot, avatarPath));
      config.avatar_file = AVATAR_FILE;
      config.avatar_source_sha256 = avatar.hash;
    } else {
      try {
        const raw =
          avatar.inline ?? fetchAvatar(persona.avatar_url, avatar.hash);
        const rendered = renderAvatar(raw, avatar.hash);
        avatarBytes = rendered.bytes;
        config.avatar_file = AVATAR_FILE;
        config.avatar_source_sha256 = avatar.hash;
        if (!rendered.resized) {
          console.warn(
            `  ! ${persona.name}: could not run sips — storing the avatar at full size ` +
              `(${(rendered.bytes.length / 1e6).toFixed(1)} MB).`,
          );
        }
      } catch (err) {
        // Recording an avatar_file that is not on disk would be worse than recording
        // none, so the fields are left off and the reason is stated.
        console.warn(
          `  ! ${persona.name}: no avatar written — ${err.message.trim().split("\n")[0]}`,
        );
        console.warn(
          "      Needs the `buzz` CLI on PATH with credentials for the relay holding it.",
        );
      }
    }
  }

  // A persona's prompt is copied onto its instance when the agent is created.
  // If they have since diverged, the running agent is not the recorded one —
  // say so rather than silently exporting the stale side.
  const instance = instances.find((i) => i.persona_id === persona.slug);
  if (instance && instance.system_prompt !== persona.system_prompt) {
    console.warn(
      `  ! ${persona.name}: persona prompt (${persona.system_prompt.length} chars) differs from ` +
        `the running instance (${instance.system_prompt.length} chars). Exporting the persona.`,
    );
  }

  let prompt = persona.system_prompt ?? "";
  if (!prompt.endsWith("\n")) prompt += "\n";

  rawPrompts.push(prompt);
  prompt = applyRedactions(tokenize(prompt, values), allRedactions);

  const leaks = findLeaks(prompt, values);
  if (leaks.length) {
    console.error(
      `\n${persona.name}: refusing to write — these values survived tokenization: ${leaks.join(", ")}`,
    );
    console.error(
      "Check local-values.json for a value that overlaps another, then re-run.",
    );
    process.exit(1);
  }

  const writes = [
    [path.join(outDir, "agent.json"), JSON.stringify(config, null, 2) + "\n"],
    [path.join(outDir, "SYSTEM_PROMPT.md"), prompt],
  ];

  for (const [file, contents] of writes) {
    const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (existing === contents) continue;
    changed.push(path.relative(repoRoot, file));
    if (!checkOnly) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(file, contents);
    }
  }

  if (avatarBytes) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(avatarPath, avatarBytes);
    changed.push(path.relative(repoRoot, avatarPath));
  }

  const applied = Object.keys(tokens).filter((t) =>
    prompt.includes(`{{${t}}}`),
  );
  console.log(
    `  ${persona.name.padEnd(8)} ${prompt.length} chars` +
      (applied.length ? `  [${applied.join(", ")}]` : "") +
      (config.avatar_file ? "  +avatar" : "") +
      `  → buzz-agents/agents/${dirName}/`,
  );
}

for (const [dirName, names] of contestedNames) {
  console.log(
    `\n  ! buzz-agents/agents/${dirName}/ not written: ${names.length} installs of this ` +
      "agent are running different prompts",
  );
  for (const n of names) console.log(`      ${n}`);
  console.log(
    "    They share one stored definition, so exporting would commit whichever came last\n" +
      "    and silently discard the rest. Bring them into line first — the per-install\n" +
      "    report says which are behind and which hold edits:\n\n" +
      "      node buzz-agents/scripts/sync-prompts.mjs --diff\n",
  );
}

// Scan all files under nest/ and buzz-agents/ using findLeaks and findStaleRedactions
const buzzDir = path.join(__dirname, "..");
const nestDir = path.join(repoRoot, "nest");
const scannedFiles = [
  ...getAllTextFiles(buzzDir),
  ...getAllTextFiles(nestDir),
];
const allScannedTexts = [...rawPrompts];
let leakCount = 0;

for (const file of scannedFiles) {
  try {
    const content = fs.readFileSync(file, "utf8");
    allScannedTexts.push(content);
    if (Object.keys(values).length > 0) {
      const isAgentPrompt = file.includes("/buzz-agents/agents/");
      const checkValues = isAgentPrompt
        ? values
        : Object.fromEntries(
            Object.entries(values).filter(
              ([k]) => k !== "KNOWLEDGE_REPO_NAME",
            ),
          );
      const leaks = findLeaks(content, checkValues);
      if (leaks.length) {
        console.error(
          `\n  ! ${path.relative(repoRoot, file)}: leaked values survived: ${leaks.join(", ")}`,
        );
        leakCount++;
      }
    }
    // Reported by label. Printing what matched would put the name in the CI log,
    // which is the same exposure with extra steps.
    const nameLeaks = findLiteralLeaks(content, localRedactions);
    if (nameLeaks.length) {
      console.error(
        `\n  ! ${path.relative(repoRoot, file)}: ${nameLeaks.length} local redaction(s) matched: ${nameLeaks.join(", ")}`,
      );
      leakCount++;
    }
  } catch {
    // Ignore non-utf8 files
  }
}

if (leakCount > 0) {
  console.error(`\nFound ${leakCount} file(s) with leaked values.`);
  process.exit(1);
}

const stale = findStaleRedactions(allScannedTexts.join("\n"), redactions);
if (stale.length) {
  console.warn(
    `\n  ! ${stale.length} redaction pattern(s) matched nothing — review or remove:`,
  );
  for (const s of stale) console.warn(`      ${s}`);
}

if (checkOnly) {
  if (changed.length) {
    console.error(`\nOut of date — ${changed.length} file(s) would change:`);
    for (const f of changed) console.error(`  ${f}`);
    console.error("\nRun: node buzz-agents/scripts/export-agents.mjs");
    process.exit(1);
  }
  // A contested directory produces no diff, because nothing was compared — so reporting
  // "up to date" here would be the check passing on the agents it could not read at all.
  if (contestedNames.size) {
    console.error(
      `\nCould not export ${contestedNames.size} agent(s); see above. Nothing else is out of date.`,
    );
    process.exit(1);
  }
  console.log("\nUp to date.");
} else {
  console.log(
    changed.length ? `\nWrote ${changed.length} file(s).` : "\nNo changes.",
  );
}
