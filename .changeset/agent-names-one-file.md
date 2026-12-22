---
"@recursica/knowledge": minor
---

Every agent and helper has a permanent ID from its job, and a Name that is only a label. The new file `agents/names.json` holds each ID, old ID, Name and job, and `agents/NAMES.md` is built from it. The knowledge server's new `agent_names` tool returns the file with its commit. Every prompt, document and code comment says the job, not the name. Folders, served prompts and installs keep their old IDs for now.
