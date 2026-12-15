#!/usr/bin/env node
/**
 * Gives every merge since the last release a changeset, so every merge to main releases.
 *
 * Changesets releases only what a changeset describes, so a merge without one reached main and no
 * release said so. `release.yml` runs this script on main, before the Changesets action. For each
 * merge since the last release that added no changeset for the package, it writes
 * `.changeset/merge-<commit>.md`: a patch, with the pull request's title as its text. The files are
 * never committed to main. The action turns them into the release's changelog entries.
 *
 * The last release is the newest commit on main that changed the version in package.json: the merged
 * "Version Packages" pull request. Right after it there is no merge to describe, the script writes
 * nothing, and the action publishes. That is also what stops a release from causing another one.
 *
 * An empty changeset (`changeset --empty`) names no package, so its merge gets a patch too.
 *
 * Usage, in a full clone (fetch-depth: 0):
 *   node scripts/changeset-for-each-merge.mjs
 * With GITHUB_TOKEN and GITHUB_REPOSITORY set, a title comes from the pull request, since the
 * commit's first line can differ from it. Without them, or when GitHub doesn't answer, the title is
 * the commit's first line.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHANGESET = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;

const gitIn =
  (root) =>
  (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    }).trimEnd();

/** Whether a changeset's frontmatter gives the package a bump. */
export function names(text, pkg) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return front.split("\n").some((line) => {
    const m = /^\s*["']?([^"':]+)["']?\s*:\s*(patch|minor|major)\s*$/.exec(
      line,
    );
    return m?.[1] === pkg;
  });
}

/** A commit's first line as a title, and its pull request's number when the line ends with one. */
export function titleOf(subject) {
  const m = /^(.*?)\s*\(#(\d+)\)$/.exec(subject.trim());
  return m
    ? { title: m[1], number: Number(m[2]) }
    : { title: subject.trim(), number: null };
}

/** The commits on main after the last release, oldest first. */
export function sinceRelease(git) {
  const versionAt = (commit) => {
    try {
      return JSON.parse(git("show", `${commit}:package.json`)).version;
    } catch {
      return undefined;
    }
  };
  const touched = git(
    "log",
    "--first-parent",
    "--format=%H",
    "--",
    "package.json",
  )
    .split("\n")
    .filter(Boolean);
  const release = touched.find((c) => versionAt(c) !== versionAt(`${c}^1`));
  if (!release) throw new Error("no commit on main changed the version");
  return git("rev-list", "--first-parent", "--reverse", `${release}..HEAD`)
    .split("\n")
    .filter(Boolean);
}

/** The commits that added no changeset for the package. */
export function uncovered(git, commits, pkg) {
  return commits.filter((c) => {
    const added = git(
      "diff",
      "--name-only",
      "--diff-filter=A",
      "--no-renames",
      `${c}^1`,
      c,
      "--",
      ".changeset",
    )
      .split("\n")
      .filter((f) => CHANGESET.test(f));
    return !added.some((f) => names(git("show", `${c}:${f}`), pkg));
  });
}

/** Writes the missing changesets in `root` and returns them: `{ file, text }`. */
export async function write(root, prTitle = async () => null) {
  const git = gitIn(root);
  const { name } = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8"),
  );
  const made = [];
  for (const commit of uncovered(git, sinceRelease(git), name)) {
    const { title, number } = titleOf(git("show", "-s", "--format=%s", commit));
    const said = ((number && (await prTitle(number))) || title)
      .replace(/\s+/g, " ")
      .trim();
    const text = number ? `${said} (#${number})` : said;
    const file = `.changeset/merge-${commit.slice(0, 12)}.md`;
    fs.writeFileSync(
      path.join(root, file),
      `---\n${JSON.stringify(name)}: patch\n---\n\n${text}\n`,
    );
    made.push({ file, text });
  }
  return made;
}

/** A pull request's title from GitHub, or null when it can't be read. */
async function fromGitHub(number) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !repo) return null;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/pulls/${number}`,
      {
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    return res.ok ? ((await res.json()).title ?? null) : null;
  } catch {
    return null;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const made = await write(ROOT, fromGitHub);
  if (!made.length)
    console.log("✓ Every merge since the last release has a changeset.");
  for (const m of made) console.log(`+ ${m.file}: patch, ${m.text}`);
}
