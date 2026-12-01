---
"@recursica/knowledge": minor
---

Every checklist item in every skill ends with an impact: `` `impact: high` ``, `` `impact: medium` `` or `` `impact: low` ``. The impact says how much breaking the item hurts a persona, and a review weighs each finding by the impact of the finding's item. No item's words changed. `docs/CONTRIBUTING_SKILL.md` gives the format and the rubric, and the skill template has an example item.

- **`skills:structure:check`** refuses a checklist item with no impact tag, two tags, another value, or a tag anywhere but the end of the item's last line.
- **Every checklist reader strips the tag** and returns the impact as its own field: `checklistItems` in `scripts/lib/skill-sections.mjs`, and `checklist` and `loadSkill` in Kev. So code that matches an item word for word, such as Kev's labels, sees the same text as before. Kev's scoring also strips a tag that a finding copied.
- **`skills:versions`** records an impact added or changed as a minor bump, and **`skills:review`** flags the change once instead of as a lost code span.
- **The open-questions check** reads the topics without the tag.

### Upgrading

A review harness that reads checklist items with its own parser must strip the trailing tag before this release reaches the harness's knowledge server. Otherwise each item's text carries the tag, and any match by text fails.
