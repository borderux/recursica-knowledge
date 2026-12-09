#!/usr/bin/env bash
# The service accounts of programs that drive agents on the stack's RecursicaChat 2.0 server, from
# site.json's recursicachat.services (circlechat/README.md, "A program that drives an agent").
# setup-host.sh runs it as root. Run it again by hand the same way:
#
#   sudo OWNER=$(id -un) circlechat/rc-service.sh                  make what is missing
#   sudo OWNER=$(id -un) circlechat/rc-service.sh --rotate <name>  also a new token for <name>
#
# For each entry, through the server's root-only CLI (cli.ts service-*):
#   - the service account exists;
#   - it drives exactly the agents listed: each listed agent is driven, and an agent it drove that
#     is no longer listed answers for itself again;
#   - its token is in the entry's file, which belongs to the entry's account, mode 400. A token
#     doesn't expire, so a new one is made only when the file is missing or empty, when the server
#     has no token for the service (revoked, or never made), or with --rotate. The token goes from
#     the CLI straight into a new file, in a folder that belongs to root, that then takes the old
#     file's place in one step: never into an argument, a variable or an output line.
#   - with a gateway block, the service's own gateway key, for the gateway handle svc-<name>, in
#     <name>.gateway-key beside the token file: the account's own, mode 400, written the same way
#     (kit/rc-gateway-key.mjs). The key is checked on the gateway's GET /v1/models, which must list
#     exactly the block's routes, before the file takes it; a key that fails the check is revoked.
#     A key stays while the file holds the key the gateway records for svc-<name>, so a rerun keeps
#     it. --rotate <name> also makes a new gateway key. Without a gateway block, a key svc-<name>
#     still has is revoked, and its file removed.
#   - a program that only asks models, an entry with a gateway block and no agents, gets only its
#     gateway key, in the entry's file itself: no service, no token and no agent on the server.
# An entry whose account doesn't exist yet is skipped with a note: the program's installer makes the
# account, and a later run sets the entry up. --rotate for such an entry fails.
# A failure for one entry says why and goes on to the next; the script then exits 1.
#
# A second server on the same Mac, named by recursicachat.instance in its stack's site.json, runs
# this as root only (kit/rc-server.sh), with the stack's own site.json:
#   sudo OWNER=$(id -un) SITE=<the stack's site.json> circlechat/rc-service.sh
# Its programs' gateway keys go to GW_STATE when the caller sets it, else to $CC_DIR/gateway-state
# when the caller sets CC_DIR, else to the gateway-state folder beside its site.json.
# Root writes, replaces or removes a token or key file only in the entry account's own run folder,
# <base>/run beside the account's home <base>/home as the computer's account directory gives it,
# never in another folder of root's and never over a file another account owns (kit/run-folder.mjs).
# site.json names the files, and a person's account may be able to change site.json. An entry that
# fails the check keeps its old file, and the run fails.
# RC_SERVICE_ROOT_OWNER and RUN_FOLDER_HOMES (kit/run-folder.mjs) are for the tests: the account a
# folder must belong to (root), and the accounts' homes.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROTATE=""
if [ "${1:-}" = --rotate ]; then
  ROTATE="${2:?usage: rc-service.sh [--rotate <name>]}"
elif [ -n "${1:-}" ]; then
  echo "usage: rc-service.sh [--rotate <name>]"
  exit 2
fi
# The stack's folder: ~/recursica-stack, or CircleChat 1.x's old name, ~/circlechat, before a
# person moved it (kit/stack-paths.sh).
# shellcheck source=circlechat/kit/stack-paths.sh
. "$HERE/kit/stack-paths.sh"
# What the caller set, for rc_gateway_state (kit/rc-server.sh).
# shellcheck disable=SC2034
GW_STATE_GIVEN="${GW_STATE:-}" CC_DIR_GIVEN="${CC_DIR:-}"
CC_DIR="${CC_DIR:-$(stack_dir "$HOME")}"
SITE="${SITE:-$(stack_site_file "$CC_DIR")}"
GW_STATE="${GW_STATE:-$CC_DIR/gateway-state}"
ROOT_OWNER="${RC_SERVICE_ROOT_OWNER:-root}"
# The owner kit/run-folder.mjs wants for the run folders: root's uid, or the tests' account's.
RUN_FOLDER_ROOT_UID="$(id -u "$ROOT_OWNER")" || { echo "There is no account $ROOT_OWNER."; exit 2; }
export RUN_FOLDER_ROOT_UID
KIT_NODE="${KIT_NODE:-$(command -v node || true)}"
[ -n "$KIT_NODE" ] && [ -x "$KIT_NODE" ] || { echo "No Node to read site.json. Set KIT_NODE."; exit 2; }

# The kit reads site.json as the owner, or as root for a stack whose files are root's alone.
if [ "$(id -u)" = 0 ]; then
  # OWNER, or root alone for a stack whose files are root's alone (kit/rc-server.sh rc_reader)
  # shellcheck source=circlechat/kit/rc-server.sh
  . "$HERE/kit/rc-server.sh"
  rc_reader "$HERE"
else
  as_owner() { "$@"; }
fi
kit() { as_owner "$KIT_NODE" "$HERE/kit/rc-sync.mjs" "$@"; }

SETTINGS="$(kit settings "$SITE")" || { echo "$SETTINGS"; exit 2; }
RC_APP="" RC_DATA="" RC_VAULT_KEY_FILE="" RC_NODE="" GW_URL=""
{ IFS= read -r RC_APP || true; IFS= read -r RC_DATA || true; IFS= read -r RC_VAULT_KEY_FILE || true; IFS= read -r RC_NODE || true
  IFS= read -r GW_URL || true; } <<<"$SETTINGS"
[ -n "$RC_APP" ] || { echo "site.json has no recursicachat block: no services to set up."; exit 0; }
RC_NODE="${RC_NODE:-$KIT_NODE}"
export RC_APP RC_DATA RC_VAULT_KEY_FILE RC_NODE
# The server's own names (kit/rc-server.sh): a named server's services are set up as root only.
SERVER="$(kit server "$SITE")" || { echo "$SERVER"; exit 2; }
# shellcheck source=circlechat/kit/rc-server.sh
. "$HERE/kit/rc-server.sh"
rc_server_names "$SERVER"
rc_named_needs_root rc-service.sh "sudo OWNER=\$(id -un) SITE=$SITE $HERE/rc-service.sh"
rc_gateway_state
SERVICES="$(kit services "$SITE")" || { echo "$SERVICES"; exit 2; }
[ -n "$SERVICES" ] || { echo "site.json lists no recursicachat.services: no services to set up."; exit 0; }
. "$HERE/kit/rc-cli.sh"

say() { echo "$(date -u +%FT%TZ) $1"; }
# The gateway's key records, as root. The key goes only to stdout, which the caller sends to a file.
gw_key() { "$KIT_NODE" "$HERE/kit/rc-gateway-key.mjs" "$@" </dev/null; }
# Whether root may write, replace or remove <file> for <account>: only in the account's own run
# folder, never over another account's file (kit/run-folder.mjs). Returns 1, with a line that says why.
#   run_file_ok <name> <account> <file>
run_file_ok() {
  local why
  why="$("$KIT_NODE" "$HERE/kit/run-folder.mjs" check "$2" "$3" </dev/null)" && return 0
  say "$1: ${why:-the run folder check failed}. The file is left as it was"
  return 1
}
# The service's line in service-list, such as "name  token: yes  agents: @a @b  made: ...".
list_line() { rc_cli service-list 2>/dev/null | awk -v n="$1" '$1 == n { print; exit }'; }

# The service's gateway key, in <keyfile>: kept while current, else a new one, checked on the
# gateway first. Without routes (no gateway block), an old key is revoked and its file removed.
# Returns 1, with a line that says why.
gateway_key() {
  local name="$1" account="$2" gw="$3" keyfile="$4" routes="$5" dir tmp need=""
  dir="$(dirname "$keyfile")"
  run_file_ok "$name" "$account" "$keyfile" || return 1
  if [ -z "$routes" ]; then
    if [ -n "$(gw_key hash "$GW_STATE" "$gw")" ]; then
      gw_key revoke "$GW_STATE" "$gw" >/dev/null || { say "$name: could not revoke the gateway key of $gw"; return 1; }
      say "$name: no gateway block in site.json, so the gateway key of $gw is revoked"
    fi
    if [ -e "$keyfile" ] || [ -L "$keyfile" ]; then
      rm -f "$keyfile" || { say "$name: could not remove $keyfile"; return 1; }
      say "$name: removed $keyfile"
    fi
    return 0
  fi
  [ "$ROTATE" = "$name" ] && need="a new gateway key, as asked"
  if [ -z "$need" ] && [ "$(gw_key current "$GW_STATE" "$gw" "$keyfile")" = current ]; then
    say "$name: the gateway key in $keyfile is current"
    return 0
  fi
  [ -s "$keyfile" ] || need="${need:-no gateway key file yet}"
  need="${need:-the file holds no key the gateway knows}"
  [ -n "$GW_URL" ] || { say "$name: site.json has no site.gateway_local_port, so there is no gateway to check a key on"; return 1; }
  tmp="$(mktemp "$dir/.gateway-key.XXXXXX")"
  # Its first route is the model the check asks for; the check also wants exactly its routes.
  if ! gw_key issue "$GW_STATE" "$gw" "$GW_URL" "${routes%%,*}" "$routes" > "$tmp" || ! grep -qE '^ccg_[0-9a-f]{48}$' "$tmp"; then
    rm -f "$tmp"
    say "$name: no new gateway key for $gw (the line above says why)"
    return 1
  fi
  if ! { chown -h "$account" "$tmp" && chmod 400 "$tmp" && mv -f "$tmp" "$keyfile"; }; then
    rm -f "$tmp"
    gw_key revoke "$GW_STATE" "$gw" >/dev/null || true
    say "$name: could not hand $keyfile to $account, so the new gateway key of $gw is revoked"
    return 1
  fi
  say "$name: a new gateway key for $gw in $keyfile ($need); the old one no longer works"
}

# Sets up one service. Returns 1, with a line that says why.
one() {
  local name="$1" account="$2" file="$3" agents="$4" gw="$5" keyfile="$6" routes="$7" dir tmp line err a have need=""
  # A program's installer makes its account. Until then the entry waits: one note, and the run goes on
  # and passes, so site.json can list the program before the program is installed. --rotate for it
  # still fails, since a person asked for that service by name.
  if ! id -u "$account" >/dev/null 2>&1; then
    if [ "$ROTATE" = "$name" ]; then say "$name: there is no account $account, so no new token or key"; return 1; fi
    say "$name: skipped: there is no account $account yet. Install the program first, which makes the account, then run setup-host.sh (or this script) again"
    return 0
  fi
  dir="$(dirname "$file")"
  # Only the account's own run folder, a real folder of root's that no other account can change, and
  # never over another account's file: checked before the server is asked for anything.
  run_file_ok "$name" "$account" "$file" || return 1
  [ "$keyfile" = "$file" ] || run_file_ok "$name" "$account" "$keyfile" || return 1
  # A program that only asks models (no agents in its entry, "-" in the list): its file is its
  # gateway key file, and the server gets no service and no token for it.
  if [ "$agents" = - ] && [ "$file" = "$keyfile" ]; then
    gateway_key "$name" "$account" "$gw" "$keyfile" "$routes"
    return
  fi

  line="$(list_line "$name")"
  if [ -z "$line" ]; then
    err="$(rc_cli service-create "$name" 2>&1 >/dev/null)" || { say "$name: the server made no service: $err"; return 1; }
    say "$name: made the service"
    line="$(list_line "$name")"
  fi
  # the agents it drives: each one listed, and none other
  for a in ${agents//,/ }; do
    case " $(sed -n 's/.*agents: \(.*\)  made:.*/\1/p' <<<"$line") " in
      *" @$a "*) ;;
      *)
        if ! err="$(rc_cli service-drive "$name" "$a" 2>&1 >/dev/null)"; then
          # A named server gets no agent from the kit: an admin adds it on the server's form.
          case "$RC_NAME:$err" in ?*:*"no agent @"*) err="$err. An admin adds @$a on the server's Add an agent form first (rc-sync.sh prints what to enter)" ;; esac
          say "$name: could not drive @$a: $err"; return 1
        fi
        say "$name: drives @$a"
        ;;
    esac
  done
  for have in $(sed -n 's/.*agents: \(.*\)  made:.*/\1/p' <<<"$line"); do
    [ "$have" = none ] && continue
    case ",$agents," in
      *",${have#@},"*) ;;
      *)
        rc_cli service-undrive "${have#@}" >/dev/null 2>&1 || { say "$name: could not stop driving $have"; return 1; }
        say "$name: no longer drives $have"
        ;;
    esac
  done

  [ "$ROTATE" = "$name" ] && need="a new token, as asked"
  [ -s "$file" ] || need="${need:-no token file yet}"
  case "$line" in *"token: yes"*) ;; *) need="${need:-the server has no token for it}" ;; esac
  if [ -z "$need" ]; then
    say "$name: up to date"
  else
    tmp="$(mktemp "$dir/.token.XXXXXX")"
    if ! rc_cli service-token "$name" > "$tmp" 2>/dev/null || ! grep -qE '^ccsvc_[A-Za-z0-9_-]{40,}$' "$tmp"; then
      rm -f "$tmp"
      say "$name: the server made no token"
      return 1
    fi
    chown -h "$account" "$tmp" && chmod 400 "$tmp" && mv -f "$tmp" "$file" || { rm -f "$tmp"; say "$name: could not hand $file to $account"; return 1; }
    say "$name: a new token in $file ($need); the old one no longer works"
  fi
  gateway_key "$name" "$account" "$gw" "$keyfile" "$routes"
}

failed=0
while IFS=$'\t' read -r -u 3 name account file agents gw keyfile routes; do
  [ -n "$name" ] || continue
  one "$name" "$account" "$file" "$agents" "$gw" "$keyfile" "$routes" || failed=1
done 3<<<"$SERVICES"
[ -z "$ROTATE" ] || grep -q "^$ROTATE	" <<<"$SERVICES" || { say "$ROTATE: no such service in site.json"; failed=1; }
exit "$failed"
