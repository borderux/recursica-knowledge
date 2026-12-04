#!/bin/bash
# Monthly proof that the backup of the stack's own files restores. install.sh renders it from
# site.json and installs it as /opt/recursicachat/bin/stack-restore-test.sh, root:wheel 755. Root runs
# it on the first of each month from io.recursica.stack-restore-test, or by hand at any time.
#
# Restores the newest snapshot of stack-backup.sh into a folder only root can open, then checks:
#   - every file the snapshot lists came back, and the snapshot holds site.json and the workspace;
#   - site.json passes the kit's own site check (kit/render.mjs);
#   - the workspace has the app the agents build in, with its files;
#   - no .env file and no file named like a key, and neither the vault key nor the restic password
#     in any file.
# Deletes the folder, and posts the result to the stack's Slack channel, pass or fail.
set -Eeuo pipefail
umask 077

# The server's Node, which only root can change. The kit's scripts run on it too.
NODE=/opt/recursicachat/node/v24.22.3/bin/node
KEY_FILE=/etc/recursicachat/master.key
PW_FILE=/etc/recursicachat/restic.password
WORK=/var/tmp/stack-restore-test
TAG=stack-files  # the restic repository and tag stack-backup.sh writes
OWNER_HOME=@OWNER_HOME@
KIT=@KIT@
CC_DIR=@CC_DIR@
WS=@WS@
# migrate-off-1x.sh moves the stack's folder and the workspace to their new names, and leaves each old
# name as a link to the new folder. A script installed before the move then follows the move here.
[ -L "$CC_DIR" ] && [ -d "$OWNER_HOME/recursica-stack" ] && [ ! -L "$OWNER_HOME/recursica-stack" ] && CC_DIR="$OWNER_HOME/recursica-stack"
[ -L "$WS" ] && [ -d "$OWNER_HOME/recursica-workspace" ] && [ ! -L "$OWNER_HOME/recursica-workspace" ] && WS="$OWNER_HOME/recursica-workspace"
SITE="$CC_DIR/site.json"
# The system's own tools only. restic and rclone are root's pinned copies (kit/root-tools.mjs), which
# install.sh installs, never Homebrew's: the account that installed Homebrew could change those.
# Node is always $NODE, which only root can change.
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
RESTIC=/opt/recursica-tools/bin/restic
RCLONE=/opt/recursica-tools/bin/rclone
# An account must be able to read the folder its commands start in, rclone's account included.
cd /
HOST="$(hostname -s)"

say() {
  echo "$(date -u +%FT%TZ) $1"
  # the post's result, Slack's error included, goes to this job's log
  CC_DIR="$CC_DIR" "$NODE" "$KIT/kit/slack.mjs" "$1" || true
}
# This run's result, for the morning summary (kit/job-status.mjs, cluster/daily-summary.mjs).
status() { "$NODE" "$KIT/kit/job-status.mjs" stack-restore-test "$1" "$2" || true; }
fail() { say ":x: Test restore of the stack's files failed on $HOST: $1"; status failed "$1"; exit 1; }
STEP="start"
trap '[ "$BASH_SUBSHELL" -gt 0 ] || { say ":x: Test restore of the stack'"'"'s files failed on $HOST, at step: $STEP."; status failed "at step: $STEP"; }' ERR
trap 'rm -rf "$WORK"' EXIT

STEP="must run as root"
[ "$(id -u)" = 0 ]
STEP="restic password file"
[ -f "$PW_FILE" ] && [ ! -L "$PW_FILE" ] && [ "$(stat -f '%Su %Lp' "$PW_FILE")" = "root 400" ]

STEP="backup remote"
BACKUP_REMOTE="$(
  # shellcheck source=/dev/null
  . "$KIT/kit/env-file.sh"
  load_env_file "$CC_DIR/kit-out/tenant.env"
  printf '%s' "${BACKUP_REMOTE:-}"
)"
[ -n "$BACKUP_REMOTE" ]
export RESTIC_REPOSITORY="rclone:$BACKUP_REMOTE/$TAG"
export RESTIC_PASSWORD_FILE="$PW_FILE"
export RCLONE_CONFIG="$OWNER_HOME/.config/rclone/rclone.conf"

STEP="root's restic and rclone"
[ -x "$RESTIC" ]
[ -x "$RCLONE" ]
# restic runs as root, and starts rclone as the owner, the account whose home holds the rclone
# settings. An rclone remote can name a command to run, so root never runs rclone. rclone sees only
# what restic has encrypted.
RCLONE_OWNER="$(stat -f %Su "$OWNER_HOME")"
[ -n "$RCLONE_OWNER" ]
[ "$RCLONE_OWNER" != root ]
restic() { "$RESTIC" -o rclone.program="/usr/bin/sudo -u $RCLONE_OWNER -H /usr/bin/env RCLONE_CONFIG=$RCLONE_CONFIG $RCLONE" "$@"; }

STEP="work folder"
rm -rf "$WORK"
mkdir -m 700 "$WORK"
OUT="$WORK/restored"

STEP="restore"
restic restore --tag "$TAG" latest --target "$OUT" >/dev/null || fail "restic could not restore the newest snapshot"
# restic restores each path under its full path: $OUT/<the stack's folder>/site.json, $OUT/<workspace>.
R_SITE="$OUT$SITE"
R_WS="$OUT$WS"

STEP="whole"
want="$(restic ls --tag "$TAG" latest --json | "$NODE" -e 'let n=0,b="";process.stdin.on("data",d=>b+=d).on("end",()=>{for(const l of b.split("\n")){if(!l.trim())continue;const e=JSON.parse(l);if(e.struct_type==="node"&&e.type==="file")n++}console.log(n)})')"
got="$(find "$OUT" -type f | wc -l | tr -d ' ')"
[ "$got" = "$want" ] || fail "$got of the snapshot's $want files came back"
[ -f "$R_SITE" ] || fail "the snapshot holds no site.json"
[ -d "$R_WS" ] || fail "the snapshot holds no workspace"

STEP="site.json"
# The kit's site check, on the restored copy, into a folder of the test's own.
"$NODE" "$KIT/kit/render.mjs" "$R_SITE" "$WORK/site-check" >/dev/null 2>&1 || fail "the restored site.json fails the kit's site check"

STEP="workspace"
app="$("$NODE" -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(s.repos?.app_dir??""))' "$R_SITE")"
if [ -n "$app" ]; then
  [ -d "$R_WS/$app" ] && [ -n "$(find "$R_WS/$app" -type f -not -path '*/.git/*' | head -1)" ] || fail "the workspace has no files of the app, $app"
fi

STEP="secrets"
named="$(find "$OUT" \( -name .env -o -name '.env.*' -o -name master.key -o -name '*.key' -o -name seed.json \) -print)"
[ -z "$named" ] || fail "the snapshot holds a .env file or a file named like a key"
for secret in "$KEY_FILE" "$PW_FILE"; do
  n="$(grep -r -a -l -F -f "$secret" "$OUT" | wc -l | tr -d ' ' || true)"
  [ "$n" = 0 ] || fail "$n restored file(s) hold the value of $secret"
done

STEP="newest backup's time"
when="$(restic snapshots --tag "$TAG" --latest 1 --json | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const t=JSON.parse(s).at(-1)?.time;const d=t?new Date(t):null;console.log(d&&!isNaN(d)?d.toISOString().slice(0,16).replace("T"," "):"unknown")})')"
say ":white_check_mark: Test restore of the stack's files passed on $HOST. Newest backup: $when UTC. $got files, site.json passes the site check, the app is there, and no secret is in it."
status ok "newest backup $when UTC restored, $got files"
