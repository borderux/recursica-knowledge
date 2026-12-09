#!/bin/bash
# The knowledge MCP server as a service on the control computer, from site.json's knowledge block
# (kit/knowledge.mjs; circlechat/README.md, "The knowledge MCP server"). setup-host.sh runs it as the
# owner, who has sudo. Safe to rerun: what exists is kept.
#
#   1. Two system accounts, with no login shell and no home: the server's, which only reads, and
#      the export account, which writes each export (kit/knowledge.mjs knowledgeAccounts).
#   2. The folders: /opt/recursica-knowledge for the exports, and /var/lib/recursica-knowledge for
#      the keys' hashes and the export account's work folder. Both belong to root.
#   3. The first export, when there is none: cluster/knowledge-export.mjs, as root, as the hourly
#      update job runs it. It needs install-cluster.sh's /etc/agent-cluster.conf, which names the
#      kit's repo; without the file, the first export waits for the update job.
#   4. A key for each caller (kit/knowledge-keys.mjs).
#   5. The service, as the server account, serving /opt/recursica-knowledge/current on 127.0.0.1 at
#      knowledge.port, read-only. Then a check: a request with no key gets 401.
# A block with knowledge.instance is a second server: its own server account, keys folder
# (/var/lib/recursica-knowledge-<instance>) and service (knowledge-mcp-<instance>), and the same
# exports and export account. Run it with SITE set to that stack's site.json. On a sealed stack the
# server's log keeps no error text (KNOWLEDGE_MCP_LOG=counts).
# A second server can also be set up as root, with nothing run as the owner: sudo SITE=<the stack's
# site.json> KIT_NODE=<root's Node> knowledge-mcp.sh. Root does so only for a block with
# knowledge.instance, only when no other account can change the site.json, its folder, the Node or
# the kit's files, and never makes the first export, which reads the kit's repo as the owner: the
# exports are the first server's, made by the hourly update job.
# On a Mac, a person may also set up the first server as root, from any admin's account, with no
# KIT_NODE: sudo /opt/recursica-kit/current/circlechat/knowledge-mcp.sh. The owner's steps then run as
# the cluster's owner (kit/setup-as.sh), and setup-host.sh started by root runs it this way.
# Without a knowledge block, the service is removed. The accounts, exports and key files stay.
#
#   knowledge-mcp.sh                 make what is missing
#   knowledge-mcp.sh --rotate <name> also a new key for the caller <name>
set -euo pipefail
# Started by root on a Mac, the system's folders only, before the first command: sudo keeps the
# admin's PATH, which can hold folders the owner can change, such as Homebrew's (kit/setup-as.sh).
[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
ROTATE=()
if [ "${1:-}" = --rotate ]; then ROTATE=(--rotate "${2:?usage: knowledge-mcp.sh [--rotate <caller>]}")
elif [ -n "${1:-}" ]; then echo "usage: knowledge-mcp.sh [--rotate <caller>]"; exit 2; fi
# shellcheck source=circlechat/kit/stack-paths.sh
. "$HERE/kit/stack-paths.sh"
SITE_GIVEN="${SITE:-}"
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/kit/lib.sh"
# The owner, or root on a Mac with no KIT_NODE: who runs each step (kit/setup-as.sh). Root with
# KIT_NODE sets up a second server alone, below.
if [ "$(id -u)" != 0 ] || { [ "$OS" = Darwin ] && [ -z "${KIT_NODE:-}" ]; }; then
  setup_as knowledge-mcp.sh "$HERE/.." "$@"
fi
CC_DIR="${CC_DIR:-$(stack_dir "$(kit_home)")}"
SITE="${SITE:-$(stack_site_file "$CC_DIR")}"
EXPORTS=/opt/recursica-knowledge
# The export account's work folder, the same for every server.
SHARED_STATE=/var/lib/recursica-knowledge

AS_ROOT=""
if [ "$(id -u)" = 0 ] && [ -z "$KIT_ROOT_STARTED" ]; then
  # Root reads only what no other account can change: root's, with no write for the group or others.
  roots_alone() { [ -e "$1" ] && [ ! -L "$1" ] && [ -n "$(find "$1" -maxdepth 0 -user 0 ! -perm -g+w ! -perm -o+w 2>/dev/null)" ]; }
  KIT_NODE="${KIT_NODE:-}"
  [ -n "${SITE_GIVEN:-}" ] && [ -n "$KIT_NODE" ] || { echo "As root, knowledge-mcp.sh sets up a second server only, with nothing run as the owner: sudo SITE=<the stack's site.json> KIT_NODE=<root's Node> $0. Run it as the account that owns the stacks for the first server."; exit 2; }
  for p in "$SITE" "$(dirname "$SITE")" "$KIT_NODE"; do
    roots_alone "$p" || { echo "As root, knowledge-mcp.sh reads only what no other account can change, and another account can change $p."; exit 2; }
  done
  bad="$(find "$HERE" ! -type l \( ! -user 0 -o -perm -g+w -o -perm -o+w \) -print 2>/dev/null | head -1)" || bad="$HERE"
  [ -z "$bad" ] || { echo "As root, knowledge-mcp.sh runs only a kit no other account can change, and another account can change $bad."; exit 2; }
  AS_ROOT=1
fi
NODE_RUN="${KIT_NODE:-node}"
# The service restarts when its unit changes, which cuts a live model run short (kit/lib.sh).
live_runs_check knowledge-mcp.sh
SETTINGS="$("$NODE_RUN" "$HERE/kit/knowledge.mjs" settings "$SITE")" || { echo "$SETTINGS"; exit 2; }
PORT="" SERVER="" EXPORTER="" LOG=""
{ IFS= read -r PORT || true; IFS= read -r SERVER || true; IFS= read -r EXPORTER || true; IFS= read -r STATE || true; IFS= read -r UNIT || true; IFS= read -r LOG || true; } <<<"$SETTINGS"
# With no block the settings name no keys folder or service: the first server's are removed.
# Root sets up a second server alone: never the first server's service, keys folder or removal.
if [ -n "$AS_ROOT" ] && { [ -z "${STATE:-}" ] || [ "$STATE" = /var/lib/recursica-knowledge ]; }; then
  echo "As root, knowledge-mcp.sh sets up a second server only: $SITE has no knowledge block with knowledge.instance."; exit 2
fi
STATE="${STATE:-/var/lib/recursica-knowledge}" UNIT="${UNIT:-knowledge-mcp}"
if [ -z "$PORT" ]; then
  uninstall_unit "$UNIT" >/dev/null
  echo "site.json has no knowledge block: no knowledge MCP server."
  exit 0
fi

# The Node the service, the export and the keys run with: one only root can change. Root runs it for
# the export and the keys, and the server's account for the server, so a Node in Homebrew's folders,
# which the owner's account can change, never runs for either. As root it is KIT_NODE, checked with
# every folder above it; otherwise root_node (kit/lib.sh) finds it.
if [ -n "$AS_ROOT" ]; then
  root_only_path "$KIT_NODE" || { echo "As root, knowledge-mcp.sh runs only a Node no other account can change, and another account can change $KIT_NODE or a folder above it."; exit 2; }
  NODE="$KIT_NODE"
else
  NODE="$(root_node)" || exit 1
fi

# 1. The accounts.
make_account() {
  local name="$1" real="$2" uid=""
  if id -u "$name" >/dev/null 2>&1; then return 0; fi
  if [ "$OS" = Darwin ]; then
    for n in $(seq 401 499); do
      if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
    done
    [ -n "$uid" ] || { echo "No free id from 401 to 499 for $name."; return 1; }
    as_root dscl . -create "/Groups/$name" PrimaryGroupID "$uid"
    as_root dscl . -create "/Groups/$name" RealName "$real"
    as_root dscl . -create "/Users/$name"
    as_root dscl . -create "/Users/$name" UniqueID "$uid"
    as_root dscl . -create "/Users/$name" PrimaryGroupID "$uid"
    as_root dscl . -create "/Users/$name" UserShell /usr/bin/false
    as_root dscl . -create "/Users/$name" NFSHomeDirectory /var/empty
    as_root dscl . -create "/Users/$name" RealName "$real"
    as_root dscl . -create "/Users/$name" IsHidden 1
    as_root dscl . -create "/Users/$name" Password '*'
  else
    as_root useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin "$name"
  fi
  echo "made the account $name"
}
make_account "$SERVER" "Recursica knowledge MCP server"
make_account "$EXPORTER" "Recursica knowledge export"

# 2. The folders.
ROOT_GROUP=root; [ "$OS" = Darwin ] && ROOT_GROUP=wheel
as_root install -d -m 755 -o root -g "$ROOT_GROUP" "$EXPORTS" "$SHARED_STATE" "$STATE"
as_root install -d -m 700 -o "$EXPORTER" -g "$EXPORTER" "$SHARED_STATE/export-home"

# 3. The first export.
# Every account can read the exports, so the checks need no sudo.
if [ ! -e "$EXPORTS/current" ] && [ -n "$AS_ROOT" ]; then
  echo "The knowledge MCP server waits for the first export of the knowledge repo, which the first server's hourly update job makes; then run this again."
  exit 1
elif [ ! -e "$EXPORTS/current" ]; then
  as_root env OWNER="$OWNER" OWNER_HOME="$OWNER_HOME" KIT="$KIT_CHECKOUT" COMPUTER="$(hostname -s)" PATH="$(dirname "$NODE"):/usr/bin:/bin:/usr/sbin:/sbin" \
    "$NODE" "$HERE/cluster/knowledge-export.mjs" once ||
    echo "The first export of the knowledge repo failed (the lines above say why). The hourly update job tries again."
fi

# 4. The keys.
as_owner "$NODE" "$HERE/kit/knowledge.mjs" callers "$SITE" | as_root env KNOWLEDGE_STATE_DIR="$STATE" "$NODE" "$HERE/kit/knowledge-keys.mjs" --group "$SERVER" ${ROTATE[@]+"${ROTATE[@]}"} ||
  echo "A key for the knowledge MCP server is missing (the lines above say why). Fix it, then run setup-host.sh again."

# 5. The service.
SERVED="$EXPORTS/current/tools/knowledge-mcp/server.mjs"
if [ ! -f "$SERVED" ]; then
  echo "The knowledge MCP server waits for the first export of the knowledge repo. The hourly update job makes it; then run setup-host.sh again."
  exit 0
fi
# A sealed stack's server keeps no error text in its log: an error can quote a lookup.
LOG_ENV=""; [ "$LOG" = counts ] && LOG_ENV="KNOWLEDGE_MCP_LOG=counts "
install_unit "$UNIT" "${LOG_ENV}KNOWLEDGE_ROOT=$EXPORTS/current KNOWLEDGE_MCP_PORT=$PORT KNOWLEDGE_MCP_KEYS=$STATE/keys.json exec $NODE $SERVED --http" "$EXPORTS" "$SERVER"
code=""
for _ in $(seq 15); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$PORT/mcp" || true)"
  [ "$code" = 401 ] && break
  sleep 2
done
[ "$code" = 401 ] || { echo "The knowledge MCP server answered ${code:-nothing} on 127.0.0.1:$PORT to a request with no key, not 401. Read ${UNIT_LOG_DIR:-/tmp}/$UNIT.log, or journalctl -u $UNIT."; exit 1; }
echo "Knowledge MCP server: http://127.0.0.1:$PORT/mcp, serving $(basename "$(readlink "$EXPORTS/current")"), and a caller's key is required."
