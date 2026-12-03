---
"@recursica/knowledge": minor
---

Betty 0.3.0 and Barb 0.4.0: thirteen specialists for their harnesses, served by the knowledge server.

- `agents/betty/subagents/betty-<part>/` holds one method file for each part of a design: `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states`, `betty-responsive`, `betty-objects`, `betty-flows`, `betty-screens`, `betty-copy`, `betty-mock-data`, `betty-dialogs` and `betty-accessibility`. Each is built for the harness only, to `portable/harness/agents/<name>.md`.
- `betty-frame` is written in full. It proposes the app's shell for a Designer to approve before any screen is built: the navigation model, the layout template, the header and footer, the breadcrumbs, the shell on a phone, and the tokens the shell uses. Each decision cites the design-rules skill and section it followed. Each decision it cannot settle becomes an open question, never a guess.
- The other eleven are scaffolds: the role, the material, the decisions, the skills and what each reports as open. Each one's steps are filled in when its harness pass is built.
- Barb's `barb-theme` is a scaffold too. It runs last on a version, once Barb's rounds have settled and before a person approves the version. It judges only whether each token is used for the token's stated purpose, after code checks for hard-coded values, unknown tokens and restyled components. Each finding quotes the code, and code drops a finding whose quote does not match. It reports which theme it checked against.
- `agent_prompt` with `target: "harness"` serves all thirteen.
