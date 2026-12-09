# shellcheck shell=bash
# Who runs a setup's steps: the owner, as on Linux and as before, or, on a Mac, root. Sourced by
# kit/lib.sh, never run. setup-host.sh, setup-node.sh, cluster/install-cluster.sh, knowledge-mcp.sh,
# deploy/install-secrets-helper.sh and kit/ollama-mac.sh call setup_as first.
#
# Started by root, on a Mac: a person runs the setup once, from any admin's account, as
#
#   sudo /opt/recursica-kit/current/circlechat/<setup> <arguments>
#
# sudo asks for one password, and the setup takes every step. The owner's account need not be an
# admin.
#   - The owner is the account /etc/agent-cluster.conf names (kit/cluster-owner.sh), never root and
#     never the admin who ran sudo. The owner's home folder comes from the directory service.
#   - The setup runs only from root's copy of the kit (cluster/kit-export.mjs), which no other account
#     can change. Started from another folder, such as the owner's checkout, the setup stops and
#     names the command to run instead.
#   - The owner's checkout is the one /etc/agent-cluster.conf names (KIT=). The update job reads git
#     there, root's copy is exported from it, and the owner's own jobs run from it, as before.
#   - The first install is the one exception. Before install-cluster.sh writes
#     /etc/agent-cluster.conf, or before root's first copy of the kit exists, the setup runs from the
#     owner's checkout, as a first install with sudo always did. setup-host.sh and
#     install-cluster.sh then make root's first copy, and every later run starts from the copy.
#   - Root runs nothing the owner can change. Root's PATH holds the system's folders only. Each
#     owner's step runs as the owner, through as_owner: the owner's Docker, Colima, Homebrew, git
#     and Node, and every write in the owner's folders. as_owner runs sudo -u <owner> -H from /, so
#     the owner can read the working folder, with a clean environment: HOME, USER, LOGNAME, the
#     owner's PATH (the update job's, cluster/owner-path.mjs), and the few settings in AS_OWNER_ENV.
#   - So that each step keeps its line, docker, node, npm, npx, git, colima and brew are shell
#     functions in this mode, which run the owner's own program through as_owner. A command run
#     through env, sudo or another program skips the functions, so the setups pass such a command to
#     as_owner themselves.
#   - tailscale is a shell function too, which runs root's own Tailscale command (root_tailscale),
#     never the owner's: tailscaled lets only root or an admin change what it serves, and the owner's
#     account needn't be an admin. On a Mac the owner's PATH finds Homebrew's tailscale, which root
#     never runs.
#
# Started by the owner, or on Linux: as before. as_root is sudo, as_owner runs the command as it is,
# and the owner is the account that runs the setup.
#
#   setup_as <setup, as a path in circlechat/> <the kit folder the setup runs from> [<the setup's arguments>...]
#     sets OWNER, OWNER_HOME, KIT_CHECKOUT (the owner's kit checkout) and KIT_ROOT_STARTED (1, or
#     empty), and defines as_root and as_owner.
#
# For the tests alone: KIT_SETUP_COPIES names the folder of root's copies (/opt/recursica-kit),
# KIT_SETUP_ROOT_PATH root's PATH, and KIT_OWNER_PATH the owner's PATH.

# The settings each owner's step gets, when set: the stack's Docker VM, the cluster's site.json for a
# client stack's render, the cluster's own site.json when root keeps it outside the owner's home
# (SITE_FILE, kit/stack-paths.sh), the stack, the hold for the update job, the live-run markers and
# the Kev copies' folder (the tests set the last three).
AS_OWNER_ENV="DOCKER_CONTEXT CLUSTER_SITE SITE_FILE TENANT KIT_HOLD_NETWORK RECURSICA_RUNS_DIR RECURSICA_IGNORE_LIVE_RUNS KEV_CODE_ROOT COLIMA_HOME"

# Today's steps, until a setup calls setup_as: root's steps through sudo, the owner's as they are. A
# script that defined its own as_root or as_owner before it sourced lib.sh keeps its own.
declare -F as_root >/dev/null || as_root() { sudo "$@"; }
declare -F as_owner >/dev/null || as_owner() { "$@"; }
KIT_ROOT_STARTED="" KIT_RUN_COMMIT=""

# The owner's account and home folder, and the owner's kit folder (circlechat/ in the checkout), for
# a step that names them: the account that runs the setup, or, started by root, the cluster's owner.
kit_user() { if [ -n "$KIT_ROOT_STARTED" ]; then printf '%s\n' "$OWNER"; else id -un; fi; }
kit_home() { if [ -n "$KIT_ROOT_STARTED" ]; then printf '%s\n' "$OWNER_HOME"; else printf '%s\n' "$HOME"; fi; }
owner_kit() { if [ -n "$KIT_ROOT_STARTED" ]; then printf '%s\n' "$KIT_CHECKOUT/circlechat"; else (cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd); fi; }
# Root's own Tailscale command, which kit/tailscale-mac.sh builds from source into root's tools and
# only root can change. KIT_ROOT_TAILSCALE moves it for the tests, and KIT_ROOT_TAILSCALE_CHECK=off
# lets them name one that isn't root's.
KIT_ROOT_TAILSCALE="${KIT_ROOT_TAILSCALE:-/opt/recursica-tools/bin/tailscale}"
# Runs root's own Tailscale command, as root, by its full path, from /, with root's PATH: only when it
# and each folder above it are root's alone (root_only_path, kit/lib.sh). Otherwise says why and
# returns 1, running nothing.
#   root_tailscale <arguments>...
root_tailscale() {
  if [ "${KIT_ROOT_TAILSCALE_CHECK:-on}" != off ] && ! root_only_path "$KIT_ROOT_TAILSCALE"; then
    echo "root's own Tailscale command, $KIT_ROOT_TAILSCALE, is missing, or another account can change it. circlechat/kit/tailscale-mac.sh builds it: sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh build" >&2
    return 1
  fi
  (cd / && command "$KIT_ROOT_TAILSCALE" "$@")
}
# Whether this run has a Tailscale command: started by root, root's own; otherwise one on PATH.
tailscale_here() {
  if [ -n "$KIT_ROOT_STARTED" ]; then [ -x "$KIT_ROOT_TAILSCALE" ]; else command -v tailscale >/dev/null; fi
}
# The path of one of the owner's programs, such as colima or uv, on the owner's PATH.
owner_command() {
  if [ -n "$KIT_ROOT_STARTED" ]; then as_owner /bin/sh -c 'command -v "$1"' sh "$1"; else command -v "$1"; fi
}

# The owner's kit checkout that /etc/agent-cluster.conf names, or nothing with no file yet. Reads the
# file only after cluster_owner has checked it. Stops the script (exit 1) without one KIT= line.
cluster_conf_kit() {
  local n line
  [ -f "$CLUSTER_CONF" ] || return 0
  n="$(grep -c '^KIT=' "$CLUSTER_CONF" || true)"
  [ "$n" = 1 ] || { echo "$CLUSTER_CONF must name the owner's kit checkout once, in one KIT= line, not $n" >&2; exit 1; }
  line="$(grep '^KIT=' "$CLUSTER_CONF")"
  line="${line#KIT=}"
  [[ "$line" == /?* ]] || { echo "$CLUSTER_CONF names no kit checkout by its full path" >&2; exit 1; }
  printf '%s\n' "$line"
}

setup_as() {
  local script="$1" kit="$2" here copies conf_kit given cmd rn
  shift 2
  KIT_ROOT_STARTED="" KIT_RUN_COMMIT=""
  if [ "$(id -u)" != 0 ] || [ "$OS" != Darwin ]; then
    OWNER="$(id -un)" OWNER_HOME="$HOME"
    KIT_CHECKOUT="$(cd "$kit" && pwd)"
    as_root() { sudo "$@"; }
    as_owner() { "$@"; }
    return 0
  fi

  # Started by root, on a Mac. Root's PATH and HOME first: sudo keeps the admin's PATH, which can hold
  # Homebrew's folder.
  KIT_ROOT_STARTED=1
  export PATH="${KIT_SETUP_ROOT_PATH:-/usr/bin:/bin:/usr/sbin:/sbin}" HOME=/var/root
  # shellcheck source=circlechat/kit/cluster-owner.sh
  . "$(dirname "${BASH_SOURCE[0]}")/cluster-owner.sh"
  cluster_owner "$script"
  OWNER_HOME="$(dscl . -read "/Users/$OWNER" NFSHomeDirectory 2>/dev/null | awk '{ print $2 }')"
  [ -n "$OWNER_HOME" ] && [ -d "$OWNER_HOME" ] || { echo "$script: the directory service gives no home folder for $OWNER" >&2; exit 1; }
  conf_kit="$(cluster_conf_kit)" || exit 1

  here="$(cd -P "$kit" && pwd -P)"
  given="${KIT_SETUP_COPIES:-/opt/recursica-kit}"
  copies="$(cd -P "$given" 2>/dev/null && pwd -P)" || copies=""
  cmd="sudo ${TENANT:+TENANT=$TENANT }$given/current/circlechat/$script"
  [ $# -eq 0 ] || cmd="$cmd$(printf ' %q' "$@")"
  if [ -n "$copies" ] && [[ "$here/" == "$copies"/?*/ ]]; then
    [ -n "$conf_kit" ] || { echo "$script: $CLUSTER_CONF names no kit checkout yet. On a first install, run the setup from the owner's checkout, as sudo <the checkout>/circlechat/$script." >&2; exit 1; }
    KIT_CHECKOUT="$conf_kit"
    KIT_RUN_COMMIT="${here#"$copies"/}" KIT_RUN_COMMIT="${KIT_RUN_COMMIT%%/*}"
    # The owner's checkout: the update job reads git there, and the owner's jobs run from it.
    KIT_EXPORT_ROOT="$copies" bash "$(dirname "${BASH_SOURCE[0]}")/check-kit.sh" "$KIT_CHECKOUT" "$OWNER" "$OWNER_HOME" || exit 1
  elif [ -n "$copies" ] && [ -e "$copies/current" ] && [ -n "$conf_kit" ]; then
    echo "$script: started by root from $here, not from root's copy of the kit. Root runs a setup only from its own copy, which the owner's account can't change. Run instead: $cmd" >&2
    exit 1
  else
    # The first install: no root copy yet, or no cluster settings yet.
    [ -z "$conf_kit" ] || [ "$(cd -P "$conf_kit" 2>/dev/null && pwd -P)" = "$here" ] ||
      { echo "$script: started by root from $here, but $CLUSTER_CONF names the kit checkout $conf_kit. Run the setup from that checkout." >&2; exit 1; }
    echo "$script: a first install, with no root copy of the kit or no $CLUSTER_CONF yet: root runs the setup from the owner's checkout, $here."
    KIT_CHECKOUT="$(cd "$kit" && pwd)"
  fi

  # The owner's PATH, as the update job gives it (cluster/owner-path.mjs): root's Node's folder, the
  # system's folders, then Homebrew's.
  if [ -z "${KIT_OWNER_PATH:-}" ]; then
    KIT_OWNER_PATH="/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/homebrew/bin"
    if rn="$(root_node 2>/dev/null)"; then KIT_OWNER_PATH="$(dirname "$rn"):$KIT_OWNER_PATH"; fi
  fi
  as_root() { command "$@"; }
  as_owner() {
    local v pass=()
    for v in $AS_OWNER_ENV; do [ -z "${!v:-}" ] || pass+=("$v=${!v}"); done
    (cd / && command sudo -u "$OWNER" -H /usr/bin/env -i HOME="$OWNER_HOME" USER="$OWNER" LOGNAME="$OWNER" PATH="$KIT_OWNER_PATH" ${pass[@]+"${pass[@]}"} "$@")
  }
  docker() { as_owner docker "$@"; }
  node() { as_owner node "$@"; }
  npm() { as_owner npm "$@"; }
  npx() { as_owner npx "$@"; }
  git() { as_owner git "$@"; }
  colima() { as_owner colima "$@"; }
  brew() { as_owner brew "$@"; }
  tailscale() { root_tailscale "$@"; }
}

# The last line of a setup's run: network_applied (kit/lib.sh), which records the kit commit the run
# applied. Started by root, the record is the commit of root's copy, or of the owner's checkout on a
# first install, written as the owner in the owner's home folder, where the update job reads it.
#   setup_applied <setup name, such as install-cluster.sh>
setup_applied() {
  local dir commit
  [ -n "$KIT_ROOT_STARTED" ] || { network_applied "$1"; return; }
  [ "${KIT_HOLD_NETWORK:-}" = 1 ] && return 0
  dir="${NETWORK_APPLIED_DIR:-$OWNER_HOME/.recursica-kit/network-applied}"
  commit="${KIT_RUN_COMMIT:-$(as_owner git -C "$KIT_CHECKOUT" rev-parse HEAD 2>/dev/null || true)}"
  [[ "$commit" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || return 0
  as_owner mkdir -p "$dir" && printf '%s\n' "$commit" | owner_write "$dir/$1"
}

# A file in the owner's folders, written as the owner from stdin: never by root, since a link there
# could lead root's write to one of root's own files.
#   owner_write <file>
owner_write() { as_owner /bin/sh -c 'cat > "$1"' sh "$1"; }

# The command a person runs to apply what a run of the setup held: on a Mac, the setup started by
# root from root's copy, with the settings after sudo; on Linux, the setup from this kit, as the
# owner, as before.
#   setup_command "<settings, such as TENANT=acme , or empty>" <setup, as a path in circlechat/> [<arguments>...]
setup_command() {
  local settings="$1" script="$2"; shift 2
  if [ "$OS" = Darwin ]; then printf 'sudo %s%s' "$settings" "${KIT_SETUP_COPIES:-/opt/recursica-kit}/current/circlechat/$script"
  else printf '%s%s' "$settings" "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/$script"; fi
  [ $# -eq 0 ] || printf ' %s' "$@"
}
