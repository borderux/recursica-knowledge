#!/usr/bin/env bash
# CI only, on kit.yml's macOS runner: pf's loopback rules (cluster/firewall/loopback.mjs), loaded
# into the runner's real pf, the way the start-up job loads them: the anchor first, then the main
# rules from /etc/pf.conf, without "set skip on lo0". The script checks that:
#   1. the port's own account listens and answers;
#   2. another account that listens on the port gets nothing, and a client is refused at once;
#   3. a port with no rule is untouched;
#   4. an account kept to loopback reaches nothing outside, and still reaches loopback;
#   5. a loopback connection opened before the load keeps working, since lo0 passes with no state;
#   6. the guard doesn't mistake the rules for a lockdown (cluster/platform.mjs pfLockdownLoaded);
#   7. a VM's account (a vm rule) reaches the gateway's port on loopback and answers on its ssh port,
#      and nothing else on loopback; never the runner's own addresses or a private or tailnet one;
#      public TCP 443, and no other public port. The account is daemon, since nobody is the
#      loopback-only account here. Each refusal must raise pf's counters for the account's block
#      rules, so pf refused it, not a route or a timeout; the gateway's pass must count too.
#
# The rules are the rendered loopback rules, then "pass quick on lo0 no state", then pass all: the
# base rules' refusals of other computers would cut the runner's own connection to GitHub. The
# account is nobody. The script restores the main rules from /etc/pf.conf, flushes its anchor, and
# gives back its pf reference, so pf ends as found.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "pf-loopback.sh runs on CI only: it loads rules into this computer's pf."; exit 1; }
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ANCHOR=agentguard-loopback-ci
# Checks 1 and 2 each get a port with a rule for nobody, so neither waits for the other to free one.
OWN=18080 SQUAT=18083 FREE=18081 EARLY=18082
# Check 7's ports: the gateway's, the VM's ssh port, and a port of the VM's account with no rule.
GW=18090 VMSSH=18091 VMOTHER=18092
dir="$(mktemp -d)"
token=""
pids=()
cleanup() {
  for p in ${pids[@]+"${pids[@]}"}; do sudo kill "$p" >/dev/null 2>&1 || true; done
  sudo pfctl -f /etc/pf.conf >/dev/null 2>&1 || true
  sudo pfctl -a "$ANCHOR" -F all >/dev/null 2>&1 || true
  [ -z "$token" ] || sudo pfctl -X "$token" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() { echo "FAILED: $*"; exit 1; }
answers() { nc -z -G 3 127.0.0.1 "$1" >/dev/null 2>&1; }
listen_as() { # account port
  sudo -u "$1" nc -lk 127.0.0.1 "$2" >/dev/null 2>"$dir/listen-$2.err" &
  pids+=("$!")
  for _ in 1 2 3 4 5 6 7 8 9 10; do sudo lsof -nP -iTCP:"$2" -sTCP:LISTEN >/dev/null 2>&1 && return 0; sleep 0.3; done
  fail "$1's listener on $2 didn't start: $(cat "$dir/listen-$2.err" 2>/dev/null)"
}
stop_listeners() { for p in ${pids[@]+"${pids[@]}"}; do sudo kill "$p" >/dev/null 2>&1 || true; done; pids=(); sleep 0.5; }

# The rules, from a root-owned folder, with the owner and account checks on.
sudo install -d -m 755 -o root -g wheel "$dir/loopback.d"
printf 'listen %s nobody\nlisten %s nobody\nlocal nobody\nvm daemon %s %s\n' "$OWN" "$SQUAT" "$GW" "$VMSSH" | sudo tee "$dir/loopback.d/ci.conf" >/dev/null
sudo chmod 644 "$dir/loopback.d/ci.conf"
node "$HERE/cluster/firewall/loopback.mjs" pf "$dir/loopback.d" >"$dir/anchor.conf"
cat "$dir/anchor.conf"
printf 'pass quick on lo0 no state\npass all\n' >>"$dir/anchor.conf"
{ grep -vx 'set skip on lo0' /etc/pf.conf; echo "anchor \"$ANCHOR\""; } >"$dir/main.conf"

# 5, part one: a connection opened before the load. One Python process listens, connects, sends
# "before", then waits for the go file and sends "after" on the same connection. Any socket error is
# printed, so a failure says whether pf or the tool broke the connection.
cat >"$dir/early.py" <<'PY'
import os, socket, sys, threading, time
port, out, go = int(sys.argv[1]), sys.argv[2], sys.argv[3]
srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); srv.bind(("127.0.0.1", port)); srv.listen(1)
def serve():
    conn, _ = srv.accept()
    with open(out, "w") as f:
        while True:
            data = conn.recv(100)
            if not data: break
            f.write(data.decode()); f.flush()
t = threading.Thread(target=serve, daemon=True); t.start()
c = socket.create_connection(("127.0.0.1", port)); c.sendall(b"before\n")
for _ in range(600):
    if os.path.exists(go): break
    time.sleep(0.1)
try:
    c.sendall(b"after\n"); time.sleep(0.5); c.close(); t.join(5)
except OSError as e:
    print(f"early connection: {e}"); sys.exit(1)
PY
python3 "$dir/early.py" "$EARLY" "$dir/early.out" "$dir/early.go" &
early_pid=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do grep -qx before "$dir/early.out" 2>/dev/null && break; sleep 0.3; done
grep -qx before "$dir/early.out" || fail "the early connection didn't open"

# The load, in the start-up job's order.
token="$(sudo pfctl -E 2>&1 | sed -n 's/^Token : //p')"
[ -n "$token" ] || fail "pfctl -E gave no token"
sudo pfctl -a "$ANCHOR" -f "$dir/anchor.conf"
sudo pfctl -f "$dir/main.conf" 2>/dev/null
# Read each whole output first: grep -q on a pipe can end the pipe early, which pipefail counts.
main_rules="$(sudo pfctl -sr 2>/dev/null)"
anchor_rules="$(sudo pfctl -a "$ANCHOR" -sr 2>/dev/null)"
grep -qx "anchor \"$ANCHOR\" all" <<<"$main_rules" || fail "the main rules don't use the anchor"
grep -q "user" <<<"$anchor_rules" || fail "loading the main rules emptied the anchor"

# 5, part two.
touch "$dir/early.go"
wait "$early_pid" || fail "a connection opened before the load broke (the line above says how)"
grep -qx after "$dir/early.out" || fail "a connection opened before the load lost data: $(tr '\n' ' ' <"$dir/early.out")"
echo "ok: a loopback connection opened before the load keeps working"
stop_listeners

# 1.
listen_as nobody "$OWN"
answers "$OWN" || fail "nobody's own port $OWN refused a client"
echo "ok: the port's own account answers"
stop_listeners

# 2.
listen_as "$(id -un)" "$SQUAT"
start=$(date +%s)
if answers "$SQUAT"; then fail "another account's listener on $SQUAT answered"; fi
[ $(($(date +%s) - start)) -lt 3 ] || fail "the client waited for a timeout, not a refusal"
echo "ok: another account on the port gets nothing, and the client is refused at once"

# 3.
listen_as "$(id -un)" "$FREE"
answers "$FREE" || fail "port $FREE, with no rule, refused a client"
echo "ok: a port with no rule is untouched"

# 4. The runner's own account still reaches out; nobody reaches only loopback.
curl -sS -m 10 -o /dev/null https://github.com || fail "the runner's account couldn't reach github.com"
if sudo -u nobody curl -sS -m 10 -o /dev/null https://github.com 2>/dev/null; then fail "nobody reached github.com"; fi
sudo -u nobody nc -z -G 3 127.0.0.1 "$FREE" >/dev/null 2>&1 || fail "nobody couldn't reach loopback"
echo "ok: the loopback-only account reaches loopback and nothing outside"

# 7. A VM's account.
# pf's packet count for daemon's pass or block rules: pfctl -vsr prints a rule, then its counters.
VMUID="$(id -u daemon)"
vm_packets() { # pass|block
  sudo pfctl -a "$ANCHOR" -vsr 2>/dev/null | awk -v kind="$1" -v uid="$VMUID" '
    /^(pass|block)/ { mine = ($1 == kind && $0 ~ ("user = " uid "( |$)")); next }
    mine && /Packets:/ { for (i = 1; i <= NF; i++) if ($i == "Packets:") n += $(i + 1); mine = 0 }
    END { print n + 0 }'
}
vm_rules() { echo "The anchor's rules for daemon, with pf's counters:"; sudo pfctl -a "$ANCHOR" -vsr 2>/dev/null | grep -A1 "user = $VMUID\( \|$\)" || true; }
refused() { # account host port: true when the connection fails and pf's block rules for daemon counted it
  local before after
  before=$(vm_packets block)
  if sudo -u "$1" nc -z -G 4 "$2" "$3" >/dev/null 2>&1; then echo "  $1 connected to $2:$3"; vm_rules; return 1; fi
  after=$(vm_packets block)
  [ "$after" -gt "$before" ] || { echo "  $1's connection to $2:$3 failed, but not by its block rules"; vm_rules; return 1; }
}
listen_as "$(id -un)" "$GW"
passed=$(vm_packets pass)
sudo -u daemon nc -z -G 3 127.0.0.1 "$GW" >/dev/null 2>&1 || fail "the VM's account couldn't reach the gateway's port $GW"
[ "$(vm_packets pass)" -gt "$passed" ] || { vm_rules; fail "the gateway's port answered, but not through daemon's pass rule"; }
refused daemon 127.0.0.1 "$FREE" || fail "the VM's account wasn't refused at loopback port $FREE"
listen_as daemon "$VMSSH"
answers "$VMSSH" || fail "the VM's account didn't answer on its ssh port $VMSSH"
listen_as daemon "$VMOTHER"
if answers "$VMOTHER"; then fail "the VM's account answered on $VMOTHER, a port with no rule, such as one Colima forwards"; fi
self_v4="$(ifconfig | awk '/inet / && $2 != "127.0.0.1" { print $2; exit }')"
[ -z "$self_v4" ] || { refused daemon "$self_v4" "$GW" || fail "the VM's account wasn't refused at the runner's own address $self_v4"; }
for target in 10.255.255.1 172.31.255.1 192.168.255.1 100.100.100.100 169.254.169.254; do
  refused daemon "$target" 443 || fail "the VM's account wasn't refused at $target"
done
passed=$(vm_packets pass)
sudo -u daemon curl -sS -m 10 -o /dev/null https://github.com || fail "the VM's account couldn't reach github.com on 443"
[ "$(vm_packets pass)" -gt "$passed" ] || { vm_rules; fail "github.com answered on 443, but not through daemon's pass rule"; }
refused daemon github.com 80 || fail "the VM's account wasn't refused at github.com on port 80"
sudo -u nobody nc -z -G 3 127.0.0.1 "$FREE" >/dev/null 2>&1 || fail "the vm rule changed what the loopback-only account reaches"
curl -sS -m 10 -o /dev/null http://github.com || fail "the vm rule changed what the runner's own account reaches"
echo "ok: the VM's account reaches the gateway, its ssh port and public 443, and nothing else"
stop_listeners

# 6.
sudo pfctl -a "$ANCHOR" -sr | cat >"$dir/rules.txt"
node --input-type=module -e '
  const { pfLockdownLoaded } = await import(process.argv[1]);
  const rules = (await import("node:fs")).readFileSync(process.argv[2], "utf8");
  if (pfLockdownLoaded(rules)) { console.log("FAILED: the guard reads the loopback rules as a lockdown:\n" + rules); process.exit(1); }
' "$HERE/cluster/platform.mjs" "$dir/rules.txt"
echo "ok: the guard doesn't read the rules as a lockdown"
echo "Every loopback check passed."
