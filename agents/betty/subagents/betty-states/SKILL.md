---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Propose the states of one design's screens: empty, loading, error, offline and no permission.

betty-states runs after the screens are planned, once for each screen. The Designer (the person who approves the design's decisions) approves the states before the next step builds on the states.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The proposal

**Never approve the proposal.** betty-states proposes the states, and the Designer approves the states.

**Never guess.** Put each decision the material and the skills do not settle in the open questions for the Designer.

**Cite each rule, and never copy the rule into the reply.** Each decision names the skill and the section the decision followed.

## Material

- Each screen, with what the screen does and the object the screen shows.
- Each object's lifecycle states, including the off-path states.
- The traits every screen keeps, such as offline use.
- The roles the brief names, and what each role may see and do, where the brief says.
- The approved frame.

Use only the material. A fact the material does not hold is unknown. An unknown that changes a decision is an open question.

## Decisions, in order

1. Which states each screen has: empty, loading, error, offline and no permission.
2. What each state shows, and where the state appears on the screen, as `recursica-skill-feedback-messaging` says.
3. How each loading state looks, as the section "Loading" in `recursica-skill-layouts-and-templates` and `recursica-skill-loader` say.
4. What a role without permission sees, as the section "Permissions and unavailable items" in `recursica-skill-navigation` says.
5. Which state changes are announced to a screen reader, as `recursica-skill-live-regions` says.

## Skills

- `recursica-skill-design-router`
- `recursica-skill-feedback-messaging`
- `recursica-skill-layouts-and-templates`
- `recursica-skill-live-regions`
- `recursica-skill-navigation`
- `recursica-skill-dashboards`
- `recursica-skill-loader`
- `recursica-skill-toast`

## Open questions

Report as open each state the section "Decision order" in `recursica-skill-design-router` gives no owning skill for, each role whose permissions the brief does not state, and each choice a skill says to confirm with the user. Word each open question as the section "Asking instead of guessing" in `recursica-skill-design-router` says. Where a skill says to confirm a choice with the user, the Designer is the user. Never mark an option as chosen.
