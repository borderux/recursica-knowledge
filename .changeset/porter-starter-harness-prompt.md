---
"@recursica/knowledge": minor
---

Porter 0.3.0: a new subagent, porter-starter, with a harness build served by the knowledge server.

- `portable/harness/agents/porter-starter.md` makes one new prototype starter for one target adapter from the golden starter: it keeps the golden starter's structure and swaps its UI kit layer for the target adapter's. Its method is `agents/porter/subagents/porter-starter/SKILL.md`, with a short harness note in `platform/harness.md`. Code gives the starter package and every document's text in the message, the target adapter's usage documents included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code copies the golden starter, sets the dependencies, writes the reply's files, runs the checks, commits on a local branch and writes the report file.
- porter-starter is built for the harness only. It has no claude-code or other build.
- `agent_prompt` with `target: "harness"` serves `porter-starter` too. With no target it is refused.
