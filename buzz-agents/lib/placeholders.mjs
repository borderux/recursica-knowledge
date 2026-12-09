/**
 * Shared placeholder handling for the export and restore scripts.
 *
 * Prompts in this repository are stored with `{{TOKEN}}` markers wherever a value
 * is specific to one installation — a cloud project, a repository, a checkout path.
 * The real values live in `local-values.json`, which is gitignored.
 */

import { asRedactions, parseNamesList } from "./names-list.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const buzzAgentsDir = path.join(__dirname, "..");
export const placeholdersPath = path.join(buzzAgentsDir, "placeholders.json");

/**
 * The local files are gitignored, and a gitignored file does not exist in a linked
 * worktree — which is where every commit in this repository is actually made.
 *
 * So resolving them next to this script means the name rules load in the main checkout
 * and silently do not load anywhere real work happens. The checker still warned, but a
 * warning printed on every commit in every worktree is one nobody reads, and the rules
 * that catch participant names were the ones not running.
 *
 * Fall back to the main worktree, which `--git-common-dir` locates from anywhere inside
 * the clone. Same clone by definition, so this cannot reach another operator's rules.
 * Any failure — no git, not a repository, an old git — returns null and leaves the
 * original path in place, so the warning still names somewhere real.
 */
function mainWorktreeBuzzAgentsDir() {
  try {
    const commonDir = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      {
        cwd: buzzAgentsDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    return commonDir ? path.join(path.dirname(commonDir), "buzz-agents") : null;
  } catch {
    return null;
  }
}

function resolveLocal(name) {
  const here = path.join(buzzAgentsDir, name);
  if (fs.existsSync(here)) return here;
  const mainDir = mainWorktreeBuzzAgentsDir();
  const there = mainDir && path.join(mainDir, name);
  return there && there !== here && fs.existsSync(there) ? there : here;
}

export const localValuesPath = resolveLocal("local-values.json");

/** The Studio's copy of the names list, which the cluster's owner can read (NAMES-LIST.md). */
export const STUDIO_NAMES_LIST = "/opt/recursica-private/local-redactions.json";

/** The checkout's own names list, or its main worktree's: the file refresh-local-redactions.mjs writes. */
export const checkoutRedactionsPath = resolveLocal("local-redactions.json");

/**
 * The names list a check reads: the file RECURSICA_NAMES_LIST names, else the checkout's own (or its
 * main worktree's), else the Studio's copy when this account can read it. So a clone on the Studio
 * needs no copy of its own. With none of them, the checkout's path, so a warning names somewhere real.
 */
function namesListPath() {
  if (process.env.RECURSICA_NAMES_LIST) return process.env.RECURSICA_NAMES_LIST;
  if (fs.existsSync(checkoutRedactionsPath)) return checkoutRedactionsPath;
  try {
    fs.accessSync(STUDIO_NAMES_LIST, fs.constants.R_OK);
    return STUDIO_NAMES_LIST;
  } catch {
    return checkoutRedactionsPath;
  }
}
export const localRedactionsPath = namesListPath();

export const TOKEN_PATTERN = /\{\{([A-Z0-9_]+)\}\}/g;

export function loadPlaceholders() {
  const raw = JSON.parse(fs.readFileSync(placeholdersPath, "utf8"));
  return { tokens: raw.tokens ?? {}, redactions: raw.redactions ?? [] };
}

export function loadValues(file) {
  if (!fs.existsSync(file)) return null;
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  // Ignore $comment-style keys so the example file can carry guidance.
  return Object.fromEntries(
    Object.entries(raw).filter(([k]) => !k.startsWith("$")),
  );
}

/** Where the nest is, by the same precedence bootstrap-nest.mjs uses. */
export function nestPath() {
  return path.resolve(
    process.env.BUZZ_HOME || path.join(os.homedir(), ".buzz"),
  );
}

/**
 * Add the values that follow from the nest location rather than being looked up.
 *
 * Every consumer of `local-values.json` needs these, not just the installer: Janice's
 * prompt carries {{TRANSCRIPT_DIR}}, and the docs tell operators to leave it blank
 * because bootstrap derives it. When only bootstrap derived it, restore-agents.mjs
 * read the file directly, found the token unset, and refused to open Janice's draft —
 * so following the instructions produced a fail-closed stop at the next step.
 *
 * Callers that know the nest (bootstrap has --nest) pass it in; everyone else gets the
 * default. One rule in one place: two copies of a derivation are two things to disagree.
 */
export function deriveValues(values, nest = nestPath()) {
  const out = { ...values };
  // Claude Code encodes the cwd by replacing every '/' and '.' with '-'.
  if (!out.TRANSCRIPT_DIR) {
    out.TRANSCRIPT_DIR = path.join(
      os.homedir(),
      ".claude",
      "projects",
      nest.replace(/[/.]/g, "-"),
    );
  }
  // Known, not asked for — the nest is not always ~/.buzz.
  out.BUZZ_HOME = nest;
  return out;
}

/**
 * Replace real values with their tokens.
 *
 * Longest value first. Without that ordering a short value that is a substring of a
 * longer one (a bare repo name inside its `owner/name` form) would match first and
 * corrupt the longer token.
 */
export function tokenize(text, values) {
  const byLength = Object.entries(values).sort(
    (a, b) => String(b[1]).length - String(a[1]).length,
  );
  let out = text;
  for (const [token, value] of byLength) {
    if (!value) continue;
    out = out.split(value).join(`{{${token}}}`);
  }
  return out;
}

/**
 * Redactions are regexes rather than literal strings. A literal would mean writing
 * the text being removed into placeholders.json, which puts it back in the repo.
 */
export function applyRedactions(text, redactions) {
  let out = text;
  for (const r of redactions) {
    out = out.replace(new RegExp(r.pattern, r.flags ?? "g"), r.replace);
  }
  return out;
}

/** Escape a literal string so it can be used inside a regular expression. */
export function escapeLiteral(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Redactions whose subject cannot be written down in this repository.
 *
 * The declared redactions in placeholders.json are regexes precisely so a rule never has
 * to spell out the text it removes. That works for anything with a shape — a home
 * directory, an identifier prefix. It does not work for a name: there is no pattern that
 * matches "this client" or "the people in their interviews" and nothing else.
 *
 * placeholders.json used to carry a handful of those as literals anyway, on the argument
 * that they were already in the history so the working tree cost nothing. That trade is
 * no longer accepted — a client name does not go in this repository in any file, and the
 * literals were removed. NOTHING identifying goes back into a versioned file. If a rule
 * needs to name its subject, its home is here.
 *
 * That home is the names list, local-redactions.json, which is gitignored. lib/names-list.mjs reads
 * it, and buzz-agents/NAMES-LIST.md says what goes in it:
 *
 *   people        { "A": [spellings] }: each spelling becomes, and is reported as, "Person A"
 *   clients       { "<code name>": [spellings] }: each becomes, and is reported as, the code name
 *   client_people { "<code name>_A": [spellings] }: "Acme person A" for acme_A; the code name
 *                 must be a key in clients
 *   vendors       { "vendor_A": [spellings] }: "Vendor A"
 *   participants  { "1": [spellings] }: "Participant 1". GENERATED from a client dataset by
 *                 refresh-local-redactions.mjs, which keeps people and clients as they are
 *
 * buzz-agents/local-redactions.schema.json is its shape, and a list that doesn't fit is refused.
 * A spelling matches in any casing, and spellings apply longest first. The old shape,
 * { manual, redactions } of { find, replace, label }, is still read until every copy is
 * converted. Callers print the label, never the spelling, or a leak warning in CI output
 * becomes the leak.
 */
export function loadLocalRedactions(file = localRedactionsPath) {
  if (!fs.existsSync(file)) return [];
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // The parser's message can quote the text, so it is never passed on.
    throw new NamesListError(`the names list at ${file} isn't JSON`);
  }
  // A list that doesn't fit local-redactions.schema.json is refused, never half-applied: a check that
  // passes on half a list looks the same as one that passed on all of it.
  const { problems, entries } = parseNamesList(raw);
  if (problems.length)
    throw new NamesListError(
      `the names list at ${file} doesn't fit buzz-agents/local-redactions.schema.json:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "  node buzz-agents/scripts/names-list.mjs check <file> says the same. Nothing was checked against it.",
    );
  return asRedactions(entries);
}

/** A names list that can't be read or doesn't fit the schema. Its message names keys, never a spelling. */
export class NamesListError extends Error {}

/**
 * Which local redactions still match — reported by label, never by subject.
 *
 * Separate from findLeaks because that one reports token names, and these have no
 * token: the whole point is that the value has no business being in this repo under
 * any name.
 */
export function findLiteralLeaks(text, localRedactions) {
  // Several spellings share one label, so each label is said once.
  return [
    ...new Set(
      localRedactions
        .filter((r) => new RegExp(r.pattern, r.flags ?? "g").test(text))
        .map((r) => r.label),
    ),
  ];
}

/**
 * Redaction patterns that matched nothing — a rule that has silently stopped working.
 *
 * `structural: true` is exempt, and the distinction is the whole point of the flag.
 *
 * A literal redaction targets one known string, so matching nothing means the text moved and the
 * rule is now pointing at nowhere. Worth reporting: it has stopped working and nobody would know.
 *
 * A structural one matches a *shape* — any client dataset, any client service-account name — and
 * exists to catch a name nobody has written yet. Matching nothing is what success looks like, and
 * it is the normal state on a clean repository. Reporting it means the warning fires on every run
 * forever, and a warning that is always there gets read as decoration — which is exactly how the
 * next one, about a rule that genuinely has broken, gets read too.
 *
 * Same reasoning as the `portableOnly` exemption on token warnings. The flag was already declared
 * on both structural patterns in placeholders.json and read by nothing; this is what it is for.
 */
export function findStaleRedactions(text, redactions) {
  return redactions
    .filter((r) => !r.structural)
    .filter((r) => !new RegExp(r.pattern, r.flags ?? "g").test(text))
    .map((r) => r.pattern);
}

/**
 * Fail-closed check: no configured value may survive into a stored prompt.
 * Returns the tokens whose values still appear in the text.
 */
export function findLeaks(text, values) {
  return Object.entries(values)
    .filter(([, value]) => value && text.includes(value))
    .map(([token]) => token);
}

/** Replace tokens with real values. Returns the text plus any tokens left unresolved. */
export function detokenize(text, values) {
  const missing = new Set();
  const out = text.replace(TOKEN_PATTERN, (match, token) => {
    if (values[token] === undefined || values[token] === "") {
      missing.add(token);
      return match;
    }
    return values[token];
  });
  return { text: out, missing: [...missing] };
}
