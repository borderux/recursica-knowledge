---
"@recursica/knowledge": minor
---

Stu on RecursicaChat 2.0 (version 1.1.0), set up like the other agents there. His harness still answers every message to him, and the harness prompt is unchanged.

- His RecursicaChat instructions are `portable/recursicachat/agents/stu/INSTRUCTIONS.md`, built from `SKILL.md` and the new `platform/recursicachat.md`: the three messages people send (`@stu <question>`, `@stu <record id>` and `@stu` alone), the steps code takes, then his method word for word. `circlechat/rc-sync.sh` sets them on the server, where the agent's page shows them.
- `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox and three starters. The model and the monthly budget are the stack's, `agents.stu.recursicachat` in site.json, so the sync gives him his own provider, `gw-stu`, with his own gateway key.
- `PORTING.md` describes him on RecursicaChat. A test checks the built instructions and the runtime file.
