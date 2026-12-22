#!/usr/bin/env node
// Is the QA decision model safe to lean on? Compare its first pass with the UI design reviewer's full review on the same screen.
//
//   node eval.mjs --kev kev.json --barb barb.json
//
// kev.json:  output of `kev --json <screen>`
// barb.json: the UI design reviewer's surviving findings (after feisty), as
//            [{ "skill": "recursica-skill-textarea", "checklistItem": "...", "file": "...", "line": 42 }]
//
// Prints three scores from 0 to 1, with the counts behind each one beside the score. The score
// that decides safety is hold: the share of the UI design reviewer's findings the QA decision model did not clear. The QA decision model is safe to
// lean on only when hold is 1 on every eval screen. Below 1, lower KEV_PASS (a finding the QA decision model said
// clear) or KEV_APPLIES (a finding in a skipped skill). The formulas are in src/score.mjs.
import fs from "node:fs";
import { HOLD_MIN, scoreKev, UNSURE_CREDIT } from "./src/score.mjs";

const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };
const kevPath = arg("--kev") ?? arg("--jev");
const barbPath = arg("--barb");
if (!kevPath || !barbPath) { console.error("usage: eval.mjs --kev kev.json --barb barb.json"); process.exit(2); }

const kev = JSON.parse(fs.readFileSync(kevPath, "utf8"));
const barb = JSON.parse(fs.readFileSync(barbPath, "utf8"));
const r = scoreKev(kev, barb);
const c = r.counts;
const fmt = (x) => (x == null ? "n/a " : x.toFixed(2));
const at = (f) => `${f.file}:${f.line}`;

console.log("Scores, 0 to 1 (counts beside each score are context, not the score):");
const row = (name, score, what, counts) => console.log(`  ${name.padEnd(6)} ${fmt(score)}  ${what.padEnd(46)} ${counts}`);
row("hold", r.scores.hold, "the UI design reviewer's findings the QA decision model did not clear",
  `${c.lead + c.unsure} of ${c.scored - c.notCheckable} held; not-checkable left out: ${c.notCheckable}`);
row("catch", r.scores.catch, `the UI design reviewer's findings the QA decision model led on (unsure = ${UNSURE_CREDIT})`,
  `of ${c.scored}: lead ${c.lead}, unsure ${c.unsure}, clear ${c.clear}, skipped ${c.skipped}, not-checkable ${c.notCheckable}`);
row("quiet", r.scores.quiet, "the QA decision model's leads the UI design reviewer confirmed", `${c.leadsConfirmed} of ${c.leads} leads`);
console.log(`Cited range holds the UI design reviewer's line: ${c.located} of ${c.lead + c.unsure} held findings`);
console.log(r.safe
  ? `SAFE: hold ${fmt(r.scores.hold)} meets ${HOLD_MIN}.`
  : r.scores.hold == null
    ? "NOT SAFE: no UI design reviewer finding on this screen was one the QA decision model could check, so the screen has no hold score."
    : `NOT SAFE: hold ${fmt(r.scores.hold)} is below ${HOLD_MIN}. Lower KEV_PASS for a clear, KEV_APPLIES for a skipped skill.`);
if (c.unmatched) console.log(`Unmatched, not scored: ${c.unmatched} of ${c.barb} findings (checklist text differs — check skill versions)`);

// The evidence: every UI design reviewer finding with the QA decision model's verdict and the credit each score gave it, then
// every lead the UI design reviewer did not confirm.
console.log("\nBarb's findings:");
for (const { f, it, verdict, catch: k, hold } of r.findings) {
  console.log(`  ${verdict.padEnd(13)} catch ${k} hold ${hold ?? "-"}  ${f.skill} — ${f.checklistItem} @ ${at(f)}` +
    (it?.p != null ? ` (p=${it.p})` : ""));
}
for (const { f } of r.unmatched) console.log(`  unmatched     ${f.skill} — ${f.checklistItem} @ ${at(f)}`);
const unconfirmed = r.leads.filter((l) => !l.confirmed);
if (unconfirmed.length) {
  console.log("\nLeads the UI design reviewer did not confirm:");
  for (const { skill, it } of unconfirmed) console.log(`  ${skill} — ${it.item} @ ${it.where ?? "screen-wide"} (p=${it.p})`);
}
