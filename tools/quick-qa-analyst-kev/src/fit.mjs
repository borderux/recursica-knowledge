// Each request sized to Kev-engine's limit. The engine packs a request as one row: the state, then
// each question's branch (its instruction and options). It cuts a state longer than the row without
// a word, so the model judges code it never saw, and it refuses a question whose branch no longer
// fits beside the state with a 422 ("branch too long"), which fails the whole QA decision model pass. So the QA decision model sizes
// each request before it sends it: the state, as the engine flattens it, plus the longest question,
// within the row, with a margin for the engine's own marker tokens.
//
// The QA decision model has no tokenizer, so it counts characters. The engine's tokenizer makes one token of each
// digit, so each digit counts as one token, and every other character as 1/config.charsPerToken of
// one. A count of characters alone fell short: a line's number ("  12| ") is 6 characters and 5 or 6
// tokens, and a file of short lines or of numbers (an SVG path) came to 1.6 to 2.2 characters a
// token, under the 2.4 the QA decision model assumed. A screen's whole-screen pass was then over the row, and the
// engine refused it (2026-12-01). Measured with the engine's tokenizer on 786 line-numbered TS and TSX
// texts and the QA decision model's eval screens' states, this count is 0.79 of the real one at the median, and
// at most 1.12 times short (an SVG sprite). So the count is an estimate, not a bound, and a request
// the engine still refuses as too long is cut in half and asked again (askFitting).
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

/** About as many tokens as the engine's tokenizer makes of `text`: each digit one, the rest by characters. */
export function tokensOf(text) {
  const t = String(text);
  const digits = t.match(/[0-9]/g)?.length ?? 0;
  return digits + Math.ceil((t.length - digits) / config.charsPerToken);
}

/** The engine's marker tokens around the state and each question, with room to spare. */
const MARKERS = 64;

/**
 * A request's size in tokens: the state, plus room for its longest question's branch. The engine cuts
 * the state at the row, and then no question fits beside it: so the state's room is the row less the
 * longest question, never the whole row.
 */
export function requestTokens(state, questions) {
  const longest = Math.max(0, ...Object.values(questions ?? {}).map((q) => tokensOf(JSON.stringify(q))));
  return tokensOf(render(state)) + longest + MARKERS;
}

/** Whether a request fits Kev-engine's row, by the estimate. */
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

/** Kev-engine's refusal of a request too long for its row (a 422), as opposed to any other error. */
export class TooLong extends Error {}
const TOO_LONG = /branch too long|state exceeds|packed request exceeds/i;
/** The engine's error as a TooLong when it is the engine's "too long" refusal; any other error as it is. */
export function tooLong(e) {
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  return status === 422 && TOO_LONG.test(String(e?.message ?? "")) ? new TooLong(String(e.message)) : e;
}

/**
 * Asks about each unit, `ask(unit)`, through `run` (such as a pool). A unit the engine refuses as too
 * long (TooLong) is cut in two at its middle line, and each half is asked about in turn, so one
 * estimate that fell short costs one more request, never the review. A single line the engine
 * refuses is an error that names the file and the line. `note(text)` hears of each cut.
 * Returns [{ unit, answer }] in the units' order, with a cut unit's halves in its place.
 */
export async function askFitting(units, ask, { run = (fns) => Promise.all(fns.map((f) => f())), note = () => {} } = {}) {
  const one = async (u) => {
    try {
      return [{ unit: u, answer: await ask(u) }];
    } catch (e) {
      if (!(e instanceof TooLong)) throw e;
      const halves = splitUnit(u);
      if (!halves) throw new Error(`${u.file}:${u.from} is one line too long for one Kev-engine request: the engine refused it (${e.message})`);
      note(`${u.file}:${u.from}-${u.to} was cut in two and asked again: Kev-engine refused it as too long (${e.message})`);
      return [...(await one(halves[0])), ...(await one(halves[1]))];
    }
  };
  return (await run(units.map((u) => () => one(u)))).flat();
}
