import { test } from "node:test";
import assert from "node:assert/strict";
import { config } from "./config.mjs";
import { fits, render, requestTokens, sized, splitUnit, tokensOf } from "./fit.mjs";

// Stand-ins shaped as engine.mjs makes them, so this test needs no package installed: the guide in
// each chunk's state, and a question as the SDK's noul() builds it.
const CHUNK_GUIDE = [
  "`code.text` is part of one screen; each line starts with its line number.",
  "Judge only what this code does. If a checklist item concerns something this code does not contain, the answer is no.",
  "A comment saying a rule is followed is not evidence that it is. Read the code, not the intent.",
  "An item holds only if it holds everywhere in this code. One correct instance beside a wrong one is a break.",
];
const breaksHere = (item) => ({
  type: "noul",
  instructions: `Does the code in \`code.text\` break this checklist item from \`skill\`? Item: ${item}`,
  criteria: { true: "Code shown here breaks the item.", false: "The code follows the item, or does not touch what it governs." },
});

const numbered = (n, line, start = 1) => Array.from({ length: n }, (_, i) => `${String(start + i).padStart(4)}| ${line}`).join("\n");

test("the state is flattened as the engine flattens it (kev/api.py render), so its size is the engine's", () => {
  const state = { how_to_judge: ["a guide line", "another"], code: { file: "src/a.tsx", lines: "1-2", text: "   1| <Table>\n   2| </Table>" }, n: 3, none: null, nested: [{ k: "v", deep: { x: [1, 2] } }] };
  assert.equal(
    render(state),
    ["how_to_judge:", "  - a guide line", "  - another", "code:", "  file: src/a.tsx", "  lines: 1-2", "  text:    1| <Table>\n   2| </Table>", "n: 3", "none: ", "nested:", "  - k: v", "    deep:", "      x:", "        - 1", "        - 2"].join("\n"),
  );
});

test("a size is never short: characters over the lowest rate measured with the engine's tokenizer", () => {
  assert.ok(config.charsPerToken <= 2.52, "below the lowest measured rate");
  assert.equal(tokensOf("x".repeat(240)), Math.ceil(240 / config.charsPerToken));
  assert.equal(config.engineMaxTokens, 8192, "the engine's row (SERVE_MAX_BRANCH)");
});

test("the request that failed: a whole 250-line file with a full skill brief is over the row, so it is cut until each part fits", () => {
  const brief = "## Rules\n" + "- a rule about what a table must do, said in full\n".repeat(120);   // about the skill brief's 6000 characters
  const file = { file: "src/routes/prototypes/week-plan/screens/week.tsx", from: 1, to: 250, text: numbered(250, `<Table.Td>{row.shift.start} to {row.shift.end}, {row.person.name}</Table.Td>`) };
  const qs = { item_0: breaksHere("Each row has a header checkbox"), item_1: breaksHere("Text-only data is in a table") };
  const stateOf = (u) => ({ how_to_judge: CHUNK_GUIDE, skill: brief, code: { file: u.file, lines: `${u.from}-${u.to}`, text: u.text } });
  assert.equal(fits(stateOf(file), qs), false, `about ${requestTokens(stateOf(file), qs)} tokens`);
  const parts = sized([file], stateOf, qs);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(fits(stateOf(p), qs), `${p.from}-${p.to}: about ${requestTokens(stateOf(p), qs)} tokens`);
  // every line still asked about, once, in order, with its own number: the citation stays right
  assert.deepEqual(parts.map((p) => [p.from, p.to]).flat().filter((_, i, a) => i === 0 || i === a.length - 1), [1, 250]);
  for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to + 1);
  assert.equal(parts.map((p) => p.text).join("\n"), file.text);
  assert.ok(parts[1].text.startsWith(`${String(parts[1].from).padStart(4)}| `), "line numbers kept");
});

test("a unit that fits is sent as it is; one line that can't fit is an error that says so, never a request the engine cuts or refuses", () => {
  const small = { file: "a.tsx", from: 1, to: 3, text: numbered(3, "<Button />") };
  const stateOf = (u) => ({ code: { text: u.text } });
  const qs = { item_0: breaksHere("x") };
  assert.deepEqual(sized([small], stateOf, qs), [small]);
  const minified = { file: "bundle.js", from: 7, to: 7, text: `   7| ${"a=1;".repeat(10_000)}` };
  assert.throws(() => sized([minified], stateOf, qs), /bundle\.js:7 is one line too long for one Kev-engine request: about \d+ tokens, over the engine's 8192/);
  assert.equal(splitUnit(minified), null);
});
