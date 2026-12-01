---
"@recursica/knowledge": patch
---

Porter 0.1.3: porter-adapter clones the adapter agent instructions' repository over HTTPS, and a session dispatches one porter-adapter at a time.

- porter-adapter's instructions source gives `https://github.com/borderux/recursica.git`, not an SSH address. A port job or a harness has no SSH key.
- Porter's session dispatch said both "in one message, so the three run at the same time" and "one at a time". It now says one at a time, each porter-adapter with only its own reference package and the target's HTTPS clone URL, each cloning into an empty folder. Three adapter builds at once ran a laptop out of memory.
- Porter's description no longer says "in parallel". The CircleChat build is unchanged: each port is a capped job on a job runner.
