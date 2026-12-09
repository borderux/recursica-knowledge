#!/bin/bash
# Installs a self-hosted Forgejo on the control Mac, from site.json's forgejo block (forgejo/render.mjs),
# in its own Colima VM, under its own hidden account. Run it from the owner's account, from root's kit
# checkout:
#
#   sudo SITE=/path/to/site.json circlechat/forgejo/install.sh
#
# Before the first run, put the Google client's secret in <keys>/google-client-secret, such as
# /etc/forgejo/google-client-secret, owned by root, mode 400. The script makes everything else:
#   - the hidden account, such as _forgejo, whose home is <folder>/home;
#   - <folder> and <folder>/bin, root:wheel 755, with a root-owned copy of the kit's colima-service.sh;
#   - <folder>/home, the account's own, mode 700: the VM, Forgejo's data, its secrets and app.ini;
#   - <keys>, root:wheel 700;
#   - the VM's launchd job, <label>-colima, and the VM itself on the first run;
#   - Forgejo's container, from the pinned image, on 127.0.0.1:<port> only;
#   - the Google sign-in source, with the hd claim required, and each admin in forgejo.admins.
# Then it runs check.sh and prints its pass or fail.
#
# The account writes inside its own home, never root: a link in a folder another account owns could
# lead root's write to one of root's own files. The Google secret goes to Forgejo on standard input,
# never in a file the account can read or on a command line on the Mac.
set -euo pipefail
umask 022

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$HERE/.." && pwd)"
fail() { echo "forgejo/install.sh: $1" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail "Forgejo's install runs on a Mac only"
[ "$(id -u)" = 0 ] || fail "run it with sudo"
# The cluster's owner: the account /etc/agent-cluster.conf names, never the account that ran sudo,
# so any admin may run this (kit/cluster-owner.sh).
# shellcheck source=circlechat/kit/cluster-owner.sh
. "$KIT/kit/cluster-owner.sh"
cluster_owner forgejo/install.sh
SITE="${SITE:-}"
[ -n "$SITE" ] && [ -f "$SITE" ] || fail "set SITE to the stack's site.json, such as sudo SITE=/path/site.json $0"
# A Node only root can change: root runs the render with it.
NODE="${FORGEJO_NODE:-$(command -v node || true)}"
[ -n "$NODE" ] && [ -x "$NODE" ] || fail "no node: set FORGEJO_NODE to a Node only root can change"
NODE="$(cd "$(dirname "$NODE")" && pwd -P)/$(basename "$NODE")"
[ "$(stat -f %Su "$NODE")" = root ] && [ $((8#$(stat -f %Lp "$NODE") & 8#022)) = 0 ] || fail "$NODE must be owned by root and writable by root alone"
# Root's own Colima, Lima and Docker's command, pinned releases checked against kit/root-tools.mjs
# (kit/root-tools.sh). Homebrew's belong to the account that installed Homebrew, which could change
# them. An archive whose SHA-256 differs from the pin installs nothing.
bash "$KIT/kit/root-tools.sh" "$NODE" || fail "root's Colima, Lima and Docker's command are not installed (the lines above say why)"
COLIMA=/opt/recursica-tools/bin/colima DOCKER=/opt/recursica-tools/bin/docker
[ -x "$COLIMA" ] && [ -x "$DOCKER" ] && [ -x /opt/recursica-tools/lima/bin/limactl ] || fail "root's Colima, Lima and Docker's command must be in /opt/recursica-tools"

OUT="$(mktemp -d /var/tmp/forgejo-install.XXXXXX)"
trap 'rm -rf "$OUT"' EXIT
"$NODE" "$HERE/render.mjs" --site "$SITE" --out "$OUT"
# A render that wrote nothing, or no launchd job, stops here: the checks below would pass over an
# empty folder, and nothing would install.
[ -n "$(ls -A "$OUT")" ] || fail "forgejo/render.mjs wrote nothing into $OUT and exited without an error, so nothing was installed. Run it again by hand with the same --site to see why."
compgen -G "$OUT/*.plist" >/dev/null || fail "forgejo/render.mjs wrote no launchd job into $OUT, so nothing was installed."
if grep -l -E '@[A-Z_]+@' "$OUT"/* >/dev/null; then fail "a rendered file still holds a token"; fi
for f in "$OUT"/*.plist; do plutil -lint -s "$f" || fail "$(basename "$f") is not a valid plist"; done

# The names and values (render.mjs forgejo.env). Each line is read as text and checked, never run.
FJ_BASE="" FJ_ETC="" FJ_ACCOUNT="" FJ_LABEL="" FJ_PROFILE="" FJ_URL="" FJ_DOMAIN="" FJ_BOT_DOMAIN="" FJ_HOST="" FJ_PORT="" FJ_CLIENT_ID="" FJ_ADMINS="" FJ_CPU="" FJ_MEMORY="" FJ_DISK="" FJ_IMAGE="" FJ_SIGNIN=""
while IFS= read -r l; do
  [[ "$l" =~ ^(FJ_[A-Z_]+)=([A-Za-z0-9._/:@+\ -]*)$ ]] || fail "forgejo.env has a line it shouldn't: $l"
  case "${BASH_REMATCH[1]}" in
    FJ_BASE | FJ_ETC | FJ_ACCOUNT | FJ_LABEL | FJ_PROFILE | FJ_URL | FJ_DOMAIN | FJ_BOT_DOMAIN | FJ_HOST | FJ_PORT | FJ_CLIENT_ID | FJ_ADMINS | FJ_CPU | FJ_MEMORY | FJ_DISK | FJ_IMAGE | FJ_SIGNIN) ;;
    *) fail "forgejo.env names ${BASH_REMATCH[1]}, which this script doesn't take" ;;
  esac
  printf -v "${BASH_REMATCH[1]}" '%s' "${BASH_REMATCH[2]}"
done < "$OUT/forgejo.env"
# A trial's Forgejo is local-only (render.mjs localOnly): no one signs in, and it is never served. It
# runs inside the trial's VM, from the harness's trial setup, never from this script, which serves
# Forgejo on this Mac with Google sign-in.
[ "$FJ_SIGNIN" = google ] || fail "this site.json's Forgejo is a trial's, local-only: the trial's own setup runs it inside the trial's VM, so this script installs no Forgejo for it."
for v in FJ_BASE FJ_ETC FJ_ACCOUNT FJ_LABEL FJ_PROFILE FJ_PORT FJ_CLIENT_ID FJ_DOMAIN FJ_BOT_DOMAIN FJ_ADMINS FJ_IMAGE; do [ -n "${!v}" ] || fail "forgejo.env has no $v"; done
HOME_DIR="$FJ_BASE/home"
SOCK="$HOME_DIR/.colima/$FJ_PROFILE/docker.sock"
SECRET="$FJ_ETC/google-client-secret"
PLIST="/Library/LaunchDaemons/$FJ_LABEL-colima.plist"

# 1. The account. A hidden account with no shell and no password, its home the folder's home.
if ! id -u "$FJ_ACCOUNT" >/dev/null 2>&1; then
  uid=""
  for n in $(seq 401 499); do
    if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
  done
  [ -n "$uid" ] || fail "no free id from 401 to 499 for $FJ_ACCOUNT"
  dscl . -create "/Groups/$FJ_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Groups/$FJ_ACCOUNT" RealName "Forgejo"
  dscl . -create "/Users/$FJ_ACCOUNT"
  dscl . -create "/Users/$FJ_ACCOUNT" UniqueID "$uid"
  dscl . -create "/Users/$FJ_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Users/$FJ_ACCOUNT" UserShell /usr/bin/false
  dscl . -create "/Users/$FJ_ACCOUNT" NFSHomeDirectory "$HOME_DIR"
  dscl . -create "/Users/$FJ_ACCOUNT" RealName "Forgejo"
  dscl . -create "/Users/$FJ_ACCOUNT" IsHidden 1
  dscl . -create "/Users/$FJ_ACCOUNT" Password '*'
  echo "made the account $FJ_ACCOUNT"
fi
as_fj() { /usr/bin/sudo -u "$FJ_ACCOUNT" -H /usr/bin/env HOME="$HOME_DIR" PATH=/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin:/usr/bin:/bin:/usr/sbin:/sbin DOCKER_HOST="unix://$SOCK" "$@"; }

# 2. The folders and the keys.
install -d -m 755 -o root -g wheel "$FJ_BASE" "$FJ_BASE/bin"
[ -d "$HOME_DIR" ] && [ ! -L "$HOME_DIR" ] || install -d -m 700 -o "$FJ_ACCOUNT" -g "$FJ_ACCOUNT" "$HOME_DIR"
[ "$(stat -f %Su:%Lp "$HOME_DIR")" = "$FJ_ACCOUNT:700" ] || fail "$HOME_DIR must be $FJ_ACCOUNT's own, mode 700"
install -d -m 700 -o root -g wheel "$FJ_ETC"
[ -f "$SECRET" ] && [ ! -L "$SECRET" ] || fail "put the Google client's secret in $SECRET (root, mode 400), then run this script again"
[ "$(stat -f %Su:%Lp "$SECRET")" = root:400 ] || fail "$SECRET must be root's, mode 400"
# Inside the home folder, the files Forgejo's container reads are 644: the container's own user
# need not be the account inside the VM's shared folder. The home folder's 700 keeps every other
# account on the Mac out.
as_fj /bin/sh -c 'umask 022 && mkdir -p "$1/logs" "$1/data/secrets"' sh "$HOME_DIR"
install -m 755 -o root -g wheel "$KIT/kit/colima-service.sh" "$FJ_BASE/bin/colima-service.sh"

# 3. Forgejo's own secrets, made once by the account. The JWT secret is 32 random bytes in base64url,
# the form Forgejo reads.
as_fj /bin/sh -c '
  umask 022; d="$1/data/secrets"
  [ -s "$d/secret-key" ] || openssl rand -hex 32 > "$d/secret-key"
  [ -s "$d/internal-token" ] || openssl rand -hex 48 > "$d/internal-token"
  [ -s "$d/jwt-secret" ] || openssl rand 32 | base64 | tr "+/" "-_" | tr -d "=\n" > "$d/jwt-secret"
' sh "$HOME_DIR"

# 4. app.ini, written by the account, read-only in the container.
changed_ini=""
if ! as_fj /bin/sh -c '[ -f "$1" ] && [ ! -L "$1" ] && cmp -s - "$1"' sh "$HOME_DIR/app.ini" < "$OUT/app.ini"; then
  as_fj /bin/sh -c 'umask 022 && cat > "$1.new" && mv -f "$1.new" "$1"' sh "$HOME_DIR/app.ini" < "$OUT/app.ini"
  changed_ini=1
  echo "app.ini installed"
fi

# 5. The VM: the kit's Lima override (ports to the Mac on 127.0.0.1 only), the first start with the
# VM's size, then the launchd job, which runs the VM from then on.
as_fj env COLIMA_HOME="$HOME_DIR/.colima" "$KIT/kit/lima-override.sh"
if ! as_fj test -f "$HOME_DIR/.colima/$FJ_PROFILE/colima.yaml"; then
  echo "Making the VM $FJ_PROFILE: $FJ_CPU cores, $FJ_MEMORY GiB of memory, a $FJ_DISK GiB disk."
  as_fj "$COLIMA" start --profile "$FJ_PROFILE" --cpu "$FJ_CPU" --memory "$FJ_MEMORY" --disk "$FJ_DISK" --vm-type vz --mount-type virtiofs
  as_fj "$COLIMA" stop --profile "$FJ_PROFILE"
fi
if ! cmp -s "$OUT/$FJ_LABEL-colima.plist" "$PLIST"; then
  install -m 644 -o root -g wheel "$OUT/$FJ_LABEL-colima.plist" "$PLIST"
  launchctl bootout "system/$FJ_LABEL-colima" 2>/dev/null || true
  echo "installed $PLIST"
fi
launchctl print "system/$FJ_LABEL-colima" >/dev/null 2>&1 || launchctl bootstrap system "$PLIST"
for _ in $(seq 1 60); do as_fj "$DOCKER" info >/dev/null 2>&1 && break; sleep 5; done
as_fj "$DOCKER" info >/dev/null 2>&1 || fail "the VM's Docker didn't answer within 5 minutes: see $HOME_DIR/logs/colima.log"

# 6. The container. A new image or a changed app.ini starts a new one; the data stays in home/data.
running="$(as_fj "$DOCKER" inspect -f '{{.Config.Image}}' forgejo 2>/dev/null || true)"
if [ "$running" != "$FJ_IMAGE" ] || [ -n "$changed_ini" ]; then
  as_fj "$DOCKER" rm -f forgejo >/dev/null 2>&1 || true
  as_fj "$DOCKER" run -d --name forgejo --restart unless-stopped \
    -p "127.0.0.1:$FJ_PORT:3000" \
    -v "$HOME_DIR/data:/data" -v "$HOME_DIR/app.ini:/data/gitea/conf/app.ini:ro" \
    "$FJ_IMAGE" >/dev/null
  echo "started Forgejo from $FJ_IMAGE"
fi
for _ in $(seq 1 60); do [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$FJ_PORT/api/healthz")" = 200 ] && break; sleep 2; done
fj() { as_fj "$DOCKER" exec -i -u git forgejo forgejo --config /data/gitea/conf/app.ini "$@"; }

# 7. The Google sign-in source: OpenID Connect, with the hd claim required to be the domain. The
# secret goes on standard input, and the container's own shell puts it in the command.
id="$(fj admin auth list 2>/dev/null | awk '$2 == "google" { print $1 }')"
oauth=(--name google --provider openidConnect --key "$FJ_CLIENT_ID"
  --auto-discover-url https://accounts.google.com/.well-known/openid-configuration
  --scopes openid --scopes email --scopes profile
  --required-claim-name hd --required-claim-value "$FJ_DOMAIN" --skip-local-2fa)
if [ -z "$id" ]; then
  as_fj "$DOCKER" exec -i -u git forgejo sh -c 'IFS= read -r s; exec forgejo --config /data/gitea/conf/app.ini admin auth add-oauth --secret "$s" "$@"' sh "${oauth[@]}" < "$SECRET"
  echo "added the Google sign-in source, for $FJ_DOMAIN only"
else
  as_fj "$DOCKER" exec -i -u git forgejo sh -c 'IFS= read -r s; id="$1"; shift; exec forgejo --config /data/gitea/conf/app.ini admin auth update-oauth --id "$id" --secret "$s" "$@"' sh "$id" "${oauth[@]}" < "$SECRET"
  echo "updated the Google sign-in source, for $FJ_DOMAIN only"
fi

# 8. The admins, before their first sign-in: each one's Google account links to it by address
# (app.ini ACCOUNT_LINKING). The password is random, long, never shown, and can't sign in anyway.
have="$(fj admin user list --admin 2>/dev/null | awk 'NR > 1 { print tolower($3) }')"
for email in $FJ_ADMINS; do
  grep -qx "$email" <<<"$have" && continue
  fj admin user create --username "${email%@*}" --email "$email" --admin --random-password --random-password-length 64 --must-change-password=false >/dev/null
  echo "made the admin ${email%@*}"
done

# 9. The check.
bash "$HERE/check.sh" "$FJ_PORT"
echo "Forgejo answers on 127.0.0.1:$FJ_PORT. People open $FJ_URL: point the Tailscale Service for $FJ_HOST at that port."
echo "Bot users made from the CLI take addresses at $FJ_BOT_DOMAIN, which app.ini's allowlist takes."
