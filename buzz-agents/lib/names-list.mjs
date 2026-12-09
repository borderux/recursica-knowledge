/**
 * The names list, local-redactions.json: what it holds and how a check reads it. Its shape is the JSON
 * Schema buzz-agents/local-redactions.schema.json, and buzz-agents/NAMES-LIST.md says what belongs in it
 * and where each copy lives. This file runs nothing at import and imports only Node's own modules, so
 * root can run it from its own copy of the kit, which has no node_modules.
 *
 *   {
 *     "people":        { "A": ["Firstname Lastname", "Lastname", "Firstname"] },
 *     "clients":       { "acme": ["Client Name", "clientname.com"] },
 *     "client_people": { "acme_A": ["Firstname Lastname", "Lastname"] },
 *     "vendors":       { "vendor_A": ["Vendor Name"] },
 *     "participants":  { "1": ["Firstname Lastname", "FirstnameL.docx"] }
 *   }
 *
 * Each spelling becomes, and a check reports, its key's replacement: "Person A", the client's code name,
 * "Acme person A", "Vendor A", "Participant 1". A spelling matches in any casing, and spellings apply
 * longest first, whatever their order in the file. A check never prints a spelling.
 *
 * The old shape, { "manual": [{ find, replace, label }], "redactions": [...] }, is still read, exactly as
 * before (its own order, matched in its own casing), until every copy is converted. A file that holds it
 * may hold groups of the new shape too, each checked against its part of the schema.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SCHEMA_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "local-redactions.schema.json",
);
const OLD_KEYS = ["manual", "redactions"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const letters = (s) => [...s].length;

/** The schema, read once. */
let schemaCache;
export const loadSchema = () =>
  (schemaCache ??= JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8")));

// The keywords the validator below knows. A schema that uses any other is refused, never half-checked.
const KNOWN = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "$defs",
  "$ref",
  "type",
  "required",
  "additionalProperties",
  "properties",
  "patternProperties",
  "minItems",
  "uniqueItems",
  "items",
  "minLength",
]);

/**
 * Checks a value against the schema, for the keywords this schema uses. Returns problems, each saying
 * where by key and number. A key is named only when it fits its group's pattern, and a spelling only by
 * its number, so a real name typed in the wrong place is never printed.
 */
export function validate(value, schema = loadSchema()) {
  const problems = [];
  const resolve = (s) => {
    if (s.$ref === undefined) return s;
    const m = /^#\/\$defs\/([A-Za-z0-9_]+)$/.exec(s.$ref);
    if (!m || !schema.$defs?.[m[1]])
      throw new Error(`the schema's ${s.$ref} can't be read`);
    return schema.$defs[m[1]];
  };
  const walk = (v, raw, where) => {
    const s = resolve(raw);
    for (const k of Object.keys(s))
      if (!KNOWN.has(k))
        throw new Error(
          `the schema uses ${k}, which this validator doesn't know: teach lib/names-list.mjs first`,
        );
    const at = where || "the list";
    if (s.type === "object" && !isObj(v))
      return problems.push(`${at} must be an object`);
    if (s.type === "array" && !Array.isArray(v))
      return problems.push(`${at} must be a list of spellings`);
    if (s.type === "string" && typeof v !== "string")
      return problems.push(`${at} must be text`);
    if (s.type === "object") {
      for (const r of s.required ?? [])
        if (!Object.hasOwn(v, r))
          problems.push(`${at} needs ${JSON.stringify(r)}, even if empty: { }`);
      Object.keys(v).forEach((key, i) => {
        const named =
          s.properties && Object.hasOwn(s.properties, key)
            ? s.properties[key]
            : undefined;
        const pattern = Object.entries(s.patternProperties ?? {}).find(([p]) =>
          new RegExp(p, "u").test(key),
        );
        if (named) walk(v[key], named, where ? `${where}.${key}` : key);
        else if (pattern) walk(v[key], pattern[1], `${where}.${key}`);
        else if (s.additionalProperties === false)
          problems.push(
            where
              ? `${where}: key ${i + 1} doesn't fit ${Object.keys(s.patternProperties ?? {}).join(" or ")}`
              : `the list has a part, number ${i + 1}, that the schema doesn't know`,
          );
      });
    }
    if (s.type === "array") {
      if (s.minItems !== undefined && v.length < s.minItems)
        problems.push(
          `${at} needs at least ${s.minItems} spelling${s.minItems === 1 ? "" : "s"}`,
        );
      if (s.uniqueItems)
        v.forEach(
          (x, i) =>
            v.indexOf(x) !== i &&
            problems.push(
              `${at}: spelling ${i + 1} repeats spelling ${v.indexOf(x) + 1}`,
            ),
        );
      if (s.items)
        v.forEach((x, i) => walk(x, s.items, `${at}, spelling ${i + 1}`));
    }
    if (
      s.type === "string" &&
      s.minLength !== undefined &&
      letters(v) < s.minLength
    )
      problems.push(`${at} is shorter than ${s.minLength} characters`);
  };
  walk(value, schema, "");
  return problems;
}

/** The replacement for a key of each group: what a spelling becomes and what a check reports. */
const capital = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export const REPLACEMENT = {
  people: (k) => `Person ${k}`,
  clients: (k) => k,
  client_people: (k) => {
    const cut = k.lastIndexOf("_");
    return `${capital(k.slice(0, cut))} person ${k.slice(cut + 1)}`;
  },
  vendors: (k) => `Vendor ${k.slice("vendor_".length)}`,
  participants: (k) => `Participant ${k}`,
};
export const GROUPS = Object.keys(REPLACEMENT);

/** True when the list still holds the old shape, so a person knows to convert it. */
export const hasOldShape = (raw) =>
  Array.isArray(raw) ||
  (isObj(raw) && OLD_KEYS.some((k) => raw[k] !== undefined));

/** Escape a literal string so it can be used inside a regular expression. */
const escapeLiteral = (literal) =>
  literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Alphanumeric boundaries, NOT \b: `_` and `-` are exactly where a client's name hides, in
 * `research_<slug>` and `claire-<slug>-service-user`. Asserted only at an end that is itself
 * alphanumeric, so a spelling ending in "." still matches.
 */
export const spellingPattern = (find) =>
  (/^[A-Za-z0-9]/.test(find) ? "(?<![A-Za-z0-9])" : "") +
  escapeLiteral(find) +
  (/[A-Za-z0-9]$/.test(find) ? "(?![A-Za-z0-9])" : "");

/**
 * Reads a parsed list. Returns { problems, entries }:
 *   problems  the schema's, then two it can't say: a client person whose client isn't in clients, and
 *             one spelling under two keys (casing doesn't count). Each says where, never the spelling.
 *   entries   [{ find, replace, label, flags, kind }] in the order they apply: the new shape's spellings
 *             longest first, then the old shape's entries in their own order. A list with problems still
 *             gives every entry it can read; a caller that must refuse it checks problems.
 */
export function parseNamesList(raw, schema = loadSchema()) {
  const old = Array.isArray(raw)
    ? raw
    : isObj(raw)
      ? [
          ...(Array.isArray(raw.manual) ? raw.manual : []),
          ...(Array.isArray(raw.redactions) ? raw.redactions : []),
        ]
      : [];
  let problems;
  if (hasOldShape(raw)) {
    // Until every copy is converted: the old entries as before, and each new group checked on its own.
    problems = [];
    if (isObj(raw)) {
      for (const k of OLD_KEYS)
        if (raw[k] !== undefined && !Array.isArray(raw[k]))
          problems.push(`${k} must be a list`);
      Object.keys(raw).forEach((k, i) => {
        if (OLD_KEYS.includes(k) || k === "$comment" || k === "datasets")
          return;
        if (schema.properties?.[k])
          problems.push(
            ...validate({ [k]: raw[k] }, { ...schema, required: [] }),
          );
        else
          problems.push(
            `the list has a part, number ${i + 1}, that the schema doesn't know`,
          );
      });
    }
  } else problems = validate(raw, schema);

  const fresh = [];
  const seen = new Map();
  if (isObj(raw)) {
    for (const group of GROUPS) {
      if (!isObj(raw[group])) continue;
      const pattern = new RegExp(
        Object.keys(schema.properties[group].patternProperties)[0],
        "u",
      );
      for (const [key, spellings] of Object.entries(raw[group])) {
        if (!pattern.test(key) || !Array.isArray(spellings)) continue;
        const name = REPLACEMENT[group](key);
        if (group === "client_people") {
          const code = key.slice(0, key.lastIndexOf("_"));
          if (!isObj(raw.clients) || !Object.hasOwn(raw.clients, code)) {
            problems.push(
              `client_people.${key} is a person at the client "${code}", and clients has no "${code}". Add the client under clients first, or fix the code name`,
            );
            continue;
          }
        }
        spellings.forEach((s, i) => {
          if (typeof s !== "string" || letters(s) < 3) return;
          const lower = s.toLowerCase();
          if (seen.has(lower)) {
            if (seen.get(lower) !== `${group}.${key}`)
              problems.push(
                `${group}.${key}, spelling ${i + 1}: the same spelling as ${seen.get(lower)} (casing doesn't count)`,
              );
            return;
          }
          seen.set(lower, `${group}.${key}`);
          fresh.push({
            find: s,
            replace: name,
            label: name,
            flags: "gi",
            kind: group,
            key,
          });
        });
      }
    }
  }
  // Longest first, so a shorter spelling never rewrites part of a longer one. The sort is stable.
  fresh.sort((a, b) => letters(b.find) - letters(a.find));
  const entries = [...fresh];
  old.forEach((r, i) => {
    if (!r || typeof r.find !== "string" || r.find.length < 3)
      return problems.push(
        `old entry ${i + 1}: find must be text of 3 characters or more`,
      );
    entries.push({
      find: r.find,
      replace: r.replace ?? "[redacted]",
      label: r.label ?? `local redaction ${i + 1}`,
      flags: "g",
      kind: "old",
    });
  });
  return { problems, entries };
}

/** The entries as the checks apply them: { pattern, flags, replace, label }. */
export const asRedactions = (entries) =>
  entries.map((e) => ({
    pattern: spellingPattern(e.find),
    flags: e.flags,
    replace: e.replace,
    label: e.label,
  }));

/**
 * The list as every copy holds it: the groups in the schema's order (and an old shape's halves, while one
 * is left), one line of JSON and a newline. Two copies of the same list are the same bytes.
 */
export function canonicalText(raw) {
  if (Array.isArray(raw)) return `${JSON.stringify({ manual: raw })}\n`;
  const out = {};
  for (const k of [...GROUPS, ...OLD_KEYS])
    if (raw[k] !== undefined) out[k] = raw[k];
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
    .update(
      JSON.stringify(
        entries.map(({ find, replace, flags }) => [find, replace, flags]),
      ),
    )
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
 * What a sealed environment's screener may hold: Border's people, the environment's own client (the
 * client whose code name is the environment's name) and that client's people. Nothing else enters it:
 * no other client or its people, no vendor, no participant (the list doesn't say whose they are) and
 * no old-shape entry (nor what it is). Returns { entries, leftOut: { <group>: count } }, or throws
 * when clients has no entry for the environment, since a screener without its own client's names
 * would pass them.
 */
export function screenerEntries(entries, environment) {
  const own = (e) =>
    e.kind === "people" ||
    (e.kind === "clients" && e.key === environment) ||
    (e.kind === "client_people" &&
      e.key.slice(0, e.key.lastIndexOf("_")) === environment);
  if (!entries.some((e) => e.kind === "clients" && e.key === environment))
    throw new Error(
      `clients has no "${environment}". A sealed environment's screener needs its own client's names: add the client under clients, keyed by the environment's code name`,
    );
  const leftOut = {};
  const kept = [];
  for (const e of entries) {
    if (own(e)) kept.push(e);
    else leftOut[e.kind] = (leftOut[e.kind] ?? 0) + 1;
  }
  return { entries: kept, leftOut };
}

/**
 * A screener list (its NAMES_LIST) from screenerEntries: every spelling of 1 to 3 words, one a line.
 * A screener reads at most 3 words a name, so a longer spelling is left out and counted.
 */
export function screenerList(entries, maxWords = 3) {
  const lines = [];
  let skipped = 0;
  for (const e of entries) {
    const n = nameWords(e.find).length;
    if (n >= 1 && n <= maxWords) lines.push(e.find);
    else skipped++;
  }
  return {
    text: lines.length ? `${lines.join("\n")}\n` : "",
    count: lines.length,
    skipped,
  };
}
