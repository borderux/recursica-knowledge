# Copying this repository

This guide is for a team that keeps its own copy of this repository on another GitHub organization or on a GitHub Enterprise Server. The copy runs the workflows in `.github/workflows/`, and some of those workflows only make sense in `borderux/recursica-knowledge`. A guard on each of those workflows turns the workflow off in a copy, so the copy keeps every file unchanged and merges upstream changes without conflicts.

## Fork or copy

**Fork when the copy can be public and lives on github.com.** A fork of a public repository is always public, and GitHub cannot fork a repository to another server.

**Copy when the copy must be private or lives on another server.** A copy is a new repository that starts from this repository's history.

## Make a copy

1. Create an empty repository on the copy's server.
2. Clone this repository, and add the copy as a second remote:

   ```bash
   git clone https://github.com/borderux/recursica-knowledge.git
   cd recursica-knowledge
   git remote rename origin upstream
   git remote add origin <the copy's URL>
   git push -u origin main
   ```

3. Run `npm install`. The install turns on the commit hooks in `.husky/`.
4. Turn on `rerere`, so git repeats a conflict resolution on the next merge from upstream:

   ```bash
   git config rerere.enabled true
   ```

## Turn upstream-only workflows back on

Each upstream-only workflow runs only when the repository is `borderux/recursica-knowledge` or when a repository variable is `true`. Set a variable in the copy's settings, under **Secrets and variables > Actions > Variables**.

| Variable                  | Set to `true` to run                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RECURSICA_RELEASES`      | `release.yml`, `release-reminder.yml`, and the steps "Every pull request adds a changeset that releases" and "Every changed skill has a version bump" in `checks.yml` |
| `RECURSICA_COMMIT_EMAILS` | `commit-emails.yml`                                                                                                                                                   |

Leave `RECURSICA_RELEASES` unset unless the copy publishes under a package name of its own. `release.yml` publishes the package named in `package.json`, and a copy must never publish `@recursica/knowledge`. `release-reminder.yml` mentions the upstream reviewers team, so a copy that turns the reminder on changes the team in the reminder's comment.

Leave `RECURSICA_COMMIT_EMAILS` unset in a private copy. The check protects the email addresses that a public repository publishes, and the authors of a private copy use work addresses.

**A guard does not get a workflow past an action policy.** A server that allows only some actions rejects a workflow that names a blocked action, even in a job whose guard is false. The run fails at once with "not allowed". On such a server, delete `release.yml`, which names `changesets/action`, and keep the deletion on each merge from upstream, as "Merge upstream changes" describes below.

## What the copy's server needs

The other workflows run in every copy. They need:

- a runner with the `ubuntu-latest` label
- the actions the workflows name: `actions/checkout` and `actions/setup-node`
- network access to download Node.js and npm packages

## CODEOWNERS and secrets

**`.github/CODEOWNERS` names an upstream team.** The copy's server marks each rule that names a missing team as invalid and requests no review. A CODEOWNERS file cannot be made conditional, so replace the team with a team in the copy, or delete the file.

**The `LOCAL_REDACTIONS_JSON` secret holds the client and participant names** that the name checks in `checks.yml` read. Without the secret, the email, phone and structural rules still run, and the log says the name rules did not. [buzz-agents/NAMES-LIST.md](../buzz-agents/NAMES-LIST.md) says what goes in the list.

## Merge upstream changes

```bash
git fetch upstream
git merge upstream/main
```

- **Merge with a merge commit, and never squash.** A squash loses the upstream commits, and the next merge conflicts on every line the squash touched.
- **Keep a deletion with `git rm`.** When the copy deleted a file, such as `release.yml`, and upstream changed the file, git reports a modify/delete conflict. Run `git rm <file>` to keep the file deleted.
- **Rebuild `portable/` after the merge** with `npm run agents:build`. The files under `portable/` are build outputs, so resolve a conflict in `portable/` by rebuilding, never by picking a side.
- **Expect the pre-commit hook to reformat merged files.** The hook runs prettier on the staged files, so the merge commit can include formatting changes.

## Send a change back to upstream

Open the pull request from a fork on github.com, not from the copy. Before the first commit, set `git config user.email` to the GitHub no-reply address. `commit-emails.yml` fails a pull request with any other address, and a rewrite after a push leaves the old commit fetchable by its id. The rest of the rules for a pull request are in [AGENT.md](../AGENT.md).
