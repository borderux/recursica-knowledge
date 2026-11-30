---
"@recursica/knowledge": patch
---

CircleChat host kit: a service's `gateway.kev` may name a Mac control computer whose Kev-engine listens on `127.0.0.1` only. The gateway reaches it at `http://host.docker.internal:<kev.port>`, as LiteLLM reaches the Mac's Ollama. Kev's other callers keep the engine's own address. On any other computer, an engine on loopback is still refused.
