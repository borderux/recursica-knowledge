#!/bin/bash
# Install the cluster's services on one computer: the firewall rules, the decoys (OpenCanary),
# the cluster agent, the hourly update job, on the control computer the Slack app, and on the
# control Mac the nightly security check. Run as the account that owns the stacks, after setup-host.sh or setup-node.sh. Safe to
# rerun.
#
#   ./circlechat/cluster/install-cluster.sh <computer name from site.json>
#
# On a Mac, a person runs it as root instead, from any admin's account, with one password:
#   sudo /opt/recursica-kit/current/circlechat/cluster/install-cluster.sh <computer name>
# The owner's account need not be an admin. /etc/agent-cluster.conf keeps the cluster's owner and the
# owner's kit checkout, never root and never the admin who ran sudo (kit/setup-as.sh).
#
# The cluster's secrets (Slack tokens, the cluster token, the approvers' authenticator secrets)
# reach /etc/agent-cluster.env through the Deploy secrets workflow for the cluster's own stack.
set -euo pipefail
NODE="${1:?usage: install-cluster.sh <computer name>}"
# Started by root on a Mac, the system's folders only, before the first command: sudo keeps the
# admin's PATH, which can hold folders the owner can change, such as Homebrew's (kit/setup-as.sh).
[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$(cd "$HERE/../.." && pwd)"
. "$KIT/circlechat/kit/lib.sh"
# Who runs each step: the owner, or, on a Mac, root, with the owner's steps as the owner. Started by
# root, KIT becomes the owner's checkout that /etc/agent-cluster.conf names, and the code runs from
# root's copy (kit/setup-as.sh).
setup_as cluster/install-cluster.sh "$KIT" "$@"
RUN_KIT="$KIT" KIT="$KIT_CHECKOUT"
# The cluster's own site.json: SITE_FILE when set, else ~/recursica-stack/site.json, or
# ~/circlechat/site.json before the move (kit/stack-paths.sh cluster_site_file). SITE_FILE comes from
# the command line, such as sudo SITE_FILE=/opt/cluster-environment/site.json install-cluster.sh, or
# else from /etc/agent-cluster.conf as an earlier run wrote it; SITE_FILE= on the command line takes
# it out. This run writes it to /etc/agent-cluster.conf below, so every reader finds the same file.
if [ -z "${SITE_FILE+set}" ]; then SITE_FILE="$(site_file_setting)"; fi
[ -z "$SITE_FILE" ] || [[ "$SITE_FILE" =~ ^(/[A-Za-z0-9_][A-Za-z0-9._-]*)+$ ]] || { echo "SITE_FILE must be a full path of plain names, such as /opt/cluster-environment/site.json, not $SITE_FILE."; exit 1; }
[ -z "$SITE_FILE" ] || [ -f "$SITE_FILE" ] || { echo "SITE_FILE names $SITE_FILE, which isn't there. Write it first (the harness's environment.sh site cluster), or run again with SITE_FILE= to read the owner's site.json."; exit 1; }
export SITE_FILE
SITE="${SITE:-$(cluster_site_file "$OWNER_HOME")}"
# The update job reads git in this checkout. The checkout must sit outside the agents' workspace.
# Root's services run from root's own copy of the checkout's commit, /opt/recursica-kit/current
# (kit-export.mjs), with a Node only root can change (root_node, kit/lib.sh): the owner's account can
# change this checkout and Homebrew's files, so root runs neither.
require_kit "$RUN_KIT" ${KIT_ROOT_STARTED:+"$OWNER" "$OWNER_HOME"}
ROOT_NODE="$(root_node)" || exit 1
# On a Mac, the guard's age is root's pinned copy, installed below, so the owner needs none of its own.
OWNER_TOOLS=(tcpdump age)
[ "$OS" != Darwin ] || OWNER_TOOLS=(tcpdump)
for t in "${OWNER_TOOLS[@]}"; do owner_command "$t" >/dev/null || { echo "$t is not installed. Linux: sudo apt install $t. macOS: brew install $t."; exit 1; }; done
# The setup reloads the firewall rules and restarts each cluster service whose unit changes. A live
# model run stops the setup here, before anything changes (kit/lib.sh live_runs_check).
live_runs_check install-cluster.sh

# AGENTS: each computer's cluster agent, at the computer's Tailscale address (kit/peers.mjs agentPeers).
# KIT_REPO: the kit's GitHub repo, from site.json's repos.knowledge (kit-repo.mjs siteKitRepo).
INFO="$(node --input-type=module -e '
  import fs from "node:fs";
  const { agentPeers } = await import(process.argv[3]);
  const { siteKitRepo } = await import(process.argv[4]);
  const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const me = s.nodes.find((n) => n.name === process.argv[2]);
  if (!me) { console.error(`no computer ${process.argv[2]} in site.json`); process.exit(1); }
  const agents = Object.entries(agentPeers(s, me.name)).map(([name, url]) => `${name}=${url}`).join(",");
  // The fields are split on \x1f, not a tab: read collapses empty fields between tabs.
  console.log([me.control ? "control" : "helper", agents, s.security?.evidence_recipient ?? "", s.backup?.remote ?? "", s.site?.timezone ?? "", me.slack_icon ?? "", me.router ?? "", siteKitRepo(s)].join("\x1f"));
' "$SITE" "$NODE" "$HERE/../kit/peers.mjs" "$HERE/kit-repo.mjs")"
IFS=$'\x1f' read -r ROLE AGENTS EVIDENCE BACKUP_REMOTE CLUSTER_TZ SLACK_ICON EXPECTED_ROUTER KIT_REPO <<<"$INFO"
[ -n "$KIT_REPO" ] || { echo "repos.knowledge in site.json is off GitHub, so GitHub can verify no kit commit, and root's services can't run from a verified copy of the kit. Point repos.knowledge at the kit's repo on GitHub, or a fork there."; exit 1; }
TSIP="$( { tailscale ip -4 2>/dev/null || tailscale.exe ip -4 2>/dev/null || true; } | head -1 | tr -d '\r')"
[ -n "$TSIP" ] || echo "No Tailscale address found: the cluster agent listens on 127.0.0.1 only, so other computers can't reach this computer's agent."
# The decoys' ports, and the rules for RustDesk's direct-address ports (remote_access.direct_ip).
# shellcheck source=circlechat/cluster/firewall/rules.sh
. "$HERE/firewall/rules.sh" "$SITE"
# On Linux, Tailscale's addresses pass only from tailscale0, Tailscale's interface: a packet that
# claims a Tailscale address on another interface is refused as a forged source. WSL has no
# tailscale0, because Tailscale runs on Windows, so in WSL the rules check only the address
# (firewall/nft-base.nft).
NFT_TAILNET=""
if [ "$OS" = Linux ] && ! grep -qi microsoft /proc/version; then
  NFT_TAILNET='    iifname != "tailscale0" ip saddr 100.64.0.0/10 drop comment "tailnet only on tailscale0"\n    iifname != "tailscale0" ip6 saddr fd7a:115c:a1e0::/48 drop comment "tailnet only on tailscale0"'
fi

# Root's PATH: root's Node's folder and the system's folders, each only if only root can change it.
# A folder another account can change, such as Homebrew's, is never on root's PATH: a root script
# that called a tool by its bare name would run whatever that account put there, which is how the
# backups once ran Homebrew's restic. A call that runs as the owner, such as brew or the owner's
# docker, sets the owner's PATH itself (cluster/owner-path.mjs).
ROOT_PATH="$(dirname "$ROOT_NODE")"
for d in /usr/local/sbin /usr/local/bin /usr/sbin /usr/bin /sbin /bin; do
  [ -d "$d" ] && root_only_path "$d" && ROOT_PATH="$ROOT_PATH:$d"
done
# The guard encrypts its lockdown evidence with age, as root, only from a copy only root can change.
# On a Mac that is root's pinned copy, /opt/recursica-tools/bin/age (kit/root-tools.mjs), installed
# here by root's own copy of the kit with its archive's SHA-256 checked, and checked each night by the
# security check. It restarts nothing. A failure here only keeps the evidence on this computer, so the
# setup goes on. On Linux, the first age on root's PATH that only root can change, such as the
# distribution's.
ROOT_AGE=""
if [ "$OS" = Darwin ]; then
  as_root /bin/bash "$KIT_RUN/circlechat/kit/root-tools.sh" "$ROOT_NODE" age ||
    echo "Root's pinned age was not installed (the lines above say why)."
  if [ -x /opt/recursica-tools/bin/age ] && root_only_path /opt/recursica-tools/bin/age; then ROOT_AGE=/opt/recursica-tools/bin/age; fi
else
  IFS=: read -r -a ROOT_DIRS <<<"$ROOT_PATH"
  for d in "${ROOT_DIRS[@]}"; do
    if [ -x "$d/age" ] && root_only_path "$d/age"; then ROOT_AGE="$d/age"; break; fi
  done
fi
if [ -n "$EVIDENCE" ] && [ -z "$ROOT_AGE" ]; then
  if [ "$OS" = Darwin ]; then
    echo "The guard keeps its lockdown evidence on this computer: root's pinned age isn't in /opt/recursica-tools/bin. Run this again once root's copy of the kit pins age: sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/root-tools.sh <root's Node> age."
  else
    echo "The guard keeps its lockdown evidence on this computer: no age that only root can change on root's PATH. Install the distribution's: sudo apt install age."
  fi
fi

# sudo's PATH, on a Mac. macOS's sudo sets no secure_path, so a program named by its bare name after
# sudo is found on the PATH of the account that ran sudo, which can hold folders that account can
# change, such as ~/.local/bin or Homebrew's. secure_path gives every sudo the system's folders, and
# /usr/local/bin last, only when only root can change it. The file is written and checked under a
# name sudo ignores, one with a dot, and moves into place only when visudo passes it: a broken file
# in /etc/sudoers.d stops sudo for every account. A file that fails the check is removed. Started by
# root, as_root runs each step with root's PATH, the system's folders. On Linux, the distribution's
# sudoers sets secure_path.
if [ "$OS" = Darwin ]; then
  SUDO_PATH=/usr/bin:/bin:/usr/sbin:/sbin
  if [ -d /usr/local/bin ] && root_only_path /usr/local/bin; then SUDO_PATH="$SUDO_PATH:/usr/local/bin"; fi
  SUDOERS_PATH_FILE=/etc/sudoers.d/agent-cluster-secure-path
  # KIT_VISUDO is for the tests alone, as KIT_SETUP_ROOT_PATH is: sudo's env_reset drops it.
  VISUDO="${KIT_VISUDO:-/usr/sbin/visudo}"
  as_root rm -f "$SUDOERS_PATH_FILE.new"
  printf 'Defaults secure_path="%s"\n' "$SUDO_PATH" | as_root tee "$SUDOERS_PATH_FILE.new" >/dev/null
  as_root chown root:wheel "$SUDOERS_PATH_FILE.new" && as_root chmod 440 "$SUDOERS_PATH_FILE.new"
  if ! as_root "$VISUDO" -cf "$SUDOERS_PATH_FILE.new" >/dev/null; then
    as_root rm -f "$SUDOERS_PATH_FILE.new"
    echo "sudo's secure_path: the new $SUDOERS_PATH_FILE failed visudo's check, so it was removed, and sudoers is unchanged. Nothing after this step ran."
    exit 1
  fi
  if cmp -s "$SUDOERS_PATH_FILE.new" "$SUDOERS_PATH_FILE" 2>/dev/null; then
    as_root rm -f "$SUDOERS_PATH_FILE.new"
  else
    as_root mv -f "$SUDOERS_PATH_FILE.new" "$SUDOERS_PATH_FILE"
    echo "sudo's secure_path is now $SUDO_PATH ($SUDOERS_PATH_FILE). The nightly security check fails on the changed sudoers until a person accepts it: sudo $ROOT_NODE /opt/recursica-kit/current/circlechat/cluster/security-check.mjs --accept sudoers"
  fi
fi

as_root mkdir -p /var/lib/agent-cluster && as_root chmod 700 /var/lib/agent-cluster
# DOCKER_CONFIG: the cluster's root services read Docker's settings from the owner's ~/.docker.
# On a Mac, Colima's Docker belongs to the owner, and root has no Docker settings of its own.
# Started by root, OWNER is the cluster's owner, never root or the admin who ran sudo (kit/setup-as.sh).
as_root tee /etc/agent-cluster.conf >/dev/null <<CONF
COMPUTER=$NODE
OWNER=$OWNER
OWNER_HOME=$OWNER_HOME
KIT=$KIT
KIT_RUN=$KIT_RUN
AGENT_PORT=7500
AGENT_BIND=127.0.0.1${TSIP:+,$TSIP}
AGENTS=$AGENTS
CANARY_LOG=/var/lib/agent-cluster/opencanary.log
EVIDENCE_RECIPIENT=$EVIDENCE
BACKUP_REMOTE=$BACKUP_REMOTE
CLUSTER_TZ=$CLUSTER_TZ
SLACK_ICON=$SLACK_ICON
EXPECTED_ROUTER=$EXPECTED_ROUTER
DOCKER_CONFIG=$OWNER_HOME/.docker
KIT_REPO=$KIT_REPO
SITE_FILE=$SITE_FILE
PATH=$ROOT_PATH
CONF
[ -f /etc/agent-cluster.env ] || as_root install -m 600 -o root /dev/null /etc/agent-cluster.env

# Root's own copy of the checkout's commit, before any unit runs from the copy. The commit must be on
# main and verified by GitHub. A refused commit stops here, and the units stay as they were.
kit_export_once "$KIT" "$ROOT_NODE" "$KIT_REPO" || { echo "Root's copy of the kit failed (the lines above say why). Nothing else changed. Put the checkout on a verified commit of main, then run install-cluster.sh again."; exit 1; }

# Firewall rules, loaded now and at every start-up. After the rules, the guard's blocked and allowed
# addresses load from /var/lib/agent-cluster (firewall/lists.mjs): the firewall keeps its lists in memory
# only, so a restart empties them. With KIT_HOLD_NETWORK=1 the rules wait for a person (network_held,
# kit/lib.sh).
# network-step begin: the firewall rules
if network_held "the firewall rules, pf.conf and the agentguard-firewall start-up job"; then :
elif [ "$OS" = Linux ]; then
  sed "s/@CANARY_PORTS@/$CANARY_PORTS/; s/^@RUSTDESK_DIRECT@\$/$NFT_DIRECT/; s|^@TAILNET_IF@\$|$NFT_TAILNET|" "$HERE/firewall/nft-base.nft" | as_root tee /etc/agentguard.nft >/dev/null
  # The guard's lockdown rules (platform.mjs) and the start-up job load from these copies, so a kit
  # update changes them only when a person applies the firewall rules.
  as_root install -m 644 -o root "$HERE/firewall/nft-lockdown.nft" /var/lib/agent-cluster/nft-lockdown.nft
  as_root install -m 755 -o root "$HERE/firewall/nft-load.sh" /var/lib/agent-cluster/nft-load.sh
  as_root install -m 644 -o root "$HERE/firewall/lists.mjs" /var/lib/agent-cluster/lists.mjs
  # The rules delete the agentguard table and make the table again; nft-load.sh keeps the addresses
  # in the blocked and allowed sets, so a rerun of this script unblocks nothing.
  as_root bash /var/lib/agent-cluster/nft-load.sh /etc/agentguard.nft
  as_root "$ROOT_NODE" /var/lib/agent-cluster/lists.mjs load
  install_unit agentguard-firewall "bash /var/lib/agent-cluster/nft-load.sh /etc/agentguard.nft; $ROOT_NODE /var/lib/agent-cluster/lists.mjs load" / root boot
  if grep -qi microsoft /proc/version; then
    echo "Windows side: run circlechat/cluster/windows/install-windows-guard.ps1 once in an Administrator PowerShell."
    echo "  With the RustDesk server on this computer, add -RustDeskServer. With remote_access.direct_ip false, add -BlockRustDeskDirect."
  fi
else
  # The loopback rules' folder: each service that needs a port to itself, or an account kept to
  # loopback, writes one file here (firewall/loopback.mjs). Root's alone.
  as_root install -d -m 755 -o root -g wheel /etc/agent-cluster /etc/agent-cluster/loopback.d
  for f in base lockdown; do
    pf_rules "$f" | as_root tee "/var/lib/agent-cluster/pf-$f.conf" >/dev/null
  done
  as_root install -m 644 -o root "$HERE/firewall/pf-main.sh" /var/lib/agent-cluster/pf-main.sh
  as_root install -m 644 -o root "$HERE/firewall/lists.mjs" /var/lib/agent-cluster/lists.mjs
  bash "$HERE/firewall/pf-main.sh" < /etc/pf.conf | as_root tee /var/lib/agent-cluster/pf-main.conf >/dev/null
  # The main rules load the agentguard anchor, and no longer skip loopback (firewall/pf-main.sh). A
  # backup of macOS's own rules stays in /etc/pf.conf.agentguard-backup.
  PF_MAIN="$(bash "$HERE/firewall/pf-main.sh" < /etc/pf.conf)"
  if [ "$PF_MAIN" != "$(cat /etc/pf.conf)" ]; then
    [ -f /etc/pf.conf.agentguard-backup ] || as_root cp /etc/pf.conf /etc/pf.conf.agentguard-backup
    printf '%s\n' "$PF_MAIN" | as_root tee /etc/pf.conf >/dev/null
  fi
  # The anchor gets the rules just written now, not at the next start-up: the start-up job below runs
  # only when it changes, so a rerun with a new loopback.d file left the old rules loaded. The load
  # compares first and loads only rules that differ, keeps a lockdown, and leaves an apply of
  # pf-apply-tailnet.sh pending alone (firewall/anchor-load.mjs). Root runs it from root's own copy
  # of the kit, exported above; the lists load below refills the anchor's tables.
  as_root "$ROOT_NODE" "$KIT_RUN/circlechat/cluster/firewall/anchor-load.mjs" || { echo "The agentguard anchor's rules didn't load (the line above says why). The rule files are written; nothing after the firewall rules ran. Fix the cause, then run install-cluster.sh again."; exit 1; }
  # At each start-up the main rules are built again from /etc/pf.conf, with the anchor line the
  # cluster needs. A macOS update replaces /etc/pf.conf with Apple's own, which lacks it, and the
  # agentguard anchor's rules then never apply. The guard alerts each minute it finds them unused.
  # The anchor loads first: main rules without the loopback skip, beside an anchor from before this
  # change, would refuse loopback until the new anchor loaded.
  PF_BOOT=/var/lib/agent-cluster/pf-main.conf
  install_unit agentguard-firewall "bash /var/lib/agent-cluster/pf-main.sh < /etc/pf.conf > $PF_BOOT.new && mv $PF_BOOT.new $PF_BOOT; pfctl -a agentguard -f /var/lib/agent-cluster/pf-base.conf; pfctl -E -f $PF_BOOT; $ROOT_NODE /var/lib/agent-cluster/lists.mjs load" / root boot
  as_root "$ROOT_NODE" /var/lib/agent-cluster/lists.mjs load
fi
# network-step end

# Decoys: fake SSH, FTP and web services that nobody legitimate ever touches.
# The Python found before sudo: on a Mac, sudo's own python3 is Apple's install stub. Started by root,
# root's PATH holds the system's folders only, so root runs the system's python3, never Homebrew's.
PY="$(command -v python3)" || { echo "python3 is not installed."; exit 1; }
if [ ! -x /opt/opencanary/bin/opencanaryd ]; then
  as_root "$PY" -m venv /opt/opencanary
  as_root /opt/opencanary/bin/pip install --quiet "opencanary>=0.9,<1"
fi
as_root mkdir -p /etc/opencanaryd
# The fake SSH server's host keys: in a folder only root reads, never OpenCanary's default /var/tmp,
# which every account can write to. canary-keys.sh moves the keys an earlier install left there, so
# the decoy keeps the decoy's fingerprint. OpenCanary runs with umask 077, so a key OpenCanary makes is
# mode 600 too.
CANARY_KEYS=/var/lib/opencanary
as_root bash "$HERE/canary-keys.sh" /var/tmp "$CANARY_KEYS"
as_root tee /etc/opencanaryd/opencanary.conf >/dev/null <<CANARY
{
  "device.node_id": "$NODE",
  "ip.ignorelist": ["127.0.0.1"],
  "ssh.enabled": true, "ssh.port": 2222, "ssh.version": "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13",
  "ssh.key_path": "$CANARY_KEYS",
  "ftp.enabled": true, "ftp.port": 2121, "ftp.banner": "FTP server ready",
  "http.enabled": true, "http.port": 8088, "http.banner": "Apache/2.4.58 (Ubuntu)", "http.skin": "nasLogin",
  "logger": { "class": "PyLogger", "kwargs": { "formatters": { "plain": { "format": "%(message)s" } },
    "handlers": { "file": { "class": "logging.FileHandler", "filename": "/var/lib/agent-cluster/opencanary.log" } } } }
}
CANARY
UNIT_SETTINGS=/etc/opencanaryd/opencanary.conf install_unit opencanary "umask 077; exec /opt/opencanary/bin/opencanaryd --dev" / root

ENVS="set -a; . /etc/agent-cluster.conf; . /etc/agent-cluster.env; set +a;"
# Each service restarts when the service's settings, secrets or the kit's version change.
CLUSTER_SETTINGS="/etc/agent-cluster.conf /etc/agent-cluster.env $KIT/package.json"
# Each service runs from root's copy, through kit-run.sh, which starts the service on one export.
UNIT_SETTINGS="$CLUSTER_SETTINGS" install_unit cluster-agent "$ENVS exec /bin/bash $KIT_RUN_SH $ROOT_NODE circlechat/cluster/agent.mjs" / root
# One update job, hourly: Recursica's own software right away (with upgrade.auto), everything else
# after 7 days. Replaces the separate daily, weekly and hourly jobs of earlier versions.
uninstall_unit cluster-updates >/dev/null
install_unit cluster-updater "$ENVS exec /bin/bash $KIT_RUN_SH $ROOT_NODE circlechat/cluster/updater.mjs" / root hourly
if [ "$ROLE" = control ]; then
  UNIT_SETTINGS="$CLUSTER_SETTINGS" install_unit cluster-bot "$ENVS exec /bin/bash $KIT_RUN_SH $ROOT_NODE circlechat/cluster/bot.mjs" / root
else
  # Only the control computer runs the Slack app; a computer that becomes a helper drops it.
  uninstall_unit cluster-bot >/dev/null
fi
# The nightly security check, on the control Mac only, at 05:30: it reads root's PATH and jobs, root's
# tools, the firewall, the sealed checks, tailscale serve, Ollama and RustDesk, the owner's home,
# sudoers and root's copies, posts one message and fixes nothing (security-check.mjs). The job's log
# lists paths in the owner's home, so the log goes to root's own folder, never to /tmp.
# The gateway health check, on the control Mac only, hourly: the gateway's two containers run, and
# one small chat request with the check's own key gets a reply. Two failed runs in a row post in the
# cluster's channel, and so does the recovery (gateway-health.mjs). The security check's job list
# names this job, so a missing one fails the nightly check.
if [ "$OS" = Darwin ] && [ "$ROLE" = control ]; then
  UNIT_LOG_DIR=/var/lib/agent-cluster install_unit cluster-gateway-health "$ENVS exec /bin/bash $KIT_RUN_SH $ROOT_NODE circlechat/cluster/gateway-health.mjs" / root hourly
else
  uninstall_unit cluster-gateway-health >/dev/null
fi
if [ "$OS" = Darwin ] && [ "$ROLE" = control ]; then
  UNIT_LOG_DIR=/var/lib/agent-cluster install_unit cluster-security-check "$ENVS exec /bin/bash $KIT_RUN_SH $ROOT_NODE circlechat/cluster/security-check.mjs" / root "*-*-* 05:30"
else
  uninstall_unit cluster-security-check >/dev/null
fi
setup_applied install-cluster.sh
echo "Cluster services installed on $NODE ($ROLE). Deploy the secrets of the cluster's own stack, so the agent and the Slack app can reach Slack."
