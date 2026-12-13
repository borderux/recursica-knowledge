---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose each of one design's screens: the screen's regions, and the component in each region and for each field.

betty-screens runs in the design plan stage after the flows and after the Designer approves the frame. The Designer (the person who approves the design's decisions) approves the screens before the next step builds on the screens.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-screens proposes the screens, and the Designer approves the screens.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- The approved frame.
- The flows, with each step's screen.
- The object list, with each object's fields.
- For each region and each field, the list of components the house rules allow there. Each component names the skill that governs the component.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. What matters most on each screen, and what the screen leaves out, as `recursica-skill-screen-priority` says.
2. Each screen's regions, in order, as `recursica-skill-layouts-and-templates` says.
3. The component for each region and each field, picked from the region's list of allowed components, as the component's skill says.
4. Each screen's primary action, as `recursica-skill-buttons-links` says.

## Skills

- `recursica-skill-design-router`
- `recursica-skill-screen-priority`
- `recursica-skill-layouts-and-templates`
- `recursica-skill-tables`
- `recursica-skill-forms`
- `recursica-skill-panels-modals`
- `recursica-skill-buttons-links`
- The skill of each component on a list of allowed components

## Open questions

Report as open a region or a field whose list of allowed components holds no component that fits, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
