---
"@recursica/knowledge": minor
---

RecursicaChat 2.0 kit: `rc-deploy --from <another server's app>/REVISION` builds the commit another server runs instead of the branch's latest, so a second server runs exactly the first one's version. The commit must be on the running app's branch and repository. A server with no app yet gets its first one this way, started with `/healthz` checked alone; a failed first app is stopped and kept as `app.bad`.
