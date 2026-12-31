<!-- Built from agents/names.json by `npm run agents:names`. Never edit this file. -->

# Agents' IDs, names and jobs

**Each agent and each helper has a permanent ID, from its job.** The ID never changes. Folders, configs, keys, installs, accounts and code use the ID, never a name. Until the move to the new IDs, they keep the old ID in the tables below.

**The Name is a label.** Changing a Name changes nothing else, and needs no reinstall.

- **An agent's Name is on the agent's page in RecursicaChat.** An admin changes the Name there, and the agent's @mention follows. The Name below is the default, for an agent a server does not have yet.
- **A helper's Name is in `agents/names.json`.** Change the Name there, run `npm run agents:names`, and open a pull request.

## Where a name goes

- **No prompt, document or code holds a name.** Each one says the job, such as "the research analyst".
- **Code that shows a name reads the name.** An agent's Name comes from the chat server, and a helper's Name comes from the knowledge server's `agent_names` tool. When code cannot read the Name, the code shows the job, never an old name and never the ID.
- **A name and a job shown together are the name with the job in brackets.**
- **`runtime/recursicachat.json` holds each agent's default Name and job for now**, because the cluster's sync reads both there. `npm run agents:names:check` fails when either differs from `agents/names.json`.
- **An agent's or a helper's folder is the ID.** A folder that still ends with an old name is fine until the folder moves.

## Agents people talk to

| ID | Name | Job | Old ID | What it does |
|---|---|---|---|---|
| `research-analyst` | Reno | Research analyst | `claire` | Turns interview transcripts into tagged records, write-ups and personas |
| `ui-designer` | Tampa | UI designer | `betty` | Turns a product request into a working prototype with a preview |
| `ui-design-reviewer` | Omaha | UI design reviewer | `barb` | Reviews screens against the design system's rules |
| `project-librarian` | Aspen | Project librarian | `stu` | Answers questions from the project's research and design work, with quotes |
| `interview-writer` | Kona | Synthetic interview writer | `loki` | Writes synthetic interview transcripts for testing and demos |
| `knowledge-maintainer` | Plano | Knowledge maintainer | `alan` | Turns feedback and review findings into knowledge changes |
| `writing-editor` | Mesa | Writing editor | `edie` | Rewrites documents to follow guidelines without changing the meaning |
| `adapter-dev` | Bend | Adapter dev | `porter` | Creates new adapters and maintains existing ones |
| `improvement-analyst` | Napa | Improvement analyst | `otto` | Builds the nightly improvement report and suggests changes |

## The research analyst's helpers

| ID | Name | Job | Old ID | What it does |
|---|---|---|---|---|
| `transcript-recorder` | Osaka | Transcript recorder | `scribe` | Records each conversation's lines and corrects them against the dictionary |
| `dictionary-maintainer` | Perth | Dictionary maintainer | `lexicon` | Proposes dictionary terms for a person to approve |
| `quote-labeler` | Hanoi | Quote labeler | `tagger` | Labels each line of a conversation with emotion, pain and other classifiers |
| `theme-finder` | Goa | Theme finder | `analyst` | Writes interview findings and discovers themes |
| `persona-writer` | Bali | Persona writer | `persona` | Creates personas from interview findings |

## The UI design reviewer's helpers

| ID | Name | Job | Old ID | What it does |
|---|---|---|---|---|
| `qa-decision-model` | Milan | QA decision model | `kev` | Makes the review's quick first pass: finds likely broken rules and flags them as leads |
| `skill-checker` | Cork | Skill checker | `checker` | Checks one screen against one skill |
| `finding-challenger` | Porto | Finding challenger | `feisty` | Tries to prove each finding wrong |
| `question-writer` | Dover | Question writer | `explainer` | Turns one first-pass lead into a plain question for a person |
| `token-validator` | Split | Theme validator | `barb-theme` | Checks that each theme token is used for its purpose |

## Steps with a name and no job

| ID | Name | Old ID | What it does |
|---|---|---|---|
| `rule-change-checker` | Auditor | `comparer` | Compares two versions of a document for rules that were lost, changed or added |
| `request-reader` | Intaker | `intake` | Reads a chat message to an agent and picks the agent's next step |
| `pii-screener` | Screener | `screener` | Flags likely personal details in transcripts before a research repo takes them |
| `adapter-updater` | Updater | `adapter-updater` | Keeps each Kobo on its latest adapter |

## Helpers with no name

Each one has an ID under its agent's ID. A label for one is its skill alone, the part after the slash.

| ID | Old ID | What it does |
|---|---|---|
| `ui-designer/objects` | `betty-objects` | Proposes the object list |
| `ui-designer/flows` | `betty-flows` | Proposes each persona's flows |
| `ui-designer/frame` | `betty-frame` | Proposes the app's shell around every screen |
| `ui-designer/main-pages` | `betty-main-pages` | Proposes the main pages, in order, with names |
| `ui-designer/header-footer` | `betty-header-footer` | Proposes the tools for the whole app, the header and the footer |
| `ui-designer/screens` | `betty-screens` | Proposes each screen's regions and components |
| `ui-designer/forms` | `betty-forms` | Proposes each screen's form |
| `ui-designer/data-display` | `betty-data-display` | Proposes the tables and lists |
| `ui-designer/states` | `betty-states` | Proposes each screen's states |
| `ui-designer/dialogs` | `betty-dialogs` | Proposes the panels and modals |
| `ui-designer/responsive` | `betty-responsive` | Proposes the layouts below desktop |
| `ui-designer/copy` | `betty-copy` | Proposes the words on each screen |
| `ui-designer/accessibility` | `betty-accessibility` | Proposes the accessibility plan |
| `ui-designer/mock-data` | `betty-mock-data` | Proposes the mock-data spec |
| `adapter-dev/adapter` | `porter-adapter` | Ports one released change to one other adapter |
| `adapter-dev/starter` | `porter-starter` | Makes one new Kobo |
| `adapter-dev/release` | `porter-release` | Reads one adapter release's notes for one prototype repo |
