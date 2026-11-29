---
"@recursica/knowledge": minor
---

Alan on RecursicaChat 2.0 (version 0.3.0). There code runs each of his runs, and he proposes small changes to the skills' pre-flight checklists from what Barb's reviews show. A person reviews each pull request on GitHub and merges it. Alan never merges.

- His RecursicaChat instructions are `portable/recursicachat/agents/alan/INSTRUCTIONS.md`, built from the new `agents/alan/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who he is, a run's five parts (gather, classify, draft, publish and report), the kinds of case, the checks each draft passes, and the three messages people send (`@alan signals`, `@alan status` and `@alan stop`). They also say how to answer any other message, and that a chat reply's one tool is propose_plan, for posting a plan.
- A draft changes one checklist item: a rewording, or a move into the checklist's last sub-list, "Confirmed with the user, not in the code". Each pull request comes from an `alan/` branch, and carries counts and knowledge commits only.
- `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, three starters, and the routes his runs ask for by role, `judge` and `reasoning`. The model is the stack's route, in `agents.alan.recursicachat` in site.json.
- `PORTING.md` describes him on RecursicaChat. A test checks the built instructions.
- His Buzz prompt, his Claude Code and opencode agents and his CircleChat persona are unchanged.
