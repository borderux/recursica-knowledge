#!/bin/bash
# The Studio's copies of the names list, made from its one source (buzz-agents/NAMES-LIST.md). Root
# runs it from root's own kit, with the source on standard input. names-list.mjs sync runs it so:
#
#   sudo /opt/recursica-kit/current/circlechat/kit/names-list-install.sh [<env>...] < <source>
#
# It writes:
#   /opt/recursica-private/local-redactions.json
#       the list, as the names checker reads it: root:_recursicanames 440, in
#       /opt/recursica-private, root:wheel 755. The group's only member is the cluster's owner, OWNER
#       in /etc/agent-cluster.conf, whose commit hooks read the file (the kit's names checker looks
#       here when the checkout has no list of its own). No agent account can read it. Alan's install
#       copies it for Alan's account (PRIVATE_FILES in the harness's deploy/harnesses/alan.conf).
#   /etc/recursica-harness/environments/<env>-names.txt
#       a sealed environment's screener list (its NAMES_LIST), root:wheel 600: the spellings of 1 to 3
#       words of Border's people, the environment's own client (the client whose code name is the
#       environment's name) and that client's people, one a line. No other client's names enter it.
#       Written for each environment named on the command line and for each that already has one. An
#       environment whose client isn't in the list stops the run before anything changes.
# It prints counts and the list's fingerprint, never a name, then the installs that read each
# copy. It never runs as the account that ran sudo.
#
# For the tests only: NAMES_LIST_ROOT moves both folders into one folder and runs without root; the
# group and the owners are then not set, and each change is said. KIT_ROOT_NODE names the Node.
set -Eeuo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/lib.sh"

GROUP=_recursicanames
TEST_ROOT="${NAMES_LIST_ROOT:-}"
PRIVATE_DIR="$TEST_ROOT/opt/recursica-private"
ENV_DIR="$TEST_ROOT/etc/recursica-harness/environments"
CONF="${TEST_ROOT}/etc/agent-cluster.conf"

fail() {
  echo "names-list-install: $*" >&2
  exit 1
}

if [ -z "$TEST_ROOT" ]; then
  [ "$(id -u)" = 0 ] || fail "run it with sudo, from root's kit: sudo /opt/recursica-kit/current/circlechat/kit/names-list-install.sh < <source>"
  [ "$OS" = Darwin ] || fail "the Studio's copies are made on its Mac: the group goes through dseditgroup."
  NODE="$(root_node)" || fail "no Node that only root can change (above)."
else
  NODE="${KIT_ROOT_NODE:?set KIT_ROOT_NODE for the tests}"
fi

# The environments named on the command line, checked before anything changes.
envs=()
for e in "$@"; do
  [[ "$e" =~ ^[a-z][a-z0-9]{1,11}$ ]] || fail "$e is no environment's name. Nothing changed."
  envs+=("$e")
done

# And each that already has a screener list, so each is rewritten from the same source.
for f in "$ENV_DIR"/*-names.txt; do
  [ -e "$f" ] || continue
  e="$(basename "$f" -names.txt)"
  [[ "$e" =~ ^[a-z][a-z0-9]{1,11}$ ]] || fail "$f isn't named for an environment. Nothing changed."
  case " ${envs[*]-} " in *" $e "*) ;; *) envs+=("$e") ;; esac
done

# The owner, read from the cluster's settings, never run.
OWNER="$(sed -n 's/^OWNER=//p' "$CONF" 2>/dev/null | tail -1)"
[ -n "$OWNER" ] || fail "no OWNER in $CONF: the cluster's settings name the account whose commit hooks read the list."
[ "$OWNER" != root ] || fail "OWNER in $CONF is root."

WORK="$(mktemp -d "${TMPDIR:-/tmp}/names-list.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"
mkdir "$WORK/in" "$WORK/out"
cat >"$WORK/in/source.json"
[ -s "$WORK/in/source.json" ] || fail "nothing on standard input: give the source with < <source>."
"$NODE" "$HERE/../../buzz-agents/scripts/names-list.mjs" check "$WORK/in/source.json" >/dev/null ||
  fail "the source has problems (above). Nothing changed."
"$NODE" "$HERE/../../buzz-agents/scripts/names-list.mjs" split "$WORK/in/source.json" "$WORK/out" ${envs[@]+"${envs[@]}"} ||
  fail "the screener lists can't be made (above). Nothing changed."

# A folder of root's, with no write for group or others, never a link. One that is missing is made with
# the mode given; one that is there keeps its mode, and is refused if others can write in it.
root_folder() {
  local d="$1" mode="$2"
  [ ! -L "$d" ] || fail "$d is a link. Remove it, then run this again."
  if [ ! -d "$d" ]; then
    mkdir -p "$d"
    chmod "$mode" "$d"
    [ -n "$TEST_ROOT" ] || chown root:wheel "$d"
    echo "made $d"
  fi
  local perm owner
  # GNU stat reads -f as "the file system's", so each system gets its own form (OS is lib.sh's).
  if [ "$OS" = Darwin ]; then perm="$(stat -f '%Lp' "$d")"; else perm="$(stat -c '%a' "$d")"; fi
  [ $((8#$perm & 8#022)) = 0 ] || fail "$d is writable by its group or others. Take that away (sudo chmod go-w $d), then run this again."
  if [ -z "$TEST_ROOT" ]; then
    if [ "$OS" = Darwin ]; then owner="$(stat -f '%u' "$d")"; else owner="$(stat -c '%u' "$d")"; fi
    [ "$owner" = 0 ] || fail "$d isn't root's. Make it root's (sudo chown root:wheel $d), then run this again."
  fi
}

# Puts a new file in place of the old one in one step. A link or a folder in its place stops the run.
place() {
  local src="$1" dest="$2" group="$3" mode="$4"
  [ ! -L "$dest" ] || fail "$dest is a link. Remove it, then run this again. Nothing more changed."
  [ ! -e "$dest" ] || [ -f "$dest" ] || fail "$dest isn't a file. Nothing more changed."
  if [ -f "$dest" ] && cmp -s "$src" "$dest"; then
    echo "unchanged: $dest"
  else
    cp "$src" "$dest.new"
    [ -n "$TEST_ROOT" ] || chown "root:$group" "$dest.new"
    chmod "$mode" "$dest.new"
    mv -f "$dest.new" "$dest"
    echo "written: $dest"
  fi
  [ -n "$TEST_ROOT" ] || chown "root:$group" "$dest"
  chmod "$mode" "$dest"
}

# The group, with the owner as its only member.
if [ -z "$TEST_ROOT" ]; then
  if ! dseditgroup -o read "$GROUP" >/dev/null 2>&1; then
    dseditgroup -o create -r "Recursica names list" "$GROUP"
    echo "made the group $GROUP"
  fi
  dseditgroup -o checkmember -m "$OWNER" "$GROUP" >/dev/null 2>&1 || {
    dseditgroup -o edit -a "$OWNER" -t user "$GROUP"
    echo "added $OWNER to $GROUP"
  }
  for m in $(dscl . -read "/Groups/$GROUP" GroupMembership 2>/dev/null | sed 's/^GroupMembership://'); do
    [ "$m" = "$OWNER" ] && continue
    dseditgroup -o edit -d "$m" -t user "$GROUP"
    echo "took $m out of $GROUP: its only member is $OWNER"
  done
else
  echo "test: the group $GROUP, with $OWNER alone, is not set"
fi

root_folder "$PRIVATE_DIR" 755
place "$WORK/out/list.json" "$PRIVATE_DIR/local-redactions.json" "$GROUP" 440

written=()
for e in ${envs[@]+"${envs[@]}"}; do
  if [ ! -s "$WORK/out/$e-names.txt" ]; then
    echo "$e: no spelling of 1 to 3 words for its screener, so its list is left as it was"
    continue
  fi
  root_folder "$ENV_DIR" 700
  place "$WORK/out/$e-names.txt" "$ENV_DIR/$e-names.txt" wheel 600
  written+=("$e")
done
envs=(${written[@]+"${written[@]}"})

"$NODE" "$HERE/../../buzz-agents/scripts/names-list.mjs" fingerprint "$PRIVATE_DIR/local-redactions.json"
echo "Next, so each reader takes the new list:"
echo "  Alan:        sudo /opt/recursica-harness-deploy/current/deploy/install-harness.sh alan"
for e in ${envs[@]+"${envs[@]}"}; do
  echo "  $e screener: sudo /opt/recursica-harness-deploy/current/deploy/install-harness.sh --environment $e screener"
done
echo "  CI:          each repo's next run prints the fingerprint it got; it must match the one above"
