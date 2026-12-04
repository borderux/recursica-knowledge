# shellcheck shell=bash
# The names of the stack's own RecursicaChat 2.0 server, for the scripts that set up agents and
# programs on it: rc-sync.sh, rc-service.sh, rc-session.sh and rc-check-agent.sh source this file.
# A second server on the same Mac, named by recursicachat.instance in its stack's site.json, has
# names of its own (kit/render.mjs rcInstance). Without an instance, each name is the first server's.
#
#   rc_server_names <text>
#     reads what `rc-sync.mjs server <site.json>` printed (kit/rc-sync.mjs serverSettings), and sets
#     RC_NAME (the instance, empty for the first server), RC_HOME and RC_SOCK (the server account's
#     home and its Colima VM's Docker socket), RC_SITE_URL (the server's address), and
#     RC_KNOWLEDGE_KEY and RC_KNOWLEDGE_RECORD (the knowledge MCP server's key for RecursicaChat, and
#     the record of what the sync registered on this server), and RC_ACCOUNT (the server's account,
#     which runs Docker's command on the server's VM).
#   rc_named_needs_root <script> <the command to run instead>
#     a named server may belong to a stack whose data the owner's account must never read. Each
#     answer of the server's CLI lands in the script's own shell, so for a named server the script
#     runs as root only, and reads site.json and the kit's files as OWNER. Exits 2 otherwise.
#     RC_ROOT_UID is for the tests: the uid that counts as root (0).
#   rc_reader <the kit's circlechat folder>
#     as root, sets as_owner, which reads site.json and runs the kit's own steps. With OWNER set, that
#     account, as before. With OWNER unset, root itself, and only when no other account can change
#     what root reads: SITE, a plain file of root's that no group or other account can write, in a
#     folder of root's that no group or other account can write; KIT_NODE likewise; and every file and
#     folder in the kit's circlechat folder, such as root's verified copy of the kit. That is a named
#     server's stack whose site.json root wrote, which the owner's account never reads. Exits 2
#     otherwise, saying which path another account can change.
#   rc_gateway_state
#     the gateway's state folder, GW_STATE, for the agents' and programs' gateway keys. A caller's
#     GW_STATE always wins, and so does CC_DIR's gateway-state. For the first server, GW_STATE is
#     then $CC_DIR/gateway-state, as before. For a named server, it is the gateway-state folder
#     beside its site.json, never the first stack's. Needs GW_STATE_GIVEN and CC_DIR_GIVEN, the
#     caller's own GW_STATE and CC_DIR, and SITE.

rc_server_names() {
  RC_NAME="" RC_HOME="" RC_SOCK="" RC_SITE_URL="" RC_KNOWLEDGE_KEY="" RC_KNOWLEDGE_RECORD="" RC_ACCOUNT=""
  { IFS= read -r RC_NAME || true; IFS= read -r RC_HOME || true; IFS= read -r RC_SOCK || true
    IFS= read -r RC_SITE_URL || true; IFS= read -r RC_KNOWLEDGE_KEY || true; IFS= read -r RC_KNOWLEDGE_RECORD || true
    IFS= read -r RC_ACCOUNT || true; } <<<"$1"
  [ -n "$RC_HOME" ] && [ -n "$RC_SOCK" ] && [ -n "$RC_SITE_URL" ] && [ -n "$RC_KNOWLEDGE_KEY" ] && [ -n "$RC_KNOWLEDGE_RECORD" ] && [ -n "$RC_ACCOUNT" ] ||
    { echo "The kit printed no names for the RecursicaChat 2.0 server (rc-sync.mjs server)."; exit 2; }
}

rc_named_needs_root() {
  [ -n "$RC_NAME" ] || return 0
  [ "$(id -u)" = "${RC_ROOT_UID:-0}" ] && return 0
  echo "$1: the RecursicaChat 2.0 server named $RC_NAME keeps a stack's data that the owner's account never reads, so this runs as root only. Run: $2"
  exit 2
}

rc_gateway_state() {
  [ -n "$RC_NAME" ] || return 0
  [ -z "$GW_STATE_GIVEN" ] && [ -z "$CC_DIR_GIVEN" ] || return 0
  # shellcheck disable=SC2034 # the script that sources this file reads it
  GW_STATE="$(dirname "$SITE")/gateway-state"
}

# True when no account but root can change the path: root's, and no write for the group or others.
rc_roots_alone() {
  [ -e "$1" ] && [ ! -L "$1" ] && [ -n "$(find "$1" -maxdepth 0 -user 0 ! -perm -g+w ! -perm -o+w 2>/dev/null)" ]
}

# cluster_conf_owner, for rc_reader: from this file's own folder, whatever folder the caller names.
# shellcheck source=circlechat/kit/cluster-owner.sh
. "$(dirname "${BASH_SOURCE[0]}")/cluster-owner.sh"

rc_reader() {
  local kit="$1" p bad
  if [ -n "${OWNER:-}" ]; then
    [ "$OWNER" != root ] || { echo "As root, set OWNER to the account that owns the stacks, or leave it unset for a stack whose files are root's alone."; exit 2; }
    # The cluster's owner, when /etc/agent-cluster.conf names one: root reads site.json as no other account.
    local from
    from="$(cluster_conf_owner)" || exit 2
    [ -z "$from" ] || [ "$OWNER" = "$from" ] || { echo "As root, OWNER must be the cluster's owner, $from ($CLUSTER_CONF), not $OWNER."; exit 2; }
    as_owner() { sudo -u "$OWNER" -H "$@"; }
    return 0
  fi
  for p in "$SITE" "$(dirname "$SITE")" "$KIT_NODE"; do
    rc_roots_alone "$p" || { echo "As root, set OWNER to the account that owns the stacks. Without OWNER, root reads site.json and runs the kit itself, only when no other account can change them, and another account can change $p."; exit 2; }
  done
  bad="$(find "$kit" ! -type l \( ! -user 0 -o -perm -g+w -o -perm -o+w \) -print 2>/dev/null | head -1)" || bad="$kit"
  [ -z "$bad" ] && [ -d "$kit" ] || { echo "As root, set OWNER to the account that owns the stacks. Without OWNER, root runs the kit itself, only a copy no other account can change, and another account can change ${bad:-$kit}."; exit 2; }
  as_owner() { "$@"; }
}
