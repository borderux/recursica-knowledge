# kev

Two pieces, two names:

- **Kev-engine**: the local model (jaredpalmer/kev, a System One-compatible server). Setup: [ENGINE.md](ENGINE.md). Results: [evals/](evals/README.md). It answers
  yes/no questions with probabilities and knows nothing about design rules.
- **The QA decision model** (this program): reads a screen and the skills, asks Kev-engine the questions, and
  writes the report. The UI design reviewer runs the QA decision model; the QA decision model talks to Kev-engine.

Kev-engine's own settings (`KEV_FUSED`, `KEV_CUDA_GRAPHS`, …) belong to the engine. This
program's settings are the other `KEV_*` variables in `src/config.mjs`.

A fast, cheap **first pass** of the UI design reviewer's review, using Kev-engine (local model). It does not replace the UI design reviewer.
Use it for the quick fix-and-recheck rounds. The UI design reviewer's full review still has to go quiet twice before the
designer sees a screen.

## How it maps to the UI design reviewer

| The UI design reviewer    | kev                                                                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manifest picks the skills | Same script, same output, from the knowledge MCP server. Never judged.                                                                                                                          |
| One `checker` per skill   | Code splits the screen into line-numbered chunks. Kev-engine answers one yes/no per checklist item per chunk. A second pass asks, over the whole screen, whether something required is missing. |
| `feisty` refutes findings | Not replaced. Anything likely is reported as a **lead**, not a finding. The UI design reviewer's full review confirms.                                                                          |
| `file:line`               | A line range (the chunk). The UI design reviewer's full review pins the line.                                                                                                                   |
| No write tools            | Read-only by construction: Kev-engine has no tools, and this code only reads.                                                                                                                   |
| Ignores caller hints      | The agent ignores extra direction in the message and says so.                                                                                                                                   |

It never hands the UI design reviewer's full review a list of skills to check. The UI design reviewer's own rules reject a narrowed review.

## Steps

1. Manifest picks the skills (unchanged from the UI design reviewer). The QA decision model asks the knowledge MCP server, which runs
   the manifest script on the screen's files and gives each skill's text. Every answer names the
   knowledge commit, and the report names it too: `knowledge.commit`, and `commit`, in `--json`. When the server moves to a new commit during a
   run, the QA decision model reads every skill again on the new commit, once; a second move fails the run.
2. Design-rules skills are dropped if no file on the screen builds what they cover
   (`KEV_APPLIES`, lenient). Component skills always stay: an import matched them.
3. Items code can't decide (browser-only, or about process like "the test was applied") are set
   aside (`KEV_CHECKABLE`). Cached per item, so it's asked once ever. Items under the checklist's
   `### Confirmed with the user, not in the code` sub-heading are set aside without a question.
4. Each remaining item is asked per file (whole files up to `KEV_FILE_MAX_LINES`, chunks
   beyond), then once over the whole screen for anything missing.

## Component mode

**The QA decision model also runs on one Recursica adapter component's own code, before the UI design reviewer's checker on the same
component** (`src/component.mjs`, since the QA decision model 0.2.0). A review harness runs it for an adapter repo:

```sh
node bin/kev.mjs --json --root <adapter> --component Panel --items <items.json> <adapter>/src/components/Panel/Panel.tsx
```

- **The skill is the component's own,** from the knowledge server's component manifest,
  `skills_for_component`. It maps the name exactly, case and dashes aside: `Panel` is
  `recursica-skill-panel`, and `TextField` and `text-field` are `recursica-skill-text-field`. The QA decision model adds
  no design-rules skill. A component file imports the UI kit it wraps, not a Recursica adapter, so the
  screen manifest would name only the design rules for every screen, and those are about composing a
  screen.
- **No skill, or more than one, fails the run** with the server's reason, such as `kev failed: no
skill for Radio: …`. The QA decision model never checks a component against a guessed skill. A server older than
  the component manifest answers `unknown tool: skills_for_component`, and the run fails the same way.
- **The caller says which items are in scope.** `--items` names a JSON list of the skill's checklist
  items, each its text or its key (lower case, quotes and the box dropped, white space as one). The QA decision model
  asks only about those, and reports every other item as `out-of-scope`. The QA decision model never computes a scope
  of its own: the review harness computes it, so the scope has one implementation. A listed item the
  skill doesn't have fails the run, because the scope and the skill disagree.
- **The QA decision model's usual passes run on each in-scope item,** with the same questions as on a screen: whether
  the source can decide it, whether each unit breaks it, and whether something it requires is
  missing from the component's files as a whole. Every unit is asked about, with markup or without:
  a component's rules govern its logic too. The QA decision model reads only the files given, and follows no import.
- **The report says so:** `mode: "component"`, `component: { name, skill, match }` and
  `scope: { asked, outOfScope }` in `--json`, and a line in the markdown report.

The engine was trained on screens. How often the UI design reviewer confirms the QA decision model's leads on components is measured
in the review harness's adapter eval, as the share of the QA decision model's leads the UI design reviewer confirms.

## Each request fits the engine

**The QA decision model sizes every request to Kev-engine's row before it sends it** ([src/fit.mjs](src/fit.mjs)). The engine
packs a request as one row of `KEV_ENGINE_MAX_TOKENS` (8192) tokens: the state, then each question. It cuts
a longer state without a word, so the model would judge code it never saw. It refuses a question that no
longer fits beside the state with a 422 (`branch too long`), which fails the whole pass.

- **A unit whose request is over the row is cut in two at its middle line**, again until each part fits.
  Each part keeps its own line numbers, so a lead still cites the right lines.
- **The whole-screen pass runs only when the whole screen, with the skill's brief, fits one request.**
  Otherwise it is skipped, and the report's `notes` say so for each skill.
- **A single line too long for one request is an error that names the file and line**, never a request
  the engine would cut or refuse.
- **The QA decision model has no tokenizer, so it counts characters, and each digit as one token**, as the engine's
  tokenizer makes them. Every other character counts as 1/`KEV_CHARS_PER_TOKEN` (2.4) of a token. A
  count of characters alone fell short on short numbered lines and on numbers, such as an SVG path:
  a line's number (` 12|`) is 6 characters and 5 or 6 tokens. Measured with the engine's tokenizer
  on 786 line-numbered TS and TSX texts and the eval screens' states, the count is 0.79 of the real
  one at the median, and at most 1.12 times short. The engine's `KEV_DATE_FACTS` preprocessing, off
  by default, would add text the QA decision model doesn't count.
- **A request the engine still refuses as too long (422) is cut in two and asked again.** The engine
  cuts the state at its row, and then refuses every question, so a refusal is the engine's own
  count saying the request was over. A unit is cut at its middle line, each half keeping its line
  numbers; the whole-screen pass is skipped; the report's `notes` name each. One estimate that fell
  short costs a request, never the review. Any other engine error still fails the pass.

## Statuses

- **lead**: p ≥ `KEV_FLAG` (0.5). Likely violation.
- **unsure**: between `KEV_PASS` (0.15) and the flag. Not cleared.
- **not-checkable**: needs a running page, or is about process. Reported as not checked.
- **clear**: below `KEV_PASS` everywhere.

"Nothing flagged" means ready for the UI design reviewer's full review, not clean.

## Run it

The QA decision model reads the skills only through the knowledge MCP server, `tools/knowledge-mcp/server.mjs` in
its HTTP mode, with a key of its own. On the cluster, the kit runs the server and makes the QA decision model's key
("The knowledge MCP server" in the cluster kit's README, in the private
`borderux/recursica-cluster` repository), and the QA decision model runs from the served export,
`/opt/recursica-knowledge/current/tools/quick-qa-analyst-kev`. The QA decision model sends the screen's files as contents: the server
runs as its own account and reads no file of the QA decision model's.

```sh
npm install
export KNOWLEDGE_MCP_URL=http://127.0.0.1:4011/mcp       # the knowledge MCP server
export KNOWLEDGE_MCP_KEY_FILE=/path/to/kev.key           # the QA decision model's key; engine defaults to http://localhost:8009
node bin/kev.mjs --root /path/to/app /path/to/app/src/routes/Users.jsx
node bin/kev.mjs --json … > kev.json      # for eval
node bin/kev.mjs --component Panel --items items.json …/Panel.tsx   # one adapter component (see "Component mode")
KEV_MOCK=1 node bin/kev.mjs …         # offline dry run, fake numbers, token estimate
```

## CircleChat

Provision an agent with the **socket** runtime (Members → Provision agent), then on the host:

```sh
CC_BOT_TOKEN=cc_… WSS=wss://<host>/agent-socket CC_URL=https://<host> \
KNOWLEDGE_MCP_URL=… KNOWLEDGE_MCP_KEY_FILE=… APP_ROOT=… TYPESAFE_API_KEY=… node agent.mjs
```

Mention it with screen paths (relative to `APP_ROOT`). It reacts 👀, runs, and posts the report
to the thread via `/api/agent-api/post_message`. A failed run posts the failure; it never goes silent.

## Before trusting it: eval

Run the UI design reviewer's full review and kev on the same screens, save the UI design reviewer's surviving findings as
`[{ skill, checklistItem, file, line }]`, then:

```sh
node eval.mjs --kev kev.json --barb barb.json
```

The eval prints three scores from 0 to 1. The counts behind each score sit beside the score as
context. A finding whose checklist text differs between the two runs is unmatched: the eval lists
the finding and leaves the finding out of every score.

| Score | What the score measures                                                             | Credit for each item                                                                                                                                      |
| ----- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hold  | Share of the UI design reviewer's findings that the QA decision model did not clear | lead 1, unsure 1, clear 0, skill skipped 0. A not-checkable finding is left out, because the QA decision model's report lists the finding as not checked. |
| catch | Share of the UI design reviewer's findings that the QA decision model led on        | lead 1, unsure 0.5, clear 0, skill skipped 0, not-checkable 0                                                                                             |
| quiet | Share of the QA decision model's leads that the UI design reviewer confirmed        | a confirmed lead 1, a lead the UI design reviewer did not confirm 0                                                                                       |

**Hold decides whether the QA decision model is safe to lean on.** A hold below 1 means a first pass let a real
violation through. The QA decision model is safe only when hold is 1 on every screen of a handful, and the eval
prints SAFE or NOT SAFE for each screen. Below 1, the eval lists each finding the QA decision model let through:

- For a finding the QA decision model said clear, lower `KEV_PASS`.
- For a finding in a skipped skill, lower `KEV_APPLIES`.

**An unsure item earns half credit in catch.** The QA decision model's report lists an unsure item and does not
clear the item, but the report does not mark the item as likely. Half is a guess, like
`KEV_FLAG` and `KEV_PASS`, and `UNSURE_CREDIT` in `src/score.mjs` sets the value.

A score with no item behind the score prints `n/a`, and a screen with no hold score is never
safe. The eval also lists every UI design reviewer finding with the QA decision model's status and credit, and every lead the UI design reviewer
did not confirm, so each score traces to named checklist items.

## Cost

Dry run on a sample screen (45 skills, 8 files, ~1,400 lines): about 1,000 engine calls and
~4M input tokens cold. A round after a small edit reuses the cache (`.kev-cache.json`) and
drops to ~90 requests. Most of that repeat cost is the whole-screen "missing" pass, which reruns
whenever any file changes. Knobs: `KEV_BATCH`, `KEV_SKILL_CHARS`, `KEV_CHUNK_LINES`,
`KEV_SCREEN_MAX_LINES`, `KEV_CONCURRENCY`, `KEV_ENGINE_MAX_TOKENS`, `KEV_CHARS_PER_TOKEN`. See `src/config.mjs`.

## Requests at once

**Set `KEV_MAX_IN_FLIGHT` to the gateway key's `max_parallel`.** The QA decision model holds every engine request under
that one limit, across the pool over the skills and the pool over each skill's code units. Without it,
`KEV_CONCURRENCY` is the limit. A request past the key's cap gets a 429 from the gateway. The QA decision model waits as
the answer's `retry-after` says, then asks again, up to 6 times.

## Known gaps

- Kev-engine's limit on questions per call isn't documented: `KEV_BATCH=25` is a guess. Its row limit is
  known and kept (see "Each request fits the engine").
- Taking the max over many chunks inflates false leads. The eval shows how much.
- Render-only rules stay unchecked, same as the UI design reviewer without a running page.
