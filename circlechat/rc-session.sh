#!/usr/bin/env bash
# Keep a member session fresh for each program outside the stack's RecursicaChat 2.0 server that
# uses the server's API, from site.json's recursicachat.sessions (circlechat/README.md, "A session
# for a program outside the server"). setup-host.sh installs the job, which runs as root.
# Usage: rc-session.sh [--once]      --once makes each session once, then stops
#
# The server's API has no token for a program. Its root-only CLI makes a session for a member
# account, at most 60 minutes long, and refuses one for an owner or an admin (cli.ts session). So
# every RC_SESSION_EVERY seconds (2700, 45 minutes, by default) this job makes a 60-minute session
# for each entry and writes it to the entry's file:
#   - The file's folder must belong to root, and no other account may change it. The program's
#     account cannot swap the file or the folder for a link, so root never writes through one.
#   - The token goes from the CLI straight into a new file in that folder, never into an argument,
#     a variable or an output line. The file then belongs to the entry's account, mode 400, and
#     takes the old file's place in one step: the program reads the old session or the new one,
#     never half of one.
#   - A failure keeps the old file, says why, and the job tries again after RC_SESSION_RETRY
#     seconds (60). The old session lasts at most 60 minutes.
# A second server on the same Mac, named by recursicachat.instance in its stack's site.json, runs
# this as root only (kit/rc-server.sh), with the stack's own site.json:
#   sudo OWNER=$(id -un) SITE=<the stack's site.json> circlechat/rc-session.sh --once
# There it makes a session only for a member account, never for a builder or an account that sets
# up agents: root reads the account's role from the server's database first (kit/rc-member.mjs).
# Root writes a session file only in the entry account's own run folder, <base>/run beside the
# account's home <base>/home as the computer's account directory gives it, never in another folder
# of root's and never over a file another account owns (kit/run-folder.mjs). site.json names the file,
# and a person's account may be able to change site.json.
# RC_SESSION_ROOT_OWNER and RUN_FOLDER_HOMES (kit/run-folder.mjs) are for the tests: the account a
# folder must belong to (root), and the accounts' homes.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ONCE=""
[ "${1:-}" = --once ] && ONCE=1
# The stack's folder: ~/recursica-stack, or CircleChat 1.x's old name, ~/circlechat, before a
# person moved it (kit/stack-paths.sh).
# shellcheck source=circlechat/kit/stack-paths.sh
. "$HERE/kit/stack-paths.sh"
CC_DIR="${CC_DIR:-$(stack_dir "$HOME")}"
SITE="${SITE:-$(stack_site_file "$CC_DIR")}"
EVERY="${RC_SESSION_EVERY:-2700}"
RETRY="${RC_SESSION_RETRY:-60}"
ROOT_OWNER="${RC_SESSION_ROOT_OWNER:-root}"
# The owner kit/run-folder.mjs wants for the run folders: root's uid, or the tests' account's.
RUN_FOLDER_ROOT_UID="$(id -u "$ROOT_OWNER")" || { echo "There is no account $ROOT_OWNER."; exit 2; }
export RUN_FOLDER_ROOT_UID
KIT_NODE="${KIT_NODE:-$(command -v node || true)}"
[ -n "$KIT_NODE" ] && [ -x "$KIT_NODE" ] || { echo "No Node to read site.json. Set KIT_NODE."; exit 2; }
[[ "$EVERY" =~ ^[0-9]+$ && "$EVERY" -ge 60 && "$EVERY" -le 3000 ]] || { echo "RC_SESSION_EVERY must be 60 to 3000 seconds: a session lasts 60 minutes."; exit 2; }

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
RC_APP="" RC_DATA="" RC_VAULT_KEY_FILE="" RC_NODE=""
{ IFS= read -r RC_APP || true; IFS= read -r RC_DATA || true; IFS= read -r RC_VAULT_KEY_FILE || true; IFS= read -r RC_NODE || true; } <<<"$SETTINGS"
[ -n "$RC_APP" ] || { echo "site.json has no recursicachat block: no sessions to make."; exit 0; }
RC_NODE="${RC_NODE:-$KIT_NODE}"
export RC_APP RC_DATA RC_VAULT_KEY_FILE RC_NODE
# The server's own names (kit/rc-server.sh): a named server's sessions are made as root only.
SERVER="$(kit server "$SITE")" || { echo "$SERVER"; exit 2; }
# shellcheck source=circlechat/kit/rc-server.sh
. "$HERE/kit/rc-server.sh"
rc_server_names "$SERVER"
rc_named_needs_root rc-session.sh "sudo OWNER=\$(id -un) SITE=$SITE $HERE/rc-session.sh"
SESSIONS="$(kit sessions "$SITE")" || { echo "$SESSIONS"; exit 2; }
[ -n "$SESSIONS" ] || { echo "site.json lists no recursicachat.sessions: no sessions to make."; exit 0; }
. "$HERE/kit/rc-cli.sh"

say() { echo "$(date -u +%FT%TZ) $1"; }

# Makes one session into its file. Returns 1, with a line that says why, and keeps the old file.
one() {
  local email="$1" account="$2" file="$3" dir tmp role why
  id -u "$account" >/dev/null 2>&1 || { say "$email: there is no account $account"; return 1; }
  dir="$(dirname "$file")"
  # Only the account's own run folder, a real folder of root's that no other account can change, and
  # never over another account's file (kit/run-folder.mjs).
  why="$("$KIT_NODE" "$HERE/kit/run-folder.mjs" check "$account" "$file" </dev/null)" || { say "$email: ${why:-the run folder check failed}. The old file stays"; return 1; }
  # A named server: a member account only (kit/rc-member.mjs), read as root.
  if [ -n "$RC_NAME" ]; then
    role="$("$KIT_NODE" "$HERE/kit/rc-member.mjs" "$RC_DATA/circlechat.db" "$email" 2>&1)" || { say "$email: $role"; return 1; }
    [ "$role" = member ] || { say "$email: the server named $RC_NAME gets sessions for member accounts only, and the role of this account is: $role"; return 1; }
  fi
  tmp="$(mktemp "$dir/.session.XXXXXX")"
  if ! rc_cli session "$email" --minutes 60 > "$tmp" 2>/dev/null || ! grep -qE '^[A-Za-z0-9_-]{20,}$' "$tmp"; then
    rm -f "$tmp"
    say "$email: the server made no session (a member account, not an owner or an admin, that is not deactivated)"
    return 1
  fi
  chown -h "$account" "$tmp" && chmod 400 "$tmp" && mv -f "$tmp" "$file" || { rm -f "$tmp"; say "$email: could not hand $file to $account"; return 1; }
  say "$email: a new session in $file, for 60 minutes"
}

while :; do
  failed=0
  while IFS=$'\t' read -r email account file; do
    [ -n "$email" ] || continue
    one "$email" "$account" "$file" || failed=1
  done <<<"$SESSIONS"
  if [ -n "$ONCE" ]; then exit "$failed"; fi
  if [ "$failed" = 1 ]; then sleep "$RETRY"; else sleep "$EVERY"; fi
done
