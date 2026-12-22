# Porting the project librarian

Permanent ID: `project-librarian`. Until the folders and installs move to it, the files and the installs use `stu`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

**Read this before running the project librarian anywhere. A prompt does not carry a data fence.**

The project librarian 1.1.0 answers questions about one project from the project's repos: the research, and the design work. A harness answers for it. The knowledge MCP server serves its instructions as `agent_prompt("stu", { target: "harness" })`, from `portable/harness/agents/stu.md`. The harness sends that text, word for word, as the system message of each answer.

## What the harness does

The prompt holds the method. Code holds every step that reads, checks or writes:

- **The fence.** The harness reads only the repos in the environment's settings, with read-only access. A credential that reaches more repos lets the project librarian quote another client's work, and the prompt cannot stop that.
- **What it never sees.** The reader never reads the UI design reviewer's reviews or the QA decision model's leads, or a version's reasons for a change, which quote the UI design reviewer's findings.
- **The evidence.** Code searches the records and sends the question with numbered records. Each record has an id, a kind, a label and the record's text. A record from `main` is approved. A record from an open pull request or a version branch is a draft, named by the branch.
- **The reply.** Code constrains the reply to a schema of claims. Each claim is one sentence with 1 to 3 quotes, and each quote is a record id and the record's exact words.
- **The check.** Code checks every quote word for word against the record's text, and drops each claim with a failed quote or no quote.
- **The answer.** Code adds each quote's link and its approved or draft label, and says which work the answer draws on. When no claim is left, the answer is "Nothing in the repos answers this."
- **No change.** The project librarian writes no file, and posts nothing but its answers.

The harness's own design is in the harness repository, at `agents/project-librarian-stu/DESIGN.md`.

## On RecursicaChat 2.0

On a RecursicaChat 2.0 server the project librarian is an agent like the others, and its harness drives it there: every message that mentions the agent goes to the harness, which answers as the project librarian with its own service key. The server's own engine never runs a turn of its own.

- **Its instructions on the server** are `portable/recursicachat/agents/stu/INSTRUCTIONS.md`, built from `SKILL.md` and `platform/recursicachat.md`: the messages people send, the steps code takes, then the method word for word. They are what the agent's page shows. The cluster's `rc-sync` sets them through the server's API.
- **Its settings** are `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox and three starters. The model and the monthly budget are the stack's, `agents.stu.recursicachat` in site.json, where the model is a route. The sync gives it its own provider, `gw-stu`, with its own gateway key.
- **The harness prompt is unchanged.** The harness still sends `portable/harness/agents/stu.md`, word for word.

## What no longer ships

Before 1.0.0, the project librarian launched a local app for checking a research dataset. It was built for Buzz and for Claude Code. The new role needs code to give the evidence and check the quotes, so neither build carries over:

- `portable/claude-code/agents/stu.md`, `platform/buzz.md`, `platform/session.md` and both runtime files are removed.
- The 0.1.2 Buzz prompt, the app's source and the app's launcher were removed in a later change.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit `agents/project-librarian-stu/SKILL.md`, `agents/project-librarian-stu/platform/harness.md` and `agents/project-librarian-stu/platform/recursicachat.md`, never the built files in `portable/`.
