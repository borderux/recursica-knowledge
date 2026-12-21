# Porting the adapter dev

Permanent ID: `adapter-dev`. Until the folders and installs move to it, the files and the installs use `porter`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

The adapter dev ports a change released in the golden Recursica adapter (Mantine v8) to the MUI v7, Beam
and Angular Material adapters, and opens one pull request per adapter for a person to review.
**The adapter dev needs room to build three adapters, a GitHub token that cannot merge, and a trigger.**

## What the adapter dev needs

| | |
|---|---|
| Subagent dispatch | `porter-adapter` registered, and a platform where one agent starts another. |
| Room | Each port runs Storybook, a browser, adapter-tester and a build. Three at once ran a 32 GB laptop out of memory, so a session runs the ports one at a time. Give each port about 12 GB. On the cluster each port is a capped job on a job runner. |
| Time | A port, with the full adapter-tester suites, can run for hours. A platform turn limit below that needs the job runner. |
| Tooling in the port's environment | Node 20+, git, the GitHub CLI or the GitHub API, and the browser adapter-tester uses. The cluster's port-job image has Node, git, the GitHub CLI and the browsers. |
| A GitHub token | Contents and Pull requests on the three target adapters only. No access to the Mantine adapter, and no merge rights. The token, not the prompt, is what stops a merge. |
| Rulesets | `main` on each target adapter needs a pull request and an approval, with an empty bypass list. A token acts as the person who made the token. |
| A trigger | A person naming a release tag, or the cluster's release watcher. |
| A harness, if one runs the ports | `portable/harness/agents/porter-adapter.md`, which the knowledge MCP server serves with `agent_prompt` and the target `harness`. Code gives the reference package and each document's text in the message, applies the reply's edits, runs the checks, commits and writes the report. The adapter dev's own prompt has no harness build: code dispatches. |
| A harness, if one makes a new Kobo (a prototype starter) | `portable/harness/agents/porter-starter.md`, served the same way. It has no other build. Code gives the starter package and the target adapter's usage documents in the message, copies the golden starter, sets the dependencies, writes the reply's files, runs the checks, commits on a local branch and writes the report. The new starter is never published: a person decides where it lives. |
| A harness, if one reads an adapter's release notes for a prototype repository | `portable/harness/agents/porter-release.md`, served the same way. It has no other build. The adapter updater gives each release-notes entry's text and the components the prototype repository imports in the message. The model replies with one JSON object: each entry in plain words, the entry's kind, a score from 0 to 1 for how likely the entry breaks a prototype, and a quote from the entry. Code drops a score whose quote is not in the entry's text, and posts the result to people. |

## Differences from the manual process

- Repositories are cloned over HTTPS with the job's token, not over SSH.
- On CircleChat, each port runs in a container, so the Storybook port rule matters only inside
  one container. The rule stays, because a session on one machine still needs the rule.
