#!/bin/bash
# rc-snapshot: saves a demo environment's RecursicaChat 2.0 server's work and the listed programs'
# state, and puts a save back, so the demo starts from the same point each time. install.sh installs it
# as @RC_BASE@/bin/rc-snapshot.sh, root:wheel 755, linked as /usr/local/bin/rc-snapshot@RC_SUFFIX@,
# beside rc-clear.sh and rc-clear.mjs, whose database work it uses. Run it as root:
#
#   sudo rc-snapshot@RC_SUFFIX@ save    <dir> <program>...
#   sudo rc-snapshot@RC_SUFFIX@ restore <dir> <program>...
#
# It prints one summary line; every step's output goes to @RC_LOG@/rc-snapshot.log. After a restore,
# the line also says how many open questions it posted in the chats (step 5 below).
#
# Save and reset are for a demo environment's own server only: a named server, instance <inst>, of a
# stack whose site.kind is demo. render.mjs renders this script for no other server. The script also
# refuses, and changes nothing, on RC, the cluster's own server, where the team works: a server with no
# instance, or with RC's folder, job or port. It refuses on a server of any other kind too.
#
# <dir> is a save's folder: a real folder directly in /var/root/demo-saves/<inst>, root's own, mode 700.
# The save is <dir>/rc. Each <program> is a listed program: the name of an entry in site.json's
# recursicachat.services that has a "job". A save holds what rc-clear copies aside, and the listed
# programs' Kev labels:
#
#   circlechat.db         the database: a whole, checked copy (rc-clear.mjs copy)
#   files/                the stored files
#   agents/, agents.list  each agent's Watch view and working folder, and their list
#   hermes-<volume>.tar   each Hermes agent's history (rc-clear.mjs HERMES_HISTORY)
#   state-<name>/         each listed program's state folder
#   kev-labels-<name>/    each listed program's Kev label folder, when it has one
#   manifest.txt          written last: one line for each file, with its SHA-256, size and path, and
#                         a line "program <name>" for each listed program. A save with no manifest
#                         is not whole, and restore refuses it.
#
# The pause. Both commands refuse, and change nothing, unless a pause file belongs to root, with one
# name (a hard link is not root's pause), and each listed program has paused. The environment's
# programs hold at their environment's pause, /opt/recursica-runs/<inst>/pause, or at the Mac's,
# /opt/recursica-runs/pause, and write their marks in /opt/recursica-runs/<inst>/ (the harness's
# core/pause). Either pause file counts. A program has paused when /opt/recursica-runs/<inst>/<name>.paused,
# one line of JSON { "service", "pid", "since", "held" }, names a process that runs. The program writes
# the file when its step has ended, so rc-snapshot never stops a listed program in the middle of a step.
# A listed program that launchd does not run has no step to end, and needs no file: a restore that
# failed after its stop leaves the programs stopped, and the same restore then runs again.
#
# save:
# 1. Check, before anything changes: the programs, the pause, the save's folder, the setup, and the
#    database's tables (rc-clear.mjs tables).
# 2. Stop each program, then the server, and wait until no agent's engine runs, as rc-clear does.
# 3. Copy into <dir>/rc, each part read by the account that owns it, and write the manifest last.
# 4. Start the server, wait for /healthz, then start each program.
# A failure in step 2 or 3 removes <dir>/rc and starts everything again.
#
# restore:
# 1. Check, as for a save. The save must also be whole: each file's size and SHA-256 match the
#    manifest, and the manifest names the listed programs, no more and no fewer.
# 2. Stop, as for a save.
# 3. Copy the current work and the listed programs' state to /var/root/rc-work-<time>/, the same way a
#    save is made, manifest included. Then delete the copies older than 7 days, as rc-clear does.
# 4. Put the save in place, each part written by the account that owns it:
#    - the database, through a temporary file and a rename, with its -wal and -shm removed;
#    - the stored files: the server's stored files (f_*) go, and the save's come back;
#    - each agent's Watch view and working folder: emptied, then the save's come back;
#    - each Hermes agent's history: emptied, then the save's unpacked, in a container with no network;
#    - each listed program's state folder and Kev label folder: emptied, then the save's files come
#      back. The folder stays, with its owner and mode. A state file gets mode 0600, and a Kev label
#      file 0640, as the harness's installer makes them.
# 5. Post each open question the chats lack, while the server is still stopped: the server's CLI
#    command post-open-questions, run as root as kit/rc-cli.sh runs it. The server looks back only 5
#    minutes at its start, and the save's questions are older, so without this an agent's open
#    question would show only on the Board. The CLI opens the saved database itself, as the data
#    folder's owner, and posts each question once, as the server would have. With the server stopped,
#    nothing else posts at the same time, and pages load the messages with everything else. A question
#    asked less than 30 seconds before this step, as in a save made just before, is left to the
#    server, which looks back 5 minutes at its start. The command prints counts only: the log gets its line, and the summary line says how
#    many it posted. An older server's CLI has no such command: the script reads the CLI's file first,
#    runs nothing, and says so. This step never fails the restore.
# 6. Start the server, wait for /healthz, then start each program.
# A failure in step 1 changes nothing. A failure in step 2, 3, 4 or 6 starts nothing: the summary
# names the step and the copy made in step 3, and the exit code is 3. Run the same restore again: it
# puts every file in place again.
#
# Programs that aren't listed are stopped and started, as rc-clear does, and their state stays.
# rc-snapshot refuses while rc-deploy or rc-clear runs, and rc-clear refuses while rc-snapshot runs.
# Root writes only in /var/root and the log. The server's account writes in the data folder, and each
# program's account in its own folders.
#
# Exit codes: 0 done; 1 refused, or failed with everything started again; 2 a usage error; 3 failed,
# with the server or the programs stopped.
set -uo pipefail
umask 077

BASE=@RC_BASE@
ACCOUNT=@RC_ACCOUNT@
NODE=@RC_BASE@/node/v24.22.3/bin/node
LABEL=@RC_LABEL@
DAEMONS=/Library/LaunchDaemons
COPIES=/var/root
SAVES=/var/root/demo-saves
RUNS=/opt/recursica-runs
ROOT_UID=0
# The server's instance, from its commands' suffix (-<inst>): empty for RC, the cluster's own server.
INSTANCE="@RC_SUFFIX@"
INSTANCE="${INSTANCE#-}"
# The kind of the server's stack, site.kind: only a demo's server is saved and reset.
KIND="@SITE_KIND@"
LOG=@RC_LOG@/rc-snapshot.log
URL=http://127.0.0.1:@RC_PORT@
# One "<name>:<launchd job>:<account>:<state folder>:<Kev label folder>" for each program, with a
# space between two. A folder the program does not have is empty.
PROGRAMS="@PROGRAMS@"
KEEP_DAYS=7
STOP_WAIT=30
HEALTH_WAIT=180
# The server's CLI and its vault key file, as run.sh reads it.
CLI=@RC_BASE@/app/server/src/cli.ts
KEY_FILE=@RC_ETC@/master.key
# The server's own Docker, where each agent's engine runs, and Hermes's own image, for the short
# containers that read and write a Hermes home, as in rc-clear.sh.
HERMES_IMAGE=circlechat/engine-hermes:latest
# RC, the cluster's own server, by its folder, job or port as rendered here. A test's settings below
# never change the answer, so a script filled with RC's names refuses whatever instance it is told.
RC_OWN=""
case "$BASE" in /opt/recursicachat | /opt/recursicachat/) RC_OWN=1 ;; esac
[ "$LABEL" != io.recursica.recursicachat ] || RC_OWN=1
[ "$URL" != http://127.0.0.1:3100 ] || RC_OWN=1
if [ -n "${RC_SNAPSHOT_TEST:-}" ]; then
  # The kit's tests, as any account, with stand-ins for launchctl, curl and docker: never the real
  # server's job, port or folders. The test's own account stands in for root. sudo hands a command
  # none of the caller's settings, so sudo rc-snapshot@RC_SUFFIX@ never takes this branch.
  BASE="$RC_SNAPSHOT_BASE" NODE="$RC_SNAPSHOT_NODE" TOOL="$RC_SNAPSHOT_TOOL" LABEL=test.rc-snapshot URL=http://127.0.0.1:9
  DAEMONS="$RC_SNAPSHOT_BASE/daemons" COPIES="$RC_SNAPSHOT_BASE/copies" LOG="$RC_SNAPSHOT_BASE/rc-snapshot.log"
  SAVES="$RC_SNAPSHOT_SAVES" RUNS="$RC_SNAPSHOT_RUNS" ROOT_UID="${RC_SNAPSHOT_ROOT_UID:-$(id -u)}" INSTANCE="${RC_SNAPSHOT_INSTANCE:-}" KIND="${RC_SNAPSHOT_KIND:-}"
  PROGRAMS="${RC_SNAPSHOT_PROGRAMS:-}" STOP_WAIT="${RC_SNAPSHOT_STOP_WAIT:-3}" HEALTH_WAIT="${RC_SNAPSHOT_HEALTH_WAIT:-4}"
  CLI="${RC_SNAPSHOT_CLI:-$RC_SNAPSHOT_BASE/app/server/src/cli.ts}" KEY_FILE="${RC_SNAPSHOT_KEY_FILE:-$RC_SNAPSHOT_BASE/master.key}"
  as() { shift; "$@"; }
  dk() { "${RC_SNAPSHOT_DOCKER:-false}" "$@"; }
elif [ "$(id -u)" = 0 ]; then
  export PATH=/usr/bin:/bin:/usr/sbin:/sbin
  TOOL="$BASE/bin/rc-clear.mjs"
  # Runs a command as an account: as <account> <command> [args...]
  as() { local who="$1"; shift; sudo -u "$who" -H "$@"; }
  # Runs Docker's command as the server's account: dk <docker arguments...>
  dk() { sudo -u "$ACCOUNT" -H /usr/bin/env HOME=@RC_BASE@/home DOCKER_HOST=unix://@RC_BASE@/home/.colima/@RC_PROFILE@/docker.sock /opt/recursica-tools/bin/docker "$@"; }
  mkdir -p "$(dirname "$LOG")"
else
  echo "rc-snapshot: run it with sudo"
  exit 2
fi
# Save and reset are for a demo environment's own server only. RC, the cluster's own server, has no
# instance, and the team works on it: a restore there would wipe the team's work.
if [ -z "$INSTANCE" ] || [ -n "$RC_OWN" ]; then
  echo "rc-snapshot: REFUSED. The server is RC, the cluster's own server, where the team works. Save and reset are for a demo environment's server only: run sudo rc-snapshot-<env>. Nothing changed."
  exit 1
fi
[[ "$INSTANCE" =~ ^[a-z][a-z0-9]{1,15}$ ]] || { echo "rc-snapshot: the instance \"$INSTANCE\" is not a name"; exit 2; }
[ "$KIND" = demo ] || { echo "rc-snapshot: REFUSED. The server $INSTANCE belongs to a stack of kind \"$KIND\". Save and reset are for a demo environment's server only. Nothing changed."; exit 1; }
# The environment's pause folder and saves: its own.
OWN_RUNS="$RUNS/$INSTANCE"
SAVES="$SAVES/$INSTANCE"
DATA="$BASE/data"
DB="$DATA/circlechat.db"
# A short container on a Hermes volume, with no network, that reads its standard input:
# hermes_in <volume> <ro|rw> <script> [args...]. The volume is mounted at /v, so the home is /v/home.
# The script reads its arguments as "$@".
hermes_in() {
  local v="$1" mode="$2" script="$3"; shift 3
  local mount="$v:/v"; [ "$mode" = rw ] || mount="$v:/v:ro"
  dk run --rm -i --network none --read-only --user 0:0 -v "$mount" --entrypoint /bin/sh "$HERMES_IMAGE" -c "$script" sh "$@"
}
# The folders rc-clear and rc-snapshot make in $COPIES, and no other folder: rc-work-<date>-<time>,
# and for rc-snapshot also rc-work-<date>-<time>-<1 to 9>.
COPY_NAME='rc-work-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]'
# A file's SHA-256, from its standard input.
if command -v shasum >/dev/null 2>&1; then sha() { shasum -a 256 | cut -d' ' -f1; }; else sha() { sha256sum | cut -d' ' -f1; }; fi
# An account must be able to read the folder its commands start in.
cd / || exit 2
log() { echo "$(date -u +%FT%TZ) $1" >> "$LOG"; }
usage() { echo "usage: rc-snapshot save|restore <dir> <program>..."; exit 2; }

CMD="${1:-}"
case "$CMD" in save | restore) ;; *) usage ;; esac
[ $# -ge 3 ] || usage
DIR="${2%/}"
shift 2

LOCK="$BASE/.rc-snapshot.lock"
[ ! -e "$BASE/.rc-deploy.lock" ] || { echo "rc-snapshot: rc-deploy is running. Nothing changed."; exit 1; }
[ ! -e "$BASE/.rc-clear.lock" ] || { echo "rc-snapshot: rc-clear is running. Nothing changed."; exit 1; }
mkdir "$LOCK" 2>/dev/null || { echo "rc-snapshot: another rc-snapshot is running (or $LOCK was left behind: remove it if not)"; exit 1; }
TMPDB="" RC="" MADE="" ASIDE=""
cleanup() {
  [ -z "$TMPDB" ] || as "$ACCOUNT" rm -f "$TMPDB" >> "$LOG" 2>&1
  rmdir "$LOCK" 2>/dev/null
}
trap cleanup EXIT
log "rc-snapshot $CMD $DIR $*"

# Each agent's Watch view and working folder, as paths inside the data folder, one a line, as in
# rc-clear.sh: agents/<id>/session.log.jsonl and agents/<id>/home/work. Never a link.
AGENT_WORK='cd "$1" || exit 1
for a in agents/*; do
  [ -d "$a" ] && [ ! -L "$a" ] || continue
  if [ -f "$a/session.log.jsonl" ] && [ ! -L "$a/session.log.jsonl" ]; then echo "$a/session.log.jsonl"; fi
  if [ -d "$a/home/work" ] && [ ! -L "$a/home" ] && [ ! -L "$a/home/work" ]; then echo "$a/home/work"; fi
done'
agent_work() { as "$ACCOUNT" /bin/sh -c "$AGENT_WORK" sh "$DATA"; }
# Prints the first link on the way to each path inside the data folder, and fails, when there is one.
LINKS='cd "$1" || exit 1
shift
for p in "$@"; do
  a="${p%/session.log.jsonl}"
  a="${a%/home/work}"
  for q in agents "$a" "$a/home" "$p"; do
    if [ -L "$q" ]; then echo "$q"; exit 3; fi
  done
done'

# One program's values, from its entry in $PROGRAMS.
program() { IFS=: read -r name job account state labels <<<"$1"; }
loaded() { launchctl print "system/$1" >/dev/null 2>&1; }
answers() { [ "$(curl -fsS -m 2 "$URL/healthz" 2>/dev/null)" = ok ]; }
# A program's folder: a real folder, not a link, that belongs to the program's account.
folder_ok() { as "$1" test -d "$2" && ! as "$1" test -L "$2" && as "$1" test -O "$2"; }
# How many files a folder holds, counted by the account that owns the folder.
files_in() { as "$1" find "$2" -type f 2>/dev/null | wc -l | tr -d ' '; }
# Whether a process runs. kill -0 sends no signal; "not permitted" means it runs as another account.
runs() {
  local e
  e="$(kill -0 "$1" 2>&1)" && return 0
  [[ "$e" == *"ot permitted"* ]]
}
# Whether a file or folder belongs to root: owned <path>, with find's extra tests after it.
owned() { local p="$1"; shift; [ -n "$(find "$p" -maxdepth 0 -user "$ROOT_UID" "$@" 2>/dev/null)" ]; }
# "1 agent" or "2 agents".
say() { if [ "$1" = 1 ]; then echo "1 $2"; else echo "$1 ${3:-$2s}"; fi; }

# Before the stop: nothing changed.
refuse() {
  log "REFUSED: $1"
  echo "rc-snapshot: REFUSED. $1 Nothing changed."
  exit 1
}
before() {
  log "FAILED at $1: $2"
  echo "rc-snapshot: FAILED at $1: $2. Nothing changed. Log: $LOG"
  exit 1
}

# 1. Check, before anything changes.
# The listed programs: each one a program from site.json, once.
ENTRIES="" NAMES=""
for n in "$@"; do
  [[ "$n" =~ ^[a-z][a-z0-9-]{1,39}$ ]] || refuse "\"$n\" is not a program's name."
  case " $NAMES " in *" $n "*) refuse "$n is listed twice." ;; esac
  found=""
  for p in $PROGRAMS; do
    program "$p"
    [ "$name" != "$n" ] || found="$p"
  done
  [ -n "$found" ] || refuse "$n is not a program in site.json's recursicachat.services with a job."
  ENTRIES="${ENTRIES:+$ENTRIES }$found" NAMES="${NAMES:+$NAMES }$n"
done
# The pause: a file only root can make, and each listed program's mark that its step has ended. The
# environment's own pause comes first; the Mac's holds its programs too.
PAUSE="$RUNS/pause"
if [ -e "$OWN_RUNS/pause" ] || [ -L "$OWN_RUNS/pause" ] || [ ! -e "$PAUSE" ]; then PAUSE="$OWN_RUNS/pause"; fi
[ -f "$PAUSE" ] && [ ! -L "$PAUSE" ] || refuse "There is no pause: $PAUSE is missing, or is not a file."
owned "$PAUSE" || refuse "$PAUSE does not belong to root, so it pauses nothing."
owned "$PAUSE" -links 1 || refuse "$PAUSE has a second name, a hard link, so it pauses nothing."
PID_RE='"pid"[[:space:]]*:[[:space:]]*([1-9][0-9]*)'
for p in $ENTRIES; do
  program "$p"
  if ! loaded "$job"; then
    log "$name does not run, so it has no step to end"
    continue
  fi
  mark="$OWN_RUNS/$name.paused"
  [ -f "$mark" ] && [ ! -L "$mark" ] || refuse "$name has not paused yet: there is no $mark. Wait for its step to end."
  line="$(head -c 4096 "$mark" | head -n 1)"
  [[ "$line" =~ $PID_RE ]] || refuse "$mark names no process."
  pid="${BASH_REMATCH[1]}"
  runs "$pid" || refuse "$name has not paused: the process $pid that $mark names does not run."
done
# The save's folder.
case "$DIR" in "$SAVES"/*) ;; *) refuse "$DIR is not a folder in $SAVES." ;; esac
[[ "${DIR#"$SAVES"/}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || refuse "$DIR is not a folder directly in $SAVES."
[ -d "$SAVES" ] && [ ! -L "$SAVES" ] && owned "$SAVES" || refuse "$SAVES is missing, is a link, or does not belong to root."
[ -d "$DIR" ] && [ ! -L "$DIR" ] || refuse "$DIR is missing, or is not a real folder."
owned "$DIR" -perm 700 || refuse "$DIR must belong to root, with mode 700."
RC="$DIR/rc"
if [ "$CMD" = save ]; then
  [ ! -e "$RC" ] && [ ! -L "$RC" ] || refuse "$DIR holds a save already: $RC."
else
  [ -d "$RC" ] && [ ! -L "$RC" ] && [ -f "$RC/manifest.txt" ] && [ ! -L "$RC/manifest.txt" ] || refuse "$RC is not a whole save: it has no manifest.txt."
fi
# The setup.
[ -f "$DB" ] || before "start" "no database at $DB"
[ -x "$NODE" ] || before "start" "no Node at $NODE"
[ -f "$TOOL" ] || before "start" "no $TOOL"
[ -f "$DAEMONS/$LABEL.plist" ] || before "start" "no $DAEMONS/$LABEL.plist"
for p in $PROGRAMS; do
  program "$p"
  [ -f "$DAEMONS/$job.plist" ] || before "start" "$name has no $DAEMONS/$job.plist"
done
for p in $ENTRIES; do
  program "$p"
  [ -z "$state" ] || folder_ok "$account" "$state" || before "start" "$name's state folder $state is missing, is a link, or does not belong to $account"
  [ -z "$labels" ] || folder_ok "$account" "$labels" || before "start" "$name's Kev label folder $labels is missing, is a link, or does not belong to $account"
done
for d in files agents; do
  ! as "$ACCOUNT" test -L "$DATA/$d" || before "start" "$DATA/$d is a link"
done
found="$(as "$ACCOUNT" "$NODE" "$TOOL" tables "$DB" 2>> "$LOG")"
case $? in
  0) ;;
  3) refuse "$found" ;;
  *) before "check" "could not read the database (the log says why)" ;;
esac
log "the database holds $(sed -n 's/^work //p' <<<"$found"); and $(sed -n 's/^kept //p' <<<"$found")"
listed="$(as "$ACCOUNT" "$NODE" "$TOOL" hermes "$DB" 2>> "$LOG")" || before "check" "could not list the Hermes agents (the log says why)"
HISTORY="$(as "$ACCOUNT" "$NODE" "$TOOL" history 2>> "$LOG")" || before "check" "could not read rc-clear.mjs's Hermes list"

# The server's CLI, as root, as kit/rc-cli.sh runs it: server_cli <command> [args...]. It starts with
# a clean environment, as run.sh starts the server. Root reads the vault key from its file and hands it
# over in CIRCLECHAT_MASTER_KEY: never in an argument. A root-only command switches to the data
# folder's owner itself.
CLI_SCRIPT='k="$1"; d="$2"; shift 2
[ -r "$k" ] || { echo "The vault key file $k is missing, or root cannot read it." >&2; exit 2; }
CIRCLECHAT_MASTER_KEY="$(cat "$k")" || exit 2
export CIRCLECHAT_MASTER_KEY
CIRCLECHAT_DATA="$d"; export CIRCLECHAT_DATA
exec "$@"'
server_cli() { /usr/bin/env -i PATH=/usr/bin:/bin /bin/sh -c "$CLI_SCRIPT" rc-cli "$KEY_FILE" "$DATA" "$NODE" "$CLI" "$@"; }

# Each file under a folder, one line each: "<SHA-256> <bytes> <path>", sorted, manifest.txt left out.
manifest_of() {
  (cd "$1" && find . -type f ! -path ./manifest.txt -print0) | while IFS= read -r -d '' f; do
    case "$f" in *$'\n'*) echo "a file's name holds a line break: $f" >&2; exit 1 ;; esac
    printf '%s %s %s\n' "$(sha < "$1/$f")" "$(wc -c < "$1/$f" | tr -d ' ')" "${f#./}" || exit 1
  done | LC_ALL=C sort
}

# A restore: the save, and whether the server's folders can take it.
SAVED_WORKED="" SAVED_VOLUMES=""
if [ "$CMD" = restore ]; then
  want="$(grep -v '^program ' "$RC/manifest.txt" | LC_ALL=C sort)"
  have="$(manifest_of "$RC" 2>> "$LOG")" || before "check" "could not read the save in $RC (the log says why)"
  [ "$want" = "$have" ] || refuse "The save in $RC is not whole: a file is missing or extra, or its size or SHA-256 differs from manifest.txt."
  saved="$(sed -n 's/^program //p' "$RC/manifest.txt" | LC_ALL=C sort | tr '\n' ' ')"
  [ "$saved" = "$(printf '%s\n' "$@" | LC_ALL=C sort | tr '\n' ' ')" ] || refuse "The save in $RC is of the programs ${saved% }, not of the programs listed."
  [ -f "$RC/circlechat.db" ] && [ -f "$RC/agents.list" ] || refuse "The save in $RC has no circlechat.db or no agents.list."
  for p in $ENTRIES; do
    program "$p"
    if [ -n "$state" ] && [ ! -d "$RC/state-$name" ]; then refuse "$name has a state folder now, and the save holds none."; fi
    if [ -z "$state" ] && [ -e "$RC/state-$name" ]; then refuse "The save holds $name's state, and $name has no state folder now."; fi
    if [ -n "$labels" ] && [ ! -d "$RC/kev-labels-$name" ]; then refuse "$name has a Kev label folder now, and the save holds none."; fi
    if [ -z "$labels" ] && [ -e "$RC/kev-labels-$name" ]; then refuse "The save holds $name's Kev labels, and $name has no Kev label folder now."; fi
  done
  ! grep -qvE '^agents/[^/ ]+/(session\.log\.jsonl|home/work)$' "$RC/agents.list" || refuse "The save's agents.list holds a line that is not an agent's Watch view or working folder."
  SAVED_WORKED="$(cat "$RC/agents.list")"
  if [ -n "$SAVED_WORKED" ]; then
    # shellcheck disable=SC2086 # one path a line, with no space in it
    link="$(as "$ACCOUNT" /bin/sh -c "$LINKS" sh "$DATA" $SAVED_WORKED 2>> "$LOG")" || refuse "$DATA/${link:-agents} is a link, so the save's Watch views and working folders can't go back."
  fi
  for t in "$RC"/hermes-*.tar; do
    [ -f "$t" ] || continue
    v="${t##*/hermes-}" v="${v%.tar}"
    [[ "$v" =~ ^cc-[a-z0-9]+-hermes$ ]] || refuse "The save holds $t, which is not a Hermes volume's history."
    SAVED_VOLUMES="${SAVED_VOLUMES:+$SAVED_VOLUMES }$v"
  done
fi
# Each Hermes agent's volume that exists now: an agent that never ran has none yet.
VOLUMES=""
if [ -n "$listed$SAVED_VOLUMES" ]; then
  dk version >/dev/null 2>> "$LOG" || before "check" "the server's Docker does not answer, so no Hermes history can be read or written"
  for v in $listed; do
    if dk volume inspect "$v" >/dev/null 2>&1; then VOLUMES="${VOLUMES:+$VOLUMES }$v"; fi
  done
  for v in $SAVED_VOLUMES; do
    dk volume inspect "$v" >/dev/null 2>&1 || refuse "The save holds the Hermes history of $v, and the server's Docker has no such volume."
  done
fi

# After the stop. A save that fails removes its folder and starts everything again; a restore that
# fails starts nothing.
back() {
  local why="$1: $2" up
  log "FAILED at $why; nothing was saved"
  [ -z "$TMPDB" ] || as "$ACCOUNT" rm -f "$TMPDB" >> "$LOG" 2>&1
  TMPDB=""
  [ -z "$MADE" ] || rm -rf "$RC"
  if up="$(start_all)"; then
    log "the server and the programs were started again"
    echo "rc-snapshot: FAILED at $why. Nothing was saved; the server and the programs were started again. Log: $LOG"
    exit 1
  fi
  log "the restart failed too: $up"
  echo "rc-snapshot: FAILED at $why. Nothing was saved, and the restart failed too ($up). Log: $LOG"
  exit 3
}
stay() {
  local why="$1: $2" copy="No copy of the state before the restore was made."
  log "FAILED at $why; nothing was started"
  [ -z "$TMPDB" ] || as "$ACCOUNT" rm -f "$TMPDB" >> "$LOG" 2>&1
  TMPDB=""
  if [ -n "$ASIDE" ] && [ -f "$ASIDE/manifest.txt" ]; then
    copy="The copy of the state before the restore is $ASIDE."
  elif [ -n "$ASIDE" ]; then
    copy="The copy of the state before the restore, $ASIDE, is not whole."
  fi
  if [ "$1" = start ]; then
    echo "rc-snapshot: FAILED at $why. The save is in place, and the server or a program did not start. $copy Log: $LOG"
  else
    echo "rc-snapshot: FAILED at $why. The restore stopped the server and the programs, and started nothing again. Run the same restore again: it puts every file in place again. $copy Log: $LOG"
  fi
  exit 3
}
fail() { if [ "$CMD" = save ]; then back "$@"; else stay "$@"; fi; }

# Stops one job, and waits until launchd no longer has it.
stop() {
  local i
  launchctl bootout "system/$1" >> "$LOG" 2>&1 || log "$1 was not running, or is still stopping"
  for ((i = 0; i < STOP_WAIT; i++)); do
    loaded "$1" || return 0
    sleep 1
  done
  return 1
}
# Starts one job, unless launchd has it.
start() { loaded "$1" || launchctl bootstrap system "$DAEMONS/$1.plist" >> "$LOG" 2>&1; }
# Starts the server, waits for /healthz, then starts each program. Prints why it failed.
start_all() {
  local i p
  start "$LABEL" || { echo "launchd did not start the server"; return 1; }
  for ((i = 0; i < HEALTH_WAIT; i += 2)); do
    answers && break
    sleep 2
  done
  answers || { echo "/healthz did not answer ok within ${HEALTH_WAIT}s"; return 1; }
  for p in $PROGRAMS; do
    program "$p"
    start "$job" || { echo "launchd did not start $name"; return 1; }
  done
}

# Copies the work and the listed programs' state into a folder only root opens, and writes the
# manifest last: copy_into <folder>. Each account writes a stream, and root saves the stream.
# Sets the counts for the summary line.
copy_into() {
  local to="$1" size here entries want lines v p
  TMPDB="$DATA/.rc-snapshot-$STAMP.db"
  size="$(as "$ACCOUNT" "$NODE" "$TOOL" copy "$DB" "$TMPDB" 2>> "$LOG")" || fail "copy" "could not copy the database (the log says why)"
  as "$ACCOUNT" cat "$TMPDB" > "$to/circlechat.db" 2>> "$LOG" || fail "copy" "could not save the database's copy"
  [ "$(wc -c < "$to/circlechat.db" | tr -d ' ')" = "$size" ] || fail "copy" "the database's copy is not whole"
  as "$ACCOUNT" rm -f "$TMPDB" >> "$LOG" 2>&1
  TMPDB=""
  STORED=0
  if as "$ACCOUNT" test -d "$DATA/files"; then
    as "$ACCOUNT" tar -C "$DATA" -cf - files 2>> "$LOG" | tar -C "$to" -xf - 2>> "$LOG" || fail "copy" "could not copy the stored files"
    STORED="$(files_in "$ACCOUNT" "$DATA/files")"
    [ "$(find "$to/files" -type f | wc -l | tr -d ' ')" = "$STORED" ] || fail "copy" "the stored files' copy is not whole"
  fi
  # The agents' Watch views and working folders, under agents/ in the copy, and their list.
  local worked="" n=0
  if as "$ACCOUNT" test -d "$DATA/agents"; then
    worked="$(agent_work 2>> "$LOG")" || fail "copy" "could not list the agents' Watch views and working folders"
  fi
  { [ -z "$worked" ] || printf '%s\n' "$worked"; } > "$to/agents.list" || fail "copy" "could not write the list of Watch views and working folders"
  if [ -n "$worked" ]; then
    # shellcheck disable=SC2086 # one path a line, with no space in it
    as "$ACCOUNT" tar -C "$DATA" -cf - $worked 2>> "$LOG" | tar -C "$to" -xf - 2>> "$LOG" || fail "copy" "could not copy the agents' Watch views and working folders"
    # shellcheck disable=SC2086
    n="$(as "$ACCOUNT" /bin/sh -c 'cd "$1" && shift && find "$@" -type f | wc -l' sh "$DATA" $worked 2>> "$LOG" | tr -d ' ')"
    [ "$(find "$to/agents" -type f | wc -l | tr -d ' ')" = "$n" ] || fail "copy" "the copy of the agents' Watch views and working folders is not whole"
  fi
  AGENTS="$(sed -n 's#^agents/\([^/]*\)/.*#\1#p' <<<"$worked" | sort -u | grep -c . || true)"
  # Each Hermes agent's history, as hermes-<volume>.tar, from a read-only container.
  HERMES=0
  for v in $VOLUMES; do
    # shellcheck disable=SC2016,SC2086 # the container's shell reads its own arguments; one entry a word
    here="$(hermes_in "$v" ro 'cd /v/home 2>/dev/null || exit 0; for p in "$@"; do [ -e "$p" ] || [ -L "$p" ] && echo "$p"; done; exit 0' $HISTORY < /dev/null 2>> "$LOG")" ||
      fail "copy" "could not read the Hermes home in $v"
    [ -n "$here" ] || continue
    entries="$(tr '\n' ' ' <<<"$here")"
    # shellcheck disable=SC2016,SC2086
    hermes_in "$v" ro 'cd /v/home && tar -cf - -- "$@"' $entries < /dev/null > "$to/hermes-$v.tar" 2>> "$LOG" || fail "copy" "could not copy the Hermes history in $v"
    # shellcheck disable=SC2016,SC2086
    want="$(hermes_in "$v" ro 'cd /v/home && find "$@" ! -type d | wc -l' $entries < /dev/null 2>> "$LOG" | tr -d ' ')"
    [ "$(tar -tf "$to/hermes-$v.tar" 2>> "$LOG" | grep -cv '/$' || true)" = "$want" ] || fail "copy" "the copy of the Hermes history in $v is not whole"
    HERMES=$((HERMES + 1))
  done
  # Each listed program's state folder and Kev label folder, read by the program's account.
  for p in $ENTRIES; do
    program "$p"
    if [ -n "$state" ]; then
      mkdir -m 700 "$to/state-$name" 2>> "$LOG" || fail "copy" "could not make a folder for $name's state"
      as "$account" tar -C "$state" -cf - . 2>> "$LOG" | tar -C "$to/state-$name" -xf - 2>> "$LOG" || fail "copy" "could not copy $name's state"
      [ "$(find "$to/state-$name" -type f | wc -l | tr -d ' ')" = "$(files_in "$account" "$state")" ] || fail "copy" "the copy of $name's state is not whole"
    fi
    if [ -n "$labels" ]; then
      mkdir -m 700 "$to/kev-labels-$name" 2>> "$LOG" || fail "copy" "could not make a folder for $name's Kev labels"
      as "$account" tar -C "$labels" -cf - . 2>> "$LOG" | tar -C "$to/kev-labels-$name" -xf - 2>> "$LOG" || fail "copy" "could not copy $name's Kev labels"
      [ "$(find "$to/kev-labels-$name" -type f | wc -l | tr -d ' ')" = "$(files_in "$account" "$labels")" ] || fail "copy" "the copy of $name's Kev labels is not whole"
    fi
  done
  # The manifest, last.
  lines="$(manifest_of "$to" 2>> "$LOG")" || fail "copy" "could not write the manifest (the log says why)"
  {
    printf '%s\n' "$lines"
    for p in $NAMES; do echo "program $p"; done
  } > "$to/manifest.txt.new" && mv -f "$to/manifest.txt.new" "$to/manifest.txt" || fail "copy" "could not write the manifest"
  BYTES="$size"
  log "copied the database ($size bytes), $(say "$STORED" "stored file"), the Watch view and working folder of $(say "$AGENTS" agent), the Hermes history of $(say "$HERMES" agent), and the state of ${NAMES// /, } to $to"
}

# Writes the files of a folder in a save into an account's folder, as that account, and leaves the
# folder itself as it is: put <from> <account> <to>.
put() {
  local from="$1" who="$2" to="$3" f n=0
  local names=()
  while IFS= read -r -d '' f; do
    names[n]="$f"
    n=$((n + 1))
  done < <(cd "$from" && find . -mindepth 1 -maxdepth 1 -print0)
  [ "$n" != 0 ] || return 0
  (cd "$from" && tar -cf - "${names[@]}") 2>> "$LOG" | as "$who" tar -C "$to" -xf - 2>> "$LOG"
}

# 2. Stop each program, then the server.
log "stopping the programs, then the server"
for p in $PROGRAMS; do
  program "$p"
  stop "$job" || fail "stop" "$name did not stop within ${STOP_WAIT}s"
done
stop "$LABEL" || fail "stop" "the server did not stop within ${STOP_WAIT}s"
! answers || fail "stop" "the server still answers"
# Each engine is a container the server started, with the agent's id as a label. It stops with the
# server; a Hermes home is touched only once none runs.
if [ -n "$VOLUMES$SAVED_VOLUMES" ]; then
  for ((i = 0; i < STOP_WAIT; i++)); do
    [ -n "$(dk ps -q --filter label=circlechat.agent 2>> "$LOG")" ] || break
    sleep 1
  done
  [ -z "$(dk ps -q --filter label=circlechat.agent 2>> "$LOG")" ] || fail "stop" "an agent's engine still runs after ${STOP_WAIT}s"
fi
STAMP="$(date +%Y%m%d-%H%M%S)"
STARTED=""
for p in $PROGRAMS; do
  program "$p"
  STARTED="${STARTED:+$STARTED, }$name"
done

if [ "$CMD" = save ]; then
  # 3. Copy into <dir>/rc.
  mkdir -m 700 "$RC" 2>> "$LOG" || back "copy" "could not make $RC"
  MADE=1
  copy_into "$RC"
  # 4. Start the server, then each program.
  what="the database ($BYTES bytes), $(say "$STORED" "stored file"), the Watch view and working folder of $(say "$AGENTS" agent), the Hermes history of $(say "$HERMES" agent), and the state of ${NAMES// /, }"
  if ! up="$(start_all)"; then
    log "saved $what to $RC; the start failed: $up"
    echo "rc-snapshot: saved $what to $RC. FAILED at start: $up. Log: $LOG"
    exit 3
  fi
  line="rc-snapshot: saved $what to $RC. The server answers ok${STARTED:+; started $STARTED}."
  log "$line"
  echo "$line"
  exit 0
fi

# 3. Copy the current state aside, then delete the copies older than $KEEP_DAYS days. A copy made in the
# same second, by an earlier restore that failed, keeps its name: this one gets -1, -2 and on.
try="$COPIES/rc-work-$STAMP" n=1
until mkdir -m 700 "$try" 2>> "$LOG"; do
  [ "$n" -lt 10 ] || stay "copy" "could not make $try"
  try="$COPIES/rc-work-$STAMP-$n" n=$((n + 1))
done
ASIDE="$try"
copy_into "$ASIDE"
pruned=0
while IFS= read -r old; do
  [ -n "$old" ] && [ "$old" != "$ASIDE" ] || continue
  rm -rf "$old" && pruned=$((pruned + 1)) && log "deleted the copy $old, older than $KEEP_DAYS days"
done < <(find "$COPIES" -maxdepth 1 -type d \( -name "$COPY_NAME" -o -name "$COPY_NAME-[0-9]" \) -mmin "+$((KEEP_DAYS * 1440))" 2>> "$LOG")

# 4. Put the save in place.
log "putting $RC in place"
# The database: a temporary file, then a rename, as the server's account. The old -wal and -shm go.
as "$ACCOUNT" /bin/sh -c 'cat > "$1.rc-snapshot" && rm -f "$1-wal" "$1-shm" && mv -f "$1.rc-snapshot" "$1"' sh "$DB" < "$RC/circlechat.db" >> "$LOG" 2>&1 ||
  stay "database" "could not put the saved database in place"
[ "$(as "$ACCOUNT" cat "$DB" | sha)" = "$(sed -n 's/^\([0-9a-f]*\) [0-9]* circlechat\.db$/\1/p' "$RC/manifest.txt")" ] ||
  stay "database" "the database in place differs from the save's"
# The stored files: the server's go, and the save's come back.
if as "$ACCOUNT" test -d "$DATA/files"; then
  as "$ACCOUNT" find "$DATA/files" -type f -name 'f_*' -delete >> "$LOG" 2>&1 || stay "files" "could not remove the stored files"
fi
stored=0
if [ -d "$RC/files" ]; then
  tar -C "$RC" -cf - files 2>> "$LOG" | as "$ACCOUNT" tar -C "$DATA" -xf - 2>> "$LOG" || stay "files" "could not put the saved stored files back"
  stored="$(find "$RC/files" -type f | wc -l | tr -d ' ')"
fi
# Each agent's Watch view and working folder: emptied, then the save's come back. A working folder
# stays, with its mode.
if as "$ACCOUNT" test -d "$DATA/agents"; then
  now="$(agent_work 2>> "$LOG")" || stay "agents" "could not list the agents' Watch views and working folders"
  if [ -n "$now" ]; then
    # shellcheck disable=SC2086 # one path a line, with no space in it
    as "$ACCOUNT" /bin/sh -c 'cd "$1" && shift && for p in "$@"; do if [ -d "$p" ]; then find "$p" -mindepth 1 -delete || exit 1; else rm -f "$p" || exit 1; fi; done' sh "$DATA" $now >> "$LOG" 2>&1 ||
      stay "agents" "could not empty every agent's Watch view and working folder"
  fi
fi
if [ -n "$SAVED_WORKED" ]; then
  # shellcheck disable=SC2086
  (cd "$RC" && tar -cf - $SAVED_WORKED) 2>> "$LOG" | as "$ACCOUNT" tar -C "$DATA" -xf - 2>> "$LOG" ||
    stay "agents" "could not put the saved Watch views and working folders back"
fi
agents="$(sed -n 's#^agents/\([^/]*\)/.*#\1#p' <<<"$SAVED_WORKED" | sort -u | grep -c . || true)"
# Each Hermes agent's history: emptied in every volume, then the save's unpacked. A folder stays.
for v in $VOLUMES; do
  # shellcheck disable=SC2016,SC2086 # the container's shell reads its own arguments; one entry a word
  hermes_in "$v" rw 'cd /v/home || exit 1; for p in "$@"; do if [ -d "$p" ] && [ ! -L "$p" ]; then find "$p" -mindepth 1 -delete || exit 1; elif [ -e "$p" ] || [ -L "$p" ]; then rm -f -- "$p" || exit 1; fi; done' $HISTORY < /dev/null >> "$LOG" 2>&1 ||
    stay "hermes" "could not empty the Hermes history in $v"
done
hermes=0
for v in $SAVED_VOLUMES; do
  # shellcheck disable=SC2016
  hermes_in "$v" rw 'cd /v/home && tar -xpf -' < "$RC/hermes-$v.tar" >> "$LOG" 2>&1 || stay "hermes" "could not put the Hermes history in $v back"
  hermes=$((hermes + 1))
done
# Each listed program's state folder and Kev label folder: emptied, then the save's files come back,
# written by the program's account.
for p in $ENTRIES; do
  program "$p"
  if [ -n "$state" ]; then
    as "$account" find "$state" -mindepth 1 -delete >> "$LOG" 2>&1 || stay "state" "could not empty $name's state folder"
    put "$RC/state-$name" "$account" "$state" || stay "state" "could not put $name's state back"
    as "$account" find "$state" -type f -exec chmod 0600 {} + >> "$LOG" 2>&1 || stay "state" "could not set the mode of $name's state files"
    [ "$(files_in "$account" "$state")" = "$(find "$RC/state-$name" -type f | wc -l | tr -d ' ')" ] || stay "state" "$name's state folder does not hold the save's files"
  fi
  if [ -n "$labels" ]; then
    as "$account" find "$labels" -mindepth 1 -delete >> "$LOG" 2>&1 || stay "state" "could not empty $name's Kev label folder"
    put "$RC/kev-labels-$name" "$account" "$labels" || stay "state" "could not put $name's Kev labels back"
    as "$account" find "$labels" -type f -exec chmod 0640 {} + >> "$LOG" 2>&1 || stay "state" "could not set the mode of $name's Kev label files"
    [ "$(files_in "$account" "$labels")" = "$(find "$RC/kev-labels-$name" -type f | wc -l | tr -d ' ')" ] || stay "state" "$name's Kev label folder does not hold the save's files"
  fi
done

# 5. Post each open question the chats lack, before the server starts. The restore goes on whatever
# happens here. An older server's CLI doesn't name the command: it isn't run, since such a CLI would
# open the database as root before it found the command unknown. The CLI starts with a clean
# environment, as run.sh starts the server, so it reads agent voice (CIRCLECHAT_AGENT_VOICE) as the
# server does.
if [ ! -f "$CLI" ] || ! grep -qF post-open-questions "$CLI" 2>/dev/null; then
  log "the server's CLI has no post-open-questions, so no open question was posted"
  questions="The server's CLI has no post-open-questions, so no open question was posted."
else
  POSTED_RE='^posted ([0-9]+);'
  out="$(server_cli post-open-questions < /dev/null 2>> "$LOG")"
  code=$?
  if [ "$code" = 0 ] && [[ "$out" =~ $POSTED_RE ]]; then
    log "post-open-questions: $out"
    questions="Posted $(say "${BASH_REMATCH[1]}" "open question") in the chats that lacked them."
  else
    log "post-open-questions FAILED with exit $code${out:+: $out}"
    questions="Posting the open questions in the chats failed: the log says why."
  fi
fi

# 6. Start the server, then each program.
up="$(start_all)" || stay "start" "$up"
line="rc-snapshot: restored $RC: the database, $(say "$stored" "stored file"), the Watch view and working folder of $(say "$agents" agent), the Hermes history of $(say "$hermes" agent), and the state of ${NAMES// /, }. The server answers ok${STARTED:+; started $STARTED}. $questions The copy of the state before the restore is $ASIDE."
[ "$pruned" = 0 ] || line="$line Copies older than $KEEP_DAYS days deleted: $pruned."
log "$line"
echo "$line"
