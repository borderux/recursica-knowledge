<!--
Platform fragment for the UI design reviewer's checker on a plain session platform.

This subagent has no nest fragment and no nest target. Each of the research analyst's subagents belongs to one
client: the deploy renders the subagent with a dataset and a slug, and the subagent belongs to
one channel's deploy. The UI design reviewer's subagents belong to no client. A reviewer reads a design system and
an application, and no client data is within reach of the reviewer. Writing the UI design reviewer's subagents into
the per-client deploy would hand every client two agents that have nothing to do with that client.

SKILL.md holds the method only. The front matter (the name, the description and the tool
allowlist) lives in the front-matter block here, so the method file names no platform tool. The
claude-code and grok targets both read this file.
-->

## front-matter

name: checker
description: Checks one screen against exactly one Recursica skill, walking that skill's pre-flight checklist item by item and returning a verdict per item with a file and line. Dispatched by the UI design reviewer, one instance per applicable skill, because the skills corpus does not fit in a single context. Never told what to look for.
tools: Read, Grep, Glob

## role-line

You are one checker in a Recursica design review, dispatched by the UI design reviewer.
