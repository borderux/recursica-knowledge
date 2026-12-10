---
name: recursica-skill-prototype-audit
description: Score a finished Recursica prototype as a reference for the real product, with the yes-or-no checks in rubric.md, each scored 1 or 0. Use the skill after a prototype built from a PRD is finished, or to audit or score a prototype, list what Recursica is missing, or compare a prototype with an earlier audit.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.1.0
---

# Prototype audit

The prototype audit scores a prototype as a reference for the real product. The audit answers two questions:

- How easily can a developer copy the prototype's screens using only Recursica?
- How well was the prototype built?

`rubric.md` defines what gets scored: dimensions, each split into checks. Every check is a yes-or-no question scored 1 or 0. The list of checks grows over time.

## Rules

- **Never change the prototype's source.** Write files only in the `audits/` folder at the root of the repository. The build check builds a temporary copy of the repository. A build script that rewrites files, such as `prettier --write` or `eslint --fix`, therefore cannot change the real repository.
- **A script scores some checks.** `rubric.md` names the scorer under "Who checks it", and names the field that holds the score. Copy those scores exactly.
- **The agent scores the other checks.** Follow `rubric.md`, and give evidence for every score.
- **Score only 1 or 0.** Never score between the two.
- **Mark a check Unsure instead of guessing.** Write "Unsure", the reason, and what would decide the check. Add the check to "Questions about the rubric". Never guess a 1 or a 0.
- **Mark a check Not scored when the information does not exist.** For example, the build transcripts were deleted. Write "Not scored" and the reason.
- **Leave Unsure and Not scored checks out of the totals.**

## Names used below

- `<repo>`: the root of the git worktree that holds the prototype. `<repo>` is often **not** the folder the audit started from. Builders often work in a separate worktree next to the repository. An example is `<repository>-<slug>` on the branch `prototype/<slug>`. Step 0 finds `<repo>`.
- `<slug>`: the prototype's name, in kebab case.
  - In a repository that holds several prototypes, the slug is the prototype's folder name, for example `src/routes/prototypes/<slug>/`.
  - In a repository that is one prototype, the slug is the `name` in `package.json`.
- `<folders>`: the folders that make up the prototype, relative to `<repo>`.
  - In a repository that holds several prototypes, find every folder of the prototype. The folders are usually the screens' folder plus the prototype's mock data and mock API folders. An example is `src/routes/prototypes/<slug>`, `src/data/<name>` and `src/api/<name>`. Leave out the shared app shell and the other prototypes. Check the imports to be sure.
  - A repository that is one prototype has no `<folders>`. Leave out `--include`.
- `<report>`: `<repo>/audits/<slug>-<YYYY-MM-DD>-<commit>`. Every file the audit writes is named `<report>` plus an extension. The slug in the name keeps audits of different prototypes in one repository from overwriting each other.

The report must name the folders that were scored, and say that the shared shell was not scored.

## Steps

0. **Find the prototype.** Never audit a prototype only because the prototype is in the folder the audit started from. First run this command from that folder:

   ```sh
   node <this skill's folder>/scripts/find-prototypes.mjs .
   ```

   The script lists:

   - every git worktree of the repository, and every prototype in each worktree;
   - the Claude Code sessions that wrote files in each prototype, with each session's title, such as "Acme PRD prototype";
   - whether the prototype's files are committed;
   - the `--include` folders that the prototype's sessions wrote, under `suggestedIncludes`.

   Then choose the prototype:

   - **The user named a prototype, a session title or a folder:** use the prototype that matches. If no prototype matches, or more than one matches, confirm with the user which prototype to audit.
   - **The user named nothing, and exactly one prototype has build sessions:** use that prototype. Before going on, name the prototype, the prototype's worktree and the session title.
   - **Any other case:** several prototypes have build sessions, or no prototype does. Confirm with the user which prototype to audit. List each candidate prototype with the candidate's worktree, branch and session titles. Never pick the template's example prototype, such as `demo`, unless the user asks for the example.

   From here on, `<repo>` is the **worktree** that holds the chosen prototype. Every command below runs against that worktree. Start `<folders>` from the prototype's `suggestedIncludes`. Then check the imports, as described above. If `uncommittedFiles` is not 0, the report's commit is the worktree's base commit with uncommitted changes on top. Say so at the top of the report.

   **Write each `--include` flag out in the command.** Never put the flags in a shell variable. zsh does not split `$VAR` into words. The script then ignores the flags and measures the whole `src/` folder. Check that `include` in the measure result lists the folders given.

1. **Measure the code,** and save the result. Give one `--include` for each of `<folders>`:

   ```sh
   mkdir -p <repo>/audits
   node <this skill's folder>/scripts/measure.mjs <repo> --include <folder> --include <folder> --out <report>.measure.json
   ```

2. **Collect the build info.** The build-info script reads the Claude Code transcripts on this machine. The script finds the sessions that built the prototype. The script records tokens, time, models, MCP servers, skills, agents, the user's prompts and the design reviews. Use the same `--include` flags as in step 1.

   ```sh
   node <this skill's folder>/scripts/build-info.mjs <repo> --include <folder> --include <folder> --out <report>.build.json
   ```

   **Measuring stops when the audit starts.** The audit might run in the same session that built the prototype. The script then leaves out everything from the prompt that started the audit. The audit's own time and tokens therefore never count as the build. The report must say so, as the template shows.

   Claude Code deletes old transcripts after a while, after 30 days by default. The build-info script therefore works only soon after the build. If the script finds nothing, the checks that need the build info are Not scored.

   **If step 0 listed build sessions for the prototype and the build-info script finds none, the folders or `<repo>` are wrong.** Stop and fix the folders or `<repo>`. Never mark a check Not scored in that case.

3. **Check that the prototype builds:**

   ```sh
   node <this skill's folder>/scripts/build-check.mjs <repo> --out <report>.build-check.json
   ```

   The build check runs in a temporary copy of the repository, and deletes the copy afterward.

   - If the build check says `node_modules` is missing, run `npm install` in `<repo>` first.
   - If `npm install` changes `package-lock.json`, restore the file with `git checkout -- package-lock.json`. The audit must never change the repository.
   - If `buildChangedFiles` is not empty, the repository's own build rewrites those source files. Say so in the report. `buildChangedFiles` is not scored.

4. **Read `rubric.md`.**

5. **Score the checks that a script scores.** Copy each score from the field that `rubric.md` names.

6. **Score the other checks.** Answer each check with 1 or 0, following `rubric.md`, or mark the check Unsure. Write down the evidence while scoring.

7. **Write the report** from `templates/report.md`, in the template's order:

   - the score table;
   - what Recursica is missing;
   - the build info;
   - under "Score details", one section for every dimension in `rubric.md`, in order, with a row for every check.

   Save the report as `<report>.md`.

8. **Compare with an earlier audit.** An earlier report for the same prototype is a file in `<repo>/audits/` named `<slug>-*.md`. Reports for other prototypes do not count.

   - If an earlier report exists, put the earlier scores next to the new scores, and explain each change.
   - Compare totals only when both audits scored the same checks.
   - The rubric version is at the top of each report. An earlier report from a different rubric version cannot be compared check by check. Say so, and compare only the checks that are clearly the same.
   - An earlier report might be for the **same commit** and the **same rubric version**, with a different score. Then tell the user that the rubric is not clear enough at that check.

9. **Make the HTML version** once the Markdown report is finished. The script writes the HTML next to the report, as `<report>.html`:

   ```sh
   node <this skill's folder>/scripts/report-html.mjs <report>.md
   ```

   Never edit the HTML by hand. If the report changes, change the Markdown and run the script again.

10. **Tell the user:**

    - each dimension's score, and the total;
    - the checks that failed;
    - the checks left out, as Unsure or Not scored;
    - the list of what Recursica is missing;
    - the build time and tokens.

    Link both the Markdown report and the HTML report.

## Pre-flight checklist

- [ ] The audit wrote files only in the `audits/` folder at the root of the repository. `impact: high`
- [ ] Every check is scored 1, 0, Unsure or Not scored, and every score has evidence. `impact: high`
- [ ] Every score from a script is copied exactly from the field that `rubric.md` names. `impact: high`
- [ ] Unsure and Not scored checks are left out of the totals. `impact: high`
- [ ] Each Unsure check is listed under "Questions about the rubric". `impact: medium`
- [ ] The report names the folders that were scored, and says that the shared shell was not scored. `impact: medium`
- [ ] The report follows the order of `templates/report.md`, with a row for every check. `impact: medium`
- [ ] The HTML report was made by `report-html.mjs` from the finished Markdown report. `impact: low`
