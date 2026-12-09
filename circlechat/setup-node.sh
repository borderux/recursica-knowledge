#!/bin/bash
# Set up the services one machine in site.json runs (a Kev-engine, a model server, ...), as
# start-at-boot services: systemd on Linux, launchd on macOS. Run it on that machine. Safe to rerun.
#
#   SITE=/path/to/site.json ./circlechat/setup-node.sh <node name>
#
# On a Mac, a person runs it as root instead, from any admin's account, with one password:
#   sudo /opt/recursica-kit/current/circlechat/setup-node.sh <node name>
# The owner's account need not be an admin: the owner's steps run as the cluster's owner, and each
# service runs as the owner, from the owner's checkout, as before (kit/setup-as.sh).
#
# Secrets a service needs (its "secret_env" names, e.g. KEV_API_KEY) are read from
# ~/.recursica-node.env on this machine, never from site.json or the repository.
#
# A Kev engine never stops on its own. When a running engine's unit would change, such as a new
# command or a changed secrets file, the setup leaves the engine running with the old unit and prints
# the command that applies the change. To restart the engine with the change, run the setup with
# KIT_RESTART_KEV=1, when the engine is idle:
#
#   KIT_RESTART_KEV=1 ./circlechat/setup-node.sh <node name>
#
# The update job runs the setup with KIT_HOLD_NETWORK=1, which ignores KIT_RESTART_KEV, so the job
# never restarts a Kev engine. A Kev engine with no unit yet, or one that doesn't run, installs and
# starts as any other service.
#
# A Kev engine runs from a copy of the Kev code that root owns, at the commit in the engine's kev
# block, in /opt/recursica-kev/<commit>, never from a person's checkout (kit/kev-engine.sh). The
# engine runs the copy's own Python, with HF_HUB_OFFLINE=1. Before the engine's unit is installed:
#   - a missing or changed copy is built: git clone, the commit checked out, uv sync --frozen from
#     the repo's uv.lock, then root takes the copy. A good copy is left alone.
#   - each model file in the kev block's weights is checked against its SHA-256 in the Hugging Face
#     cache of the account that runs the engine. Missing files are downloaded first.
#   - each model resolves from the cache with HF_HUB_OFFLINE=1.
# A wrong or missing file refuses the engine: one line per file, the engine's unit stays as it
# was, and the setup exits nonzero after the other services. The update job's run builds and
# downloads nothing: the run prints "Held for a person: ..." with the command to run by hand. The
# same check runs alone, and changes nothing:
#
#   node ./circlechat/kit/kev-engine.mjs check "$SITE" <node name>
set -euo pipefail
NODE="${1:?usage: setup-node.sh <node name from site.json>}"
# Started by root on a Mac, the system's folders only, before the first command: sudo keeps the
# admin's PATH, which can hold folders the owner can change, such as Homebrew's (kit/setup-as.sh).
[ "$(/usr/bin/id -u)" != 0 ] || [ "$(/usr/bin/uname -s)" != Darwin ] || export PATH=/usr/bin:/bin:/usr/sbin:/sbin
HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/kit/lib.sh"
# shellcheck source=circlechat/kit/kev-engine.sh
. "$HERE/kit/kev-engine.sh"
# Who runs each step: the owner, or, on a Mac, root, with the owner's steps as the owner
# (kit/setup-as.sh). Sets OWNER, OWNER_HOME and KIT_CHECKOUT, the owner's kit checkout.
setup_as setup-node.sh "$HERE/.." "$@"
# The owner's services run from the owner's checkout.
OWNER_HERE="$KIT_CHECKOUT/circlechat"
# The stack's site.json: ~/recursica-stack/site.json, or ~/circlechat/site.json on a computer that
# keeps CircleChat 1.x's folder name (kit/stack-paths.sh). With TENANT=<name>, the stack's own
# site.json and secrets file: ~/tenants/<name>/stack/site.json and ~/tenants/<name>/node.env, both
# inside the client's encrypted disk image on a Mac. A job runner then serves that stack alone,
# with its job folder and logs inside the image too.
if [ -n "${TENANT:-}" ]; then
  SECRETS="${SECRETS:-$OWNER_HOME/tenants/$TENANT/node.env}"
  export UNIT_LOG_DIR="$OWNER_HOME/tenants/$TENANT/logs"
fi
DEFAULT_SITE="$(stack_site_file "$(stack_dir "$OWNER_HOME" "${TENANT:-}")")"
SITE="${SITE:-$DEFAULT_SITE}"
SECRETS="${SECRETS:-$OWNER_HOME/.recursica-node.env}"
[ -f "$SITE" ] || { echo "No $SITE. Copy this deployment's site.json here (it holds no secrets)."; exit 1; }

# The render's folder is the owner's, since the render runs as the owner. Started by root, the list of
# refused Kev engines stays in a file of root's own.
OUT="$(as_owner mktemp -d)"; REFUSED="$OUT/kev-refused"
if [ -n "$KIT_ROOT_STARTED" ]; then REFUSED="$(mktemp)"; trap 'rm -rf "$OUT" "$REFUSED"' EXIT; else trap 'rm -rf "$OUT"' EXIT; fi
CLUSTER_SITE_FILE="$(cluster_site_file "$OWNER_HOME")"
if [ -n "${TENANT:-}" ] && [ -f "$CLUSTER_SITE_FILE" ]; then export CLUSTER_SITE="$CLUSTER_SITE_FILE"; fi
node "$HERE/kit/render.mjs" "$SITE" "$OUT" >/dev/null
SPEC="$OUT/services/$NODE.json"
load_env_file "$OUT/tenant.env"
[ -f "$SPEC" ] || { echo "No node \"$NODE\" in $SITE. A client or demo stack lists only the computers picked for the stack."; exit 1; }
# A client or demo stack's jobs run in the stack's own Docker VM on each computer, with the
# computer's limits.
if [ "${DOCKER_CONTEXT:-}" ]; then
  docker context inspect "$DOCKER_CONTEXT" >/dev/null 2>&1 || { echo "Docker context $DOCKER_CONTEXT does not exist on this computer. Create the stack's disk image and Docker VM here first (circlechat/README.md, \"Encrypted client stacks\")."; exit 1; }
  export DOCKER_CONTEXT
  limit() { node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).limits?.[process.argv[2]] ?? ""))' "$SPEC" "$1"; }
  check_vm_limits "$(limit cpus)" "$(limit memory_gb)" || exit 1
fi
DCTX="${DOCKER_CONTEXT:+DOCKER_CONTEXT=$DOCKER_CONTEXT }"

want_os="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).os)' "$SPEC")"
case "$want_os/$OS" in
  linux/Linux|macos/Darwin) ;;
  windows/*) echo "$NODE is a Windows node: run its services as Windows startup tasks or services; see circlechat/README.md."; exit 0 ;;
  *) echo "$NODE is listed as $want_os, but this machine is $OS."; exit 1 ;;
esac
# The setup restarts each service whose unit changes: a Kev engine with KIT_RESTART_KEV=1, Ollama,
# RustDesk, the jobs' filter and jobd. A live model run stops the setup here, before anything
# changes (kit/lib.sh live_runs_check). The check reads this computer's markers only. A run on
# another computer that uses this computer's Ollama or Kev engine needs a marker here too.
live_runs_check setup-node.sh

# A Kev engine: the service named kev-engine, or kev-engine-<name>.
is_kev() { case "$1" in kev-engine|kev-engine-*) return 0 ;; esac; return 1; }
# Whether a person asked for the Kev engine's restart: KIT_RESTART_KEV=1, never in the update job's
# run (KIT_HOLD_NETWORK=1).
kev_restart() { [ "${KIT_RESTART_KEV:-}" = 1 ] && [ "${KIT_HOLD_NETWORK:-}" != 1 ]; }
# After install_unit for a Kev engine: a held change prints one line with the command that applies
# the change, and is recorded in ~/.recursica-kit/held-restarts/<service>. The hourly update job
# reads the record and posts once in the cluster's channel (cluster/held-restarts.mjs). An engine
# with no held change removes the record. A client or demo stack's run, with TENANT, writes no
# record: the update job runs the setup for the cluster's own stack only.
#   kev_held <service name> <the settings file the engine reads, or empty>
kev_held() {
  local dir="${HELD_RESTARTS_DIR:-$OWNER_HOME/.recursica-kit/held-restarts}" what="" part apply
  if [ -z "$UNIT_HELD" ]; then
    [ -n "${TENANT:-}" ] || as_owner rm -f "$dir/$1"
    return 0
  fi
  for part in ${UNIT_HELD//,/ }; do
    case "$part" in
      command) part="the command" ;;
      settings) part="the secrets file the engine reads, ${2:-$SECRETS}" ;;
      *) part="the unit's other lines" ;;
    esac
    what="$what${what:+; }$part"
  done
  apply="KIT_RESTART_KEV=1 ${TENANT:+TENANT=$TENANT }"
  [ "$SITE" = "$DEFAULT_SITE" ] || apply="${apply}SITE=$SITE "
  apply="$(setup_command "$apply" setup-node.sh "$NODE")"
  echo "Held for a person: $1 runs, and the unit of $1 would change ($what). setup-node.sh never stops a Kev engine on its own, so $1 keeps running with the old unit. To restart $1 with the change, when the engine is idle, run: $apply"
  [ -n "${TENANT:-}" ] && return 0
  as_owner mkdir -p "$dir" && printf 'want=%s\nwhat=%s\n' "$UNIT_HELD_WANT" "$UNIT_HELD" | owner_write "$dir/$1"
}

# One line per service: name<TAB>dir<TAB>command-with-env. A Kev engine's folder and command come
# from the engine's kev block (kit/kev-engine.mjs engineUnit).
node --input-type=module -e '
  import fs from "node:fs";
  const { isKevEngine, engineUnit } = await import(process.argv[3]);
  const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const v of s.services) {
    const u = isKevEngine(v.name) ? engineUnit(v, { home: process.env.HOME, root: process.env.KEV_CODE_ROOT || undefined }) : v;
    const env = Object.entries(u.env ?? {}).map(([k, x]) => `${k}=${JSON.stringify(String(x))}`).join(" ");
    const secrets = (v.secret_env ?? []).length ? `set -a; . "${process.argv[2]}"; set +a; ` : "";
    console.log([v.name, u.dir, `${secrets}${env ? env + " " : ""}${u.command}`].join("\t"));
  }' "$SPEC" "$SECRETS" "$HERE/kit/kev-engine.mjs" | while IFS=$'\t' read -r name dir cmd; do
  # A Kev engine installs only from a good copy of the Kev code, with checked model files. A refused
  # engine is listed in $OUT/kev-refused, and the setup exits nonzero after the other services.
  if is_kev "$name"; then
    kev_engine "$name" </dev/null || { [ $? = 2 ] || echo "$name" >> "$REFUSED"; continue; }
  fi
  [ -d "$dir" ] || { echo "$name: $dir does not exist on this machine; install it first."; continue; }
  # A service that reads the secrets file restarts when the file changes.
  settings=""; case "$cmd" in *"$SECRETS"*) settings="$SECRETS" ;; esac
  hold=""; is_kev "$name" && ! kev_restart && hold=1
  UNIT_HOLD="$hold" UNIT_SETTINGS="$settings" install_unit "$name" "$cmd" "$dir" "$OWNER"
  if is_kev "$name"; then kev_held "$name" "$settings"; fi
done
# The kit's Ollama server on a Linux helper, when the node has an `ollama` block (kit/setup-ollama.sh).
if node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).ollama ? 0 : 1)' "$SPEC"; then
  bash "$HERE/kit/setup-ollama.sh" "$SPEC"
fi
# The cluster's RustDesk server, when the node has a `rustdesk` block (rustdesk/setup-rustdesk.sh).
if node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).rustdesk ? 0 : 1)' "$SPEC"; then
  SECRETS="$SECRETS" bash "$HERE/rustdesk/setup-rustdesk.sh" "$SPEC" "$OUT/tenant.env"
fi
# A job runner, when the node has a `jobs` block: builds the porter job image and runs jobd, which
# starts each job in a container capped at jobs.memory_gb. Its secrets (JOBD_TOKEN,
# PORTER_GIT_NAME, PORTER_GIT_EMAIL, PORTER_HOOK_URL, PORTER_HOOK_SECRET) come from $SECRETS.
# JOBD_TOKEN must match the one in the control machine's .env. A job holds no cloud key: the job
# sends its model requests to the control computer's gateway, with the gateway key for its task.
JOBS="$(node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(s.jobs?JSON.stringify(s.jobs):"")' "$SPEC")"
if [ -n "$JOBS" ]; then
  jget() { node -e 'process.stdout.write(String(JSON.parse(process.argv[1])[process.argv[2]] ?? ""))' "$JOBS" "$1"; }
  [ -f "$SECRETS" ] && grep -q '^JOBD_TOKEN=.' "$SECRETS" || { echo "$NODE runs jobs: put JOBD_TOKEN (from the control machine's .env) and the job secrets in $SECRETS first."; exit 1; }
  if grep -qE '^(ANTHROPIC_API_KEY|OPENAI_API_KEY|XAI_API_KEY)=.' "$SECRETS"; then
    echo "$SECRETS holds a cloud key. Port jobs reach cloud models only through the gateway: remove the key from $SECRETS, then rerun."; exit 1
  fi
  GATEWAY_URL="$(jget gateway_url)"
  check_vm_size "$(jget slots)" "$(jget memory_gb)"
  ROOT="$(cd "$HERE/.." && pwd)"
  docker build -q -t recursica/porter-job -f "$HERE/jobd/porter-job/Dockerfile" "$ROOT"
  load_env_file "$OUT/porter.env" || true
  # The port jobs' outgoing filter: a closed network whose only exit is the filter, with the
  # stack's allowlist. A refused site gets a Slack alert; permanent access goes in site.json.
  JOBS_NET_ARGS=""
  if grep -q '^EGRESS=on' "$OUT/tenant.env"; then
    JNET="jobs-egress$SUFFIX"
    docker network inspect "$JNET" >/dev/null 2>&1 || docker network create --internal "$JNET" >/dev/null
    EGRESS_IMAGE="$(egress_image)"
    # The rendered files in $OUT go away when this script ends, so the filter gets a copy.
    [ -n "${TENANT:-}" ] && JBASE="$OWNER_HOME/tenants/$TENANT/jobs-egress" || JBASE="$OWNER_HOME/.recursica-jobs-egress"
    as_owner mkdir -p "$JBASE/conf" "$JBASE/logs" && as_owner chmod 777 "$JBASE/logs"
    as_owner cp "$OUT/egress/"* "$JBASE/conf/"
    docker rm -f "cc-jobs-egress$SUFFIX" >/dev/null 2>&1 || true
    docker run -d --name "cc-jobs-egress$SUFFIX" --restart unless-stopped --add-host host.docker.internal:host-gateway \
      -v "$JBASE/conf":/etc/egress:ro -v "$JBASE/logs":/var/log/egress "$EGRESS_IMAGE" >/dev/null
    docker network connect --alias egress "$JNET" "cc-jobs-egress$SUFFIX"
    # The stack's own filter on this computer, from setup-host.sh, moves to the same image.
    refresh_egress "$EGRESS_IMAGE"
    JOBS_NET_ARGS="JOBD_NETWORK=$JNET JOBD_PROXY=http://egress:3128 "
    # On the control computer, the jobs reach the gateway on the job network.
    if [ "$GATEWAY_URL" = http://cc-gateway:4000 ]; then
      docker network connect --alias cc-gateway "$JNET" "cc-gateway$SUFFIX" 2>/dev/null \
        || docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' "$JNET" | grep -w "cc-gateway$SUFFIX" >/dev/null \
        || { echo "Start the gateway first: run setup-host.sh on this computer, then rerun setup-node.sh."; exit 1; }
    fi
  fi
  # One job runner per stack: its own unit, port, job folder, secrets and Docker VM.
  if [ -n "${TENANT:-}" ]; then JOBS_DIR="$OWNER_HOME/tenants/$TENANT/jobs"; else JOBS_DIR="$OWNER_HOME/.recursica-jobs"; fi
  # jobd listens on loopback and this computer's Tailscale addresses, never on the office network.
  JOBD_HOST="127.0.0.1"
  for v in 4 6; do
    a="$( { tailscale ip -$v 2>/dev/null || tailscale.exe ip -$v 2>/dev/null || true; } | head -1 | tr -d '\r')"
    [ -n "$a" ] && JOBD_HOST="$JOBD_HOST,$a"
  done
  [ "$JOBD_HOST" != 127.0.0.1 ] || echo "No Tailscale address found: the job runner listens on 127.0.0.1 only, so other computers cannot reach the job runner."
  # jobd restarts when the secrets file or the kit's version changes.
  UNIT_SETTINGS="$SECRETS $KIT_CHECKOUT/package.json" install_unit "jobd$SUFFIX" "set -a; . \"$SECRETS\"; set +a; ${DCTX}${JOBS_NET_ARGS}JOBD_HOST=$JOBD_HOST JOBD_PORT=$(jget port) JOBD_SLOTS=$(jget slots) JOBD_MEMORY_GB=$(jget memory_gb) JOBD_CPUS=$(jget cpus) JOBD_NODE_NAME=$NODE JOBD_GATEWAY_URL=$GATEWAY_URL JOBD_GITHUB_TOKEN_URL=$(jget github_token_url) JOBD_ALLOWED_REPOS=${JOBD_ALLOWED_REPOS:-} JOBD_DIR=$JOBS_DIR node $OWNER_HERE/jobd/jobd.mjs" "$OWNER_HOME" "$OWNER"
fi
setup_applied setup-node.sh
if [ -s "$REFUSED" ]; then
  echo "Refused: $(tr '\n' ' ' < "$REFUSED")on $NODE. The lines above say why. The other services are installed."
  exit 1
fi
echo "$NODE: services installed. Check reachability from the control machine with the addresses in site.json."
