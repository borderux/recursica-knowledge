# Porting the interview writer

Permanent ID: `interview-writer`. Until the folders and installs move to it, the files and the installs use `loki`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

**Read this before copying the prompt. A prompt does not carry a data fence — and this agent's
fence protects in the opposite direction from every other agent's.**

Every other agent here is fenced to keep it _inside_ one client's data. The interview writer is fenced to keep
what it makes _out_ of everybody's. It manufactures fake interview transcripts. The failure to
prevent is not a leak. It is a synthetic transcript that lands in a real client's folder, is
ingested as research, and turns up months later in a readout somebody presents as true. The
prompt asks it not to let that happen. Only the configuration can stop it.

## Where it runs

**CircleChat 1.x was the interview writer's first target.** It is retired, and its build is gone. There the fence
was simple, because it held nothing: no Drive, no database, no tool server.

## On RecursicaChat 2.0

**RecursicaChat 2.0 is the interview writer's one target now.** The instructions are
`portable/recursicachat/agents/loki/INSTRUCTIONS.md`, built from `SKILL.md` and
`platform/recursicachat.md`. The cluster's `rc-sync` sets the instructions on the server through
the server's API, with the autonomy and the sandbox in `runtime/recursicachat.json` and the model and
monthly budget in the stack's site.json. Nobody pastes the instructions by hand.

The fence on RecursicaChat 2.0 rests on four settings, each checked on the server, not in the prompt:

| Setting | How the setting holds |
|---|---|
| **No app and no tool server** | No app or MCP server is granted to the interview writer, or to every agent in the workspace. Check both on the server's settings pages after each change there. |
| **The Docker sandbox** | `runtime/recursicachat.json`, set by the sync. Each turn runs in a container, never on the server itself. |
| **Asks first** | Autonomy `ask`, set by the sync. Each action that is not a read waits for a person. The interview writer delivers each transcript with `attach_files`, a server tool that needs no approval: the server writes the file, so the interview writer writes no file and runs no command in the container. |
| **The model through the gateway only** | site.json's model must be one of the interview writer's routes, because the interview writer's cloud switch is off. The interview writer's gateway key reaches only those routes. |

## What it must never have

**No database access, of any kind, and not for tidiness.** The pipeline it exists to test must
not receive its output by any path it controls. Someone downstream chooses to ingest a fake
study deliberately, into a dataset set aside for it. If the interview writer gets a write path into a research
dataset, nobody makes that decision.

**No client folder or client Drive.** A client server it can see is a broken setup, not an
available tool. The prompt tells it to refuse it and report it.

## The banner, and why the name is not enough

Every transcript opens with a two-line synthetic banner. A file name or a folder name does not
survive a copy into somewhere else; text inside the transcript does. The banner is the last line
of defense against fake research being read as real. Do not edit it out to make a demo look
tidier.

## What changed when Buzz retired

The interview writer was written for Buzz, where it wrote a study plan, one transcript per participant and an
answer key as Google Docs into a sandbox shared drive. Now it makes exactly what a request asks
for, and writes it as its reply. The Buzz prompt, its Buzz settings, its Buzz deploy script
and the interview writer sandbox guide are gone. Their reasons still apply to any surface that gives it a
store to write into, so they are kept here.

### If a new surface gives it a store

Anywhere the interview writer can write files, the fence is a store of its own that no client account can reach,
and that reaches no client:

| | |
|---|---|
| **A sandbox shared drive** of its own | Not a folder in anyone's My Drive. A shared drive cannot become a descendant of a client folder by accident. A folder can, by anyone with Drive access dragging it. |
| **A dedicated service account**, member of that drive and of nothing else | Content manager, not Manager. No Google Cloud roles at all: the interview writer touches no cloud resource. |
| **One fenced Drive server** rooted at that drive | A Drive server that refuses any folder outside that drive. |
| **No database server** | See above. |

**Prove the fence in both directions before generating anything.** Three of the four checks
pass by failing:

| Key | Folder | Must |
|---|---|---|
| The interview writer's | The interview writer's drive | succeed |
| The interview writer's | each client folder | fail — a success means its account was shared onto a client folder |
| each client's | The interview writer's drive | fail — a success means its drive sits inside a client folder |

Each check asks whether the key reached the folder.

**Make the client servers absent, not merely forbidden.** A tools allowlist keeps the interview writer off a
client's Drive only while no client server is registered in the same config; it is a floor, not a
boundary. On Claude Code the setup that worked was an isolated config directory
(`CLAUDE_CONFIG_DIR`) holding the sandbox server alone, with `disableClaudeAiConnectors: true`:
the claude.ai Google Drive connector rides on the account login rather than the MCP registry, and
it reads and writes anywhere in the operator's Drive. Verify the isolation from the running
process, never by asking the agent: a model will describe a fence it does not have.

## Why no other target

This is not a judgment about Claude Code, opencode or Buzz. The interview writer's one guarantee is where its
output can land. On CircleChat `setup-agent.sh` proves and checks that guarantee, and on
RecursicaChat 2.0 the four settings above hold the guarantee.
Nobody runs it anywhere else today, and an artifact for a surface whose boundary nobody has
proven would hand somebody a synthetic-data agent with an unproven boundary. Add the target the
day somebody proves the boundary holds there, and say in that PR how they proved it.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit `agents/synthetic-interview-writer-loki/SKILL.md` and the files in `agents/synthetic-interview-writer-loki/platform/`, never the artifacts.
