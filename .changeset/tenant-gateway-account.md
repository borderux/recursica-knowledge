---
"@recursica/knowledge": minor
---

CircleChat host kit: a client or demo stack that sets `site.gateway_local_port` runs its model gateway under an account of its own, in a Colima VM of its own, as a sealed stack does. `gateway/install-tenant.sh` installs it, with the same names and folders, and `gateway/install-sealed.sh` now runs `install-tenant.sh` for a sealed stack only. Such a stack may reach Kev: the gateway gets Kev-engine's key from the cluster's `.env`, and a program's `kev_labels` stay in the stack, with no `data.repo`. The gateway holds no cloud key, and its spend log keeps only the count and timing fields. `setup-host.sh` starts no gateway for such a stack, and names `install-tenant.sh`.
