---
"@recursica/knowledge": minor
---

CircleChat host kit: `recursicachat.agent_direct_messages: false` in site.json turns direct messages to agents off on the stack's RecursicaChat 2.0 server. `run.sh` passes it as `CIRCLECHAT_AGENT_DIRECT_MESSAGES=off`, so people talk to an agent in a channel with it. Left out or `true`, nothing changes, and a server too old to know the setting ignores it. Any other value stops the config check and the render.
