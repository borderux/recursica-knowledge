#!/bin/bash
# Starts the RecursicaChat 2.0 server. install.sh renders it from site.json and installs it as
# @RC_BASE@/bin/run.sh, root:wheel 755.
# launchd runs it as @RC_ACCOUNT@ (@RC_LABEL@). It checks its setup, then replaces
# itself with the server, which gets a clean environment: only the variables listed below.
set -euo pipefail
umask 077

APP=@RC_BASE@/app
NODE=@RC_BASE@/node/v24.22.3/bin/node
DATA=@RC_BASE@/data
KEY_FILE=@RC_ETC@/master.key
# Sign in with Google (site.json recursicachat.google_client_id and google_domain). The client ID
# isn't secret; the secret stays in its file, which the server reads at each sign-in.
GOOGLE_CLIENT_ID=@GOOGLE_CLIENT_ID@
GOOGLE_SECRET_FILE=@RC_ETC@/google-client-secret
GOOGLE_DOMAIN=@GOOGLE_DOMAIN@
# Password sign-in, members or off (render.mjs passwordSignin): members only on a trial's server,
# whose guests are members made through the admin API with generated passwords; off on every other.
PASSWORD_SIGNIN=@PASSWORD_SIGNIN@
PUBLIC_URL=@PUBLIC_URL@
# Direct messages to agents, on or off (site.json recursicachat.agent_direct_messages). Off, people
# talk to an agent in a channel with it, and the server refuses a new direct message.
AGENT_DMS=@AGENT_DMS@
# Archive only, 1 or 0 (site.json recursicachat.archive_only). With 1, the server refuses every delete:
# no file, comment, person or workspace is ever deleted, only archived.
ARCHIVE_ONLY=@ARCHIVE_ONLY@
# The label the browser tab shows after "Recursica Chat - " (site.json recursicachat.environment_label),
# or empty for "Recursica Chat" alone. The kit's check allows no quote, $ or backslash in the label.
ENVIRONMENT_LABEL='@ENVIRONMENT_LABEL@'
IMAGE_ID_FILE=@RC_BASE@/hermes.image-id
HERMES_IMAGE=circlechat/engine-hermes:latest
# The PDF text reader for people's uploads (build-pdftext.sh), checked like the Hermes image
PDF_ID_FILE=@RC_BASE@/pdftext.image-id
PDF_IMAGE=circlechat/pdftext:latest
# Task settings (install.sh): the settings the server offers on each task, and the server's gateway
# listener, which the model gateway asks for each task's settings and tells about each move to the
# cloud. The listener is on 127.0.0.1 only, at GATEWAY_PORT, and takes only the key in its file.
# With no key file, the server runs with neither.
TASK_SETTINGS_FILE=@RC_ETC@/task-settings.json
GATEWAY_KEY_FILE=@RC_ETC@/gateway.key
GATEWAY_PORT=@GATEWAY_PORT@
# Work roles, on or off (site.json recursicachat.work_roles): the roles an admin gives people on the
# People page, and the roles each new account gets, from the file install.sh writes. Off, the server
# shows no roles.
WORK_ROLES=@WORK_ROLES@
WORK_ROLES_FILE=@RC_ETC@/work-roles.json
# Internal apps, on or off (site.json recursicachat.app_tickets): the apps people with a work role open
# from the sidebar, each signed in with a short-lived ticket. install.sh writes the list, and makes the
# key that signs the tickets once. The server reads the key from its file: the key is never in the
# environment. Off, the server shows no app links.
APP_TICKETS=@APP_TICKETS@
APP_TICKETS_FILE=@RC_ETC@/app-tickets.json
APP_TICKET_KEY_FILE=@RC_ETC@/app-ticket.pem
HOME_DIR=@RC_BASE@/home
# The server's own Colima VM's Docker socket, never the default VM's.
SOCK="$HOME_DIR/.colima/@RC_PROFILE@/docker.sock"
# Root's own Colima, Lima and Docker's command (kit/root-tools.mjs VM_TOOLS_PATH), never Homebrew's.
PATH_SAFE=/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin:/usr/bin:/bin:/usr/sbin:/sbin

fail() { echo "run.sh: $1" >&2; exit 1; }

# The checks below run docker too. sudo can keep the caller's HOME, so docker would look for its
# config there. Every docker call here uses the account's own home.
export HOME="$HOME_DIR"
cd /

[ "$(id -un)" = @RC_ACCOUNT@ ] || fail "must run as @RC_ACCOUNT@, not $(id -un)"
[ -x "$NODE" ] || fail "no Node at $NODE"
[ "$("$NODE" -v)" = v24.22.3 ] || fail "Node at $NODE is not v24.22.3"
[ -f "$APP/REVISION" ] || fail "no app at $APP"
[ -d "$DATA" ] && [ -O "$DATA" ] || fail "$DATA is missing or not owned by @RC_ACCOUNT@"
[ "$(stat -f %Lp "$DATA")" = 700 ] || fail "$DATA must be mode 700"
# The key lives only in @RC_ETC@. A master.key in the data folder means something wrote one.
[ ! -e "$DATA/master.key" ] || fail "$DATA/master.key exists; the key must not be next to the database"
[ -r "$KEY_FILE" ] || fail "can't read $KEY_FILE"
[ "$(stat -f %Lp "$KEY_FILE")" = 400 ] || fail "$KEY_FILE must be mode 400"
[[ "$AGENT_DMS" =~ ^(on|off)$ ]] || fail "AGENT_DMS must be on or off"
[[ "$WORK_ROLES" =~ ^(on|off)$ ]] || fail "WORK_ROLES must be on or off"
[[ "$APP_TICKETS" =~ ^(on|off)$ ]] || fail "APP_TICKETS must be on or off"
[[ "$PASSWORD_SIGNIN" =~ ^(members|off)$ ]] || fail "PASSWORD_SIGNIN must be members or off"
[[ "$GOOGLE_CLIENT_ID" =~ ^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$ ]] || fail "GOOGLE_CLIENT_ID isn't a Google client ID"
[ -f "$GOOGLE_SECRET_FILE" ] && [ ! -L "$GOOGLE_SECRET_FILE" ] && [ -r "$GOOGLE_SECRET_FILE" ] || fail "can't read $GOOGLE_SECRET_FILE"
[ "$(stat -f %Su:%Sg:%Lp "$GOOGLE_SECRET_FILE")" = root:@RC_ACCOUNT@:440 ] || fail "$GOOGLE_SECRET_FILE must be root:@RC_ACCOUNT@, mode 440"

task_settings=""
if [ -e "$GATEWAY_KEY_FILE" ]; then
  [ -f "$GATEWAY_KEY_FILE" ] && [ ! -L "$GATEWAY_KEY_FILE" ] && [ -r "$GATEWAY_KEY_FILE" ] || fail "can't read $GATEWAY_KEY_FILE"
  [ "$(stat -f %Su:%Sg:%Lp "$GATEWAY_KEY_FILE")" = root:@RC_ACCOUNT@:440 ] || fail "$GATEWAY_KEY_FILE must be root:@RC_ACCOUNT@, mode 440"
  [ -f "$TASK_SETTINGS_FILE" ] && [ ! -L "$TASK_SETTINGS_FILE" ] && [ -r "$TASK_SETTINGS_FILE" ] || fail "can't read $TASK_SETTINGS_FILE; run the kit's recursicachat/install.sh"
  [[ "$GATEWAY_PORT" =~ ^[0-9]{4,5}$ ]] || fail "GATEWAY_PORT isn't a port"
  task_settings=1
fi

# The work roles are not needed to start: with no file to read, the server starts with them off, and
# says why in its log.
if [ "$WORK_ROLES" = on ] && ! { [ -f "$WORK_ROLES_FILE" ] && [ ! -L "$WORK_ROLES_FILE" ] && [ -r "$WORK_ROLES_FILE" ]; }; then
  echo "run.sh: can't read $WORK_ROLES_FILE, so the work roles are off; run the kit's recursicachat/install.sh" >&2
  WORK_ROLES=off
fi

# The internal apps are not needed to start either: without the list or a usable key, the server starts
# with no app links, and says why in its log. The key must be root's, readable by the server's account
# alone, never through a link.
app_tickets=""
if [ "$APP_TICKETS" = on ]; then
  if ! { [ -f "$APP_TICKETS_FILE" ] && [ ! -L "$APP_TICKETS_FILE" ] && [ -r "$APP_TICKETS_FILE" ]; }; then
    echo "run.sh: can't read $APP_TICKETS_FILE, so the internal apps are off; run the kit's recursicachat/install.sh" >&2
  elif ! { [ -f "$APP_TICKET_KEY_FILE" ] && [ ! -L "$APP_TICKET_KEY_FILE" ] && [ -r "$APP_TICKET_KEY_FILE" ]; }; then
    echo "run.sh: can't read $APP_TICKET_KEY_FILE, so the internal apps are off; run the kit's recursicachat/install.sh" >&2
  elif [ "$(stat -f %Su:%Sg:%Lp "$APP_TICKET_KEY_FILE")" != root:@RC_ACCOUNT@:440 ]; then
    echo "run.sh: $APP_TICKET_KEY_FILE must be root:@RC_ACCOUNT@, mode 440, so the internal apps are off; run the kit's recursicachat/install.sh" >&2
  else
    app_tickets="$(cat "$APP_TICKETS_FILE")"
  fi
fi

# Wait up to 3 minutes for its Colima VM's Docker, such as right after boot.
for i in $(seq 90); do
  DOCKER_HOST="unix://$SOCK" PATH="$PATH_SAFE" docker info >/dev/null 2>&1 && break
  [ "$i" = 90 ] && fail "the server VM's Docker at $SOCK did not answer"
  sleep 2
done

# The Hermes image must be the one recorded when it was built, pinned by its base image's digest.
want="$(cat "$IMAGE_ID_FILE")"
have="$(DOCKER_HOST="unix://$SOCK" PATH="$PATH_SAFE" docker image ls --no-trunc --format '{{.ID}}' "$HERMES_IMAGE")"
[ -n "$want" ] && [ "$have" = "$want" ] || fail "$HERMES_IMAGE is not the recorded image (have: ${have:-none})"

# The PDF text reader, once build-pdftext.sh has recorded it: the same image, run by its ID. Before
# that, the server starts, and a PDF's text is "the reader isn't available" until it is built.
pdf_id=""
if [ -e "$PDF_ID_FILE" ]; then
  pdf_id="$(cat "$PDF_ID_FILE")"
  pdf_have="$(DOCKER_HOST="unix://$SOCK" PATH="$PATH_SAFE" docker image ls --no-trunc --format '{{.ID}}' "$PDF_IMAGE")"
  [[ "$pdf_id" =~ ^sha256:[0-9a-f]{64}$ ]] && [ "$pdf_have" = "$pdf_id" ] || fail "$PDF_IMAGE is not the recorded image (have: ${pdf_have:-none}); run sudo @RC_BASE@/bin/build-pdftext.sh"
fi

key="$(cat "$KEY_FILE")"
[ -n "$key" ] || fail "$KEY_FILE is empty"

# First start only: a seed file in the data folder creates the owner before the server listens, so
# nothing that reaches 127.0.0.1:@RC_PORT@ first can claim the workspace. The server deletes the file.
SEED="$DATA/seed.json"
use_seed=""
if [ -e "$SEED" ]; then
  [ -f "$SEED" ] && [ ! -L "$SEED" ] && [ -O "$SEED" ] || fail "$SEED must be a plain file owned by @RC_ACCOUNT@"
  use_seed=1
fi

cd "$APP"
# The server starts with only the variables below. They are set in this shell and exported, never
# passed as arguments: any account on this Mac can list a process's arguments with ps, so the key
# must never be one, even for the moment an env -i would take to start the server.
for v in $(compgen -e); do unset "$v" 2>/dev/null || true; done
export HOME="$HOME_DIR" PATH="$PATH_SAFE" DOCKER_HOST="unix://$SOCK"
export CIRCLECHAT_DATA="$DATA" CIRCLECHAT_HOST=127.0.0.1 CIRCLECHAT_PORT=@RC_PORT@
export CIRCLECHAT_AGENT_EGRESS=none CIRCLECHAT_WARM_ON_BOOT=0
# docker only: no agent runs as a process on the server (CIRCLECHAT_SANDBOXES).
export CIRCLECHAT_SANDBOXES=docker
# The only address people open the app at (site.json recursicachat.public_url). A browser request
# that changes something must come from it (CIRCLECHAT_PUBLIC_URL).
export CIRCLECHAT_PUBLIC_URL="$PUBLIC_URL"
# Off: no new direct message to an agent, and the old ones read-only (CIRCLECHAT_AGENT_DIRECT_MESSAGES).
# A server too old to know the setting ignores it.
export CIRCLECHAT_AGENT_DIRECT_MESSAGES="$AGENT_DMS"
# 1: the server refuses every delete (CIRCLECHAT_ARCHIVE_ONLY). A server too old to know the setting
# ignores it, so check the server's version before relying on it.
export CIRCLECHAT_ARCHIVE_ONLY="$ARCHIVE_ONLY"
# The browser tab's label (CIRCLECHAT_ENVIRONMENT_LABEL); empty, the tab shows "Recursica Chat". A
# server too old to know the setting ignores it.
export CIRCLECHAT_ENVIRONMENT_LABEL="$ENVIRONMENT_LABEL"
# A connected app's tool with no rule is blocked; an admin allows each tool on purpose.
export CIRCLECHAT_TOOL_DEFAULT=block
# Nobody signs in with a password (off): everyone here signs in with Google. Google sign-in
# finds any existing account at GOOGLE_DOMAIN, whatever its role. Only a trial's server sets members:
# a member may sign in with the password the admin API gave the account, and no one signs up.
export CIRCLECHAT_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" CIRCLECHAT_GOOGLE_CLIENT_SECRET_FILE="$GOOGLE_SECRET_FILE"
export CIRCLECHAT_GOOGLE_DOMAIN="$GOOGLE_DOMAIN" CIRCLECHAT_PASSWORD_SIGNIN="$PASSWORD_SIGNIN"
export CIRCLECHAT_MASTER_KEY="$key"
# the PDF text reader by its recorded image ID, so the server runs exactly that image
[ -z "$pdf_id" ] || export CIRCLECHAT_PDF_IMAGE="$pdf_id"
[ -z "$use_seed" ] || export CIRCLECHAT_SEED="$SEED"
# The task settings, and the gateway listener on 127.0.0.1 only. The listener reads its key from the
# file: the key is never in the environment.
if [ -n "$task_settings" ]; then
  export CIRCLECHAT_TASK_SETTINGS_FILE="$TASK_SETTINGS_FILE"
  export CIRCLECHAT_GATEWAY_PORT="$GATEWAY_PORT" CIRCLECHAT_GATEWAY_HOST=127.0.0.1 CIRCLECHAT_GATEWAY_KEY_FILE="$GATEWAY_KEY_FILE"
fi
# The work roles, only when site.json sets them. The server turns them off when the file is wrong.
[ "$WORK_ROLES" = off ] || export CIRCLECHAT_WORK_ROLES_FILE="$WORK_ROLES_FILE"
# The internal apps and the path of the key that signs their tickets, only when run.sh could read both.
# The server turns the apps off when either is wrong.
[ -z "$app_tickets" ] || export CIRCLECHAT_APP_TICKETS="$app_tickets" CIRCLECHAT_APP_TICKET_KEY="$APP_TICKET_KEY_FILE"
exec "$NODE" server/src/index.ts
