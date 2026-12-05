#!/bin/bash
# Install the secrets helper on one computer, for the GitHub runner that deploys secrets.
#
#   ./circlechat/deploy/install-secrets-helper.sh <runner user>
#
# Copies apply-secrets.sh to /usr/local/bin/agent-stacks-apply, owned by root so the runner cannot
# change the copy. Lets <runner user> run that one command through sudo, with no password and
# nothing else. Writes /etc/agent-stacks.conf: the account that owns the stacks (the user running
# this script), the runner's account, the kit's folder, and the node binary. Safe to rerun after the
# kit changes. The hourly update job replaces the copy with apply-secrets.sh at the kit checkout's
# commit, once GitHub verifies the commit (cluster/root-copies.mjs). As root, the script keeps the
# owner and the node binary from the first run.
#
# On a Mac, a person runs it as root from any admin's account instead, with one password:
#   sudo /opt/recursica-kit/current/circlechat/deploy/install-secrets-helper.sh <runner user>
# The owner is then the cluster's owner, and the kit the owner's checkout, both from
# /etc/agent-cluster.conf (kit/setup-as.sh). A helper installed before must name the same owner.
set -euo pipefail
RUNNER="${1:?usage: install-secrets-helper.sh <runner user>}"
# Started by root on a Mac, the system's folders only, before the first command: sudo keeps the
# admin's PATH, which can hold folders the owner can change, such as Homebrew's (kit/setup-as.sh).
[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$(cd "$HERE/../.." && pwd)"
CONF="${AGENT_STACKS_CONF:-/etc/agent-stacks.conf}"
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/../kit/lib.sh"
# The owner, or, started by root on a Mac, the cluster's owner (kit/setup-as.sh).
setup_as deploy/install-secrets-helper.sh "$KIT" "$@"
KIT="$KIT_CHECKOUT"
# shellcheck disable=SC1090
if [ -n "$KIT_ROOT_STARTED" ]; then
  if [ -f "$CONF" ]; then
    was="$(. "$CONF"; echo "$OWNER")"
    [ "$was" = "$OWNER" ] || { echo "$CONF names the owner $was, and the cluster's owner is $OWNER ($CLUSTER_CONF). Check both files."; exit 1; }
    NODE_BIN="$(. "$CONF"; echo "$NODE_BIN")"
  fi
elif [ "$OWNER" = root ]; then
  [ -f "$CONF" ] || { echo "Run this as the account that owns the stacks, not as root."; exit 1; }
  OWNER="$(. "$CONF"; echo "$OWNER")"; OWNER_HOME="$(. "$CONF"; echo "$OWNER_HOME")"; NODE_BIN="$(. "$CONF"; echo "$NODE_BIN")"
fi
# Root runs agent-stacks-apply, which runs this kit. The kit must sit outside the agents' workspace.
bash "$HERE/../kit/check-kit.sh" "$KIT" "$OWNER" "$OWNER_HOME" || exit 1
[ "$RUNNER" != "$OWNER" ] || { echo "Give the runner its own account, separate from $OWNER."; exit 1; }
id "$RUNNER" >/dev/null 2>&1 || { echo "No account named $RUNNER. Create the runner's account first."; exit 1; }
# Root runs NODE_BIN in the helper: a Node only root can change (kit/lib.sh root_node), never
# Homebrew's, which belongs to the account that installed Homebrew. A rerun replaces an earlier one
# that fails the rule.
if [ -z "${NODE_BIN:-}" ] || ! root_only_path "$NODE_BIN"; then NODE_BIN="$(root_node)" || exit 1; fi

as_root install -m 755 -o root "$HERE/apply-secrets.sh" /usr/local/bin/agent-stacks-apply
printf 'OWNER=%q\nOWNER_HOME=%q\nRUNNER=%q\nKIT=%q\nNODE_BIN=%q\n' "$OWNER" "$OWNER_HOME" "$RUNNER" "$KIT" "$NODE_BIN" \
  | as_root tee "$CONF" >/dev/null
as_root chmod 644 "$CONF"
printf '%s ALL=(root) NOPASSWD: /usr/local/bin/agent-stacks-apply\n' "$RUNNER" \
  | as_root tee /etc/sudoers.d/agent-stacks >/dev/null
as_root chmod 440 /etc/sudoers.d/agent-stacks
as_root visudo -cf /etc/sudoers.d/agent-stacks >/dev/null
echo "Installed /usr/local/bin/agent-stacks-apply. $RUNNER can run it through sudo, and nothing else."
echo "The helper runs the kit in $KIT. Rerun this script after the kit changes."
