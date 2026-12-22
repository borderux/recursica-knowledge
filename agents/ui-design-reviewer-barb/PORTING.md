# Porting the UI design reviewer

Permanent ID: `ui-design-reviewer`. Until the folders and installs move to it, the files and the installs use `barb`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

The UI design reviewer reviews a screen built on Recursica against the design system's own rules. Of the agents in
this repository it is the easiest to port, because it is the only one that touches no client
data: no dataset, no Drive folder, no relay, no service account. **It needs two directories and a
read-only tool set.**

## What it needs

| | |
|---|---|
| The skills corpus | `skills/` from this repository — 62 `SKILL.md` files. It reads them; it never writes them. |
| The manifest script | `scripts/screen-skill-manifest.mjs`, plus a Node 20+ runtime to run it. |
| The application | A checkout of the app being reviewed, built on any Recursica adapter. |
| The knowledge MCP server | `tools/knowledge-mcp/server.mjs` from this repository, registered as `recursica-knowledge`. The server's `component_api` tool reads the adapter the app installs and gives the adapter's names for the design-system names the skills use. Without the server, the UI design reviewer reads the installed adapter's API instead, which is slower and easier to get wrong. On Claude Code, `npm run mcp:install` registers the server, and `npm run agents:install` runs that step too. The old `@recursica/mcp` package is retired. |
| Subagent dispatch | `checker` and `feisty` must be registered, and the platform must support one agent spawning another. |
| Room to fan out | Around 30–60 sub-agents in one turn, and a turn long enough to finish them (a full review of a small screen took about 17 minutes). Check the platform's per-turn caps and timeouts before anything else: every one CircleChat 1.x's Hermes runtime had was below that, and each failed silently. |
| Somewhere to put the report | A file it can write and attach, if the chat surface limits message length. |
| The QA decision model (optional) | `tools/quick-qa-analyst-kev` plus a reachable Kev-engine. Without the engine the UI design reviewer skips step 0 and every review is a full one. |
| A harness, for the theme check (optional) | `portable/harness/agents/barb-theme.md`, which the knowledge MCP server serves with `agent_prompt` and the target `harness`. The theme check is a scaffold for now. Code checks hard-coded values, unknown tokens and restyled components first, then gives barb-theme the settled version's screen code, the theme's token names with each token's stated purpose, and code's findings so far. |

It needs nothing else. There is no credential to provision and nothing to fence.

## Who calls it

Anyone building on Recursica. **The UI designer calls it by default.** The UI designer dispatches the UI design reviewer on every
screen before the designer sees it, fixes what the UI design reviewer reports, and calls it again. Nothing about
it is specific to the UI designer; the UI designer is the first caller, not the owner.

Its findings about the rules themselves — a rule unclear, missing, conflicting, or broken the
same way again and again — go to the knowledge maintainer, which maintains the knowledge and turns them into pull
requests that a person merges.

Two properties of that arrangement are easy to lose:

- **The builder does not get to narrow the review.** The builder is told to hand it the files and
  nothing else — no summary of what changed, no list of skills it thinks apply. Its prompt
  now says to ignore such a hint and report that it got one, because a rule enforced on only
  one side of a hand-off is enforced nowhere.
- **It has no way to make a finding go away, and the builder has no way to make the rule go
  away.** It cannot write; the builder cannot edit the knowledge repository. Neither half is
  sufficient alone.

`npm run agents:install` installs all three files into `~/.claude/agents/` from
`portable/claude-code/agents/`. Run `npm run agents:build` first if they are missing; they are
build outputs.

## The one property that has to survive the port

**It must not be able to write.**

Its tool list is `Read`, `Grep`, `Glob`, `Bash`, `Task` — no `Write`, no `Edit`. This is not a
preference, and it is not about limiting how much damage a mistake can do. A reviewer that can edit the code it reviews can make
a finding disappear instead of reporting it, and a reviewer that can edit `skills/` can resolve a
violation by softening the rule. Both are silent, and both destroy the only output it produces, the report.

**A prompt does not carry this property.** The sentence "Never edit the application" in its prompt is a
statement of intent that a model can fail to honor under pressure. The absence of a write tool is
what makes it true. If the target platform has no per-agent tool allowlist, **it is weaker
there. Say so plainly** rather than assume the prose holds. That is the same
reason the research analyst is not built for opencode.

**Two leaks exist even on Claude Code:**

1. **`Bash` is a write path.** `sh -c 'echo x > file'` edits a file with no `Edit` tool anywhere in
   sight. It needs a shell for exactly one command, the manifest script. Narrow the permission
   to that script if the setup allows it. If it does not, the read-only property rests on the
   prompt after all. Know that up front rather than discover it later.
2. **Subagents inherit nothing automatically.** `checker` and `feisty` carry their own
   `tools:` lines, and those lines are the boundary. If the platform ignores per-subagent tools and
   grants them the parent's set, or the session's, they can write. Check rather than assume.

## On Grok Build

The UI design reviewer ships in the Grok marketplace plugin as `recursica:barb`, with `recursica:checker` and
`recursica:feisty`. Grok reads Claude Code tool names in a `tools:` line and keeps only those
tools, so its list keeps `Write` and `Edit` out on Grok too. The two leaks above still apply.

**One Grok behavior can undo the property with no warning.** When a `tools:` line names a tool
Grok does not recognize, Grok gives the agent the agent's whole toolset, `Write` and `Edit` included,
rather than fail. A typo in its list would hand it write access. `scripts/build-agents.test.mjs`
checks every name against the names Grok resolves, so the build fails instead. Grok also keeps
every MCP tool the session has under any `tools:` line, so an MCP server that can write is a
third path.

Grok allows one level of subagents by default. Run as the main agent, with
`grok --agent recursica:barb`, it dispatches its checkers. Dispatched by the UI designer, it needs
`[subagents] max_depth = 2` in `~/.grok/config.toml`.

The plugin's install folder is its knowledge checkout. `grok plugin details recursica` prints the install
folder's path.

## What breaks quietly

**The manifest is version-coupled to the adapter.** `ADAPTER_COMPONENTS` in the script is a copy of
`RECURSICA_COMPONENTS` from `@recursica/adapter-common`. A new component in a newer adapter is not in
that list. Nothing maps it, nothing complains, and it is absent from the review. Run
`node scripts/screen-skill-manifest.mjs --self-check` after any adapter upgrade. The check verifies that every
component resolves to a skill that exists on disk, every route names a real export, and every skill
has a checklist.

**Names are matched, not tabulated — keep it that way.** A component and its skill are the same word
with different punctuation. `skillFor` compares them with the punctuation stripped. That resolves
`TextArea` → `recursica-skill-textarea` (no hyphen, where a kebab-case guess yields the non-existent
`text-area`), `Radio` → `radio-button`, and both `HoverCard` and `Popover` → `hover-card-popover`,
with no entry for any of them. An earlier version hardcoded all four, and that was the wrong instinct.
A hand-written alias list is a second source of truth. It goes stale the first time a skill is
renamed, and it goes stale silently.

**`ROUTES` is the eleven components with no skill of their own** — layout primitives, type, form
scaffolding — and every entry is a judgment about which design rules govern them. No string
comparison can make that judgment, which is why `ROUTES` is written by hand. `--self-check` fails if a route names a
component that now has its own skill. A stale route therefore fails the check instead of staying unnoticed.

**Ambiguity is reported, never resolved by guessing.** `Text` matches both `textarea` and
`text-field` on a substring, and picking either would be wrong in a way nothing downstream could
detect. A name that matches more than one skill and has no route is an error in `--self-check` and
an `ambiguousImports` entry in a report.

**A screen is not one file.** It reviews a route *and* the local files it imports, because a route
rendering a table through a shared wrapper imports no adapter table itself. If it is wired to a
single file, the rules that matter most will be missing and the report will look clean.

## On RecursicaChat 2.0

**On RecursicaChat 2.0, the UI design reviewer runs every review in one fixed order and never skips the QA decision model.** Its instructions
there are `portable/recursicachat/agents/barb/INSTRUCTIONS.md`, built from `SKILL.recursicachat.md` and
`platform/recursicachat.md`, not from `SKILL.md`. Its `SKILL.md` runs the manifest script and the QA decision model in a
shell, fans out to subagents, and skips the QA decision model on a large file or a full review, and each of its chat replies on
RecursicaChat has one tool, propose_plan, for posting a task list. The order there is the code checks, then the QA decision model's first pass, then one checker per
skill, then the finding challenger on every finding, with its own `checker` and `feisty` prompts. The cluster's `rc-sync`
sets the instructions, with the autonomy, the sandbox and the starters in `runtime/recursicachat.json`,
and the model, a route, and the monthly budget in the stack's site.json (`agents.barb.recursicachat`).

People ask for a review with `@<name> review <screen path or pull request>`, such as
`@<name> review acme/example-app#12` or `@<name> review acme/example-app src/screens/orders.tsx`. The report
gives the findings, the checks not made, and the adapter issues, drafted for a person to file. A person
answers a finding with `@<name> right <n>` or `@<name> wrong <n> <why>`, and those answers become the QA decision model's
training labels. **Screenshots are not reviewed yet:** each rule that only a rendered page can answer is
listed as not checked.

**Its one property holds there as well.** Each of its chat replies has one tool, propose_plan, for posting a task list, so it cannot write. It
writes nothing to the app or the skills, posts its report in the chat, and files no issue. Its Claude Code agent
is unchanged.

## What it cannot do, wherever it runs

- **Judge rules only a rendered page can answer** — centering beyond the maximum width, a region
  overflowing by a layer's padding, what type style resolved. It needs a running instance and a way
  to drive it; without one, those items are *unchecked*, and it must report them as such rather than
  as passed. One of these defects arrived from a token default with no code change at all.
- **Confirm that the rule is the right rule.** It checks conformance.
- **See what nobody has decided.** Several skills carry an `## Open questions`
  list, and a checklist has no line for an unmade decision. Two of the defects that prompted it
  existence were sitting in one of those lists, and a screen violating them would pass it clean.

**A clean report means the screen breaks no written, source-checkable rule. It does not mean the
screen is right.** Port that sentence with it.

## The QA decision model, optional

Step 0 in its prompt runs `tools/quick-qa-analyst-kev`, a cheap first pass on a local model, and stops early when
it finds leads. A surface without the QA decision model says so in its `kev` fragment and it skips the step. To
add the QA decision model to a surface: stand up Kev-engine (`tools/quick-qa-analyst-kev/ENGINE.md`), make `tools/quick-qa-analyst-kev` reachable
from wherever it runs, give it the engine URL and key through the environment, and write the
surface's `## kev` fragment with the command. Two properties must survive: the QA decision model's output never
reaches a checker or feisty, and a failed QA decision model run means a full review, never a clean one.
