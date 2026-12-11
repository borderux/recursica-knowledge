---
"@recursica/knowledge": minor
---

Stu on RecursicaChat 2.0 (version 1.1.0), set up like the other agents there. His harness still answers every message to him, and the harness prompt is unchanged.

- His RecursicaChat instructions are `portable/recursicachat/agents/stu/INSTRUCTIONS.md`, built from `SKILL.md` and the new `platform/recursicachat.md`: the three messages people send (`@stu <question>`, `@stu <record id>` and `@stu` alone), the steps code takes, then his method word for word.
- `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox and three starters. The deployment chooses the model and the monthly budget.
- `PORTING.md` describes him on RecursicaChat. A test checks the built instructions and the runtime file.
