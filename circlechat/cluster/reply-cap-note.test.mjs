// The morning summary's lines on reply caps (reply-cap-note.mjs), from invented spend log lines and
// an invented status folder. Nothing here reaches Slack, launchd or the gateway.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { replyCapSection, replyCapText } from "./reply-cap-note.mjs";
import { dailySummary } from "./daily-summary.mjs";

const TZ = "America/New_York";
// 07:10 in New York; the summary covers the day before
const NOW = Date.parse("2026-11-23T12:10:00Z");
const DAY = "2026-11-22";
const line = (o) => JSON.stringify({ time: "2026-11-22T15:00:00Z", ...o });

test("replies at a cap and hang-ups, counted by route and agent; a quiet day says nothing", () => {
  const lines = [
    line({ route: "judge", agent: "svc-reviewer", status: 200, reply_cap: 11264, output_tokens: 11264, at_reply_cap: true }),
    line({ route: "judge", agent: "svc-reviewer", status: 200, reply_cap: 11264, output_tokens: 11264, at_reply_cap: true }),
    line({ route: "reasoning", agent: "svc-builder", status: 200, reply_cap: 10240, output_tokens: 10240, at_reply_cap: true }),
    line({ route: "judge", agent: "svc-reviewer", status: 200, reply_cap: 11264, output_tokens: 300 }),
    line({ route: "general", agent: "rc-interviewer", key: "cluster", status: 499 }),
    line({ route: "kev", agent: "svc-reviewer", status: 499, key: null }),
    "not json",
  ];
  const t = replyCapText(lines, DAY);
  assert.match(t, /^:warning: \*Reply caps on 2026-11-22:\*/);
  assert.match(t, /3 replies stopped at the route's reply cap, so they were cut short: judge by svc-reviewer 2, reasoning by svc-builder 1\./);
  assert.match(t, /1 caller hung up while a cluster model answered \(general 1\)\. The model may have gone on to the cap\./);
  assert.doesNotMatch(t, /kev/, "Kev's hang-ups are Kev's own lines, not a model's generation");
  assert.equal(replyCapText([line({ route: "judge", status: 200, output_tokens: 3 })], DAY), null);
  assert.equal(replyCapText([], DAY), null);
});

test("the section reads the day's lines from the spend log; a log that can't be read says so", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reply-caps-"));
  const spendLog = path.join(dir, "spend.jsonl");
  fs.writeFileSync(spendLog, [
    line({ route: "judge", agent: "svc-reviewer", status: 200, at_reply_cap: true }),
    JSON.stringify({ time: "2026-11-23T12:00:00Z", route: "judge", agent: "svc-reviewer", status: 200, at_reply_cap: true }),
  ].join("\n") + "\n");
  const t = await replyCapSection({ spendLog, day: DAY, tz: TZ });
  assert.match(t, /1 reply stopped at the route's reply cap, so it was cut short: judge by svc-reviewer 1\./, "only the day's own lines");
  assert.equal(await replyCapSection({ spendLog: path.join(dir, "none.jsonl"), day: DAY, tz: TZ }), null, "no log yet: nothing to say");
  const failed = await replyCapSection({ spendLog, day: DAY, tz: TZ, read: async () => { throw new Error("EACCES"); } });
  assert.match(failed, /the spend log couldn't be read \(EACCES\)/);
});

test("the morning summary carries the section, even on a computer with no jobs, and asks for the day before", async () => {
  const posted = [];
  const asked = [];
  const r = await dailySummary({
    env: { COMPUTER: "machine-1" }, state: {}, now: NOW, tz: TZ,
    dir: fs.mkdtempSync(path.join(os.tmpdir(), "job-status-")), installed: () => false, log: () => {},
    post: async (text) => { posted.push(text); return { ok: true }; },
    replyCaps: async (day) => { asked.push(day); return ":warning: *Reply caps on 2026-11-22:*\n1 reply stopped at the route's reply cap"; },
  });
  assert.equal(r, "posted");
  assert.deepEqual(asked, [DAY]);
  assert.match(posted[0], /Reply caps on 2026-11-22/);

  // a quiet day, and nothing else to say: nothing posts
  const quiet = await dailySummary({ env: {}, state: {}, now: NOW, tz: TZ, installed: () => false, log: () => {}, post: async () => assert.fail("posted"), replyCaps: async () => null });
  assert.equal(quiet, "none");
  // a section that throws is one line, and the summary still posts
  const text = [];
  await dailySummary({ env: {}, state: {}, now: NOW, tz: TZ, installed: () => false, log: () => {}, post: async (t) => { text.push(t); return { ok: true }; }, replyCaps: async () => { throw new Error("broken"); } });
  assert.match(text[0], /Reply caps:\* the check failed \(broken\)/);
});
