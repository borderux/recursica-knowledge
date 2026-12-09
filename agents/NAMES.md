# Agents' display names

**Each agent people talk to has a display name: its role first, then its name in brackets.** An example is "Research analyst (Claire)". The helpers these agents name in their messages have one too.

A display name is only a label for people, and a folder name. The handle stays `@claire`. IDs, configs, keys and chats keep their names.

## Where a display name goes

- In a document people read, the first mention of an agent or helper uses its display name. Later mentions use the short name.
- Every list or table of agents uses display names.
- Each agent's folder here is its display name as a folder name: lower case, each run of other characters a hyphen. "Research analyst (Claire)" keeps its files in `agents/research-analyst-claire/`. The handle in the front matter of its `SKILL.md` stays `claire`, and every built file, served prompt and install keeps the handle. `npm run agents:names:check` fails when a folder differs.
- Each helper below keeps its files in a folder named the same way, under its agent's `subagents/`, such as `agents/research-analyst-claire/subagents/persona-writer-percy/`. The `id:` line in the front matter of its `SKILL.md` keeps its ID, `persona`, and every built file, served prompt and install keeps the ID. Kev's code is in `tools/quick-qa-analyst-kev/`. `npm run agents:names:check` fails when a helper's folder differs.
- An agent's instructions keep the short name. A model reads them, and a change there is a method change.
- On RecursicaChat, each agent's name in the chat is its display name. `circlechat/rc-sync.sh` sets it from `"displayName"` in `agents/<folder>/runtime/recursicachat.json`. `npm run agents:names:check` fails when a runtime file's name differs from this list, and CI runs it. A server too old to take a name keeps the name on the agent's page, and the sync prints one warning.

## Agents people talk to

| Display name | Handle | What it does |
|---|---|---|
| Research analyst (Claire) | `claire` | Turns interview transcripts into tagged records, write-ups and personas |
| UI designer (Betty) | `betty` | Turns a product request into a working prototype with a preview |
| UI design reviewer (Barb) | `barb` | Reviews screens against the design system's rules |
| Project librarian (Stu) | `stu` | Answers questions from the project's research and design work, with quotes |
| Synthetic interview writer (Loki) | `loki` | Writes synthetic interview transcripts for testing and demos |
| Knowledge maintainer (Alan) | `alan` | Turns feedback and review findings into knowledge changes |
| Agent auditor (Janice) | `janice` | Checks the research team's work against their session transcripts |
| Writing editor (Edie) | `edie` | Rewrites documents to follow guidelines without changing the meaning |
| Adapter dev (Porter) | `porter` | Creates new adapters and maintains existing ones |
| Improvement analyst (Otto) | `otto` | Builds the nightly improvement report and suggests changes |

Otto runs in the harness only and has no folder here.

## Claire's helpers

| Display name | ID | What it does |
|---|---|---|
| Transcript recorder (Scribe) | `scribe` | Records each conversation's lines and corrects them against the dictionary |
| Dictionary maintainer (Lexicon) | `lexicon` | Proposes dictionary terms for a person to approve |
| Quote labeler (Tagger) | `tagger` | Labels each line of a conversation with emotion, pain and other classifiers |
| Theme finder (Analyst) | `analyst` | Writes interview findings and discovers themes |
| Persona writer (Percy) | `persona` | Creates personas from interview findings |

## Barb's helpers

| Display name | ID | What it does |
|---|---|---|
| Quick QA analyst (Kev) | `kev` | Barb's quick first-pass reviewer: finds likely broken rules and flags them as leads |
| Skill checker (Checker) | `checker` | Checks one screen against one skill |
| Finding challenger (Feisty) | `feisty` | Tries to prove each finding wrong |
| Question writer (Explainer) | `explainer` | Turns one of Kev's leads into a plain question for a person |
| Theme validator (Val) | `barb-theme` | Checks that each theme token is used for its purpose |

Kev lives in `tools/quick-qa-analyst-kev/`, not under Barb's folder.

## No display name

Betty's specialists, such as `betty-forms`, keep their IDs. So do Edie's Comparer, Porter's `porter-adapter` and `porter-starter`, Intake, the screener and the adapter updater. None of them speaks to people in a chat.
