# Porting the research analyst

Permanent ID: `research-analyst`. Until the folders and installs move to it, the files and the installs use `claire`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

**Read this before copying the prompt. A prompt does not carry a data fence.**

The service accounts and the MCP servers enforce the research analyst's isolation: one client per Google
service account, read-only and read-write credentials kept separate, `allowedDatasets` on the
BigQuery proxy, and an IAM boundary it cannot cross. **Not one word of it is enforced by the
prompt.**

Suppose `portable/claude-code/agents/claire.md` is copied into another project and wired to one
broad Google credential because that was easier. It becomes an agent that will read every client
that credential reaches, and nothing will warn anyone. It will still say "Another client's data
is out of reach" while doing it. That sentence describes an environment; it does not guard one.

The second thing the prompt does not carry is the **separation between the subagents**. The transcript recorder
applies dictionary corrections and cannot write the dictionary; the dictionary maintainer proposes dictionary
terms and holds no Drive tools at all. That split stops the agent making a correction from also
manufacturing the evidence justifying it. Each subagent's tool allowlist enforces it, and it
survives the port only if those allowlists are rebuilt.

The knowledge maintainer and the UI designer port because they touch no client data. The research analyst ports only if both fences are
rebuilt first.

## On RecursicaChat 2.0

**On RecursicaChat 2.0, the research analyst works on a research repo in GitHub, not on BigQuery and Drive.** Its
instructions there are `portable/recursicachat/agents/claire/INSTRUCTIONS.md`, built from
`SKILL.recursicachat.md` and `platform/recursicachat.md`, not from `SKILL.md`. Its method on the other
targets reads a client dataset, and none exists there. It runs as one agent, with no subagents: the
research repo's review stands in for "the dictionary maintainer proposes; a human approves". The cluster's `rc-sync` sets
the instructions, with the autonomy, the sandbox and the starters in `runtime/recursicachat.json` and
the model and the monthly budget in the stack's site.json.

**It works one interview and one pass per turn,** and keeps its progress on its pull request's branch,
in the study's `analysis.json`. A restart, or a long study, then loses nothing and never fills its
context. A person says "continue" for each next step, until its harness drives the steps.

The fence on RecursicaChat 2.0 rests on these settings, each checked outside the prompt:

| Setting | How the setting holds |
|---|---|
| **Its repo tools only** | The research analyst's repos MCP server runs outside the RecursicaChat server, as its own account, and reaches GitHub through its two GitHub Apps. It is granted to the research analyst alone. Its tools read the research repo and the two artifact repos, and write only to the research repo, only on `claire/` branches, only its paths, and never merge or delete. No key or token reaches its sandbox, the server or a prompt. |
| **Every write is a pull request** | The research repo's rules on `main` require a pull request, a code owner's review and its check, with no bypass for an app. Its check refuses a path outside its app's list. |
| **A person approves each proposal** | The server's rule for `propose_changes` is Ask. The reads are Allow. |
| **The Docker sandbox** | `runtime/recursicachat.json`, set by the sync. |
| **The model through the gateway only** | site.json's model must be one of its routes, and its cloud switch is off. |

The research repos server and its install are in the harness repository, beside the interview writer's harness.

## What ships today, and what does not

| | State |
|---|---|
| `portable/claude-code/agents/claire.md` | **Ships.** The orchestrator prompt, generated. |
| `portable/claude-code/agents/{scribe,lexicon,tagger,analyst}.md` | **Ships.** The four subagents, generated. |
| `agents/research-analyst-claire/runtime/claude-code.json` | **Ships.** Model, tool allowlist, subagent names. |
| `portable/harness/agents/{claire,lexicon,tagger,analyst,persona}.md` | **Ships.** The prompts for a harness, generated from `platform/harness.md`. A harness gives a model with no tools the material in the message, and code checks the reply and writes the files. The knowledge MCP server serves these five with `agent_prompt` and the target `harness`. |
| The two fenced MCP servers | **Does not ship.** Build these; see below. |
| opencode | **Not a target.** See below. |

**The research analyst is still not a drop-in**, because the row that does not ship is the one that matters.
All five prompts are here, but the two fenced MCP servers they name are not. Until those servers
exist, the research analyst fails its own pre-flight check, which is the correct result.

### The four subagents

Put `claire.md` and the four subagents in `.claude/agents/`, and replace `@SLUG@` with the
client's slug in all five. The names have to match. The file's `name:` and its `subagents` list
must resolve to the same string, because the research analyst dispatches `scribe-@SLUG@`.

**Do not widen their `tools:` line.** The transcript recorder has no write access to `project_dictionary`, and
the dictionary maintainer holds no Drive tools at all. The allowlist in each file's front matter enforces that
separation, and nothing else does. The prose explains the rule; the allowlist is the rule. In the
source, each subagent's allowlist sits in the `front-matter` block of the subagent's
`platform/session.md`.

The theme finder is the only one bound to the **read-only** BigQuery server (`bq-@SLUG@-ro`). Keep that
binding. The theme finder writes findings and a Drive document, and has no reason to write transcript rows.

The subagents use `@SLUG@` rather than `{{TOKEN}}`, and **that difference is deliberate; do not
tidy it away.** `{{TOKEN}}` values are per-community install values that Buzz's export
swapped in both directions. Every value declared there is replaced as a substring across every
prompt. Declaring a client slug as a token would therefore silently rewrite unrelated words
wherever that short string appeared. `@SLUG@` values are per-client deploy values expanded once
by a shell script and never swapped back. The two lifecycles need two syntaxes. Unifying them is the mistake `buzz-agents/placeholders.json`
warns about in its own header.

### The two MCP servers

Build `bq-<slug>` and `drive-<slug>` for each client. Before building one, know that `--prebuilt bigquery` **cannot** express `allowedDatasets`. Setting it
anyway is silently ignored and yields an unfenced server.

The research analyst's own tool list does *not* contain `read_file` or any write tools. It orchestrates and
reports; it never reads a transcript itself. Keep those tools out. Their absence protects its
context across a 40-transcript run, and the prompt states it as a rule as well.

### Why opencode is not a target

opencode's documented agent model configures access with a coarse `permission` block of
classes such as `edit` and `bash`. It has no per-tool allowlist that can name an individual MCP
tool. It therefore cannot express "the dictionary maintainer has no Drive tools at all", which is precisely the
boundary that makes the pipeline trustworthy.

An opencode build would ship the orchestration with none of the ownership separation, and
nothing in the file would say so. That is the same failure as the missing data fence, one level
down. The build refuses to produce it: `agents/research-analyst-claire/SKILL.md` sets `targets: buzz claude-code`. Revisit it if opencode gains per-tool permissions.

## Where config comes from

On Buzz, the research analyst reads its slug, Drive folder id and dataset from the channel canvas. On a plain
session there is no canvas, so it reads `claire.config.md` in the project root:

```markdown
## Research analyst config
- bq_project: {{BQ_PROJECT}}
- slug:
- drive_folder:
- bq_dataset:
```

**Leave the blanks blank.** The prompt's hardest rule is that the research analyst may never supply a config
value itself, because a folder id it saw somewhere else belongs to a different client. Both
platform fragments state that rule identically. Only the place the config is read from changes.

`{{BQ_PROJECT}}` is the one token that survives into the artifact, and it is declared in
`buzz-agents/placeholders.json` — the build fails on one that is not.

## What changes between the Buzz version and this one

Only the surface changes: **14 passages out of 19,727 bytes, 23.5% of the prompt.** They cover
where config comes from, what the unit of isolation is called, where the two runbooks live, and
whether reporting means posting in a channel or telling the person in the session.

Everything else — the four subagents and their ordering, the never-process-twice rule, the
`conversation_id` derivation, the folder-tree and duplicate-format handling, the chunking rules,
`ingest_runs` being a lower bound, live-vs-retracted tag counts, finishing every dispatch —
is byte-for-byte the same text from one source.

An earlier estimate here put the research analyst at 46% platform-coupled. That number came from counting
platform *vocabulary*; this one comes from measuring the passages extracted. The vocabulary
metric was roughly double the measured figure.

The 14 passages are in `agents/research-analyst-claire/platform/`. Four of them — `config-source`,
`config-carryover`, `preflight-config`, `sheet-account` — carry a safety rule as well as a
surface detail. The two platform files therefore each restate that rule rather than share it.
Both copies must be changed together; both files say so at the top.

**The four subagents are barely coupled at all: 9 passages out of 53,828 bytes, 1.89%.** Every
one of them is the single word "channel" in an otherwise portable line — the transcript recorder and the dictionary maintainer have
one each, the theme finder three, the quote labeler four. Nothing about the SQL, the chunk loop, the tag rules, the
ownership boundaries or the tool allowlists changes between a Buzz install and a plain session.

These figures correct the impression left by "54 KB of channel". The volume is 54 KB; the
coupling is a kilobyte of it. Most of this pipeline was portable before the split, and nobody
had measured it. That was the third time on this piece of work that an eyeballed estimate came
in well above what the extraction produced.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit `agents/research-analyst-claire/SKILL.md` and `agents/research-analyst-claire/platform/*.md`, never the artifacts. The Buzz
prompt is asserted byte-identical to what is committed unless `--accept` is passed; a refactor
that changes the shipped prompt is not a refactor.

The Buzz prompt is 17,187 bytes, under the hard 20,000-character limit on
`buzz agents draft-update`. **The platform split did not change its size**, because the build
recomposes the same text. If the prompt nears the limit, move detail out to files the research analyst reads on
demand.
