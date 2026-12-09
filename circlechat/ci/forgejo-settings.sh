#!/usr/bin/env bash
# CI only, on a Linux runner with Docker: Forgejo's pinned image (forgejo/render.mjs IMAGE) runs with
# the rendered app.ini, gets the Google sign-in source and an admin the way install.sh adds them, and
# forgejo/check.sh must pass against it. Then a second Forgejo, with password sign-in turned back on
# and pages visible without signing in, must fail the check, so a check that passes everything can't
# go unnoticed. Then a trial's Forgejo, local-only (forgejo/render.mjs localOnly), must pass the check
# in local-only mode and take bot users only, and the first Forgejo, which offers Google, must fail it.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "forgejo-settings.sh runs on CI only: it starts containers."; exit 1; }
HERE="$(cd "$(dirname "$0")/.." && pwd)"
dir="$(mktemp -d)"
cleanup() { docker rm -f fj-ci fj-ci-open fj-ci-trial >/dev/null 2>&1 || true; docker volume rm -f fj-ci-data fj-ci-open-data fj-ci-trial-data >/dev/null 2>&1 || true; }
trap cleanup EXIT

cat >"$dir/site.json" <<'EOF'
{ "forgejo": { "url": "https://git.example.ts.net", "port": 3300, "google_client_id": "123456-abc123.apps.googleusercontent.com",
  "google_domain": "example.com", "admins": ["person-a@example.com"] } }
EOF
node "$HERE/forgejo/render.mjs" --site "$dir/site.json" --out "$dir/out"
# The path goes in through the environment: as argv[1], render.mjs would take itself to be the script run.
image="$(RENDER="$HERE/forgejo/render.mjs" node --input-type=module -e 'const { IMAGE } = await import(process.env.RENDER); process.stdout.write(IMAGE)')"
docker pull -q "$image" >/dev/null

# start <name> <port> <app.ini> [local]: a Forgejo with its own volume, its secrets made the way install.sh
# makes them. With local, a trial's: no Google sign-in source and no admin.
start() {
  docker volume create "$1-data" >/dev/null
  docker run --rm -v "$1-data:/data" --entrypoint sh "$image" -c '
    mkdir -p /data/secrets && cd /data/secrets
    head -c 32 /dev/urandom | od -An -tx1 | tr -d " \n" > secret-key
    head -c 48 /dev/urandom | od -An -tx1 | tr -d " \n" > internal-token
    head -c 32 /dev/urandom | base64 | tr "+/" "-_" | tr -d "=\n" > jwt-secret
    chown -R 1000:1000 /data'
  cp "$3" "$dir/$1.ini" && chmod 644 "$dir/$1.ini"
  docker run -d --name "$1" -p "127.0.0.1:$2:3000" -v "$1-data:/data" -v "$dir/$1.ini:/data/gitea/conf/app.ini:ro" "$image" >/dev/null
  for _ in $(seq 1 60); do [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$2/api/healthz")" = 200 ] && break; sleep 2; done
  [ "${4:-}" != local ] || return 0
  docker exec -u git "$1" forgejo --config /data/gitea/conf/app.ini admin auth add-oauth --name google --provider openidConnect \
    --key 123456-abc123.apps.googleusercontent.com --secret not-a-real-secret \
    --auto-discover-url https://accounts.google.com/.well-known/openid-configuration \
    --required-claim-name hd --required-claim-value example.com --skip-local-2fa
  docker exec -u git "$1" forgejo --config /data/gitea/conf/app.ini admin user create --username person-a --email person-a@example.com \
    --admin --random-password --random-password-length 64 --must-change-password=false >/dev/null
}

start fj-ci 3300 "$dir/out/app.ini"
docker exec -u git fj-ci forgejo --config /data/gitea/conf/app.ini admin auth list
bash "$HERE/forgejo/check.sh" 3300
# A bot user, the way a caller makes one: its address at the bot domain, forgejo.invalid with no
# instance, which app.ini's allowlist takes. An address at any other domain is refused, so the
# allowlist still holds people to the Google domain.
docker exec -u git fj-ci forgejo --config /data/gitea/conf/app.ini admin user create --username bot-a --email bot-a@forgejo.invalid \
  --random-password --random-password-length 64 --must-change-password=false >/dev/null || { echo "FAILED: Forgejo refused a bot user at forgejo.invalid"; exit 1; }
echo "ok: a bot user at forgejo.invalid is made"
if docker exec -u git fj-ci forgejo --config /data/gitea/conf/app.ini admin user create --username bot-b --email bot-b@other.example \
  --random-password --random-password-length 64 --must-change-password=false >/dev/null 2>&1; then
  echo "FAILED: Forgejo made a user at other.example, outside the allowlist"; exit 1
fi
echo "ok: a user at other.example is refused"

sed -e 's/^ENABLE_INTERNAL_SIGNIN = false$/ENABLE_INTERNAL_SIGNIN = true/' -e 's/^REQUIRE_SIGNIN_VIEW = true$/REQUIRE_SIGNIN_VIEW = false/' \
  -e 's/^ENABLE_BASIC_AUTHENTICATION = false$/ENABLE_BASIC_AUTHENTICATION = true/' "$dir/out/app.ini" >"$dir/open.ini"
start fj-ci-open 3301 "$dir/open.ini"
if bash "$HERE/forgejo/check.sh" 3301; then echo "FAILED: the check passed a Forgejo with passwords on and open pages"; exit 1; fi
echo "ok: the check fails a Forgejo with passwords on and open pages"

# A trial's Forgejo: local-only, its app.ini from a trial's site.json.
cat >"$dir/trial.json" <<'JSON'
{ "site": { "kind": "trial" }, "forgejo": { "instance": "acme", "port": 3302 } }
JSON
node "$HERE/forgejo/render.mjs" --site "$dir/trial.json" --out "$dir/trial"
start fj-ci-trial 3302 "$dir/trial/app.ini" local
docker exec -u git fj-ci-trial forgejo --config /data/gitea/conf/app.ini admin auth list
bash "$HERE/forgejo/check.sh" 3302 local-only
docker exec -u git fj-ci-trial forgejo --config /data/gitea/conf/app.ini admin user create --username bot-a --email bot-a@acme.invalid \
  --random-password --random-password-length 64 --must-change-password=false >/dev/null || { echo "FAILED: the trial's Forgejo refused a bot user at acme.invalid"; exit 1; }
echo "ok: the trial's Forgejo makes a bot user at acme.invalid"
if docker exec -u git fj-ci-trial forgejo --config /data/gitea/conf/app.ini admin user create --username person-a --email person-a@example.com \
  --random-password --random-password-length 64 --must-change-password=false >/dev/null 2>&1; then
  echo "FAILED: the trial's Forgejo made a user at example.com, outside its bot domain"; exit 1
fi
echo "ok: the trial's Forgejo refuses a person's address"
if bash "$HERE/forgejo/check.sh" 3300 local-only; then echo "FAILED: the local-only check passed a Forgejo that offers Google"; exit 1; fi
echo "ok: the local-only check fails a Forgejo that offers Google"
