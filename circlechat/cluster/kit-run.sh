#!/bin/bash
# Starts one of root's kit services from root's own copy of the kit (cluster/kit-export.mjs). Each
# root unit runs this file from /opt/recursica-kit/current:
#
#   bash /opt/recursica-kit/current/circlechat/cluster/kit-run.sh <program> <repo path> [arguments]
#
# such as kit-run.sh /opt/node/v24.22.3/bin/node circlechat/cluster/agent.mjs. The script finds
# the export it sits in, with every link resolved, and starts the program on the file in that export.
# So a service runs one commit from start to end, even when the update job switches `current` while
# the service runs, and a module's own path, import.meta.url, matches the path the service started
# with. A path through `current` would not match: Node resolves the link for import.meta.url but not
# for process.argv[1], and the kit's entry files start only when the two match.
set -euo pipefail
here="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[ "$#" -ge 2 ] || { echo "usage: kit-run.sh <program> <repo path> [arguments]" >&2; exit 2; }
program="$1" file="$2"
shift 2
case "$file" in /*|*..*) echo "kit-run.sh: $file is not a path inside the kit" >&2; exit 2 ;; esac
[ -f "$here/$file" ] || { echo "kit-run.sh: the kit in $here has no $file" >&2; exit 1; }
exec "$program" "$here/$file" "$@"
