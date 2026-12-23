// The intake prompt's rule on what an agent doesn't know: it says so plainly, and only when no action on its
// menu fits. The source and the built copy that the knowledge server serves must both hold it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const file of ["agents/intake/SKILL.md", "portable/claude-code/agents/intake.md"]) {
  const prompt = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const replies = [...prompt.matchAll(/^\| .+? \| `(\{ .+ \})` \|$/gm)].map(([, reply]) => JSON.parse(reply));

  test(`${file}: nothing in it lets an agent say that it can't explain`, () => {
    // a small model copies a phrase it reads, so the prompt doesn't hold it even as a thing to avoid
    assert.doesNotMatch(prompt, /(?:can't|can’t|cannot|can not|unable to|not able to) explain/i);
  });

  test(`${file}: an action that fits comes before "I don't know"`, () => {
    assert.match(prompt, /The action knows what the chat does not show, so never answer that the agent can't tell or doesn't know\./);
    assert.match(prompt, /a fact that no action on the menu looks up, say what the menu and the messages tell about it, or say plainly that the agent doesn't know\./);
  });

  test(`${file}: one worked example doesn't know, and the ones an action answers still take it`, () => {
    // more of them taught the model to say it where an action fits: the comparison of December 23, 2026
    assert.equal(replies.filter((r) => /don't know/.test(r.text ?? "")).length, 1);
    assert.equal(replies.filter((r) => r.decision === "do" && ["find", "progress"].includes(r.action)).length, 4);
  });
}
