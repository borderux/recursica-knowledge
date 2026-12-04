# shellcheck shell=bash
# The cluster's owner, for a script root runs: the account /etc/agent-cluster.conf names, never the
# account that ran sudo. Sourced by root's installers (recursicachat/install.sh, forgejo/install.sh,
# gateway/install-sealed.sh) and by kit/rc-server.sh's rc_reader.
#
# The owner's account need not be an admin. Any admin runs root's installers with sudo, and root
# still takes the owner from the cluster's own settings, which install-cluster.sh wrote and only root
# can change. The account that ran sudo only says who ran it.
#
#   cluster_conf_owner
#     prints the owner /etc/agent-cluster.conf names, or nothing when the file isn't there yet, as on
#     a first install before install-cluster.sh. Stops the script (exit 1) when the file is there but
#     can't be trusted: a link, not a plain file, not root's, writable by its group or others, or with
#     no single OWNER=<account> line.
#   cluster_owner <script>
#     sets OWNER: the file's owner, or, with no file yet, the account that ran sudo (SUDO_USER). An
#     OWNER the caller already set must be that same account. A person must have run the script with
#     sudo: SUDO_USER is any account but root. Stops the script, naming <script>, otherwise.
#
# CLUSTER_CONF and CLUSTER_CONF_ROOT_UID are for the tests: the file, and the owner it must have (0).
CLUSTER_CONF="${CLUSTER_CONF:-/etc/agent-cluster.conf}"
CLUSTER_CONF_ROOT_UID="${CLUSTER_CONF_ROOT_UID:-0}"

cluster_conf_owner() {
  local conf="$CLUSTER_CONF" n line
  [ -e "$conf" ] || [ -L "$conf" ] || return 0
  [ -f "$conf" ] && [ ! -L "$conf" ] || { echo "$conf must be a plain file, never a link: it names the cluster's owner" >&2; exit 1; }
  [ -n "$(find "$conf" -maxdepth 0 -user "$CLUSTER_CONF_ROOT_UID" ! -perm -g+w ! -perm -o+w 2>/dev/null)" ] ||
    { echo "$conf must be root's, with no write for its group or others: it names the cluster's owner" >&2; exit 1; }
  n="$(grep -c '^OWNER=' "$conf" || true)"
  [ "$n" = 1 ] || { echo "$conf must name the cluster's owner once, in one OWNER= line, not $n" >&2; exit 1; }
  line="$(grep '^OWNER=' "$conf")"
  line="${line#OWNER=}"
  [[ "$line" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] && [ "$line" != root ] ||
    { echo "$conf names no account as the cluster's owner, or names root" >&2; exit 1; }
  printf '%s\n' "$line"
}

cluster_owner() {
  local script="$1" given="${OWNER:-}" from
  [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] || { echo "$script: run it with sudo, from an admin's account" >&2; exit 1; }
  from="$(cluster_conf_owner)" || exit 1
  if [ -n "$from" ]; then
    OWNER="$from"
  else
    # No cluster settings yet: a first install, run by the owner.
    OWNER="$SUDO_USER"
  fi
  [ -z "$given" ] || [ "$given" = "$OWNER" ] ||
    { echo "$script: OWNER is $given, but the cluster's owner is $OWNER${from:+ ($CLUSTER_CONF)}" >&2; exit 1; }
  [ "$SUDO_USER" = "$OWNER" ] || echo "$script: for the cluster's owner, $OWNER, run by $SUDO_USER"
}
