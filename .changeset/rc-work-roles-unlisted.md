---
"@recursica/knowledge": minor
---

CircleChat host kit: `recursicachat.work_roles.unlisted` in site.json lists roles that answer the questions they're on like any other but that RecursicaChat never shows on a task, such as a role every question lists. Each one is in `roles`, spelled the same way. `recursicachat/install.sh` writes them to the work-roles file as `unlisted`, which the server reads from fork 11ac2de on. Left out, every role shows, and the file reads as before.
