// Each request sized to Kev-engine's limit. The engine packs a request as one row: the state, then
// each question's branch (its instruction and options). It cuts a state longer than the row without
// a word, so the model judges code it never saw, and it refuses a question whose branch no longer
// fits beside the state with a 422 ("branch too long"), which fails the whole Kev pass. So Kev sizes
// each request before it sends it: the state, as the engine flattens it, plus the longest question,
// within the row, with a margin for the engine's own marker tokens.
//
// Kev has no tokenizer, so it counts characters: config.charsPerToken, set below the lowest rate
// measured with the engine's own tokenizer on line-numbered TSX, TypeScript and skill text (2.52;
// 3.42 overall), so an estimate is never short.
import { config } from "./config.mjs";

/** The state as the engine flattens it for the model (kev/api.py render): field names kept as labels. */
export function render(v, indent = 0) {
  const pad = "  ".repeat(indent);
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return v.map((x) => `${pad}- ${render(x, indent + 1).trimStart()}`).join("\n");
  return Object.entries(v)
    .map(([k, x]) => (x !== null && typeof x === "object" ? `${pad}${k}:\n${render(x, indent + 1)}` : `${pad}${k}: ${render(x)}`))
    .join("\n");
}

/** At least as many tokens as the engine's tokenizer makes of `text`. */
export const tokensOf = (text) => Math.ceil(String(text).length / config.charsPerToken);

/** The engine's marker tokens around the state and each question, with room to spare. */
const MARKERS = 64;

/** A request's size in tokens, estimated from above: the state, plus its longest question's branch. */
export function requestTokens(state, questions) {
  const longest = Math.max(0, ...Object.values(questions ?? {}).map((q) => tokensOf(JSON.stringify(q))));
  return tokensOf(render(state)) + longest + MARKERS;
}

/** Whether a request fits Kev-engine's row. */
export const fits = (state, questions) => requestTokens(state, questions) <= config.engineMaxTokens;

/** A unit cut in two at its middle line, each half keeping its own line numbers; null for a single line. */
export function splitUnit(u) {
  const lines = u.text.split("\n");
  if (lines.length < 2) return null;
  const mid = Math.ceil(lines.length / 2);
  return [
    { file: u.file, from: u.from, to: u.from + mid - 1, text: lines.slice(0, mid).join("\n") },
    { file: u.file, from: u.from + mid, to: u.to, text: lines.slice(mid).join("\n") },
  ];
}

/**
 * The units, each cut until its request fits: `stateOf(unit)` is the state the unit is sent in, and
 * `questions` the most a request asks. A single line that still doesn't fit is an error that says
 * so, never a request the engine would cut or refuse.
 */
export function sized(units, stateOf, questions) {
  const out = [];
  const todo = [...units];
  while (todo.length) {
    const u = todo.shift();
    if (fits(stateOf(u), questions)) { out.push(u); continue; }
    const halves = splitUnit(u);
    if (!halves) throw new Error(`${u.file}:${u.from} is one line too long for one Kev-engine request: about ${requestTokens(stateOf(u), questions)} tokens, over the engine's ${config.engineMaxTokens}`);
    todo.unshift(...halves);
  }
  return out;
}
