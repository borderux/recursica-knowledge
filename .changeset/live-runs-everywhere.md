---
"@recursica/knowledge": patch
---

CircleChat host kit: `setup-node.sh`, `install-cluster.sh` and the release upgrade restart nothing while a service's model run is live, the same as `setup-host.sh`.

- **`setup-node.sh` and `cluster/install-cluster.sh` run `live_runs_check`** before the first change. Each script prints each live run and the override, `RECURSICA_IGNORE_LIVE_RUNS=1`, then stops.
- **The release upgrade checks first, as root (`cluster/root-steps.mjs`).** A live run skips the upgrade, so the upgrade never marks the release as failed. The hourly job tries again the next hour. A press of "Upgrade now" posts the live runs in the stack's channel.
- **With the override, the root process passes the setting on to the setup,** with `RECURSICA_RUNS_DIR`.
- **Each computer checks only the computer's own markers.** A run that uses a helper computer's Ollama or Kev engine needs a marker on the helper too.
- `kit/live-runs.mjs` adds `checkLiveRuns`, the check for a script in Node.
