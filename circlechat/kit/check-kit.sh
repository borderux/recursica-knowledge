#!/usr/bin/env bash
# Check the kit checkout that the update job reads git in, and that an installer copies into a
# command root runs. Root's services run from root's own copy of the checkout's commit
# (cluster/kit-export.mjs), never from the checkout. Every script that runs as root, and every
# installer of such a script, runs this check first.
#
#   check-kit.sh <kit folder> [<owner account>] [<owner's home folder>]
#
# The check refuses the kit checkout in three cases:
#   - The checkout sits inside an agents' workspace, which every agent container mounts and can
#     change: $WS, ~/recursica-workspace, ~/circlechat-workspace (CircleChat 1.x's old name), or
#     ~/tenants/<stack>/workspace.
#   - The group or other accounts can change a file or folder in the checkout, or a folder above
#     the checkout. A root-owned folder with the sticky bit, such as /tmp, passes: other accounts
#     can add files there, but cannot rename or delete the owner's folder.
#   - An account other than the owner owns a file or folder in the checkout. A folder above the
#     checkout belongs to the owner or to root.
# The owner is the account that owns the stacks. Without one, the owner of the home folder is used.
# Use a checkout outside the workspace, such as ~/recursica-knowledge.
#
# Root's own copy of the kit, /opt/recursica-kit/<commit> or a folder in it (cluster/kit-export.mjs),
# is checked as root's, not the owner's: a script that root runs from KIT_RUN, such as the installers
# a sealed stack's setup runs, passes it. The copy passes when its .kit-export.json names its commit,
# root owns every file and folder in it and each folder above it, and neither the group nor other
# accounts can change one (a root-owned folder above it with the sticky bit, such as /tmp, passes).
# The owner's account owning anything there fails it. A checkout keeps the rules above.
# KIT_EXPORT_ROOT names another folder for the copies, for the tests alone.
set -euo pipefail
KIT_IN="${1:?usage: check-kit.sh <kit folder> [<owner account>] [<owner home folder>]}"
OWNER_HOME="${3:-${OWNER_HOME:-$HOME}}"
OWNER="${2:-$(ls -ld "$OWNER_HOME" | awk '{ print $3 }')}"
KIT="$(cd -P "$KIT_IN" && pwd -P)" || { echo "No kit checkout at $KIT_IN."; exit 1; }
fail() { echo "Refusing the kit checkout $KIT: $1 Use a checkout outside the agents' workspace that only $OWNER can change, such as $OWNER_HOME/recursica-knowledge."; exit 1; }

# Root's own copy of the kit: checked as root's, every file, folder and folder above it.
EXPORTS="$(cd -P "${KIT_EXPORT_ROOT:-/opt/recursica-kit}" 2>/dev/null && pwd -P)" || EXPORTS=""
if [ -n "$EXPORTS" ] && [[ "$KIT/" == "$EXPORTS"/?*/ ]]; then
  id="${KIT#"$EXPORTS"/}"; id="${id%%/*}"; COPY="$EXPORTS/$id"
  fail() { echo "Refusing root's copy of the kit $COPY: $1 Root's copy is root's alone, and only the update job or setup-host.sh writes it (cluster/kit-export.mjs): run setup-host.sh to write it again. Never give it to another account."; exit 1; }
  [[ "$id" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || fail "$id isn't a commit's folder."
  mark="$COPY/.kit-export.json"
  [ -f "$mark" ] && [ ! -L "$mark" ] && grep -Eq "\"commit\"[[:space:]]*:[[:space:]]*\"$id\"" "$mark" || fail "its .kit-export.json doesn't name the commit $id."
  f="$(find "$COPY" \( ! -user root -o \( ! -type l \( -perm -g+w -o -perm -o+w \) \) \) -print -quit 2>/dev/null || true)"
  [ -z "$f" ] || fail "$f belongs to $(ls -ld "$f" | awk '{ print $3 }') or can be changed by the group or other accounts."
  d="$(dirname "$COPY")"
  while :; do
    [ -n "$(find "$d" -maxdepth 0 -user root \( \( ! -perm -g+w ! -perm -o+w \) -o -perm -1000 \) -print)" ] || fail "$d, a folder above the copy, isn't root's alone."
    [ "$d" = / ] && break
    d="$(dirname "$d")"
  done
  exit 0
fi

# The agents' workspaces, as real paths: a link to a workspace counts as the workspace.
spaces=("$OWNER_HOME/recursica-workspace" "$OWNER_HOME/circlechat-workspace")
[ -n "${WS:-}" ] && spaces+=("$WS")
for d in "$OWNER_HOME"/tenants/*/workspace; do [ -e "$d" ] && spaces+=("$d"); done
for w in "${spaces[@]}"; do
  [ -d "$w" ] || continue
  w="$(cd -P "$w" && pwd -P)"
  case "$KIT/" in "$w/"*) fail "the checkout sits inside the agents' workspace $w." ;; esac
done

# find's -perm and -user work the same with GNU find (Linux) and BSD find (macOS).
f="$(find "$KIT" ! -type l \( -perm -g+w -o -perm -o+w \) -print -quit 2>/dev/null || true)"
[ -z "$f" ] || fail "the group or other accounts can change $f. Run: chmod -R go-w $KIT"
f="$(find "$KIT" ! -user "$OWNER" -print -quit 2>/dev/null || true)"
[ -z "$f" ] || fail "$f belongs to $(ls -ld "$f" | awk '{ print $3 }'), not $OWNER. Run: sudo chown -R $OWNER $KIT"
d="$(dirname "$KIT")"
while :; do
  [ -z "$(find "$d" -maxdepth 0 \( -perm -g+w -o -perm -o+w \) ! \( -perm -1000 -user root \) -print)" ] || fail "the group or other accounts can change $d, a folder above the checkout. Run: sudo chmod go-w $d"
  [ -n "$(find "$d" -maxdepth 0 \( -user "$OWNER" -o -user root \) -print)" ] || fail "$d, a folder above the checkout, belongs to neither $OWNER nor root. Run: sudo chown $OWNER $d"
  [ "$d" = / ] && break
  d="$(dirname "$d")"
done
