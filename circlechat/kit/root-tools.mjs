// Root's own copies of restic and rclone, for the RecursicaChat server's backups and restore tests
// (recursicachat/backup.sh, restore-test.sh, stack-backup.sh and stack-restore-test.sh). Homebrew's
// restic and rclone belong to the account that installed Homebrew, so that account could change a
// program root runs. kit/root-tools.sh installs the pinned releases below into ROOT_TOOLS_BIN, owned
// by root, and recursicachat/install.sh runs kit/root-tools.sh as root.
//
// Each release is pinned by version and by the SHA-256 of each archive, from the tool's own GitHub
// release. kit/root-tools.sh refuses an archive with any other hash. To move to a newer release,
// change the version, both addresses, both members and both hashes here, from the release's
// SHA256SUMS. GitHub's own digest of each asset must show the same hashes.
//   restic 0.20.0: https://github.com/restic/restic/releases/download/v0.20.0/SHA256SUMS
//   rclone 1.76.0: https://github.com/rclone/rclone/releases/download/v1.76.0/SHA256SUMS
//
//   node kit/root-tools.mjs lines <arm64|amd64>
//     prints one line for each tool: <name> <kind> <member> <sha256> <url>. The kind says how the
//     archive holds the program: "bz2" is the program itself, compressed, and "zip" holds the
//     program at <member>. A bz2 archive's member is "-".
import { isMain } from "./main-module.mjs";

// The folder only root can change, and the folder the backups run each tool from.
export const ROOT_TOOLS_DIR = "/opt/recursica-tools";
export const ROOT_TOOLS_BIN = `${ROOT_TOOLS_DIR}/bin`;

export const ROOT_TOOLS = {
  restic: {
    version: "0.20.0",
    kind: "bz2",
    archives: {
      arm64: { url: "https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_darwin_arm64.bz2", sha256: "0962c515acd9fb6937a658e9d8505200f72a6a0c6a2d334c0290b8002377dfb7" },
      amd64: { url: "https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_darwin_amd64.bz2", sha256: "21f0070ef2bc6f3da2e33c070628e3e026e5237ba5fcddb1f9e0e8cabdd809d5" },
    },
  },
  rclone: {
    version: "1.76.0",
    kind: "zip",
    archives: {
      arm64: { url: "https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-osx-arm64.zip", sha256: "e72dc90b70f4947a7b72b61bde4a4fbba5777b2874fb448951ffdde67ebd0ab7", member: "rclone-v1.76.0-osx-arm64/rclone" },
      amd64: { url: "https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-osx-amd64.zip", sha256: "4f5835733d52b818340f97b1fc0348a70461534d123363a183ca2b660219595a", member: "rclone-v1.76.0-osx-amd64/rclone" },
    },
  },
};

/** The lines kit/root-tools.sh reads for one Mac's processor: arm64, or amd64 for an Intel Mac. */
export function toolLines(arch, tools = ROOT_TOOLS) {
  return Object.entries(tools).map(([name, t]) => {
    const a = t.archives[arch];
    if (!a) throw new Error(`${name} has no pinned archive for ${arch}`);
    return [name, t.kind, a.member ?? "-", a.sha256, a.url].join(" ");
  });
}

if (isMain(import.meta.url)) {
  const [cmd, arch] = process.argv.slice(2);
  if (cmd !== "lines" || !arch) {
    console.error("usage: node root-tools.mjs lines <arm64|amd64>");
    process.exit(2);
  }
  try {
    console.log(toolLines(arch).join("\n"));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
