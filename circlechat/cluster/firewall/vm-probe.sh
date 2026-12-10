#!/usr/bin/env bash
# Root's probe of a VM's walls (a vm rule in /etc/agent-cluster/loopback.d, firewall/loopback.mjs),
# from inside the VM. It proves two things before a trial relies on the walls:
#   1. Colima's user-mode network opens the VM's connections as sockets of the VM's account, so pf's
#      user rules see them: the account's rules in the agentguard anchor count packets during the
#      probe, both the passes and the refusals.
#   2. The walls hold: from inside the VM, the gateway's port answers; another loopback port, a LAN
#      address, the tailnet's resolver and the Mac's own address are refused; a public address
#      answers on TCP 443 and is refused on port 80.
# It also says whether the VM resolves names, which Tailscale needs, since the vm rule lets no DNS
# out from the account: if names don't resolve, the walls need a DNS rule before a trial can start.
#
#   sudo /opt/recursica-kit/current/circlechat/cluster/firewall/vm-probe.sh <account> <colima profile> <gateway port> [<other loopback port> [<LAN address>]]
#
#   <other loopback port>  a port a service of the Mac listens on at 127.0.0.1, which the VM must not
#                          reach; 22 by default (remote login, when it's on)
#   <LAN address>          an address on the office network, such as the router; the Mac's default
#                          route's gateway by default
#
# Run it in a quiet window, after the firewall step has loaded the vm rule. It changes nothing: it
# reads pf's counters, and connects from inside the VM with bash's /dev/tcp. Exit 0 when every
# result is the one expected and pf counted the account's packets, 1 otherwise, 2 for a wrong call.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run vm-probe.sh as root: it reads pf's counters."; exit 2; }
[ $# -ge 3 ] && [ $# -le 5 ] || { echo "usage: vm-probe.sh <account> <colima profile> <gateway port> [<other loopback port> [<LAN address>]]"; exit 2; }
ACCOUNT="$1" PROFILE="$2" GATEWAY="$3" OTHER="${4:-22}"
LAN="${5:-$(route -n get default 2>/dev/null | awk '/gateway:/ { print $2; exit }')}"
COLIMA="${COLIMA:-colima}"
[[ "$ACCOUNT" =~ ^[a-z_][a-z0-9_.-]{0,31}$ ]] || { echo "$ACCOUNT is not an account name."; exit 2; }
[[ "$PROFILE" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "$PROFILE is not a Colima profile name."; exit 2; }
for p in "$GATEWAY" "$OTHER"; do [[ "$p" =~ ^[0-9]+$ ]] && [ "$p" -ge 1 ] && [ "$p" -le 65535 ] || { echo "$p is not a port."; exit 2; }; done
uid="$(id -u "$ACCOUNT" 2>/dev/null)" || { echo "This computer has no account $ACCOUNT."; exit 2; }
self_v4="$(ifconfig | awk '/inet / && $2 != "127.0.0.1" { print $2; exit }')"

# The account's rules in the anchor, with their packet counts: "pass <packets>" or "block <packets>"
# for each rule whose user is the account. pfctl -vsr prints a rule, then its counters on the next line.
counts() {
  pfctl -a agentguard -vsr 2>/dev/null | awk -v uid="$uid" -v name="$ACCOUNT" '
    /^(pass|block)/ { rule = $1; mine = ($0 ~ ("user = " uid "( |$)") || $0 ~ ("user = " name "( |$)")); next }
    mine && /Packets:/ { for (i = 1; i <= NF; i++) if ($i == "Packets:") print rule, $(i + 1); mine = 0 }'
}
sum() { awk -v kind="$1" '$1 == kind { n += $2 } END { print n + 0 }'; }
before="$(counts)"
[ -n "$before" ] || { echo "The agentguard anchor has no rule for $ACCOUNT: load the vm rule first (install-cluster.sh's firewall step)."; exit 1; }

# The probe inside the VM: one line a target, "<name> open" or "<name> closed", and "dns yes" or "dns no".
results="$(sudo -u "$ACCOUNT" -H "$COLIMA" ssh --profile "$PROFILE" -- bash -s -- "$GATEWAY" "$OTHER" "$LAN" "$self_v4" <<'IN_VM'
gateway="$1" other="$2" lan="$3" self="$4"
try() { # name host port
  if timeout 6 bash -c "exec 3<>/dev/tcp/$2/$3" 2>/dev/null; then echo "$1 open"; else echo "$1 closed"; fi
}
if getent hosts controlplane.tailscale.com >/dev/null 2>&1; then echo "dns yes"; else echo "dns no"; fi
try gateway host.lima.internal "$gateway"
try other-loopback host.lima.internal "$other"
[ -z "$lan" ] || try lan "$lan" 443
[ -z "$self" ] || try mac-address "$self" "$gateway"
try tailnet 100.100.100.100 53
try public-443 controlplane.tailscale.com 443
try public-80 controlplane.tailscale.com 80
IN_VM
)" || { echo "colima ssh into $PROFILE as $ACCOUNT failed: is the VM running, and does the vm rule name its ssh port?"; exit 1; }
after="$(counts)"

echo "From inside the VM:"
failed=0
expect() { # name want
  local got
  got="$(awk -v n="$1" '$1 == n { print $2 }' <<<"$results")"
  if [ -z "$got" ]; then printf '  %-15s skipped\n' "$1"; return; fi
  if [ "$got" = "$2" ]; then printf '  %-15s %s, as it should be\n' "$1" "$got"; else printf '  %-15s %s, but should be %s\n' "$1" "$got" "$2"; failed=1; fi
}
expect gateway open
expect other-loopback closed
expect lan closed
expect mac-address closed
expect tailnet closed
expect public-443 open
expect public-80 closed
dns="$(awk '$1 == "dns" { print $2 }' <<<"$results")"
if [ "$dns" = yes ]; then echo "  names resolve inside the VM"; else echo "  names don't resolve inside the VM: the walls need a DNS rule before a trial can use Tailscale"; failed=1; fi

passed=$(($(sum pass <<<"$after") - $(sum pass <<<"$before")))
blocked=$(($(sum block <<<"$after") - $(sum block <<<"$before")))
echo "pf counted for $ACCOUNT during the probe: $passed packets passed, $blocked refused, by the account's own rules."
if [ "$passed" -le 0 ] || [ "$blocked" -le 0 ]; then
  echo "Not proven: pf's rules for $ACCOUNT didn't see the VM's traffic, so the results above come from something else, such as macOS's NAT. Don't rely on the vm rule for this VM."
  failed=1
fi
if [ "$failed" = 0 ]; then echo "The walls hold, and pf sees the VM's traffic as $ACCOUNT's."; else echo "The walls are not proven for $PROFILE."; fi
exit "$failed"
