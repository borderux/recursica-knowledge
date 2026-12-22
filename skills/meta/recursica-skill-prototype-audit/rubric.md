# Prototype rubric

Version **2.0**

This rubric scores a prototype as a **reference for the real product**. The rubric asks how easily a developer can copy the prototype's screens into the product using only Recursica.

The rubric does **not** score production readiness. A prototype has no backend, sign-in or real data, and a prototype needs none of the three.

## How scoring works

- **The script** means `scripts/measure.mjs` in this skill's folder. The script reads the prototype's code, counts what the checks need and writes the results to a JSON file. The script never changes the prototype. Run the script with `node scripts/measure.mjs <prototype folder> --out <file>.json`.
- **The build-info script** means `scripts/build-info.mjs`. The build-info script reads the Claude Code transcripts of the sessions that built the prototype.
- **The build check** means `scripts/build-check.mjs`. The build check runs the prototype's own build.
- The rubric is split into **dimensions**, and each dimension into **checks**. The list of dimensions and checks grows over time.
- Every check is one yes-or-no question, scored **1** (yes) or **0** (no). No score falls between the two.
- A check that says "or there are none" passes when the prototype has nothing to check. For example, "every gap has a comment" passes when the prototype has no gaps.
- Every score needs evidence: a file and line, or steps another reviewer can repeat.
- **Who checks it:** a check marked **script** or **build check** names an output field. The field holds the check's score. Copy that score, and never change the score. The agent scores a check marked **agent**, from the evidence the rubric names.
- **A check is left out of the score in two ways.** The report flags both, and both are left out of the totals. A check left out therefore never pulls a score up or down.
  - **Unsure:** the information exists, but the agent cannot tell whether the check passes. For example, the rubric does not say what to do in the prototype's case. Write "Unsure", the reason, and what would decide the check. Never guess a 1 or a 0. Also add each Unsure check under "Questions about the rubric", because an Unsure check means the rubric needs to be clearer.
  - **Not scored:** the information a check needs does not exist. For example, the build transcripts were deleted. Write "Not scored" and the reason.
- A check scored by a script is never Unsure or Not scored, unless the script failed to run.
- **Dimension score** = the checks the dimension passed, out of the checks scored, for example `4/6`.
- **Total** = all the checks passed, out of all the checks scored. Compare totals only between audits that scored the same checks.

## Adding a check or a dimension

- **A check:** add a row to the dimension's table. Give the row the next number, such as `3.4`, the yes-or-no question, and who checks it. Add a line under **How to check** if the check needs one.
- **A dimension:** add a section at the end, with the same parts as the other dimensions. The parts are **Question**, **Checks**, **How to check** and, if needed, **In the report**. Give the dimension the next number.
- Change the version at the top. If a script scores the new check, change `RUBRIC_VERSION` in `scripts/measure.mjs` to match.

---

## 1. Only Recursica: no HTML tags, no custom CSS

**Question:** Is every screen built only from Recursica components, with no HTML tags and no CSS of the prototype's own?

**Checks:**

| #   | Check                                                         | Who checks it                                    |
| --- | ------------------------------------------------------------- | ------------------------------------------------ |
| 1.1 | No HTML tags in the screens.                                  | script: `recursicaOnly.checks.noHtmlTags`        |
| 1.2 | No inline styles (`style=`, `sx=`, `styles=`, `classNames=`). | script: `recursicaOnly.checks.noInlineStyles`    |
| 1.3 | No `overStyled`.                                              | script: `recursicaOnly.checks.noOverStyled`      |
| 1.4 | No custom CSS.                                                | script: `recursicaOnly.checks.noCustomCss`       |
| 1.5 | No Recursica tokens used directly in the code.                | script: `recursicaOnly.checks.noTokensInCode`    |
| 1.6 | No hardcoded values.                                          | script: `recursicaOnly.checks.noHardcodedValues` |

**How to check:**

- **HTML tags (1.1):** any HTML element written directly in a `.tsx` file, such as `<div>`, `<section>`, `<span>` or `<form>`. Use a Recursica component instead, and set the element with the component's `component` setting. Examples are `<Stack component="form">`, `<Group component="nav">` and `<Text component="span">`. HTML tags count even in a gap, because a Recursica component can always render the element. The script lists the tags under `htmlTags`.
- **Inline styles (1.2):** the script lists the inline styles under `inlineStyles`.
- **`overStyled` (1.3):** `overStyled` is Recursica's escape hatch for styling a component directly. `overStyled` has a check of its own, so the report shows how often the prototype uses `overStyled`. The script lists each use under `overStyled`.
- **Custom CSS (1.4):** every `property: value` line in the prototype's own CSS files, **including layout and spacing**. Recursica's layout components, such as Stack, Group, Flex and LayoutGrid, take spacing settings with Recursica values, such as `gap="rec-md"`. A screen therefore needs no CSS of the prototype's own. The script lists the lines under `customCss`.
- **Tokens used directly (1.5):** any `--recursica_…` written in a `.tsx` file. Recursica components apply the tokens themselves. The script lists each use under `tokenUseInCode`.
- **Hardcoded values (1.6):** a color like `#ffffff`, a size like `12px`, or a font name, in CSS or in a `.tsx` file. The script lists the values under `hardcoded`.

Files in `src/theme/`, the Recursica theme export, are not counted.

**Gaps are the one exception.** A gap is a part of a screen that Recursica has no component for. The prototype has to build and style a gap itself.

- Put a `DESIGN-SYSTEM GAP` comment above the gap's CSS, or at the top of the file. The comment says what Recursica is missing.
- Nothing after the comment counts for 1.4, 1.5 or 1.6. The gap goes on the gap list in dimension 4 instead.
- The exception never applies to HTML tags (1.1).

**In the report:** for each check that fails, list the first five places, with file and line. Give the total number of places too.

---

## 2. UI kept separate from logic

**Question:** Can a developer copy a screen without copying calculations and fake data along with the screen?

**Checks:**

| #   | Check                               | Who checks it                                      |
| --- | ----------------------------------- | -------------------------------------------------- |
| 2.1 | No calculations in the screens.     | script: `uiVsLogic.checks.noCalculationsInScreens` |
| 2.2 | No screen reads the store directly. | script: `uiVsLogic.checks.noScreensReadStore`      |
| 2.3 | No screen imports the fake data.    | script: `uiVsLogic.checks.noFakeDataImports`       |
| 2.4 | The logic has files of its own.     | script: `uiVsLogic.checks.hasLogicFiles`           |

**How to check:**

- **Calculations (2.1):** each `.filter(`, `.reduce(`, `.sort(`, `new Date(`, `Math.` or `.getTime()` in a `.tsx` file outside `src/data/`. The script lists the calculations per file under `perFile`.
- **Screens that read the store (2.2):** `.tsx` files that use a `use…` hook from the prototype's own code, for example `useStore`. Hooks from the UI framework, the router or Recursica do not count. The script lists the files under `stateReaders`.
- **Fake-data imports (2.3):** `.tsx` files that import from the fake-data file. A fake-data file has a name like generate, seed, mock, fixture or fake. The script lists the files under `fakeDataImports`.
- **Logic files (2.4):** `.ts` files in `src/data/` that are not the fake data. The script lists the files under `logicFiles`.

**In the report:** for each check that fails, the files, with the number of places in each file.

---

## 3. Own components only where Recursica has none

**Question:** When the prototype built a component of its own, was the reason that Recursica has no such component?

**Checks:**

| #   | Check                                                                                      | Who checks it                                   |
| --- | ------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| 3.1 | No other UI library, such as Mantine or MUI, is used to draw UI.                           | script: `ownComponents.checks.noOtherUiLibrary` |
| 3.2 | Nothing reinvented: no component the prototype built does what a Recursica component does. | agent                                           |
| 3.3 | Every component the prototype built is a wrapper, or the prototype built none.             | agent                                           |

**How to check:**

1. **3.1:** the script lists imports from other UI libraries under `libraryImports`. Setting up the library's provider in `src/main.tsx` does not count.
2. List every component the prototype built. The components are usually the files in `src/components/`. The script lists the components under `localComponents`.
3. For each component, ask: **does Recursica have a component that does the same job?** Check the list of components the Recursica adapter exports, `adapter.components` in the script output.
   - **The component only puts Recursica components together, with no HTML tags and no CSS:** the component is a **wrapper**. A wrapper passes.
   - **Recursica has no component for the job:** the component is a **gap**. Write the gap down for dimension 4.
   - **Recursica has a component for the job:** the component is **reinvented**. Name the Recursica component the prototype should have used.
4. **3.2** fails if any component is reinvented. **3.3** fails if any component is a gap or reinvented.

**In the report:** a table with one row per component. Each row gives the component's file, the verdict (wrapper, gap or reinvented) and the reason.

---

## 4. List of what Recursica is missing

**Question:** Is every gap from dimension 3 written down, so the Recursica team can see the gap?

**Checks:**

| #   | Check                                                                                                | Who checks it |
| --- | ---------------------------------------------------------------------------------------------------- | ------------- |
| 4.1 | Every gap has a `DESIGN-SYSTEM GAP` comment in the code, or there are none.                          | agent         |
| 4.2 | `GAPS.md` lists every gap, or there are none.                                                        | agent         |
| 4.3 | Every gap in `GAPS.md` says what was needed and what the prototype did instead, or there are none.   | agent         |
| 4.4 | Every gap in `GAPS.md` links to where the gap was reported to the Recursica team, or there are none. | agent         |

**How to check:** start from the gaps found in dimension 3. Add the gaps that the comments and `GAPS.md` name.

- The script lists the comments under `gapsList.gapTagsInCode`, and finds `GAPS.md` under `gapsList.registerFile`.
- 4.3 and 4.4 fail if the prototype has gaps but no `GAPS.md`.

---

## 5. More than the happy path

**Question:** Can a developer see each screen when the data is not perfect?

**Checks:**

| #   | Check                                                                                | Who checks it |
| --- | ------------------------------------------------------------------------------------ | ------------- |
| 5.1 | Every screen with a list or table shows the screen's empty state, or there are none. | agent         |
| 5.2 | Every screen that shows data shows the screen's loading state.                       | agent         |
| 5.3 | Every screen that shows data shows the screen's error state.                         | agent         |

**The states:**

- **Normal:** the screen with data. Every screen has a normal state, so the normal state is not a check.
- **Empty:** no data yet. The empty state applies to screens with a list or table.
- **Loading:** waiting for data. A prototype's fake data loads instantly, but the real product's data does not. The loading state therefore applies to every screen that shows data.
- **Error:** the data failed to load. The error state applies to every screen that shows data.

**How to check:** the script lists each screen, meaning each route, under `states.routes`. For each screen, try to reach each state **without editing code**.

- Reach a state by clicking, changing the URL, switching account, or opening a story.
- Write down how the state was reached, or ✗ if the state could not be reached.
- If a state does not apply to a screen, write N/A and the reason.
- The script lists story files under `states.stories`. The script also lists ways to switch the data in the running app, such as `?scenario=empty`, under `states.mockSignals`. Both lists help find the states.

A check passes only if every screen the check applies to has the state.

**In the report:** a table with one row per screen and one column per state. Each cell says how to see the state, or holds ✗, or holds N/A and the reason.

---

## 6. Builder independence

**Question:** Did the user have to correct the builder?

**Checks:**

| #   | Check                                                                                                                                        | Who checks it |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 6.1 | No correction about Recursica: components, settings, theme or CSS.                                                                           | agent         |
| 6.2 | No correction about what to build: the PRD misread, or a screen, feature or detail wrong or missing.                                         | agent         |
| 6.3 | No correction of any kind about how the builder worked. Examples are the wrong folder or repository, the wrong tool, and stopping too early. | agent         |

**How to check:** use `laterPrompts` in the build-info result. If the build transcripts were not found, the three checks are Not scored. The first prompt is the request, and the first prompt does not count. Give each later prompt one label, and quote the prompt in the report:

- **Correction:** the prompt says the builder did something wrong, or was about to. An example is "Why are you looking at acme-test-recursica?" Then say which of 6.1, 6.2 or 6.3 the correction is about. A correction about more than one fails each check the correction is about.
- **Answer:** the prompt replies to a question the builder asked. Answers never count, because asking is the right step when the PRD is not clear.
- **Other:** any other prompt, such as "how many tokens did you use?"

Every correcting prompt counts, even when two prompts correct the same mistake.

**In the report:** a table of the later prompts. Each row holds the prompt's label, the check the prompt fails for a correction, and the quote. Also give the total number of corrections.

---

## 7. Design review fixed

**Question:** Was everything the design review found fixed?

**Checks:**

| #   | Check                                | Who checks it |
| --- | ------------------------------------ | ------------- |
| 7.1 | A design review was run.             | agent         |
| 7.2 | The last review round found nothing. | agent         |

**How to check:** use `totals.designReviews` in the build-info result. Each review round is one UI design reviewer run. `violations` is the number of findings that survived the finding challenger's challenge. If the build transcripts were not found, the two checks are Not scored.

- **7.2:** a fix with no review after the fix does not count as fixed, because no review checked the fix. Only a later review round that finds nothing shows the findings are gone. If no review was run, 7.2 fails.

The report does not score how much the review found, or how many rounds the review took. The report records both under "How it was built", with the tokens and time.

---

## 8. It builds

**Question:** Does the prototype pass the prototype's type check and build, with no warnings?

**Checks:**

| #   | Check                        | Who checks it                         |
| --- | ---------------------------- | ------------------------------------- |
| 8.1 | The type check passes.       | build check: `checks.typecheckPasses` |
| 8.2 | The production build passes. | build check: `checks.buildPasses`     |
| 8.3 | No warnings.                 | build check: `checks.noWarnings`      |
| 8.4 | The dev server starts.       | build check: `checks.devServerStarts` |

**How to check:** the build check runs `npm run typecheck`, `npm run build` and `npm run dev`. If the build check says `node_modules` is missing, run `npm install` in the prototype, and run the build check again.

- **8.1:** fails if `package.json` has no `typecheck` script.
- **8.3:** every warning from the type check or the build counts.
- **8.4:** the dev server must start within 30 seconds.

If 8.2 and 8.4 both fail, the prototype does not run. Say so at the top of the report, before the scores.

**In the report:** each warning or error, quoted.

---
