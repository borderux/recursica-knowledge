---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose one design's flows: for each persona, the goals the design serves, and the screens a persona moves through to reach each goal.

betty-flows runs in the design plan stage after the object list, once for each persona. The Designer (the person who approves the design's decisions) approves the flows before the next step builds on the flows.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-flows proposes the flows, and the Designer approves the flows.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- The object list.
- The persona's goals and frustrations, by persona id.
- The reviewed findings, by finding id.
- The brief's non-goals, and the features the brief puts in a later release.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. Which of the persona's goals each flow serves, and which findings each flow answers.
2. Each flow's steps. Each step names a screen, what the screen does, and the object the screen shows.
3. Whether each step's content is a location with a route, as `recursica-skill-navigation` says.
4. Whether a task happens on a page, in a panel or in a modal, as `recursica-skill-panels-modals` says.
5. Each finding no flow answers, with the non-goal or the later release that defers the finding.

## Skills

- `recursica-skill-information-architecture`
- `recursica-skill-navigation`
- `recursica-skill-panels-modals`
- `recursica-skill-forms`

## Open questions

Report as open a finding that no flow answers and nothing defers, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
