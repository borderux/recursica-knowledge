---
"@recursica/knowledge": minor
---

CircleChat host kit: `setup-host.sh` restarts nothing while a service's model run is live. Every mode of the setup restarts the gateway at least, and a restart cuts a long model run short.

- **A marker for each live run.** A program that runs models writes `/opt/recursica-runs/<service>.live` while a run is live, with the service, the process id, the start time, what the run does and the computer. A marker whose process no longer runs is stale, and is ignored. A missing folder means no live run.
- **One check, `kit/live-runs.mjs`, with `live_runs_check` in `kit/lib.sh`.** The setup runs the check before the setup changes anything. The setup prints each live run, with the service, what the run does and when the run started, and the override, then stops.
- **`knowledge-mcp.sh` and `rc-sync.sh` run the same check,** because each one can restart a service when run alone. `rc-sync.sh --check` changes nothing, so the check skips it.
- **The check fails closed.** A folder the account can't read stops the setup, and so does a `.live` file that isn't a marker.
- **`RECURSICA_IGNORE_LIVE_RUNS=1` restarts anyway.** The setup lists the live runs and goes on.
- `RECURSICA_RUNS_DIR` names another folder for the markers. The tests use it.
