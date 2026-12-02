---
"@recursica/knowledge": minor
---

CircleChat host kit: `rc-deploy` never builds as the person who ran sudo. Each RecursicaChat 2.0 server has a build account, `_recursicachat_build` or `_recursicachat_<instance>_build`, which `recursicachat/install.sh` makes once: hidden, with no shell, no password, and no `admin`, `staff`, `wheel` or `docker` group. The account builds in its own home, `/opt/recursicachat-build` or `/opt/recursicachat-<instance>-build`, mode 700, with its own npm cache there, from the fork commit it was given, with root's Node. Root then unpacks the build, makes it root's and read-only, and checks it file by file.

Every build step runs as the build account with a clean environment, behind a guard that stops the deploy when a step runs as any other account. Before root takes a build, every file in the build folder must be the build account's, and the build's `REVISION` must name the build account. rc-deploy refuses to build when the account is missing, is in one of those groups, or its home isn't its own at mode 700, and when the Node it builds with isn't root's alone. `build` is no longer a valid `recursicachat.instance`.

Run `recursicachat/install.sh` before the next `rc-deploy`, so the build account exists.
