---
"@recursica/knowledge": patch
---

Stu's 0.1.2 Buzz agent, his traceability app and the app's launcher are removed. Since 1.0.0 Stu runs in a harness only and uses none of them.

- `buzz-agents/agents/stu/` is gone: the 0.1.2 Buzz prompt, its settings, its avatar and the app's source (server, web front end, start scripts and `stu.env.example`). `restore-agents.mjs` no longer opens a Stu draft.
- `nest/bin/stu` is gone, and `bootstrap-nest.mjs` no longer installs it or derives `STU_APP`.
- Dependabot no longer watches the app's web folder. The stale-checkout guard no longer names the app.
- The Buzz install guides no longer list Stu among the agents or mention `bin/stu`.
- Stu's `PORTING.md` says the files were removed. Stu's version is 1.1.1 for that wording.
