#!/usr/bin/env bash
# Shared helpers for the kit. Sourced, never run. Works on Linux (GNU) and macOS (BSD).

OS="$(uname -s)"   # Linux | Darwin
# load_env_file: reads the rendered app.env, porter.env and tenant.env without running a value.
# shellcheck source=circlechat/kit/env-file.sh
. "$(dirname "${BASH_SOURCE[0]}")/env-file.sh"
# stack_dir and workspace_dir: the stack's folders, new names first (kit/stack-paths.sh).
# shellcheck source=circlechat/kit/stack-paths.sh
. "$(dirname "${BASH_SOURCE[0]}")/stack-paths.sh"
# setup_as, as_root and as_owner: who runs a setup's steps, the owner or, on a Mac, root (kit/setup-as.sh).
# shellcheck source=circlechat/kit/setup-as.sh
. "$(dirname "${BASH_SOURCE[0]}")/setup-as.sh"

# In-place sed that works with both GNU sed and BSD sed (macOS).
sedi() { if sed --version >/dev/null 2>&1; then sed -i "$@"; else sed -i '' "$@"; fi; }
sudo_sedi() { if sed --version >/dev/null 2>&1; then as_root sed -i "$@"; else as_root sed -i '' "$@"; fi; }

# Give the files a container mounts to the stack's owner, on a Mac only. Docker on a Mac runs in a
# VM, such as Colima's, and the VM reads the Mac's files as the owner, never as root. A file that
# root owns with mode 600 cannot be mounted there. On Linux, Docker runs as root, and root keeps the
# files. The modes stay the same. -h changes a symlink itself, never the file the symlink names.
# A script that runs as root, such as backup.sh, sets DOCKER_OWNER to the stack's owner, and a setup
# started by root gives the cluster's owner (kit/setup-as.sh). chown is
# called by its full path, because macOS keeps chown in /usr/sbin and a job's PATH can leave
# /usr/sbin out. The tests set CHOWN to a stand-in.
own_for_docker() { [ "$OS" = Darwin ] || return 0; as_root "${CHOWN:-/usr/sbin/chown}" -h -R "${DOCKER_OWNER:-$(kit_user)}" "$@"; }

# Stop unless the kit checkout is one root may run: outside the agents' workspace, and changed by
# the owner only (kit/check-kit.sh). Every script that runs as root, or installs a command that root
# runs, calls this first.
#   require_kit <kit folder> [<owner account>] [<owner home folder>]
require_kit() { bash "$(dirname "${BASH_SOURCE[0]}")/check-kit.sh" "$@" || exit 1; }

# Root's own copy of the kit (cluster/kit-export.mjs). Root's services run from KIT_RUN, through
# cluster/kit-run.sh, never from the owner's checkout, which the owner's account can change.
KIT_EXPORT_ROOT=/opt/recursica-kit
KIT_RUN="$KIT_EXPORT_ROOT/current"
# shellcheck disable=SC2034 # read by the scripts that source lib.sh
KIT_RUN_SH="$KIT_RUN/circlechat/cluster/kit-run.sh"

# Whether only root can change the path: the file or folder itself and each folder above it belong
# to root, and neither the group nor other accounts can write to one, both on the path as written and
# after every link. A file in Homebrew's folders fails: they belong to the account that installed
# Homebrew, so that account could change what root runs.
#   root_only_path <path>
root_only_path() {
  local p real o m
  real="$(realpath "$1" 2>/dev/null)" || return 1
  for p in "$1" "$real"; do
    while :; do
      # GNU stat (Linux) and BSD stat (macOS) take different options; ask the one that is here.
      if stat -c '%u' / >/dev/null 2>&1; then read -r o m < <(stat -c '%u %a' "$p" 2>/dev/null) || return 1
      else read -r o m < <(stat -f '%u %Lp' "$p" 2>/dev/null) || return 1; fi
      [ "$o" = 0 ] || return 1
      (( (8#$m & 8#022) == 0 )) || return 1
      [ "$p" = / ] && break
      p="$(dirname "$p")"
    done
  done
}

# The Node that root's services run: a Node 22 or newer that only root can change (root_only_path).
# KIT_ROOT_NODE names one. Otherwise the newest /opt/node/v*/bin/node, then /usr/local/bin/node and
# /usr/bin/node. Prints the path, or prints each candidate and why it failed and returns 1. The tests
# set KIT_ROOT_NODE_CHECK=off to name their own Node in KIT_ROOT_NODE.
#   root_node
root_node() {
  local c v why="" seen=""
  if [ "${KIT_ROOT_NODE_CHECK:-on}" = off ] && [ -n "${KIT_ROOT_NODE:-}" ]; then echo "$KIT_ROOT_NODE"; return 0; fi
  for c in ${KIT_ROOT_NODE:-} $(ls -d /opt/node/v*/bin/node 2>/dev/null | sort -V -r) /usr/local/bin/node /usr/bin/node; do
    case " $seen " in *" $c "*) continue ;; esac
    seen="$seen $c"
    [ -x "$c" ] || continue
    if ! root_only_path "$c"; then why="$why
  $c: another account can change the file or a folder above it"; continue; fi
    v="$("$c" -p 'process.versions.node.split(".")[0]' 2>/dev/null)" || v=0
    if [ "${v:-0}" -lt 22 ] 2>/dev/null; then why="$why
  $c: Node $v, older than 22"; continue; fi
    echo "$c"; return 0
  done
  echo "No Node that only root can change, for root's services.${why:-
  No Node found in /opt/node, /usr/local/bin or /usr/bin.}
Install Node 24 from nodejs.org into /opt/node/<version>, owned by root (circlechat/README.md, \"The kit checkout\"), or name one with KIT_ROOT_NODE." >&2
  return 1
}

# Root's first export of the kit, or the export of the checkout's new commit: the checkout's commit
# must be on main and verified by GitHub (cluster/kit-export.mjs). Runs the export code as root, once,
# from a setup a person runs: the code beside this file. A setup the owner starts runs it from the
# checkout, as before. A setup started by root runs it from root's copy, and only before root's
# first copy from the checkout (kit/setup-as.sh). Prints the export's folder. KIT_EXPORT_UNVERIFIED=1
# skips GitHub's check, for CI's commit, which isn't on main yet.
#   kit_export_once <the owner's kit checkout> <root's node> [<kit repo>]
kit_export_once() {
  as_root env OWNER="$(kit_user)" KIT="$1" ${3:+KIT_REPO="$3"} ${KIT_EXPORT_UNVERIFIED:+KIT_EXPORT_UNVERIFIED=1} COMPUTER="${COMPUTER:-$(hostname -s)}" PATH="$(dirname "$2"):/usr/bin:/bin:/usr/sbin:/sbin" \
    "$2" "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/cluster/kit-export.mjs" once
}

# Stop while a model run is live, before any step restarts a service (kit/live-runs.mjs). A service
# that runs models writes a marker in /opt/recursica-runs, or RECURSICA_RUNS_DIR, for each live run.
# The check prints each live run and the override, RECURSICA_IGNORE_LIVE_RUNS=1, and exits. A marker
# whose process no longer runs is ignored. KIT_NODE names the Node for a job whose PATH has none.
# A root job passes a command that runs the check as the owner, such as rc-sync.sh's as_owner, and
# the two settings go with the check through sudo. A setup started by root runs the check as the
# owner (kit/setup-as.sh as_owner).
#   live_runs_check <what restarts> [<command to run the check as>...]
live_runs_check() {
  local what="$1"; shift
  if [ $# -eq 0 ] && [ -n "$KIT_ROOT_STARTED" ]; then set -- as_owner; fi
  "$@" env RECURSICA_RUNS_DIR="${RECURSICA_RUNS_DIR:-}" RECURSICA_IGNORE_LIVE_RUNS="${RECURSICA_IGNORE_LIVE_RUNS:-}" \
    "${KIT_NODE:-node}" "$(dirname "${BASH_SOURCE[0]}")/live-runs.mjs" check "$what" || exit 1
}

# network-step begin: the hold on network steps
# A held step can cut remote access or interrupt running work. Steps that can cut remote access
# change the firewall rules, pf.conf, nftables or Tailscale's settings. Steps that can interrupt
# running work move the stack's files or Docker networks, or remove the stack's jobs. The markers
# keep the name "network step" for both kinds. Each held step in a setup sits between a
# "network-step begin" line and a
# "network-step end" line, and starts with network_held. With KIT_HOLD_NETWORK=1, network_held
# skips the step and prints one line. The update job sets KIT_HOLD_NETWORK=1 for each setup it runs
# (cluster/follow-main.mjs). A person who runs a setup by hand leaves KIT_HOLD_NETWORK unset, and
# every step runs. Network code, such as the job installer below, runs in a network step but sits
# outside the steps, between "network-code begin" and "network-code end" lines. The update job
# counts an edit there as a network change for install-cluster.sh.
#   network_held <what the step changes>   true when the step waits for a person
network_held() {
  [ "${KIT_HOLD_NETWORK:-}" = 1 ] || return 1
  echo "Held for a person, with KIT_HOLD_NETWORK=1: $1."
}
# The last line of a setup's run with no hold. Records the kit commit the setup's network steps ran
# from, in ~/.recursica-kit/network-applied/<setup>. The update job reads the file, and clears the
# network change that waited for a person once the commit holds the change.
#   network_applied <setup name, such as install-cluster.sh>
network_applied() {
  local dir="${NETWORK_APPLIED_DIR:-$HOME/.recursica-kit/network-applied}" commit
  [ "${KIT_HOLD_NETWORK:-}" = 1 ] && return 0
  commit="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse HEAD 2>/dev/null || true)"
  [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || return 0
  mkdir -p "$dir" && printf '%s\n' "$commit" > "$dir/$1"
}
# network-step end

# Read one value from site.json: site_get '.repos.app'
site_get() { node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const v = process.argv[2].split(".").filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), s);
  if (v !== undefined && v !== null) process.stdout.write(typeof v === "object" ? JSON.stringify(v) : String(v));
' "$SITE" "$1"; }

# network-code begin: the job installer, which writes the firewall's start-up job
# Turn a systemd calendar line ("Sun *-*-* 03:00", "*-*-01 03:30", "*-*-* 02:00") into launchd's
# StartCalendarInterval. Only the weekday, the day of the month, the hour and the minute are read.
launchd_calendar() {
  local line="$1" wd="" day="" hm keys=""
  case "$line" in Mon\ *) wd=1 ;; Tue\ *) wd=2 ;; Wed\ *) wd=3 ;; Thu\ *) wd=4 ;; Fri\ *) wd=5 ;; Sat\ *) wd=6 ;; Sun\ *) wd=0 ;; esac
  line="${line#* }"; [ -z "$wd" ] && line="$1"
  local date="${line%% *}"; hm="${line#* }"
  day="${date##*-}"; [ "$day" = "*" ] && day=""
  local hour="${hm%%:*}" min="${hm#*:}"; min="${min%%:*}"
  [[ "$hour" =~ ^[0-9]{1,2}$ && "$min" =~ ^[0-9]{1,2}$ ]] || { echo "launchd_calendar: cannot read \"$1\"" >&2; return 1; }
  [ -n "$wd" ] && keys="$keys<key>Weekday</key><integer>$wd</integer>"
  [ -n "$day" ] && keys="$keys<key>Day</key><integer>$((10#$day))</integer>"
  printf '<key>StartCalendarInterval</key><dict>%s<key>Hour</key><integer>%d</integer><key>Minute</key><integer>%d</integer></dict>' "$keys" "$((10#$hour))" "$((10#$min))"
}
# network-code end

# A Mac's Docker VM keeps the memory its guest has used: the guest's file cache grows toward the VM's
# size, and macOS does not take that memory back while the VM runs. So the VM needs no more than the
# job runner's jobs at their caps, plus VM_SPARE_GB for the stack's containers (LiteLLM, the gateway,
# the filters) and the guest itself. A bigger VM holds memory the computer's models could use. The
# setup warns and goes on; README.md, "The Docker VM's size", says how to shrink the VM. Linux runs
# Docker on the host, with no VM, so nothing is checked there.
#   check_vm_size <job slots> <job memory GB>
VM_SPARE_GB=8
check_vm_size() {
  local slots="${1:-0}" gb="${2:-0}" mem want
  [ "${VM_SIZE_OS:-$(uname -s)}" = Darwin ] || return 0
  mem="$(docker info --format '{{.MemTotal}}' 2>/dev/null)" || return 0
  [[ "$mem" =~ ^[0-9]+$ ]] || return 0
  want="$(awk -v s="$slots" -v g="$gb" -v x="$VM_SPARE_GB" 'BEGIN { printf "%g", s * g + x }')"
  if awk -v m="$mem" -v w="$want" 'BEGIN { exit !(m > w * 1073741824) }'; then
    echo "Warning: the Docker VM${DOCKER_CONTEXT:+ ($DOCKER_CONTEXT)} has $(awk -v m="$mem" 'BEGIN { printf "%.0f", m / 1073741824 }') GiB, more than its jobs need: $slots job(s) at $gb GB each, plus $VM_SPARE_GB GB for the stack's containers, is $want GB. The VM keeps the memory it has used, which the models could have. Shrink it to $want GiB (README.md, \"The Docker VM's size\")."
  fi
  return 0
}

# A stack's limits make a large computer act like a smaller one (site.json, nodes[].limits). The
# stack's Docker VM must be no bigger than the limits, or the stack runs faster than the smaller
# computer would. Needs DOCKER_CONTEXT, the stack's VM; returns 1 with a message when too big.
#   check_vm_limits <cpus or empty> <memory GB or empty>
check_vm_limits() {
  local cpus="$1" gb="$2" have ncpu mem
  [ -n "${DOCKER_CONTEXT:-}" ] && { [ -n "$cpus" ] || [ -n "$gb" ]; } || return 0
  have="$(docker info --format '{{.NCPU}} {{.MemTotal}}' 2>/dev/null)" || return 0
  read -r ncpu mem <<<"$have"
  [ -n "$ncpu" ] && [ -n "$mem" ] || return 0
  if [ -n "$cpus" ] && [ "$ncpu" -gt "$cpus" ]; then
    echo "The stack's Docker VM ($DOCKER_CONTEXT) has $ncpu cores, and limits.cpus is $cpus. Recreate the VM with $cpus cores: disk-image.sh vm <stack> $cpus <memory GiB> <disk GiB>."; return 1
  fi
  if [ -n "$gb" ] && [ "$mem" -gt $((gb * 1073741824)) ]; then
    echo "The stack's Docker VM ($DOCKER_CONTEXT) has $((mem / 1073741824)) GiB of memory, and limits.memory_gb is $gb. Recreate the VM with $gb GiB or less."; return 1
  fi
}

# network-code begin: the job installer, which writes the firewall's start-up job
# Writes a unit file only when the file's text changes. Returns 0 after a write, 1 for no change,
# and 2 after a write that changed only the Description line. A new description needs a systemd
# reload, never a restart, so a kit that renames its units leaves each service running.
#   write_unit <file> <text>
write_unit() {
  local old
  old="$(cat "$1" 2>/dev/null)" || old=""
  [ "$old" = "$2" ] && return 1
  printf '%s\n' "$2" | as_root tee "$1" >/dev/null
  if [ -n "$old" ] && [ "$(grep -v '^Description=' <<<"$old")" = "$(grep -v '^Description=' <<<"$2")" ]; then return 2; fi
  return 0
}

# A fingerprint of the files a service reads at the start. A missing file counts as empty. Root
# reads each file, since a secrets file can belong to root.
#   settings_fingerprint <file>...
settings_fingerprint() {
  local f
  for f in "$@"; do printf '%s\0' "$f"; as_root cat "$f" 2>/dev/null || true; printf '\0'; done \
    | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-16
}

# Install a long-running service or a scheduled job, the native way for this OS.
#   install_unit NAME "COMMAND" [WORKDIR] [USER] [SCHEDULE]
# SCHEDULE empty = keep running (restart on failure, start at boot); "boot" = run once at each
# start-up; "hourly" = every hour; or a fixed time as a systemd calendar line: "*-*-* 02:00" every
# day, "Sun *-*-* 03:00" every Sunday, "*-*-01 03:30" on the first of each month. A fixed time also
# works on macOS, where launchd gets the same day and time.
# A rerun rewrites a unit only when the unit changes. A running service with a changed unit
# restarts, so the new command and settings take effect. A service with no change keeps running.
# UNIT_SETTINGS names the files a service reads at the start, such as a secrets file or the kit's
# package.json. A change to one of the files counts as a change to the unit. The unit holds only
# a fingerprint of the files, never the files' contents.
# On macOS, UNIT_EXIT_TIMEOUT sets the seconds launchd waits for the service to stop, 20 by default.
# On macOS, launchd gives a job no HOME. A root job gets HOME=/var/root, root's home folder, so a
# program that keeps a cache in the home folder, such as restic in the backup, finds one.
# With UNIT_HOLD=1, a long-running service that runs keeps running with the old unit when the unit
# would change: nothing is written or restarted, and UNIT_HELD names what changed (unit_held).
# The folder and the account default to the owner's (kit/setup-as.sh kit_home, kit_user).
install_unit() {
  local name="$1" cmd="$2" dir="${3:-$(kit_home)}" user="${4:-$(kit_user)}" sched="${5:-}" stamp=""
  # shellcheck disable=SC2034 # the caller reads UNIT_HELD and UNIT_HELD_WANT
  UNIT_HELD="" UNIT_HELD_WANT=""
  [ -n "${UNIT_SETTINGS:-}" ] && stamp="settings $(settings_fingerprint $UNIT_SETTINGS)"
  if [ "$OS" = Linux ]; then
    # SYSTEMD_UNIT_DIR is for the tests.
    local units="${SYSTEMD_UNIT_DIR:-/etc/systemd/system}" changed="" relabel=""
    local unit="$units/$name.service" timer="$units/$name.timer"
    if [ "$sched" = boot ]; then
      write_unit "$unit" "$(cat <<UNIT
[Unit]
Description=$name (agent cluster kit)
After=network-online.target docker.service
Wants=network-online.target
${stamp:+# $stamp
}
[Service]
Type=oneshot
RemainAfterExit=yes
User=$user
WorkingDirectory=$dir
ExecStart=/bin/bash -lc '$cmd'

[Install]
WantedBy=multi-user.target
UNIT
)" && changed=1 || { [ $? != 2 ] || relabel=1; }
      if [ -n "$changed$relabel" ]; then as_root systemctl daemon-reload; fi
      as_root systemctl enable --quiet "$name.service"
    elif [ -z "$sched" ]; then
      local text; text="$(cat <<UNIT
[Unit]
Description=$name (agent cluster kit)
After=network-online.target docker.service
Wants=network-online.target
${stamp:+# $stamp
}
[Service]
User=$user
WorkingDirectory=$dir
ExecStart=/bin/bash -lc '$cmd'
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
UNIT
)"
      if [ -n "${UNIT_HOLD:-}" ] && unit_held "$name" "$unit" "$text"; then return 0; fi
      write_unit "$unit" "$text" && changed=1 || { [ $? != 2 ] || relabel=1; }
      if [ -n "$changed" ]; then
        as_root systemctl daemon-reload
        as_root systemctl enable --quiet "$name.service"
        # restart starts a stopped service too.
        as_root systemctl restart "$name.service"
        echo "$name changed: restarted"; return 0
      fi
      # A new description alone needs a reload, and the service keeps running.
      if [ -n "$relabel" ]; then as_root systemctl daemon-reload; fi
      as_root systemctl enable --quiet --now "$name.service"
      echo "$name is running and unchanged${relabel:+, with a new description}"; return 0
    else
      write_unit "$unit" "$(cat <<UNIT
[Unit]
Description=$name (agent cluster kit)
${stamp:+# $stamp
}
[Service]
Type=oneshot
User=$user
WorkingDirectory=$dir
ExecStart=/bin/bash -lc '$cmd'
UNIT
)" && changed=1 || { [ $? != 2 ] || relabel=1; }
      write_unit "$timer" "$(cat <<UNIT
[Unit]
Description=$name schedule

[Timer]
OnCalendar=$sched
Persistent=true

[Install]
WantedBy=timers.target
UNIT
)" && changed=1 || { [ $? != 2 ] || relabel=1; }
      if [ -n "$changed$relabel" ]; then as_root systemctl daemon-reload; fi
      as_root systemctl enable --quiet --now "$name.timer"
    fi
    [ -n "$changed" ] || { echo "$name is unchanged"; return 0; }
  elif [ "$OS" = Darwin ]; then
    # LAUNCHD_DIR is for the tests.
    local label="io.recursica.$name" plist="${LAUNCHD_DIR:-/Library/LaunchDaemons}/io.recursica.$name.plist" timing
    local xcmd; xcmd="$(printf '%s' "$cmd" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g')"   # plist is XML
    if [ "$sched" = boot ]; then
      timing="<key>RunAtLoad</key><true/>"
    elif [ "$sched" != hourly ] && [ -n "$sched" ]; then
      timing="$(launchd_calendar "$sched")" || return 1
    elif [ -z "$sched" ]; then
      timing="<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>"
    else
      timing="<key>RunAtLoad</key><true/><key>StartInterval</key><integer>3600</integer>"
    fi
    [ -n "${UNIT_EXIT_TIMEOUT:-}" ] && timing="$timing<key>ExitTimeOut</key><integer>$UNIT_EXIT_TIMEOUT</integer>"
    [ "$user" = root ] && timing="$timing<key>EnvironmentVariables</key><dict><key>HOME</key><string>/var/root</string></dict>"
    local body; body="$(cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${stamp:+  <!-- $stamp -->
}  <key>Label</key><string>$label</string>
  <key>UserName</key><string>$user</string>
  <key>WorkingDirectory</key><string>$dir</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>-lc</string><string>$xcmd</string></array>
  $timing
  <key>StandardOutPath</key><string>${UNIT_LOG_DIR:-/tmp}/$name.log</string>
  <key>StandardErrorPath</key><string>${UNIT_LOG_DIR:-/tmp}/$name.log</string>
</dict></plist>
PLIST
)"
    if [ "$(as_root cat "$plist" 2>/dev/null)" = "$body" ] && as_root launchctl print "system/$label" >/dev/null 2>&1; then
      echo "$name is running and unchanged"; return 0
    fi
    if [ -z "$sched" ] && [ -n "${UNIT_HOLD:-}" ] && unit_held "$name" "$plist" "$body"; then return 0; fi
    printf '%s\n' "$body" | as_root tee "$plist" >/dev/null
    # bootout stops a loaded service, and bootstrap starts the service with the new plist.
    if as_root launchctl bootout system "$plist" 2>/dev/null; then
      as_root launchctl bootstrap system "$plist"
      echo "$name changed: restarted"; return 0
    fi
    as_root launchctl bootstrap system "$plist"
  else
    echo "install_unit: unsupported OS $OS. Set up '$name' by hand: $cmd" >&2
    return 1
  fi
  echo "installed $name${sched:+ ($sched)}"
}
# network-code end

# The hold on a restart, for the job installer with UNIT_HOLD=1. setup-node.sh sets UNIT_HOLD=1 for
# a Kev engine, which never stops on its own. True when the service runs and the service's unit
# would change: the job installer then writes nothing and restarts nothing. UNIT_HELD lists what
# would change, comma-separated: "command", "settings" for a settings file in UNIT_SETTINGS, and
# "other" for any other line. UNIT_HELD_WANT holds a fingerprint of the unit the kit wants. A
# service with no unit yet, a service that doesn't run, an unchanged unit and a new description
# alone are never held.
#   unit_held <service name> <unit file> <the unit's new text>
unit_held() {
  local old what="" part
  old="$(as_root cat "$2" 2>/dev/null)" || old=""
  [ -n "$old" ] || return 1
  [ "$(grep -v '^Description=' <<<"$old")" != "$(grep -v '^Description=' <<<"$3")" ] || return 1
  unit_running "$1" || return 1
  for part in command settings other; do
    [ "$(unit_part "$part" <<<"$old")" = "$(unit_part "$part" <<<"$3")" ] || what="$what${what:+,}$part"
  done
  # shellcheck disable=SC2034 # the caller reads UNIT_HELD and UNIT_HELD_WANT
  UNIT_HELD="${what:-other}"
  # shellcheck disable=SC2034
  UNIT_HELD_WANT="$(printf '%s' "$3" | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-16)"
  return 0
}
# One part of a unit's text, read on stdin: the command line, the settings fingerprint line, or
# every other line but the description.
#   unit_part command|settings|other
unit_part() {
  case "$1" in
    command) grep -E '^ExecStart=|<key>ProgramArguments</key>' ;;
    settings) grep -E 'settings [0-9a-f]{16}' ;;
    other) grep -vE '^Description=|^ExecStart=|<key>ProgramArguments</key>|settings [0-9a-f]{16}' ;;
  esac
  return 0
}
# Whether a long-running service from the job installer runs: systemd shows the service active, or
# launchd has the service loaded.
#   unit_running <service name>
unit_running() {
  if [ "$OS" = Linux ]; then as_root systemctl is-active --quiet "$1.service"
  else as_root launchctl print "system/io.recursica.$1" >/dev/null 2>&1; fi
}

# The label of each LaunchDaemon outside the kit whose program runs <command>, such as local.colima
# for colima. A daemon the kit installs has a label that starts with io.recursica.
#   foreign_daemons <command>
foreign_daemons() {
  local f
  for f in "${LAUNCH_DAEMONS_DIR:-/Library/LaunchDaemons}"/*.plist; do
    [ -f "$f" ] || continue
    case "${f##*/}" in io.recursica.*) continue ;; esac
    { plutil -extract Program raw -o - "$f" 2>/dev/null; plutil -extract ProgramArguments json -o - "$f" 2>/dev/null; } \
      | grep -w -- "$1" >/dev/null && plutil -extract Label raw -o - "$f" 2>/dev/null
  done
  return 0
}

# The Colima profile of the VM that runs this Mac's Docker. Prints nothing when Docker runs
# elsewhere, such as in OrbStack, or when the Mac has no Colima VM.
#   - The Docker context is colima, for the profile default, or colima-<profile>.
#   - A stopped VM has no Docker context, and Docker answers on no other context. The profile is
#     the folder ~/.colima/<profile> that holds colima.yaml. With two or more such folders, the
#     profile is the one the kit's Colima service already runs. Otherwise the profile is unknown,
#     and the function says so on stderr and returns 1.
#   colima_profile
colima_profile() {
  local ctx dir="${COLIMA_HOME:-$(kit_home)/.colima}" d found=() kept
  ctx="$(docker context show 2>/dev/null || true)"
  case "$ctx" in
    colima) echo default; return 0 ;;
    colima-*) echo "${ctx#colima-}"; return 0 ;;
  esac
  docker info >/dev/null 2>&1 && return 0
  for d in "$dir"/*/colima.yaml; do
    [ -f "$d" ] || continue
    d="${d%/colima.yaml}"; d="${d##*/}"
    case "$d" in _*) continue ;; esac
    found+=("$d")
  done
  [ ${#found[@]} -gt 0 ] || return 0
  [ ${#found[@]} -eq 1 ] && { echo "${found[0]}"; return 0; }
  kept="$(sed -n 's/.*colima-service\.sh \([^<[:space:]]*\).*/\1/p' "${LAUNCH_DAEMONS_DIR:-/Library/LaunchDaemons}/io.recursica.colima.plist" 2>/dev/null | head -1)"
  for d in "${found[@]}"; do [ "$d" = "$kept" ] && { echo "$d"; return 0; }; done
  echo "Colima has the profiles ${found[*]} in $dir, every VM is stopped, and no Docker context names a profile. Start the stack's VM with colima start --profile <profile>, then run setup-host.sh again." >&2
  return 1
}

# True once the kit's Colima service runs its own colima start. The service first stops a VM that
# runs outside the service, such as a VM started by hand, and that VM answers until it stops
# (kit/colima-service.sh). The service's process is launchd's pid for io.recursica.colima.
#   colima_service_started
colima_service_started() {
  local pid
  pid="$(launchctl print system/io.recursica.colima 2>/dev/null | awk '$1 == "pid" && $2 == "=" { print $3; exit }')"
  [ -n "$pid" ] || return 1
  ps -A -o ppid=,command= | awk -v p="$pid" '$1 == p && $2 ~ /(^|\/)colima$/ && $3 == "start" { f = 1 } END { exit !f }'
}

# Before the kit installs its own Colima or Ollama service: a LaunchDaemon outside the kit that
# already runs Colima or Ollama stops the setup, with the commands that retire the daemon. Two
# services would fight over one VM, or over one port. Run the check before the setup changes anything.
#   mac_services_check <Colima profile, or empty for none> <Ollama port, or empty for none>
mac_services_check() {
  [ "$OS" = Darwin ] || return 0
  local found=() cmd label
  for cmd in ${1:+colima} ${2:+ollama}; do
    while IFS= read -r label; do [ -n "$label" ] && found+=("$cmd $label"); done < <(foreign_daemons "$cmd")
  done
  [ ${#found[@]} -gt 0 ] || return 0
  echo "A LaunchDaemon outside the kit already runs Colima or Ollama on this Mac. The kit runs both as its own"
  echo "LaunchDaemons, io.recursica.colima and io.recursica.ollama, and two services would fight over one"
  echo "VM or one port. setup-host.sh changed nothing. Move each daemon's settings to site.json, such as the"
  echo "Ollama server's context_length, parallel and keep_alive. Then retire each daemon, and run"
  echo "setup-host.sh again:"
  for label in "${found[@]}"; do
    echo "  ${label%% *}: sudo launchctl bootout system/${label#* } && sudo rm ${LAUNCH_DAEMONS_DIR:-/Library/LaunchDaemons}/${label#* }.plist"
  done
  echo "See circlechat/README.md, \"Colima and Ollama on a Mac\"."
  return 1
}

# On a Mac, Colima and Ollama run as LaunchDaemons, never as Homebrew's LaunchAgents (brew services).
# Colima runs as the owner. Ollama runs its own pinned release as its own hidden account
# (kit/ollama-mac.sh). A LaunchAgent starts only when the owner logs in. A LaunchDaemon
# starts at each start-up, and the kit stops the daemon before each restart (cluster/colima.mjs).
# Ollama listens on 127.0.0.1 only, with the settings from site.json (kit/render.mjs ollamaService).
# Colima's daemon runs the owner's colima-service.sh, from the owner's checkout, as the owner. Lima's
# override is the owner's file, written as the owner (kit/setup-as.sh as_owner).
#   mac_services <Colima profile, or empty for none> <Ollama port, or empty for none> [NAME=value ...]
mac_services() {
  [ "$OS" = Darwin ] || return 0
  local profile="$1" port="$2" bin kit own i ctx home
  shift 2
  kit="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  own="$(owner_kit)/kit" home="$(kit_home)"
  if [ -n "$profile" ]; then
    bin="$(owner_command colima)" || { echo "Colima is not installed. Install Colima with: brew install colima"; return 1; }
    if brew services list 2>/dev/null | awk '$1 == "colima" && $2 != "none" { f = 1 } END { exit !f }'; then
      colima stop --profile "$profile" || true
      brew services stop colima
    fi
    # The ports the VM forwards to the Mac: 127.0.0.1 only, and none below 1024 (kit/lima-override.yaml).
    # Lima reads the file at each start of the VM; a running VM keeps its forwards until it restarts.
    as_owner "$kit/lima-override.sh" || return 1
    # colima stop can take a minute, and launchd's default wait is 20 seconds.
    UNIT_EXIT_TIMEOUT=150 install_unit colima "HOME=$home PATH=$(dirname "$bin"):/usr/bin:/bin:/usr/sbin:/sbin exec $own/colima-service.sh $profile" "$home" "$(kit_user)"
    # The wait is for the service's own VM. A VM that runs outside the service answers until the
    # service stops that VM, so Docker answering alone proves nothing. colima start activates the
    # VM's Docker context, colima or colima-<profile>, which the rest of the setup uses.
    ctx=colima; [ "$profile" = default ] || ctx="colima-$profile"
    for i in $(seq 90); do
      colima_service_started && docker --context "$ctx" info >/dev/null 2>&1 && break
      [ "$i" = 90 ] && { echo "Colima's VM $profile did not start. Read /tmp/colima.log."; return 1; }
      sleep 2
    done
  fi
  if [ -n "$port" ]; then
    if brew services list 2>/dev/null | awk '$1 == "ollama" && $2 != "none" { f = 1 } END { exit !f }'; then brew services stop ollama; fi
    # The server runs its own pinned release, as its own hidden account (kit/ollama-mac.sh).
    "$kit/ollama-mac.sh" "$port" "$@" || return 1
  fi
}

# The check that an Ollama server the kit runs has Ollama's cloud features off. With cloud on, a
# cloud model or a web search sends the prompt to ollama.com. The kit's Ollama service sets
# OLLAMA_NO_CLOUD=1 (kit/ollama-mac.sh, kit/setup-ollama.sh). The check asks the server itself:
# Ollama's GET /api/status answers {"cloud":{"disabled":true,"source":"env"}} (Ollama 0.40.15 and
# 0.40.16: server/routes.go StatusHandler). The check waits for an answer, up to
# OLLAMA_START_TRIES tries 2 seconds apart. Cloud on fails the check. No answer, or an answer
# without the cloud status, fails the check too. The check prints the address and the answer.
#   ollama_cloud_check <address:port> <the command that shows the server's log>
ollama_cloud_check() {
  local addr="$1" log="$2" tries="${OLLAMA_START_TRIES:-30}" answer="" state i
  for i in $(seq 1 "$tries"); do
    answer="$(curl -fsS --max-time 5 "http://$addr/api/status" 2>/dev/null || true)"
    [ -n "$answer" ] && break
    [ "$i" = "$tries" ] || sleep 2
  done
  if [ -z "$answer" ]; then
    echo "Ollama cloud check failed: the Ollama server on $addr gave no answer at /api/status, so the check can't tell whether cloud is off. Read the server's log with: $log"
    return 1
  fi
  state="$(printf '%s' "$answer" | node -e '
    let b = "";
    process.stdin.on("data", (d) => { b += d; }).on("end", () => {
      let c;
      try { c = JSON.parse(b).cloud; } catch {}
      if (typeof c?.disabled === "boolean") process.stdout.write(c.disabled ? "off" : "on");
    });')"
  case "$state" in
    off) echo "Ollama cloud check: the Ollama server on $addr has cloud off. GET /api/status answers $answer" ;;
    on)
      echo "Ollama cloud check failed: the Ollama server on $addr has cloud on. GET /api/status answers $answer"
      echo "The kit's Ollama service sets OLLAMA_NO_CLOUD=1. Check that the server on $addr is the kit's service, and read the server's log with: $log"
      return 1 ;;
    *)
      echo "Ollama cloud check failed: the Ollama server on $addr answers $answer at /api/status, with no cloud status, so the check can't tell whether cloud is off. Read the server's log with: $log"
      return 1 ;;
  esac
}

# The outgoing filter's image, built once for each version of circlechat/egress. The tag carries a
# hash of the folder's files, so setup-host.sh and setup-node.sh use the same image, and a second
# build never moves the tag away from a running filter. Prints the tag.
egress_image() {
  local dir tag
  dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../egress" && pwd)"
  tag="recursica/egress:$(node -e '
    const fs = require("fs"), path = require("path"), h = require("crypto").createHash("sha256");
    for (const f of fs.readdirSync(process.argv[1]).sort()) h.update(f + "\0").update(fs.readFileSync(path.join(process.argv[1], f))).update("\0");
    process.stdout.write(h.digest("hex").slice(0, 12));
  ' "$dir")"
  docker image inspect "$tag" >/dev/null 2>&1 || docker build -q -t "$tag" "$dir" >/dev/null || return 1
  printf '%s' "$tag"
}

# Recreate each of the kit's filter containers (cc-egress*, cc-jobs-egress*) that runs an image other
# than <tag>, with the container's restart policy, hosts, mounts, networks and network aliases.
# setup-host.sh starts cc-egress and setup-node.sh starts cc-jobs-egress, and either script may
# build a new image: the other script's container then moves to the new image too.
#   refresh_egress <tag>
refresh_egress() {
  local tag="$1" id c kind a b line net
  local args connects aliases
  id="$(docker image inspect -f '{{.Id}}' "$tag")" || return 1
  for c in $(docker ps -a --format '{{.Names}}' | grep -E '^cc-(jobs-)?egress(-[a-z0-9-]+)?$' || true); do
    [ "$(docker inspect -f '{{.Image}}' "$c")" = "$id" ] && continue
    args=(); connects=()
    while IFS=$'\t' read -r kind a b; do
      case "$kind" in run) args+=("$a") ;; connect) connects+=("$a"$'\t'"$b") ;; esac
    done < <(docker inspect "$c" | node -e '
      const [c] = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const name = c.Name.replace(/^\//, ""), h = c.HostConfig, out = [];
      const run = (...a) => a.forEach((x) => out.push(`run\t${x}`));
      run("--name", name, "--restart", h.RestartPolicy?.Name || "no");
      for (const x of h.ExtraHosts ?? []) run("--add-host", x);
      for (const x of h.Binds ?? []) run("-v", x);
      const nets = Object.entries(c.NetworkSettings?.Networks ?? {});
      const aliases = (n) => (n.Aliases ?? []).filter((a) => a !== name && !c.Id.startsWith(a));
      nets.forEach(([net, n], i) => {
        if (i === 0) { run("--network", net); for (const a of aliases(n)) run("--network-alias", a); }
        else out.push(`connect\t${net}\t${aliases(n).join(",")}`);
      });
      console.log(out.join("\n"));
    ')
    docker rm -f "$c" >/dev/null
    docker run -d "${args[@]}" "$tag" >/dev/null
    for line in ${connects[@]+"${connects[@]}"}; do
      net="${line%%$'\t'*}"; aliases=()
      IFS=, read -ra b <<<"${line#*$'\t'}"
      for a in ${b[@]+"${b[@]}"}; do aliases+=(--alias "$a"); done
      docker network connect ${aliases[@]+"${aliases[@]}"} "$net" "$c"
    done
    echo "Recreated $c with the new filter image $tag."
  done
}

# network-code begin: the job installer, which writes the firewall's start-up job
# Remove a service or scheduled job that install_unit installed. Safe when the unit does not exist.
uninstall_unit() {
  local name="$1"
  # A unit that was never installed needs no root step, and no password.
  if [ "$OS" = Linux ] && [ ! -e "/etc/systemd/system/$name.service" ] && [ ! -e "/etc/systemd/system/$name.timer" ]; then return 0; fi
  if [ "$OS" = Darwin ] && [ ! -e "/Library/LaunchDaemons/io.recursica.$name.plist" ]; then return 0; fi
  if [ "$OS" = Linux ]; then
    as_root systemctl disable --now "$name.service" "$name.timer" >/dev/null 2>&1 || true
    as_root rm -f "/etc/systemd/system/$name.service" "/etc/systemd/system/$name.timer"
    as_root systemctl daemon-reload
  elif [ "$OS" = Darwin ]; then
    local plist="/Library/LaunchDaemons/io.recursica.$name.plist"
    as_root launchctl bootout system "$plist" >/dev/null 2>&1 || true
    as_root rm -f "$plist"
  fi
  echo "removed $name"
}
# network-code end

# Pin an image tag to the exact version (digest) in the stack's images.lock. The first use records
# the version pulled then. The weekly image refresh (cluster/images.mjs) moves a pin to a newer
# version only after the newer version has been out for 7 days.
pin_image() {
  local tag="$1" lock="${IMAGES_LOCK:-$CC_DIR/images.lock}" ref
  [ -f "$lock" ] || echo '{}' | owner_write "$lock"
  ref="$(node -e 'const l = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(l[process.argv[2]]?.ref ?? "")' "$lock" "$tag")"
  if [ -z "$ref" ]; then
    docker pull -q "$tag" >/dev/null
    ref="$(docker image inspect -f '{{index .RepoDigests 0}}' "$tag")"
    node -e 'const fs = require("fs"); const [f, t, r] = process.argv.slice(1); const l = JSON.parse(fs.readFileSync(f, "utf8")); l[t] = { ref: r, since: new Date().toISOString() }; fs.writeFileSync(f, JSON.stringify(l, null, 2) + "\n")' "$lock" "$tag" "$ref"
  fi
  printf '%s' "$ref"
}

