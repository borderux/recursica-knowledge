# shellcheck shell=bash
# A Kev engine's own copy of the Kev code and the engine's model files, for setup-node.sh. Sourced,
# never run. setup-node.sh sets HERE, SPEC, NODE, SITE and DEFAULT_SITE first.
#
# The copy: /opt/recursica-kev/<commit>, one folder per commit, which root owns and nobody else can
# change. The folder holds the checkout of the Kev code in src/, the copy's own Python in python/
# and the packages from the repo's uv.lock in venv/. The engine runs venv/bin/python, never uv, and
# never a person's own checkout. The venv's python is a link into python/, so the interpreter is
# root's too. A copy of an older commit stays in place: remove one by hand once no engine uses it.
#
# The model files: each file in the engine's kev.weights, in the Hugging Face cache of the account
# that runs the engine, with the SHA-256 site.json lists (kit/kev-engine.mjs). The engine then runs
# with HF_HUB_OFFLINE=1, so the engine never contacts Hugging Face.
#
# A person's run builds a missing or changed copy and downloads missing model files. The update
# job's run, with KIT_HOLD_NETWORK=1, builds and downloads nothing: the run checks the copy and the
# files, and prints the command a person runs.
#
# In a setup started by root on a Mac (kit/setup-as.sh), the owner's account builds the copy and
# downloads the model files, as the owner, and root takes the copy. Root runs no git, uv or Python of
# the owner's.

# The folder of the copies. The tests set another folder, and KEV_CODE_OWNER to the account that
# runs the tests.
KEV_CODE_ROOT="${KEV_CODE_ROOT:-/opt/recursica-kev}"

# uv, for the build only: on the owner's PATH, or where uv's installer and Homebrew put uv.
kev_uv() {
  local f home
  owner_command uv && return 0
  home="$(kit_home)"
  for f in "$home/.local/bin/uv" "$home/.cargo/bin/uv" /opt/homebrew/bin/uv /usr/local/bin/uv; do
    [ -x "$f" ] && { echo "$f"; return 0; }
  done
  return 1
}

# Whether the copy at <folder> is good: the folder of copies and every file in the copy belong to
# root, and none is writable by a group or by others; the checkout's HEAD is the commit, and the
# checkout has no change. git runs as root, since git refuses a checkout another account owns,
# and only once the owner check passed. A link is left out of the owner check: only root can
# replace a link in root's folders.
#   kev_code_ok <folder> <commit>
kev_code_ok() {
  local d="$1" c="$2" owner="${KEV_CODE_OWNER:-root}" bad head changes
  [ -d "$d/src/.git" ] && [ -x "$d/venv/bin/python" ] || return 1
  bad="$(find "$KEV_CODE_ROOT" -maxdepth 0 \( ! -user "$owner" -o -perm -020 -o -perm -002 \) -print)" || return 1
  [ -z "$bad" ] || return 1
  bad="$(find "$d" ! -type l \( ! -user "$owner" -o -perm -020 -o -perm -002 \) -print -quit)" || return 1
  [ -z "$bad" ] || return 1
  head="$(as_root git --no-optional-locks -c core.fsmonitor=false -C "$d/src" rev-parse HEAD)" || return 1
  [ "$head" = "$c" ] || return 1
  changes="$(as_root git --no-optional-locks -c core.fsmonitor=false -C "$d/src" status --porcelain)" || return 1
  [ -z "$changes" ]
}

# Build the copy of <repo> at <commit> in <folder>, at the copy's final path, since a venv holds
# full paths. The person's account builds the copy, then root takes the copy. Removes a partial or
# changed copy of the same commit first.
#   kev_code_build <folder> <commit> <repo>
kev_code_build() {
  local d="$1" c="$2" repo="$3" uv group=root
  [[ "$c" =~ ^[0-9a-f]{40}$ ]] && [ "$d" = "$KEV_CODE_ROOT/$c" ] || { echo "kev_code_build: $d is not a copy's folder"; return 1; }
  uv="$(kev_uv)" || { echo "No uv on this computer. Install uv (https://docs.astral.sh/uv/), then rerun."; return 1; }
  [ "$OS" = Darwin ] && group=wheel
  as_root mkdir -p "$KEV_CODE_ROOT" && as_root chown "root:$group" "$KEV_CODE_ROOT" && as_root chmod 755 "$KEV_CODE_ROOT" || return 1
  as_root rm -rf "$d" && as_root mkdir "$d" && as_root chown "$(kit_user)" "$d" || return 1
  git clone --quiet "$repo" "$d/src" || return 1
  # A commit outside the branches git clone fetched, such as a pull request's.
  git -C "$d/src" cat-file -e "$c^{commit}" 2>/dev/null || git -C "$d/src" fetch --quiet origin "$c" || return 1
  git -C "$d/src" -c advice.detachedHead=false checkout --quiet --detach "$c" || return 1
  [ "$(git -C "$d/src" rev-parse HEAD)" = "$c" ] || { echo "The checkout in $d/src is not at $c."; return 1; }
  [ -f "$d/src/uv.lock" ] || { echo "The Kev code at $c has no uv.lock, so the packages can't be pinned."; return 1; }
  # Only the lock's packages, copied into the venv (no links into the person's uv cache), with uv's
  # own Python in the copy, and each package compiled now, since the engine's account can't write
  # in the copy later.
  if [ -n "$KIT_ROOT_STARTED" ]; then
    as_owner /bin/sh -c 'cd "$1" && shift && exec "$@"' sh "$d/src" env UV_PROJECT_ENVIRONMENT="$d/venv" UV_PYTHON_INSTALL_DIR="$d/python" \
      UV_PYTHON_PREFERENCE=only-managed UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 "$uv" sync --frozen --extra serve || return 1
  else
    (cd "$d/src" && UV_PROJECT_ENVIRONMENT="$d/venv" UV_PYTHON_INSTALL_DIR="$d/python" UV_PYTHON_PREFERENCE=only-managed \
      UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 "$uv" sync --frozen --extra serve) || return 1
  fi
  as_root chown -R -h "root:$group" "$d" && as_root chmod -R go-w "$d"
}

# The command that applies what the update job holds: this setup, run by hand (kit/setup-as.sh
# setup_command: on a Mac, started by root from root's copy).
kev_setup_command() {
  local apply="${TENANT:+TENANT=$TENANT }"
  [ "$SITE" = "$DEFAULT_SITE" ] || apply="${apply}SITE=$SITE "
  setup_command "$apply" setup-node.sh "$NODE"
}

# Get one Kev engine ready to install: the copy, the model files and the offline check. Returns 0
# when the engine's unit may be installed, 1 when the setup refuses the engine, and 2 when the
# update job holds the engine for a person. Either way but 0, the engine's unit stays as it was.
#   kev_engine <service name>
kev_engine() {
  local name="$1" repo commit hf list d py out rc
  local -a refs
  IFS=$'\t' read -r repo commit hf list < <(node "$HERE/kit/kev-engine.mjs" info "$SPEC" "$name") || return 1
  read -r -a refs <<<"$list"
  d="$KEV_CODE_ROOT/$commit" py="$KEV_CODE_ROOT/$commit/venv/bin/python"
  if ! kev_code_ok "$d" "$commit"; then
    if [ "${KIT_HOLD_NETWORK:-}" = 1 ]; then
      echo "Held for a person: $name needs a copy of the Kev code at $commit in $d, and the update job builds no copy. To build the copy, run: $(kev_setup_command)"
      return 2
    fi
    echo "$name: building a copy of the Kev code at $commit in $d."
    kev_code_build "$d" "$commit" "$repo" || { echo "$name: the copy in $d failed to build. The unit of $name stays as it was."; return 1; }
    kev_code_ok "$d" "$commit" || { echo "$name: the copy in $d is not a clean checkout at $commit that root owns. The unit of $name stays as it was."; return 1; }
  fi
  out="$(node "$HERE/kit/kev-engine.mjs" check "$SPEC" --service "$name" --problems)" && rc=0 || rc=$?
  if [ "$rc" = 3 ]; then
    if [ "${KIT_HOLD_NETWORK:-}" = 1 ]; then
      printf '%s\n' "$out"
      echo "Held for a person: model files of $name are missing from $hf/hub, and the update job downloads no model. To download them, run: $(kev_setup_command)"
      return 2
    fi
    echo "$name: downloading the missing model files into $hf/hub."
    as_owner env HF_HOME="$hf" HF_HUB_CACHE="$hf/hub" "$py" -I "$HERE/kit/kev-hub.py" fill "${refs[@]}" || { echo "$name: the download failed. The unit of $name stays as it was."; return 1; }
    out="$(node "$HERE/kit/kev-engine.mjs" check "$SPEC" --service "$name" --problems)" && rc=0 || rc=$?
  fi
  if [ "$rc" != 0 ]; then
    printf '%s\n' "$out"
    echo "$name: refused: the model files above are missing or differ from the SHA-256 in site.json. The unit of $name stays as it was."
    return 1
  fi
  out="$(as_owner env HF_HOME="$hf" HF_HUB_CACHE="$hf/hub" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 "$py" -I "$HERE/kit/kev-hub.py" offline "${refs[@]}")" || {
    printf '%s\n' "$out"
    echo "$name: refused: the models don't resolve from $hf/hub with HF_HUB_OFFLINE=1. The unit of $name stays as it was."
    return 1
  }
}
