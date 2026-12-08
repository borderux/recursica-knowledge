---
"@recursica/knowledge": minor
---

CircleChat host kit: an update that waits for a quiet RecursicaChat now says what it waits on. Each post about the wait names up to three open items: the agent, the task it works on or else the chat, and how long the item has been open (`cluster/quiet.mjs` `openItems`). Only the cluster's own server is named: a sealed stack, a client, demo or trial stack, and any named server get counts only. The kit's own update posts once for each hold, not again for each newer commit on main, and its post when it installs says how long it waited. The knowledge MCP server's restart, which waited with only a log line, now posts once when it waits and once when it restarts.
