---
"@recursica/knowledge": minor
---

CircleChat host kit: on a Mac control computer, the kit's Ollama server runs its own pinned release, owned by root, as its own hidden account, `_recursicaollama`, never Homebrew's Ollama as the owner. The first setup moves the owner's models into the account's folder with one rename, after the server stops. A Homebrew upgrade of Ollama no longer restarts the server.
