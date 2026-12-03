---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose the forms on one design's screens: each form's layout, fields, validation and save mode.

betty-forms runs after the Designer approves the frame and after the screens are planned, once for each screen that holds a form. The Designer (the person who approves the design's decisions) approves the forms before the next step builds on the forms.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-forms proposes the forms, and the Designer approves the forms.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- The approved frame.
- Each form screen's regions, from the map.
- Each field of the object the form adds or edits: the field's type, whether the field is required, and the field's options.
- The object's lifecycle states.
- The traits every screen keeps.
- The reviewed personas' goals.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. Whether the form sits on a page, in a panel or in a modal, as `recursica-skill-panels-modals` says.
2. The form's layout, label placement and grouping, as `recursica-skill-forms` says.
3. The control for each field, as `recursica-skill-selection-controls` and each control's component skill say.
4. What the form shows before the persona acts, as `recursica-skill-screen-starting-state` says.
5. Validation timing, error display and save mode, as `recursica-skill-forms` says.
6. The form's buttons and the buttons' order, as `recursica-skill-buttons-links` says.

## Skills

- `recursica-skill-forms`
- `recursica-skill-selection-controls`
- `recursica-skill-panels-modals`
- `recursica-skill-screen-starting-state`
- `recursica-skill-buttons-links`
- `recursica-skill-dates-and-currency`
- The component skill of each control the form uses

## Open questions

Report as open a field whose type, options or required state the material does not give, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
