#!/bin/bash
# rc-deploy: puts the latest commit of the RecursicaChat 2.0 server's branch into service, and puts
# the previous one back on any failure. install.sh installs it as @RC_BASE@/bin/rc-deploy.sh,
# root:wheel 755, linked as /usr/local/bin/rc-deploy@RC_SUFFIX@. Run it from the owner's account:
#
#   sudo rc-deploy@RC_SUFFIX@
#   sudo rc-deploy@RC_SUFFIX@ --from <another server's app>/REVISION
#
# --from builds the commit another server runs, from that server's REVISION, instead of the branch's
# latest: so a second server runs exactly the version the first one runs. The commit must be on the
# branch REVISION names, which must be the running app's branch and repository. With --from, a
# server with no app yet gets its first one: built and checked the same way, and started with only
# /healthz checked, since there are no earlier start lines to compare and no app to put back.
#
# It prints one summary line; every step's output goes to @RC_LOG@/rc-deploy.log.
#
# 1. Build, as the owner, never as root: a fresh clone of the branch and repository the running app's
#    REVISION names; npm ci --ignore-scripts, so no dependency's install script runs; both type
#    checks; the web build; npm prune --omit=dev. The stage is the commit's files, the web bundle,
#    node_modules and a new REVISION, with a SHA-256 manifest of every file. The branch's own tests
#    ran in its pull requests' checks. A stage with an absolute link is refused.
#    The same commit as the running one changes nothing.
# 2. Swap: stop the server; the running app becomes app.prev (replacing an older app.prev); the stage
#    is copied in, root-owned, with no write for the group or others.
# 3. Check the copy file by file against the manifest, and that nothing in it is writable by others.
#    Before the swap, a warning when the build creates a table rc-clear.mjs doesn't list: sudo rc-clear@RC_SUFFIX@
#    would refuse the database (rc-clear.mjs schema).
# 4. Start the server; /healthz must answer ok within 3 minutes; the new start must print the same
#    sign-in and tools lines the previous start printed, within a minute.
# Any failure after the server stopped puts app.prev back, starts it and checks /healthz again.
# No backup is made first.
set -uo pipefail
umask 022

BASE=@RC_BASE@
LABEL=@RC_LABEL@
PLIST="/Library/LaunchDaemons/$LABEL.plist"
SERVER_LOG="$BASE/home/logs/server.log"
LOG=@RC_LOG@/rc-deploy.log
URL=http://127.0.0.1:@RC_PORT@
CLEAR_CMD=rc-clear@RC_SUFFIX@
BUILD_NODE=@BUILD_NODE@
APP_OWNER=root:wheel
HEALTH_WAIT=180
LINES_WAIT=60
if [ "$(id -u)" = 0 ]; then
  OWNER="${SUDO_USER:-}"
  [ -n "$OWNER" ] && [ "$OWNER" != root ] || { echo "rc-deploy: run it with sudo from the owner's account"; exit 2; }
  as_owner() { sudo -u "$OWNER" -H "$@"; }
  mkdir -p "$(dirname "$LOG")"
else
  # Only the kit's tests run it without root, with stand-ins for launchctl and curl.
  [ -n "${RC_DEPLOY_TEST:-}" ] || { echo "rc-deploy: run it with sudo"; exit 2; }
  # never the real server's job or port, even if a stand-in is missing
  BASE="$RC_DEPLOY_BASE" PLIST="$RC_DEPLOY_BASE/server.plist" SERVER_LOG="$RC_DEPLOY_BASE/server.log" LOG="$RC_DEPLOY_BASE/rc-deploy.log"
  LABEL=test.rc-deploy URL=http://127.0.0.1:9 CLEAR_CMD=rc-clear
  BUILD_NODE="$RC_DEPLOY_NODE" APP_OWNER="$(id -un):$(id -gn)" HEALTH_WAIT="${RC_DEPLOY_HEALTH_WAIT:-5}" LINES_WAIT="${RC_DEPLOY_LINES_WAIT:-3}"
  as_owner() { "$@"; }
fi
FROM=""
case "${1:-}" in
  "") ;;
  --from) FROM="${2:-}"; [ -n "$FROM" ] && [ $# = 2 ] || { echo "usage: rc-deploy [--from <another server's app>/REVISION]"; exit 2; } ;;
  *) echo "usage: rc-deploy [--from <another server's app>/REVISION]"; exit 2 ;;
esac
APP="$BASE/app"
PREV="$BASE/app.prev"
START=$(date +%s)
log() { echo "$(date -u +%FT%TZ) $1" >> "$LOG"; }
short() { printf '%s' "${1:0:7}"; }

LOCK="$BASE/.rc-deploy.lock"
mkdir "$LOCK" 2>/dev/null || { echo "rc-deploy: another rc-deploy is running (or $LOCK was left behind: remove it if not)"; exit 1; }
WORK=""
cleanup() { rmdir "$LOCK" 2>/dev/null; [ -z "$WORK" ] || rm -rf "$WORK"; }
trap cleanup EXIT

# Before anything changes.
before() {
  log "FAILED at $1: $2"
  echo "rc-deploy: FAILED at $1: $2. Nothing changed. Log: $LOG"
  exit 1
}

# The running app: its commit, branch and repository. With --from and no app yet, this is the first.
# revision <file> <what>: sets REV_COMMIT, REV_BRANCH and REV_REPO from a REVISION file, checked.
revision() {
  REV_COMMIT="$(sed -n 's/^commit //p' "$1")"
  REV_BRANCH="$(sed -n 's/^branch //p' "$1")"
  REV_REPO="$(sed -n 's/^repo //p' "$1")"
  [[ "$REV_COMMIT" =~ ^[0-9a-f]{40}$ ]] || before "start" "$2 REVISION names no commit"
  [[ "$REV_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || before "start" "$2 REVISION names no branch"
  [[ "$REV_REPO" =~ ^(https://[A-Za-z0-9.-]+/[A-Za-z0-9._/-]+|/[A-Za-z0-9._/-]+)$ ]] || before "start" "$2 REVISION names no repository"
}
FIRST="" OLD="" TARGET=""
if [ -f "$APP/REVISION" ]; then
  revision "$APP/REVISION" "the running app's"
  OLD="$REV_COMMIT" BRANCH="$REV_BRANCH" REPO="$REV_REPO"
elif [ -n "$FROM" ]; then
  FIRST=1
  # an empty app folder is fine; anything else in it is left for a person
  [ ! -e "$APP" ] || rmdir "$APP" 2>/dev/null || before "start" "$APP has no REVISION and isn't empty"
else
  before "start" "no $APP/REVISION"
fi
if [ -n "$FROM" ]; then
  [ -f "$FROM" ] && [ ! -L "$FROM" ] || before "start" "--from $FROM is not a plain file"
  revision "$FROM" "--from's"
  if [ -z "$FIRST" ] && { [ "$REV_BRANCH" != "$BRANCH" ] || [ "$REV_REPO" != "$REPO" ]; }; then
    before "start" "--from names $REV_BRANCH of $REV_REPO, and this server runs $BRANCH of $REPO; a server changes branch or repository only by hand"
  fi
  TARGET="$REV_COMMIT" BRANCH="$REV_BRANCH" REPO="$REV_REPO"
fi
[ -x "$BUILD_NODE" ] || before "start" "no Node at $BUILD_NODE"
if [ -n "$FIRST" ]; then log "rc-deploy: no app yet, building $(short "$TARGET") of $BRANCH of $REPO, from $FROM"
elif [ -n "$TARGET" ]; then log "rc-deploy: running $(short "$OLD"), building $(short "$TARGET") of $BRANCH of $REPO, from $FROM"
else log "rc-deploy: running $(short "$OLD"), building the latest $BRANCH of $REPO"; fi

# 1. Build, as the owner.
WORK="$(as_owner mktemp -d "${TMPDIR:-/tmp}/rc-deploy.XXXXXX")" || before "build" "could not make a build folder"
if ! as_owner env PATH="$(dirname "$BUILD_NODE"):/usr/bin:/bin:/usr/sbin:/sbin" \
  bash -s -- "$WORK" "$REPO" "$BRANCH" "$OLD" "$TARGET" >> "$LOG" 2>&1 <<'BUILD'; then
set -euo pipefail
W="$1" REPO="$2" BRANCH="$3" RUNNING="$4" TARGET="$5"
if [ -z "$TARGET" ]; then
  git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$W/src"
  cd "$W/src"
else
  # the given commit, and only one on the branch
  git clone -q --filter=blob:none --branch "$BRANCH" "$REPO" "$W/src"
  cd "$W/src"
  git merge-base --is-ancestor "$TARGET" HEAD || { echo "$TARGET is not on $BRANCH of $REPO"; exit 1; }
  git checkout -q --detach "$TARGET"
fi
git rev-parse HEAD > "$W/commit"
# the same commit as the running one: nothing to build
if [ "$(cat "$W/commit")" = "$RUNNING" ]; then exit 0; fi
npm ci --ignore-scripts --no-audit --no-fund
npx tsc -p server --noEmit
npx tsc -p web --noEmit
npm run build
npm prune --omit=dev --no-audit --no-fund
mkdir "$W/stage"
git archive HEAD | tar -x -C "$W/stage"
cp -R web/dist "$W/stage/web/dist"
cp -R node_modules "$W/stage/node_modules"
printf 'commit %s\nbranch %s\nrepo %s\nnode %s\nbuilt %s by %s with npm ci --ignore-scripts, npm run build, npm prune --omit=dev (rc-deploy)\n' \
  "$(cat "$W/commit")" "$BRANCH" "$REPO" "$(node -v)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(id -un)" > "$W/stage/REVISION"
cd "$W/stage"
links="$(find . -type l -exec readlink {} \;)"
if grep -q '^/' <<<"$links"; then echo "the stage holds an absolute link"; exit 1; fi
find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 > "$W/manifest"
BUILD
  before "build" "the build failed (the log says where)"
fi
NEW="$(cat "$WORK/commit" 2>/dev/null)"
[[ "$NEW" =~ ^[0-9a-f]{40}$ ]] || before "build" "the clone named no commit"
[ -z "$TARGET" ] || [ "$NEW" = "$TARGET" ] || before "build" "the build is of $(short "$NEW"), not $(short "$TARGET")"
if [ "$NEW" = "$OLD" ]; then
  log "already at $(short "$NEW")"
  echo "rc-deploy: already at $(short "$NEW") ($BRANCH). Nothing to do."
  exit 0
fi
[ -f "$WORK/manifest" ] && [ -f "$WORK/stage/REVISION" ] || before "build" "the build made no stage"
log "built $(short "$NEW"): $(wc -l < "$WORK/manifest" | tr -d ' ') files"

# rc-clear lists every table this build creates (rc-clear.mjs schema), or sudo rc-clear@RC_SUFFIX@ refuses the
# server's database after the deploy. A warning only: the deploy goes on. The check reads the build's
# source as the owner. The owner can't open $BASE, which only root and the server's group read, so
# root hands the owner a copy of rc-clear.mjs in the build folder. Without the copy, Node couldn't
# load the script and exited 1, the same code as unlisted tables, and the warning listed no table.
CLEAR_MJS="${RC_DEPLOY_CLEAR_MJS:-$BASE/bin/rc-clear.mjs}"
if [ -f "$CLEAR_MJS" ] && [ -d "$WORK/stage/server/src" ]; then
  # The real folder: Node runs a script as its main module only under the script's real path.
  check="$(cd "$WORK" && pwd -P)/rc-clear-check.mjs"
  err="$WORK/rc-clear-check.err"
  tables=""
  if cat "$CLEAR_MJS" 2>"$err" | as_owner tee "$check" >/dev/null 2>>"$err"; then
    tables="$(as_owner "$BUILD_NODE" "$check" schema "$WORK/stage/server/src" 2>>"$err")"
    code=$?
  else
    code=2
  fi
  [ -s "$err" ] && sed 's/^/rc-clear tables check: /' "$err" >> "$LOG"
  unlisted="$(sed -n 's/^\([A-Za-z0-9_]*\): .*/\1/p' <<<"$tables" | paste -sd, - | sed 's/,/, /g')"
  if [ "$code" = 0 ] && grep -q '^rc-clear lists every table' <<<"$tables"; then
    log "rc-clear lists every table $(short "$NEW") creates"
  elif [ "$code" = 1 ] && [ -n "$unlisted" ]; then
    log "warning: $(short "$NEW") creates tables rc-clear.mjs doesn't list: $unlisted"
    echo "rc-deploy: warning: $(short "$NEW") creates tables rc-clear.mjs doesn't list ($unlisted), so sudo $CLEAR_CMD will refuse the database until the kit lists them. Update the kit, then run its recursicachat/install.sh."
  else
    # The check itself failed: say so, with the first line of its error.
    # Node prints the error's source line first, then "Error: ..." on a line of its own.
    why="$(grep -m1 -E '^[A-Za-z]*(Error|Exception)\b' "$err" 2>/dev/null || grep -m1 -E 'denied|[Cc]annot|[Nn]o such' "$err" 2>/dev/null \
      || grep -v '^[[:space:]]*$' "$err" 2>/dev/null | tail -1)"
    why="$(printf '%s' "${why:-no error and no result}" | tr -s '[:space:]' ' ' | sed 's/^ //; s/ $//; s/\.$//' | cut -c1-300)"
    log "warning: the rc-clear tables check could not run on $(short "$NEW") (exit $code): $why"
    echo "rc-deploy: warning: the rc-clear tables check could not run on $(short "$NEW") (exit $code): $why. The deploy goes on. $LOG has the whole error."
  fi
else
  log "rc-clear tables check skipped: no $CLEAR_MJS, or no server/src in the build"
fi

# The sign-in and tools lines the previous start printed, to compare with the new start's.
want_lines() { grep -E '^(Sign-in with Google:|Tools: )' "$1" 2>/dev/null | awk '{ k = $1 " " $2; last[k] = $0 } END { for (k in last) print last[k] }' | sort; }
WANT="$(want_lines "$SERVER_LOG")"
[ -n "$WANT" ] || WANT="$(printf 'Sign-in with Google:')"

# Starts the server and checks it: /healthz, then the lines. Prints why it failed.
start_and_check() {
  local from i got
  from=$(($(wc -c < "$SERVER_LOG" 2>/dev/null || echo 0) + 1))
  launchctl bootstrap system "$PLIST" >> "$LOG" 2>&1 || { echo "launchd did not start the server"; return 1; }
  for ((i = 0; i < HEALTH_WAIT; i += 2)); do
    [ "$(curl -fsS -m 2 "$URL/healthz" 2>/dev/null)" = ok ] && break
    sleep 2
  done
  [ "$(curl -fsS -m 2 "$URL/healthz" 2>/dev/null)" = ok ] || { echo "/healthz did not answer ok within ${HEALTH_WAIT}s"; return 1; }
  [ "${1:-}" = health-only ] && return 0
  for ((i = 0; i <= LINES_WAIT; i += 2)); do
    got="$(tail -c "+$from" "$SERVER_LOG" 2>/dev/null > "$WORK/new.log"; want_lines "$WORK/new.log")"
    [ "$(comm -23 <(printf '%s\n' "$WANT") <(printf '%s\n' "$got") | grep -c .)" = 0 ] && return 0
    sleep 2
  done
  echo "the new start didn't print the same sign-in and tools lines as the last one"
  return 1
}

# After the server stopped: puts the previous app back, starts it, and reports.
after() {
  local why="$1: $2" up
  if [ -n "$FIRST" ]; then
    log "FAILED at $why; no app to put back"
    launchctl bootout "system/$LABEL" >> "$LOG" 2>&1
    rm -rf "$BASE/app.bad"
    [ ! -e "$APP" ] || mv "$APP" "$BASE/app.bad"
    echo "rc-deploy: FAILED at $why. This was the server's first app, so there is none to put back: the server is stopped, and the failed copy is app.bad. Log: $LOG"
    exit 1
  fi
  log "FAILED at $why; rolling back to $(short "$OLD")"
  launchctl bootout "system/$LABEL" >> "$LOG" 2>&1
  if [ -d "$PREV" ]; then
    rm -rf "$BASE/app.bad"
    [ ! -e "$APP" ] || mv "$APP" "$BASE/app.bad"
    mv "$PREV" "$APP"
  fi
  if up="$(start_and_check health-only)"; then
    log "rolled back to $(short "$OLD"); /healthz ok"
    echo "rc-deploy: FAILED at $why. Rolled back to $(short "$OLD"), /healthz ok; the failed copy is app.bad. Log: $LOG"
    exit 1
  fi
  log "the rollback failed too: $up"
  echo "rc-deploy: FAILED at $why, and the rollback to $(short "$OLD") failed too ($up). Log: $LOG"
  exit 3
}

# 2. Swap.
log "stopping the server"
launchctl bootout "system/$LABEL" >> "$LOG" 2>&1 || log "the server was not running"
if [ -z "$FIRST" ]; then
  rm -rf "$PREV" || after "swap" "could not remove the older app.prev"
  mv "$APP" "$PREV" || after "swap" "could not move the running app aside"
fi
install -d -m 755 "$APP" && cp -R "$WORK/stage/." "$APP/" || after "swap" "could not copy the stage in"
chown -R -h "$APP_OWNER" "$APP" && chmod -R go-w "$APP" || after "swap" "could not make the app root-owned and read-only"

# 3. Check, file by file.
(cd "$APP" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) > "$WORK/installed" || after "check" "could not read the app"
cmp -s "$WORK/installed" "$WORK/manifest" || after "check" "the app doesn't match the build file by file"
[ -z "$(find "$APP" \( ! -user "${APP_OWNER%%:*}" -o -perm -g+w -o -perm -o+w \) -print | head -1)" ] || after "check" "something in the app isn't root-owned, or others can write it"
[ "$(sed -n 's/^commit //p' "$APP/REVISION")" = "$NEW" ] || after "check" "the app's REVISION doesn't name the built commit"

# 4. Start and check.
log "starting $(short "$NEW")"
if [ -n "$FIRST" ]; then
  why="$(start_and_check health-only)" || after "start" "$why"
  log "deployed the first app, $(short "$NEW"); /healthz ok"
  echo "rc-deploy: the first app, $(short "$NEW") ($BRANCH), deployed and checked: file by file and /healthz, in $(($(date +%s) - START))s."
  exit 0
fi
why="$(start_and_check)" || after "start" "$why"
log "deployed $(short "$NEW"); /healthz ok; sign-in and tools lines as before"
echo "rc-deploy: $(short "$OLD") -> $(short "$NEW") ($BRANCH) deployed and checked: file by file, /healthz, sign-in and tools lines, in $(($(date +%s) - START))s. The previous app is app.prev."
