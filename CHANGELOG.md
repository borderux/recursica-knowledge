# @recursica/knowledge

## 0.15.1

### Patch Changes

- 5d2a105: App developer 0.1.0: a new agent that changes the pages of the data explorer on request and opens a draft for a person to merge. Its name, its instructions and its settings on RecursicaChat.
- 9149680: Betty 0.9.5: each open question's title asks the question as one person asks another, such as "What should the footer hold?", instead of "Question about the footer's content".

## 0.15.0

### Minor Changes

- 5fcaaca: `recursica-skill-feedback-messaging`: records that fail to load show a message in their place, with a Try again button, never a toast. A failed save stays a toast. `recursica-skill-toast` points to the rule from its "When not to use a toast" table.

### Patch Changes

- 9e9fa50: The UI design reviewer 0.6.3: the explainer keeps each question to 12 plain words about one thing a person sees, with no reason, second clause, colon or semicolon: the rule's sentence holds the detail. It was 30 words, and a harness that checks for 12 asked again for each longer question. The example question is a short one too.
- 1c47cbd: The release workflow and the checks name each GitHub Action by its full commit hash, with the version beside it, so a moved tag can't change what runs.

## 0.14.0

### Minor Changes

- 807492d: Every agent and helper has a permanent ID from its job, and a Name that is only a label. The new file `agents/names.json` holds each ID, old ID, Name and job, and `agents/NAMES.md` is built from it. The knowledge server's new `agent_names` tool returns the file with its commit. Every prompt, document and code comment says the job, not the name. Folders, served prompts and installs keep their old IDs for now.
- 154b1b5: Tell agents to ignore a checklist item's flexibility score. The design router now says the score never changes what an item requires, and adds a pre-flight checklist item that every item was followed in full.
- 154b1b5: Score each pre-flight checklist item of the badges and chips skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the buttons and links skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the dashboards skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the data visualization skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the dates and currency skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the design system conventions skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the feedback messaging skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the filters skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the forms skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the icon semantics skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the information architecture skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the layers skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the layouts and templates skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the live regions skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the names and terms skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the navigation skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the panels and modals skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the responsive layout skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the screen priority skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the screen starting state skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the selection controls skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the tables skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the typography semantics skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: Score each pre-flight checklist item of the undo skill for flexibility, from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change.
- 154b1b5: A pre-flight checklist item may carry a flexibility tag after its impact, such as `flexibility: 0.3`: a number from 0.0, an objective truth of good UI and UX, to 1.0, a preference that teams may follow or change. The skill parsers, the structure check, Kev, the review script and the version script read the tag, and the contributor guide gives the rubric.

### Patch Changes

- 7baafe8: `recursica-skill-button`: one checklist item is reworded so its checkers read it one way. The rule stays the same.
- 51212b7: Betty 0.9.2: the forms specialist's reply format names what goes in each field, such as "<the question>" and "<section heading>", where a model could copy "…" as its answer.
- 679ebdf: Betty 0.9.3: the forms specialist's reply format says each question a decision depends on must be one the reply asks. Before, a decision could depend on a question that was never asked, and the reply was refused.
- 38216fb: A pull request that Dependabot opened, with no commit from a person, needs no changeset. Dependabot no longer proposes a new major version of Changesets, because version 3 does not work with the release workflow's `changesets/action@v1`.
- 3f2aad1: Intake 0.7.0: a question about a file the agent has read, on the new message or the person's earlier one, is answered from the read: what it shows and how it fits the request, never "I can't tell".
- 4cdffbb: Kev's tool sends each request to Kev-engine uncompressed. Version 0.7 of the TypeSafe SDK compresses larger requests, which Kev-engine cannot read.
- f5e58e8: People read "Kobo" for a prototype starter: one product's prototype starter, built on that product's UI kit. The adapter developer's porter-starter helper makes "one new Kobo" from "the golden Kobo", and the names list and porting notes say the same. IDs, folder names and the starter package's name stay as they are.
- c2f2362: Porter 0.5.1 and Betty 0.9.1: clearer reply formats. Porter's release-notes reader copies the words that say what changes, then scores how likely the change is to break a prototype. Four of Betty's specialists show "<the choice>" in every decision of the reply's form, where a model copied "…" as its answer.

## 0.13.1

### Patch Changes

- 90d1d36: Every pull request now adds a changeset that names the package with a bump and says what changed. CI fails a pull request with none or with an empty one. A daily workflow reminds the reviewers to merge an open Version Packages pull request.
- 70f64dc: A copy of the repository on another organization or server can turn off the release, the release reminder, the skill version check, and the commit email check in `.github/CONFIG.json`, which `.github/CONFIG.schema.json` documents. Every switch is on in this repository. Every job runs on the label in the `WORKFLOW_RUNS_ON` repository variable, which has no default, so a repository that has not set the variable fails at once instead of waiting for a runner. `docs/COPYING_THE_REPOSITORY.md` explains how to make and maintain a copy.

## 0.13.0

### Minor Changes

- 53238fa: Alan on RecursicaChat 2.0 (version 0.3.0). There code runs each of his runs, and he proposes small changes to the skills' pre-flight checklists from what Barb's reviews show. A person reviews each pull request on GitHub and merges it. Alan never merges.

  - His RecursicaChat instructions are `portable/recursicachat/agents/alan/INSTRUCTIONS.md`, built from the new `agents/alan/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who he is, a run's five parts (gather, classify, draft, publish and report), the kinds of case, the checks each draft passes, and the three messages people send (`@alan signals`, `@alan status` and `@alan stop`). They also say how to answer any other message, and that a chat reply's one tool is propose_plan, for posting a plan.
  - A draft changes one checklist item: a rewording, or a move into the checklist's last sub-list, "Confirmed with the user, not in the code". Each pull request comes from an `alan/` branch, and carries counts and knowledge commits only.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, three starters, and the routes his runs ask for by role, `judge` and `reasoning`. The deployment maps each route to a model.
  - `PORTING.md` describes him on RecursicaChat. A test checks the built instructions.
  - His Buzz prompt, his Claude Code and opencode agents and his CircleChat persona are unchanged.

- 8297058: Barb 0.5.0: an explainer, which turns one of Kev's leads into something a person can judge, served for a harness.

  - `agents/barb/subagents/explainer/SKILL.md` is the method. From one lead, the skill's text and the lines Kev read, it writes a plain question a person answers by looking at the screen, where yes agrees with the lead. It also writes the rule in one sentence with an example, and the one place on the screen the lead points at, copied exactly from the given lines, or no quote when no one place stands out. It never judges the lead.
  - `portable/harness/agents/explainer.md` is the harness build. `agent_prompt` with `target: "harness"` serves `explainer`.

- 3a02efb: Barb on RecursicaChat 2.0 (version 0.2.0). There she runs every review in one fixed order (the code checks, Kev's first pass, a checker per skill, Feisty on every finding), and never skips Kev. The report gives the findings, the checks not made, and adapter issues drafted for a person to file.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/barb/INSTRUCTIONS.md`, built from the new `agents/barb/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who she is, the review's steps and report, the messages people send (`@barb review <screen path or pull request>`, `@barb right <n>` and `@barb wrong <n> <why>`), that the answers become Kev's training labels, that screenshots are not reviewed yet, and that a chat reply's one tool is propose_plan, for posting a plan.
  - Her `SKILL.md` runs the review with a shell and subagents, and skips Kev on a large file or a full review, so a `platform/recursicachat.md` alone would have claimed tools she has no access to there. Her RecursicaChat body is its own file, as Claire's is.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and three starters. The deployment chooses the model.
  - `PORTING.md` describes her on RecursicaChat. A test checks the built instructions.
  - Her Buzz prompt, her Claude Code agent and her CircleChat persona are unchanged.

- 4fe1bdf: Betty on RecursicaChat 2.0 (version 0.2.0). There she works through the brief stage: she pins the inputs, makes the facts sheet, asks each conflict as a "Needs you" question with its options as buttons, writes the brief, and asks people to approve it. People decide every conflict, and the record goes on a pull request in the project's private prototype repo, which a person merges.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/betty/INSTRUCTIONS.md`, built from the new `agents/betty/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who she is, the brief stage in order, the three messages people send (`@betty brief <design slug>`, `@betty status` and `@betty stop`), how to answer any other message, and that a chat reply's one tool is propose_plan, for posting a plan. The map and the prototype stages come later, and the instructions say so.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and three starters. The deployment chooses the model.
  - `PORTING.md` describes the fence on RecursicaChat. A test checks the built instructions.
  - Her Buzz prompt, her Claude Code agent and her CircleChat persona are unchanged.

- a311559: Betty 0.7.0: `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states` and `betty-responsive` ask only what the research, the brief, the theme and the skills can't decide. Each specialist decides every choice the material or a skill decides, and cites the source. An open question is a real trade-off for the Designer, raised only when nothing decides the choice and the choice changes the design. No specialist asks about tokens, fonts, typefaces or the theme, because the theme's token names are the answer. No specialist asks a question twice, or a question the material answers. Every open question now recommends one option, with a reason of one sentence. The frame raises at most one open question for each step.
- 92a5a5e: Betty 0.9.0: Betty's twelve specialists now run in Claude Code. Each specialist, such as `betty-frame`, is built to `portable/claude-code/agents/` and holds only the Read tool. After the user agrees to the brief, Betty dispatches the specialists with Task, from `betty-objects` to `betty-mock-data`, to make the design plan. A specialist's method can say the Designer approves a part, such as the frame. Betty then confirms the part with the user in the session. `npm run agents:install` installs the twelve specialists with Betty. The harness prompts are unchanged.
- bcf3dfa: Betty 0.5.0: each open question from `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states` and `betty-responsive` may recommend one option. The recommendation comes with a reason of one sentence, and only when the material or a skill gives the reason. Each open question also has a short title that starts "Question about". A recommendation is advice, never a choice, and the Designer still chooses.
- 338f72e: Betty 0.3.0 and Barb 0.4.0: thirteen specialists for their harnesses, served by the knowledge server.

  - `agents/betty/subagents/betty-<part>/` holds one method file for each part of a design: `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states`, `betty-responsive`, `betty-objects`, `betty-flows`, `betty-screens`, `betty-copy`, `betty-mock-data`, `betty-dialogs` and `betty-accessibility`. Each is built for the harness only, to `portable/harness/agents/<name>.md`.
  - `betty-frame` is written in full. It proposes the app's shell for a Designer to approve before any screen is built: the navigation model, the layout template, the header and footer, the breadcrumbs, the shell on a phone, and the tokens the shell uses. Each decision cites the design-rules skill and section it followed. Each decision it cannot settle becomes an open question, never a guess.
  - The other eleven are scaffolds: the role, the material, the decisions, the skills and what each reports as open. Each one's steps are filled in when its harness pass is built.
  - Barb's `barb-theme` is a scaffold too. It runs last on a version, once Barb's rounds have settled and before a person approves the version. It judges only whether each token is used for the token's stated purpose, after code checks for hard-coded values, unknown tokens and restyled components. Each finding quotes the code, and code drops a finding whose quote does not match. It reports which theme it checked against.
  - `agent_prompt` with `target: "harness"` serves all thirteen.

- 4bcf647: A skill's `## Pre-flight checklist` may end with a sub-list headed `### Confirmed with the user, not in the code`. The sub-list holds each checklist item about how the design was made: what the user confirmed or asked, the object map, or where a decision came from. No screen's code can show such an item. `AGENT.md` and `WRITING.md` describe the sub-list. No skill has the sub-list yet: each move of items into a sub-list comes as its own pull request.

  - **`skills:structure:check`** accepts the sub-heading once, as the last block of the checklist, with at least one `- [ ]` item. The check refuses the sub-heading outside the checklist, with no items, twice, or with other content after the items. The check also refuses any other sub-heading in the checklist, so a misspelled sub-heading is caught.
  - **Kev** sets the sub-list's items aside as not checkable, with no question to the engine, the way Kev sets aside an item the "checkable from source" question rejects.
  - **Every other checklist reader** still counts the sub-list's items as checklist items: the manifest check, the version bump, the skill review, the open-questions check, the writing check, and the knowledge server's `contract` detail.

- a41f174: Every checklist item in every skill ends with an impact: `` `impact: high` ``, `` `impact: medium` `` or `` `impact: low` ``. The impact says how much breaking the item hurts a persona, and a review weighs each finding by the impact of the finding's item. No item's words changed. `docs/CONTRIBUTING_SKILL.md` gives the format and the rubric, and the skill template has an example item.

  - **`skills:structure:check`** refuses a checklist item with no impact tag, two tags, another value, or a tag anywhere but the end of the item's last line.
  - **Every checklist reader strips the tag** and returns the impact as its own field: `checklistItems` in `scripts/lib/skill-sections.mjs`, and `checklist` and `loadSkill` in Kev. So code that matches an item word for word, such as Kev's labels, sees the same text as before. Kev's scoring also strips a tag that a finding copied.
  - **`skills:versions`** records an impact added or changed as a minor bump, and **`skills:review`** flags the change once instead of as a lost code span.
  - **The open-questions check** reads the topics without the tag.

  ### Upgrading

  A review harness that reads checklist items with its own parser must strip the trailing tag before this release reaches the harness's knowledge server. Otherwise each item's text carries the tag, and any match by text fails.

- e88d258: Claire on RecursicaChat 2.0 (version 0.2.0). On RecursicaChat she analyzes a study in a research repo in GitHub, not in BigQuery and Drive. She proposes terms, tagged quotes, findings, personas and themes as a pull request, which a research reviewer merges.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/claire/INSTRUCTIONS.md`, built from the new `agents/claire/SKILL.recursicachat.md` and `platform/recursicachat.md`. Her Buzz prompt and her Claude Code agent are unchanged.
  - She works one interview and one pass per turn, and keeps her progress on her pull request's branch, so a restart or a long study loses nothing.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and four starters.
  - Her repo tools come from the Claire repos MCP server, which runs outside the RecursicaChat server through her two GitHub Apps. An admin adds it on the server and grants it to Claire alone.
  - `scripts/build-agents.mjs`: an agent can keep one target's body in `SKILL.<target>.md` when its method differs there. `scripts/check-writing.mjs` checks those files too.

- 3cc7408: The cluster tooling and the retired Buzz and CircleChat 1.x agents are removed. The agents' cluster kit, which was in `circlechat/`, is now in Border's private repository. `nest/`, `scripts/bootstrap-nest.mjs`, the Buzz agent definitions and their export, restore and sync scripts, Janice (Agent auditor), and the Buzz, nest and CircleChat build targets are gone. `buzz-agents/` keeps only the names tools that this repository's hooks and CI, and the CI of other repositories, use. Porter, Claire, Loki, Barb and Betty lose their Buzz and CircleChat 1.x builds. Their builds for Claude Code, OpenCode, Grok, the harness and RecursicaChat 2.0 are unchanged, apart from Percy's review line.
- e5024af: Kev runs on one adapter component's own code, against its own skill. The knowledge MCP server (0.3.0) adds `skills_for_component`, the component manifest: an adapter component's name maps to its one component skill exactly, case and dashes aside, with no design-rules skill, and no match or two matches is an explicit no skill. Kev 0.2.0 adds a component mode (`--component <name> --items <file>`): it asks the component manifest, asks only about the checklist items the caller puts in scope, and runs its usual passes. Screen mode is unchanged. Kev labels may carry an optional `scope`, `"screen"` or `"component"`, checked when present, so labels without it stay valid; the kev-data pull request says what it means.
- f578ae8: The knowledge MCP server becomes the one way agents and programs read the skills, as a service.

  - **`tools/knowledge-mcp/server.mjs --http`:** MCP Streamable HTTP at `http://127.0.0.1:<port>/mcp`, stateless, on loopback only, with a key for each caller. The server keeps only each key's hash, logs each call's caller and never a key, and answers 401 to a request with no known key. stdio mode stays for a person's Claude Code.
  - **Every answer names the knowledge commit:** `structuredContent.commit`, and the text ends with `knowledge commit: <commit>`. Each call is answered from one commit: the server resolves `KNOWLEDGE_ROOT` once at the start of each call, so a switch of `KNOWLEDGE_ROOT` to a new commit needs no restart.
  - **Callers send contents, never paths:** `skills_for_screen` takes `sources`, and `component_api` takes `packages`. The old `files` and `project_root` inputs stay for stdio only.
  - **New tools:** `skill_text`, `agent_prompt` (only `barb`, `betty`, `checker` and `feisty`) and `knowledge_info`.
  - **The manifest script takes contents** (`manifestSources`), and follows a local import of a `.tsx` file, which it missed before.
  - **Kev reads the skills through the server** (`KNOWLEDGE_MCP_URL`, `KNOWLEDGE_MCP_KEY_FILE`), not `KNOWLEDGE_DIR`, and reports the commit. A run whose answers name two commits reads everything again once; a second switch fails the run.

- 0f465a2: Loki makes exactly what a request asks for, such as one 15-minute transcript, with no study plan or answer key unless the request asks for one. He picks sensible values for anything left out and asks a question only when something is truly open. Each transcript is his reply, so he calls no tool and writes no action to deliver it. This replaces the write, check and attach steps. The synthetic banner, the made-up-names rule and the refusal to hand fake data into a real dataset stay. His Buzz prompt and settings, his Claude Code artifact and the Loki sandbox guide are removed; what they explained about the fence is in `agents/loki/PORTING.md`.
- b59dfeb: Porter 0.2.0: a harness build of porter-adapter's prompt, served by the knowledge server.

  - `portable/harness/agents/porter-adapter.md` is porter-adapter's porting method word for word, with a short harness note in `agents/porter/subagents/porter-adapter/platform/harness.md`. Code gives the reference package and every document's text in the message, the adapter agent instructions document included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code applies its edits, runs the checks, commits on a local branch and writes the report file.
  - `agent_prompt` with `target: "harness"` serves `porter-adapter` too. With no target it is still refused. Porter's own prompt is not served for a harness: code dispatches the ports.

- 01089f8: Porter 0.4.0: a new subagent, porter-release, with a harness build served by the knowledge server.

  - `portable/harness/agents/porter-release.md` reads one adapter's release notes for one prototype repository. For each entry, it says in plain words what changes for a prototype built on the adapter, the entry's kind (`breaks`, `looks`, `adds` or `inside`), a score from 0 to 1 for how likely the entry breaks a prototype, and a quote from the entry's text that backs the score. It scores the entry's text, never the release heading. Its method is `agents/adapter-dev-porter/subagents/porter-release/SKILL.md`, with a short harness note in `platform/harness.md`.
  - porter-release is built for the harness only. It has no claude-code or other build.
  - `agent_prompt` with `target: "harness"` serves `porter-release` too. With no target it is refused.

- 4edc6de: Porter 0.3.0: a new subagent, porter-starter, with a harness build served by the knowledge server.

  - `portable/harness/agents/porter-starter.md` makes one new prototype starter for one target adapter from the golden starter: it keeps the golden starter's structure and swaps its UI kit layer for the target adapter's. Its method is `agents/porter/subagents/porter-starter/SKILL.md`, with a short harness note in `platform/harness.md`. Code gives the starter package and every document's text in the message, the target adapter's usage documents included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code copies the golden starter, sets the dependencies, writes the reply's files, runs the checks, commits on a local branch and writes the report file.
  - porter-starter is built for the harness only. It has no claude-code or other build.
  - `agent_prompt` with `target: "harness"` serves `porter-starter` too. With no target it is refused.

- 51e1833: New skill, `recursica-skill-prototype-audit`: scores a finished Recursica prototype as a reference for the real product. A rubric of yes-or-no checks, each scored 1 or 0, covers eight dimensions: only Recursica, UI kept separate from logic, own components, what Recursica is missing, states beyond the happy path, builder independence, design review fixed, and the build. Scripts measure the code, read how the prototype was built, run the build, and turn the report into an HTML page.
- a934733: ## The knowledge MCP server replaces `@recursica/mcp`

  Betty and Barb now look up each adapter's names with the knowledge MCP server, which runs from this repository and serves this repository's skills. The old `@recursica/mcp` package is retired everywhere. That package kept a separate copy of the knowledge, which drifted from the skills. The package also recognized only the Mantine and MUI adapters, so the package found no adapter in a Beam project.

  - **A command to register the server.** `npm run mcp:install` registers the knowledge server in Claude Code for every project, or for one project with `--project <dir>`. `npm run mcp:install:check` reports the server's state and changes nothing. The command works without the agents, for anyone who installs only some agents or none.
  - **The agent install registers the server too.** `npm run agents:install` now runs the same step, and `agents:install:check` reports on the server. `--no-mcp` skips that step. Until now nothing registered a server on Claude Code, so Betty and Barb ran without one and no setup step said so.
  - **The old server is removed.** Both commands remove a registration of `@recursica/mcp` for every project and for each folder Claude Code knows. A registration in a project's committed `.mcp.json` is reported for the team to remove, not edited. The check fails while any remain. A test fails if any file in this repository starts the old package again.
  - **Betty and Barb use `component_api`.** The tool reads the adapter the project installs, so the lookup works for every adapter, Beam included. Betty's tool list also gets the knowledge server's skill tools, which her instructions already preferred over the manifest script. When the server is missing, both agents read the installed adapter's API instead.
  - **The skills name the knowledge server.** The 41 skills that told agents to get the theme's variants from the Recursica MCP server now name the knowledge MCP server and the server's `component_api` tool. No rule changed; each skill gets a patch version.
  - **Grok.** The Grok plugin starts only the knowledge server.

  ### Upgrading

  On Claude Code, pull and run `npm run agents:install`, or `npm run mcp:install` without the agents.

- 1fbf1bd: Stu 1.0.0: Stu answers questions about a project from the project's repos, and every claim carries a quote that code checks word for word.

  - `agents/stu/SKILL.md` is his new method. Use only the evidence given. Back each claim with 1 to 3 exact quotes, each from one record, with no ellipsis. Prefer approved records, and never present a draft as settled. Return no claims when the evidence does not answer. Explain a team term only from the term's definition in the evidence. Give no advice. Name people by role. A claim speaks only for the records the claim quotes.
  - Stu is built for the harness only, to `portable/harness/agents/stu.md`, with a short note in `platform/harness.md`. Code gives the question and numbered evidence records in the message. The model replies only in the format the message names, calls no tool and writes no file.
  - `agent_prompt` with `target: "harness"` serves `stu`. With no target it is refused.
  - The old role is gone: launching the traceability app, the report items and the rule against summarizing the research. The Buzz and Claude Code builds, their platform files and both runtime files are removed.

- ed00faf: Stu on RecursicaChat 2.0 (version 1.1.0), set up like the other agents there. His harness still answers every message to him, and the harness prompt is unchanged.

  - His RecursicaChat instructions are `portable/recursicachat/agents/stu/INSTRUCTIONS.md`, built from `SKILL.md` and the new `platform/recursicachat.md`: the three messages people send (`@stu <question>`, `@stu <record id>` and `@stu` alone), the steps code takes, then his method word for word.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox and three starters. The deployment chooses the model and the monthly budget.
  - `PORTING.md` describes him on RecursicaChat. A test checks the built instructions and the runtime file.

### Patch Changes

- 7043ca6: Agents never name a model. Each agent's `runtime/claude-code.json` names a route by its role (`route`: `coder`, `judge`, `general`, `fast`, `reasoning` or `vision`) in place of `model`, and the deployment maps the route to a model. Barb, Betty, Claire, Edie, Janice and Stu ask for `reasoning`, Porter for `coder`, and Alan for `general`. Each route comment keeps the reason the old model comment gave.

  - The Claude Code artifacts in `portable/claude-code/agents/` say `model: inherit`, so a plain session's own model decides.
  - Alan's opencode settings name no model.
  - Three lines of agent instructions no longer name the model a lesson came from.
  - `scripts/build-agents.test.mjs` fails on a model name in an agent's runtime or platform files.

  Each changed agent's version is raised by a patch.

- 64cca18: `recursica-skill-responsive-layout`: one checklist item is reworded so its checkers read it one way. The rule stays the same.
- e46c46f: `recursica-skill-responsive-layout`: one checklist item is reworded so its checkers read it one way. The rule stays the same.
- 5709ad5: `recursica-skill-typography-semantics`: one checklist item moves word for word under "Confirmed with the user, not in the code", since no screen's code can show it. Code reviews no longer check the item.
- 24f162a: `recursica-skill-typography-semantics`: one checklist item moves word for word under "Confirmed with the user, not in the code", since no screen's code can show it. Code reviews no longer check the item.
- a4d502d: Betty on CircleChat asks before she builds a prototype. Her CircleChat fragment no longer says "a plain request is enough". Right beside the build rules, it now says that on a new prototype the turn's reply is one question and nothing else, and Betty writes no files in that turn. She builds in a later turn, after the answer, unless the request says "no questions". The build rules also name the prototype repository's check scripts, `npm run check-types` and `npm run lint`, since the repository has no `type-check` script. A test checks the built SOUL.md.
- aa350e2: Betty always asks at least one question before she builds a prototype, on every platform, and waits for the answer. This holds even when the request answers all six intake questions: she then asks the one question whose answer would change the build the most. A request that says "no questions" is the only exception. For that request she asks nothing, does not wait for agreement on the brief, and lists each choice she made without an answer in the handoff. A test checks every built Betty.
- ccbd1f3: Betty on RecursicaChat introduces herself by her job first: she designs UIs and screens, working prototypes built from a project's research, composed from Recursica's adapter components in the project's copy of the `recursica-proto-mantine` app, and reviewed by Kev and Barb. Her answer to "What can you do?" then explains the brief as the first step, which people approve before she designs anything, and says plainly that the brief works today and the screens and the prototype come next. Her three messages are unchanged. Version 0.2.1.
- d6770ec: Betty asks exactly one question per message, on every platform, and waits for the answer before the next one. Each question is one or two plain sentences, with an example answer when an example helps, and no greeting, no "First" or "Also" list, no recap of what she will do, and no sign-off. Her six intake questions stay, asked one by one, and she skips each one the request already answers. "A few questions at a time" is gone from each platform's interview line, and "Never guess" no longer sends its questions in one batch. A test checks every built Betty.
- 47f89c7: Betty on CircleChat: after building, she replies with the page's preview address and at most two sentences, never code. CircleChat's reply guard refuses a reply that is pasted code, so a person who asked for a page could get no reply at all. A test checks the line in the built persona.
- 303a832: Betty on CircleChat: a plain request is enough for a prototype in the prototype repository. After her interview and design brief, which stay first, she imports every UI component from `@recursica/adapter-mantine-v8` and never from `@mantine/core`, looks each component up with the knowledge server's `component_api` tool, wraps each page in `<Prototype>` from `../../Prototype` as the demo prototype does, puts each page at `src/routes/prototypes/<slug>/index.tsx`, and writes each file with `write_file`. A prototype there is never pushed and gets no pull request; she checks the page and replies with the preview route first. A page built from `@mantine/core` without the wrapper had looked like stock Mantine. A test checks the built persona.
- 3171aa6: Betty on CircleChat starts her reply with the question itself. Right after the ask-first rule, her CircleChat fragment now says: "Start the reply with the question itself: no line about what Betty will do, check or read first." Her reply to a prototype request had opened with "Now I'll examine the components…", the reply check refused it as reasoning, and she asked nothing. A test checks the built SOUL.md.
- 249ff16: Claire on RecursicaChat 2.0 takes a term's evidence from the quotes pass. In the research repo, a term in `lexicon/lexicon.json` has no `evidence` field, because its schema allows no other key. Her RecursicaChat instructions now say so: each quote lists the terms it shows in `terms`, every term she adds must be listed by at least one quote in that study's `quotes.json`, and she adds a term only when she has a line to quote for it. Her Buzz prompt, her Claude Code agent and the Lexicon subagent are unchanged. A test checks the built instructions. Claire 0.3.0: a major change by the kit's rule, since it narrows which terms she may add.
- 9fa1e88: The team `@borderux/recursica-knowledge-reviewers` owns `skills/` and `.changeset/` in `.github/CODEOWNERS`. GitHub asks the team to review each pull request that changes a file in either folder. `CONTRIBUTING.md` says so.
- 688a9ba: Dependabot checks the repository's npm packages, GitHub Actions and Docker images each day. Dependabot opens one pull request per package system, for a version at least 7 days old.
- ed13d9e: Kev's eval, `tools/kev/eval.mjs`, reports three scores from 0 to 1 in place of counts. The counts stay beside each score as context.

  - **Hold** is the share of full Barb's findings that Kev did not clear. A lead or an unsure item earns 1. A clear item or a skipped skill earns 0. A not-checkable finding is left out, because Kev's report lists the finding as not checked.
  - **Catch** is the share of full Barb's findings that Kev led on. A lead earns 1 and an unsure item earns 0.5.
  - **Quiet** is the share of Kev's leads that full Barb confirmed.

  Kev is safe to lean on only when hold is 1 on every eval screen. The eval prints SAFE or NOT SAFE for the screen. Below 1, lower `KEV_PASS` for a finding Kev said clear, or `KEV_APPLIES` for a finding in a skipped skill. The eval lists every Barb finding with Kev's status and credit, and every lead Barb did not confirm.

  The scoring moved into `tools/kev/src/score.mjs`, a pure function with its own unit test. The results table in `tools/kev/evals/README.md` gains the three scores.

- 0d1fcd2: Kev holds every engine request under one limit, across his pool over the skills and his pool over each skill's code units. `KEV_MAX_IN_FLIGHT`, when set, is that limit and both pools' width; without it, `KEV_CONCURRENCY` is. A 429 from the gateway is a wait, not a failed question: Kev waits as the answer's `retry-after` says, then asks again, up to 6 times.
- 3839f03: Kev sizes every request to Kev-engine's row (8192 tokens) before it sends it. A unit over the row is cut at its middle line until each part fits, and keeps its own line numbers. The whole-screen pass runs only when it fits, and the report's `notes` say when it was skipped. A single line too long for one request is an error naming the file and line. Before, a large screen sent a request the engine refused with a 422 ("branch too long"), which failed the whole Kev pass, or one whose state the engine cut without a word.
- 019d682: The knowledge MCP server's `agent_prompt` tool serves `comparer`, the read-only subagent Edie dispatches after each rewrite. A harness can check each drafted skill change with the comparer before proposing the change. The comparer reads only two versions of one knowledge file and touches no client data. Every agent outside `barb`, `betty`, `checker`, `comparer` and `feisty` is still refused, Edie included.
- d89fc29: The knowledge MCP server's `agent_prompt` tool serves `intake`, the prompt a harness uses to decide an agent's next step from one chat message. The harness gives the agent's menu of actions, the recent messages and the new message. The prompt replies with one JSON object: do one action from the menu, answer in the chat, or ask one question back. The prompt never invents a detail value and never promises work that is not on the menu. `intake` is built for the claude-code target only and is not installed by `agents:install`.
- 8172e3b: Loki on RecursicaChat 2.0 says interviews can be in English or Spanish. His RecursicaChat instructions get a short "Languages" passage: the request or a persona file's "Interview language" line chooses the language, one set can mix the two, English is the default, and other languages are not supported yet. When asked what he can do, he says so. A new second starter, "One 15-minute interview in [English or Spanish] about [your subject]", opens the fill-in dialog with a field for each. Loki 0.4.0.
- c25120c: Porter 0.1.3: porter-adapter clones the adapter agent instructions' repository over HTTPS, and a session dispatches one porter-adapter at a time.

  - porter-adapter's instructions source gives `https://github.com/borderux/recursica.git`, not an SSH address. A port job or a harness has no SSH key.
  - Porter's session dispatch said both "in one message, so the three run at the same time" and "one at a time". It now says one at a time, each porter-adapter with only its own reference package and the target's HTTPS clone URL, each cloning into an empty folder. Three adapter builds at once ran a laptop out of memory.
  - Porter's description no longer says "in parallel".

- 3abb5c0: The unused `scratch/` and `n8n/` folders are removed. `scratch/` held two one-off migration scripts, and `n8n/` held old classification prompts that nothing reads. The package no longer ships `n8n/`.
- 8b0b13e: Stu's 0.1.2 Buzz agent and his traceability app are removed. Since 1.0.0 Stu runs in a harness only and uses neither. Stu's `PORTING.md` says the files were removed. Stu's version is 1.1.1 for that wording.

## 0.12.0

### Minor Changes

- df1e400: CircleChat host kit: one isolated stack per client. Each client stack has its own CircleChat, Slack channel, keys, gateway and job runner, in its own Docker VM. The config check refuses a client stack that could share one of these parts.

  Secrets can live in GitHub: one environment per stack in the private repo of stacks, a `deploy-secrets` workflow, and a root-owned helper on each computer that writes each secret to the file that reads the secret. `setup-host.sh --secrets-only` recreates only the gateway and the Slack notifier after a secret changes.

### Patch Changes

- df1e400: CircleChat host kit: `setup-host.sh` now writes `COMPOSE_FILE` into `.env`, so a plain `docker compose up -d` loads the agents overlay too and agents keep installing.

## 0.11.0

### Minor Changes

- 9a0abb1: ## Porter

  Porter is a new agent. The Mantine adapter is the golden adapter. When the Mantine adapter publishes a release, Porter ports the change to the other Recursica adapters: MUI v7, Beam and Angular Material.

  - **One port per adapter.** Porter reads the release, builds a reference package for each target adapter, and sends one porter-adapter to each target. The porter-adapters run at the same time. Each porter-adapter follows `ADAPTER_AGENT_INSTRUCTIONS.md` in the `borderux/recursica` repository and opens a pull request on the target adapter.
  - **One summary.** Porter posts one summary with a pull request link for each adapter. Porter never changes the Mantine adapter and never merges.
  - **Runs in Claude Code and on CircleChat.** In a session, the user names the Mantine release to port. On CircleChat, a release watcher announces each new release once, and Porter starts from that announcement.
  - **A job runner for heavy work.** `circlechat/jobd` runs each port in a separate container with a memory cap. Each machine has a limit on how many ports run at once. Each job has a fixed type and an allowed list of repositories, so a request cannot run an arbitrary command. Secrets pass by name, and a signed message tells CircleChat when a job ends.
  - **Configured in `site.json`.** Each machine can list the jobs the machine runs. A Porter block names the release to watch, the target adapters and the person to mention with results.

  ### Upgrading

  Porter needs the CircleChat host kit. On a CircleChat host, add the jobs and Porter blocks to `site.json`, rerun `circlechat/setup-node.sh` on each machine that runs jobs, and rerun `circlechat/setup-host.sh`. Then install Porter in the CircleChat UI and run `circlechat/setup-agent.sh porter`.

- 9a0abb1: ## CircleChat host kit

  One CircleChat deployment can now run on any number of machines, set up from a single config file.

  - **One config file per deployment.** `site.json` lists the machines, what each one runs, and the model routes, with the app repository and notifications. It lives on the control machine, outside any repository, with secrets in a separate `.env`. `circlechat/site.example.json` is the template, and it holds placeholders only.
  - **Any machine can be the control machine.** A Mac or a PC of any size runs CircleChat, the agents and the model gateway. Windows runs it through WSL.
  - **Setup scripts for every machine.** `setup-host.sh` sets up the control machine: the model gateway, the Slack notifier, and services that start at boot. `setup-node.sh` sets up each other machine's own services. Both work on Linux and macOS.
  - **A model gateway with fallbacks.** Agents ask for a route by name. The gateway tries the route's models in order, and the last one is the fallback.
  - **Slack notifications.** Task changes, comments that need a person, agent posts that CircleChat rejected, and stalled tasks post to Slack.
  - **Kev failover.** Barb's first-pass reviewer, Kev, can use several engines, best first, and moves to the next when one is down.
  - **Agent setup.** Barb and Betty get the app repository from the deployment's setup. Loki gets concrete steps for each turn, pinned context sizes, and summaries that stay on his own model.

  ### Upgrading

  On a CircleChat host, copy `circlechat/site.example.json` to `site.json` on the control machine, fill it in, and run `circlechat/setup-host.sh`. Run `circlechat/setup-node.sh` on each other machine.

### Patch Changes

- 7292dd9: ## Janice joins the portable agents

  Janice reviews the research team's finished work against the agents' own session transcripts. She checks Claire, Stu and Claire's subagents, and reports each claim the evidence contradicts. Until now Janice existed only as a hand-written Buzz prompt.

  - **One source for every build.** Janice now lives in `agents/janice/`, like the other agents. The Buzz prompt is built from that source.
  - **A Claude Code build.** `portable/claude-code/agents/janice.md` runs Janice in a plain session. The user names the turn and the transcript, and Janice reports findings in the session.
  - **Read-only by design.** The Claude Code build gets Read, Grep, Glob and Bash, and no tools that write. Janice reports problems and never fixes them.
  - **Porting notes.** `agents/janice/PORTING.md` says what Janice needs: access to the transcripts, the review checklist, a signal to start, and a place to report. It also explains why there is no CircleChat build yet.
  - **Clearer wording.** Seventeen sentences used "it" or "them" without naming the noun. Each now names the noun, such as the checklist, the roster or the finding. No rule changed.
  - **Not installed automatically.** Like Claire, Stu and Loki, Janice works near client data, so `npm run agents:install` leaves her out. The README and AGENT.md say so.

  ### Upgrading

  Nothing changes for agents already installed through `npm run agents:install`. On Buzz, Janice's prompt picks up the wording fixes the next time prompts are synced. Her rules are the same.

## 0.10.0

### Minor Changes

- 91eb595: ## Recursica in Grok Build

  Recursica now installs in [Grok Build](https://x.ai/news/grok-build-cli), xAI's coding agent, as one marketplace plugin.

  ```bash
  grok plugin marketplace add borderux/recursica-knowledge
  grok plugin install recursica --trust
  ```

  The plugin holds all 66 skills, Betty the designer, Barb the design reviewer with her helpers Checker and Feisty, and two MCP servers: the Recursica knowledge server and `@recursica/mcp`. In Grok the agents carry the plugin's name, so Barb is `recursica:barb`.

  - `.grok-plugin/plugin.json` makes this repository a Grok plugin, and `.grok-plugin/marketplace.json` lists the plugin.
  - `npm run agents:build` has a new `grok` target that writes the agents to `portable/grok/agents/`. The target is opt-in, so an agent joins the public plugin only by naming `grok` in its `targets:` line.
  - A new test fails the build when a Grok agent's tool list names a tool Grok does not recognize. Grok gives such an agent every tool, so a typo in Barb's list would otherwise give the reviewer write access.

### Patch Changes

- 0107430: ## Skill versions

  Each skill now has a version that follows the skill's changes. Until now every skill stayed at 0.1.0, because changesets versions only the package.

  - **Every skill catches up for v0.9.0.** The five renamed skills move to 1.0.0. The other changed skills move up one minor version, such as 0.1.0 to 0.2.0. The new undo skill keeps 0.1.0.
  - **From now on, a script versions each skill.** `npm run skills:versions` compares each changed skill with `main` and records a major, minor or patch bump with a reason. A person checks each bump, and the release writes the new versions.
  - **Major** means a rename, a removed checklist item, or fewer rule words. **Minor** means an added checklist item, a changed description, or a changed heading, table or rule word. **Patch** means wording only.
  - CI fails when a pull request changes a skill and records no bump.

  ### Upgrading

  Anything that checks a skill's version sees the new numbers after this release. Nothing else changes.

## 0.9.0

### Minor Changes

- 43ace77: ## v0.9.0

  This release rewrites every skill a second time in plain language. It adds an undo skill and eight reference layout templates, and renames five skills. It also settles about 50 house rules that two skills used to state differently. The library now has 66 skills.

  ### Breaking: renamed skills

  Five skills are renamed so that each name says what the skill is about. Anything that loads a skill by name must use the new name. Examples are an agent prompt and a project's own notes.

  - `recursica-skill-defaults` → `recursica-skill-screen-starting-state`
  - `recursica-skill-responsive-behavior` → `recursica-skill-responsive-layout`
  - `recursica-skill-naming-terminology` → `recursica-skill-names-and-terms`
  - `recursica-skill-system-conventions` → `recursica-skill-design-system-conventions`
  - `recursica-skill-screen-scaffolding` → `recursica-skill-layouts-and-templates`

  ### New
  - **`recursica-skill-undo`** holds every undo rule in one place. The skill says when an action gets an undo instead of a confirmation, and where the undo goes. The rules used to be spread across seven skills.
  - **Layout templates.** `recursica-skill-layouts-and-templates` has eight reference layouts, each as four images: desktop, a tablet held sideways, a tablet held upright, and a phone. The templates are references, not requirements, and every region in a template still follows the region's own rules.
  - **Missing components.** The design router says what to do when the theme lacks a component. Check other names, use the code's own version, and file a defect on Theme Forge. Never build the missing component.
  - **Images from the knowledge MCP.** A served skill lists the skill's images, and a new `skill_image` tool returns one image.

  ### Writing
  - Every sentence in a skill is 20 words or fewer, and the writing check enforces the limit. `node scripts/check-writing.mjs --long <file>` lists each long sentence. Agent instructions are exempt.
  - Each rule reads the way the rule would be explained out loud: an example, then a short list.
  - Words mean one thing each. "The theme" is what a designer sets in Theme Forge, and "the code" is what the application installs. "The persona" is anyone using the software. "The user" is the person the agent works with, and stands in for the team and any approver.
  - The theme sets the breakpoint widths, the layout grid, the maximum content width and the icon set. No skill states numbers for those values.

  ### House rules settled in this release

  **Layout and navigation**

  - At the tablet breakpoint or wider, sidebars and side columns stay. Below the tablet breakpoint, navigation moves into a hamburger menu and side columns stack. A table stays only if every column fits.
  - The agent confirms with the user which devices, screen sizes and orientations the application supports.
  - A top bar holds about three or four items that will not grow. More items, or items expected to grow, get a sidebar.
  - Breadcrumbs follow the depth of the application. A shallow application has none, and a top-level page never has one.
  - Every page, panel, modal and tab gets an address whenever possible. Opening a panel or a modal adds no history entry. A confirmation gets no address.
  - The navigation drawer is not a panel.
  - A layer is a style applied to a container, and a card is a component that sits on a layer. KPI tiles and dashboard items sit in a container with a layer, not in cards.
  - Each tab may hold the tab's own complete form. One form never spreads across tabs. Switching away from a tab with unsaved changes asks first.

  **Saving, messages and undo**

  - A control outside a form saves right away. Forms keep one save mode for the whole application. Drafts save when lost work would cost real rework.
  - A toast confirms success only when the result is out of view. Different events may stack briefly, and duplicates combine.
  - The button that starts any action shows the loading state. A loading button is disabled.
  - A delete that can be undone gets an undo instead of a confirmation.

  **Controls and content**

  - A field that could hold several values shows chips, one type of value per group. A value that is only ever single is a badge. A badge never shows an error.
  - Every icon-only button gets a tooltip, including the hamburger button and a chip's remove control.
  - A checkbox starts checked only when about 90 percent of personas would choose the option. The option must also have no major later effects.
  - A switch belongs in the page's content. Chrome, filter bars and toolbars use a segmented control.
  - A field that only exists for one answer is hidden until that answer is picked. A field the persona should know about is disabled until the enabling step.
  - Every field error shows below the field and replaces the help text.
  - A date or time range is one control when both ends are required. An optional end makes the range two fields.
  - A date shows a short month, the day and a four-digit year, in the order of the persona's locale.
  - A placeholder shows a format example only when the format is required. A label has at most three words.
  - An explanation never sits on the page. The explanation goes behind a tooltip, a popover or a link to help.

  **Tables and charts**

  - Table cells are not editable, except for a small edit to one cell where a mistake costs little. An editable cell saves right away.
  - Only inset tables paginate. A full-size table loads more rows as the persona scrolls. The rows may scroll inside a table fixed in place.
  - A chart always comes from a charting library, never from components. The chart's colors come from a palette in the theme.
  - 7 ± 2 is a guideline, not a hard limit. Going well past the guideline suggests a different pattern.

  ### Upgrading

  ```bash
  git pull
  npm run agents:install
  ```

  Update any prompt or note that loads a renamed skill by the old name. On a CircleChat host, also run `circlechat/sync-skills.sh`.

  **Full changelog:** https://github.com/borderux/recursica-knowledge/compare/@recursica/knowledge@0.8.0...main

## 0.8.0

### Minor Changes

- bbafacc: ## v0.8.0

  This release adds 13 design-rules skills, four agents that design and review screens and maintain the knowledge, and a plain-language rewrite of every skill. The release covers 95 merged changes since v0.7.0.

  ### New design-rules skills

  Thirteen skills join the design rules:

  - `recursica-skill-defaults` — what a screen shows before the user touches the screen
  - `recursica-skill-feedback-messaging` — toasts, banners, success and error messages
  - `recursica-skill-filters` — filter bars, search over a list and date ranges
  - `recursica-skill-icon-semantics` — fixed icon meanings and when an icon needs a label
  - `recursica-skill-information-architecture` — the object map an app is built on, agreed before any screen
  - `recursica-skill-layers` — the numbered background levels that set component colors
  - `recursica-skill-live-regions` — what a screen reader announces when content changes
  - `recursica-skill-naming-terminology` — names and terms in an interface
  - `recursica-skill-panels-modals` — choosing between a panel, a modal and a page
  - `recursica-skill-responsive-behavior` — layouts below desktop
  - `recursica-skill-screen-priority` — ranking what matters on a screen
  - `recursica-skill-screen-scaffolding` — the header, navigation, footer and regions of a page
  - `recursica-skill-typography-semantics` — headings, emphasis and type styles

  The library now has 65 skills: 39 component skills, 23 design-rules skills, 2 psychology skills and the design router.

  ### Every skill rewritten in plain language
  - **WRITING.md** sets the rules for all text in the repository: American English, specific nouns instead of pronouns, the subject first, short sentences at a 9th-grade reading level, and designer vocabulary.
  - **Variants come from the project.** A component skill tells the agent to get the project's variants from the Recursica MCP server, because a designer can add variants in Theme Forge. A skill never says what a component lacks. Where a rule depends on an option, the skill says "If the project has X, use X. Otherwise, …".
  - **No theme details.** The theme sets sizes, spacing, borders, colors and animation, so no skill lists those properties or the tokens behind the properties. Each "Styling set by tokens" section holds one instruction: never set or override the styling.
  - **No code or library names** in any skill. Skills work the same for every adapter.
  - **Short, consistent headings** in every component skill: When to use, When not to use, Variants, Rules, Accessibility, Styling set by tokens, Related skills, Open questions and Pre-flight checklist.
  - **Decisions recorded.** House rules settled during the rewrite are in `docs/open-questions.md`. For example, a panel is never modal, a link can be the primary call to action, a field never shows success, and a table scrolls sideways only as a last resort.

  ### Agents
  - **Betty** designs and builds screens on Recursica from a product request, and opens a pull request with a live preview.
  - **Barb** reviews a screen against the skills and reports each violation with a file and line. Barb writes nothing. Checker and Feisty, two helper subagents, check each skill and test each finding.
  - **Alan** maintains the knowledge. Alan turns designer feedback and Barb's findings into pull requests against the skills.
  - **Edie** rewrites skills and agent instructions to follow WRITING.md. A read-only comparer subagent checks that no rule changed. Edie runs in Claude Code only.
  - **Kev** (`tools/kev`) gives Barb a fast first pass over a screen.
  - **Research agents** that work with client data, Claire, Stu and Loki, are now in the portable format. They run only where their data fence can be enforced.
  - Agents are defined once in `agents/<name>/` and built for Claude Code, Buzz and CircleChat.

  ### Install and update
  - **One command installs or updates the design agents in Claude Code:** `npm run agents:install`. `npm run agents:install:check` reports what is out of date.
  - **CircleChat setup scripts** install Betty, Barb and Alan on a self-hosted CircleChat.
  - **The knowledge MCP server** serves the skills to agents.

  ### Checks and tooling
  - `npm run skills:check` runs every skill check: structure, glossary definitions, shared passages, open questions, wiring to the agents, and the writing check.
  - `npm run writing:flags` lists pronouns and vague words for a person to review. In CI, each flag is a warning on the pull request.
  - `npm run skills:manifest` works out which skills apply to a screen from the components the screen imports, now including Angular component names.
  - `npm run skills:routing` scores how well a model picks the right skill from the descriptions.

  ### Safety
  - Commits, pull requests and issues are checked for client names, personal email addresses and phone numbers before the text is published.
  - A hook requires the operator's sign-off trailers on every commit an agent makes.
  - Agents that handle client data run inside a tool fence, set per agent and per community.
  - Agents cannot read source from a checkout that git does not track, or read the operator's credential store.

  ### Upgrading

  ```bash
  git pull
  npm run agents:install
  ```

  On a CircleChat host, also run `circlechat/sync-skills.sh`.

  **Full changelog:** https://github.com/borderux/recursica-knowledge/compare/@recursica/knowledge@0.7.0...main

## 0.7.0

### Minor Changes

- d9505a9: Revised skills layout

## 0.6.0

### Minor Changes

- 4827885: Updated Table description in docs

## 0.5.0

### Minor Changes

- fecda27: Added docs for missing components

## 0.4.0

### Minor Changes

- e78ec51: Added Table to component docs

## 0.3.0

### Minor Changes

- 0ebfc62: Revised layout of repo

## 0.2.0

### Minor Changes

- 407b8f0: Updated release
