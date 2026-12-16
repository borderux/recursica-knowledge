// The changeset check: a pull request adds a changeset, and every changeset it adds releases the
// package with a bump and a note. An empty one, as `npx changeset --empty` writes, fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { changesetProblems, isChangeset } from "./check-changesets.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-changesets.mjs");
const PKG = "@recursica/knowledge";
const GOOD = `---\n"${PKG}": patch\n---\n\nThe commit hooks refuse a personal email address.\n`;

test("a changeset that names the package with a bump and a note passes, quoted or not", () => {
  assert.deepEqual(changesetProblems(GOOD, PKG), []);
  assert.deepEqual(changesetProblems(`---\n'${PKG}': minor\n---\n\nA note.\n`, PKG), []);
  assert.deepEqual(changesetProblems(`---\r\n"${PKG}": major\r\n---\r\n\r\nA note.\r\n`, PKG), []);
});

test("an empty changeset, as `npx changeset --empty` writes it, fails", () => {
  const found = changesetProblems("---\n---\n", PKG);
  assert.ok(found.some((p) => p.startsWith("it is empty")), found.join("; "));
  assert.ok(found.some((p) => p.startsWith("it says nothing")), found.join("; "));
  // A note does not rescue a changeset that names no package.
  assert.ok(changesetProblems("---\n---\n\nOnly a workflow edit.\n", PKG).some((p) => p.startsWith("it is empty")));
});

test("no note, another package, a wrong bump, a bad header line or no header fails", () => {
  assert.deepEqual(changesetProblems(`---\n"${PKG}": patch\n---\n\n   \n`, PKG), [
    "it says nothing about the change. Write the changelog line under the header",
  ]);
  assert.match(changesetProblems(`---\n"other-package": patch\n---\n\nA note.\n`, PKG).join(), /not this package/);
  assert.match(changesetProblems(`---\n"${PKG}": huge\n---\n\nA note.\n`, PKG).join(), /not patch, minor or major/);
  assert.match(changesetProblems(`---\n"${PKG}": patch\nnonsense\n---\n\nA note.\n`, PKG).join(), /not `"<package>": <bump>`/);
  assert.match(changesetProblems("A note with no header.\n", PKG).join(), /no `---` header/);
});

test("only .changeset/*.md files other than the README are changesets", () => {
  assert.ok(isChangeset(".changeset/green-humans-relax.md"));
  for (const f of [".changeset/README.md", ".changeset/skill-bumps-branch.json", ".changeset/config.json", "docs/a.md", ".changeset/sub/a.md"]) {
    assert.ok(!isChangeset(f), f);
  }
});

// The script against a real repository: a base commit, then a branch that adds the given files.
function run(files, { openedBy, authors = ["a@example.com"] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-changesets-"));
  try {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "A", GIT_COMMITTER_EMAIL: "a@example.com" };
    const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" });
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.mkdirSync(path.join(dir, ".changeset"));
    fs.copyFileSync(SCRIPT, path.join(dir, "scripts", "check-changesets.mjs"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: PKG }));
    fs.writeFileSync(path.join(dir, ".changeset", "README.md"), "# Changesets\n");
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    git("switch", "-q", "-c", "work");
    fs.writeFileSync(path.join(dir, "change.txt"), "a change\n");
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    git("add", "-A");
    git("commit", "-q", "-m", "work", "--author", `A <${authors[0]}>`);
    for (const email of authors.slice(1)) git("commit", "-q", "--allow-empty", "-m", "more", "--author", `A <${email}>`);
    const opener = openedBy ? ["--opened-by", openedBy] : [];
    return spawnSync(process.execPath, ["scripts/check-changesets.mjs", "--base", "main", ...opener], { cwd: dir, encoding: "utf8" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("the script passes a pull request with a real changeset and fails one with none or an empty one", () => {
  const ok = run({ ".changeset/good.md": GOOD });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /✓ \.changeset\/good\.md/);

  const none = run({ ".changeset/skill-bumps-work.json": "{}\n" });
  assert.equal(none.status, 2);
  assert.match(none.stdout, /adds no changeset/);

  const empty = run({ ".changeset/good.md": GOOD, ".changeset/empty.md": "---\n---\n" });
  assert.equal(empty.status, 2, "one empty changeset fails the pull request even beside a good one");
  assert.match(empty.stdout, /✗ \.changeset\/empty\.md/);
  assert.match(empty.stdout, /--empty` is not allowed/);

  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" }).status, 1);
});

test("a pull request with no changeset passes only when Dependabot opened it and wrote every commit", () => {
  const bot = "49699333+dependabot[bot]@users.noreply.github.com";
  const ok = run({}, { openedBy: "dependabot[bot]", authors: [bot] });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /needs no changeset/);

  // A person's commit on Dependabot's branch, a person's pull request with Dependabot's commits, a
  // login that only looks like the bot's, and no opener at all: the rule applies to each.
  assert.equal(run({}, { openedBy: "dependabot[bot]", authors: [bot, "a@example.com"] }).status, 2);
  assert.equal(run({}, { openedBy: "someone", authors: [bot] }).status, 2);
  assert.equal(run({}, { openedBy: "dependabot", authors: [bot] }).status, 2);
  assert.equal(run({}, { authors: [bot] }).status, 2);

  // A changeset that Dependabot's pull request does add is still checked.
  assert.equal(run({ ".changeset/empty.md": "---\n---\n" }, { openedBy: "dependabot[bot]", authors: [bot] }).status, 2);
});
