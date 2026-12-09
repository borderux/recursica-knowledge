import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkedLines,
  loadTerms,
  ownTarget,
  termHits,
} from "./check-agent-method-terms.mjs";

const REPO = path.join(import.meta.dirname, "..");
const SCRIPT = path.join(import.meta.dirname, "check-agent-method-terms.mjs");
const TERMS_FILE = path.join(
  REPO,
  "scripts",
  "fixtures",
  "agent-method-terms.json",
);
const TERMS = loadTerms(TERMS_FILE);

/** A made-up client name for the private rules, never a real one. */
const CLIENT = "Zorblax";

/**
 * A scratch repository: the fixture agents, plus a copy of the names checker with a private
 * rule for the made-up client, so the real checker runs end to end.
 */
function scratchRepo(files, { known = {}, redactions = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-method-terms-"));
  for (const rel of [
    "buzz-agents/scripts/check-text-for-names.mjs",
    "buzz-agents/lib/placeholders.mjs",
    "buzz-agents/lib/names-list.mjs",
    "buzz-agents/local-redactions.schema.json",
    "buzz-agents/lib/personal-data.mjs",
    "buzz-agents/placeholders.json",
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.copyFileSync(path.join(REPO, rel), path.join(root, rel));
  }
  if (redactions)
    fs.writeFileSync(
      path.join(root, "buzz-agents", "local-redactions.json"),
      JSON.stringify({ manual: [{ find: CLIENT, label: "a client name" }] }),
    );
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  const knownFile = path.join(root, "known.json");
  fs.writeFileSync(knownFile, JSON.stringify(known));
  return { root, knownFile };
}

function run(files, options) {
  const { root, knownFile } = scratchRepo(files, options);
  const r = spawnSync(
    process.execPath,
    [SCRIPT, "--root", root, "--terms", TERMS_FILE, "--known", knownFile],
    { encoding: "utf8" },
  );
  fs.rmSync(root, { recursive: true, force: true });
  return { status: r.status, out: r.stdout + r.stderr };
}

const FRONT = "---\nname: acme-agent\ndescription: Designs screens.\n---\n\n";

test("a technology term in a method file fails, with the file, line and term", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": `${FRONT}Read the rows from BigQuery.\n`,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /agents\/acme-agent\/SKILL\.md .*BigQuery.*line 6/);
});

test("a subagent's method file is checked too", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": FRONT,
    "agents/acme-agent/subagents/helper/SKILL.md": `${FRONT}Save the notes to Google Drive.\n`,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /subagents\/helper\/SKILL\.md .*Google Drive/);
});

test("a built harness prompt is checked too, because a model with no tools reads it whole", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": FRONT,
    "portable/harness/agents/acme-agent.md": `${FRONT}Code reads the rows with SQL.\n`,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(
    r.out,
    /portable\/harness\/agents\/acme-agent\.md .*SQL.*line 6/,
  );
  const clean = run({
    "agents/acme-agent/SKILL.md": FRONT,
    "portable/harness/agents/acme-agent.md": `${FRONT}Code gives the rows in the message.\n`,
  });
  assert.equal(clean.status, 0, clean.out);
});

test("a harness prompt never has a known hit", () => {
  const r = run(
    {
      "agents/acme-agent/SKILL.md": FRONT,
      "portable/harness/agents/acme-agent.md": `${FRONT}Code reads the rows with SQL.\n`,
    },
    { known: { "portable/harness/agents/acme-agent.md": { SQL: 1 } } },
  );
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /is a harness prompt, which has no known hits/);
});

test("the same term in platform/ and runtime/ passes", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": `${FRONT}<!-- platform:data-store -->\n`,
    "agents/acme-agent/platform/buzz.md":
      "## data-store\n\nRead the rows from BigQuery with `execute_sql`.\n",
    "agents/acme-agent/runtime/claude-code.json": '{"tools": ["mcp__acme__x"]}',
  });
  assert.equal(r.status, 0, r.out);
});

test("a known entry passes and is printed", () => {
  const r = run(
    { "agents/acme-agent/SKILL.md": `${FRONT}Read the rows from BigQuery.\n` },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 1 } } },
  );
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /agents\/acme-agent\/SKILL\.md: 1 known \(BigQuery 1\)/);
});

test("a hit beyond the known count fails", () => {
  const r = run(
    {
      "agents/acme-agent/SKILL.md": `${FRONT}Read BigQuery.\nWrite BigQuery.\n`,
    },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 1 } } },
  );
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /BigQuery on 2 line\(s\), 1 known/);
});

test("a known count is a ceiling: a fixed entry passes, with a note that it can be removed", () => {
  const r = run(
    { "agents/acme-agent/SKILL.md": `${FRONT}Read the study's rows.\n` },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 1 } } },
  );
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /BigQuery is fixed: its entry in \S+ can be removed/);
});

test("a known count is a ceiling: fewer hits pass with a note, more hits fail", () => {
  const fewer = run(
    { "agents/acme-agent/SKILL.md": `${FRONT}Read BigQuery.\n` },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 2 } } },
  );
  assert.equal(fewer.status, 0, fewer.out);
  assert.match(
    fewer.out,
    /BigQuery is on 1 line\(s\) now, 2 known: its count in \S+ can come down/,
  );
  const more = run(
    {
      "agents/acme-agent/SKILL.md": `${FRONT}Read BigQuery.\nWrite BigQuery.\nQuery BigQuery.\n`,
    },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 2 } } },
  );
  assert.equal(more.status, 1, more.out);
  assert.match(more.out, /BigQuery on 3 line\(s\), 2 known/);
});

test("a ceiling for one term never covers another term in the same file", () => {
  const r = run(
    { "agents/acme-agent/SKILL.md": `${FRONT}Save it to Google Drive.\n` },
    { known: { "agents/acme-agent/SKILL.md": { BigQuery: 3 } } },
  );
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Google Drive on 1 line\(s\), 0 known/);
});

test("a target body may name its own target and no other", () => {
  const own = run({
    "agents/acme-agent/SKILL.md": FRONT,
    "agents/acme-agent/SKILL.recursicachat.md":
      "You are Acme. On RecursicaChat, Acme designs screens.\n",
  });
  assert.equal(own.status, 0, own.out);

  const other = run({
    "agents/acme-agent/SKILL.md": FRONT,
    "agents/acme-agent/SKILL.recursicachat.md":
      "You are Acme. On Buzz, Acme designs screens.\n",
  });
  assert.equal(other.status, 1, other.out);
  assert.match(other.out, /SKILL\.recursicachat\.md .*agent platform: Buzz/);

  // SKILL.md is built for every target, so it may name none.
  const shared = run({
    "agents/acme-agent/SKILL.md": `${FRONT}On RecursicaChat, Acme designs screens.\n`,
  });
  assert.equal(shared.status, 1, shared.out);
});

test("a person's email address fails by shape, with no private list", () => {
  // Built here, so no file in this repository holds an address.
  const address = ["person-a", "corp-mail.com"].join("@");
  const r = run(
    {
      "agents/acme-agent/SKILL.md": `${FRONT}Send the report to ${address}.\n`,
    },
    { redactions: false },
  );
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /SKILL\.md:6 {2}names: a personal email address/);
  assert.ok(!r.out.includes(address), "the address must not be printed");
  assert.match(r.out, /only the structural rules ran/);
});

test("a placeholder address passes", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": `${FRONT}Write to person-a@acme.com as the example.\n`,
  });
  assert.equal(r.status, 0, r.out);
});

test("a client name fails with the file, line and label, and the output never holds the name", () => {
  const r = run({
    "agents/acme-agent/SKILL.md": `${FRONT}Design screens.\nAsk ${CLIENT} for the brief.\n`,
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /SKILL\.md:7 {2}names: a client name/);
  assert.ok(!r.out.includes(CLIENT), "the client name must not be printed");
  assert.ok(!r.out.toLowerCase().includes(CLIENT.toLowerCase()));
});

test("a client name is never accepted from the known list", () => {
  const r = run(
    { "agents/acme-agent/SKILL.md": `${FRONT}Ask ${CLIENT} for the brief.\n` },
    { known: { "agents/acme-agent/SKILL.md": { "a client name": 1 } } },
  );
  assert.equal(r.status, 1, r.out);
  assert.ok(!r.out.includes(CLIENT));
});

test("front matter: the description is checked, and name, tools and metadata are not", () => {
  const sub =
    "---\nname: helper-@SLUG@\ndescription: Reads notes.\ntools: Bash, mcp__drive-@SLUG@__read_file\nmetadata:\n  author: hi@borderux.com\n---\n\nRead the notes.\n";
  assert.deepEqual(
    termHits("agents/a/subagents/helper/SKILL.md", sub, TERMS),
    [],
  );

  const described = sub.replace("Reads notes.", "Reads notes in Google Drive.");
  assert.deepEqual(
    termHits("agents/a/subagents/helper/SKILL.md", described, TERMS).map(
      (h) => [h.line, h.term],
    ),
    [[3, "Google Drive"]],
  );
});

test("a platform marker line is not checked", () => {
  assert.deepEqual(
    checkedLines("Step one.\n<!-- platform:write-fence -->\nStep two.\n").map(
      (l) => l.line,
    ),
    [1, 3],
  );
});

test("ordinary design words are not technologies", () => {
  const text =
    "Use a table view. Components nest inside a card. Drive the persona to one action. Read the screen, then write the report. A data grid holds rows.";
  assert.deepEqual(termHits("agents/a/SKILL.md", text, TERMS), []);
});

test("a term's except words are part of the method; any other match on the line still fails", () => {
  // the analyst's tag ids name a tag, not a table, a column or a tool
  assert.deepEqual(
    termHits(
      "agents/a/SKILL.md",
      "Note the lines tagged `follow_up` or `recruit`.",
      TERMS,
    ),
    [],
  );
  assert.deepEqual(
    termHits(
      "agents/a/SKILL.md",
      "Note the lines tagged `follow_up`, then read `transcript_lines`.",
      TERMS,
    ).map((h) => h.term),
    ["snake_case name"],
  );
  // a hit is counted once per line, whatever matched first
  assert.equal(
    termHits(
      "agents/a/SKILL.md",
      "Read `transcript_lines` and `follow_up`.\nRead `transcript_lines` again.",
      TERMS,
    ).length,
    2,
  );
});

test("each term names a kind and a reason, and a pattern compiles", () => {
  const raw = JSON.parse(fs.readFileSync(TERMS_FILE, "utf8")).terms;
  const seen = new Set();
  for (const t of raw) {
    assert.ok(t.term && t.kind && t.reason, JSON.stringify(t));
    assert.ok(!seen.has(t.term), `duplicate term ${t.term}`);
    seen.add(t.term);
  }
});

test("ownTarget reads the target from a per-target body only", () => {
  assert.equal(ownTarget("agents/a/SKILL.recursicachat.md"), "recursicachat");
  assert.equal(ownTarget("agents/a/SKILL.md"), null);
  assert.equal(ownTarget("agents/a/subagents/b/SKILL.md"), null);
});

test("the repository's agent method files pass with today's known list", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
