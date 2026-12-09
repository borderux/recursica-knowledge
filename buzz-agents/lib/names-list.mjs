/**
 * The names list, local-redactions.json: what it holds and how a check reads it. buzz-agents/NAMES-LIST.md
 * says what belongs in it and where each copy lives. This file imports nothing and runs nothing at import,
 * so root can run it from its own copy of the kit.
 *
 * The list is one JSON object:
 *
 *   {
 *     "people":       { "A": ["Firstname Lastname", "Lastname", "Firstname"], "B": [...] },
 *     "clients":      { "<code name>": ["Client Name", "clientname.com"] },
 *     "client_people": { "<code name>_A": ["Firstname Lastname", "Lastname"] },
 *     "participants": { "1": ["Firstname Lastname", "FirstnameL.docx"] }
 *   }
 *
 * Each key is what a spelling becomes and what a check reports: "Person A", the client's code name,
 * "Acme person A" for a person at the client acme, "Participant 1". A client person's code name must be
 * a key in clients. A spelling matches in any casing, so one spelling covers every casing. Spellings
 * apply longest first, whatever their order in the file. A spelling under 3 characters is refused. A
 * check prints the key, never the spelling it matched.
 *
 * The old shape, { "manual": [{ find, replace, label }], "redactions": [...] }, is still read, exactly as
 * before (its own order, matched in its own casing), until every copy is converted. A file may hold both
 * shapes while it is being converted.
 */

export const MIN_SPELLING = 3;
const PERSON_KEY = /^[A-Z]{1,2}$/;
const CLIENT_KEY = /^[a-z][a-z0-9-]{1,30}$/;
const CLIENT_PERSON_KEY = /^([a-z][a-z0-9-]{1,30})_([A-Z]{1,2})$/;
const PARTICIPANT_KEY = /^[1-9][0-9]{0,4}$/;
const NEW_KEYS = ["people", "clients", "client_people", "participants"];

/** A client person's name in a rewrite and a report: "acme_A" is "Acme person A". */
export const clientPersonName = (key) => {
  const [, code, letter] = CLIENT_PERSON_KEY.exec(key);
  return `${code[0].toUpperCase()}${code.slice(1)} person ${letter}`;
};
const OLD_KEYS = ["manual", "redactions"];
const OTHER_KEYS = ["$comment", "datasets"];

/** Escape a literal string so it can be used inside a regular expression. */
const escapeLiteral = (literal) => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Alphanumeric boundaries, NOT \b: `_` and `-` are exactly where a client's name hides, in
 * `research_<slug>` and `claire-<slug>-service-user`. Asserted only at an end that is itself
 * alphanumeric, so a spelling ending in "." still matches.
 */
export const spellingPattern = (find) =>
  (/^[A-Za-z0-9]/.test(find) ? "(?<![A-Za-z0-9])" : "") + escapeLiteral(find) + (/[A-Za-z0-9]$/.test(find) ? "(?![A-Za-z0-9])" : "");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Reads a parsed list in either shape. Returns { problems, entries }:
 *   entries   [{ find, replace, label, flags, kind }] in the order they apply: the new shape's spellings
 *             longest first, then the old shape's entries in their own order
 *   problems  each names a key and a spelling's number, never a spelling
 * An entry with a problem is left out; the rest are still returned, so a checker reading a half-written
 * file still checks what it can.
 */
export function parseNamesList(raw) {
  const problems = [];
  const entries = [];
  if (!isObj(raw) && !Array.isArray(raw)) return { problems: ["the list must be a JSON object, such as { \"people\": { \"A\": [ ... ] } }"], entries };
  // The oldest shape of all: a bare array of { find, replace, label }.
  const old = Array.isArray(raw) ? raw : [...(Array.isArray(raw.manual) ? raw.manual : []), ...(Array.isArray(raw.redactions) ? raw.redactions : [])];
  if (isObj(raw)) {
    // By count, not text: a real name typed as a part's name would be printed.
    const unknown = Object.keys(raw).filter((k) => ![...NEW_KEYS, ...OLD_KEYS, ...OTHER_KEYS].includes(k)).length;
    if (unknown) problems.push(`the list has ${unknown} part${unknown === 1 ? "" : "s"} it doesn't know (known: people, clients, participants)`);
    for (const k of OLD_KEYS) if (raw[k] !== undefined && !Array.isArray(raw[k])) problems.push(`${k} must be a list`);
    const groups = [
      ["people", PERSON_KEY, "a capital letter, such as A", (k) => `Person ${k}`],
      ["clients", CLIENT_KEY, "the client's code name, lowercase, such as acme", (k) => k],
      ["client_people", CLIENT_PERSON_KEY, "the client's code name, an underscore and a capital letter, such as acme_A", clientPersonName],
      ["participants", PARTICIPANT_KEY, "a number, such as 1", (k) => `Participant ${k}`],
    ];
    const seen = new Map();
    const fresh = [];
    for (const [group, keyShape, keyWhat, nameOf] of groups) {
      if (raw[group] === undefined) continue;
      if (!isObj(raw[group])) {
        problems.push(`${group} must be an object, such as { "${{ people: "A", clients: "acme", client_people: "acme_A" }[group] ?? "1"}": [ ... ] }`);
        continue;
      }
      for (const [k, [key, spellings]] of Object.entries(Object.entries(raw[group]))) {
        if (!keyShape.test(key)) {
          // By its place, not its text: a real name typed as a key would be printed.
          problems.push(`${group}: key ${Number(k) + 1} must be ${keyWhat}`);
          continue;
        }
        const name = nameOf(key);
        if (group === "client_people") {
          const code = CLIENT_PERSON_KEY.exec(key)[1];
          if (!isObj(raw.clients) || !Object.hasOwn(raw.clients, code)) {
            problems.push(`client_people: ${key} is a person at the client "${code}", and clients has no "${code}". Add the client under clients first, or fix the code name`);
            continue;
          }
        }
        if (!Array.isArray(spellings) || spellings.length === 0) {
          problems.push(`${name}: give a list of spellings, such as ["Firstname Lastname"]`);
          continue;
        }
        spellings.forEach((s, i) => {
          const where = `${name}, spelling ${i + 1}`;
          if (typeof s !== "string" || s.trim().length < MIN_SPELLING) return problems.push(`${where}: a spelling is text of ${MIN_SPELLING} characters or more`);
          const find = s.trim();
          const lower = find.toLowerCase();
          if (seen.has(lower)) return problems.push(`${where}: the same spelling as ${seen.get(lower)} (casing doesn't count)`);
          seen.set(lower, where);
          fresh.push({ find, replace: name, label: name, flags: "gi", kind: group });
        });
      }
    }
    // Longest first, so a shorter spelling never rewrites part of a longer one. The sort is stable, so
    // spellings of one length keep the file's order.
    fresh.sort((a, b) => b.find.length - a.find.length);
    entries.push(...fresh);
  }
  old.forEach((r, i) => {
    if (!r || typeof r.find !== "string" || r.find.length < MIN_SPELLING) return problems.push(`old entry ${i + 1}: find must be text of ${MIN_SPELLING} characters or more`);
    entries.push({ find: r.find, replace: r.replace ?? "[redacted]", label: r.label ?? `local redaction ${i + 1}`, flags: "g", kind: "old" });
  });
  if (entries.length === 0 && problems.length === 0) problems.push("the list has no spellings");
  return { problems, entries };
}

/** The entries as the checks apply them: { pattern, flags, replace, label }. */
export const asRedactions = (entries) => entries.map((e) => ({ pattern: spellingPattern(e.find), flags: e.flags, replace: e.replace, label: e.label }));

/** True when the list still holds the old shape, so a person knows to convert it. */
export const hasOldShape = (raw) => Array.isArray(raw) || (isObj(raw) && OLD_KEYS.some((k) => raw[k] !== undefined));

/**
 * The list as every copy holds it: the source without its comments, keys in a fixed order, one line of
 * JSON and a newline. Two copies of the same list are the same bytes.
 */
export function canonicalText(raw) {
  if (Array.isArray(raw)) return `${JSON.stringify({ manual: raw })}\n`;
  const out = {};
  for (const k of [...NEW_KEYS, ...OLD_KEYS, "datasets"]) if (raw[k] !== undefined) out[k] = raw[k];
  return `${JSON.stringify(out)}\n`;
}

/**
 * Counts and a fingerprint, a SHA-256 prefix of what the checks apply, so two copies can be compared
 * without showing either. The same spellings give the same fingerprint, however the file is laid out.
 */
export async function fingerprintOf(entries) {
  const { createHash } = await import("node:crypto");
  const counts = {};
  for (const e of entries) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  const id = createHash("sha256")
    .update(JSON.stringify(entries.map(({ find, replace, flags }) => [find, replace, flags])))
    .digest("hex")
    .slice(0, 16);
  return { counts, total: entries.length, id };
}

/**
 * The words of a name as the harness's screener compares them (core/privacy/names.ts): NFKD, marks off,
 * lowercase; a word is letters, apostrophes and hyphens.
 */
export const nameWords = (text) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}'-]+/u)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ""))
    .filter((w) => /\p{L}/u.test(w));

/**
 * An environment's screener list (its NAMES_LIST): every spelling of 1 to 3 words, one a line. A
 * screener reads at most 3 words a name, so a longer spelling is left out and counted.
 */
export function screenerList(entries, maxWords = 3) {
  const lines = [];
  let skipped = 0;
  for (const e of entries) {
    const n = nameWords(e.find).length;
    if (n >= 1 && n <= maxWords) lines.push(e.find);
    else skipped++;
  }
  return { text: lines.length ? `${lines.join("\n")}\n` : "", count: lines.length, skipped };
}
