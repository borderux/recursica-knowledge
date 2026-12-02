---
"@recursica/knowledge": minor
---

Barb 0.4.0: an explainer, which turns one of Kev's leads into something a person can judge, served for a harness.

- `agents/barb/subagents/explainer/SKILL.md` is the method. From one lead, the skill's text and the lines Kev read, it writes a plain question a person answers by looking at the screen, where yes agrees with the lead. It also writes the rule in one sentence with an example, and the one place on the screen the lead points at, copied exactly from the given lines, or no quote when no one place stands out. It never judges the lead.
- `portable/harness/agents/explainer.md` is the harness build. `agent_prompt` with `target: "harness"` serves `explainer`.
