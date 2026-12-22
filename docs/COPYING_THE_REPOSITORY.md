# Copying this repository

This guide is for a team that keeps its own copy of this repository on another GitHub organization or on a GitHub Enterprise Server. The copy runs the workflows in `.github/workflows/`, and some of those workflows only make sense in `borderux/recursica-knowledge`. A copy turns those workflows off once, in `.github/CONFIG.json`, and keeps every workflow file unchanged, so a sync with upstream does not conflict on those files.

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

## Turn off the workflows only this repository needs

Set the switches in `.github/CONFIG.json` once, when the copy is made, and commit the file. `.github/CONFIG.schema.json` says what each switch runs and what to set the switch to in a copy.

**A switch does not get a workflow past an action policy.** A server that allows only some actions rejects a workflow that names a blocked action, even in a job that a switch turns off. The run fails at once with "not allowed". On such a server, delete `release.yml`, which names `changesets/action`, and keep the deletion on each merge from upstream, as "Sync with upstream" describes below.

## Set the runner label

Every job runs on the label in the `WORKFLOW_RUNS_ON` repository variable, which has no default. Set the variable once, under **Settings > Secrets and variables > Actions > Variables**, to the label of the copy's runners. This repository sets the variable to `ubuntu-latest`. With the variable unset, `runs-on` is empty and every run fails on the `runs-on` line, instead of waiting in the queue for a runner that never comes. The runner label is a variable and not a switch in `.github/CONFIG.json`, because a job cannot read a file before the job has a runner.

## What the copy's server needs

- a runner with the label that `WORKFLOW_RUNS_ON` names
- the actions the workflows name: `actions/checkout`, `actions/setup-node`, and `changesets/action` in `release.yml`
- network access to download Node.js and npm packages

## CODEOWNERS and secrets

**`.github/CODEOWNERS` names an upstream team.** The copy's server marks each rule that names a missing team as invalid and requests no review. A CODEOWNERS file cannot be made conditional, so replace the team with a team in the copy, or delete the file.

**The `LOCAL_REDACTIONS_JSON` secret holds the client and participant names** that the name checks in `checks.yml` read. Without the secret, the email, phone and structural rules still run, and the log says the name rules did not. [buzz-agents/NAMES-LIST.md](../buzz-agents/NAMES-LIST.md) says what goes in the list.

## Sync with upstream

A copy syncs with an upstream release, never with upstream's `main`. A release tag, such as `@recursica/knowledge@0.13.0`, holds no pending changesets, because the "Version Packages" pull request consumes every pending changeset in the commit that gets the tag. So `.changeset/` in a copy holds only the copy's own changesets.

**The copy's `CHANGELOG.md` and the copy's `version` in `package.json` belong to the copy.** The copy keeps both on every sync, so the copy's version and changelog drift from upstream's and stay independent. The sync itself is one entry in the copy's changelog.

```bash
git fetch upstream --tags
git switch -c sync-upstream-0.13.0
git merge "@recursica/knowledge@0.13.0"
```

1. **Keep the copy's changelog and version.** Run `git checkout --ours CHANGELOG.md`. In `package.json`, keep the copy's `version` line and take upstream's other changes.
2. **Rebuild `portable/`** with `npm run agents:build`. The files under `portable/` are build outputs, so resolve a conflict in `portable/` by rebuilding, never by picking a side.
3. **Keep a deletion with `git rm`.** When the copy deleted a file, such as `release.yml`, and upstream changed the file, git reports a modify/delete conflict. Run `git rm <file>` to keep the file deleted.
4. **Commit the merge with a merge commit, and never squash.** A squash loses the upstream commits, and the next sync conflicts on every line the squash touched. Expect the pre-commit hook's prettier run to reformat merged files.
5. **Add a changeset** with `npx changeset` that names the release, such as "Synced with upstream `@recursica/knowledge` 0.13.0." Open a pull request in the copy.

**Version the copy with `npx changeset version`**, on a branch, in a pull request, whenever the copy wants a version. Never run `npm run version` in a copy: that script also writes upstream's skill versions into each skill's frontmatter, which conflicts with every upstream release.

**Take one upstream fix before a release** with `git cherry-pick <commit>`. Delete any changeset the commit adds, so the copy's changelog does not repeat the entry when the release arrives. Add the copy's own changeset that names the fix.

## Send a change back to upstream

Open the pull request from a fork on github.com, not from the copy. Before the first commit, set `git config user.email` to the GitHub no-reply address. `commit-emails.yml` fails a pull request with any other address, and a rewrite after a push leaves the old commit fetchable by its id. The rest of the rules for a pull request are in [AGENT.md](../AGENT.md).
