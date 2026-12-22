// Component mode: the QA decision model's first pass on one Recursica adapter component's own code, before the UI design reviewer's
// checker on the same component. The skill is the component's own, from the knowledge server's
// component manifest (skills_for_component), mapped from the component's name exactly and never
// guessed; the QA decision model adds no design-rules skill. The caller says which of the skill's checklist items are
// in scope (`items`), and the QA decision model asks only about those: the scope has one implementation, the caller's,
// and the QA decision model never computes its own. Each in-scope item gets the QA decision model's usual passes: the "checkable from
// source" question, the per-unit yes/no, and the whole-component pass for something missing.
//
// Screen mode (src/triage.mjs) is unchanged.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.mjs";
import { lineCount, readScreen, units, whole } from "./chunks.mjs";
import { createEngine } from "./engine.mjs";
import { knowledgeClient, KnowledgeError } from "./knowledge.mjs";
import { loadComponentKnowledge } from "./manifest.mjs";
import { loadSkill } from "./skill.mjs";
import { checkSkill } from "./triage.mjs";
import { inScope } from "./scope.mjs";

export { itemKey, inScope, readItems } from "./scope.mjs";

/**
 * The QA decision model on one adapter component: its files (the component's own, such as its .tsx, or an Angular
 * component's .ts and .html), its name as the adapter names it, and the in-scope items. Every file
 * is read as it is: no local import is followed, since the review is of the component's own code.
 * Every unit is asked about, markup or not: a component's rules govern its logic too.
 */
export async function triageComponent(files, { root, name, items, knowledge } = {}) {
  const started = Date.now();
  if (typeof name !== "string" || !name) throw new KnowledgeError("component mode needs the component's name (--component), such as Panel or text-field");
  if (!Array.isArray(items)) throw new KnowledgeError("component mode needs the in-scope checklist items (--items <file>), a JSON list");
  if (!files.length) throw new KnowledgeError("component mode needs the component's files");
  const abs = files.map((f) => path.resolve(f));
  const missing = abs.filter((f) => !fs.existsSync(f));
  if (missing.length) throw new KnowledgeError(`no component file at ${missing.join(", ")}. A missing file is a failed run, not a clean component.`);
  const k = await loadComponentKnowledge(knowledge ?? knowledgeClient({ url: config.knowledgeUrl, keyFile: config.knowledgeKeyFile }), name);
  const skill = loadSkill(k.component.skill);
  const only = inScope(skill.items, items);
  const displayRoot = root ?? path.dirname(abs[0]);
  const code = readScreen(abs, displayRoot);
  const all = units(code, config.fileMaxLines, config.chunkLines, config.chunkOverlap);
  const fitsWhole = lineCount(code) <= config.screenMaxLines;
  const notes = [];
  const engine = createEngine();
  const r = await checkSkill(skill, { engine, units: all, screenState: fitsWhole ? whole(code) : null, notes, only });
  engine.cache.save();
  return {
    mode: "component",
    component: { name, skill: skill.slug, match: k.component.match },
    scope: { asked: only.size, outOfScope: skill.items.length - only.size },
    model: engine.model,
    mock: config.mock,
    knowledge: { commit: k.commit },
    commit: k.commit,
    entries: code.map((f) => f.rel),
    files: code.map((f) => f.rel),
    uncovered: { unmappedImports: [], ambiguousImports: [], missingSkills: [] },
    screenFits: fitsWhole,
    notes,
    thresholds: { flag: config.flag, pass: config.pass, applies: config.applies, checkable: config.checkable },
    skipped: [],
    skills: [{ slug: skill.slug, error: r.error ?? null, items: r.items }],
    usage: { ...engine.usage, cacheHits: engine.cache.hits },
    seconds: Math.round((Date.now() - started) / 100) / 10,
  };
}
