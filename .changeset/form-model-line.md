---
"@recursica/knowledge": patch
---

CircleChat host kit: for an agent not yet on a named RecursicaChat server, the Add an agent form's lines no longer ask for the agent's gateway model, which the form can't offer: the provider `gw-<handle>` doesn't exist until the next sync makes it. The admin takes the first model the form offers and adds no provider, and the sync sets the model. The lines also say that a `gw-<handle>` added in the app stops the sync for that agent until it's removed, since the server's CLI changes only a provider it made.
