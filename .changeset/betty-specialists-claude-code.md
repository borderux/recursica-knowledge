---
"@recursica/knowledge": minor
---

Betty 0.9.0: Betty's twelve specialists now run in Claude Code. Each specialist, such as `betty-frame`, is built to `portable/claude-code/agents/` and holds only the Read tool. After the user agrees to the brief, Betty dispatches the specialists with Task, from `betty-objects` to `betty-mock-data`, to make the design plan. A specialist's method can say the Designer approves a part, such as the frame. Betty then confirms the part with the user in the session. `npm run agents:install` installs the twelve specialists with Betty. The harness prompts are unchanged.
