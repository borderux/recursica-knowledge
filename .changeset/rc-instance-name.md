---
"@recursica/knowledge": minor
---

CircleChat host kit: a second RecursicaChat 2.0 server can run on the same Mac. Set `recursicachat.instance` in its stack's site.json, with `backups: false` and its own `url` and `gateway_listener_port`. Each of its folders, its keys, its account, its launchd jobs, its Colima profile and its `rc-deploy` and `rc-clear` commands then carries the instance's name, so it shares none of them with the first server. A named server runs no backup jobs. A client or demo stack may have a server, and `site.gateway_local_port`, only if it names its server this way. Without `instance`, every file renders as before, and each server works as before.
