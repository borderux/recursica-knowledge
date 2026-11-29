#!/usr/bin/env node
/**
 * An agent's method file describes the agent's method, and nothing about where the agent runs.
 *
 * The method files are `agents/<name>/SKILL.md`, `agents/<name>/subagents/<sub>/SKILL.md`, and
 * a per-target body `agents/<name>/SKILL.<target>.md`. Implementation details — a data store, a
 * document service, an agent platform, a tool name, a data fence, a path, a script, a model —
 * belong in the agent's `platform/*.md` fragments, in `runtime/*.json`, or in harness code.
 * Neither folder is read here.
 *
 * Two checks run over every method file in full, not only over a diff:
 *
 *   terms   Each technology in scripts/fixtures/agent-method-terms.json. The list is public,
 *           so a hit prints the file, the line and the term.
 *   names   A client, a person, an email address or a phone number, by the names checker
 *           (buzz-agents/scripts/check-text-for-names.mjs) and its rules. The client list is
 *           private: local-redactions.json on a machine, the LOCAL_REDACTIONS_JSON secret in
 *           CI. A hit prints the file, the line and the rule's label, never the matched text.
 *           Without the private list, the structural and contact-detail rules still run, and
 *           the log says the name rules did not.
 *
 * A per-target body, such as SKILL.recursicachat.md, is built for that one target only, so it may
 * name its own platform (an entry's `ownTarget`) and no other technology.
 *
 * One kind of built file is read too: a harness prompt, `portable/harness/agents/<name>.md`. The
 * knowledge MCP server serves it to a model with no tools, whose harness gives it the material in
 * the message. Its platform fragment, platform/harness.md, is the one fragment that must name no
 * technology either, and checking the built file checks the method and the fragment together. A
 * harness prompt has no known hits: a hit there fails at once.
 *
 * In the front matter only `description` is read. `name`, `tools`, `targets`, `license` and
 * `metadata` are exempt: a subagent's `tools:` line is the subagent's tool allowlist, which must
 * name the platform's tools, and `name` carries the deploy token the allowlist is keyed by. The
 * names check reads the front matter too, because no line of a public file may name a client.
 *
 * A `<!-- platform:NAME -->` marker line is exempt from the terms check. The build replaces the
 * marker with the platform's fragment, so the marker's name never reaches an agent.
 *
 * scripts/fixtures/agent-method-known.json lists today's hits, per file and term, with a count.
 * The list is printed on every run. Each known count is a ceiling: a count above it fails, and a
 * count below it passes with a note that the entry can come down. So several cleanup pull requests
 * can land in any order without each editing the list, and one later change lowers it. Names hits are never
 * known. A client or a person in a public file is a leak to fix now, not a backlog.
 *
 * Usage:
 *   node scripts/check-agent-method-terms.mjs            check the tree
 *   node scripts/check-agent-method-terms.mjs --list     print every hit, known or not
 *   node scripts/check-agent-method-terms.mjs --write-known
 *        rewrite the known list from today's hits; a person reads the diff before committing
 *   --root <dir>  --terms <file>  --known <file>   for the tests
 *
 * Exit: 0 clean, 1 a problem.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** `agents/<name>/SKILL.md`, `agents/<name>/SKILL.<target>.md`, `agents/<name>/subagents/<sub>/SKILL.md`. */
const METHOD_FILE =
  /^agents\/[^/]+\/(?:SKILL(?:\.([a-z][a-z-]*))?\.md|subagents\/[^/]+\/SKILL\.md)$/;

/** A built harness prompt, `portable/harness/agents/<name>.md`, checked like a method file. */
export const HARNESS_DIR = "portable/harness/agents";
const HARNESS_FILE = /^portable\/harness\/agents\/[^/]+\.md$/;

/** Whether a checked file is a built harness prompt, which may have no known hits. */
export const isHarnessPrompt = (rel) => HARNESS_FILE.test(rel);

export function methodFiles(root) {
  const agentsDir = path.join(root, "agents");
  if (!fs.existsSync(agentsDir)) return [];
  const out = [];
  const harness = path.join(root, HARNESS_DIR);
  if (fs.existsSync(harness))
    for (const f of fs.readdirSync(harness)) out.push(`${HARNESS_DIR}/${f}`);
  for (const agent of fs.readdirSync(agentsDir, { withFileTypes: true })) {
    if (!agent.isDirectory()) continue;
    const base = path.join(agentsDir, agent.name);
    for (const f of fs.readdirSync(base)) out.push(`agents/${agent.name}/${f}`);
    const subs = path.join(base, "subagents");
    if (fs.existsSync(subs))
      for (const sub of fs.readdirSync(subs))
        out.push(`agents/${agent.name}/subagents/${sub}/SKILL.md`);
  }
  return out
    .filter(
      (rel) =>
        (METHOD_FILE.test(rel) || HARNESS_FILE.test(rel)) &&
        fs.existsSync(path.join(root, rel)),
    )
    .sort();
}

/** The target a per-target body is built for, or null for SKILL.md. */
export function ownTarget(rel) {
  return rel.match(METHOD_FILE)?.[1] ?? null;
}

export function loadTerms(file) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return raw.terms.map((t) => ({
    ...t,
    regex: new RegExp(
      t.pattern ??
        `(?<![\\w-])${t.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`,
      (t.ignoreCase ? "i" : "") + "g",
    ),
    // `except`: words the pattern matches that are part of a method, such as a tag's own id.
    except: new Set(t.except ?? []),
  }));
}

/** Whether a term names something on a line: a match that isn't one of the term's `except` words. */
export function names(t, line) {
  t.regex.lastIndex = 0;
  for (const m of line.matchAll(t.regex)) if (!t.except?.has(m[0])) return true;
  return false;
}

const MARKER = /^\s*<!-- platform:[a-z0-9-]+ -->\s*$/;

/**
 * The lines the terms check reads, with their line numbers. In the front matter, only the
 * `description` key and its indented continuation lines.
 */
export function checkedLines(text) {
  const lines = text.split("\n");
  const out = [];
  let i = 0;
  if (lines[0] === "---") {
    let inDescription = false;
    for (i = 1; i < lines.length && lines[i] !== "---"; i++) {
      const line = lines[i];
      if (/^\S/.test(line)) inDescription = /^description:/.test(line);
      if (inDescription && !MARKER.test(line))
        out.push({ line: i + 1, text: line });
    }
    i++;
  }
  for (; i < lines.length; i++)
    if (lines[i].trim() && !MARKER.test(lines[i]))
      out.push({ line: i + 1, text: lines[i] });
  return out;
}

/** `[{ line, term, kind }]` for one file. A term counts once per line. */
export function termHits(rel, text, terms) {
  const target = ownTarget(rel);
  const hits = [];
  for (const { line, text: l } of checkedLines(text))
    for (const t of terms)
      if (names(t, l) && !(target && t.ownTarget === target))
        hits.push({ line, term: t.term, kind: t.kind });
  return hits;
}

/** `{ file: { term: count } }` from the hits of every file. */
export function countHits(hitsByFile) {
  const out = {};
  for (const [rel, hits] of Object.entries(hitsByFile))
    for (const h of hits) {
      out[rel] ??= {};
      out[rel][h.term] = (out[rel][h.term] ?? 0) + 1;
    }
  return out;
}

/**
 * Compare today's counts with the known list, each known count a ceiling. Returns the failures as
 * lines of text: a count above its known count, or a hit with no entry.
 */
export function compareWithKnown(hitsByFile, known, knownName) {
  const counts = countHits(hitsByFile);
  const failures = [];
  for (const [rel, terms] of Object.entries(counts))
    for (const [term, n] of Object.entries(terms)) {
      const k = known[rel]?.[term] ?? 0;
      if (n <= k) continue;
      const lines = hitsByFile[rel]
        .filter((h) => h.term === term)
        .map((h) => h.line);
      const kind = hitsByFile[rel].find((h) => h.term === term).kind;
      failures.push(
        `${rel}  ${kind}: ${term} on ${n} line(s), ${k} known — line ${lines.join(", ")}`,
      );
    }
  return failures;
}

/**
 * The known entries above today's count: never a failure, since each count is a ceiling. Returned
 * as notes, printed on every run, so the list can be lowered in its own change.
 */
export function knownBelowCeiling(hitsByFile, known, knownName) {
  const counts = countHits(hitsByFile);
  const notes = [];
  for (const [rel, terms] of Object.entries(known))
    for (const [term, k] of Object.entries(terms)) {
      const n = counts[rel]?.[term] ?? 0;
      if (n >= k) continue;
      notes.push(
        n === 0
          ? `  · ${rel}  ${term} is fixed: its entry in ${knownName} can be removed`
          : `  · ${rel}  ${term} is on ${n} line(s) now, ${k} known: its count in ${knownName} can come down`,
      );
    }
  return notes;
}

/** One line per file with known entries, printed on every run. */
export function knownSummary(known) {
  return Object.entries(known).map(([rel, terms]) => {
    const total = Object.values(terms).reduce((a, b) => a + b, 0);
    const parts = Object.entries(terms)
      .map(([t, n]) => `${t} ${n}`)
      .join(", ");
    return `  · ${rel}: ${total} known (${parts})`;
  });
}

/**
 * The names checker's labels for a text, by running the checker itself, so its rules stay in one
 * place. Labels only: the checker never returns the matched text.
 */
function namesLabels(checker, text) {
  try {
    const out = execFileSync(process.execPath, [checker, "--json"], {
      input: text,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    });
    return JSON.parse(out).matched;
  } catch (err) {
    if (err.status === 2) return JSON.parse(err.stdout).matched;
    throw err;
  }
}

/**
 * `[{ line, label }]` for one file. The whole file is checked once; only a file that matches is
 * checked line by line, to find the line. A rule that matches only across lines reports line 0.
 */
export function namesHits(checker, text) {
  const labels = [...new Set(namesLabels(checker, text))];
  if (labels.length === 0) return [];
  const hits = [];
  const found = new Set();
  text.split("\n").forEach((l, i) => {
    if (!l.trim()) return;
    for (const label of new Set(namesLabels(checker, l))) {
      hits.push({ line: i + 1, label });
      found.add(label);
    }
  });
  for (const label of labels)
    if (!found.has(label)) hits.push({ line: 0, label });
  return hits;
}

function sortKnown(counts) {
  const out = {};
  for (const rel of Object.keys(counts).sort()) {
    out[rel] = {};
    for (const term of Object.keys(counts[rel]).sort())
      out[rel][term] = counts[rel][term];
  }
  return out;
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const argv = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 ? path.resolve(argv[i + 1]) : fallback;
  };
  const root = opt("--root", REPO);
  const termsFile = opt(
    "--terms",
    path.join(root, "scripts", "fixtures", "agent-method-terms.json"),
  );
  const knownFile = opt(
    "--known",
    path.join(root, "scripts", "fixtures", "agent-method-known.json"),
  );
  const knownName = path.relative(root, knownFile) || knownFile;
  const checker = path.join(
    root,
    "buzz-agents",
    "scripts",
    "check-text-for-names.mjs",
  );

  const terms = loadTerms(termsFile);
  const files = methodFiles(root);
  const hitsByFile = {};
  const namesFailures = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    const hits = termHits(rel, text, terms);
    if (hits.length) hitsByFile[rel] = hits;
    for (const h of namesHits(checker, text))
      namesFailures.push(
        `${rel}:${h.line || "?"}  names: ${h.label} (the matched text is not printed)`,
      );
  }

  if (argv.includes("--list")) {
    for (const [rel, hits] of Object.entries(hitsByFile))
      for (const h of hits)
        console.log(`${rel}:${h.line}  ${h.kind}: ${h.term}`);
  }

  if (argv.includes("--write-known")) {
    fs.writeFileSync(
      knownFile,
      JSON.stringify(sortKnown(countHits(hitsByFile)), null, 2) + "\n",
    );
    console.log(`wrote ${knownName}`);
    process.exit(0);
  }

  // Once, not per file: which name rules could not run here.
  try {
    execFileSync(process.execPath, [checker], {
      input: "",
      stdio: ["pipe", "ignore", "inherit"],
    });
  } catch {
    /* the warnings are the point; an empty text cannot match */
  }

  const known = fs.existsSync(knownFile)
    ? JSON.parse(fs.readFileSync(knownFile, "utf8"))
    : {};
  const summary = knownSummary(known);
  if (summary.length) {
    console.log(
      `  · known hits waiting on a cleanup, per file (${knownName}):`,
    );
    for (const line of summary) console.log(line);
  }
  const below = knownBelowCeiling(hitsByFile, known, knownName);
  if (below.length) {
    console.log(
      `  · known entries above today's count (each is a ceiling, so these pass):`,
    );
    for (const line of below) console.log(line);
  }

  const failures = [
    ...namesFailures,
    ...compareWithKnown(hitsByFile, known, knownName),
  ];
  for (const rel of Object.keys(known))
    if (!files.includes(rel))
      failures.push(
        `${rel}  is not a method file — remove the entry from ${knownName}`,
      );
    else if (isHarnessPrompt(rel))
      failures.push(
        `${rel}  is a harness prompt, which has no known hits — fix platform/harness.md or the method, and remove the entry from ${knownName}`,
      );

  if (failures.length) {
    for (const f of failures) console.log(f);
    console.log(
      `\n✗ ${failures.length} problem(s) in agent method files. A technology belongs in the agent's platform/*.md or runtime/*.json.` +
        (namesFailures.length
          ? ' Rewrite a name structurally: "the client", "a participant", "Person A".'
          : ""),
    );
    process.exit(1);
  }
  console.log(
    `✓ ${files.length} agent method files and harness prompts name no client, person or listed technology beyond the known list.`,
  );
}
