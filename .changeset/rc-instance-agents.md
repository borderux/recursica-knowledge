---
"@recursica/knowledge": minor
---

CircleChat host kit: the agent sync, the services, the sessions and the agent check work for a second RecursicaChat 2.0 server on the same Mac. Run each with `SITE` set to the stack's site.json. For a server named by `recursicachat.instance`, each script runs as root only, uses the server's own folders, Docker socket, address and knowledge record, and writes gateway keys to the stack's own gateway state (`GW_STATE`, else `$CC_DIR/gateway-state`, else the folder beside its site.json). Without `instance`, each script works as before.
