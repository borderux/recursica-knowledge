import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { names, titleOf, write } from "./changeset-for-each-merge.mjs";

const PKG = "@example/knowledge";

/** A small repository with one release, then `merge(subject, files)` for each merge after it. */
function repo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "changesets-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // only this test's own settings: no signing, no hooks, and an invented author in its own files
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Person A",
    GIT_AUTHOR_EMAIL: "person-a@example.com",
    GIT_COMMITTER_NAME: "Person A",
    GIT_COMMITTER_EMAIL: "person-a@example.com",
  };
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { env, encoding: "utf8" });
  const merge = (subject, files) => {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(root, name);
      if (text === null) fs.rmSync(file);
      else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      }
    }
    git("add", "-A");
    git("commit", "-q", "-m", subject);
  };
  const pkg = (version, extra = {}) =>
    JSON.stringify({ name: PKG, version, ...extra });
  git("init", "-q", "-b", "main");
  merge("Start (#1)", {
    "package.json": pkg("0.1.0"),
    ".changeset/README.md": "# Changesets\n",
  });
  merge("Version Packages (#2)", { "package.json": pkg("0.2.0") });
  return { root, merge, pkg };
}
const changeset = (bump) => `---\n"${PKG}": ${bump}\n---\n\nA change.\n`;
const texts = (made) => made.map((m) => m.text);

test("a merge with no changeset gets a patch with the pull request's title; one with a changeset keeps its own", async (t) => {
  const { root, merge } = repo(t);
  merge("wip fix (#3)", { "a.md": "a" });
  merge("Add a rule (#4)", {
    "b.md": "b",
    ".changeset/add-a-rule.md": changeset("minor"),
  });
  merge("Pushed by hand", { "c.md": "c" });
  const asked = [];
  const made = await write(
    root,
    async (n) => (
      asked.push(n), n === 3 ? 'Fix the "label" rule: one word' : null
    ),
  );
  assert.deepEqual(asked, [3]);
  assert.deepEqual(texts(made), [
    'Fix the "label" rule: one word (#3)',
    "Pushed by hand",
  ]);
  assert.equal(
    fs.readFileSync(path.join(root, made[0].file), "utf8"),
    `---\n"${PKG}": patch\n---\n\nFix the "label" rule: one word (#3)\n`,
  );
  assert.match(made[0].file, /^\.changeset\/merge-[0-9a-f]{12}\.md$/);
});

test("right after a release nothing is written, so the release publishes and causes no other", async (t) => {
  const { root, merge, pkg } = repo(t);
  assert.deepEqual(await write(root), []);
  merge("Change (#3)", { "a.md": "a" });
  merge("Version Packages (#4)", {
    "package.json": pkg("0.2.1"),
    "CHANGELOG.md": "## 0.2.1\n",
  });
  assert.deepEqual(await write(root), []);
});

test("a change to package.json that keeps the version is no release", async (t) => {
  const { root, merge, pkg } = repo(t);
  merge("Change (#3)", { "a.md": "a" });
  merge("Add a script (#4)", {
    "package.json": pkg("0.2.0", { scripts: { version: "changeset version" } }),
  });
  assert.deepEqual(texts(await write(root)), [
    "Change (#3)",
    "Add a script (#4)",
  ]);
});

test("an empty changeset, an edited one, a skill's bump file and the folder's README don't count", async (t) => {
  const { root, merge } = repo(t);
  merge("One (#3)", { ".changeset/one.md": changeset("patch") });
  merge("Empty (#4)", { ".changeset/empty.md": "---\n---\n" });
  merge("Edit one (#5)", {
    ".changeset/one.md": `${changeset("patch")}More.\n`,
  });
  merge("Bump a skill (#6)", { ".changeset/skill-bumps-x.json": "{}" });
  merge("Readme (#7)", { ".changeset/README.md": "# Changesets, again\n" });
  assert.deepEqual(texts(await write(root)), [
    "Empty (#4)",
    "Edit one (#5)",
    "Bump a skill (#6)",
    "Readme (#7)",
  ]);
});

test("a changeset names the package in its frontmatter only", () => {
  assert.ok(names(changeset("major"), PKG));
  assert.ok(names(`---\n'${PKG}': patch\n---\n`, PKG));
  assert.ok(
    !names(`---\n"@example/other": patch\n---\n\n"${PKG}": patch\n`, PKG),
  );
  assert.ok(!names("no frontmatter", PKG));
});

test("a title is the commit's first line without its pull request's number", () => {
  assert.deepEqual(titleOf("Fix a rule (#12)"), {
    title: "Fix a rule",
    number: 12,
  });
  assert.deepEqual(titleOf('Revert "Fix a rule (#12)" (#13)'), {
    title: 'Revert "Fix a rule (#12)"',
    number: 13,
  });
  assert.deepEqual(titleOf("Fix #12"), { title: "Fix #12", number: null });
});
