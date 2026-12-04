// Root's own copies of the programs the kit runs as root or as a service account:
//   - restic and rclone, for the RecursicaChat server's backups and restore tests
//     (recursicachat/backup.sh, restore-test.sh, stack-backup.sh and stack-restore-test.sh);
//   - Colima, Lima and Docker's command, for each service account's VM: the RecursicaChat server's,
//     and each environment's RecursicaChat, Forgejo and sealed gateway.
// Homebrew's copies belong to the account that installed Homebrew, so that account could change a
// program root or a service account runs. kit/root-tools.sh installs the pinned releases below into
// ROOT_TOOLS_DIR, owned by root. recursicachat/install.sh, forgejo/install.sh and
// gateway/install-sealed.sh run kit/root-tools.sh as root before they install anything that runs a
// tool.
//
// Each release is pinned by version and by the SHA-256 of each archive, from the tool's own release.
// kit/root-tools.sh refuses an archive with any other hash. To move to a newer release, change the
// version, both addresses, any members and both hashes here, from the release's own checksum file.
// For the GitHub releases, GitHub's own digest of each asset must show the same hashes.
//   restic 0.20.0: https://github.com/restic/restic/releases/download/v0.20.0/SHA256SUMS
//   rclone 1.76.0: https://github.com/rclone/rclone/releases/download/v1.76.0/SHA256SUMS
//   Colima 0.10.3: https://github.com/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-<arch>.sha256sum
//   Lima 2.3.0:    https://github.com/lima-vm/lima/releases/download/v2.3.0/SHA256SUMS
//   Docker 29.10.1: https://download.docker.com/mac/static/stable/<arch>/docker-29.10.1.tgz.sha256
// A service account's VM runs the same versions Homebrew had when the copies came in, so a VM
// keeps its disk, its Lima files and its Docker engine across the switch.
//
//   node kit/root-tools.mjs lines <arm64|amd64>
//     prints one line for each tool: <name> <kind> <member> <sha256> <url>. The kind says how the
//     archive holds the program:
//       bz2   the program itself, compressed
//       zip   a zip that holds the program at <member>
//       tgz   a gzipped tar that holds the program at <member>
//       file  the program itself
//       tree  a gzipped tar of the whole release, installed as the folder ROOT_TOOLS_DIR/<name>
//     A member of "-" means the kind has none.
//   node kit/root-tools.mjs check-listing <file>
//     checks a tree archive's names, from a file of tar -tzf's lines, before anything is unpacked
//     (listingProblems). Prints each problem and exits 1 on any.
//   node kit/root-tools.mjs check-tree <folder>
//     checks the unpacked tree (treeProblems). Prints each problem and exits 1 on any.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./main-module.mjs";

// The folder only root can change, and the folder the backups and the service accounts run each tool from.
export const ROOT_TOOLS_DIR = "/opt/recursica-tools";
export const ROOT_TOOLS_BIN = `${ROOT_TOOLS_DIR}/bin`;
// Lima's whole release: limactl finds its guest agents, templates and helpers beside its own folder.
export const ROOT_TOOLS_LIMA = `${ROOT_TOOLS_DIR}/lima`;
// The PATH of every service account that runs a VM: root's Colima, Lima and Docker's command, then
// the system's folders. Colima finds limactl and docker on this PATH.
export const VM_TOOLS_PATH = `${ROOT_TOOLS_BIN}:${ROOT_TOOLS_LIMA}/bin:/usr/bin:/bin:/usr/sbin:/sbin`;
export const VM_COLIMA = `${ROOT_TOOLS_BIN}/colima`;
export const VM_DOCKER = `${ROOT_TOOLS_BIN}/docker`;
export const VM_LIMACTL = `${ROOT_TOOLS_LIMA}/bin/limactl`;

const gh = (repo, tag, file) => `https://github.com/${repo}/releases/download/${tag}/${file}`;

export const ROOT_TOOLS = {
  restic: {
    version: "0.20.0",
    kind: "bz2",
    archives: {
      arm64: { url: gh("restic/restic", "v0.20.0", "restic_0.20.0_darwin_arm64.bz2"), sha256: "0962c515acd9fb6937a658e9d8505200f72a6a0c6a2d334c0290b8002377dfb7" },
      amd64: { url: gh("restic/restic", "v0.20.0", "restic_0.20.0_darwin_amd64.bz2"), sha256: "21f0070ef2bc6f3da2e33c070628e3e026e5237ba5fcddb1f9e0e8cabdd809d5" },
    },
  },
  rclone: {
    version: "1.76.0",
    kind: "zip",
    archives: {
      arm64: { url: gh("rclone/rclone", "v1.76.0", "rclone-v1.76.0-osx-arm64.zip"), sha256: "e72dc90b70f4947a7b72b61bde4a4fbba5777b2874fb448951ffdde67ebd0ab7", member: "rclone-v1.76.0-osx-arm64/rclone" },
      amd64: { url: gh("rclone/rclone", "v1.76.0", "rclone-v1.76.0-osx-amd64.zip"), sha256: "4f5835733d52b818340f97b1fc0348a70461534d123363a183ca2b660219595a", member: "rclone-v1.76.0-osx-amd64/rclone" },
    },
  },
  colima: {
    version: "0.10.3",
    kind: "file",
    archives: {
      arm64: { url: gh("abiosoft/colima", "v0.10.3", "colima-Darwin-arm64"), sha256: "980ad8bf61a4ca370243f4cb41401a61276dcd2c2502bee7b9b86f9250169f34" },
      amd64: { url: gh("abiosoft/colima", "v0.10.3", "colima-Darwin-x86_64"), sha256: "3082737fe8a98afda11cba7d9a20b6e56fe80c6153464beda04bec630758770b" },
    },
  },
  lima: {
    version: "2.3.0",
    kind: "tree",
    archives: {
      arm64: { url: gh("lima-vm/lima", "v2.3.0", "lima-2.3.0-Darwin-arm64.tar.gz"), sha256: "b7af444bd8f91d3c307477e562f2cf3bd7595d62b9429185e4fa841563578cfc" },
      amd64: { url: gh("lima-vm/lima", "v2.3.0", "lima-2.3.0-Darwin-x86_64.tar.gz"), sha256: "d58bc7d6b8158d638720d8c8fdb17eb58527dfead6a29a5b60f48a35ee4a65a6" },
    },
  },
  docker: {
    version: "29.10.1",
    kind: "tgz",
    archives: {
      arm64: { url: "https://download.docker.com/mac/static/stable/aarch64/docker-29.10.1.tgz", sha256: "c4fc3a3afe720b76a23d499a8f43d5b9774a09f7b85f1af75d9005b32a7b2cf4", member: "docker/docker" },
      amd64: { url: "https://download.docker.com/mac/static/stable/x86_64/docker-29.10.1.tgz", sha256: "3dc940c19679e254a9d03930af5fa03aeff14b35200b0d5945e1b018eba60e7f", member: "docker/docker" },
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

// One name in a tree's archive: letters, digits and . _ + @ -, in parts split by /, with an optional
// ./ first and / last. No part is . or .. and no name starts with /.
const NAME = /^(\.\/)?([A-Za-z0-9_+@-][A-Za-z0-9._+@-]*\/)*([A-Za-z0-9_+@-][A-Za-z0-9._+@-]*)?\/?$/;

/** The problems with a tree archive's names, as tar -tzf lists them: each name NAME refuses. */
export function listingProblems(listing) {
  return String(listing).split("\n").filter(Boolean)
    .filter((n) => !NAME.test(n) || n.split("/").some((p) => p === ".."))
    .map((n) => `the archive holds a name outside the release's folder or with an odd character: ${JSON.stringify(n)}`);
}

/**
 * The problems with an unpacked tree, before root installs the tree: every entry is a folder, a
 * plain file or a link; a link is relative and leads to a file or a folder inside the tree; no file
 * has the setuid or setgid bit. The tree must hold bin/limactl-style programs, so a tree with no
 * bin folder is a problem too.
 */
export function treeProblems(dir, fsx = fs) {
  const root = path.resolve(dir);
  const problems = [];
  const walk = (d) => {
    for (const e of fsx.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name), rel = path.relative(root, f);
      const st = fsx.lstatSync(f);
      if (st.isSymbolicLink()) {
        const to = fsx.readlinkSync(f);
        const end = path.resolve(path.dirname(f), to);
        if (path.isAbsolute(to) || (end !== root && !end.startsWith(root + path.sep))) problems.push(`${rel} links outside the tree, to ${to}`);
        else if (!fsx.existsSync(end)) problems.push(`${rel} links to ${to}, which the tree doesn't hold`);
      } else if (st.isDirectory()) walk(f);
      else if (!st.isFile()) problems.push(`${rel} is neither a file, a folder nor a link`);
      if (!st.isSymbolicLink() && (st.mode & 0o6000)) problems.push(`${rel} has the setuid or setgid bit`);
    }
  };
  walk(root);
  if (!fsx.existsSync(path.join(root, "bin"))) problems.push("the tree has no bin folder");
  return problems;
}

if (isMain(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "lines" && arg) {
    try { console.log(toolLines(arg).join("\n")); } catch (e) { console.error(e.message); process.exit(1); }
  } else if ((cmd === "check-listing" || cmd === "check-tree") && arg) {
    const problems = cmd === "check-listing" ? listingProblems(fs.readFileSync(arg, "utf8")) : treeProblems(arg);
    for (const p of problems) console.log(p);
    process.exit(problems.length ? 1 : 0);
  } else {
    console.error("usage: node root-tools.mjs lines <arm64|amd64> | check-listing <file> | check-tree <folder>");
    process.exit(2);
  }
}
