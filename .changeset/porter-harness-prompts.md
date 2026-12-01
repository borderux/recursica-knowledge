---
"@recursica/knowledge": minor
---

Porter 0.2.0: a harness build of porter-adapter's prompt, served by the knowledge server.

- `portable/harness/agents/porter-adapter.md` is porter-adapter's porting method word for word, with a short harness note in `agents/porter/subagents/porter-adapter/platform/harness.md`. Code gives the reference package and every document's text in the message, the adapter agent instructions document included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code applies its edits, runs the checks, commits on a local branch and writes the report file.
- `agent_prompt` with `target: "harness"` serves `porter-adapter` too. With no target it is still refused. Porter's own prompt is not served for a harness: code dispatches the ports.
