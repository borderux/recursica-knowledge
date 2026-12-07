---
"@recursica/knowledge": minor
---

CircleChat host kit: `sudo rc-snapshot save|restore <dir> <program>...` saves the RecursicaChat 2.0 server's work and the listed programs' state, and puts a save back, so a demo starts from the same point each time.

- **A save holds what `rc-clear` copies aside,** and more. It holds the database, the stored files, each agent's Watch view and working folder, and each Hermes agent's history. It also holds each listed program's `state` folder and `kev_labels` folder. The save goes into `<dir>/rc`, where `<dir>` is a folder directly in `/var/root/demo-saves`, root's own, mode 700. `manifest.txt` comes last, with each file's SHA-256 and size.
- **Both commands need a pause.** `/opt/recursica-runs/pause` must belong to root. Each listed program must have written `/opt/recursica-runs/<name>.paused`, with the process ID of a process that runs. So `rc-snapshot` never stops a listed program in the middle of a step. Without the pause, both commands refuse and change nothing.
- **A restore checks the save against its manifest first.** It then copies the current state to `/var/root/rc-work-<time>/`, as `rc-clear` does, and puts the save in place, each part written by the account that owns it. A restore that fails after its stop starts nothing and exits with 3, and the same restore can run again.
- **`rc-clear` refuses while `rc-snapshot` runs,** and `rc-snapshot` refuses while `rc-deploy` or `rc-clear` runs.
- **Each program's entry in the rendered scripts gains a fifth field, its Kev label folder.** `rc-clear` reads the first four fields, as before.
- **`rc-clear.mjs tables <database>`** refuses only a database that has a table `rc-clear` does not list. A trigger that points at a chat is no reason to refuse a save.

### Upgrading

Rerun `sudo circlechat/recursicachat/install.sh` from root's kit checkout. Nothing else changes.
