#!/usr/bin/env node
/**
 * Fail a pull request that adds no changeset, or adds one that releases nothing.
 *
 * Every pull request releases, so every pull request adds a changeset under `.changeset/`, and each
 * changeset it adds must name this package with a bump and say what changed:
 *
 *   ---
 *   "@recursica/knowledge": patch
 *   ---
 *
 *   What changed, in a sentence. This becomes the changelog line.
 *
 * An empty changeset, as `npx changeset --empty` writes, names no package and has no text. It
 * passes a check that only looks for a file, and the change then ships in someone else's release
 * with no changelog line. That happened once, so an empty changeset fails here, and so does one
 * with no text or a bump that is not patch, minor or major. The package publishes `scripts/`,
 * `docs/` and the top-level guides, so even a change that looks like tooling usually ships.
 *
 * `.changeset/README.md` and the `skill-bumps-*.json` files are not changesets: the JSON files
 * version skills, not the package.
 *
 * Dependabot writes no changeset, and its pull requests change only development packages and
 * workflow actions, which the package does not publish. So a pull request passes without one when
 * Dependabot opened it and Dependabot wrote every commit in it. GitHub sets the opener's login, and
 * no person can register a login that ends in `[bot]`. A branch name proves nothing, so the check
 * never reads it. Once a person adds a commit, the rule applies again.
 *
 *   node scripts/check-changesets.mjs --base <ref> [--opened-by <login>]
 *       the changesets added in <ref>...HEAD. <login> is the pull request's opener, from GitHub.
 *
 * Exit: 0 clean, 2 no changeset or a changeset that is not allowed, 1 usage or git failure.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUMPS = new Set(["patch", "minor", "major"]);
const DEPENDABOT = "dependabot[bot]";
const DEPENDABOT_EMAIL = "49699333+dependabot[bot]@users.noreply.github.com";
const ENTRY = /^\s*(["']?)([^"':\s][^"':]*)\1\s*:\s*(\S+)\s*$/;

/** True for a path under .changeset/ that is a changeset. */
export function isChangeset(file) {
  return /^\.changeset\/[^/]+\.md$/.test(file) && file !== ".changeset/README.md";
}

/**
 * What is wrong with one changeset's text, as sentences. `pkg` is the package's name. An empty
 * list means the changeset releases `pkg` with a bump and a note.
 */
export function changesetProblems(text, pkg) {
  const m = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)^---[ \t]*$\n?([\s\S]*)$/m);
  if (!m || text.slice(0, m.index).trim() !== "") return ["it has no `---` header naming the package"];
  const entries = m[1]
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.match(ENTRY));
  const out = [];
  if (entries.some((e) => !e)) out.push("its header has a line that is not `\"<package>\": <bump>`");
  const named = entries.filter(Boolean);
  if (named.length === 0) {
    out.push(`it is empty: it names no package. Name "${pkg}" with patch, minor or major`);
  }
  for (const [, , name, bump] of named) {
    if (name !== pkg) out.push(`it names "${name}", which is not this package, "${pkg}"`);
    if (!BUMPS.has(bump)) out.push(`its bump "${bump}" is not patch, minor or major`);
  }
  if (m[2].trim() === "") out.push("it says nothing about the change. Write the changelog line under the header");
  return out;
}

/** The changesets added in <base>...HEAD. */
export function addedChangesets(base, cwd = ROOT) {
  const out = execFileSync("git", ["diff", "--name-only", "--diff-filter=A", `${base}...HEAD`, "--", ".changeset/"], {
    cwd,
    encoding: "utf8",
  });
  return out.split("\n").filter(isChangeset);
}

/**
 * True when Dependabot opened the pull request and wrote every commit in <base>..HEAD. Merge commits
 * are left out: "Update branch" makes one, and so does GitHub for the commit CI checks out.
 */
export function isDependabotOnly(base, openedBy, cwd = ROOT) {
  if (openedBy !== DEPENDABOT) return false;
  const out = execFileSync("git", ["log", "--no-merges", "--format=%ae", `${base}..HEAD`], { cwd, encoding: "utf8" });
  const authors = out.split("\n").filter(Boolean);
  return authors.length > 0 && authors.every((email) => email === DEPENDABOT_EMAIL);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const base = args[0] === "--base" ? args[1] : undefined;
  const openedBy = args[2] === "--opened-by" ? args[3] : undefined;
  if (!base) {
    console.error("usage: check-changesets.mjs --base <ref> [--opened-by <login>]");
    process.exit(1);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).name;
  let files;
  let dependabotOnly;
  try {
    files = addedChangesets(base);
    dependabotOnly = isDependabotOnly(base, openedBy);
  } catch (e) {
    console.error(`git could not compare with ${base}: ${e.message}`);
    process.exit(1);
  }
  if (files.length === 0 && dependabotOnly) {
    console.log("✓ Dependabot opened this pull request and wrote every commit in it, so it needs no changeset.");
    process.exit(0);
  }
  if (files.length === 0) {
    console.log("✗ This pull request adds no changeset.");
    console.log(`Run \`npx changeset\`, choose a bump for ${pkg}, write what changed, and commit the file.`);
    process.exit(2);
  }
  let failed = false;
  for (const file of files) {
    // Read from HEAD, the commit the comparison is about, not from the working tree.
    const found = changesetProblems(execFileSync("git", ["show", `HEAD:${file}`], { cwd: ROOT, encoding: "utf8" }), pkg);
    if (found.length === 0) {
      console.log(`✓ ${file}`);
      continue;
    }
    failed = true;
    console.log(`✗ ${file}:`);
    for (const p of found) console.log(`  - ${p}`);
  }
  if (failed) {
    console.log(
      `Every changeset must name ${pkg} with patch, minor or major and say what changed. \`npx changeset --empty\` is not allowed: every pull request releases.`,
    );
    process.exit(2);
  }
}
