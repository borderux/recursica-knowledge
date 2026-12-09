---
"@recursica/knowledge": minor
---

Porter 0.4.0: a new subagent, porter-release, with a harness build served by the knowledge server.

- `portable/harness/agents/porter-release.md` reads one adapter's release notes for one prototype repository. For each entry, it says in plain words what changes for a prototype built on the adapter, the entry's kind (`breaks`, `looks`, `adds` or `inside`), a score from 0 to 1 for how likely the entry breaks a prototype, and a quote from the entry's text that backs the score. It scores the entry's text, never the release heading. Its method is `agents/adapter-dev-porter/subagents/porter-release/SKILL.md`, with a short harness note in `platform/harness.md`.
- porter-release is built for the harness only. It has no claude-code or other build.
- `agent_prompt` with `target: "harness"` serves `porter-release` too. With no target it is refused.
