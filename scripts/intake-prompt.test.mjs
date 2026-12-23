// The intake prompt's rules on questions about the agent itself, and on things the agent doesn't know.
// The source and the built copy that the knowledge server serves must both hold them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FILES = ["agents/intake/SKILL.md", "portable/claude-code/agents/intake.md"];
const text = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** The worked examples: the new message, and the reply it gets. */
function examples(prompt) {
  return [...prompt.matchAll(/^\| (.+?) \| `(\{ .+ \})` \|$/gm)].map(([, message, reply]) => ({ message, reply: JSON.parse(reply) }));
}
const replyTo = (prompt, message) => examples(prompt).find((x) => x.message === `"${message}"`)?.reply;

for (const file of FILES) {
  test(`${file}: no rule or example lets an agent say that it can't explain itself`, () => {
    // a small model copies a phrase it reads, so the prompt doesn't hold it even as a thing to avoid
    assert.doesNotMatch(text(file), /(?:can't|can’t|cannot|can not|unable to|not able to) (?:explain|describe)/i);
  });

  test(`${file}: a question about what the agent needs is answered from the menu's required details`, () => {
    assert.match(text(file), /each required detail as a thing the agent needs/);
    const reply = replyTo(text(file), "what do you need from me before you start?");
    assert.equal(reply.decision, "answer");
    assert.match(reply.text, /I need to know which rooms/);
  });

  test(`${file}: asked how it does something that the menu doesn't tell, an agent says so first, then what it can do`, () => {
    assert.match(text(file), /say so in half a sentence, by what the agent doesn't have or doesn't know, then say what the agent can do/);
    const reply = replyTo(text(file), "which boxes do you use for dishes?");
    assert.equal(reply.decision, "answer");
    assert.equal(reply.example, true);
    assert.match(reply.text, /^I don't have a list of the boxes I use\. I can pack /);
  });

  test(`${file}: an agent that doesn't know something says so, and never guesses`, () => {
    assert.match(text(file), /say plainly that the agent doesn't know, and never guess\./);
    const reply = replyTo(text(file), "who moves in here after us?");
    assert.equal(reply.decision, "answer");
    assert.equal(reply.example, false);
    assert.match(reply.text, /^I don't know who/);
    // what an action can look up still goes to that action, never to an "I don't know"
    assert.equal(replyTo(text(file), "where did my winter coat end up?").action, "find");
  });

  test(`${file}: every worked example is a reply the prompt allows`, () => {
    const all = examples(text(file));
    assert.ok(all.length >= 15);
    for (const { message, reply } of all) {
      assert.ok(["do", "answer", "ask"].includes(reply.decision), message);
      assert.deepEqual(Object.keys(reply).slice(0, 3), ["wants", "action", "decision"], message);
    }
  });
}
