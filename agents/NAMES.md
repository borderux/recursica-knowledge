# Agents' names and jobs

**Each agent people talk to has a name and a job.** Claire's job is "Research analyst". People see them together as the name with the job in brackets: "Claire (Research analyst)". The helpers these agents name in their messages have a name and a job too.

The name and the job are labels for people, and the folder names here. The handle stays `@claire`. IDs, configs, keys and chats keep their names.

## Where a name and job go

- In a document people read, the first mention of an agent or helper gives the name with the job in brackets, such as "Claire (Research analyst)". Later mentions use the name alone.
- Every list or table of agents gives both.
- Each agent's folder here is its job and name as a folder name: lower case, each run of other characters a hyphen. Claire keeps her files in `agents/research-analyst-claire/`. The handle in the front matter of her `SKILL.md` stays `claire`, and every built file, served prompt and install keeps the handle. `npm run agents:names:check` fails when a folder differs.
- Each helper below keeps its files in a folder named the same way, under its agent's `subagents/`, such as `agents/research-analyst-claire/subagents/persona-writer-percy/`. The `id:` line in the front matter of its `SKILL.md` keeps its ID, `persona`, and every built file, served prompt and install keeps the ID. Kev's code is in `tools/quick-qa-analyst-kev/`. `npm run agents:names:check` fails when a helper's folder differs.
- An agent's instructions keep the name alone. A model reads them, and a change there is a method change.
- On RecursicaChat, each agent's Name is its name and its Job is its job. `circlechat/rc-sync.sh` sets both from `"name"` and `"job"` in `agents/<folder>/runtime/recursicachat.json`, and nobody can change them on the agent's page. The chat shows "Claire (Research analyst)" over each message, and "Claire" everywhere else, with the job as a tooltip. `npm run agents:names:check` fails when a runtime file differs from this list, and CI runs it.
- On a server too old to take a job, the sync sets the Name to the name with the job in brackets, "Claire (Research analyst)", and prints one warning. On a server too old to take a name, the sync sets neither, and prints one warning.
- Helper rows in an agent's status messages show the name with the job in brackets, such as "Kev (Quick QA analyst)".

## Agents people talk to

| Name | Job | Handle | What it does |
|---|---|---|---|
| Claire | Research analyst | `claire` | Turns interview transcripts into tagged records, write-ups and personas |
| Betty | UI designer | `betty` | Turns a product request into a working prototype with a preview |
| Barb | UI design reviewer | `barb` | Reviews screens against the design system's rules |
| Stu | Project librarian | `stu` | Answers questions from the project's research and design work, with quotes |
| Loki | Synthetic interview writer | `loki` | Writes synthetic interview transcripts for testing and demos |
| Alan | Knowledge maintainer | `alan` | Turns feedback and review findings into knowledge changes |
| Janice | Agent auditor | `janice` | Checks the research team's work against their session transcripts |
| Edie | Writing editor | `edie` | Rewrites documents to follow guidelines without changing the meaning |
| Porter | Adapter dev | `porter` | Creates new adapters and maintains existing ones |
| Otto | Improvement analyst | `otto` | Builds the nightly improvement report and suggests changes |

Otto runs in the harness only and has no folder here.

## Claire's helpers

| Name | Job | ID | What it does |
|---|---|---|---|
| Scribe | Transcript recorder | `scribe` | Records each conversation's lines and corrects them against the dictionary |
| Lexicon | Dictionary maintainer | `lexicon` | Proposes dictionary terms for a person to approve |
| Tagger | Quote labeler | `tagger` | Labels each line of a conversation with emotion, pain and other classifiers |
| Analyst | Theme finder | `analyst` | Writes interview findings and discovers themes |
| Percy | Persona writer | `persona` | Creates personas from interview findings |

## Barb's helpers

| Name | Job | ID | What it does |
|---|---|---|---|
| Kev | Quick QA analyst | `kev` | Barb's quick first-pass reviewer: finds likely broken rules and flags them as leads |
| Checker | Skill checker | `checker` | Checks one screen against one skill |
| Feisty | Finding challenger | `feisty` | Tries to prove each finding wrong |
| Explainer | Question writer | `explainer` | Turns one of Kev's leads into a plain question for a person |
| Val | Theme validator | `barb-theme` | Checks that each theme token is used for its purpose |

Kev lives in `tools/quick-qa-analyst-kev/`, not under Barb's folder.

## No name or job

Betty's specialists, such as `betty-forms`, keep their IDs. So do Edie's Comparer, Porter's `porter-adapter`, `porter-starter` and `porter-release`, Intake, the screener and the adapter updater. None of them speaks to people in a chat.
