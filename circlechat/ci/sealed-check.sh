#!/usr/bin/env bash
# CI only, on kit.yml's macOS runner: cluster/sealed-check.mjs, run as root, against the runner's real
# accounts, folders, pf and listeners. The sealed account is nobody and the outsider is the runner's
# own account. nobody listens on one port with nc, which pf keeps to nobody. A stand-in server, as
# the runner's account, answers as RecursicaChat and Forgejo do with Google-only sign-in. The check must pass, then fail on each change below:
#   - the sealed folder opened to every account
#   - a main file that names the sealed account
#   - the anchor without the port's rule
# pf's rules load into a throwaway anchor, sealed-check-ci, which the main rules never use. pfctl -E
# takes a reference and pfctl -X gives it back, so pf ends as found.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "sealed-check.sh runs on CI only: it changes pf, folders and listeners as root."; exit 1; }
HERE="$(cd "$(dirname "$0")/.." && pwd)"
NODE="$(command -v node)"
ANCHOR="sealed-check-ci"
PORT_FJ=18090 PORT_RC=18091 PORT_OWN=18092
dir="$(mktemp -d)"
etc=/private/tmp/sealed-check-ci-etc
sealed=/private/tmp/sealed-check-ci-folder
token=""
pids=()
cleanup() {
  for p in ${pids[@]+"${pids[@]}"}; do sudo kill "$p" >/dev/null 2>&1 || true; done
  sudo pfctl -a "$ANCHOR" -F all >/dev/null 2>&1 || true
  [ -z "$token" ] || sudo pfctl -X "$token" >/dev/null 2>&1 || true
  sudo rm -rf "$etc" "$sealed"
}
trap cleanup EXIT

# The stand-in: Forgejo on one port, RecursicaChat on the other.
cat >"$dir/stand-in.mjs" <<'EOF'
import http from "node:http";
const [fj, rc] = process.argv.slice(2).map(Number);
const login = '<a href="/user/oauth2/google">Sign in with Google</a>';
http.createServer((q, s) => {
  const u = q.url;
  if (u === "/explore/repos") return s.writeHead(303, { location: "/user/login" }).end();
  if (u === "/user/login" || u === "/user/sign_up") return s.writeHead(200).end(login);
  return s.writeHead(401).end();
}).listen(fj, "127.0.0.1");
http.createServer((q, s) => {
  if (q.url === "/api/state") return s.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ google: true, passwordSignIn: "off" }));
  if (q.url === "/auth/google/start") return s.writeHead(302, { location: "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&hd=example.com" }).end();
  return s.writeHead(404).end();
}).listen(rc, "127.0.0.1");
EOF
"$NODE" "$dir/stand-in.mjs" "$PORT_FJ" "$PORT_RC" &
pids+=("$!")
sudo -u nobody nc -lk 127.0.0.1 "$PORT_OWN" >/dev/null 2>&1 &
pids+=("$!")
for _ in $(seq 1 20); do [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT_RC/api/state")" = 200 ] && break; sleep 0.5; done
for _ in $(seq 1 20); do sudo lsof -nP -iTCP:"$PORT_OWN" -sTCP:LISTEN >/dev/null 2>&1 && break; sleep 0.5; done

# pf on, and a rule that keeps nobody's port to nobody, as cluster/firewall/loopback.mjs writes it.
if ! grep -q '^Status: Enabled' <<<"$(sudo pfctl -s info 2>/dev/null)"; then
  token="$(sudo pfctl -E 2>&1 | sed -n 's/^Token : //p')"
fi
printf 'block return in log quick on lo0 proto { tcp udp } to port %s user != nobody\n' "$PORT_OWN" >"$dir/rules.conf"
sudo pfctl -a "$ANCHOR" -f "$dir/rules.conf" 2>/dev/null
echo "pf prints the rule as:"; sudo pfctl -a "$ANCHOR" -s rules 2>/dev/null

# The sealed folder, root's alone; the gateway's files; a main file; the check file, root's alone.
sudo install -d -m 700 -o root -g wheel "$sealed"
printf '%s\n' '{"cloud_allowed":false,"log":"counts","agents":{},"keys":{},"models":{}}' >"$dir/gateway.json"
printf '%s\n' '{"model_list":[],"litellm_settings":{"turn_off_message_logging":true,"redact_messages_in_exceptions":true},"general_settings":{"disable_spend_logs":true,"disable_error_logs":true}}' >"$dir/litellm.yaml"
printf '%s\n' '{"stacks":["main"]}' >"$dir/main-site.json"
sudo install -d -m 755 -o root -g wheel "$etc"
sudo tee "$etc/check.conf" >/dev/null <<EOF
folder $sealed
outsider $(id -un)
sealed-account nobody
main-file $dir/main-site.json
gateway $dir/gateway.json
litellm $dir/litellm.yaml
listen $PORT_OWN nobody
anchor $ANCHOR
recursicachat $PORT_RC example.com
forgejo $PORT_FJ
EOF
check() { sudo "$NODE" "$HERE/cluster/sealed-check.mjs" "$etc/check.conf"; }

check
echo "ok: a sealed stack that holds passes"

expect_fail() {
  local what="$1" out
  if out="$(check)"; then echo "$out"; echo "FAILED: the check passed with $what"; exit 1; fi
  echo "$out" | grep '^FAIL' || true
  echo "ok: the check fails with $what"
}
sudo chmod 755 "$sealed"
expect_fail "the sealed folder open to every account"
sudo chmod 700 "$sealed"

printf '%s\n' '{"account":"nobody"}' >"$dir/main-site.json"
expect_fail "a main file that names the sealed account"
printf '%s\n' '{"stacks":["main"]}' >"$dir/main-site.json"

sudo pfctl -a "$ANCHOR" -F rules >/dev/null 2>&1
expect_fail "no pf rule for the port"
sudo pfctl -a "$ANCHOR" -f "$dir/rules.conf" 2>/dev/null

check >/dev/null
echo "ok: the check passes again once each change is undone"
