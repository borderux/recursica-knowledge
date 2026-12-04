// Root's own Tailscale on a Mac: tailscaled, the daemon that runs as root, and tailscale, its command.
// Tailscale publishes no macOS program to pin outside its app, and Homebrew's copy belongs to the
// account that installed Homebrew, which could then change a program root runs. So kit/tailscale-mac.sh
// builds both programs from Tailscale's source, at the pinned commit, with Go's own macOS release:
//   - a build account with no other rights builds them, never root;
//   - root checks the two programs and copies them into ROOT_TOOLS_BIN (kit/root-tools.mjs);
//   - in a quiet window, with a person at the computer, root runs tailscaled install-system-daemon
//     from root's copy, which makes the daemon run that build.
//
// The pins:
//   - Tailscale's version, its release tag, and the full commit the tag names. The build fetches the
//     commit, and stops when the tag names another commit.
//   - Go's version, the one the commit's go.mod names, and the SHA-256 of each macOS archive, from
//     go.dev's own list: https://go.dev/dl/?mode=json&include=all
// To move to a newer release, change the version, the tag and the commit here. When the release's
// go.mod names a newer Go, change Go's version, both addresses and both hashes too.
//
//   node kit/tailscale-mac.mjs lines <arm64|amd64>
//     prints one "<key> <value>" line for each pin kit/tailscale-mac.sh reads, after pinProblems.
//   node kit/tailscale-mac.mjs check-go-listing <names file> <kinds file>
//     checks Go's archive before anything is unpacked (goListingProblems): the names from tar -tzf,
//     and the first letter of each tar -tzvf line. Prints each problem and exits 1 on any.
//   node kit/tailscale-mac.mjs check-version <file> <version> <commit>
//     checks what tailscale version or tailscaled --version printed against the version and commit
//     kit/tailscale-mac.sh read from the pins (versionProblems). Prints each problem and exits 1 on any.
import fs from "node:fs";
import { isMain } from "./main-module.mjs";
import { ROOT_TOOLS_BIN, ROOT_TOOLS_DIR } from "./root-tools.mjs";

export const TAILSCALE_CLI = `${ROOT_TOOLS_BIN}/tailscale`;
export const TAILSCALED = `${ROOT_TOOLS_BIN}/tailscaled`;
// The inputs of the installed build, and the SHA-256 of each program.
export const TAILSCALE_RECORD = `${ROOT_TOOLS_DIR}/tailscale.build`;
// The steps a person runs, as root, from root's copy of the kit.
export const TAILSCALE_STEPS = "sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh";
// What the update job (cluster/updates.mjs) reads on a Mac: root's build's version, and Tailscale's
// newest release. A new release waits 7 days, then posts once, with the pins to move and the steps.
export const TAILSCALE_NOTICE = {
  name: "Tailscale", repo: "tailscale/tailscale", bin: TAILSCALE_CLI, args: ["version"], pin: "tailscale", mac: true,
  say: (u) => `Tailscale ${u.version} is out, and root's build on this computer is ${u.installed}. Move the pins in circlechat/kit/tailscale-mac.mjs to ${u.version} by pull request: the version, its tag and the full commit the tag names, and, when the release's go.mod names a newer Go, Go's version and both archives' SHA-256 from go.dev. Once root's copy of the kit has the change, at the computer: ${TAILSCALE_STEPS} build. Then, in a quiet window: ${TAILSCALE_STEPS} swap. The swap restarts tailscaled, so the tailnet drops for a few seconds.`,
};
// The build account: hidden, no shell, no password, a group of its own, in no other group. Its home
// is the folder it builds in, its own, mode 700.
export const BUILD_ACCOUNT = "_tailscale_build";
export const BUILD_HOME = "/opt/tailscale-build";

const goArchive = (version, arch, sha256) => ({ url: `https://go.dev/dl/go${version}.darwin-${arch}.tar.gz`, sha256 });

export const TAILSCALE = {
  version: "1.104.7",
  tag: "v1.104.7",
  commit: "cbc74fe48ef1b1649f69a4d9a602319427e25102",
  repo: "https://github.com/tailscale/tailscale.git",
  go: {
    version: "1.27.4",
    archives: {
      arm64: goArchive("1.27.4", "arm64", "91a44a2b8a716600ad94a4f143e156116620db8828086a6e3602291be9bd0bb4"),
      amd64: goArchive("1.27.4", "amd64", "2b799377704ef12db39bd254995d5c348c9cc8d86562ca817724390e56c38f43"),
    },
  },
};

/** The version Tailscale's programs print as their long version: 1.104.7-tcbc74fe48. */
export const longVersion = (t = TAILSCALE) => `${t.version}-t${t.commit.slice(0, 9)}`;

/** The problems with the pins: each value has its shape, and the tag, addresses and archives agree. */
export function pinProblems(t = TAILSCALE) {
  const p = [];
  if (!/^\d+\.\d+\.\d+$/.test(t.version ?? "")) p.push("the version is not x.y.z");
  if (t.tag !== `v${t.version}`) p.push(`the tag is not v${t.version}`);
  if (!/^[0-9a-f]{40}$/.test(t.commit ?? "")) p.push("the commit is not a full 40-digit commit");
  if (t.repo !== "https://github.com/tailscale/tailscale.git") p.push("the repository is not Tailscale's own on GitHub");
  if (!/^1\.\d+\.\d+$/.test(t.go?.version ?? "")) p.push("Go's version is not 1.y.z");
  for (const arch of ["arm64", "amd64"]) {
    const a = t.go?.archives?.[arch];
    if (!a) { p.push(`Go has no ${arch} archive`); continue; }
    if (a.url !== `https://go.dev/dl/go${t.go.version}.darwin-${arch}.tar.gz`) p.push(`Go's ${arch} address is not go.dev's for Go ${t.go.version}`);
    if (!/^[0-9a-f]{64}$/.test(a.sha256 ?? "")) p.push(`Go's ${arch} SHA-256 is not 64 hex digits`);
  }
  return p;
}

/** The lines kit/tailscale-mac.sh reads for one Mac's processor: arm64, or amd64 for an Intel Mac. */
export function pinLines(arch, t = TAILSCALE) {
  const problems = pinProblems(t);
  if (problems.length) throw new Error(`kit/tailscale-mac.mjs: ${problems.join("; ")}`);
  const go = t.go.archives[arch];
  if (!go) throw new Error(`Go has no pinned archive for ${arch}`);
  return [
    ["version", t.version], ["tag", t.tag], ["commit", t.commit], ["long", longVersion(t)], ["repo", t.repo],
    ["go_version", t.go.version], ["go_url", go.url], ["go_sha256", go.sha256],
    ["build_account", BUILD_ACCOUNT], ["build_home", BUILD_HOME],
  ].map(([k, v]) => `${k} ${v}`);
}

/**
 * The problems with Go's archive, before anything is unpacked. names: tar -tzf's lines. kinds: the
 * first letter of each tar -tzvf line, one per line. Go's release holds only folders and plain files,
 * all in go/. tar prints a name with a letter outside ASCII as backslash escapes, so a backslash passes.
 */
export function goListingProblems(names, kinds) {
  const n = String(names).split("\n").filter(Boolean), k = String(kinds).split("\n").filter(Boolean);
  const p = [];
  if (!n.length) p.push("the archive lists no names");
  if (n.length !== k.length) p.push(`the archive lists ${n.length} names and ${k.length} kinds`);
  for (const name of n) {
    if (!/^go(\/[^/\x00-\x1f\x7f]+)*\/?$/.test(name) || name.split("/").some((part) => part === "." || part === ".."))
      p.push(`the archive holds a name outside its go folder: ${JSON.stringify(name)}`);
  }
  const odd = k.filter((c) => c !== "-" && c !== "d");
  if (odd.length) p.push(`the archive holds ${odd.length} entries that are neither a plain file nor a folder (${[...new Set(odd)].join(" ")})`);
  return p;
}

/**
 * The problems with what tailscale version or tailscaled --version printed: the pinned version, then
 * the pinned commit, then the long version.
 *   1.104.7
 *     tailscale commit: cbc74fe48ef1b1649f69a4d9a602319427e25102
 *     long version: 1.104.7-tcbc74fe48
 */
export function versionProblems(text, t = TAILSCALE) {
  const lines = String(text).split("\n").map((l) => l.trim());
  const p = [];
  if (lines[0] !== t.version) p.push(`the program says it is ${JSON.stringify(lines[0] ?? "")}, not ${t.version}`);
  if (!lines.includes(`tailscale commit: ${t.commit}`)) p.push(`the program names no commit ${t.commit}`);
  if (!lines.includes(`long version: ${longVersion(t)}`)) p.push(`the program's long version is not ${longVersion(t)}`);
  return p;
}

if (isMain(import.meta.url)) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const report = (problems) => { for (const p of problems) console.log(p); process.exit(problems.length ? 1 : 0); };
  if (cmd === "lines" && a) {
    try { console.log(pinLines(a).join("\n")); } catch (e) { console.error(e.message); process.exit(1); }
  } else if (cmd === "check-go-listing" && a && b) {
    report(goListingProblems(fs.readFileSync(a, "utf8"), fs.readFileSync(b, "utf8")));
  } else if (cmd === "check-version" && a && b && c) {
    report(versionProblems(fs.readFileSync(a, "utf8"), { version: b, commit: c }));
  } else {
    console.error("usage: node tailscale-mac.mjs lines <arm64|amd64> | check-go-listing <names file> <kinds file> | check-version <file> <version> <commit>");
    process.exit(2);
  }
}
