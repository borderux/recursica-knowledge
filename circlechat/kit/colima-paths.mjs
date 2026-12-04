// The length of a Colima VM's socket paths. Lima keeps each VM's sockets in
// <account home>/.colima/_lima/colima-<profile>/, and the longest is ssh's control socket while ssh
// sets it up: ssh.sock followed by a dot and 16 more characters. A Mac refuses a socket path of 104
// characters or more (UNIX_PATH_MAX), and the VM then never starts: Colima retries every 30 seconds
// and logs that the instance name is too long. So each server, Forgejo and sealed gateway gets a
// short profile: rc, fj or gw. A profile names a VM only inside its own account's home, and each
// of these has an account of its own. The first server keeps the profile it has always had,
// recursicachat, so its VM is the same VM.
//
// COLIMA_PATH_MAX leaves room under the limit, for a longer suffix in a later Lima.
export const UNIX_PATH_MAX = 104;
export const COLIMA_PATH_MAX = 99;

/** The longest socket path of the Colima VM <profile> in the account home <home>. */
export const colimaSocketPath = (home, profile) => `${home}/.colima/_lima/colima-${profile}/ssh.sock.${"0".repeat(16)}`;

/** An error, as a list, when the VM's longest socket path would be too long; else none. */
export function colimaPathErrors(what, home, profile) {
  const p = colimaSocketPath(home, profile);
  if (p.length <= COLIMA_PATH_MAX) return [];
  return [`${what}: the Colima VM ${profile} in ${home} would have a socket path of ${p.length} characters, ${p}. A Mac refuses one of ${UNIX_PATH_MAX} or more, and the kit keeps them to ${COLIMA_PATH_MAX}, so the VM would never start. Use a shorter name`];
}
