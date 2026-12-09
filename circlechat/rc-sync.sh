#!/usr/bin/env bash
# Keep each agent on the stack's RecursicaChat 2.0 server in step with the kit and site.json: the
# instructions, the model, autonomy, the sandbox, the monthly budget and the starters an empty chat
# shows (kit/rc-sync.mjs). Safe to
# rerun. setup-host.sh runs the script once, as the owner, and installs the hourly job, which runs
# the script as root.
# Usage: rc-sync.sh [--check]     --check reports what would change, and changes nothing
#
# The settings come from site.json's recursicachat block (circlechat/README.md, "Agents on
# RecursicaChat 2.0"). Without the block, the script does nothing.
#
# Everything on the server goes through the server's root-only CLI (kit/rc-cli.sh). The sync signs in
# to nothing, so no account and no session is involved. For each agent:
#   1. The agent's model key: the agent's own gateway handle, rc-<handle>, never a 1.x agent's handle,
#      and the agent's own provider on the server, gw-<handle>. When the provider's stored key is the
#      key the gateway records for rc-<handle>, the step only refreshes the provider's address and
#      models. Otherwise the step issues a new key, checks the key on the gateway, and pipes the key
#      into the CLI (kit/rc-gateway-key.mjs, cli.ts set-provider). No argument, environment variable,
#      file, clipboard or output line ever holds the key.
#   2. The agent is managed (cli.ts manage): the server's API refuses changes to the five settings
#      from every session, and the web app shows them read-only.
#   3. The five settings, the name, the job and the starters, as JSON from kit/rc-sync.mjs, go into cli.ts
#      agent-set on stdin. The CLI sets only the settings that differ. A server whose agent-get prints
#      no "starters" is too old to keep them: the step leaves them out, with a note when the kit names
#      some, and sets the rest. A server whose agent-get prints no "name" is too old to take one: the
#      step leaves the name and the job out, with one warning when the kit names one, and sets the
#      rest. A server whose agent-get prints no "roleTitle" is too old to take a job: the step sets the
#      name with the job in brackets, such as "Claire (Research analyst)", as the chat would show it
#      over a message, with one warning, and sets the rest.
#   4. Skills, for each Hermes agent in a Docker sandbox: the agent keeps only the bundled skills its
#      kit settings name, in "skills" in agents/<folder>/runtime/recursicachat.json; with none named,
#      none (kit/rc-skills.mjs). Hermes's own hermes-agent and every skill that isn't bundled, such
#      as one the agent learned, stay. Only while the server is quiet (cluster/quiet.mjs): no turn
#      running and no one online. The engine sees the change at its next start; nothing restarts.
#   5. The knowledge MCP server, with a recursicachat caller in site.json's knowledge block: registered
#      on the server with the caller's key, and granted to the agents the caller lists
#      (kit/rc-knowledge.mjs). The check reads the server's database and changes nothing. Only when
#      something differs does the step sign in, as the caller's builder account, with a 10-minute
#      session from the CLI, and end the account's sessions after. The tools' rules are an admin's.
# Then a warning for each agent on the server whose model can use another agent's key.
#
# As root (the hourly job), the script runs only the server's CLI and the key step as root. The read
# of site.json and the kit's files run as OWNER, the account that owns the stacks.
#
# A second server on the same Mac, named by recursicachat.instance in its stack's site.json, gets
# its own folders, Docker socket and knowledge record (kit/rc-server.sh). Its sync runs as root
# only, so the owner's account never holds an answer of its CLI:
#   sudo OWNER=$(id -un) SITE=<the stack's site.json> circlechat/rc-sync.sh
# Its gateway keys go to GW_STATE when the caller sets it, else to $CC_DIR/gateway-state when the
# caller sets CC_DIR, else to the gateway-state folder beside its site.json.
# On a named server the sync adds no agent and signs in as no one, not even the knowledge block's
# builder: an admin adds each agent on the server's Add an agent form. For an agent not on the
# server yet, the sync makes the agent's own provider first (step 1), so the form offers its model,
# then prints what the admin enters on the form (rc-sync.mjs form) and skips the agent. Step 5
# prints the steps an admin takes in Settings > MCP servers (rc-knowledge.mjs form).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK=""
[ "${1:-}" = --check ] && CHECK=--check
# The stack's folder: ~/recursica-stack, or CircleChat 1.x's old name, ~/circlechat, before a
# person moved it (kit/stack-paths.sh).
# shellcheck source=circlechat/kit/stack-paths.sh
. "$HERE/kit/stack-paths.sh"
# What the caller set, for rc_gateway_state (kit/rc-server.sh).
# shellcheck disable=SC2034
GW_STATE_GIVEN="${GW_STATE:-}" CC_DIR_GIVEN="${CC_DIR:-}"
CC_DIR="${CC_DIR:-$(stack_dir "$HOME")}"
GW_STATE="${GW_STATE:-$CC_DIR/gateway-state}"
SITE="${SITE:-$(stack_site_file "$CC_DIR")}"
KIT_NODE="${KIT_NODE:-$(command -v node || true)}"
[ -n "$KIT_NODE" ] && [ -x "$KIT_NODE" ] || { echo "No Node to run the sync. Set KIT_NODE."; exit 2; }

# The kit's own steps run as the owner, or as root for a stack whose files are root's alone.
if [ "$(id -u)" = 0 ]; then
  # OWNER, or root alone for a stack whose files are root's alone (kit/rc-server.sh rc_reader)
  # shellcheck source=circlechat/kit/rc-server.sh
  . "$HERE/kit/rc-server.sh"
  rc_reader "$HERE"
else
  as_owner() { "$@"; }
fi
kit() { as_owner "$KIT_NODE" "$HERE/kit/rc-sync.mjs" "$@"; }

SETTINGS="$(kit settings "$SITE")" || { echo "$SETTINGS"; exit 2; }
# $( ) drops trailing empty lines, so a setting left out at the end reads as empty.
RC_APP="" RC_DATA="" RC_VAULT_KEY_FILE="" RC_NODE="" GW_URL="" OLD_ACCOUNT=""
{ IFS= read -r RC_APP || true; IFS= read -r RC_DATA || true; IFS= read -r RC_VAULT_KEY_FILE || true
  IFS= read -r RC_NODE || true; IFS= read -r GW_URL || true; IFS= read -r OLD_ACCOUNT || true; } <<<"$SETTINGS"
[ -n "$RC_APP" ] || { echo "site.json has no recursicachat block: no RecursicaChat 2.0 server to sync."; exit 0; }
RC_NODE="${RC_NODE:-$KIT_NODE}"
export RC_APP RC_DATA RC_VAULT_KEY_FILE RC_NODE
[ -z "$OLD_ACCOUNT" ] || echo "note: recursicachat.account is no longer used. Remove it from site.json, and remove the account in RecursicaChat."
# The server's own names (kit/rc-server.sh): a named server's sync runs as root only.
SERVER="$(kit server "$SITE")" || { echo "$SERVER"; exit 2; }
# shellcheck source=circlechat/kit/rc-server.sh
. "$HERE/kit/rc-server.sh"
rc_server_names "$SERVER"
rc_named_needs_root rc-sync.sh "sudo OWNER=\$(id -un) SITE=$SITE $HERE/rc-sync.sh"
rc_gateway_state

# The server's CLI needs Node 24 or newer, outside the server's folder: the server's own Node is the
# server account's alone.
case "$RC_NODE" in "$(dirname "$RC_APP")"/*) echo "recursicachat.node is inside the server's folder. Use a Node 24 outside the folder."; exit 2 ;; esac
[ -x "$RC_NODE" ] || { echo "$RC_NODE is not a Node this account can run. Set recursicachat.node in site.json."; exit 2; }
major="$("$RC_NODE" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$major" -ge 24 ] || { echo "The server's CLI needs Node 24 or newer, and $RC_NODE is Node $major. Set recursicachat.node in site.json to a Node 24."; exit 2; }

. "$HERE/kit/rc-cli.sh"
# shellcheck source=circlechat/kit/lib.sh
. "$HERE/kit/lib.sh"
# The server restarts an agent when the agent's model or sandbox changes, and a new key changes the
# agent's provider. A live model run stops the sync here, before any change; the next hourly sync
# tries again. --check changes nothing, so it runs (kit/lib.sh live_runs_check).
[ -n "$CHECK" ] || live_runs_check rc-sync.sh as_owner

# Not root: sudo asks for the password once, here, before any output.
[ "$(id -u)" = 0 ] || sudo -v

as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
gw_key() { as_root "$KIT_NODE" "$HERE/kit/rc-gateway-key.mjs" "$@"; }
AGENTS="$(kit agents "$SITE")" || { echo "$AGENTS"; exit 2; }
FAILED=0
# The list comes in on descriptor 3, so no command in the loop can read the list's next lines.
while IFS=$'\t' read -r -u 3 h gw provider model routes; do
  [ -n "$h" ] || continue

  # 0. A named server: agents are added only by an admin, on the server's Add an agent form. An
  # agent not on the server yet gets its own provider and key first (step 1): the form lists only the
  # server's providers, so without gw-<handle> the admin could pick only another agent's provider,
  # and the server's CLI never changes a provider an admin adds in the app. A model that names its
  # provider never falls back to another one, so the agent never runs on another agent's key. Then
  # the sync prints what the admin enters on the form, and skips the agent, with no other setting.
  # That is no failure: the next sync tries again.
  missing=""
  if [ -n "$RC_NAME" ] && ! state="$(rc_cli agent-get "$h" </dev/null 2>&1)"; then
    case "$state" in
      *"no agent @$h"*) missing=1 ;;
      *) echo "$h: FAILED: $state"; FAILED=1; continue ;;
    esac
  fi

  # 1. The model key.
  stored="$(rc_cli provider-key-hash "$provider" </dev/null)" || { echo "$h: FAILED: the server's CLI could not read $provider."; FAILED=1; continue; }
  recorded="$(gw_key hash "$GW_STATE" "$gw" </dev/null)" || { echo "$h: FAILED: the gateway's key records could not be read."; FAILED=1; continue; }
  if [ -n "$stored" ] && [ "$stored" = "$recorded" ]; then
    if [ -n "$CHECK" ]; then
      echo "$h: the gateway key in $provider is current"
    else
      # Empty stdin keeps the stored key, and refreshes the address and the models.
      rc_cli set-provider "$provider" --base-url "$GW_URL" --models "$routes" </dev/null 2>/dev/null \
        || { echo "$h: FAILED: $provider could not be refreshed."; FAILED=1; continue; }
    fi
  elif [ -n "$CHECK" ]; then
    echo "$h: would issue a new gateway key for $gw, and set it in $provider"
  elif gw_key issue "$GW_STATE" "$gw" "$GW_URL" "$model" "$routes" </dev/null | rc_cli set-provider "$provider" --base-url "$GW_URL" --models "$routes" 2>/dev/null; then
    echo "$h: issued a new gateway key for $gw, and set it in $provider"
  else
    echo "$h: FAILED: no new key reached $provider (the lines above say why)."; FAILED=1; continue
  fi

  # The form, for an agent not on a named server yet: its provider is there now, so the form offers its model.
  if [ -n "$missing" ]; then
    form="$(kit form "$SITE" "$h" 2>&1)" || { echo "$h: FAILED: $form"; FAILED=1; continue; }
    printf '%s\n' "$form"
    continue
  fi

  # 2. Managed: the app refuses changes to the five settings.
  state="$(rc_cli agent-get "$h" </dev/null 2>&1)" || { echo "$h: FAILED: $state"; FAILED=1; continue; }
  case "$state" in
    *'"managed":true'*) ;;
    *)
      if [ -n "$CHECK" ]; then echo "$h: would mark @$h managed"; continue; fi
      rc_cli manage "$h" </dev/null 2>/dev/null || { echo "$h: FAILED: @$h could not be marked managed."; FAILED=1; continue; }
      echo "$h: marked managed" ;;
  esac

  # 3. The five settings, the name, the job and the starters, as JSON on stdin; no starters, no name
  # and no job for a server too old for them.
  want="$(kit want "$SITE" "$h" 2>&1)" || { echo "$h: FAILED: $want"; FAILED=1; continue; }
  old=()
  case "$state" in
    *'"starters":'*) ;;
    *)
      case "$want" in *'"starters":["'*) echo "$h: note: this server keeps no starters yet, so @$h's starters wait for a newer RecursicaChat" ;; esac
      old+=(--no-starters) ;;
  esac
  case "$state" in
    *'"name":'*) ;;
    *)
      case "$want" in *'"name":"'*) echo "$h: warning: this server can't set an agent's name yet, so @$h keeps the name on its page until a newer RecursicaChat" ;; esac
      old+=(--no-name) ;;
  esac
  # with a name and no job, the name carries the job in brackets, as the chat shows it over a message
  case "$state" in
    *'"roleTitle":'*) ;;
    *'"name":'*)
      case "$want" in *'"roleTitle":"'*) echo "$h: warning: this server can't set an agent's job yet, so @$h's name carries the job in brackets until a newer RecursicaChat" ;; esac
      old+=(--no-job) ;;
  esac
  if [ "${#old[@]}" -gt 0 ]; then
    want="$(kit want "$SITE" "$h" "${old[@]}" 2>&1)" || { echo "$h: FAILED: $want"; FAILED=1; continue; }
  fi
  if out="$(printf '%s\n' "$want" | rc_cli agent-set "$h" $CHECK 2>&1)"; then
    echo "$h: $out"
  else
    echo "$h: FAILED: $out"; FAILED=1
  fi
done 3<<<"$AGENTS"

# 4. Skills. Two short containers on the server's own Docker, from Hermes's own image, with no
# network: one reads the agent's skills folder, read-only, and one removes the folders rc-skills.mjs
# names. Each folder is ./<names>/ inside the skills folder, which rc-skills.mjs checks.
HERMES_IMAGE=circlechat/engine-hermes:latest
# The server's own Colima VM: /opt/recursicachat/home/.colima/recursicachat/docker.sock for the first
# server, and the named server's own for a named one (kit/render.mjs rcInstance). Docker runs as the
# server's account, RC_ACCOUNT, which owns the VM's socket, from /, a folder the account can read.
# The docker command is root's own copy (kit/root-tools.mjs), which recursicachat/install.sh installs.
# Root never runs the command: the account runs the command.
VM_DOCKER=/opt/recursica-tools/bin/docker
dk() { (cd / && as_root /usr/bin/sudo -u "$RC_ACCOUNT" -H /usr/bin/env HOME="$RC_HOME" PATH=/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin:/usr/bin:/bin:/usr/sbin:/sbin DOCKER_HOST="unix://$RC_SOCK" "$VM_DOCKER" "$@"); }
# shellcheck disable=SC2016 # the JavaScript and the container's shell read their own arguments
skills_step() {
  local why plan h vol allow found dirs n out
  # stdout is the reason the server is busy, or nothing; stderr goes to the job's log
  why="$(as_root "$KIT_NODE" --input-type=module -e '
    const { serverQuiet } = await import(process.argv[1]);
    const site = JSON.parse((await import("node:fs")).readFileSync(process.argv[2], "utf8"));
    process.stdout.write((await serverQuiet(site)).why);
  ' "$HERE/cluster/quiet.mjs" "$SITE")" || { echo "skills: FAILED: the quiet check could not run (the lines above say why)"; FAILED=1; return; }
  if [ -n "$why" ]; then echo "skills: not now, the server isn't quiet ($why); the next sync tries again"; return; fi
  # stdout only: Node's warnings, such as SQLite's ExperimentalWarning, go to the terminal, never into
  # the plan, where a warning line read as an agent with no volume.
  plan="$(as_root "$KIT_NODE" "$HERE/kit/rc-skills.mjs" plan "$RC_DATA/circlechat.db" "$SITE")" || { echo "skills: FAILED: the plan could not be made (the lines above say why)"; FAILED=1; return; }
  # Root's docker comes with recursicachat/install.sh. Until a person reruns the installer, a plan with
  # an agent in it can't reach the server's Docker, and the step says so.
  if grep -q . <<<"$plan" && [ ! -x "$VM_DOCKER" ]; then echo "skills: FAILED: $VM_DOCKER is not installed. Run sudo circlechat/recursicachat/install.sh once to install root's Colima, Lima and Docker's command"; FAILED=1; return; fi
  while IFS=$'\t' read -r -u 4 h vol allow; do
    [ -n "$h" ] || continue
    found="$(dk run --rm --network none --read-only --user 0:0 -v "$vol:/v:ro" --entrypoint /bin/sh "$HERMES_IMAGE" -c 'cd /v/home/skills 2>/dev/null || exit 0; cat .bundled_manifest 2>/dev/null; echo ---; find . -name SKILL.md' 2>&1)" ||
      { echo "$h: skills: FAILED: could not read $vol: $found"; FAILED=1; continue; }
    dirs="$(printf '%s\n' "$found" | "$KIT_NODE" "$HERE/kit/rc-skills.mjs" remove "$allow" 2>&1)" || { echo "$h: skills: FAILED: $dirs"; FAILED=1; continue; }
    n="$(grep -c . <<<"$dirs" || true)"
    if [ "$n" = 0 ]; then echo "$h: skills: no bundled skill beyond what its settings name"; continue; fi
    if [ -n "$CHECK" ]; then echo "$h: skills: would remove $n bundled skill(s): $(tr '\n' ' ' <<<"$dirs")"; continue; fi
    # shellcheck disable=SC2086 # one folder a line, each ./<names>/ with no space in it
    out="$(dk run --rm --network none --read-only --user 0:0 -v "$vol:/v" --entrypoint /bin/sh "$HERMES_IMAGE" -c 'cd /v/home/skills && rm -rf -- "$@"' sh $dirs 2>&1)" ||
      { echo "$h: skills: FAILED: could not remove them: $out"; FAILED=1; continue; }
    echo "$h: skills: removed $n bundled skill(s) its settings don't name; its engine sees it at its next start"
  done 4<<<"$plan"
}
skills_step

# 5. The knowledge MCP server, for the agents its recursicachat caller lists.
knowledge_step() {
  local line url builder agents api out code
  line="$(as_owner "$KIT_NODE" "$HERE/kit/knowledge.mjs" recursicachat "$SITE")" || { echo "knowledge: FAILED: $line"; FAILED=1; return; }
  [ -n "$line" ] || return 0
  IFS=$'\t' read -r url builder agents api <<<"$line"
  # The knowledge server's key for RecursicaChat, and this server's own record (kit/rc-sync.mjs
  # serverSettings): /var/lib/recursica-knowledge/rc-registered.json for the first server.
  local key="$RC_KNOWLEDGE_KEY" record="$RC_KNOWLEDGE_RECORD"
  # A named server: the kit signs in as no one, so an admin registers and grants the knowledge
  # server in Settings > MCP servers. The step reads the database, as root, and prints each step
  # the admin takes. A step left is no failure: the admin's work waits, and the next sync says so.
  if [ -n "$RC_NAME" ]; then
    out="$(as_root "$KIT_NODE" "$HERE/kit/rc-knowledge.mjs" form "$RC_DATA/circlechat.db" "$url" "$agents" "$key" </dev/null)" && code=0 || code=$?
    printf '%s\n' "$out"
    [ "$code" = 0 ] || [ "$code" = 10 ] || FAILED=1
    return
  fi
  # The check reads the database only, as root, and never signs in.
  out="$(as_root "$KIT_NODE" "$HERE/kit/rc-knowledge.mjs" check "$RC_DATA/circlechat.db" "$url" "$agents" "$key" "$record" </dev/null)" && code=0 || code=$?
  printf '%s\n' "$out"
  [ "$code" = 10 ] || { [ "$code" = 0 ] || FAILED=1; return; }
  [ -z "$CHECK" ] || return 0
  # The session goes from the CLI straight into the step's stdin, and never into a variable.
  if ! rc_cli session "$builder" --minutes 10 2>/dev/null </dev/null | as_root "$KIT_NODE" "$HERE/kit/rc-knowledge.mjs" apply "$api" "$url" "$agents" "$key" "$record"; then
    echo "knowledge: FAILED: the knowledge MCP server isn't registered on RecursicaChat yet (the lines above say why). $builder must be a builder account that isn't deactivated."
    FAILED=1
  fi
  rc_cli end-sessions "$builder" </dev/null >/dev/null 2>&1 || { echo "knowledge: the sessions of $builder could NOT be ended: run the server's CLI end-sessions for the account."; FAILED=1; }
}
knowledge_step

# Agents whose model can use another agent's key.
rc_cli agent-models </dev/null | kit warn "$SITE" || true
exit "$FAILED"
