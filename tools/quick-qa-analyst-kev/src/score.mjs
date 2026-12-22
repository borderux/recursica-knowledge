// Scores the QA decision model's first pass against the UI design reviewer's surviving findings on the same screen.
// Pure: takes the two parsed files, returns scores from 0 to 1, the counts behind them, and one
// line of evidence per UI design reviewer finding and per lead, so every score traces to named items.
//
// A UI design reviewer finding is matched to the QA decision model's item by skill slug and checklist text. A finding that
// copied the item's impact tag still matches, because the key leaves the tag out.

import { splitImpact } from "./skill.mjs";

// An unsure item is listed in the QA decision model's report and is not cleared, but the report does not point at
// it as likely. Half credit in the catch score. A guess, like KEV_FLAG and KEV_PASS.
export const UNSURE_CREDIT = 0.5;

// the QA decision model is safe to lean on only when the hold score is 1 on every eval screen: no confirmed
// violation was cleared by the QA decision model or dropped with a skipped skill.
export const HOLD_MIN = 1;

const norm = (s) => s.replace(/[`*_]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const key = (skill, item) => `${skill}::${norm(splitImpact(item).text)}`;
const share = (part, whole) => (whole ? part / whole : null);

// The verdict the QA decision model gave one UI design reviewer finding, and the credit each score gives that verdict.
// hold: null leaves the finding out of the hold score, because the QA decision model's report says the item
// was not checked.
const VERDICTS = {
  lead: { catch: 1, hold: 1 },
  unsure: { catch: UNSURE_CREDIT, hold: 1 },
  clear: { catch: 0, hold: 0 },
  skipped: { catch: 0, hold: 0 },
  "not-checkable": { catch: 0, hold: null },
};

function located(f, it) {
  if (!it?.where || f.line == null) return false;
  const [file, range] = it.where.split(/:(?=\d+-\d+$)/);
  if (!range) return false;
  const [a, b] = range.split("-").map(Number);
  return f.file.endsWith(file) && f.line >= a && f.line <= b;
}

export function scoreKev(kev, barb) {
  const index = new Map();
  for (const s of kev.skills) for (const it of s.items) index.set(key(s.slug, it.item), it);
  const skippedSlugs = new Set((kev.skipped ?? []).map((x) => x.slug));

  const findings = [];
  const unmatched = [];
  for (const f of barb) {
    const it = index.get(key(f.skill, f.checklistItem));
    if (it) findings.push({ f, it, verdict: it.status, located: located(f, it) });
    else if (skippedSlugs.has(f.skill)) findings.push({ f, it: null, verdict: "skipped", located: false });
    // Checklist text differs between the two runs: a skill version mismatch, not a verdict.
    else unmatched.push({ f });
  }
  // A status this code does not know earns no credit, like clear.
  for (const r of findings) Object.assign(r, VERDICTS[r.verdict] ?? VERDICTS.clear);

  const barbKeys = new Set(barb.map((f) => key(f.skill, f.checklistItem)));
  const leads = [];
  for (const s of kev.skills) for (const it of s.items) if (it.status === "lead") {
    leads.push({ skill: s.slug, it, confirmed: barbKeys.has(key(s.slug, it.item)) });
  }

  const held = findings.filter((r) => r.hold !== null);
  const by = (v) => findings.filter((r) => r.verdict === v).length;
  const confirmed = leads.filter((l) => l.confirmed).length;
  const hold = share(held.reduce((n, r) => n + r.hold, 0), held.length);

  return {
    scores: {
      catch: share(findings.reduce((n, r) => n + r.catch, 0), findings.length),
      hold,
      quiet: share(confirmed, leads.length),
    },
    // No score means no evidence: a screen with nothing to hold is not proof of safety.
    safe: hold !== null && hold >= HOLD_MIN,
    counts: {
      barb: barb.length,
      scored: findings.length,
      lead: by("lead"),
      unsure: by("unsure"),
      clear: by("clear"),
      skipped: by("skipped"),
      notCheckable: by("not-checkable"),
      unmatched: unmatched.length,
      located: findings.filter((r) => r.located && r.hold === 1).length,
      leads: leads.length,
      leadsConfirmed: confirmed,
    },
    findings,
    unmatched,
    leads,
  };
}
