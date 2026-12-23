// The intake prompt's rule on what an agent doesn't know: it says so plainly, and only when no action on its
// menu fits. The source and the built copy that the knowledge server serves must both hold it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const file of ["agents/intake/SKILL.md", "portable/claude-code/agents/intake.md"]) {
  const prompt = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const rows = [...prompt.matchAll(/^\| "(.+?)".* \| `(\{ .+ \})` \|$/gm)].map(([row, message, reply]) => [row, message, JSON.parse(reply)]);

  test(`${file}: nothing in it lets an agent say that it can't explain`, () => {
    // a small model copies a phrase it reads, so the prompt doesn't hold it even as a thing to avoid
    assert.doesNotMatch(prompt, /(?:can't|can’t|cannot|can not|unable to|not able to) explain/i);
  });

  test(`${file}: an action that fits comes before "I don't know"`, () => {
    assert.match(prompt, /The action knows what the chat does not show, so never answer that the agent can't tell or doesn't know\./);
    assert.match(prompt, /a fact that no action on the menu looks up, say what the menu and the messages tell about it, or say plainly that the agent doesn't know\./);
  });

  test(`${file}: only a question about the agent itself is about how the agent works`, () => {
    assert.match(prompt, /A question is about how the agent works only when the question asks about the agent itself\./);
    assert.match(prompt, /anything else that an action with `reads: true` covers takes that action, as step 7 says/);
  });

  test(`${file}: one worked example doesn't know, and it is about nothing that an action looks up`, () => {
    // more of them, or one about something that the find action looks up, teach the model to say it where an
    // action fits: 7 of the 14 cases that got worse in the comparison of December 23, 2026
    const unknown = rows.filter(([, , reply]) => /don't know/.test(reply.text ?? ""));
    assert.equal(unknown.length, 1);
    assert.doesNotMatch(unknown[0][1], /^(?:which|what|where|who|when|is|are|did)\b/i);
    assert.equal(rows.filter(([, , r]) => r.decision === "do" && ["find", "progress"].includes(r.action)).length, 4);
  });
}
