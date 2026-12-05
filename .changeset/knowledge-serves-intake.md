---
"@recursica/knowledge": patch
---

The knowledge MCP server's `agent_prompt` tool serves `intake`, the prompt a harness uses to decide an agent's next step from one chat message. The harness gives the agent's menu of actions, the recent messages and the new message. The prompt replies with one JSON object: do one action from the menu, answer in the chat, or ask one question back. The prompt never invents a detail value and never promises work that is not on the menu. `intake` is built for the claude-code target only and is not installed by `agents:install`.
