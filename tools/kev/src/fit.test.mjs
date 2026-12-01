import { test } from "node:test";
import assert from "node:assert/strict";
import { config } from "./config.mjs";
import { askFitting, fits, render, requestTokens, sized, splitUnit, TooLong, tooLong, tokensOf } from "./fit.mjs";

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

test("each digit counts as one token, as the engine's tokenizer makes it, and the rest by characters", () => {
  assert.ok(config.charsPerToken <= 2.52, "below the lowest rate measured on text without digits");
  assert.equal(tokensOf("x".repeat(240)), Math.ceil(240 / config.charsPerToken));
  assert.equal(tokensOf("0123456789"), 10);
  // a line's number: 6 characters, 5 or 6 engine tokens; counted by characters alone, 3
  assert.equal(tokensOf("  12| "), 2 + Math.ceil(4 / config.charsPerToken));
  assert.equal(config.engineMaxTokens, 8192, "the engine's row (SERVE_MAX_BRANCH)");
});

test("the screen the engine refused (2026-12-01): short numbered lines that a count of characters said fit are over the row", () => {
  // A whole-screen state of 650 short numbered lines. The engine's tokenizer makes 9133 tokens of the
  // state alone, over its 8192-token row; a count of characters alone said 7839 with the question.
  const SCREEN_GUIDE = ["`screen` is every file of one screen; each line starts with its line number."];
  const state = { how_to_judge: SCREEN_GUIDE, screen: [{ file: "src/a.tsx", text: numbered(650, "<Grid.Col span={6} />") }] };
  const qs = { item_0: { type: "noul", instructions: "Does the screen in `screen` fail this checklist item because something it requires is missing? Item: Each column has a span", criteria: { true: "The screen does what the item governs, and something it requires is missing.", false: "Nothing it requires is missing, or the item does not apply." } } };
  const byCharacters = Math.ceil(render(state).length / config.charsPerToken) + Math.ceil(JSON.stringify(qs.item_0).length / config.charsPerToken) + 64;
  assert.ok(byCharacters <= config.engineMaxTokens, `the old count said it fit: ${byCharacters}`);
  const count = tokensOf(render(state));
  assert.ok(count > config.engineMaxTokens && Math.abs(count - 9133) / 9133 < 0.02, `the state's count, ${count}, is within 2% of the engine's 9133`);
  assert.equal(fits(state, qs), false);
});

test("a request leaves room for its longest question: the state may fill the row only up to it", () => {
  const long = breaksHere("a very long item, ".repeat(40));
  const qs = { item_0: breaksHere("short"), item_1: long };
  const room = tokensOf(JSON.stringify(long));
  const stateOf = (n) => "x".repeat(Math.floor(n * config.charsPerToken));
  const most = config.engineMaxTokens - room - 64;
  assert.equal(fits(stateOf(most), qs), true);
  assert.equal(fits(stateOf(most + 1), qs), false, "one token more than the row less the longest question");
  assert.equal(fits(stateOf(most + 1), { item_0: breaksHere("short") }), true, "a shorter longest question leaves the state more room");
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

// The engine's refusal of a request too long for its row, as the SDK throws it.
const refusal = (msg = "branch too long: 96 tokens with a 8192-token state (row limit 8192)") => Object.assign(new Error(`422 ${msg}`), { status: 422 });

test("only the engine's too-long refusal is a TooLong; any other error stays as it is", () => {
  assert.ok(tooLong(refusal()) instanceof TooLong);
  assert.ok(tooLong(refusal("state exceeds 8192 tokens: 9000")) instanceof TooLong);
  const other422 = Object.assign(new Error("422 questions: field required"), { status: 422 });
  assert.equal(tooLong(other422), other422);
  const down = Object.assign(new Error("502 no Kev-engine answered"), { status: 502 });
  assert.equal(tooLong(down), down);
});

test("a unit the engine refuses as too long is cut in two and asked again, in order, with its line numbers", async () => {
  const units = [
    { file: "a.tsx", from: 1, to: 4, text: numbered(4, "<A />") },
    { file: "b.tsx", from: 1, to: 2, text: numbered(2, "<B />") },
  ];
  const asked = [];
  const notes = [];
  // the engine refuses any unit over 2 lines
  const ask = async (u) => { asked.push(`${u.file}:${u.from}-${u.to}`); if (u.to - u.from + 1 > 2) throw new TooLong("422 branch too long"); return { item_0: u.from / 10 }; };
  const got = await askFitting(units, ask, { note: (n) => notes.push(n) });
  assert.deepEqual(got.map((x) => `${x.unit.file}:${x.unit.from}-${x.unit.to}`), ["a.tsx:1-2", "a.tsx:3-4", "b.tsx:1-2"]);
  assert.deepEqual(got.map((x) => x.answer.item_0), [0.1, 0.3, 0.1]);
  assert.ok(got[1].unit.text.startsWith("   3| "), "line numbers kept");
  assert.deepEqual(asked.sort(), ["a.tsx:1-2", "a.tsx:1-4", "a.tsx:3-4", "b.tsx:1-2"]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /a\.tsx:1-4 was cut in two and asked again: Kev-engine refused it as too long/);
});

test("any other engine error is not a cut: it fails the pass as before; a single refused line names its file and line", async () => {
  const unit = { file: "a.tsx", from: 1, to: 4, text: numbered(4, "<A />") };
  await assert.rejects(askFitting([unit], async () => { throw new Error("502 no Kev-engine answered"); }), /502 no Kev-engine answered/);
  const line = { file: "bundle.js", from: 7, to: 7, text: "   7| a=1;" };
  await assert.rejects(askFitting([line], async () => { throw new TooLong("422 branch too long"); }), /bundle\.js:7 is one line too long for one Kev-engine request: the engine refused it/);
});

test("askFitting runs the units through the caller's pool", async () => {
  let ran = 0;
  const run = async (fns) => { ran = fns.length; const out = []; for (const f of fns) out.push(await f()); return out; };
  const units = [1, 2, 3].map((n) => ({ file: "a.tsx", from: n, to: n, text: `   ${n}| x` }));
  const got = await askFitting(units, async (u) => u.from, { run });
  assert.equal(ran, 3);
  assert.deepEqual(got.map((x) => x.answer), [1, 2, 3]);
});
