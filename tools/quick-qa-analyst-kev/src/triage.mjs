// A first pass, not a review. It finds leads fast and cheaply so the builder can fix them before
// the UI design reviewer's full review runs. It never decides a screen is clean — only the UI design reviewer's two quiet rounds do that.
import path from "node:path";
import { config, inFlight } from "./config.mjs";
import { lineCount, readScreen, units, whole } from "./chunks.mjs";
import {
  APPLIES_GUIDE, appliesHere, breaksHere, CHUNK_GUIDE, checkableFromSource,
  createEngine, missingOnScreen, SCREEN_GUIDE,
} from "./engine.mjs";
import { askFitting, fits, requestTokens, sized, TooLong } from "./fit.mjs";
import { knowledgeClient } from "./knowledge.mjs";
import { loadKnowledge } from "./manifest.mjs";
import { pool } from "./pool.mjs";
import { brief, loadSkill } from "./skill.mjs";

const qid = (i) => `item_${i}`;
const hasMarkup = (u) => /<[A-Za-z][\w.]*[\s/>]/.test(u.text);

export async function triage(screenFiles, { root, knowledge } = {}) {
  const started = Date.now();
  const k = await loadKnowledge(knowledge ?? knowledgeClient({ url: config.knowledgeUrl, keyFile: config.knowledgeKeyFile }), screenFiles);
  const m = k.manifest;
  const displayRoot = root ?? path.dirname(m.entries[0] ?? process.cwd());
  const screen = readScreen(m.files, displayRoot);
  const allUnits = units(screen, config.fileMaxLines, config.chunkLines, config.chunkOverlap);
  const uiUnits = config.jsxOnly ? allUnits.filter(hasMarkup) : allUnits;
  const screenFits = lineCount(screen) <= config.screenMaxLines;
  const screenState = screenFits ? whole(screen) : null;
  const engine = createEngine();
  const skills = k.skills.map(loadSkill);

  // 1. Which design-rules skills does this screen actually touch? Component skills were matched
  //    by an import, so they always apply. Everything else is asked once per unit, all skills in
  //    one request, and kept if any unit says yes.
  const always = (process.env.KEV_ALWAYS ?? "screen-starting-state,responsive-layout,working-memory,design-system-conventions,screen-priority,names-and-terms,typography-semantics").split(",").map((x) => `recursica-skill-${x.trim()}`);
  const gated = skills.filter((s) => !m.componentsFor[s.slug]?.length && !always.includes(s.slug));
  const applies = Object.fromEntries(skills.map((s) => [s.slug, 1]));
  const notes = [];
  if (gated.length) {
    const qs = Object.fromEntries(gated.map((s, i) => [`skill_${i}`, appliesHere(s)]));
    const appliesState = (u) => ({ how_to_judge: APPLIES_GUIDE, code: { file: u.file, lines: `${u.from}-${u.to}`, text: u.text } });
    const asked = await askFitting(sized(uiUnits, appliesState, qs), (u) => engine.nouls(appliesState(u), qs), {
      run: (fns) => pool(fns, inFlight()),
      note: (n) => notes.push(`which skills apply: ${n}`),
    });
    const answers = asked.map((x) => x.answer);
    gated.forEach((s, i) => { applies[s.slug] = Math.max(0, ...answers.map((a) => a[`skill_${i}`])); });
  }
  const active = skills.filter((s) => applies[s.slug] >= config.applies);
  const skipped = skills.filter((s) => applies[s.slug] < config.applies).map((s) => s.slug);

  // Which units can bear on a skill: a component skill only sees units that name its component.
  function unitsFor(skill) {
    const names = m.componentsFor[skill.slug];
    if (!names?.length) return uiUnits;
    const re = new RegExp(`\\b(${names.join("|")})\\b`);
    return uiUnits.filter((u) => re.test(u.text));
  }

  const perSkill = await pool(
    active.map((skill) => () => checkSkill(skill, { engine, units: unitsFor(skill), screenState, notes })),
    inFlight(),
  );

  engine.cache.save();

  return {
    model: engine.model,
    mock: config.mock,
    // The knowledge commit every skill and the manifest came from, in both places a reader looks.
    knowledge: { commit: k.commit },
    commit: k.commit,
    entries: m.entries.map((f) => path.relative(displayRoot, f) || f),
    files: screen.map((f) => f.rel),
    uncovered: m.uncovered,
    screenFits,
    // what the QA decision model left out to keep every request within the engine's row, such as a screen-wide pass
    notes,
    thresholds: { flag: config.flag, pass: config.pass, applies: config.applies, checkable: config.checkable },
    skipped: skipped.map((slug) => ({ slug, p: Number(applies[slug].toFixed(3)) })),
    skills: perSkill.map(({ skill, items, error }) => ({ slug: skill.slug, error: error ?? null, items })),
    usage: { ...engine.usage, cacheHits: engine.cache.hits },
    seconds: Math.round((Date.now() - started) / 100) / 10,
  };
}

/**
 * Steps 2 to 4 for one skill, on the units that can bear on it: set aside what code can't decide,
 * ask each unit whether it breaks each item, then ask the whole screen (or component) whether
 * something required is missing. Screen mode and component mode (src/component.mjs) both run it.
 * `only`, when given, is the set of the skill's item indexes in scope: every other item is reported
 * "out-of-scope" and never asked about.
 */
export async function checkSkill(skill, { engine, units: mineAll, screenState, notes, only = null }) {
  if (!skill.items.length) {
    return { skill, items: [], error: "no pre-flight checklist — a gap in the corpus, not a pass" };
  }
  const inScope = (i) => !only || only.has(i);
  const questions = (make, idx) => Object.fromEntries(idx.map((i) => [qid(i), make(skill.items[i])]));

  // 2. Set aside items code can't decide (browser-only, or about process). Items under the
  //    checklist's "Confirmed with the user, not in the code" sub-heading are set aside with
  //    no question. The rest are asked about, by item text only, so the answer caches across
  //    every screen.
  const askIdx = skill.askable.filter(inScope);
  const checkP = askIdx.length
    ? await engine.nouls({ skill: skill.slug }, questions(checkableFromSource, askIdx))
    : {};
  const codeIdx = askIdx.filter((i) => checkP[qid(i)] >= config.checkable);

  // 3. Does any unit break the item? Keep the worst unit as the citation. Each unit is cut
  //    until its request, with this skill's brief, fits the engine (src/fit.mjs).
  const skillBrief = brief(skill.text, config.skillSections, config.skillChars);
  const breakQs = questions(breaksHere, codeIdx);
  const chunkState = (u) => ({ how_to_judge: CHUNK_GUIDE, skill: skillBrief, code: { file: u.file, lines: `${u.from}-${u.to}`, text: u.text } });
  // A unit the engine still refuses as too long is cut in two and asked again (fit.mjs askFitting).
  const asked = codeIdx.length
    ? await askFitting(sized(mineAll, chunkState, breakQs), (u) => engine.nouls(chunkState(u), breakQs), {
      run: (fns) => pool(fns, inFlight()),
      note: (n) => notes.push(`${skill.slug}: ${n}`),
    })
    : [];
  const mine = asked.map((x) => x.unit);
  const unitAnswers = asked.map((x) => x.answer);

  // 4. Is something required missing from the screen as a whole? Only when the whole screen,
  //    with this skill's brief, fits one request; otherwise the pass is skipped, and the
  //    report says so.
  const missingState = screenState && { how_to_judge: SCREEN_GUIDE, skill: skillBrief, screen: screenState };
  const missingQs = questions(missingOnScreen, codeIdx);
  const missingFits = missingState && codeIdx.length ? fits(missingState, missingQs) : false;
  if (missingState && codeIdx.length && !missingFits)
    notes.push(`${skill.slug}: the screen-wide pass was skipped: the whole screen with the skill's brief is about ${requestTokens(missingState, missingQs)} tokens, over Kev-engine's ${config.engineMaxTokens}`);
  // The engine's own count decides at the last: a screen it refuses as too long skips the pass, as
  // one over the estimate does, and the report says so.
  let missingP = null;
  if (missingFits) {
    try { missingP = await engine.nouls(missingState, missingQs); } catch (e) {
      if (!(e instanceof TooLong)) throw e;
      notes.push(`${skill.slug}: the screen-wide pass was skipped: Kev-engine refused the whole screen with the skill's brief as too long (${e.message})`);
    }
  }

  const items = skill.items.map((text, i) => {
    if (!inScope(i)) {
      return { item: text, status: "out-of-scope", kind: null, p: null, where: null };
    }
    if (!codeIdx.includes(i)) {
      return { item: text, status: "not-checkable", kind: null, p: null, where: null };
    }
    let pBreak = 0;
    let where = null;
    unitAnswers.forEach((a, ui) => {
      if (a[qid(i)] > pBreak) { pBreak = a[qid(i)]; where = mine[ui]; }
    });
    const pMissing = missingP ? missingP[qid(i)] : null;
    const top = Math.max(pBreak, pMissing ?? 0);
    const status = top >= config.flag ? "lead" : top >= config.pass ? "unsure" : "clear";
    const kind = pMissing !== null && pMissing > pBreak ? "missing" : "breaks";
    return {
      item: text,
      status,
      kind,
      p: Number(top.toFixed(3)),
      where: kind === "breaks" && where ? `${where.file}:${where.from}-${where.to}` : null,
    };
  });
  return { skill, items };
}
