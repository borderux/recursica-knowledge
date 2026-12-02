---
"@recursica/knowledge": minor
---

CircleChat host kit: a sealed stack's model gateway runs under an account of its own, in a Colima VM of its own, with every file of it in `/opt/gateway-<tenant>`. `gateway/install-sealed.sh` installs it, and `gateway/check.sh` checks it. The router starts with `node router.mjs` alone and needs no network, its port is on 127.0.0.1 only, and the owner's account can't read its keys, settings or logs. `setup-host.sh` starts no gateway for a sealed stack. A sealed stack sets `site.gateway_local_port`.
