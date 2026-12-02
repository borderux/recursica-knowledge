---
"@recursica/knowledge": minor
---

Cluster kit: `circlechat/cluster/sealed-check.mjs` checks the walls of a stack that runs under its own accounts. Root runs it with a check file, `/etc/agent-cluster/sealed-check.conf` by default, which must be root's alone. It checks that no outsider account can open a sealed folder, that no file of the other stacks names a sealed account, that the sealed gateway keeps counts only and has no cloud model, key or Kev, that LiteLLM keeps no message logs, that pf keeps each listed port to its account and only that account listens, that RecursicaChat allows only Google sign-in for the domain with passwords off, and that Forgejo shows nothing without signing in and has no password form. It prints PASS or FAIL per check and for the whole, and never prints what a file holds. It imports only node's own modules. A new step in the macOS job runs it as root against real accounts, folders, pf and listeners.
