#!/usr/bin/env bash
# Checks a client or demo stack's running gateway under its own account (gateway/install-tenant.sh),
# sealed or not, and prints pass or fail. install-tenant.sh runs it at the end, as root:
#
#   CHECK_NODE=<node> circlechat/gateway/check.sh <port> <gateway home folder> <owner account>
#
# It checks that:
#   1. the router answers its health check on 127.0.0.1:<port>;
#   2. the router refuses a model request with no gateway key;
#   3. the router answers on 127.0.0.1 only, on no other address of this computer, Tailscale's included;
#   4. the owner can read neither the gateway's home folder nor its logs, and the folder is the
#      gateway account's own, mode 700;
#   5. the spend log holds only the count and timing fields (gateway/router.mjs countsOnly).
set -uo pipefail
PORT="${1:-}" GW_HOME="${2:-}" OWNER="${3:-}"
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] && [ -n "$GW_HOME" ] && [ -n "$OWNER" ] || { echo "usage: check.sh <port> <gateway home folder> <owner account>"; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE="${CHECK_NODE:-$(command -v node || true)}"
BASE="http://127.0.0.1:$PORT"
LOGS="$GW_HOME/logs"
SPEND="$LOGS/gateway/spend.jsonl"
bad=0
ok() { echo "ok: $1"; }
no() { echo "FAILED: $1"; bad=1; }
code() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@"; }

# 1.
for _ in $(seq 1 45); do [ "$(code "$BASE/health")" = 200 ] && break; sleep 2; done
if [ "$(code "$BASE/health")" = 200 ]; then ok "the gateway answers on 127.0.0.1:$PORT"; else no "the gateway doesn't answer its health check on 127.0.0.1:$PORT"; echo "FAIL"; exit 1; fi

# 2.
c="$(code -X POST -H 'content-type: application/json' -d '{}' "$BASE/v1/chat/completions")"
if [ "$c" = 401 ]; then ok "the gateway refuses a request with no gateway key"; else no "the gateway answered a request with no gateway key with $c, not 401"; fi

# 3. Each of this computer's other addresses (macOS ifconfig, or Linux ip).
addrs="$( { ifconfig 2>/dev/null || ip -o addr 2>/dev/null; } | awk '/inet6? /{for(i=1;i<NF;i++) if($i=="inet"||$i=="inet6"){print $(i+1); break}}' | sed 's#/.*##; s/%.*//' | grep -vxE '127\.0\.0\.1|::1' | sort -u)"
outside=""
for a in $addrs; do
  host="$a"; [[ "$a" == *:* ]] && host="[$a]"
  c="$(code --connect-timeout 2 "http://$host:$PORT/health")"
  [ "${c:-000}" = 000 ] || outside="$outside $a"
done
if [ -z "$outside" ]; then ok "the gateway answers on no other address of this computer"; else no "the gateway answers on$outside"; fi

# 4. The owner tries to read, as the owner.
if [ "$(stat -f %Lp "$GW_HOME" 2>/dev/null)" = 700 ] && [ "$(stat -f %Su "$GW_HOME" 2>/dev/null)" != "$OWNER" ]; then ok "$GW_HOME is mode 700, and not the owner's"; else no "$GW_HOME must be the gateway account's own, mode 700"; fi
for p in "$GW_HOME" "$LOGS" "$GW_HOME/state"; do
  if sudo -u "$OWNER" /bin/ls "$p" >/dev/null 2>&1; then no "the owner $OWNER can list $p"; else ok "the owner $OWNER can't list $p"; fi
done
if [ -e "$SPEND" ] && sudo -u "$OWNER" /bin/cat "$SPEND" >/dev/null 2>&1; then no "the owner $OWNER can read the spend log"; else ok "the owner $OWNER can't read the spend log"; fi

# 5. Each line of the spend log is exactly its countsOnly form.
if [ ! -s "$SPEND" ]; then
  ok "the spend log has no line yet"
elif [ -z "$NODE" ]; then
  no "no node to read the spend log: set CHECK_NODE"
else
  out="$(ROUTER="$HERE/router.mjs" "$NODE" --input-type=module -e '
    import fs from "node:fs";
    const { countsOnly } = await import(process.env.ROUTER);
    let n = 0, wrong = 0;
    for (const l of fs.readFileSync(process.argv[1], "utf8").split("\n")) {
      if (!l.trim()) continue;
      n++;
      let j;
      try { j = JSON.parse(l); } catch { wrong++; continue; }
      if (JSON.stringify(countsOnly(j)) !== JSON.stringify(j)) wrong++;
    }
    console.log(`${n} ${wrong}`);
  ' "$SPEND" 2>/dev/null)"
  read -r lines wrong <<<"$out"
  if [ -n "${wrong:-}" ] && [ "$wrong" = 0 ]; then ok "the spend log's $lines line(s) hold only count and timing fields"
  else no "the spend log has ${wrong:-unread} line(s) with fields beyond the count and timing fields"; fi
fi

if [ "$bad" = 0 ]; then echo "PASS"; else echo "FAIL"; exit 1; fi
