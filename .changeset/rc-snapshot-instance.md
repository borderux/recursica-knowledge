---
"@recursica/knowledge": patch
---

CircleChat host kit: `rc-snapshot-<inst>`, on a named RecursicaChat 2.0 server, uses its environment's own pause and saves.

- **A named server is an environment's.** Its programs hold at the environment's pause, `/opt/recursica-runs/<inst>/pause`, and write their marks in `/opt/recursica-runs/<inst>/`. `rc-snapshot-<inst>` takes that pause, or the Mac's `/opt/recursica-runs/pause`, which holds every program, and reads the marks in the environment's folder. A pause of another environment's never counts.
- **A named server's saves are its own:** a save's folder is directly in `/var/root/demo-saves/<inst>`.
- **A pause file with a second name, a hard link, pauses nothing,** on any server.
- **The cluster's own server is unchanged:** `/opt/recursica-runs/pause`, its marks there, and `/var/root/demo-saves`.

### Upgrading

Rerun the kit's RecursicaChat install for each named server, so its `rc-snapshot-<inst>` is rendered again. Nothing else changes.
