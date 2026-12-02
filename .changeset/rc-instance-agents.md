---
"@recursica/knowledge": minor
---

CircleChat host kit: the agent sync, the services, the sessions and the agent check work for a second RecursicaChat 2.0 server on the same Mac. Run each with `SITE` set to the stack's site.json. For a server named by `recursicachat.instance`, each script runs as root only, uses the server's own folders, Docker socket and address, and writes gateway keys to the stack's own gateway state (`GW_STATE`, else `$CC_DIR/gateway-state`, else the folder beside its site.json). `recursicachat/install.sh` reads the gateway listener's key from `GW_STATE` too, `$CC_DIR/gateway-state` by default. The kit adds no agent to a named server and signs in to it as no one: for an agent not on the server, the sync prints what an admin enters on the server's Add an agent form and skips the agent, and it prints the knowledge MCP server's setup as steps for an admin. Sessions there are for member accounts only. Without `instance`, each script works as before.
