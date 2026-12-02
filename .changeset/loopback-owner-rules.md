---
"@recursica/knowledge": minor
---

CircleChat host kit: on a Mac, pf filters loopback inside the `agentguard` anchor instead of skipping it. A root-owned file in `/etc/agent-cluster/loopback.d` can keep a port to one account, so another account can't pose as the service, and can keep an account's traffic to loopback. Every other loopback packet passes with no state, so open connections survive a load. `install-cluster.sh` removes `set skip on lo0` from `/etc/pf.conf` and loads the anchor before the main rules.
