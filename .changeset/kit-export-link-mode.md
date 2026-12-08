---
"@recursica/knowledge": patch
---

Kit export: root's `/opt/recursica-kit/current` link is now always mode 755. The link took the umask of whoever ran the export, so an export run by hand under sudo from a shell with umask 077 made it 0700. macOS then let no other account read it, and every step not run as root, `setup-host.sh`'s own Node step included, failed with `EACCES` on `/opt/recursica-kit/current`. The export now sets the link's mode itself, as it already does for every file and folder. A test checks it under umask 077, and the macOS job runs that test.
