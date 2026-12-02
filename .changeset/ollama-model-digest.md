---
"@recursica/knowledge": patch
---

A model on an Ollama server can pin its weights in site.json with `"digest": "sha256:<64 hex digits>"`. The config check refuses a digest of another shape or on another kind of server. Before the gateway starts, `setup-host.sh` runs `kit/ollama-digests.mjs`, which asks each Ollama server with a pinned model for its models and stops the setup, with the gateway unchanged, when a pinned model is missing, has another digest, or its server doesn't answer. A site.json with no pin checks nothing. The kit never pulls or deletes a model for the pin.
