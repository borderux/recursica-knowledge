# Porting the writing editor

Permanent ID: `writing-editor`. Until the folders and installs move to it, the files and the installs use `edie`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

The writing editor rewrites the Recursica knowledge to follow `WRITING.md` and opens a pull request. The writing editor touches no client data. **The writing editor needs a checkout of this repository, a credential that can push a branch and open a pull request, and a platform that lets one agent dispatch another.**

## What the writing editor needs

| | |
|---|---|
| A checkout of this repository | The writing editor edits files in the checkout and runs `npm run writing:check`, `writing:flags`, `skills:check` and `agents:build`. Node 20 or newer, and `npm install` run once. |
| Git and `gh` | To push a branch and open a pull request. The credential needs no merge rights. |
| The comparer | `comparer` must be installed beside the writing editor, and the platform must let one agent dispatch another. |

## What is provided

| File | For |
| --- | --- |
| `portable/claude-code/agents/edie.md` | Claude Code: copy into `.claude/agents/`, or run `npm run agents:install` |
| `portable/claude-code/agents/comparer.md` | The comparer, in the same folder |
| `agents/writing-editor-edie/runtime/claude-code.json` | The model and the tool list, and the reason for each |

`node scripts/build-agents.mjs` generates both prompt files from `agents/writing-editor-edie/`. Edit the source in `agents/writing-editor-edie/`, not the generated files.

## The property that has to survive a port

**The comparer has no write tools.** A comparer that can edit the file the comparer checks can make a lost rule disappear instead of reporting the lost rule. On Claude Code, the `tools:` line in the comparer's front matter keeps the comparer read-only. On a platform without a per-agent tool list, the property rests on the prompt alone.

**The writing editor never merges.** Give the writing editor a credential with no merge rights. The writing editor's instructions say to never merge, and only the credential makes that true.

## Only on Claude Code for now

The writing editor has no Buzz or CircleChat version yet. Each surface needs a separate set of platform fragments in `agents/writing-editor-edie/platform/` and a target in the front matter of `agents/writing-editor-edie/SKILL.md`.
