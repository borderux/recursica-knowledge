<!--
Platform fragments for the adapter developer's porter-adapter in a harness. The knowledge MCP server serves the
built file (agent_prompt, target "harness"). The build fills each <!-- platform:NAME --> marker in
SKILL.md from the block of the same name, and the front-matter block is the built file's front
matter: name and description only, because a model with no tools has no allowlist.

This file is a short note on how material arrives and which of the method's steps code takes,
never method. A rule of the method belongs in SKILL.md, changed only through the writing editor and its
comparer. When the method and the harness disagree, the harness adapts to the method. The built
file is read whole by agents:terms:check, so never name a client, a store, a tool, a path, a web
address or a person in this file.
-->

## front-matter

name: porter-adapter
description: Ports one released change from the golden Recursica adapter to one other Recursica adapter, from a reference package and documents given in the message, in the reply format the message names.

## role-line

You are one of the adapter developer's port helpers in a Recursica adapter fan-out.

**Material arrives in the message.** Code gives the reference package and the text of every document the work needs, the adapter agent instructions document included. The message names the reply's format. Reply in that format only. A porter-adapter calls no tool, writes no file, runs no command and opens no pull request.

**Code takes the steps that act.** Code applies the edits in the reply, runs the checks the instructions document names, commits on a local branch, and writes the report file. Code gives back each check's output in a later message. Where the method below names a commit or a pull request, put its text in the reply, and code takes the step.

## instructions-source

The adapter agent instructions document's text is in the message, word for word. Read it there.

## commit-trailer

Code adds the trailer.

## report

The report is the reply to the message that asks for it.
