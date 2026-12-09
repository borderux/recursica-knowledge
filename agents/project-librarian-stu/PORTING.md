# Porting Stu

Name: **Stu**, job: **Project librarian**, shown as Stu (Project librarian). The handle stays `stu`. [NAMES.md](../NAMES.md) lists every agent's name and job.

**Read this before running Stu anywhere. A prompt does not carry a data fence.**

Stu 1.1.0 answers questions about one project from the project's repos: the research, and the design work. A harness answers for him. The knowledge MCP server serves his instructions as `agent_prompt("stu", { target: "harness" })`, from `portable/harness/agents/stu.md`. The harness sends that text, word for word, as the system message of each answer.

## What the harness does

The prompt holds the method. Code holds every step that reads, checks or writes:

- **The fence.** The harness reads only the repos in the environment's settings, with read-only access. A credential that reaches more repos lets Stu quote another client's work, and the prompt cannot stop that.
- **What he never sees.** The reader never reads Barb's reviews or Kev's leads, or a version's reasons for a change, which quote Barb's findings.
- **The evidence.** Code searches the records and sends the question with numbered records. Each record has an id, a kind, a label and the record's text. A record from `main` is approved. A record from an open pull request or a version branch is a draft, named by the branch.
- **The reply.** Code constrains the reply to a schema of claims. Each claim is one sentence with 1 to 3 quotes, and each quote is a record id and the record's exact words.
- **The check.** Code checks every quote word for word against the record's text, and drops each claim with a failed quote or no quote.
- **The answer.** Code adds each quote's link and its approved or draft label, and says which work the answer draws on. When no claim is left, the answer is "Nothing in the repos answers this."
- **No change.** Stu writes no file, and posts nothing but his answers.

The harness's own design is in the harness repository, at `agents/project-librarian-stu/DESIGN.md`.

## On RecursicaChat 2.0

On a RecursicaChat 2.0 server Stu is an agent like the others, and his harness drives him there: every message that mentions @stu goes to the harness, which answers as Stu with its own service key. The server's own engine never runs a turn of his.

- **His instructions on the server** are `portable/recursicachat/agents/stu/INSTRUCTIONS.md`, built from `SKILL.md` and `platform/recursicachat.md`: the messages people send, the steps code takes, then the method word for word. They are what the agent's page shows. `circlechat/rc-sync.sh` sets them through the server's API.
- **His settings** are `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox and three starters. The model and the monthly budget are the stack's, `agents.stu.recursicachat` in site.json, where the model is a route. The sync gives him his own provider, `gw-stu`, with his own gateway key.
- **The harness prompt is unchanged.** The harness still sends `portable/harness/agents/stu.md`, word for word.

## What no longer ships

Before 1.0.0, Stu launched a local app for checking a research dataset. He was built for Buzz and for Claude Code. The new role needs code to give the evidence and check the quotes, so neither build carries over:

- `portable/claude-code/agents/stu.md`, `platform/buzz.md`, `platform/session.md` and both runtime files are removed.
- `buzz-agents/agents/stu/`, which held the 0.1.2 Buzz prompt and the app's source, and `nest/bin/stu`, the app's launcher, were removed in a later change.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit `agents/project-librarian-stu/SKILL.md`, `agents/project-librarian-stu/platform/harness.md` and `agents/project-librarian-stu/platform/recursicachat.md`, never the built files in `portable/`.
