# Porting Stu

**Read this before running Stu anywhere. A prompt does not carry a data fence.**

Stu 1.0.0 answers questions about one project from the project's repos: the research, and the design work. He runs in a harness only. The knowledge MCP server serves his instructions as `agent_prompt("stu", { target: "harness" })`, from `portable/harness/agents/stu.md`. The harness sends that text, word for word, as the system message of each answer.

## What the harness does

The prompt holds the method. Code holds every step that reads, checks or writes:

- **The fence.** The harness reads only the repos in the environment's settings, with read-only access. A credential that reaches more repos lets Stu quote another client's work, and the prompt cannot stop that.
- **What he never sees.** The reader never reads Barb's reviews or Kev's leads, or a version's reasons for a change, which quote Barb's findings.
- **The evidence.** Code searches the records and sends the question with numbered records. Each record has an id, a kind, a label and the record's text. A record from `main` is approved. A record from an open pull request or a version branch is a draft, named by the branch.
- **The reply.** Code constrains the reply to a schema of claims. Each claim is one sentence with 1 to 3 quotes, and each quote is a record id and the record's exact words.
- **The check.** Code checks every quote word for word against the record's text, and drops each claim with a failed quote or no quote.
- **The answer.** Code adds each quote's link and its approved or draft label, and says which work the answer draws on. When no claim is left, the answer is "Nothing in the repos answers this."
- **No change.** Stu writes no file, and posts nothing but his answers.

The harness's own design is in the harness repository, at `agents/stu/DESIGN.md`.

## What no longer ships

Before 1.0.0, Stu launched a local app for checking a research dataset. He was built for Buzz and for Claude Code. The new role needs code to give the evidence and check the quotes, so neither build carries over:

- `portable/claude-code/agents/stu.md`, `platform/buzz.md`, `platform/session.md` and both runtime files are removed.
- `buzz-agents/agents/stu/` keeps the 0.1.2 Buzz prompt and the app's source, and `nest/bin/stu` keeps the app's launcher. No build writes them now. They stay until a separate change removes them.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit `agents/stu/SKILL.md` and `agents/stu/platform/harness.md`, never `portable/harness/agents/stu.md`.
