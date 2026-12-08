#!/bin/bash
# Installs a sealed stack's model gateway on the control Mac, under its own hidden account, in its own
# Colima VM, with every file of it in its own folder. Run it from the owner's account, from root's kit
# checkout, with the sealed stack's site.json (site.sealed true, site.tenant and
# site.gateway_local_port):
#
#   sudo SITE=/path/to/site.json circlechat/gateway/install-sealed.sh
#
# gateway/install-tenant.sh does the install, and its first lines say what it installs. Run this
# way, the install refuses a site.json that is not sealed, before anything changes, and renders with
# gateway/sealed.mjs.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GATEWAY_INSTALLER=install-sealed.sh exec /bin/bash "$HERE/install-tenant.sh" "$@"
