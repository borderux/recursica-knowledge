# What install-cluster.sh and pf-apply-tailnet.sh fill into the firewall rules. Sourced, never run,
# with the path of site.json:
#
#   . firewall/rules.sh <site.json>
#
# CANARY_PORTS: the decoys' ports (OpenCanary, set up in install-cluster.sh).
# NFT_DIRECT and PF_DIRECT: empty, or the rules that refuse RustDesk's direct-address ports, 21118 to
# 21120, from everywhere once every computer reaches the others through the cluster's RustDesk server
# (remote_access.direct_ip false). A RustDesk client's direct IP access uses 21118 by default. The
# README moves the client's direct-access-port to 21120 on the server's computer, where hbbs and hbbr
# hold 21118 and 21119.
# PF_LOOPBACK: pf's loopback rules on a Mac, from the root-owned files in /etc/agent-cluster/loopback.d
# (firewall/loopback.mjs), or LOOPBACK_DIR. Empty with no files.
# pf_rules base|lockdown: print pf-base.conf or pf-lockdown.conf with the placeholders filled in, as
# /var/lib/agent-cluster holds the file.
# shellcheck shell=bash disable=SC2034
CANARY_PORTS="2222, 2121, 8088"
DIRECT_IP="$(node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(s.remote_access?.direct_ip === false ? "off" : "on")' "$1")"
NFT_DIRECT=""; PF_DIRECT=""
if [ "$DIRECT_IP" = off ]; then
  # Two rules: GNU sed turns \n into a line break.
  NFT_DIRECT='    tcp dport { 21118, 21119, 21120 } drop comment "rustdesk direct"\n    udp dport { 21118, 21119, 21120 } drop comment "rustdesk direct"'
  PF_DIRECT='block in quick proto { tcp udp } to port { 21118 21119 21120 }'
fi
FIREWALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# A file that isn't root's alone, or a rule that doesn't parse, stops the setup: nothing loads.
PF_LOOPBACK="$(node "$FIREWALL_DIR/loopback.mjs" pf "${LOOPBACK_DIR:-/etc/agent-cluster/loopback.d}")" || return 1
pf_rules() {
  local line
  # @LOOPBACK@ takes several lines, so it is filled line by line rather than by sed.
  while IFS= read -r line || [ -n "$line" ]; do
    if [ "$line" = "@LOOPBACK@" ]; then
      [ -z "$PF_LOOPBACK" ] || printf '%s\n' "$PF_LOOPBACK"
    else
      printf '%s\n' "$line"
    fi
  done < <(sed "s/@CANARY_PORTS@/${CANARY_PORTS//,/}/; s/^@RUSTDESK_DIRECT@\$/$PF_DIRECT/" "$FIREWALL_DIR/pf-$1.conf")
}
