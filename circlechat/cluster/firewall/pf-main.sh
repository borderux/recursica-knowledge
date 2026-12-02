#!/usr/bin/env bash
# Print macOS's main pf rules (/etc/pf.conf, on stdin) with the "agentguard" anchor last, where
# install-cluster.sh loads pf-base.conf or pf-lockdown.conf. pf filters loopback (lo0) inside the
# anchor, so the main rules carry no "set skip on lo0": a line an earlier install added is removed.
# pf takes an option, such as "set skip", only in the main rules, never inside an anchor.
#
#   pf-main.sh < /etc/pf.conf > new-pf.conf
set -euo pipefail
rules="$(grep -vx 'set skip on lo0' || true)"
printf '%s\n' "$rules"
grep -qx 'anchor "agentguard"' <<<"$rules" || echo 'anchor "agentguard"'
