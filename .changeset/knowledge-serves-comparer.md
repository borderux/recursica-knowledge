---
"@recursica/knowledge": patch
---

The knowledge MCP server's `agent_prompt` tool serves `comparer`, the read-only subagent Edie dispatches after each rewrite. A harness can check each drafted skill change with the comparer before proposing the change. The comparer reads only two versions of one knowledge file and touches no client data. Every agent outside `barb`, `betty`, `checker`, `comparer` and `feisty` is still refused, Edie included.
