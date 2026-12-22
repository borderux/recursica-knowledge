// Component mode's scope: which of a skill's checklist items the caller asks the QA decision model about. The caller
// computes the scope (the review harness, with its own code) and passes it as a list of items; the QA decision model
// only matches the list to the skill's checklist, and refuses a list it can't match. Pure, with no
// packages, so its tests run anywhere.
import fs from "node:fs";
import { KnowledgeError } from "./knowledge.mjs";

/**
 * A checklist item as a scope names it: the box dropped, lower case, quotes and backticks dropped,
 * white space as one. The review harness compares items the same way, so an item's text or its key
 * names the same item.
 */
export const itemKey = (t) =>
  String(t ?? "")
    .replace(/^\s*[-*]?\s*\[[ xX]?\]\s*/, "")
    .toLowerCase()
    .replace(/[’‘`"“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The scope file `--items` names: a JSON list of the in-scope items, each its text or its key. */
export function readItems(file) {
  let list;
  try {
    list = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new KnowledgeError(`--items ${file} isn't a JSON list of checklist items: ${e.code ?? e.message}`);
  }
  if (!Array.isArray(list) || !list.every((x) => typeof x === "string" && x.trim())) throw new KnowledgeError(`--items ${file} must be a JSON list of checklist items, each its text or its key`);
  return list;
}

/**
 * The indexes of the skill's items the scope names. Every named item must be one of the skill's: a
 * name that matches none means the caller's scope and this skill disagree, and the QA decision model checks nothing
 * rather than a scope it can't match.
 */
export function inScope(skillItems, named) {
  const keys = skillItems.map(itemKey);
  const unknown = named.filter((n) => !keys.includes(itemKey(n)));
  if (unknown.length) throw new KnowledgeError(`--items names ${unknown.length} item(s) the skill's checklist doesn't have, so the scope and the skill disagree (first: "${unknown[0]}"). The QA decision model checked nothing.`);
  const want = new Set(named.map(itemKey));
  return new Set(keys.flatMap((k, i) => (want.has(k) ? [i] : [])));
}
