/**
 * No agent's instructions name an agent. A person can rename an agent on the agents page at any time,
 * so every method file, platform fragment and built prompt says the role, such as the "research
 * analyst", quoted the first time, and an agent takes a Name or a mention from the server at runtime.
 * Agent IDs and folder paths keep the old IDs: they are lowercase, and pass.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readNames } from "./agent-names.mjs";
import { AGENT_NAMES, COMMON_WORDS, ROLES, agentNamesIn, instructionArtifacts, instructionSources, quoteRoles } from "./lib/agent-roles.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("no agent's instructions, in its source or built, hold an agent's name, current or old", () => {
  const files = [...instructionSources(root), ...instructionArtifacts(root)];
  assert.ok(files.some((f) => f.endsWith("recursicachat/agents/loki/INSTRUCTIONS.md")), "the RecursicaChat instructions are read");
  assert.ok(files.some((f) => f.startsWith("portable/harness/agents/")), "the harness prompts are read");
  assert.ok(files.some((f) => f.endsWith("/platform/recursicachat.md")), "the platform fragments are read");
  const hits = files.flatMap((f) => agentNamesIn(read(f)).map((h) => `${f}:${h.line}: ${h.name}`));
  assert.deepEqual(hits, [], "say the agent's role, such as the research analyst");
});

test("every built prompt quotes each role the first time it says it, and only then", () => {
  for (const f of instructionArtifacts(root)) assert.equal(read(f), quoteRoles(read(f)), `${f}: run npm run agents:build`);
  const loki = read("portable/recursicachat/agents/loki/INSTRUCTIONS.md");
  assert.ok(loki.startsWith('You are the "synthetic interview writer", '), loki.slice(0, 80));
});

test("the names checked are every name in agents/names.json, and the ones asked for", () => {
  const asked = ["Loki", "Kona", "Claire", "Reno", "Betty", "Tampa", "Barb", "Omaha", "Stu", "Aspen", "Alan", "Plano", "Otto", "Napa", "Porter", "Bend", "Edie", "Mesa", "Kev"];
  for (const n of asked) assert.ok(AGENT_NAMES.includes(n), n);
  const known = new Set([...AGENT_NAMES, ...COMMON_WORDS]);
  for (const e of readNames(root)) {
    const was = /^[a-z]+$/.test(e.was ?? "") ? e.was[0].toUpperCase() + e.was.slice(1) : undefined;
    for (const n of [e.name, was].filter(Boolean)) assert.ok(known.has(n), `${e.id}: ${n} is in neither AGENT_NAMES nor COMMON_WORDS (scripts/lib/agent-roles.mjs)`);
  }
  // every job with a role in a sentence
  for (const e of readNames(root).filter((x) => x.job)) {
    const role = e.job === "Adapter dev" ? "adapter developer" : /^(UI|QA) /.test(e.job) ? e.job : e.job[0].toLowerCase() + e.job.slice(1);
    assert.ok(ROLES.includes(role), `${e.id}: its role "${role}" is in ROLES`);
  }
});

test("a name is found as a word with a capital letter, or as a mention in any case; an ID or a path is not", () => {
  assert.deepEqual(agentNamesIn("You are Loki, a synthetic research data generator."), [{ line: 1, name: "Loki" }]);
  assert.deepEqual(agentNamesIn("one\nAsk @kona for a transcript."), [{ line: 2, name: "@kona" }]);
  assert.deepEqual(agentNamesIn("## Claire config"), [{ line: 1, name: "Claire" }]);
  for (const ok of ["name: claire", "`agents/ui-designer-betty/SKILL.md`", "dispatch one porter-adapter", "`tools/quick-qa-analyst-kev`", "Split a sentence into two claims.", "Bending the rule is never fine."])
    assert.deepEqual(agentNamesIn(ok), [], ok);
});

test("a role is quoted the first time only, never in code or the front matter, and the longer role first", () => {
  const text = [
    "---",
    "description: Works with the research analyst.",
    "---",
    "Use `the research analyst` in code. The research analyst reads; the research analyst writes.",
    "```",
    "the UI designer",
    "```",
    "Ask the UI design reviewer, then the UI designer's helper.",
  ].join("\n");
  assert.equal(
    quoteRoles(text),
    [
      "---",
      "description: Works with the research analyst.",
      "---",
      'Use `the research analyst` in code. The "research analyst" reads; the research analyst writes.',
      "```",
      "the UI designer",
      "```",
      'Ask the "UI design reviewer", then the "UI designer"\'s helper.',
    ].join("\n"),
  );
  assert.equal(quoteRoles('the "theme finder" and the theme finder'), 'the "theme finder" and the theme finder', "quoted already: left as it is");
});
