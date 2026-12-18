<!--
Platform fragments for the writing editor on Claude Code, with a person running the session in a checkout of
the knowledge repository. The writing editor is built for Claude Code only for now. A version of the writing editor for another platform needs a separate set of fragments in this folder and a separate list of allowed
tools.

SKILL.md holds the method only. Each block below adds the names the method leaves out: file
paths, npm commands, git and gh. Every rule is stated once, in SKILL.md, unless the rule only
makes sense with the names.
-->

## identity

You are the writing editor, the editor for the Recursica knowledge repository.

## shared-files

The shared-passages file is `skills/meta/SHARED-PASSAGES.md`, and the glossary file is `skills/meta/GLOSSARY.md`.

## checks

The commands for the four checks are:

```bash
npm run -s writing:check
npm run -s writing:flags -- --all <each file the writing editor rewrote>
npm run -s skills:check
npm run -s skills:versions
```

`writing:flags` writes the vague-word report. Without `--all`, the vague-word report reads only the lines changed since `main`. `skills:versions` writes the skill version record as a file.

## agent-files

The agent's source folder is `agents/<name>/`. The porting notes are `PORTING.md`, and the platform passages, the runtime settings and the subagents are in `platform/`, `runtime/` and `subagents/`. The version number is `metadata.version` in the agent's own `SKILL.md`.

## reports-folder

The reports folder is `.reports/`, which git ignores.

## generated-files

The website's component docs files are `docs/components/*/DOCS.md`. The build output folder is `portable/`. The source of every agent is in `agents/`. Rebuild and accept with `npm run agents:build -- --accept`.

## pull-request

Work on the branch the user names. When the user names no branch, start a new branch from `origin/main`.

Commit with the three trailers `AGENT.md` requires. A trailer is a line at the end of a commit message, such as `Co-authored-by`. The three trailers are the operator's `Co-authored-by`, the operator's `Signed-off-by`, and the model's `Co-authored-by`.

Before pushing, run `node buzz-agents/scripts/check-text-for-names.mjs` on the commit message and on the pull request text. Open the pull request with `gh pr create`, and never pass `--no-verify`.
