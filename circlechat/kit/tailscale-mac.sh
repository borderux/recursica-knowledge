#!/bin/bash
# Root's own Tailscale on a Mac: tailscaled, the daemon that runs as root, and tailscale, its command,
# built from Tailscale's source in a build account, never as root, at the pins in kit/tailscale-mac.mjs.
# Run it with sudo, from root's own copy of the kit:
#
#   sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh build
#   sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh swap
#   sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh status
#
# A Node only root can change reads the pins: root's Node (kit/lib.sh root_node), or the one named
# after the command, such as tailscale-mac.sh build /opt/node/v24.22.3/bin/node.
#
# Homebrew's Tailscale belongs to the account that installed Homebrew, so that account could change a
# program root runs. Tailscale publishes no macOS program to pin outside its app. So:
#
# build: builds both programs and installs root's copies. The running daemon is untouched. Safe to rerun:
# a build at the pins is never built again.
#   1. The build account _tailscale_build: a hidden account with no shell, no password and a group of its
#      own, never in the admin, staff, wheel or docker group, made once with a free id from 401 to 499.
#      Its home, /opt/tailscale-build, is its own, mode 700, and holds the build and Go's caches.
#   2. Root downloads Go's macOS release from go.dev into a folder only root opens, and checks the
#      archive's SHA-256 against the pin. Root checks each name and kind in the archive (only folders and
#      plain files, all in go/), then unpacks it into a folder root owns, which the build account can
#      read and not change.
#   3. The build account fetches the pinned commit from Tailscale's repository on GitHub, and stops
#      when the tag names another commit. It builds tailscale and tailscaled as Tailscale's
#      build_dist.sh does, with the version stamps: go build -trimpath, with GOTOOLCHAIN=local (no
#      other Go is downloaded) and -mod=readonly (each module is checked against the commit's go.sum).
#   4. Root copies each program into /opt/recursica-tools/bin, root:wheel 755, and checks that it is a
#      program for this Mac's processor. The build account runs each copy, never root, to check its
#      version and commit. Then root moves the copies into place, and records the pins and each
#      program's SHA-256 in /opt/recursica-tools/tailscale.build.
#
# swap: in a quiet window, at the computer. tailscaled stops, and the tailnet drops for a few seconds, so
# a person using the computer over Tailscale loses the session. Root keeps a copy of the program the
# daemon ran, /opt/recursica-tools/tailscaled.before-swap, then runs
# /opt/recursica-tools/bin/tailscaled install-system-daemon, from root's copy, with the system's PATH.
# Tailscale's own step copies the program to /usr/local/bin/tailscaled, writes the LaunchDaemon
# com.tailscale.tailscaled and starts it. The script then checks the copy, the LaunchDaemon and the
# daemon's version, and prints the undo.
#
# status: prints root's build, and whether the daemon runs it. Changes nothing.
#
# The tests run the script as any account, with TAILSCALE_MAC_ROOT (the folder in place of
# /opt/recursica-tools; the daemon's program and job go there too), TAILSCALE_MAC_PINS (a file of the
# lines tailscale-mac.mjs prints) and TAILSCALE_MAC_CURL (a stand-in for curl). The build then runs as
# the test's account. Root never reads the three settings.
set -euo pipefail
umask 022
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
CMD="${1:-}" NODE="${2:-}"
fail() { echo "tailscale-mac.sh: $1" >&2; exit 1; }
case "$CMD" in build|swap|status) ;; *) echo "usage: tailscale-mac.sh build|swap|status [<node>]" >&2; exit 2 ;; esac
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/lib.sh"

if [ "$(id -u)" = 0 ]; then
  TEST=false
  [ "$(uname -s)" = Darwin ] || fail "root's own Tailscale is for a Mac."
  [ -n "$NODE" ] || NODE="$(root_node)" || fail "no Node that only root can change (the lines above say why). Nothing changed."
  # Root runs this script, its pins and its Node only from places only root can change.
  for f in "$HERE/tailscale-mac.sh" "$HERE/tailscale-mac.mjs" "$HERE/root-tools.mjs" "$HERE/lib.sh" "$NODE"; do
    root_only_path "$f" || fail "another account can change $f or a folder above it. Run this script from root's own copy of the kit, /opt/recursica-kit/current/circlechat/kit, with a Node only root can change, such as /opt/node/v24.22.3/bin/node."
  done
  ROOT=/opt/recursica-tools
  CURL=/usr/bin/curl
  DAEMON_BIN=/usr/local/bin/tailscaled
  DAEMON_PLIST=/Library/LaunchDaemons/com.tailscale.tailscaled.plist
  case "$(uname -m)" in arm64) ARCH=arm64 ;; x86_64) ARCH=amd64 ;; *) fail "no pinned Go for $(uname -m)." ;; esac
  pins() { "$NODE" "$HERE/tailscale-mac.mjs" lines "$ARCH"; }
  owned() { chown -R root:wheel "$@"; }
else
  [ -n "${TAILSCALE_MAC_ROOT:-}" ] || fail "run it as root, through sudo."
  [ -n "$NODE" ] || fail "the tests name their Node after the command."
  TEST=true
  ROOT="$TAILSCALE_MAC_ROOT"
  CURL="${TAILSCALE_MAC_CURL:-/usr/bin/curl}"
  DAEMON_BIN="$ROOT/daemon/tailscaled"
  DAEMON_PLIST="$ROOT/daemon/com.tailscale.tailscaled.plist"
  pins() { cat "${TAILSCALE_MAC_PINS:?TAILSCALE_MAC_PINS}"; }
  owned() { :; }
fi
BIN="$ROOT/bin"
RECORD="$ROOT/tailscale.build"
BEFORE="$ROOT/tailscaled.before-swap"
# A file's SHA-256: macOS's shasum, or sha256sum on the Linux the tests run on.
sha256() { if [ -x /usr/bin/shasum ]; then /usr/bin/shasum -a 256 "$1"; else sha256sum "$1"; fi | cut -d' ' -f1; }

# The pins, each checked for its shape.
LINES="$(pins)" || fail "the pins could not be read (the lines above say why). Nothing changed."
TS_VERSION="" TS_TAG="" TS_COMMIT="" TS_LONG="" TS_REPO="" GO_VERSION="" GO_URL="" GO_SHA256="" BUILD_ACCOUNT="" BUILD_HOME=""
while read -r k v; do
  case "$k" in
    version) TS_VERSION="$v" ;; tag) TS_TAG="$v" ;; commit) TS_COMMIT="$v" ;; long) TS_LONG="$v" ;; repo) TS_REPO="$v" ;;
    go_version) GO_VERSION="$v" ;; go_url) GO_URL="$v" ;; go_sha256) GO_SHA256="$v" ;;
    build_account) BUILD_ACCOUNT="$v" ;; build_home) BUILD_HOME="$v" ;;
    "") ;;
    *) fail "the pins hold a line this script doesn't read: $k. Nothing changed." ;;
  esac
done <<<"$LINES"
[[ "$TS_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && [ "$TS_TAG" = "v$TS_VERSION" ] && [[ "$TS_COMMIT" =~ ^[0-9a-f]{40}$ ]] &&
  [ "$TS_LONG" = "$TS_VERSION-t${TS_COMMIT:0:9}" ] && [[ "$GO_VERSION" =~ ^1\.[0-9]+\.[0-9]+$ ]] && [[ "$GO_SHA256" =~ ^[0-9a-f]{64}$ ]] &&
  [[ "$BUILD_ACCOUNT" =~ ^_[a-z_]+$ ]] && [[ "$BUILD_HOME" =~ ^/[A-Za-z0-9._/-]+$ ]] && [[ "$BUILD_HOME" != *..* ]] ||
  fail "the pins are not a version, its tag, a full commit, Go's version and a SHA-256, and the build account. Nothing changed."
if [ "$TEST" = false ]; then
  [ "$TS_REPO" = https://github.com/tailscale/tailscale.git ] && [ "$GO_URL" = "https://go.dev/dl/go$GO_VERSION.darwin-$ARCH.tar.gz" ] ||
    fail "the pins name another repository than Tailscale's on GitHub, or another Go archive than go.dev's. Nothing changed."
fi

# The record of root's build: the pins it was built from, then each program's SHA-256.
want_record() { printf 'version %s\ncommit %s\ngo %s\ngo_sha256 %s\n' "$TS_VERSION" "$TS_COMMIT" "$GO_VERSION" "$GO_SHA256"; }
recorded() { sed -n "s/^$1 //p" "$RECORD" 2>/dev/null; }
# Whether root's two programs are the build the record names, at the pins.
built_at_pins() {
  [ -f "$RECORD" ] && [ "$(head -4 "$RECORD")" = "$(want_record)" ] || return 1
  local p
  for p in tailscale tailscaled; do
    [ -f "$BIN/$p" ] && [ ! -L "$BIN/$p" ] && [ "$(sha256 "$BIN/$p")" = "$(recorded "$p")" ] || return 1
  done
}
# Only root can change each program, the record, and each folder above them.
root_only_build() {
  [ "$TEST" = true ] && return 0
  local f
  for f in "$BIN/tailscale" "$BIN/tailscaled" "$RECORD"; do
    root_only_path "$f" || fail "another account can change $f or a folder above it. Make $ROOT and each folder above it root's alone, then run build again."
  done
}

# The build account's commands: as the build account, with only the settings below, from its home.
# The guard stops a command that runs as any other account. GO is Go's command, in a folder root
# made, which the build account can read and not change.
GO_DIR="" GO=""
as_build() {
  local step="$1"; shift
  local env=(HOME="$BUILD_HOME" PATH="$(dirname "$GO"):/usr/bin:/bin:/usr/sbin:/sbin" LANG=C TMPDIR="$BUILD_HOME/tmp"
    GOENV=off GOTOOLCHAIN=local GOFLAGS=-mod=readonly GOPATH="$BUILD_HOME/go" GOCACHE="$BUILD_HOME/cache" GOMODCACHE="$BUILD_HOME/go/pkg/mod"
    GOPROXY=https://proxy.golang.org GOSUMDB=sum.golang.org CGO_ENABLED=1
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0)
  if [ "$TEST" = true ]; then
    (cd "$BUILD_HOME" && env -i "${env[@]}" /bin/sh -c "$step" sh "$@")
  else
    (cd / && /usr/bin/sudo -u "$BUILD_ACCOUNT" -H /usr/bin/env -i "${env[@]}" /bin/sh -c "$BUILD_GUARD$step" sh "$BUILD_ACCOUNT" "$@")
  fi
}
# shellcheck disable=SC2016 # expanded by the build account's shell
BUILD_GUARD='[ "$(id -un)" = "$1" ] || { echo "a build step ran as $(id -un), not as the build account $1" >&2; exit 1; }; shift; cd "$HOME" || exit 1
'


# The build account, made once, as recursicachat/install.sh makes the server's build account.
build_account() {
  if ! id -u "$BUILD_ACCOUNT" >/dev/null 2>&1; then
    local uid="" n
    for n in $(seq 401 499); do
      if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
    done
    [ -n "$uid" ] || fail "no free id from 401 to 499 for the build account $BUILD_ACCOUNT."
    dscl . -create "/Groups/$BUILD_ACCOUNT" PrimaryGroupID "$uid"
    dscl . -create "/Groups/$BUILD_ACCOUNT" RealName "Tailscale build"
    dscl . -create "/Users/$BUILD_ACCOUNT"
    dscl . -create "/Users/$BUILD_ACCOUNT" UniqueID "$uid"
    dscl . -create "/Users/$BUILD_ACCOUNT" PrimaryGroupID "$uid"
    dscl . -create "/Users/$BUILD_ACCOUNT" UserShell /usr/bin/false
    dscl . -create "/Users/$BUILD_ACCOUNT" NFSHomeDirectory "$BUILD_HOME"
    dscl . -create "/Users/$BUILD_ACCOUNT" RealName "Tailscale build"
    dscl . -create "/Users/$BUILD_ACCOUNT" IsHidden 1
    dscl . -create "/Users/$BUILD_ACCOUNT" Password '*'
    echo "Made the build account $BUILD_ACCOUNT."
  fi
  local id; id="$(id -u "$BUILD_ACCOUNT")"
  [ "$id" -ge 401 ] && [ "$id" -le 499 ] && [ "$id" != "${SUDO_UID:-}" ] || fail "the build account $BUILD_ACCOUNT has the id $id, outside 401 to 499 or the id of the account that ran sudo."
  local g
  for g in admin staff wheel docker; do
    if dseditgroup -o checkmember -m "$BUILD_ACCOUNT" "$g" >/dev/null 2>&1; then fail "the build account $BUILD_ACCOUNT must not be in the group $g."; fi
  done
  [ ! -L "$BUILD_HOME" ] || fail "$BUILD_HOME is a link: remove it, then run build again."
  mkdir -p "$BUILD_HOME" && chown "$BUILD_ACCOUNT:$BUILD_ACCOUNT" "$BUILD_HOME" && chmod 700 "$BUILD_HOME"
}

# The build account's step: fetch the pinned commit, check the tag, and build both programs into out/.
#   $1 repository  $2 tag  $3 commit  $4 long version  $5 version
# shellcheck disable=SC2016 # expanded by the build account's shell
BUILD_STEP='set -eu
repo=$1 tag=$2 commit=$3 long=$4 version=$5
mkdir -p tmp
rm -rf src out
git init -q src
cd src
git remote add origin "$repo"
git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}" > ../tmp/tag
named=$(awk -v r="refs/tags/$tag^{}" "\$2 == r { print \$1 }" ../tmp/tag)
[ -n "$named" ] || named=$(awk -v r="refs/tags/$tag" "\$2 == r { print \$1 }" ../tmp/tag)
[ -n "$named" ] || { echo "the repository has no tag $tag" >&2; exit 1; }
[ "$named" = "$commit" ] || { echo "the tag $tag names the commit $named, and the pin names $commit" >&2; exit 1; }
git fetch -q --depth 1 origin "$commit"
git -c advice.detachedHead=false checkout -q --detach FETCH_HEAD
[ "$(git rev-parse HEAD)" = "$commit" ] || { echo "the checkout is not the commit $commit" >&2; exit 1; }
[ "$(go env GOVERSION)" = "go$(sed -n "s/^go //p" go.mod)" ] || { echo "the commit asks for Go $(sed -n "s/^go //p" go.mod), and the pin is $(go env GOVERSION)" >&2; exit 1; }
# The version stamps of Tailscale build_dist.sh, from the version the pins give (TS_VERSION_LONG),
# which mkversion checks against the commit.
vars=$(TS_VERSION_LONG="$long" TS_VERSION_GIT_HASH="$commit" ./build_dist.sh shellvars)
for want in "VERSION_SHORT=\"$version\"" "VERSION_LONG=\"$long\"" "VERSION_GIT_HASH=\"$commit\""; do
  printf "%s\n" "$vars" | grep -xF "$want" >/dev/null || { echo "build_dist.sh shellvars printed no $want" >&2; exit 1; }
done
ldflags="-X tailscale.com/version.longStamp=$long -X tailscale.com/version.shortStamp=$version -X tailscale.com/version.gitCommitStamp=$commit"
mkdir ../out
go build -trimpath -ldflags "$ldflags" -o ../out/tailscale ./cmd/tailscale
go build -trimpath -ldflags "$ldflags" -o ../out/tailscaled ./cmd/tailscaled
'

build() {
  if built_at_pins; then
    root_only_build
    echo "Root's Tailscale is at the pins: $TS_VERSION, commit $TS_COMMIT, Go $GO_VERSION. Nothing was built."
    return 0
  fi
  [ "$TEST" = true ] || build_account
  mkdir -p "$BIN"
  owned "$ROOT"
  chmod 755 "$ROOT" "$BIN"
  WORK="$(mktemp -d /var/tmp/tailscale-mac.XXXXXX)"
  GO_DIR="$(mktemp -d "$ROOT/.go-build.XXXXXX")"
  trap 'rm -rf "$WORK" "$GO_DIR"; rm -f "$BIN/.tailscale.new" "$BIN/.tailscaled.new"' EXIT
  chmod 700 "$WORK"

  # Go, checked before anything is unpacked.
  echo "Downloading Go $GO_VERSION from $GO_URL."
  "$CURL" -fsSL --retry 3 -o "$WORK/go.tgz" "$GO_URL"
  local got; got="$(sha256 "$WORK/go.tgz")"
  [ "$got" = "$GO_SHA256" ] || fail "Go's archive has the SHA-256 $got, and kit/tailscale-mac.mjs pins $GO_SHA256. Nothing was built."
  tar -tzf "$WORK/go.tgz" > "$WORK/go.names" || fail "Go's archive could not be read. Nothing was built."
  tar -tzvf "$WORK/go.tgz" | cut -c1 > "$WORK/go.kinds"
  "$NODE" "$HERE/tailscale-mac.mjs" check-go-listing "$WORK/go.names" "$WORK/go.kinds" || fail "Go's archive holds the entries above. Nothing was built."
  tar -xzf "$WORK/go.tgz" -C "$GO_DIR" --no-same-owner || fail "Go's archive could not be unpacked. Nothing was built."
  [ -z "$(find "$GO_DIR" \( -type l -o -perm -4000 -o -perm -2000 \) -print -quit)" ] || fail "Go's unpacked release holds a link or a setuid or setgid file. Nothing was built."
  chmod -R go-w,a+rX "$GO_DIR"
  owned "$GO_DIR"
  GO="$GO_DIR/go/bin/go"
  [ -f "$GO" ] && [ -x "$GO" ] || fail "Go's release holds no go/bin/go. Nothing was built."
  [ "$TEST" = true ] || root_only_path "$GO" || fail "another account can change $GO or a folder above it. Make $ROOT and each folder above it root's alone, then run build again."

  # The build, as the build account.
  echo "Building Tailscale $TS_VERSION (commit $TS_COMMIT) with Go $GO_VERSION, as $BUILD_ACCOUNT."
  as_build "$BUILD_STEP" "$TS_REPO" "$TS_TAG" "$TS_COMMIT" "$TS_LONG" "$TS_VERSION" || fail "the build failed (the lines above say why). Root's Tailscale is unchanged."

  # Root's copies, checked, then moved into place together.
  local p f
  for p in tailscale tailscaled; do
    f="$BUILD_HOME/out/$p"
    [ -f "$f" ] && [ ! -L "$f" ] && [ -s "$f" ] || fail "the build left no program $f. Root's Tailscale is unchanged."
    cat "$f" > "$WORK/$p"
    if [ "$TEST" = false ]; then
      grep -q "^Mach-O 64-bit executable $(uname -m)" <<<"$(file -b "$WORK/$p")" || fail "the built $p is not a program for this Mac's processor. Root's Tailscale is unchanged."
    fi
    chmod 755 "$WORK/$p"
    owned "$WORK/$p"
    mv -f "$WORK/$p" "$BIN/.$p.new"
  done
  # Each copy says the pinned version and commit, run by the build account, never by root.
  # shellcheck disable=SC2016 # expanded by the build account's shell
  as_build 'exec "$1" version' "$BIN/.tailscale.new" > "$WORK/tailscale.version" || fail "the built tailscale could not say its version. Root's Tailscale is unchanged."
  # shellcheck disable=SC2016 # expanded by the build account's shell
  as_build 'exec "$1" --version' "$BIN/.tailscaled.new" > "$WORK/tailscaled.version" || fail "the built tailscaled could not say its version. Root's Tailscale is unchanged."
  for p in tailscale tailscaled; do
    "$NODE" "$HERE/tailscale-mac.mjs" check-version "$WORK/$p.version" "$TS_VERSION" "$TS_COMMIT" || fail "the built $p is not the pinned version (the lines above say why). Root's Tailscale is unchanged."
  done
  { want_record; echo "tailscale $(sha256 "$BIN/.tailscale.new")"; echo "tailscaled $(sha256 "$BIN/.tailscaled.new")"; } > "$RECORD.new"
  chmod 644 "$RECORD.new"
  owned "$RECORD.new"
  mv -f "$BIN/.tailscale.new" "$BIN/tailscale"
  mv -f "$BIN/.tailscaled.new" "$BIN/tailscaled"
  mv -f "$RECORD.new" "$RECORD"
  rm -rf "${BUILD_HOME:?}/out" "${BUILD_HOME:?}/src"
  built_at_pins || fail "root's Tailscale does not match its record after the build. Run build again."
  root_only_build
  echo "Installed root's Tailscale $TS_VERSION in $BIN: tailscale and tailscaled. The daemon still runs its old program until swap."
}

# What the daemon runs now: whether its program is root's build, and the LaunchDaemon's program.
daemon_program() { if [ "$TEST" = true ]; then cat "$ROOT/daemon/program" 2>/dev/null; else plutil -extract ProgramArguments.0 raw -o - "$DAEMON_PLIST" 2>/dev/null; fi; }
daemon_runs_build() {
  [ -f "$DAEMON_BIN" ] && [ ! -L "$DAEMON_BIN" ] && [ "$(sha256 "$DAEMON_BIN")" = "$(recorded tailscaled)" ] && [ "$(daemon_program)" = "$DAEMON_BIN" ]
}
# The daemon's version and state, from root's tailscale. Waits up to 60 seconds for it to run.
daemon_ready() {
  local _ s
  for _ in $(seq 30); do
    s="$("$BIN/tailscale" status --json 2>/dev/null | "$NODE" -e '
      let s = {}; try { s = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch {}
      console.log(`${s.Version ?? ""} ${s.BackendState ?? ""}`);' || true)"
    [ "$s" = "$TS_LONG Running" ] && return 0
    sleep 2
  done
  echo "tailscaled says: ${s:-nothing}" >&2
  return 1
}

swap() {
  built_at_pins || fail "root's Tailscale is not built at the pins, or differs from its record. Run build first. Nothing changed."
  root_only_build
  if [ "$TEST" = false ]; then
    root_only_path "$(dirname "$DAEMON_BIN")" || fail "another account can change $(dirname "$DAEMON_BIN") or a folder above it, where Tailscale's step copies the daemon's program. Nothing changed."
  fi
  if daemon_runs_build; then
    echo "tailscaled already runs root's build, $TS_LONG. Nothing changed."
    return 0
  fi
  if [ -f "$DAEMON_BIN" ]; then
    cat "$DAEMON_BIN" > "$BEFORE.new"
    chmod 755 "$BEFORE.new"
    owned "$BEFORE.new"
    mv -f "$BEFORE.new" "$BEFORE"
    echo "Kept a copy of the program tailscaled ran: $BEFORE."
  fi
  echo "Swapping: tailscaled stops, and the tailnet drops for a few seconds."
  (cd / && env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin HOME=/var/root LANG=C "$BIN/tailscaled" install-system-daemon) ||
    fail "tailscaled install-system-daemon failed (the lines above say why). To go back: sudo $BEFORE install-system-daemon"
  daemon_runs_build || fail "after the swap, $DAEMON_BIN or the LaunchDaemon's program is not root's build. To go back: sudo $BEFORE install-system-daemon"
  if [ "$TEST" = false ]; then
    { root_only_path "$DAEMON_BIN" && root_only_path "$DAEMON_PLIST"; } || fail "another account can change $DAEMON_BIN or $DAEMON_PLIST. To go back: sudo $BEFORE install-system-daemon"
  fi
  daemon_ready || fail "tailscaled did not come back as $TS_LONG, running. Check it with: sudo $BIN/tailscale status. To go back: sudo $BEFORE install-system-daemon"
  echo "tailscaled runs root's build, $TS_LONG, from $DAEMON_BIN. To go back to the program it ran before: sudo $BEFORE install-system-daemon"
}

status() {
  if built_at_pins; then echo "Root's Tailscale in $BIN is at the pins: $TS_VERSION, commit $TS_COMMIT, Go $GO_VERSION."
  elif [ -f "$RECORD" ]; then echo "Root's Tailscale in $BIN is not at the pins, or differs from its record: run build."
  else echo "Root has no Tailscale of its own yet: run build."; fi
  local prog; prog="$(daemon_program || true)"
  if [ -z "$prog" ]; then echo "No LaunchDaemon runs tailscaled: swap installs one that runs root's build."
  elif [ -f "$RECORD" ] && daemon_runs_build; then echo "tailscaled runs root's build, from $DAEMON_BIN."
  else echo "tailscaled runs $prog, which is not root's build: run swap in a quiet window."; fi
}

"$CMD"
