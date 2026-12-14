---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose one design's mock-data spec: the records for each object, the values for each field, and the bad-data sets each mock service needs.

betty-mock-data runs last in the design plan stage, after the copy. The Designer (the person who approves the design's decisions) approves the mock-data spec before the next step builds on the mock-data spec.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-mock-data proposes the mock-data spec, and the Designer approves the mock-data spec.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- The object list, with each field's type and options.
- Each screen's states.
- The brief's answer on the amount and spread of mock data.
- The brief's avoided words.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. How many records each object gets, from the brief's amount and spread.
2. The values for each field, from the field's type and options.
3. Each date, time, currency and number value, as `recursica-skill-dates-and-currency` says.
4. Each name in the records, as `recursica-skill-names-and-terms` says.
5. The bad-data sets each mock service needs, such as an empty list or an error, from each screen's states.

## Skills

- `recursica-skill-dates-and-currency`
- `recursica-skill-names-and-terms`
- `recursica-skill-information-architecture`

## Open questions

Report as open an amount or a spread of records the brief does not give, a field with no options to draw values from, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
