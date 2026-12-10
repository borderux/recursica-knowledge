# recursica-skill-prototype-audit

**Status:** rubric version 2.0 (2026-11-04).

The prototype audit scores a finished Recursica prototype as a reference for the real product. `rubric.md` defines what gets scored: dimensions, each split into yes-or-no checks scored 1 or 0. The list of checks will grow.

## Files

- `SKILL.md`: the steps the agent follows.
- `rubric.md`: what gets scored, and what each score means.
- `scripts/find-prototypes.mjs`: the first script to run. The script lists:

  - every git worktree of the repository, and the prototypes in each worktree;
  - the sessions that built each prototype, with the sessions' titles;
  - the `--include` folders to use.

  The audit therefore scores the right prototype, even when the prototype was built in another worktree.

- `scripts/measure.mjs`: the scores for the checks that can be counted, plus the evidence for the other checks.
- `scripts/build-info.mjs`: how the prototype was built, read from the Claude Code transcripts on this machine.
  - The script records tokens, time, models, MCP servers, skills, agents, the user's prompts and design reviews.
  - Measuring stops when the audit starts. An audit run in the build session therefore never counts as part of the build.
  - The script works only while the transcripts still exist, 30 days by default.
- `scripts/build-check.mjs`: runs the prototype's type check, build and dev server. The script records whether each one passes, and any warnings.
- `scripts/report-html.mjs`: turns the finished Markdown report into a styled HTML page next to the report.
  - Each check score and dimension score gets a colored badge.
  - A check left out of the score gets a flag.
  - The page works offline, in light mode and in dark mode.
- `templates/report.md`: the report layout.

## Running the measure script alone

```sh
# A repository that is one prototype:
node scripts/measure.mjs ../../acme-dashboard

# A repository that holds several prototypes: name the prototype's folders.
node scripts/measure.mjs ../recursica-proto-mantine \
  --include src/routes/prototypes/acme-business-dashboard \
  --include src/data/acme --include src/api/acme
```

## Install

Install the `recursica-knowledge` plugin from this repository's plugin marketplace, as `SETUP.md` describes. The plugin includes this skill:

```sh
/plugin marketplace add borderux/recursica-knowledge
/plugin install recursica-knowledge@recursica-knowledge
```

Then ask Claude to "audit this prototype".

## Still to decide

1. Add more states to the states dimension later, such as missing fields, role variants and very long content?
2. Add accessibility as a dimension later?

Decided:

- Version 2.0: every check is a yes-or-no question scored 1 or 0. Version 1.0 scored each dimension from 0 to 3. Version 1.0 reports therefore cannot be compared check by check.
- When Claude is unsure about a check, Claude marks the check Unsure instead of guessing. The report flags Unsure and Not scored checks, and leaves both out of the totals.
- `overStyled` has a check of its own (1.3), separate from inline styles.
- Removed: "Ways to see those states" (Storybook and mock mode) and "Recursica setup" (brand theme and workarounds). The design review's counts are recorded under "How it was built", and not scored.
- Every line of the prototype's own CSS counts as custom CSS, layout and spacing included.
  - Recursica's layout components take spacing settings, such as `gap="rec-md"`.
  - A Recursica token used directly counts too.
  - The only exception is CSS after a `DESIGN-SYSTEM GAP` comment.
- Builder independence: every correcting prompt counts, even two prompts about the same mistake.
- Design review fixed: a prototype with no design review fails both checks. A fix with no review after the fix does not count as fixed.
- It builds: every warning counts.
- Reports go in `audits/` at the repository root, named `<slug>-<YYYY-MM-DD>-<commit>.*`. Several prototypes in one repository can therefore share the folder.
- In a repository that holds several prototypes, `measure.mjs` and `build-info.mjs` take `--include <folder>`, repeated. The flag scores only the prototype's folders.
- The audit starts by finding the prototype with `find-prototypes.mjs`, across every git worktree. The audit never looks only in the folder the audit started from.
  - If more than one prototype could be meant, the audit confirms with the user.
  - The rule was added after an audit scored the template's `demo`. The prototype meant was built in a worktree next to the repository.
- `build-check.mjs` builds a temporary copy of the repository, because some build scripts rewrite source files. The script lists what the build would have changed under `buildChangedFiles`.
