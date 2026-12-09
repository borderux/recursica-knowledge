# Porting Barb

Name: **Barb**, job: **UI design reviewer**, shown as Barb (UI design reviewer). The handle stays `barb`. [NAMES.md](../NAMES.md) lists every agent's name and job.

Barb reviews a screen built on Recursica against the design system's own rules. Of the agents in
this repository she is the easiest to port, because she is the only one that touches no client
data: no dataset, no Drive folder, no relay, no service account. **She needs two directories and a
read-only tool set.**

## What she needs

| | |
|---|---|
| The skills corpus | `skills/` from this repository — 62 `SKILL.md` files. She reads them; she never writes them. |
| The manifest script | `scripts/screen-skill-manifest.mjs`, plus a Node 20+ runtime to run it. |
| The application | A checkout of the app being reviewed, built on any Recursica adapter. |
| The knowledge MCP server | `tools/knowledge-mcp/server.mjs` from this repository, registered as `recursica-knowledge`. The server's `component_api` tool reads the adapter the app installs and gives the adapter's names for the design-system names the skills use. Without the server, Barb reads the installed adapter's API instead, which is slower and easier to get wrong. On Claude Code, `npm run mcp:install` registers the server, and `npm run agents:install` runs that step too. The old `@recursica/mcp` package is retired. |
| Subagent dispatch | `checker` and `feisty` must be registered, and the platform must support one agent spawning another. |
| Room to fan out | Around 30–60 sub-agents in one turn, and a turn long enough to finish them (a full review of a small screen took about 17 minutes). Check the platform's per-turn caps and timeouts before anything else: every one Hermes had was below that, and each failed silently. See `runtime/hermes.md`. |
| Somewhere to put the report | A file she can write and attach, if the chat surface limits message length. |
| Kev (optional) | `tools/quick-qa-analyst-kev` plus a reachable Kev-engine. Without it she skips step 0 and every review is a full one. |
| A harness, for the theme check (optional) | `portable/harness/agents/barb-theme.md`, which the knowledge MCP server serves with `agent_prompt` and the target `harness`. The theme check is a scaffold for now. Code checks hard-coded values, unknown tokens and restyled components first, then gives barb-theme the settled version's screen code, the theme's token names with each token's stated purpose, and code's findings so far. |

She needs nothing else. There is no credential to provision and nothing to fence.

## Who calls her

Anyone building on Recursica. **Betty calls her by default.** Betty dispatches Barb on every
screen before the designer sees it, fixes what Barb reports, and calls her again. Nothing about
her is Betty-specific; Betty is the first caller, not the owner.

Her findings about the rules themselves — a rule unclear, missing, conflicting, or broken the
same way again and again — go to Alan, who maintains the knowledge and turns them into pull
requests that a person merges.

Two properties of that arrangement are easy to lose:

- **The builder does not get to narrow the review.** The builder is told to hand her the files and
  nothing else — no summary of what changed, no list of skills it thinks apply. Her prompt
  now says to ignore such a hint and report that she got one, because a rule enforced on only
  one side of a hand-off is enforced nowhere.
- **She has no way to make a finding go away, and the builder has no way to make the rule go
  away.** She cannot write; the builder cannot edit the knowledge repository. Neither half is
  sufficient alone.

On Buzz, `scripts/bootstrap-nest.mjs` installs all three files into `~/.buzz/.claude/agents/`
from `portable/claude-code/agents/` — statically, not rendered per client, because a design
reviewer holds nothing specific to a client. Run `npm run agents:build` first if they are
missing; they are build outputs.

## The one property that has to survive the port

**She must not be able to write.**

Her tool list is `Read`, `Grep`, `Glob`, `Bash`, `Task` — no `Write`, no `Edit`. This is not a
preference, and it is not about limiting how much damage a mistake can do. A reviewer that can edit the code it reviews can make
a finding disappear instead of reporting it, and a reviewer that can edit `skills/` can resolve a
violation by softening the rule. Both are silent, and both destroy the only output she produces, the report.

**A prompt does not carry this property.** The sentence "Never edit the application" in her prompt is a
statement of intent that a model can fail to honor under pressure. The absence of a write tool is
what makes it true. If the target platform has no per-agent tool allowlist, **she is weaker
there. Say so plainly** rather than assume the prose holds. That is the same
reason Claire is not built for opencode.

**Two leaks exist even on Claude Code:**

1. **`Bash` is a write path.** `sh -c 'echo x > file'` edits a file with no `Edit` tool anywhere in
   sight. She needs a shell for exactly one command, the manifest script. Narrow the permission
   to that script if the setup allows it. If it does not, the read-only property rests on the
   prompt after all. Know that up front rather than discover it later.
2. **Subagents inherit nothing automatically.** `checker` and `feisty` carry their own
   `tools:` lines, and those lines are the boundary. If the platform ignores per-subagent tools and
   grants them the parent's set, or the session's, they can write. Check rather than assume.

## On Grok Build

Barb ships in the Grok marketplace plugin as `recursica:barb`, with `recursica:checker` and
`recursica:feisty`. Grok reads Claude Code tool names in a `tools:` line and keeps only those
tools, so her list keeps `Write` and `Edit` out on Grok too. The two leaks above still apply.

**One Grok behavior can undo the property with no warning.** When a `tools:` line names a tool
Grok does not recognize, Grok gives the agent the agent's whole toolset, `Write` and `Edit` included,
rather than fail. A typo in her list would hand her write access. `scripts/build-agents.test.mjs`
checks every name against the names Grok resolves, so the build fails instead. Grok also keeps
every MCP tool the session has under any `tools:` line, so an MCP server that can write is a
third path.

Grok allows one level of subagents by default. Run as the main agent, with
`grok --agent recursica:barb`, she dispatches her checkers. Dispatched by Betty, she needs
`[subagents] max_depth = 2` in `~/.grok/config.toml`.

The plugin's install folder is her knowledge checkout. `grok plugin details recursica` prints the install
folder's path.

## On Buzz, where there is no tool allowlist at all

She is deployable with the rest — `buzz-agents/agents/barb/` holds her prompt and settings, and
`restore-agents.mjs` opens her draft alongside Claire's and Stu's. She needs no credential, no
values file entry and no dataset. Nothing in the install is hers alone.

**Her one property does not come with her, and three of the four ways to carry it do not work.**
A Buzz agent has no `tools:` line: it inherits whatever the session holds. Two mechanisms that
look like they would fix that were tried, for a Buzz agent before her, and failed. `agent_args` is
dropped before it reaches the CLI. Buzz overwrites a per-agent `CLAUDE_CODE_EXECUTABLE` after
per-agent config, and a wrapper script set there never runs. Neither says anything when it
fails.

**What works is `CLAUDE_CONFIG_DIR`,** which Buzz does not set. Point it at a directory of her
own holding a `settings.json` with:

```json
{ "permissions": { "deny": ["Write", "Edit", "NotebookEdit"] } }
```

In a test, a session running with that settings file was asked to write a file. It reported the
tool as unavailable and *"disabled for this session, in subagents as well as here"*, and no file
appeared. The deny list therefore covers subagents too. That closes the leak a front-matter
allowlist leaves open, where a general-purpose subagent comes with write tools the parent does not have. On this surface she is
better fenced than on the one she was designed for, not worse.

The same directory is where an empty MCP registry goes, and `disableClaudeAiConnectors: true`
with it. The registry is per machine. By default a Buzz session sees every client's dataset
and Drive server, and the account-level Drive connector is unfenced regardless of the registry.
A design reviewer should be able to reach none of it.

**The cost is the operator's to weigh, not ours to hide.** An isolated config directory is not
read from the Keychain. The login token has to be written into a file in that directory instead.
For an agent whose entire risk is editing a git checkout, an operator may reasonably decide
the prose fence plus code review is the better choice.

**If the operator chooses the prose fence, her prompt is honest about it.** The Buzz fragment tells her she is
holding write tools, forbids the two paths that survive any fence (`Bash`, and dispatching a
general-purpose agent), and tells her to say so in her report if she can see `Write`. Nobody
else is in a position to notice, and an unenforced guarantee that everyone believes is
enforced is the worst of the three states.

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

**A screen is not one file.** She reviews a route *and* the local files it imports, because a route
rendering a table through a shared wrapper imports no adapter table itself. If she is wired to a
single file, the rules that matter most will be missing and the report will look clean.

## On RecursicaChat 2.0

**On RecursicaChat 2.0, Barb runs every review in one fixed order and never skips Kev.** Her instructions
there are `portable/recursicachat/agents/barb/INSTRUCTIONS.md`, built from `SKILL.recursicachat.md` and
`platform/recursicachat.md`, not from `SKILL.md`. Her `SKILL.md` runs the manifest script and Kev in a
shell, fans out to subagents, and skips Kev on a large file or a full review, and a chat reply of hers on
RecursicaChat has one tool, propose_plan, for posting a plan. The order there is the code checks, then Kev's first pass, then one checker per
skill, then Feisty on every finding, with her own `checker` and `feisty` prompts. `circlechat/rc-sync.sh`
sets the instructions, with the autonomy, the sandbox and the starters in `runtime/recursicachat.json`,
and the model, a route, and the monthly budget in the stack's site.json (`agents.barb.recursicachat`).

People ask for a review with `@barb review <screen path or pull request>`, such as
`@barb review acme/example-app#12` or `@barb review acme/example-app src/screens/orders.tsx`. The report
gives the findings, the checks not made, and the adapter issues, drafted for a person to file. A person
answers a finding with `@barb right <n>` or `@barb wrong <n> <why>`, and those answers become Kev's
training labels. **Screenshots are not reviewed yet:** each rule that only a rendered page can answer is
listed as not checked.

**Her one property holds there as well.** A chat reply of hers has one tool, propose_plan, for posting a plan, so she cannot write. She
writes nothing to the app or the skills, posts her report in the chat, and files no issue. Her Buzz
prompt, her Claude Code agent and her CircleChat persona are unchanged.

## What she cannot do, wherever she runs

- **Judge rules only a rendered page can answer** — centering beyond the maximum width, a region
  overflowing by a layer's padding, what type style resolved. She needs a running instance and a way
  to drive it; without one, those items are *unchecked*, and she must report them as such rather than
  as passed. One of these defects arrived from a token default with no code change at all.
- **Confirm that the rule is the right rule.** She checks conformance.
- **See what nobody has decided.** Several skills carry an `## Open questions`
  list, and a checklist has no line for an unmade decision. Two of the defects that prompted her
  existence were sitting in one of those lists, and a screen violating them would pass her clean.

**A clean report means the screen breaks no written, source-checkable rule. It does not mean the
screen is right.** Port that sentence with her.

## Kev, optional

Step 0 in her prompt runs `tools/quick-qa-analyst-kev`, a cheap first pass on a local model, and stops early when
it finds leads. A surface without Kev says so in its `kev` fragment and she skips the step. To
add Kev to a surface: stand up Kev-engine (`tools/quick-qa-analyst-kev/ENGINE.md`), make `tools/quick-qa-analyst-kev` reachable
from wherever she runs, give her the engine URL and key through the environment, and write the
surface's `## kev` fragment with the command. Two properties must survive: Kev's output never
reaches a checker or feisty, and a failed Kev run means a full review, never a clean one.
