#!/usr/bin/env bash
# Reads one switch from .github/CONFIG.json for a workflow. .github/CONFIG.schema.json says what each
# switch runs.
#
#   .github/read-config.sh <switch> [<base commit>]
#
# Prints the switch's value, and writes on=true or on=false to $GITHUB_OUTPUT. A workflow step with
# an id reads the value as steps.<id>.outputs.on. With a base commit, that commit's file decides, so
# a pull request cannot turn off a check that judges the pull request. When that commit has no file,
# the checked-out file decides.
#
# A switch the file does not set to true or false fails the run, so a misspelled switch never leaves
# a workflow on or off by accident.
set -euo pipefail

name="${1:?usage: .github/read-config.sh <switch> [<base commit>]}"
base="${2:-}"
file=.github/CONFIG.json

if [ -n "$base" ] && git cat-file -e "$base:$file" 2>/dev/null; then
  config="$(git show "$base:$file")"
else
  config="$(cat "$file")"
fi

value="$(printf '%s\n' "$config" | sed -nE "s/^[[:space:]]*\"$name\"[[:space:]]*:[[:space:]]*(true|false).*/\1/p")"
if [ -z "$value" ]; then
  echo "read-config: $file does not set \"$name\" to true or false" >&2
  exit 1
fi

echo "$name: $value ($file)"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "on=$value" >> "$GITHUB_OUTPUT"
fi
