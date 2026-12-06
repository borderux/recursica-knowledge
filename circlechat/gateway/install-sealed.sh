#!/bin/bash
# Installs a sealed stack's model gateway on the control Mac, under its own hidden account, in its own
# Colima VM, with every file of it in its own folder. The owner's account can read none of the
# gateway's traffic, keys or logs. Run it from the owner's account, from root's kit checkout, with
# the sealed stack's site.json (site.sealed true, site.tenant and site.gateway_local_port):
#
#   sudo SITE=/path/to/site.json circlechat/gateway/install-sealed.sh
#
# The names come from site.tenant (kit/render.mjs sealedGateway). For the tenant acme:
#   - the hidden account _gateway_acme, whose home is /opt/gateway-acme/home;
#   - /opt/gateway-acme and its bin/, root:wheel 755, with a root-owned copy of the kit's
#     colima-service.sh, and images.lock, root's alone: the images' digests;
#   - /opt/gateway-acme/home, the account's own, mode 700: the VM, and
#       litellm.yaml, gateway.json and model-keys.env (empty: a sealed stack has no cloud key)
#       app/            the router's code
#       state/          the router's keys: the GW_STATE a caller passes to rc-sync.sh and
#                       rc-service.sh, which write the agents' and programs' gateway keys there
#       logs/gateway/   the spend log, count and timing fields only
#       logs/colima.log the VM's log
#   - the VM's launchd job, io.recursica.gateway-acme-colima, and the VM gateway-acme itself;
#   - LiteLLM (cc-litellm-acme) and the router (cc-gateway-acme), from images pinned by digest. The
#     router's agents' port is on 127.0.0.1:<site.gateway_local_port> only. No port on Tailscale: a
#     sealed stack runs no port jobs on other computers.
# Then it runs check.sh and prints its pass or fail.
#
# The images come from their registries at the first install, so the first install needs the
# network. The running gateway needs none: the router has no packages to install
# (gateway/package.json lists none) and starts with node router.mjs alone, and LiteLLM reads its
# model price list from the image, not from the internet.
#
# The account writes inside its own home, never root: a link in a folder another account owns could
# lead root's write to one of root's own files. Root hands each file to the account on standard
# input. A changed file or image starts the containers again; nothing else does.
set -euo pipefail
umask 022

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$HERE/.." && pwd)"
fail() { echo "gateway/install-sealed.sh: $1" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail "a sealed stack's gateway installs on a Mac only"
[ "$(id -u)" = 0 ] || fail "run it with sudo"
# The cluster's owner: the account /etc/agent-cluster.conf names, never the account that ran sudo,
# so any admin may run this (kit/cluster-owner.sh).
# shellcheck source=circlechat/kit/cluster-owner.sh
. "$KIT/kit/cluster-owner.sh"
cluster_owner gateway/install-sealed.sh
SITE="${SITE:-}"
[ -n "$SITE" ] && [ -f "$SITE" ] || fail "set SITE to the sealed stack's site.json, such as sudo SITE=/path/site.json $0"
# A Node only root can change: root runs the render with it.
NODE="${GATEWAY_NODE:-$(command -v node || true)}"
[ -n "$NODE" ] && [ -x "$NODE" ] || fail "no node: set GATEWAY_NODE to a Node only root can change"
NODE="$(cd "$(dirname "$NODE")" && pwd -P)/$(basename "$NODE")"
read -r node_owner node_mode <<<"$(stat -f '%Su %Lp' "$NODE")"
[ "$node_owner" = root ] && [ $((8#$node_mode & 8#022)) = 0 ] || fail "$NODE must be owned by root and writable by root alone"
# A stack that is not sealed stops here, before anything changes or runs from the kit.
sealed="$("$NODE" -e '
  try { process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))?.site?.sealed === true ? "yes" : "no"); }
  catch { process.stdout.write("unreadable"); }
' "$SITE")"
[ "$sealed" != unreadable ] || fail "$SITE is not valid JSON"
[ "$sealed" = yes ] || fail "$SITE is not a sealed stack's site.json (site.sealed is not true). This script installs only a sealed stack's gateway; setup-host.sh runs every other stack's"
OWNER_HOME="$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{ print $2 }')"
[ -d "$OWNER_HOME" ] || fail "no home folder for $OWNER"
# Root runs the kit's render from here: a checkout only the owner may change, or root's own copy of the
# kit, which only root may change (kit/check-kit.sh).
bash "$KIT/kit/check-kit.sh" "$KIT" "$OWNER" "$OWNER_HOME" || exit 1
# shellcheck source=circlechat/kit/stack-paths.sh
. "$KIT/kit/stack-paths.sh"
# The cluster's own site.json: a sealed stack's computers are checked against it, as setup-host.sh does.
CLUSTER_SITE="$(stack_dir "$OWNER_HOME")/site.json"

# The render: the site check, and a stack that is not sealed stops here, before anything changes.
OUT="$(mktemp -d /var/tmp/gateway-install.XXXXXX)"
trap 'rm -rf "$OUT"' EXIT
CLUSTER_SITE="$CLUSTER_SITE" "$NODE" "$HERE/sealed.mjs" --site "$SITE" --out "$OUT" || exit 1
# A render that wrote nothing, or no launchd job, stops here: the checks below would pass over an
# empty folder, and nothing would install.
[ -n "$(ls -A "$OUT")" ] || fail "sealed.mjs wrote nothing into $OUT and exited without an error, so nothing was installed. Run it again by hand with the same --site to see why."
compgen -G "$OUT/*.plist" >/dev/null || fail "sealed.mjs wrote no launchd job into $OUT, so nothing was installed."
if grep -l -E '@[A-Z_]+@' "$OUT"/* >/dev/null; then fail "a rendered file still holds a token"; fi
for f in "$OUT"/*.plist; do plutil -lint -s "$f" || fail "$(basename "$f") is not a valid plist"; done
for f in litellm.yaml gateway.json; do "$NODE" -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$OUT/$f" || fail "$f is not valid JSON"; done

# The names and values (sealed.mjs values). Each line is read as text and checked, never run.
GW_TENANT="" GW_SUFFIX="" GW_BASE="" GW_HOME="" GW_STATE="" GW_LOGS="" GW_APP="" GW_ACCOUNT="" GW_LABEL="" GW_PROFILE="" GW_PORT="" GW_CPU="" GW_MEMORY="" GW_DISK="" GW_LITELLM_IMAGE="" GW_NODE_IMAGE=""
while IFS= read -r l; do
  [[ "$l" =~ ^(GW_[A-Z_]+)=([A-Za-z0-9._/:@+-]*)$ ]] || fail "gateway.env has a line it shouldn't: $l"
  case "${BASH_REMATCH[1]}" in
    GW_TENANT | GW_SUFFIX | GW_BASE | GW_HOME | GW_STATE | GW_LOGS | GW_APP | GW_ACCOUNT | GW_LABEL | GW_PROFILE | GW_PORT | GW_CPU | GW_MEMORY | GW_DISK | GW_LITELLM_IMAGE | GW_NODE_IMAGE) ;;
    *) fail "gateway.env names ${BASH_REMATCH[1]}, which this script doesn't take" ;;
  esac
  printf -v "${BASH_REMATCH[1]}" '%s' "${BASH_REMATCH[2]}"
done < "$OUT/gateway.env"
for v in GW_TENANT GW_SUFFIX GW_BASE GW_HOME GW_STATE GW_LOGS GW_APP GW_ACCOUNT GW_LABEL GW_PROFILE GW_PORT GW_CPU GW_MEMORY GW_DISK GW_LITELLM_IMAGE GW_NODE_IMAGE; do [ -n "${!v}" ] || fail "gateway.env has no $v"; done
[[ "$GW_PORT" =~ ^[0-9]{4,5}$ ]] || fail "gateway.env's GW_PORT is not a port"
[[ "$GW_BASE" == /opt/gateway-* ]] && [ "$GW_HOME" = "$GW_BASE/home" ] || fail "gateway.env's folders are not the gateway's"
# Root's own Colima, Lima and Docker's command, pinned releases checked against kit/root-tools.mjs
# (kit/root-tools.sh). Homebrew's belong to the account that installed Homebrew, which could change
# them. An archive whose SHA-256 differs from the pin installs nothing.
bash "$KIT/kit/root-tools.sh" "$NODE" || fail "root's Colima, Lima and Docker's command are not installed (the lines above say why)"
COLIMA=/opt/recursica-tools/bin/colima DOCKER=/opt/recursica-tools/bin/docker
[ -x "$COLIMA" ] && [ -x "$DOCKER" ] && [ -x /opt/recursica-tools/lima/bin/limactl ] || fail "root's Colima, Lima and Docker's command must be in /opt/recursica-tools"
SOCK="$GW_HOME/.colima/$GW_PROFILE/docker.sock"
PLIST="/Library/LaunchDaemons/$GW_LABEL-colima.plist"
LOCK="$GW_BASE/images.lock"
LITELLM="cc-litellm$GW_SUFFIX" ROUTER="cc-gateway$GW_SUFFIX" NET="gateway-models$GW_SUFFIX"

# 1. The account. A hidden account with no shell and no password, its home the folder's home.
if ! id -u "$GW_ACCOUNT" >/dev/null 2>&1; then
  uid=""
  for n in $(seq 401 499); do
    if [ -z "$(dscl . -search /Users UniqueID "$n")" ] && [ -z "$(dscl . -search /Groups PrimaryGroupID "$n")" ]; then uid=$n; break; fi
  done
  [ -n "$uid" ] || fail "no free id from 401 to 499 for $GW_ACCOUNT"
  dscl . -create "/Groups/$GW_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Groups/$GW_ACCOUNT" RealName "Model gateway $GW_TENANT"
  dscl . -create "/Users/$GW_ACCOUNT"
  dscl . -create "/Users/$GW_ACCOUNT" UniqueID "$uid"
  dscl . -create "/Users/$GW_ACCOUNT" PrimaryGroupID "$uid"
  dscl . -create "/Users/$GW_ACCOUNT" UserShell /usr/bin/false
  dscl . -create "/Users/$GW_ACCOUNT" NFSHomeDirectory "$GW_HOME"
  dscl . -create "/Users/$GW_ACCOUNT" RealName "Model gateway $GW_TENANT"
  dscl . -create "/Users/$GW_ACCOUNT" IsHidden 1
  dscl . -create "/Users/$GW_ACCOUNT" Password '*'
  echo "made the account $GW_ACCOUNT"
fi
as_gw() { /usr/bin/sudo -u "$GW_ACCOUNT" -H /usr/bin/env HOME="$GW_HOME" PATH=/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin:/usr/bin:/bin:/usr/sbin:/sbin DOCKER_HOST="unix://$SOCK" "$@"; }

# 2. The folders. Inside the home folder, the files the containers read are 644 and the folders 755:
# a container's own user need not be the account inside the VM's shared folder. The home folder's
# 700 keeps every other account on the Mac out, the owner's included. The keys are 600.
install -d -m 755 -o root -g wheel "$GW_BASE" "$GW_BASE/bin"
[ -d "$GW_HOME" ] && [ ! -L "$GW_HOME" ] || install -d -m 700 -o "$GW_ACCOUNT" -g "$GW_ACCOUNT" "$GW_HOME"
[ "$(stat -f %Su:%Lp "$GW_HOME")" = "$GW_ACCOUNT:700" ] || fail "$GW_HOME must be $GW_ACCOUNT's own, mode 700"
as_gw /bin/sh -c 'umask 022 && mkdir -p "$1" "$2" "$3/gateway"' sh "$GW_APP" "$GW_STATE" "$GW_LOGS"
install -m 755 -o root -g wheel "$KIT/kit/colima-service.sh" "$GW_BASE/bin/colima-service.sh"
[ -f "$LOCK" ] && [ ! -L "$LOCK" ] || install -m 600 -o root -g wheel /dev/null "$LOCK"

# 3. The keys, made once by the account: LiteLLM's master key, which only the router uses, and the
# key of a RecursicaChat 2.0 server's gateway listener, for each task's Model use setting
# (gateway/rc-tasks.mjs). The secrets file is empty: a sealed stack has no cloud key.
as_gw /bin/sh -c '
  umask 077; s="$1"; h="$2"
  [ -s "$s/litellm-master.key" ] || echo "sk-$(openssl rand -hex 24)" > "$s/litellm-master.key"
  [ -s "$s/rc-tasks.key" ] || echo "rct_$(openssl rand -hex 24)" > "$s/rc-tasks.key"
  [ -f "$h/model-keys.env" ] || : > "$h/model-keys.env"
' sh "$GW_STATE" "$GW_HOME"

# 4. The files, written by the account. A changed file starts the containers again (step 7).
changed=""
put() { # put <source> <path in the home folder>
  if ! as_gw /bin/sh -c '[ -f "$1" ] && [ ! -L "$1" ] && cmp -s - "$1"' sh "$GW_HOME/$2" < "$1"; then
    as_gw /bin/sh -c 'umask 022 && cat > "$1.new" && mv -f "$1.new" "$1"' sh "$GW_HOME/$2" < "$1"
    changed=1
    echo "installed $2"
  fi
}
put "$OUT/litellm.yaml" litellm.yaml
put "$OUT/gateway.json" gateway.json
put "$HERE/start-litellm.py" app/start-litellm.py
put "$HERE/package.json" app/package.json
for f in "$HERE"/*.mjs; do
  case "$f" in *.test.mjs | */sealed.mjs) continue ;; esac
  put "$f" "app/$(basename "$f")"
done

# 5. The VM: the kit's Lima override (ports to the Mac on 127.0.0.1 only), the first start with the
# VM's size, then the launchd job, which runs the VM from then on.
as_gw env COLIMA_HOME="$GW_HOME/.colima" "$KIT/kit/lima-override.sh"
if ! as_gw test -f "$GW_HOME/.colima/$GW_PROFILE/colima.yaml"; then
  echo "Making the VM $GW_PROFILE: $GW_CPU cores, $GW_MEMORY GiB of memory, a $GW_DISK GiB disk."
  as_gw "$COLIMA" start --profile "$GW_PROFILE" --cpu "$GW_CPU" --memory "$GW_MEMORY" --disk "$GW_DISK" --vm-type vz --mount-type virtiofs
  as_gw "$COLIMA" stop --profile "$GW_PROFILE"
fi
if ! cmp -s "$OUT/$GW_LABEL-colima.plist" "$PLIST"; then
  install -m 644 -o root -g wheel "$OUT/$GW_LABEL-colima.plist" "$PLIST"
  launchctl bootout "system/$GW_LABEL-colima" 2>/dev/null || true
  echo "installed $PLIST"
fi
launchctl print "system/$GW_LABEL-colima" >/dev/null 2>&1 || launchctl bootstrap system "$PLIST"
for _ in $(seq 1 60); do as_gw "$DOCKER" info >/dev/null 2>&1 && break; sleep 5; done
as_gw "$DOCKER" info >/dev/null 2>&1 || fail "the VM's Docker didn't answer within 5 minutes: see $GW_LOGS/colima.log"

# 6. The images, pinned by digest as the kit's pin_image does: the first install pulls each tag and
# records its digest in images.lock, and every later install uses the recorded digest.
pin() { # pin <tag>: prints <name>@sha256:<digest>
  local ref
  ref="$(awk -v t="$1" '$1 == t { print $2; exit }' "$LOCK")"
  if [ -z "$ref" ]; then
    as_gw "$DOCKER" pull -q "$1" >/dev/null
    ref="$(as_gw "$DOCKER" image inspect -f '{{index .RepoDigests 0}}' "$1")"
    [[ "$ref" =~ ^[a-z0-9./:-]+@sha256:[0-9a-f]{64}$ ]] || fail "no digest for $1"
    printf '%s %s %s\n' "$1" "$ref" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOCK"
    echo "pinned $1 to $ref" >&2
  fi
  printf '%s' "$ref"
}
LITELLM_IMAGE="$(pin "$GW_LITELLM_IMAGE")"
NODE_IMAGE="$(pin "$GW_NODE_IMAGE")"

# 7. The containers, on a network of their own in the gateway's VM. A changed file or image starts
# both again; the keys and the spend log stay in the home folder.
as_gw "$DOCKER" network inspect "$NET" >/dev/null 2>&1 || as_gw "$DOCKER" network create "$NET" >/dev/null
image_of() { as_gw "$DOCKER" inspect -f '{{.Config.Image}}' "$1" 2>/dev/null || true; }
if [ -n "$changed" ] || [ "$(image_of "$LITELLM")" != "$LITELLM_IMAGE" ] || [ "$(image_of "$ROUTER")" != "$NODE_IMAGE" ]; then
  as_gw "$DOCKER" rm -f "$ROUTER" "$LITELLM" >/dev/null 2>&1 || true
  # LiteLLM: the cluster's models, at host.docker.internal, the Mac's Ollama, as the kit's gateway
  # reaches it. LITELLM_LOCAL_MODEL_COST_MAP keeps its model price list to the image's own copy, so
  # its start reaches nothing on the internet. It publishes no port.
  as_gw "$DOCKER" run -d --name "$LITELLM" --restart unless-stopped --network "$NET" \
    --add-host host.docker.internal:host-gateway -e LITELLM_LOCAL_MODEL_COST_MAP=True \
    -v "$GW_HOME/litellm.yaml:/app/config.yaml:ro" -v "$GW_APP/start-litellm.py:/kit/start-litellm.py:ro" \
    -v "$GW_HOME/model-keys.env:/run/secrets/model-keys.env:ro" -v "$GW_STATE/litellm-master.key:/run/secrets/litellm-master.key:ro" \
    --entrypoint python "$LITELLM_IMAGE" \
    /kit/start-litellm.py /app/config.yaml /run/secrets/model-keys.env /run/secrets/litellm-master.key --port 4000 >/dev/null
  # The router: node router.mjs alone, with no package to install. The agents' port on the Mac's
  # 127.0.0.1 only; the port for port jobs (4001) is published nowhere.
  as_gw "$DOCKER" run -d --name "$ROUTER" --restart unless-stopped --network "$NET" \
    -p "127.0.0.1:$GW_PORT:4000" \
    -v "$GW_APP:/app:ro" -v "$GW_HOME/gateway.json:/etc/gateway/gateway.json:ro" \
    -v "$GW_STATE:/state" -v "$GW_LOGS/gateway:/logs" -w /app \
    -e LITELLM_URL="http://$LITELLM:4000" \
    --add-host host.docker.internal:host-gateway \
    "$NODE_IMAGE" node router.mjs >/dev/null
  echo "started $LITELLM and $ROUTER"
fi

# 8. The check.
CHECK_NODE="$NODE" bash "$HERE/check.sh" "$GW_PORT" "$GW_HOME" "$OWNER"
echo "The gateway of the sealed stack $GW_TENANT answers on 127.0.0.1:$GW_PORT. Its state folder, the GW_STATE for rc-sync.sh and rc-service.sh, is $GW_STATE."
