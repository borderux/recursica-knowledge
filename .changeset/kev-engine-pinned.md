---
"@recursica/knowledge": minor
---

CircleChat host kit: a Kev engine runs from a copy of the Kev code that root owns, at a pinned commit, with checked model files, and offline. Before, the engine ran `uv run` from a person's own checkout, which the person's account could change, nothing checked the model files, and the engine contacted Hugging Face at each start.

- **The `kev` block:** a Kev engine in a node's `services` names `kev.code` (repo and a full commit id), `kev.model` (`org/name@<commit>`) and `kev.weights` (the SHA-256 of each file of the engine's model and the base model), and `args` with `--port`. The config check refuses an engine with no `kev` block, a `dir` or a `command`, a revision that isn't a full commit id, or a SHA-256 that isn't 64 hex characters.
- **The copy:** `setup-node.sh` builds `/opt/recursica-kev/<commit>` once: `git clone`, the commit checked out, `uv sync --frozen --extra serve` with uv's own Python in the copy, then root takes the copy. The engine runs the copy's `venv/bin/python -m kev.serve`, never uv. A good copy is left alone, and a copy of an older commit stays in place.
- **The hashes:** before the engine's unit is installed, the setup checks each listed file in the Hugging Face cache, after downloading any missing file. A missing file or a wrong SHA-256 refuses the engine, and the setup exits nonzero after the other services. `node circlechat/kit/kev-engine.mjs check <site.json> <node>` runs the same check alone and changes nothing.
- **Offline:** each model must resolve from the cache with `HF_HUB_OFFLINE=1`, and the engine's unit always runs with `HF_HUB_OFFLINE=1`.
- **The update job** builds no copy and downloads no model. The job's run prints `Held for a person: ...` with the command to run by hand.

### Upgrading

The kit refuses a site.json whose Kev engine has no `kev` block, and a kit from before this change refuses a Kev engine with no `dir` and `command`. So copy the new site.json to each computer right after the update that carries this change, then on each computer with a Kev engine, as the owner:

1. `circlechat/setup-node.sh <computer>`: builds the copy, downloads any missing model file and checks every file. A running engine's restart waits for a person.
2. When the engine is idle: `KIT_RESTART_KEV=1 circlechat/setup-node.sh <computer>`.

The person's own checkout, such as `~/kev`, is no longer used. Remove the checkout by hand if nothing else needs the checkout.
