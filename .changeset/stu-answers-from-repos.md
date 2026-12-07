---
"@recursica/knowledge": minor
---

Stu 1.0.0: Stu answers questions about a project from the project's repos, and every claim carries a quote that code checks word for word.

- `agents/stu/SKILL.md` is his new method. Use only the evidence given. Back each claim with 1 to 3 exact quotes, each from one record, with no ellipsis. Prefer approved records, and never present a draft as settled. Return no claims when the evidence does not answer. Explain a team term only from the term's definition in the evidence. Give no advice. Name people by role. A claim speaks only for the records the claim quotes.
- Stu is built for the harness only, to `portable/harness/agents/stu.md`, with a short note in `platform/harness.md`. Code gives the question and numbered evidence records in the message. The model replies only in the format the message names, calls no tool and writes no file.
- `agent_prompt` with `target: "harness"` serves `stu`. With no target it is refused.
- The old role is gone: launching the traceability app, the report items and the rule against summarizing the research. The Buzz and Claude Code builds, their platform files and both runtime files are removed. `buzz-agents/agents/stu/` and `nest/bin/stu` are left as they were.
