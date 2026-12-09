#!/bin/bash
# Installs the RecursicaChat 2.0 server's scripts and launchd jobs on the control Mac, from this kit
# checkout and the stack's site.json. Run it from the owner's account, from root's kit checkout:
#
#   sudo circlechat/recursicachat/install.sh
#
# CC_DIR (the stack's folder), WS (the agents' workspace) and SITE ($CC_DIR/site.json) can be set
# before sudo's command, such as sudo CC_DIR=/path circlechat/recursicachat/install.sh. Without
# them, kit/stack-paths.sh picks each folder: ~/recursica-stack and ~/recursica-workspace, or
# CircleChat 1.x's old names, ~/circlechat and ~/circlechat-workspace, before a person moved them.
# GW_STATE, the gateway's state folder, can be set the same way, for a stack whose gateway keeps its
# state somewhere else, as rc-sync.sh and rc-service.sh take it. Without it, $CC_DIR/gateway-state.
#
# render.mjs fills each template with values from site.json. Then this script installs:
#   /opt/recursicachat/bin/   run.sh, backup.sh, restore-test.sh, colima-service.sh,  root:wheel 755
#                             stack-backup.sh and stack-restore-test.sh, the stack's
#                             own files (site.json and the workspace),
#                             rc-deploy.sh, linked as /usr/local/bin/rc-deploy,
#                             rc-clear.sh, linked as /usr/local/bin/rc-clear, with
#                             rc-clear.mjs (644), its database work, on the cluster's
#                             own server and a demo's only: never a client's, a
#                             sealed one or one set to archive only, and
#                             build-pdftext.sh, which builds the PDF text reader's image
#   /opt/recursica-tools/     restic and rclone, for the backups, and Colima, Lima      root:wheel 755
#                             and Docker's command, for the server's VM: the pinned
#                             releases from each tool's own release, checked against
#                             kit/root-tools.mjs (kit/root-tools.sh)
#   /Library/LaunchDaemons/   the four io.recursica.recursicachat*.plist, and         root:wheel 644
#                             io.recursica.stack-backup and -restore-test
#   /etc/recursicachat/       task-settings.json, the task settings the server offers  root:_recursicachat 440
#                             on each task: the kit's "Model use" setting (kit/render.mjs
#                             taskSettings)
#                             gateway.key, the key of the server's gateway listener,   root:_recursicachat 440
#                             copied from the gateway's own copy, which setup-host.sh
#                             makes in $GW_STATE/rc-tasks.key. Until that
#                             copy exists, the script says so and installs neither
#                             file, and the server runs with no task settings.
#                             work-roles.json, the work roles from site.json's         root:_recursicachat 440
#                             recursicachat.work_roles (kit/render.mjs workRoles).
#                             With no block, an installed copy is removed.
#                             app-tickets.json, the internal apps from site.json's     root:_recursicachat 440
#                             recursicachat.app_tickets (kit/render.mjs appTickets).
#                             With no list, an installed copy is removed.
#                             app-ticket.pem, the Ed25519 key that signs the apps'     root:_recursicachat 440
#                             tickets, made once with app-ticket-key.mjs when
#                             site.json first lists an app, and never printed
#   /etc/agent-cluster/app-tickets/  <name>-ticket.pub.pem, that key's public key,   root:wheel 644
#                             one file per app in the list, for the program that
#                             checks the app's tickets (folder root:wheel 755)
#   /opt/recursicachat-build/ the build account _recursicachat_build's home, where       _recursicachat_build 700
#                             rc-deploy builds the server as that account. The script
#                             makes the hidden account once, and the folder.
#   /opt/recursicachat/home/  .colima/_lima/_config/override.yaml, from                 _recursicachat 600
#                             lima-override.yaml: the ports the server's Colima VM
#                             forwards to the Mac. The server's account writes it.
# It changes only the files whose text changed, and each file in /etc/recursicachat whose owner,
# group or mode differs from the list above, so a wrong mode is put right. A changed backup or restore-test job is loaded
# again at once. A changed server or Colima job is not restarted: the script prints the command,
# so the restart happens when you choose. A changed script takes effect at its next start.
# A changed task-settings.json, gateway.key or work-roles.json takes effect at the server's next start,
# as run.sh does.
# It never touches the data, the vault key, the Google secret or the restic password. It never
# replaces or removes the app ticket key once made.
#
# A second server on the same Mac sets site.json recursicachat.instance, such as "acme"
# (kit/render.mjs rcInstance). Its names then carry the instance: /opt/recursicachat-acme,
# /etc/recursicachat-acme, /var/log/recursicachat-acme, the account _recursicachat_acme, the jobs
# io.recursica.recursicachat-acme and -acme-colima, the commands rc-deploy-acme and rc-clear-acme, and
# the build account _recursicachat_acme_build with its home /opt/recursicachat-acme-build.
# A named server runs no backups, so it has no backup or restore-test jobs. render.mjs writes the
# names to instance.env, and this script reads them from there. Without an instance, each name is
# the one above. A named server's app ticket public keys go in /etc/agent-cluster/app-tickets-<instance>.
#
# A demo environment's own server (render.mjs demoServer: a named server of a stack whose site.kind
# is demo) also gets save and reset: rc-snapshot.sh in its bin folder, linked as
# /usr/local/bin/rc-snapshot-<instance>, such as rc-snapshot-acme. No other server gets it, and RC,
# the cluster's own server, never does: the team works there. On any other server, this script
# removes a copy and a link an earlier kit installed.
set -euo pipefail
umask 022

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$HERE/.." && pwd)"
DAEMONS=/Library/LaunchDaemons
# The first server's Node renders the files for every server: only root can change it.
NODE=/opt/recursicachat/node/v24.22.3/bin/node

fail() { echo "install.sh: $1" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail "the RecursicaChat 2.0 server runs on a Mac only"
[ "$(id -u)" = 0 ] || fail "run it with sudo"
# The cluster's owner: the account /etc/agent-cluster.conf names, never the account that ran sudo,
# so any admin may run this (kit/cluster-owner.sh).
# shellcheck source=circlechat/kit/cluster-owner.sh
. "$KIT/kit/cluster-owner.sh"
cluster_owner install.sh
OWNER_HOME="$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{ print $2 }')"
[ -d "$OWNER_HOME" ] || fail "no home folder for $OWNER"
# Root runs this kit's render.mjs once, here, to write the files: from a checkout only the owner may
# change, or from root's own copy of the kit, which only root may change (kit/check-kit.sh).
bash "$KIT/kit/check-kit.sh" "$KIT" "$OWNER" "$OWNER_HOME" || exit 1
# stack_dir, workspace_dir, KIT_RUN (root's own copy of the kit) and root_only_path.
# shellcheck source=circlechat/kit/lib.sh
. "$KIT/kit/lib.sh"
# The installed backup and restore-test scripts run the kit's slack.mjs, job-status.mjs, env-file.sh
# and render.mjs from root's copy, never from this checkout, which the owner's account can change.
KIT_COPY="$KIT_RUN/circlechat"
CC_DIR="${CC_DIR:-$(stack_dir "$OWNER_HOME")}"
WS="${WS:-$(workspace_dir "$OWNER_HOME")}"
SITE="${SITE:-$(stack_site_file "$CC_DIR")}"
GW_STATE="${GW_STATE:-$CC_DIR/gateway-state}"
[ -f "$SITE" ] || fail "no site.json at $SITE"
[ -x "$NODE" ] || fail "no Node at $NODE"

OUT="$(mktemp -d /var/tmp/recursicachat-install.XXXXXX)"
trap 'rm -rf "$OUT"' EXIT
"$NODE" "$HERE/render.mjs" --site "$SITE" --out "$OUT" --owner-home "$OWNER_HOME" --kit "$KIT_COPY" --cc-dir "$CC_DIR" --ws "$WS"
# A render that wrote nothing, or no launchd job, stops here: the checks below would pass over an
# empty folder, and nothing would install.
[ -n "$(ls -A "$OUT")" ] || fail "recursicachat/render.mjs wrote nothing into $OUT and exited without an error, so nothing was installed. Run it again by hand with the same --site to see why."
compgen -G "$OUT/*.plist" >/dev/null || fail "recursicachat/render.mjs wrote no launchd job into $OUT, so nothing was installed."

# A rendered file must not still hold a token.
if grep -l -E '@[A-Z_]+@' "$OUT"/* >/dev/null; then fail "a rendered file still holds a token"; fi
# A server that runs backups needs root's copy of the kit, with nothing in it another account can change.
if [ -f "$OUT/backup.sh" ] || [ -f "$OUT/stack-backup.sh" ]; then
  for f in kit/slack.mjs kit/job-status.mjs kit/env-file.sh kit/render.mjs; do
    root_only_path "$KIT_COPY/$f" || fail "$KIT_COPY/$f is missing, or another account can change it. The backup jobs run the kit from root's own copy: run setup-host.sh, which makes the copy, then this script again"
  done
fi
# Root's pinned tools in /opt/recursica-tools, before any script that runs them is installed
# (kit/root-tools.sh): restic and rclone for the backups, and Colima, Lima and Docker's command for the
# server's VM, its agents' containers and the PDF text reader's image. An archive whose SHA-256
# differs from the pin installs nothing.
bash "$KIT/kit/root-tools.sh" "$NODE" || fail "root's pinned tools are not installed (the lines above say why). Nothing else changed"
for f in "$OUT"/*.plist; do plutil -lint -s "$f" || fail "$(basename "$f") is not a valid plist"; done
for f in "$OUT"/*.sh; do bash -n "$f" || fail "$(basename "$f") is not valid bash"; done
for f in "$OUT"/*.mjs; do "$NODE" --check "$f" || fail "$(basename "$f") is not valid JavaScript"; done
"$NODE" -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$OUT/task-settings.json" || fail "task-settings.json is not valid JSON"
[ ! -e "$OUT/work-roles.json" ] || "$NODE" -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$OUT/work-roles.json" || fail "work-roles.json is not valid JSON"
[ ! -e "$OUT/app-tickets.json" ] || "$NODE" -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$OUT/app-tickets.json" || fail "app-tickets.json is not valid JSON"

# The server's names (render.mjs instance.env). Each line is read as text and checked, never run.
RC_BASE="" RC_ETC="" RC_LOG="" RC_ACCOUNT="" RC_LABEL="" RC_PROFILE="" RC_SUFFIX="" RC_BUILD_ACCOUNT="" RC_BUILD_HOME=""
while IFS= read -r l; do
  [[ "$l" =~ ^(RC_BASE|RC_ETC|RC_LOG|RC_ACCOUNT|RC_LABEL|RC_PROFILE|RC_SUFFIX|RC_BUILD_ACCOUNT|RC_BUILD_HOME)=([A-Za-z0-9._/-]*)$ ]] || fail "instance.env has a line it shouldn't: $l"
  printf -v "${BASH_REMATCH[1]}" '%s' "${BASH_REMATCH[2]}"
done < "$OUT/instance.env"
[ -n "$RC_BASE" ] && [ -n "$RC_ETC" ] && [ -n "$RC_LOG" ] && [ -n "$RC_ACCOUNT" ] && [ -n "$RC_LABEL" ] && [ -n "$RC_PROFILE" ] &&
  [ -n "$RC_BUILD_ACCOUNT" ] && [ -n "$RC_BUILD_HOME" ] || fail "instance.env is missing a name"
rm -f "$OUT/instance.env"
BIN="$RC_BASE/bin"

mkdir -p "$BIN" && chown root:wheel "$BIN" && chmod 755 "$BIN"
mkdir -p "$RC_LOG" && chown root:wheel "$RC_LOG" && chmod 700 "$RC_LOG"

# The build account, which rc-deploy builds the server as: a hidden account with no shell, no password
# and a group of its own, never in the admin, staff, wheel or docker group. Its home is the folder it
# builds in, its own, mode 700, so no person's account can change a build; its npm cache is there too.
# Made once, with a free id from 401 to 499. rc-deploy refuses to build without it.
if ! id -u "$RC_BUILD_ACCOUNT" >/dev/null 2>&1; then
  uid=""
  for n in $(seq 401 499); do
    if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
  done
  [ -n "$uid" ] || fail "no free id from 401 to 499 for the build account $RC_BUILD_ACCOUNT"
  dscl . -create "/Groups/$RC_BUILD_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Groups/$RC_BUILD_ACCOUNT" RealName "RecursicaChat build$RC_SUFFIX"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" UniqueID "$uid"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" UserShell /usr/bin/false
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" NFSHomeDirectory "$RC_BUILD_HOME"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" RealName "RecursicaChat build$RC_SUFFIX"
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" IsHidden 1
  dscl . -create "/Users/$RC_BUILD_ACCOUNT" Password '*'
  echo "made the build account $RC_BUILD_ACCOUNT"
fi
for g in admin staff wheel docker; do
  if dseditgroup -o checkmember -m "$RC_BUILD_ACCOUNT" "$g" >/dev/null 2>&1; then fail "the build account $RC_BUILD_ACCOUNT must not be in the group $g"; fi
done
[ ! -L "$RC_BUILD_HOME" ] || fail "$RC_BUILD_HOME is a link: remove it, then run this script again"
mkdir -p "$RC_BUILD_HOME" && chown "$RC_BUILD_ACCOUNT:$RC_BUILD_ACCOUNT" "$RC_BUILD_HOME" && chmod 700 "$RC_BUILD_HOME"

same() { [ -f "$2" ] && cmp -s "$1" "$2"; }
# current <new> <installed> <owner:group:mode>: the installed copy has the new text, owner, group and mode.
current() { same "$1" "$2" && [ "$(stat -f %Su:%Sg:%Lp "$2")" = "$3" ]; }
for f in run.sh backup.sh restore-test.sh stack-backup.sh stack-restore-test.sh colima-service.sh rc-deploy.sh rc-clear.sh rc-clear.mjs rc-snapshot.sh build-pdftext.sh; do
  # A server with no backups has no backup scripts, and only a demo environment's has rc-snapshot.sh.
  [ -f "$OUT/$f" ] || continue
  if same "$OUT/$f" "$BIN/$f"; then echo "$f is unchanged"; continue; fi
  # rc-clear.mjs is read by the server's Node, never run as a command.
  mode=755
  case "$f" in *.mjs) mode=644 ;; esac
  install -m "$mode" -o root -g wheel "$OUT/$f" "$BIN/$f"
  echo "$f installed"
done
# The task settings and the key of the server's gateway listener (run.sh). The gateway's copy of the
# key is in the gateway's state folder (GW_STATE), which root doesn't own, so root reads it only from
# a plain file, never through a link, and copies it only when it has a gateway key's shape: nothing
# else in a file root can read reaches the server's account. The key is never printed or passed as an argument.
ETC="$RC_ETC"
GW_KEY_SRC="$GW_STATE/rc-tasks.key"
if [ ! -d "$ETC" ] || [ -L "$ETC" ]; then
  echo "No $ETC folder yet: the server runs with no task settings. Set up the server's keys first, then run this script again."
elif [ ! -d "$GW_STATE" ] || [ -L "$GW_STATE" ] || [ ! -f "$GW_KEY_SRC" ] || [ -L "$GW_KEY_SRC" ]; then
  echo "No gateway key for the task settings in $GW_KEY_SRC yet: the server runs with no task settings. Run setup-host.sh, then this script again."
else
  gw_key="$(head -c 200 "$GW_KEY_SRC" | tr -d '\n')"
  [[ "$gw_key" =~ ^rct_[0-9a-f]{48}$ ]] || fail "$GW_KEY_SRC does not hold a gateway key for the task settings. Remove it, and run setup-host.sh to make a new one"
  printf '%s\n' "$gw_key" > "$OUT/gateway.key"
  gw_key=""
  if current "$OUT/gateway.key" "$ETC/gateway.key" root:"$RC_ACCOUNT":440; then
    echo "gateway.key is unchanged"
  else
    install -m 440 -o root -g "$RC_ACCOUNT" "$OUT/gateway.key" "$ETC/gateway.key"
    echo "gateway.key installed. The server reads it at its next start."
  fi
  # Only the server's account reads the task settings, as it reads the key.
  if current "$OUT/task-settings.json" "$ETC/task-settings.json" root:"$RC_ACCOUNT":440; then
    echo "task-settings.json is unchanged"
  else
    install -m 440 -o root -g "$RC_ACCOUNT" "$OUT/task-settings.json" "$ETC/task-settings.json"
    echo "task-settings.json installed. The server reads it at its next start."
  fi
fi

# The work roles (run.sh), only when site.json sets them. Only the server's account reads them, as it
# reads the task settings. With no block, run.sh starts the server with the roles off, and an
# installed copy is removed, so the folder matches site.json.
if [ ! -d "$ETC" ] || [ -L "$ETC" ]; then
  [ ! -e "$OUT/work-roles.json" ] || echo "No $ETC folder yet: work-roles.json is not installed, and the server starts with the work roles off. Set up the server's keys first, then run this script again."
elif [ -e "$OUT/work-roles.json" ]; then
  if current "$OUT/work-roles.json" "$ETC/work-roles.json" root:"$RC_ACCOUNT":440; then
    echo "work-roles.json is unchanged"
  else
    install -m 440 -o root -g "$RC_ACCOUNT" "$OUT/work-roles.json" "$ETC/work-roles.json"
    echo "work-roles.json installed. The server reads it at its next start."
  fi
elif [ -e "$ETC/work-roles.json" ] || [ -L "$ETC/work-roles.json" ]; then
  rm -f "$ETC/work-roles.json"
  echo "work-roles.json removed: site.json sets no work roles. The server turns them off at its next start."
fi

# The internal apps (run.sh), only when site.json lists them, and the key that signs their tickets.
# Only the server's account reads the list and the key, as it reads the work roles. The key is made
# once, in place, by root's Node, never printed or passed as an argument, and never replaced: a new
# key would refuse every app's copy of the old public key. Its public key is written for each app in
# the list, root's and readable by every account, since it is public; the program that checks an
# app's tickets copies it from there. With no list, the installed list is removed and the server
# shows no app links. The key and the public keys stay.
TICKET_KEY="$ETC/app-ticket.pem"
TICKET_PUB_DIR="/etc/agent-cluster/app-tickets$RC_SUFFIX"
if [ ! -d "$ETC" ] || [ -L "$ETC" ]; then
  [ ! -e "$OUT/app-tickets.json" ] || echo "No $ETC folder yet: app-tickets.json and the app ticket key are not installed, and the server starts with no app links. Set up the server's keys first, then run this script again."
elif [ -e "$OUT/app-tickets.json" ]; then
  if current "$OUT/app-tickets.json" "$ETC/app-tickets.json" root:"$RC_ACCOUNT":440; then
    echo "app-tickets.json is unchanged"
  else
    install -m 440 -o root -g "$RC_ACCOUNT" "$OUT/app-tickets.json" "$ETC/app-tickets.json"
    echo "app-tickets.json installed. The server reads it at its next start."
  fi
  if [ -L "$TICKET_KEY" ] || { [ -e "$TICKET_KEY" ] && [ ! -f "$TICKET_KEY" ]; }; then
    fail "$TICKET_KEY isn't a plain file. Remove it and run this script again: it makes a new key, and each app's program then needs the new public key"
  fi
  if [ ! -e "$TICKET_KEY" ]; then
    rm -f "$TICKET_KEY.new"
    (umask 077 && "$NODE" "$HERE/app-ticket-key.mjs" generate "$TICKET_KEY.new") || fail "couldn't make the app ticket key $TICKET_KEY"
    chown root:"$RC_ACCOUNT" "$TICKET_KEY.new" && chmod 440 "$TICKET_KEY.new" && mv -f "$TICKET_KEY.new" "$TICKET_KEY"
    echo "made the app ticket key $TICKET_KEY, for the server's account alone. The server reads it at its next start."
  fi
  if [ "$(stat -f %Su:%Sg:%Lp "$TICKET_KEY")" != root:"$RC_ACCOUNT":440 ]; then
    chown root:"$RC_ACCOUNT" "$TICKET_KEY" && chmod 440 "$TICKET_KEY"
    echo "put the app ticket key's owner and mode right: root:$RC_ACCOUNT, 440"
  fi
  "$NODE" "$HERE/app-ticket-key.mjs" public "$TICKET_KEY" > "$OUT/app-ticket.pub.pem" || fail "couldn't read the public key of $TICKET_KEY"
  [ "$(head -n 1 "$OUT/app-ticket.pub.pem")" = "-----BEGIN PUBLIC KEY-----" ] || fail "the public key of $TICKET_KEY isn't an SPKI PEM"
  kid="$("$NODE" "$HERE/app-ticket-key.mjs" kid "$TICKET_KEY")" || fail "couldn't read the id of $TICKET_KEY"
  [ ! -L /etc/agent-cluster ] && [ ! -L "$TICKET_PUB_DIR" ] || fail "/etc/agent-cluster or $TICKET_PUB_DIR is a link: remove it, then run this script again"
  mkdir -p "$TICKET_PUB_DIR" && chown root:wheel "$TICKET_PUB_DIR" && chmod 755 "$TICKET_PUB_DIR"
  while IFS= read -r app; do
    [[ "$app" =~ ^[a-z0-9-]{1,32}$ ]] || fail "app-tickets.json names an app $app that isn't 1 to 32 of a-z, 0-9 and -"
    pub="$TICKET_PUB_DIR/$app-ticket.pub.pem"
    if current "$OUT/app-ticket.pub.pem" "$pub" root:wheel:644; then
      echo "$app-ticket.pub.pem is unchanged (key $kid)"
    else
      [ ! -L "$pub" ] || rm -f "$pub"
      install -m 644 -o root -g wheel "$OUT/app-ticket.pub.pem" "$pub"
      echo "$pub installed (key $kid): the public key that checks $app's tickets"
    fi
  done < <("$NODE" -e 'for (const a of JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))) console.log(a.name)' "$OUT/app-tickets.json")
elif [ -e "$ETC/app-tickets.json" ] || [ -L "$ETC/app-tickets.json" ]; then
  rm -f "$ETC/app-tickets.json"
  echo "app-tickets.json removed: site.json lists no internal apps. The server shows no app links from its next start. The app ticket key and its public keys stay."
fi

# The ports the server's Colima VM forwards to the Mac (lima-override.yaml): 127.0.0.1 only, and never
# a port below 1024, such as port 53 of the VM's DNS server. Lima reads the rules from
# $LIMA_HOME/_config/override.yaml at each start of the VM. The folder belongs to the server's account,
# so the server's account writes the file, never root: a link in a folder another account owns could
# lead root's write to one of root's own files.
RC_HOME="$RC_BASE/home"
LIMA_CONFIG="$RC_HOME/.colima/_lima/_config"
as_server() { /usr/bin/sudo -u "$RC_ACCOUNT" -H "$@"; }
if [ ! -d "$RC_HOME" ] || [ -L "$RC_HOME" ]; then
  echo "No home folder for the server's account at $RC_HOME yet: lima-override.yaml is not installed."
elif as_server /bin/sh -c '[ -f "$1" ] && [ ! -L "$1" ] && cmp -s - "$1" && [ "$(stat -f %Lp "$1")" = 600 ]' sh "$LIMA_CONFIG/override.yaml" < "$OUT/lima-override.yaml"; then
  echo "lima-override.yaml is unchanged"
else
  as_server /bin/sh -c 'umask 077 && mkdir -p "$1" && cat > "$1/override.yaml.new" && mv -f "$1/override.yaml.new" "$1/override.yaml"' sh "$LIMA_CONFIG" < "$OUT/lima-override.yaml"
  echo "lima-override.yaml installed. The server's VM uses it from its next start: sudo launchctl kickstart -k system/$RC_LABEL-colima"
fi

# Save and reset are for a demo environment's own server only (render.mjs demoServer). On any other
# server, RC above all, a copy of rc-snapshot.sh and its link from an earlier kit go.
if [ ! -f "$OUT/rc-snapshot.sh" ]; then
  if [ "$(readlink "/usr/local/bin/rc-snapshot$RC_SUFFIX" 2>/dev/null)" = "$BIN/rc-snapshot.sh" ]; then
    rm -f "/usr/local/bin/rc-snapshot$RC_SUFFIX" && echo "removed /usr/local/bin/rc-snapshot$RC_SUFFIX: save and reset are for a demo environment's server only"
  fi
  if [ -e "$BIN/rc-snapshot.sh" ] || [ -L "$BIN/rc-snapshot.sh" ]; then
    rm -f "$BIN/rc-snapshot.sh" && echo "removed $BIN/rc-snapshot.sh: save and reset are for a demo environment's server only"
  fi
fi

# rc-clear deletes work, so it is only for the cluster's own server and a demo's (render.mjs
# clearServer): never a client's, a sealed one or one set to archive only. On such a server, a copy of
# rc-clear.sh and its link from an earlier kit go, and rc-clear.mjs too unless rc-snapshot.sh uses it.
if [ ! -f "$OUT/rc-clear.sh" ]; then
  if [ "$(readlink "/usr/local/bin/rc-clear$RC_SUFFIX" 2>/dev/null)" = "$BIN/rc-clear.sh" ]; then
    rm -f "/usr/local/bin/rc-clear$RC_SUFFIX" && echo "removed /usr/local/bin/rc-clear$RC_SUFFIX: this server's work is never deleted, only archived"
  fi
  if [ -e "$BIN/rc-clear.sh" ] || [ -L "$BIN/rc-clear.sh" ]; then
    rm -f "$BIN/rc-clear.sh" && echo "removed $BIN/rc-clear.sh: this server's work is never deleted, only archived"
  fi
fi
if [ ! -f "$OUT/rc-clear.mjs" ] && { [ -e "$BIN/rc-clear.mjs" ] || [ -L "$BIN/rc-clear.mjs" ]; }; then
  rm -f "$BIN/rc-clear.mjs" && echo "removed $BIN/rc-clear.mjs: neither rc-clear nor rc-snapshot runs on this server"
fi

# sudo rc-deploy and sudo rc-clear (rc-deploy-<instance> and rc-clear-<instance> for a named server),
# and sudo rc-snapshot-<instance> for a demo environment's own server: links in /usr/local/bin, only
# when only root can change that folder, so the name sudo runs always leads to the root-owned script.
if [ "$(stat -f '%Su' /usr/local/bin 2>/dev/null)" = root ] && [ $((8#$(stat -f '%Lp' /usr/local/bin) & 8#022)) = 0 ]; then
  for c in rc-deploy rc-clear rc-snapshot; do
    # A server that is no demo environment's has no rc-snapshot.
    [ -f "$OUT/$c.sh" ] || continue
    if [ "$(readlink "/usr/local/bin/$c$RC_SUFFIX" 2>/dev/null)" != "$BIN/$c.sh" ]; then ln -sfn "$BIN/$c.sh" "/usr/local/bin/$c$RC_SUFFIX" && echo "linked /usr/local/bin/$c$RC_SUFFIX"; fi
  done
else
  echo "/usr/local/bin is missing or others can change it: run rc-deploy as sudo $BIN/rc-deploy.sh"
  [ ! -f "$OUT/rc-clear.sh" ] || echo "Run rc-clear as sudo $BIN/rc-clear.sh"
  [ ! -f "$OUT/rc-snapshot.sh" ] || echo "Run rc-snapshot as sudo $BIN/rc-snapshot.sh"
fi

for f in "$OUT"/*.plist; do
  name="$(basename "$f")" label="$(basename "$f" .plist)" dest="$DAEMONS/$(basename "$f")"
  loaded=""; launchctl print "system/$label" >/dev/null 2>&1 && loaded=1
  if same "$f" "$dest"; then
    [ -n "$loaded" ] || { launchctl bootstrap system "$dest"; echo "$label started"; continue; }
    echo "$label is unchanged"; continue
  fi
  install -m 644 -o root -g wheel "$f" "$dest"
  case "$label" in
    *-backup | *-restore-test)
      [ -z "$loaded" ] || launchctl bootout system "$dest" 2>/dev/null || true
      launchctl bootstrap system "$dest"
      echo "$label installed and loaded" ;;
    *)
      if [ -n "$loaded" ]; then
        echo "$name changed. Restart it when you choose: sudo launchctl bootout system $dest; sudo launchctl bootstrap system $dest"
      else
        launchctl bootstrap system "$dest"
        echo "$label installed and started"
      fi ;;
  esac
done
