# Porting Betty

Name: **Betty**, job: **UI designer**, shown as Betty (UI designer). The handle stays `betty`. [NAMES.md](../NAMES.md) lists every agent's name and job.

Betty is portable for the same reason Barb and Alan are: **she needs no client data and no data fence.**
She reads two repositories, runs `npm` and `git`, dispatches her twelve specialists and Barb, and
opens a pull request, and does nothing more.

## The absence that makes her portable

Betty has no BigQuery access and no Drive access, and she must not be given any.

Where research exists, it reaches her through Claire — who holds one client's fence — as
findings she quotes by id. That indirection is not a convenience. It is what lets a **single**
Betty serve every client without ever being inside more than one client's data. It is also the
reason she does not need the per-client instancing the research pipeline requires.

**Giving Betty her own credentials to "simplify" this builds exactly what the fence exists to
prevent**, and nothing warns about it. Port her freely. Do not give her a data
grant to save a message.

## What is provided

| File | For |
| --- | --- |
| `portable/claude-code/agents/betty.md` | Claude Code — drop into `.claude/agents/` |
| `portable/claude-code/agents/{barb,checker,feisty}.md` | Barb, who reviews what Betty builds — same directory, all three |
| `portable/claude-code/agents/betty-*.md` | Her twelve specialists for Claude Code, in the same directory. Betty dispatches each one with Task to propose one part of the design plan, in the order `platform/session.md` gives. Each one holds `Read` alone and reads the skills from the knowledge checkout. |
| `agents/ui-designer-betty/runtime/claude-code.json` | model, tool allowlist, and why each absence is deliberate |
| `portable/recursicachat/agents/betty/INSTRUCTIONS.md` | RecursicaChat 2.0: see below |
| `agents/ui-designer-betty/runtime/recursicachat.json` | her autonomy, sandbox and starters on RecursicaChat 2.0 |
| `portable/harness/agents/betty-*.md` | Her twelve specialists for a harness, such as `betty-frame` for the app's shell. The knowledge MCP server serves each with `agent_prompt` and the target `harness`. Code gives each one a slice of the brief, the design plan and the research in the message. `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states` and `betty-responsive` are written in full. The other seven are scaffolds until each harness pass is built. |

The prompt files are generated from `agents/ui-designer-betty/SKILL.md` by
`node scripts/build-agents.mjs`. Edit the source, not the artifact. The build overwrites the
artifact, and `--check` reports whether the two have diverged.

**Register the knowledge MCP server.** The skills name every option the way the design system
does. Betty looks up the adapter's name for each option with the `component_api` tool of the
knowledge MCP server, `tools/knowledge-mcp/server.mjs` in this repository. Register the server as
`recursica-knowledge`. The tool takes the project's folder, so the server needs no working
directory. On Claude Code, `npm run mcp:install` registers the server, and
`npm run agents:install` runs that step too. Without the server, Betty reads the adapter's API
from the installed package instead.

The old `@recursica/mcp` package is retired. That package kept a separate copy of the knowledge,
which drifted from the skills. The package also recognized only the Mantine and MUI adapters.

**Her twelve specialists are required on Claude Code.** Betty makes the design plan with the twelve specialists before she builds. Installing Betty without the twelve `betty-*.md` files leaves her with a design plan she cannot make. `npm run agents:install` installs all twelve with her.

**Barb is required.** Betty's review tiers assume she exists. Installing Betty
without `barb`, `checker` and `feisty` leaves her with a prompt that describes a review she
cannot run. A user cannot tell that missing review apart from a review that found nothing.

## The tokens that must be filled in

The artifacts deliberately still contain `{{TOKEN}}` markers. They are per-installation values
and guessing them would be wrong.

| Token | What to put there |
| --- | --- |
| `KNOWLEDGE_REPO_NAME` | Bare name of this repository's checkout — where `skills/`, `scripts/screen-skill-manifest.mjs` and the name checker live. |
| `WORKSPACE_ROOT` | The directory the checkouts sit under. Session targets only; the Buzz prompt hard-codes `~/.buzz/REPOS`. |

## On Grok Build

Betty ships in the Grok marketplace plugin as `recursica:betty`, and dispatches `recursica:barb`.
The plugin is installed from a marketplace, so no install step fills in `{{WORKSPACE_ROOT}}`.
`platform/grok.md` points her at the plugin's install folder for the knowledge checkout, and at
the session's working directory for the target repository. The plugin starts the
`recursica-knowledge` MCP server for her.

**Grok allows one level of subagents by default.** Betty dispatches Barb, and Barb dispatches her
checkers, so the chain needs two levels. Set `[subagents] max_depth = 2` in `~/.grok/config.toml`.
Grok reads this setting only from the user's own config, so the plugin cannot set the depth.

## On RecursicaChat 2.0

**On RecursicaChat 2.0, Betty works through the brief stage.** Her instructions there are
`portable/recursicachat/agents/betty/INSTRUCTIONS.md`, built from `SKILL.recursicachat.md` and
`platform/recursicachat.md`, not from `SKILL.md`. Her `SKILL.md` is a builder with a shell, a knowledge
checkout and a repo, and a chat reply of hers on RecursicaChat has one tool, propose_plan, for posting a task list. The cluster's `rc-sync` sets
the instructions, with the autonomy, the sandbox and the starters in `runtime/recursicachat.json`, and the
model, a route, and the monthly budget in the stack's site.json (`agents.betty.recursicachat`).

People work with her through three messages: `@betty brief <design slug>` starts the brief stage or picks
it up, `@betty status` says where it is, and `@betty stop` stops it at the
next step. In the brief stage she pins the inputs, makes the facts sheet, asks each conflict as a
"Needs you" question with its options as buttons, writes the brief, and asks people to approve it. The
design plan and the prototype stages come later, and her instructions say so.

The fence on RecursicaChat 2.0 rests on these settings, each held outside the prompt:

| Setting | How the setting holds |
|---|---|
| **No tools in a chat reply** | Her chat replies hold no tool that reads or writes a repo. |
| **Her two GitHub Apps** | One reads the research repo and the artifact repos. The other writes only to prototype repos. No key or token reaches her sandbox, the server or a prompt. |
| **Reviewed research only** | She reads only reviewed findings and personas from the research repo, and only their ids, titles, summaries, goals and frustrations. Never a quote or a transcript. |
| **People decide** | Each conflict and the brief's approval are "Needs you" questions a person answers with buttons. |
| **Every write is a pull request** | One pull request per design, from `betty/<slug>`, in the project's private prototype repo. A person merges it, never Betty. A person creates each prototype repo. |
| **The Docker sandbox** | `runtime/recursicachat.json`, set by the sync. |
| **The model through the gateway only** | site.json's model must be one of her routes, with her cloud switch off. |

Her Buzz prompt, her Claude Code agent and her CircleChat persona are unchanged.

## What she is not given, on purpose

- **No write access to this repository.** Betty builds against the standard; she never edits
  it. A builder that can soften the rule it broke is measuring nothing. Rule gaps go to the
  design-findings pipeline, where a human reviews them.
- **No merge.** She opens a pull request and stops. Enforce it with branch protection rather
  than with the prompt — a prompt rule is not a fence.
- **No repository creation.** A human creates the fork and hands her the URL.

## Before pointing her at a public repository

She writes commit messages, pull request bodies and issue bodies. The repositories she
files design-system gaps into are public, even when the prototype fork is private. Her prompt
requires `buzz-agents/scripts/check-text-for-names.mjs` on every one of those before it is
posted. That script reads a gitignored rules file that differs per machine. **A pass on one machine
does not prove the text is clean on another.** Treat it as a minimum check.
