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
#     the record of what the sync registered on this server).
#   rc_named_needs_root <script> <the command to run instead>
#     a named server may belong to a stack whose data the owner's account must never read. Each
#     answer of the server's CLI lands in the script's own shell, so for a named server the script
#     runs as root only, and reads site.json and the kit's files as OWNER. Exits 2 otherwise.
#     RC_ROOT_UID is for the tests: the uid that counts as root (0).
#   rc_gateway_state
#     the gateway's state folder, GW_STATE, for the agents' and programs' gateway keys. A caller's
#     GW_STATE always wins, and so does CC_DIR's gateway-state. For the first server, GW_STATE is
#     then $CC_DIR/gateway-state, as before. For a named server, it is the gateway-state folder
#     beside its site.json, never the first stack's. Needs GW_STATE_GIVEN and CC_DIR_GIVEN, the
#     caller's own GW_STATE and CC_DIR, and SITE.

rc_server_names() {
  RC_NAME="" RC_HOME="" RC_SOCK="" RC_SITE_URL="" RC_KNOWLEDGE_KEY="" RC_KNOWLEDGE_RECORD=""
  { IFS= read -r RC_NAME || true; IFS= read -r RC_HOME || true; IFS= read -r RC_SOCK || true
    IFS= read -r RC_SITE_URL || true; IFS= read -r RC_KNOWLEDGE_KEY || true; IFS= read -r RC_KNOWLEDGE_RECORD || true; } <<<"$1"
  [ -n "$RC_HOME" ] && [ -n "$RC_SOCK" ] && [ -n "$RC_SITE_URL" ] && [ -n "$RC_KNOWLEDGE_KEY" ] && [ -n "$RC_KNOWLEDGE_RECORD" ] ||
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
