// The PATH for each program root starts as the owner, such as brew, the owner's docker and colima,
// and the owner's setup scripts.
//
// Root's own PATH holds only folders only root can change (cluster/install-cluster.sh). Homebrew's
// folder belongs to the owner, so a root script that called a tool by its bare name could reach a
// program the owner's account can change: that is how the backups once ran Homebrew's restic. So
// Homebrew's folder is never on root's PATH. A call that runs as the owner sets this PATH itself,
// with env, in the same command: sudo -u <owner> -H /usr/bin/env PATH=<this> <program> ... env goes by
// its full path, so sudo never looks it up on the PATH of the account that runs sudo.
//
// The order matches root's PATH before Homebrew left it: root's Node, the system's folders, then
// Homebrew's, last, so a system program still wins over Homebrew's.
import path from "node:path";

export const HOMEBREW_BIN = "/opt/homebrew/bin";

/** The owner's PATH: root's Node's folder, the system's folders, then Homebrew's. */
export const ownerPath = (node = process.execPath) =>
  `${path.dirname(node)}:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOMEBREW_BIN}`;

/** The start of a command that runs as the owner with the owner's PATH: sudo's arguments. */
export const asOwnerArgs = (owner, node = process.execPath) => ["-u", owner, "-H", "/usr/bin/env", `PATH=${ownerPath(node)}`];
