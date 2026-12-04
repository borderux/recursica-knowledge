#!/usr/bin/env bash
# Root's own copies of restic and rclone, for the RecursicaChat server's backups and restore tests.
# recursicachat/install.sh runs this script as root, on a Mac. Safe to rerun.
#
#   kit/root-tools.sh <node>      <node>: a Node only root can change, which reads the pins
#
# Homebrew's restic and rclone belong to the account that installed Homebrew, so that account could
# change a program root runs. So the backups run pinned releases instead (kit/root-tools.mjs):
#   1. For each tool, the script downloads the release's archive from the tool's own GitHub release,
#      into a folder only root opens, and checks the archive's SHA-256 against the pin. An archive
#      with any other hash installs nothing, and the script stops.
#   2. Only then does the script unpack the program and install the program as
#      /opt/recursica-tools/bin/<tool>, root:wheel 755, in one rename. /opt/recursica-tools/<tool>.sha256
#      records the archive's hash, so a tool already at the pin is never downloaded again.
#   3. The script stops unless only root can change each installed program, the file and each folder
#      above the file (kit/lib.sh root_only_path).
#
# The tests run the script as any account, with ROOT_TOOLS_ROOT (the folder in place of
# /opt/recursica-tools), ROOT_TOOLS_PINS (a file of the lines root-tools.mjs prints) and
# ROOT_TOOLS_CURL (a stand-in for curl). Root never reads the three settings.
set -euo pipefail
umask 022
HERE="$(cd "$(dirname "$0")" && pwd)"
NODE="${1:?usage: root-tools.sh <node>}"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/lib.sh"

if [ "$(id -u)" = 0 ]; then
  ROOT=/opt/recursica-tools
  CURL=/usr/bin/curl
  pins() {
    local arch
    case "$(uname -m)" in arm64) arch=arm64 ;; x86_64) arch=amd64 ;; *) echo "root-tools.sh: no pinned release for $(uname -m)" >&2; return 1 ;; esac
    "$NODE" "$HERE/root-tools.mjs" lines "$arch"
  }
  owned() { chown -R root:wheel "$@"; }
else
  [ -n "${ROOT_TOOLS_ROOT:-}" ] || { echo "root-tools.sh: run it as root, through sudo."; exit 1; }
  ROOT="$ROOT_TOOLS_ROOT"
  CURL="${ROOT_TOOLS_CURL:-/usr/bin/curl}"
  pins() { cat "${ROOT_TOOLS_PINS:?ROOT_TOOLS_PINS}"; }
  owned() { :; }
fi
BIN="$ROOT/bin"
# A file's SHA-256: macOS's shasum, or sha256sum on the Linux the tests run on.
sha256() { if [ -x /usr/bin/shasum ]; then /usr/bin/shasum -a 256 "$1"; else sha256sum "$1"; fi | cut -d' ' -f1; }

LINES="$(pins)" || { echo "root-tools.sh: the pins could not be read (the lines above say why). Nothing was installed."; exit 1; }
[ -n "$LINES" ] || { echo "root-tools.sh: no pinned tool. Nothing was installed."; exit 1; }

mkdir -p "$BIN"
owned "$ROOT"
chmod 755 "$ROOT" "$BIN"
WORK="$(mktemp -d /var/tmp/root-tools.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"

n=0
while read -r -u 3 name kind member sha url; do
  [ -n "$name" ] || continue
  n=$((n + 1))
  [[ "$name" =~ ^[a-z]+$ ]] && [[ "$sha" =~ ^[0-9a-f]{64}$ ]] && [[ "$url" =~ ^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/download/ ]] ||
    { echo "root-tools.sh: the pin for ${name:-a tool} is not a name, a SHA-256 and a GitHub release address. Nothing more was installed."; exit 1; }
  dest="$BIN/$name"
  if [ -x "$dest" ] && [ "$(cat "$ROOT/$name.sha256" 2>/dev/null)" = "$sha" ]; then
    echo "$name is at the pinned release"
    continue
  fi
  echo "Downloading $name from $url."
  "$CURL" -fsSL --retry 3 -o "$WORK/$name.archive" "$url"
  got="$(sha256 "$WORK/$name.archive")"
  if [ "$got" != "$sha" ]; then
    echo "root-tools.sh: the $name archive's SHA-256 is $got, and kit/root-tools.mjs pins $sha. $name was not installed."
    exit 1
  fi
  case "$kind" in
    bz2) bunzip2 -c "$WORK/$name.archive" > "$WORK/$name" ;;
    zip)
      [[ "$member" =~ ^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ ]] && [[ "$member" != *..* ]] || { echo "root-tools.sh: the pin for $name names no program in the archive."; exit 1; }
      unzip -p "$WORK/$name.archive" "$member" > "$WORK/$name" ;;
    *) echo "root-tools.sh: the pin for $name names an archive kind this script doesn't unpack: $kind."; exit 1 ;;
  esac
  [ -s "$WORK/$name" ] || { echo "root-tools.sh: the $name archive holds no $name. $name was not installed."; exit 1; }
  chmod 755 "$WORK/$name"
  owned "$WORK/$name"
  mv -f "$WORK/$name" "$dest.new"
  mv -f "$dest.new" "$dest"
  printf '%s\n' "$sha" > "$ROOT/$name.sha256.new"
  chmod 644 "$ROOT/$name.sha256.new"
  owned "$ROOT/$name.sha256.new"
  mv -f "$ROOT/$name.sha256.new" "$ROOT/$name.sha256"
  echo "Installed $name in $dest."
done 3<<<"$LINES"

# Only root may change each program root runs. The tests' folder is the test account's own.
if [ "$(id -u)" = 0 ]; then
  while read -r name _; do
    [ -n "$name" ] || continue
    root_only_path "$BIN/$name" || { echo "root-tools.sh: another account can change $BIN/$name or a folder above it. Make $ROOT and each folder above it root's alone, then run this script again."; exit 1; }
  done <<<"$LINES"
fi
echo "root-tools.sh: $n tool(s) checked in $BIN."
