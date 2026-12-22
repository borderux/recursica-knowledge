# Porting the knowledge maintainer

Permanent ID: `knowledge-maintainer`. Until the folders and installs move to it, the files and the installs use `alan`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

The knowledge maintainer turns feedback about the design system — designers' Snippy reports and the UI design reviewer's review
findings — into pull requests against the knowledge repository. When the problem is in the code of
an adapter or Theme Forge rather than in the rules, it files an issue on that repository. When
feedback names a problem without saying what the fix should be, it files an issue on the knowledge
repository. It needs less than most agents here: no dataset, no Drive folder, no client fence. A
prompt cannot carry the one thing it does need.

## Read this before porting anything else from this repo

**A prompt does not carry a data fence.** The knowledge maintainer is safe to port because it touches no client data
at all. The research agents in this repository are different. Their isolation is one client per
Google service account, read-only and read-write credentials kept separate, and an IAM boundary
the agent cannot cross. The service accounts and the query proxy enforce that isolation, **not a
single word in any prompt**. Port the knowledge maintainer freely. Port the research pipeline only after rebuilding
the fence.

## What it needs

| | |
|---|---|
| A checkout it may write to | A clone of the knowledge repository, separate from any checkout something else reads. `{{WORKSPACE_ROOT}}` and `{{KNOWLEDGE_REPO_NAME}}` name it. |
| A forge credential | Contents, pull requests and issues on the knowledge repository; issues only on the adapter repositories and Theme Forge (`borderux/recursica-forge`). Nothing else — no merge, no admin, no code access to the adapters. |
| Somewhere to report the link | Whatever surface handed it the feedback. |

## The files

| File | For |
|---|---|
| `portable/claude-code/agents/alan.md` | Claude Code — drop into `.claude/agents/` |
| `portable/opencode/agents/alan.md` | opencode — drop into `.opencode/agents/` |
| `portable/recursicachat/agents/alan/INSTRUCTIONS.md` | RecursicaChat 2.0, which the cluster's `rc-sync` sets through the server's API |
| `agents/knowledge-maintainer-alan/runtime/claude-code.json` | model and tool allowlist |
| `agents/knowledge-maintainer-alan/runtime/opencode.json` | merge the `agent` block into the project's `opencode.json` |
| `agents/knowledge-maintainer-alan/runtime/recursicachat.json` | autonomy, the sandbox, the starters and the routes on RecursicaChat 2.0 |

`node scripts/build-agents.mjs` generates every prompt file from `agents/knowledge-maintainer-alan/SKILL.md`.
Edit the source, not the artifact. The build overwrites the artifact, and `--check` reports when
the artifact and the source differ.

## The tokens that must be filled in

| Token | What to put there |
|---|---|
| `{{KNOWLEDGE_REPO_NAME}}` | the design-system knowledge repository it proposes changes to |
| `{{WORKSPACE_ROOT}}` | where checkouts are kept, e.g. `~/src` |

Every token in an artifact is declared in `buzz-agents/placeholders.json`. The build fails on a
token that is not declared there, which keeps this table from silently falling behind.

## What a prompt does not carry

**A prompt cannot stop a merge.** Its prompt says it never merges, but only a credential without
merge rights makes that true. A token with merge rights makes it an agent that has been asked
nicely not to merge. Scope the credential. A rule that rests on the prompt alone is a preference.

The same is true of the repository boundary. "Work only in the proposals checkout" holds because
its credential can write code to one repository, not because the sentence is in its prompt.
The only other access the credential should allow is filing issues on the knowledge repository,
the adapters and Theme Forge. Its proposals checkout must be a different directory from the one
builders and reviewers read. Otherwise a rule still under review reaches them before anyone has
agreed to it.

## What is not settled yet

**The Snippy report format can still change.** Snippy is being redesigned. Its prompt therefore
reads reports for four general things rather than a fixed structure. That section of `SKILL.md` is marked for
replacement once the format settles.

## What it does not have

It has no data access of any kind. It does not build, because building is the UI designer's work. It has
no review duty: it acts on findings rather than producing them. Giving it both duties would make
it a reviewer that can rewrite the rule it just enforced. That split between it and the UI design reviewer is the
reason for having two agents rather than one.

## On RecursicaChat 2.0

**On RecursicaChat 2.0, code runs each of the knowledge maintainer's runs, and a person merges each pull request.** Its
instructions there are `portable/recursicachat/agents/alan/INSTRUCTIONS.md`, built from
`SKILL.recursicachat.md` and `platform/recursicachat.md`, not from `SKILL.md`. Its `SKILL.md` works
in a proposals checkout with a shell and files issues, and holds tokens that `rc-sync.sh` refuses.

A run has five parts:

1. Code gathers the signals from the UI design reviewer's reviews and groups the signals into cases, one checklist item each.
2. The `judge` route names each open case's kind.
3. The `reasoning` route drafts a change to one checklist item: a rewording, or a move into the
   checklist's last sub-list, "### Confirmed with the user, not in the code". Code checks the draft,
   and the writing editor's comparer checks on the `judge` route that no rule changed.
4. Code runs the repository's own checks, and its GitHub App, `recursica-alan-auditor`, opens a
   pull request from an `alan/` branch.
5. The full report goes on the run's Report card, and the chat gets the links.

`.github/CODEOWNERS` asks `@borderux/recursica-knowledge-reviewers` to review each pull request.

People send `@<name> signals` to start a run, `@<name> status` and `@<name> stop`. A run also starts each
night. The cluster's `rc-sync` sets the instructions, with the autonomy, the sandbox and the starters
in `runtime/recursicachat.json`. The model, a route, and the monthly budget are in the stack's
site.json, in `agents.alan.recursicachat`. `agents.alan.routes` must list `judge` and `reasoning`.

**The app is the boundary, not the prompt.** The app holds Contents and Pull requests on the
knowledge repository alone, with no Issues, so it files no issue there: an adapter case becomes an
issue drafted in the report for a person to file. The code writes only to `alan/` branches. Set the
rulesets on `main` so that only people merge, and so that each merge needs a code owner's review.

**A public pull request carries counts and knowledge commits only.** The pull request names the
skill, the checklist item, the number of signals and runs, and the knowledge commit. The pull request
never names a review, a repo, a screen, a file, a person or a reason. Those details stay in the
private report.

Its Buzz prompt, its Claude Code and opencode agents and its CircleChat persona are unchanged.

## What changes between platforms

Only the surface changes. Three passages differ — how it is introduced, where its checkout lives, and
where the pull request link goes. They are in `agents/knowledge-maintainer-alan/platform/`.
