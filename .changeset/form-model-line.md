---
"@recursica/knowledge": patch
---

CircleChat host kit: on a named RecursicaChat server, `rc-sync.sh` makes an agent's own provider, `gw-<handle>`, with the agent's own gateway key, before it prints the Add an agent form's lines. The form lists only the server's providers, so without it an admin could pick only another agent's provider, or "Engine default", which runs on the server's first provider. The form's lines name the agent's own model, and say to pick no other and add no provider. The agent still gets no other setting until an admin adds it.
