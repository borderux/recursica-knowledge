---
"@recursica/knowledge": patch
---

CircleChat host kit: save and reset are for a demo environment's own RecursicaChat 2.0 server only. `rc-snapshot-<inst>` uses that environment's own pause and saves, and the kit refuses `rc-snapshot` on RC, the cluster's own server.

- **Only a demo environment's server gets `rc-snapshot`.** That server is a named server, `recursicachat.instance`, of a stack whose `site.kind` is `demo`. The install renders, installs and links `rc-snapshot-<inst>` for that server alone.
- **RC never gets `rc-snapshot`, because the team works there.** A restore would wipe the team's work. On RC, and on any server that is no demo environment's, the install removes a copy of `rc-snapshot.sh` and its link from an earlier kit.
- **The script refuses RC as well, and changes nothing.** It refuses a server with no instance, and a script filled with RC's folder, job or port, whatever instance it is told. The message names the command to use, `sudo rc-snapshot-<env>`.
- **The script refuses a server whose stack's kind is not `demo`.** The render writes the stack's kind into the script.
- **The environment's programs hold at its own pause,** `/opt/recursica-runs/<inst>/pause`, and write their marks in `/opt/recursica-runs/<inst>/`. `rc-snapshot-<inst>` takes that pause, or the Mac's `/opt/recursica-runs/pause`, which holds every program, and reads the marks in the environment's folder. A pause of another environment's never counts.
- **The environment's saves are its own:** a save's folder is directly in `/var/root/demo-saves/<inst>`.
- **A pause file with a second name, a hard link, pauses nothing.**

### Upgrading

Rerun the kit's RecursicaChat install for each server. A demo environment's server gets `rc-snapshot-<inst>`. Any other server loses a copy an earlier kit installed.
