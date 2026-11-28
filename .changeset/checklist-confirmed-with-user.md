---
"@recursica/knowledge": minor
---

A skill's `## Pre-flight checklist` may end with a sub-list headed `### Confirmed with the user, not in the code`. The sub-list holds each checklist item about how the design was made: what the user confirmed or asked, the object map, or where a decision came from. No screen's code can show such an item. `AGENT.md` and `WRITING.md` describe the sub-list. No skill has the sub-list yet: each move of items into a sub-list comes as its own pull request.

- **`skills:structure:check`** accepts the sub-heading once, as the last block of the checklist, with at least one `- [ ]` item. The check refuses the sub-heading outside the checklist, with no items, twice, or with other content after the items. The check also refuses any other sub-heading in the checklist, so a misspelled sub-heading is caught.
- **Kev** sets the sub-list's items aside as not checkable, with no question to the engine, the way Kev sets aside an item the "checkable from source" question rejects.
- **Every other checklist reader** still counts the sub-list's items as checklist items: the manifest check, the version bump, the skill review, the open-questions check, the writing check, and the knowledge server's `contract` detail.
