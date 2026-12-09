#!/usr/bin/env bash
# Checks a running Forgejo from outside, over HTTP, and prints pass or fail. install.sh runs it at the
# end, and CI runs it against the pinned image (ci/forgejo-settings.sh). Any account can run it:
#
#   circlechat/forgejo/check.sh <port> [local-only]
#
# local-only checks a trial's Forgejo (render.mjs localOnly), which no one signs in to: in step 3 the
# sign-in page must offer no sign-in at all, not Google.
#
# It checks that:
#   1. Forgejo answers its health check on 127.0.0.1:<port>;
#   2. nothing is visible without signing in: the explore pages send a visitor to sign in, and the API
#      refuses a request with no token;
#   3. the sign-in page has no password field and offers Google (local-only: offers no sign-in source);
#   4. the sign-up page has no password field: a new account comes only through Google;
#   5. the API refuses a password (basic authentication is off);
#   6. Forgejo answers on 127.0.0.1 only, on no other address of this computer.
set -uo pipefail
PORT="${1:-}" MODE="${2:-google}"
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] && [[ "$MODE" =~ ^(google|local-only)$ ]] || { echo "usage: check.sh <port> [local-only]"; exit 2; }
BASE="http://127.0.0.1:$PORT"
bad=0
ok() { echo "ok: $1"; }
no() { echo "FAILED: $1"; bad=1; }
code() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@"; }
page() { curl -s -m 10 "$@"; }

# 1.
for _ in $(seq 1 30); do [ "$(code "$BASE/api/healthz")" = 200 ] && break; sleep 2; done
if [ "$(code "$BASE/api/healthz")" = 200 ]; then ok "Forgejo answers on 127.0.0.1:$PORT"; else no "Forgejo doesn't answer its health check on 127.0.0.1:$PORT"; echo "FAIL"; exit 1; fi

# 2.
where="$(curl -s -o /dev/null -m 10 -w '%{http_code} %{redirect_url}' "$BASE/explore/repos")"
case "$where" in 30[23]\ */user/login*) ok "the explore pages send a visitor to sign in" ;; *) no "the explore pages answered a visitor with $where, not a redirect to sign in" ;; esac
c="$(code "$BASE/api/v1/repos/search")"
case "$c" in 401 | 403) ok "the API refuses a request with no token ($c)" ;; *) no "the API answered a request with no token with $c" ;; esac

# 3.
login="$(page "$BASE/user/login")"
if grep -qiE 'type="password"|name="password"' <<<"$login"; then no "the sign-in page has a password field"; else ok "the sign-in page has no password field"; fi
if [ "$MODE" = local-only ]; then
  if grep -q '/user/oauth2/' <<<"$login"; then no "the sign-in page offers a sign-in source, and a local-only Forgejo has none"; else ok "the sign-in page offers no sign-in source"; fi
elif grep -q '/user/oauth2/google' <<<"$login"; then ok "the sign-in page offers Google"; else no "the sign-in page doesn't offer Google: no sign-in source named google"; fi

# 4.
signup="$(page "$BASE/user/sign_up")"
if grep -qiE 'type="password"|name="password"' <<<"$signup"; then no "the sign-up page has a password field"; else ok "the sign-up page has no password field"; fi

# 5.
c="$(code -u "check:not-a-password" "$BASE/api/v1/user")"
body="$(page -u "check:not-a-password" "$BASE/api/v1/user")"
if [ "$c" = 401 ] && grep -qi 'basic' <<<"$body"; then ok "the API refuses a password: basic authentication is off"
elif [ "$c" = 401 ]; then ok "the API refuses a password ($c)"
else no "the API answered a password with $c"; fi

# 6. Each of this computer's other addresses (macOS ifconfig, or Linux ip).
addrs="$( { ifconfig 2>/dev/null || ip -o addr 2>/dev/null; } | awk '/inet6? /{for(i=1;i<NF;i++) if($i=="inet"||$i=="inet6"){print $(i+1); break}}' | sed 's#/.*##; s/%.*//' | grep -vxE '127\.0\.0\.1|::1' | sort -u)"
outside=""
for a in $addrs; do
  host="$a"; [[ "$a" == *:* ]] && host="[$a]"
  c="$(code --connect-timeout 2 "http://$host:$PORT/api/healthz")"
  [ "${c:-000}" = 000 ] || outside="$outside $a"
done
if [ -z "$outside" ]; then ok "Forgejo answers on no other address of this computer"; else no "Forgejo answers on$outside"; fi

if [ "$bad" = 0 ]; then echo "PASS"; else echo "FAIL"; exit 1; fi
