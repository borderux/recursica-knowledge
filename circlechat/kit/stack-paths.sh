#!/usr/bin/env bash
# The stack's folders on one computer, for the kit's shell scripts. Sourced, never run.
# kit/stack-paths.mjs holds the same rules for the node code.
#
#   - The stack's folder holds site.json, .env, model-keys.env, kit-out/ and gateway-state/:
#     ~/recursica-stack for the cluster's own stack, and ~/tenants/<name>/stack for a client or demo
#     stack.
#   - The agents' workspace holds the app's checkout and the agents' files: ~/recursica-workspace,
#     and ~/tenants/<name>/workspace for a client or demo stack.
#
# CircleChat 1.x named the folders ~/circlechat, ~/tenants/<name>/circlechat and
# ~/circlechat-workspace. A computer keeps the old names until a person runs
# circlechat/migrate-off-1x.sh. So each folder is the new one when the new one exists, else the old
# one when the old one exists, else the new one.

# pick_dir <new folder> <old folder>
pick_dir() { if [ -d "$1" ] || [ ! -d "$2" ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
# stack_dir <home folder> [<tenant>]
stack_dir() {
  if [ -n "${2:-}" ]; then pick_dir "$1/tenants/$2/stack" "$1/tenants/$2/circlechat"
  else pick_dir "$1/recursica-stack" "$1/circlechat"; fi
}
# workspace_dir <home folder> [<tenant>]
workspace_dir() {
  if [ -n "${2:-}" ]; then printf '%s' "$1/tenants/$2/workspace"
  else pick_dir "$1/recursica-workspace" "$1/circlechat-workspace"; fi
}

# The cluster's own site.json may sit outside the owner's stack folder: SITE_FILE, such as
# /opt/cluster-environment/site.json (the harness's environment.sh site cluster). kit/stack-paths.mjs
# siteFileSetting holds the same rules.
#
# site_file_setting: SITE_FILE from the environment when set there (root's jobs read
# /etc/agent-cluster.conf into theirs), else from /etc/agent-cluster.conf itself, only when that file
# is root's own: a plain file, never a link, with no write for group or others. Prints nothing when
# neither sets it, and every reader then reads the stack folder's site.json, as before the setting.
# CLUSTER_CONF and CLUSTER_CONF_ROOT_UID move the file and its owner, for the tests.
site_file_setting() {
  local conf="${CLUSTER_CONF:-/etc/agent-cluster.conf}" v=""
  if [ -n "${SITE_FILE:-}" ]; then v="$SITE_FILE"
  elif [ -f "$conf" ] && [ ! -L "$conf" ] && [ -n "$(find "$conf" -maxdepth 0 -user "${CLUSTER_CONF_ROOT_UID:-0}" ! -perm -g+w ! -perm -o+w 2>/dev/null)" ]; then
    v="$(sed -n 's/^SITE_FILE=//p' "$conf" 2>/dev/null | tail -1)"
  fi
  if [[ "$v" =~ ^(/[A-Za-z0-9_][A-Za-z0-9._-]*)+$ ]]; then printf '%s' "$v"; fi
}
# cluster_site_file <home folder>: the cluster's own site.json, SITE_FILE when set, else the one in
# the owner's stack folder.
cluster_site_file() {
  local f
  f="$(site_file_setting)"
  if [ -n "$f" ]; then printf '%s' "$f"; else printf '%s' "$(stack_dir "$1")/site.json"; fi
}
# stack_site_file <stack folder>: that stack's site.json: a client or demo stack's own
# (~/tenants/<name>/stack), or the cluster's own (SITE_FILE when set) for the cluster's stack folder.
stack_site_file() {
  local f=""
  case "$1" in */tenants/*/*) ;; *) f="$(site_file_setting)" ;; esac
  if [ -n "$f" ]; then printf '%s' "$f"; else printf '%s' "${1%/}/site.json"; fi
}

