#!/bin/bash
# rc-deploy: puts the latest commit of the RecursicaChat 2.0 server's branch into service, and puts
# the previous one back on any failure. install.sh installs it as @RC_BASE@/bin/rc-deploy.sh,
# root:wheel 755, linked as /usr/local/bin/rc-deploy@RC_SUFFIX@. Run it with sudo, from any account:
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
# 1. Build, as the server's build account, never as root and never as the person who ran sudo:
#    @RC_BUILD_ACCOUNT@, a hidden account with no shell, no password and no admin, staff, wheel or
#    docker group, which recursicachat/install.sh makes. It builds in its own home, @RC_BUILD_HOME@,
#    mode 700, which no person's account can write, with its own npm cache there, and with root's
#    Node (recursicachat.node, which must be root's with no write for others). Each build step runs
#    through as_build: as that account, with a clean environment, behind a guard that stops the
#    deploy when the step runs as any other account. The build is a fresh clone of the branch and
#    repository the running app's REVISION names, at the commit it was given (--from) or the
#    branch's latest; npm ci --ignore-scripts, so no dependency's install script runs; both type
#    checks; the web build; npm prune --omit=dev. The stage is the commit's files, the web bundle,
#    node_modules and a new REVISION, with a SHA-256 manifest of every file. The branch's own tests
#    ran in its pull requests' checks. Before root takes the build, every file in the build folder
#    must be the build account's, and REVISION must say the build account built it.
#    The same commit as the running one changes nothing.
# 2. Swap: stop the server; the running app becomes app.prev (replacing an older app.prev); root
#    unpacks the stage, which the build account packs, and makes it root-owned, with no write for the
#    group or others and no setuid or setgid bit. Root writes nothing in the build account's folder.
# 3. Check the copy file by file against the manifest, that nothing in it is writable by others, and
#    that it holds no absolute link.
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
BUILD_ACCOUNT=@RC_BUILD_ACCOUNT@
BUILD_HOME=@RC_BUILD_HOME@
APP_OWNER=root:wheel
HEALTH_WAIT=180
LINES_WAIT=60
if [ "$(id -u)" = 0 ]; then
  # as_account <command…>: the command as the build account. The one place rc-deploy runs anything
  # as another account.
  as_account() { sudo -u "$BUILD_ACCOUNT" -H "$@"; }
  ROOT_TMP_PARENT=/var/tmp
  mkdir -p "$(dirname "$LOG")"
else
  # Only the kit's tests run it without root, with stand-ins for launchctl and curl. The build
  # account is then the test's own account, unless RC_DEPLOY_BUILD_ACCOUNT names another one, as the
  # test of the guard does.
  [ -n "${RC_DEPLOY_TEST:-}" ] || { echo "rc-deploy: run it with sudo"; exit 2; }
  # never the real server's job or port, even if a stand-in is missing
  BASE="$RC_DEPLOY_BASE" PLIST="$RC_DEPLOY_BASE/server.plist" SERVER_LOG="$RC_DEPLOY_BASE/server.log" LOG="$RC_DEPLOY_BASE/rc-deploy.log"
  LABEL=test.rc-deploy URL=http://127.0.0.1:9 CLEAR_CMD=rc-clear
  BUILD_NODE="$RC_DEPLOY_NODE" APP_OWNER="$(id -un):$(id -gn)" HEALTH_WAIT="${RC_DEPLOY_HEALTH_WAIT:-5}" LINES_WAIT="${RC_DEPLOY_LINES_WAIT:-3}"
  BUILD_ACCOUNT="${RC_DEPLOY_BUILD_ACCOUNT:-$(id -un)}" BUILD_HOME="$RC_DEPLOY_BASE/build"
  mkdir -p "$BUILD_HOME" && chmod 700 "$BUILD_HOME"
  as_account() { "$@"; }
  ROOT_TMP_PARENT="${TMPDIR:-/tmp}"
fi
# The exit code of a build step that ran as an account other than the build account.
WRONG_ACCOUNT=97
# as_build <command…>: one build step, as the build account, from its home, with a clean environment:
# HOME is the build's home, PATH is root's Node's folder and the system's, npm's cache is the build's
# own, and no variable of root's or a person's comes along. The guard in front of the command stops
# the step, with WRONG_ACCOUNT, when it runs as any other account.
# shellcheck disable=SC2016 # the guard's own shell expands them
BUILD_GUARD='[ "$(id -un)" = "$1" ] || { echo "rc-deploy: a build step ran as $(id -un), not as the build account $1" >&2; exit '"$WRONG_ACCOUNT"'; }; shift; cd "$HOME" && exec "$@"'
as_build() {
  (cd / && as_account env -i HOME="$BUILD_HOME" PATH="$(dirname "$BUILD_NODE"):/usr/bin:/bin:/usr/sbin:/sbin" LANG=C \
    TMPDIR="$BUILD_HOME/tmp" GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 \
    npm_config_cache="$BUILD_HOME/npm-cache" npm_config_userconfig=/dev/null npm_config_update_notifier=false \
    /bin/sh -c "$BUILD_GUARD" sh "$BUILD_ACCOUNT" "$@")
}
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
# WORK is the build's folder, the build account's, which only the build account changes or removes.
# ROOT_TMP is root's own, for what root writes: the installed files' list and the new start's lines.
WORK="" ROOT_TMP=""
cleanup() {
  rmdir "$LOCK" 2>/dev/null
  [ -z "$WORK" ] || as_build /bin/rm -rf "$WORK" 2>/dev/null
  [ -z "$ROOT_TMP" ] || rm -rf "$ROOT_TMP"
}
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

# The build account, its home and root's Node, before anything runs as the build account.
# root_alone <path>: the path and every folder above it are root's, with no write for the group or others.
root_alone() {
  local p="$1"
  while :; do
    [ "$(stat -f '%u' "$p" 2>/dev/null)" = 0 ] && [ $((8#$(stat -f '%Lp' "$p") & 8#022)) = 0 ] || return 1
    [ "$p" = / ] && return 0
    p="$(dirname "$p")"
  done
}
if [ "$(id -u)" = 0 ]; then
  BUILD_UID="$(id -u "$BUILD_ACCOUNT" 2>/dev/null)" || before "start" "there is no build account $BUILD_ACCOUNT: run recursicachat/install.sh, which makes it"
  [ "$BUILD_UID" != 0 ] || before "start" "the build account $BUILD_ACCOUNT is root"
  [ "$BUILD_ACCOUNT" != "${SUDO_USER:-}" ] || before "start" "the build account $BUILD_ACCOUNT is the account that ran sudo"
  for g in admin staff wheel docker; do
    if dseditgroup -o checkmember -m "$BUILD_ACCOUNT" "$g" >/dev/null 2>&1; then before "start" "the build account $BUILD_ACCOUNT is in the group $g"; fi
  done
  [ -d "$BUILD_HOME" ] && [ ! -L "$BUILD_HOME" ] && [ "$(stat -f '%Su:%Lp' "$BUILD_HOME")" = "$BUILD_ACCOUNT:700" ] ||
    before "start" "$BUILD_HOME must be a folder of $BUILD_ACCOUNT's, mode 700: run recursicachat/install.sh"
  root_alone "$(dirname "$BUILD_HOME")" || before "start" "$(dirname "$BUILD_HOME") and every folder above it must be root's, with no write for others"
  # root's Node: what builds, so nothing but root may change it, its npm included
  NODE_TREE="$(dirname "$(dirname "$BUILD_NODE")")"
  root_alone "$BUILD_NODE" && [ -z "$(find "$NODE_TREE" ! -type l \( ! -user root -o -perm -g+w -o -perm -o+w \) -print 2>/dev/null | head -1)" ] ||
    before "start" "$NODE_TREE must be root's, every file in it and every folder above it, with no write for others (recursicachat.node)"
fi
ROOT_TMP="$(mktemp -d "$ROOT_TMP_PARENT/rc-deploy.XXXXXX")" || before "start" "could not make root's own folder"
if [ -n "$FIRST" ]; then log "rc-deploy: no app yet, building $(short "$TARGET") of $BRANCH of $REPO, from $FROM"
elif [ -n "$TARGET" ]; then log "rc-deploy: running $(short "$OLD"), building $(short "$TARGET") of $BRANCH of $REPO, from $FROM"
else log "rc-deploy: running $(short "$OLD"), building the latest $BRANCH of $REPO"; fi

# A build step that failed: says why, and names a step that ran as another account.
build_failed() {
  if [ "$1" = "$WRONG_ACCOUNT" ]; then before "build" "a build step ran as an account other than the build account $BUILD_ACCOUNT (the log names it)"; fi
  before "build" "$2"
}

# 1. Build, as the build account, in a new folder of its own home.
log "building as $BUILD_ACCOUNT in $BUILD_HOME"
WORK="$BUILD_HOME/work"
# shellcheck disable=SC2016 # the build's own shell expands them
as_build /bin/sh -c 'rm -rf "$1" && mkdir -m 700 "$1" && mkdir -p -m 700 "$2" "$3"' sh "$WORK" "$BUILD_HOME/npm-cache" "$BUILD_HOME/tmp" >> "$LOG" 2>&1 ||
  build_failed $? "could not make a build folder in $BUILD_HOME"
as_build bash -s -- "$WORK" "$REPO" "$BRANCH" "$OLD" "$TARGET" >> "$LOG" 2>&1 <<'BUILD' || build_failed $? "the build failed (the log says where)"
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
# What root takes from the build, read by the build account, so root opens nothing in its folder.
NEW="$(as_build /bin/cat "$WORK/commit" 2>/dev/null)"
[[ "$NEW" =~ ^[0-9a-f]{40}$ ]] || before "build" "the clone named no commit"
[ -z "$TARGET" ] || [ "$NEW" = "$TARGET" ] || before "build" "the build is of $(short "$NEW"), not $(short "$TARGET")"
if [ "$NEW" = "$OLD" ]; then
  log "already at $(short "$NEW")"
  echo "rc-deploy: already at $(short "$NEW") ($BRANCH). Nothing to do."
  exit 0
fi
as_build /bin/cat "$WORK/manifest" > "$ROOT_TMP/manifest" 2>/dev/null && [ -s "$ROOT_TMP/manifest" ] &&
  as_build /bin/cat "$WORK/stage/REVISION" > "$ROOT_TMP/REVISION" 2>/dev/null || before "build" "the build made no stage"
# The check that no build step ran as another account: every file and folder the build made is the
# build account's, and the build's REVISION says the build account built it.
other="$(find "$WORK" ! -user "$BUILD_ACCOUNT" -print 2>/dev/null | head -1)"
[ -z "$other" ] || before "build" "the build folder holds something that isn't $BUILD_ACCOUNT's: ${other#"$WORK"/}"
grep -qE "^built [^ ]+ by $BUILD_ACCOUNT with " "$ROOT_TMP/REVISION" || before "build" "the build's REVISION doesn't say $BUILD_ACCOUNT built it"
log "built $(short "$NEW") as $BUILD_ACCOUNT: $(wc -l < "$ROOT_TMP/manifest" | tr -d ' ') files"

# rc-clear lists every table this build creates (rc-clear.mjs schema), or sudo rc-clear@RC_SUFFIX@ refuses the
# server's database after the deploy. A warning only: the deploy goes on. The check reads the build's
# source as the build account. The build account can't open $BASE, which only root and the server's
# group read, so root hands it a copy of rc-clear.mjs in the build folder. Without the copy, Node
# couldn't load the script and exited 1, the same code as unlisted tables, and the warning listed no
# table. The check's errors go to root's own folder.
CLEAR_MJS="${RC_DEPLOY_CLEAR_MJS:-$BASE/bin/rc-clear.mjs}"
if [ -f "$CLEAR_MJS" ] && as_build /bin/test -d "$WORK/stage/server/src"; then
  # The real folder: Node runs a script as its main module only under the script's real path.
  # shellcheck disable=SC2016 # the build's own shell expands it
  check="$(as_build /bin/sh -c 'cd "$1" && pwd -P' sh "$WORK")/rc-clear-check.mjs"
  err="$ROOT_TMP/rc-clear-check.err"
  tables=""
  if cat "$CLEAR_MJS" 2>"$err" | as_build tee "$check" >/dev/null 2>>"$err"; then
    tables="$(as_build "$BUILD_NODE" "$check" schema "$WORK/stage/server/src" 2>>"$err")"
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
    got="$(tail -c "+$from" "$SERVER_LOG" 2>/dev/null > "$ROOT_TMP/new.log"; want_lines "$ROOT_TMP/new.log")"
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
# The build account packs the stage and root unpacks it: root reads nothing in the build account's
# folder itself. tar refuses an entry with an absolute path or "..", and one that goes through a link.
install -d -m 755 "$APP" &&
  as_build /usr/bin/tar -C "$WORK/stage" -cf - . 2>>"$LOG" | /usr/bin/tar -C "$APP" -xf - --no-same-owner 2>>"$LOG" ||
  after "swap" "could not unpack the stage"
chown -R -h "$APP_OWNER" "$APP" && chmod -R go-w,u-s,g-s "$APP" || after "swap" "could not make the app root-owned and read-only"

# 3. Check, file by file.
(cd "$APP" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) > "$ROOT_TMP/installed" || after "check" "could not read the app"
cmp -s "$ROOT_TMP/installed" "$ROOT_TMP/manifest" || after "check" "the app doesn't match the build file by file"
[ -z "$(find "$APP" \( ! -user "${APP_OWNER%%:*}" -o -perm -g+w -o -perm -o+w -o -perm -u+s -o -perm -g+s \) -print | head -1)" ] || after "check" "something in the app isn't root-owned, or others can write it, or it has a setuid or setgid bit"
[ -z "$(find "$APP" -type l -exec readlink {} \; | grep '^/' | head -1)" ] || after "check" "the app holds an absolute link"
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
