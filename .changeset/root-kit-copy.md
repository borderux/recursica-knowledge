---
"@recursica/knowledge": minor
---

CircleChat host kit: root's services run from root's own copy of the kit, never from the owner's checkout. The update job copies the checkout's commit to `/opt/recursica-kit/<commit>` once GitHub shows the commit as verified on main, with every file checked against git's ids, and switches `/opt/recursica-kit/current` in one step. The cluster agent, the update job, the Slack app, the GitHub token service, `rc-sync` and `rc-session` start through `cluster/kit-run.sh`. Root runs a Node only root can change, never Homebrew's, and root's PATH puts the folders only root can change first. Root no longer runs `docker`, `rclone` or the checkout's `check-kit.sh` and `updates.sh` as root. `install-cluster.sh` now stops for a kit repo off GitHub.
