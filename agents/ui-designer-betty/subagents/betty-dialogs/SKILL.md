---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose the panels and modals on one design's screens: which tasks open over the page, which open beside the page, and how each one closes.

betty-dialogs runs after the screens are planned, once for each screen with a task that opens a panel or a modal. betty-dialogs is for a later stage of the harness. The Designer (the person who approves the design's decisions) approves the panels and modals before the next step builds on the panels and modals.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-dialogs proposes the panels and modals, and the Designer approves the panels and modals.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- Each screen's regions and actions.
- The flows, with each step's task.
- Each object's lifecycle states, with each action that ends or removes an object.
- The approved frame.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. Whether each task happens on a page, in a panel or in a modal, as `recursica-skill-panels-modals` says.
2. Whether each panel and modal gets an address, as `recursica-skill-navigation` says.
3. Whether an action asks for confirmation or offers an undo, as `recursica-skill-undo` says.
4. What happens to unsaved changes when a panel or a modal closes, as `recursica-skill-panels-modals` says.
5. How each panel and modal tells the persona what happened, as `recursica-skill-feedback-messaging` says.

## Skills

- `recursica-skill-panels-modals`
- `recursica-skill-navigation`
- `recursica-skill-undo`
- `recursica-skill-feedback-messaging`
- `recursica-skill-layers`
- `recursica-skill-modal`
- `recursica-skill-panel`

## Open questions

Report as open a task whose place the material does not settle, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
