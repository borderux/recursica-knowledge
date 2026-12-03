---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose how one design's screens show many records: each table or list, the table's columns, and how the persona moves through the records.

betty-data-display runs after the Designer approves the frame and after the screens are planned, once for each screen that shows many records. The Designer (the person who approves the design's decisions) approves the tables and lists before the next step builds on the tables and lists.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-data-display proposes the tables and lists, and the Designer approves the tables and lists.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- The approved frame.
- Each list screen's regions, from the map.
- Each field of the object the list shows, with the field's type.
- The number and spread of records the brief expects, from the mock-data answers.
- The platforms the brief names.
- The reviewed personas' goals.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. Whether the records go in a table or a list, as `recursica-skill-tables` says.
2. Which fields get a column, and each column's order, alignment and width, as `recursica-skill-tables` says.
3. Each status, count or tag on a record, as `recursica-skill-badges-chips` says.
4. Each date, time, currency and number in a column, as `recursica-skill-dates-and-currency` says.
5. The filters and search, as `recursica-skill-filters` says.
6. Pagination or another way to move through many records, as `recursica-skill-tables` and `recursica-skill-pagination` say.
7. Each action on a record and on many records at once, as `recursica-skill-buttons-links` says.

## Skills

- `recursica-skill-tables`
- `recursica-skill-filters`
- `recursica-skill-badges-chips`
- `recursica-skill-dates-and-currency`
- `recursica-skill-buttons-links`
- `recursica-skill-screen-starting-state`
- `recursica-skill-table`
- `recursica-skill-pagination`

## Open questions

Report as open a field whose type the material does not give, a record count the brief does not state, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
