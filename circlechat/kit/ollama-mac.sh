#!/bin/bash
# The kit's Ollama server on a Mac control computer, as its own hidden account. kit/lib.sh
# mac_services runs this script from setup-host.sh. Safe to rerun.
#
#   kit/ollama-mac.sh <port> [NAME=value ...]      the NAME=value settings come from site.json
#
# Every prompt to a local model passes through this server. Homebrew's Ollama belongs to the account
# that installed Homebrew, and a server that runs as that account shares its files and its memory.
# So the server runs a release only root can change, as an account that only runs the server:
#   1. The pinned release (kit/ollama.mjs OLLAMA_MAC_RELEASE): the script downloads the archive,
#      checks the archive's SHA-256, and only then unpacks it into /opt/recursica-ollama/<version>,
#      owned by root. A version already there is never downloaded again.
#   2. A hidden account, _recursicaollama, with no login shell and no password.
#   3. /var/lib/recursica-ollama, mode 700, the account's home and models folder. The first run moves
#      the models the owner's Ollama pulled, ~/.ollama/models, there, with one rename, when both sit
#      on the same disk. The server stops first. Nothing is downloaded again.
#   4. The LaunchDaemon io.recursica.ollama, which runs `ollama serve` as the account, on 127.0.0.1
#      only, with the server's settings from site.json, and with OLLAMA_NO_CLOUD=1.
#   5. The check that the running server has Ollama's cloud features off. Cloud on stops the script.
# The owner's own ollama command still works as a client: it talks to the server over HTTP.
# In a setup-host.sh that root started on a Mac, the script runs as root too, and the owner's models
# folder is the cluster owner's (kit/setup-as.sh).
#
# OLLAMA_MAC_ROOT, OLLAMA_MAC_STATE, OLLAMA_OLD_MODELS and OLLAMA_START_TRIES are for the tests.
set -euo pipefail
# Started by root on a Mac, the system's folders only, before the first command: sudo keeps the
# admin's PATH, which can hold folders the owner can change, such as Homebrew's (kit/setup-as.sh).
[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/lib.sh"
setup_as kit/ollama-mac.sh "$HERE/../.." "$@"
PORT="${1:?usage: ollama-mac.sh <port> [NAME=value ...]}"
shift
ACCOUNT=_recursicaollama
ROOT="${OLLAMA_MAC_ROOT:-/opt/recursica-ollama}"
STATE="${OLLAMA_MAC_STATE:-/var/lib/recursica-ollama}"
OLD_MODELS="${OLLAMA_OLD_MODELS:-$(kit_home)/.ollama/models}"

read -r VERSION URL SHA < <(node --input-type=module -e '
  const { OLLAMA_MAC_RELEASE: r } = await import(process.argv[1]);
  console.log(r.version, r.url, r.sha256);
' "$HERE/ollama.mjs")
DIR="$ROOT/$VERSION"

# 1. The pinned release, checked before the archive is unpacked.
if [ "$(cat "$DIR/.sha256" 2>/dev/null)" != "$SHA" ]; then
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  echo "Downloading Ollama $VERSION for macOS."
  curl -fsSL --retry 3 -o "$work/ollama.tgz" "$URL"
  got="$(shasum -a 256 "$work/ollama.tgz" | cut -d' ' -f1)"
  if [ "$got" != "$SHA" ]; then
    echo "The Ollama archive's SHA-256 is $got, and kit/ollama.mjs pins $SHA. Nothing was installed."
    exit 1
  fi
  as_root mkdir -p "$ROOT"
  as_root rm -rf "$DIR.new"
  as_root mkdir -p "$DIR.new"
  as_root tar -xzf "$work/ollama.tgz" -C "$DIR.new" --no-same-owner
  as_root test -x "$DIR.new/ollama" || { as_root rm -rf "$DIR.new"; echo "The Ollama archive holds no ollama. Nothing was installed."; exit 1; }
  printf '%s\n' "$SHA" | as_root tee "$DIR.new/.sha256" >/dev/null
  as_root chown -R root:wheel "$DIR.new"
  as_root chmod -R go-w "$DIR.new"
  as_root rm -rf "$DIR"
  as_root mv "$DIR.new" "$DIR"
  echo "Installed Ollama $VERSION in $DIR."
fi

# 2. The hidden account, with no login shell, no password and no home outside the state folder.
if ! id -u "$ACCOUNT" >/dev/null 2>&1; then
  uid=""
  for n in $(seq 401 499); do
    if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
  done
  [ -n "$uid" ] || { echo "No free id from 401 to 499 for $ACCOUNT."; exit 1; }
  as_root dscl . -create "/Groups/$ACCOUNT" PrimaryGroupID "$uid"
  as_root dscl . -create "/Groups/$ACCOUNT" RealName "Recursica Ollama server"
  as_root dscl . -create "/Users/$ACCOUNT"
  as_root dscl . -create "/Users/$ACCOUNT" UniqueID "$uid"
  as_root dscl . -create "/Users/$ACCOUNT" PrimaryGroupID "$uid"
  as_root dscl . -create "/Users/$ACCOUNT" UserShell /usr/bin/false
  as_root dscl . -create "/Users/$ACCOUNT" NFSHomeDirectory "$STATE"
  as_root dscl . -create "/Users/$ACCOUNT" RealName "Recursica Ollama server"
  as_root dscl . -create "/Users/$ACCOUNT" IsHidden 1
  as_root dscl . -create "/Users/$ACCOUNT" Password '*'
  echo "Made the account $ACCOUNT."
fi

# The disk a path sits on. GNU stat (Linux, where the tests run) and BSD stat take different options.
disk_of() {
  if stat -c %d / >/dev/null 2>&1; then ${2:-} stat -c %d "$1"; else ${2:-} stat -f %d "$1"; fi
}

# 3. The state folder, and the owner's models, moved once. A move to another disk would copy every
# model, so the script then says what to do instead.
as_root install -d -m 700 -o "$ACCOUNT" -g "$ACCOUNT" "$STATE"
if ! as_root test -d "$STATE/models" && [ -d "$OLD_MODELS" ]; then
  if [ "$(disk_of "$OLD_MODELS")" != "$(disk_of "$STATE" as_root)" ]; then
    echo "$OLD_MODELS and $STATE sit on different disks, so a move would copy every model. Nothing moved. Either move the folder by hand, with the server stopped:"
    echo "  sudo launchctl bootout system/io.recursica.ollama; sudo mv $OLD_MODELS $STATE/models && sudo chown -R $ACCOUNT:$ACCOUNT $STATE/models"
    echo "or let the server pull each model again. Then run setup-host.sh again."
    exit 1
  fi
  # The move stops the server, so a live model run stops the setup first (kit/live-runs.mjs).
  live_runs_check "the Ollama server's move to its own account"
  as_root launchctl bootout system/io.recursica.ollama 2>/dev/null || true
  as_root mv "$OLD_MODELS" "$STATE/models"
  echo "Moved the models from $OLD_MODELS to $STATE/models."
fi
as_root install -d -m 700 -o "$ACCOUNT" -g "$ACCOUNT" "$STATE/models"
as_root chown -R "$ACCOUNT:$ACCOUNT" "$STATE"

# 4. The service, as the account, with Ollama's cloud features off: no cloud model and no web search
# through ollama.com.
install_unit ollama "HOME=$STATE OLLAMA_HOST=127.0.0.1:$PORT OLLAMA_MODELS=$STATE/models OLLAMA_NO_CLOUD=1${*:+ $*} exec $DIR/ollama serve" "$STATE" "$ACCOUNT"

# 5. The running server has cloud off (kit/lib.sh ollama_cloud_check).
ollama_cloud_check "127.0.0.1:$PORT" "tail -n 50 ${UNIT_LOG_DIR:-/tmp}/ollama.log" || exit 1
