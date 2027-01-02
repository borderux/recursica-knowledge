# Porting the app developer

Permanent ID: `app-developer`. [NAMES.md](../NAMES.md) lists every agent's ID, name and job.

**Read this before running the app developer anywhere. A prompt does not carry a fence.**

## What the harness does

The instructions hold the method. Code holds each limit, so no reply of a model can pass it:

- **The closed copy.** The app's code runs in containers in a virtual machine of the agent's own. The containers have no key and no network after the packages are installed.
- **The fence.** Code compares every changed file with a short list of what is normal. Any other file ends the change.
- **The draft.** Code opens one branch and one draft pull request, on one repo, through a GitHub App of its own. The App has no right to change workflows.
- **The yes.** Code makes nothing until a person answers the card. Work roles decide who may answer.

Without these parts, do not run the app developer with write access to a repo.

## On RecursicaChat 2.0

- **Its instructions on the server** are `portable/recursicachat/agents/app-developer/INSTRUCTIONS.md`, built from `SKILL.md` and `platform/recursicachat.md`.
- **Its settings** are `runtime/recursicachat.json`. The model and the monthly budget belong to the stack.
- **The prompts that write code are the harness's own.** They name the reply's format, and they change with the harness.

## Rebuilding

```bash
npm run agents:build:check   # report drift, write nothing
npm run agents:build         # write
```

Edit the files in `agents/app-developer/`, never the built files in `portable/`.
