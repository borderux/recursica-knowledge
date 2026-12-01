---
name: recursica-skill-checkbox
description: Rules for the Recursica checkbox and checkbox group — zero-to-many selection, option counts, select-all and the indeterminate state, table row selection, and disabled versus read-only. Use for checkboxes, checklists, and row selection. Not for one choice — see recursica-skill-radio-button; not for one on/off setting that passes the switch tests — see recursica-skill-switch.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Checkbox

A checkbox turns one specific value on or off, such as "Remember me". A checkbox group lets the persona select any number of options, from none to every option in the group.

## When to use a checkbox

- **Use a checkbox when the persona may select zero, one, or many options.** For example, "How can we contact you?" may offer Email, Phone and Text message. The options are independent. Selecting one option never rules out another option.
- **Use a checkbox when the persona should see every option at once.** The persona should see the options in a stacked list that is easy to scan. The persona should not have to open a control, such as a dropdown, to see which options are available.
- **Use a checkbox when the options have a parent-child relationship.** For example, a parent checkbox sums up a list of child checkboxes. An "All regions" checkbox above one checkbox per region is one case. The indeterminate state (the partly selected state, shown as a dash, when some but not all items are selected) exists for parent and child checkboxes.
- **A change to a checkbox saves under the application's save mode**, like every other field in the form. In a form that saves on submit, the change saves when the persona submits the form.

## When not to use a checkbox

| Situation                                                                           | Use instead                                                                                                             |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Selecting one option rules out the other options, and the persona picks exactly one | A radio group. See `recursica-skill-radio-button`. Never use checkboxes when the persona picks exactly one option.      |
| There is one lone yes-or-no field, with no others beside the field                  | A switch or a checkbox. Confirm the choice with the user. See `recursica-skill-switch`.                                 |
| A checkbox group needs well over the 7 ± 2 guideline in the rules below             | A multi-select dropdown. See `recursica-skill-dropdown`. A multi-select dropdown is a checkbox group inside a dropdown. |
| The options must sit side by side in a horizontal row                               | Selectable chips. See `recursica-skill-chip`. Never lay out a checkbox group in a horizontal row.                       |
| The persona chooses an action, such as "Send invoice", not a value                  | A button. See `recursica-skill-button`.                                                                                 |
| The persona viewing the field can never edit the value                              | A read-only field, which shows the label and the value as text, with no input. See `recursica-skill-read-only-field`.   |

**Do not use a disabled checkbox to show a value.** For example, "Email verified" on an account page is a value nobody can change there. A value that nobody can ever change where the value is shown does not belong in a form control.

## Variants

**Use only the checkbox variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

Each option below is described by role, such as "the checked state". A name from the standard UI kit (the unchanged UI kit in the official Recursica release) is only an example.

**A checkbox field has three components.** In the standard UI kit, the three components are `checkbox-group`, `checkbox-item`, and `checkbox`.

- A checkbox is the box, and holds whether the box is selected.
- A checkbox item holds the label of one option, and pairs the label with a box.
- A checkbox group sets the layout of the checkbox items.

**Use all three components together.** Never place bare `checkbox` components in a form and call the checkboxes a group.

- **A checkbox has three selection states.** A checkbox is checked, unchecked, or indeterminate. In the standard UI kit, the variant is `selection-states`, with the options `checked`, `unchecked`, and `indeterminate`.
- **The indeterminate state is a state of the checkbox, not a separate component.** A select-all checkbox or a parent checkbox shows the indeterminate state when some child checkboxes are checked, but not all.
- **The website and the UI kit use different names for two selection states.** Only the design-system website says "Selected" and "Unselected". The standard UI kit says `checked` and `unchecked`. Both pairs of names mean the same two states.
- **The disabled state is set on each checkbox item.** One option can then be unavailable while the options next to the disabled option stay usable. In the standard UI kit, the variant is `states`, with the option `disabled`. The checkbox components show the disabled look automatically.
- **A disabled checkbox item still has a selection state.** Only the design-system website shows two more names, `Selected-disabled` and `Indeterminate-disabled`. Each name combines two settings: the disabled state of the checkbox item, and the selection state of the checkbox. Neither name is an extra selection state.

**Label placement is a variant, the same variant every field has.** A group's label sits beside the stack of items or above the stack of items. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`. The label placement variant belongs to the checkbox group, because label placement is one decision for the whole field.

**Never read `side-by-side` as "put the checkboxes in a row."** Label placement sets where the group label sits, not which way the checkbox items run. Checkbox items are always stacked vertically. `recursica-skill-selection-controls` forbids a horizontal checkbox group outright.

## Rules

**Put at least two checkbox items in a checkbox group.** One checkbox alone is not a group. For a single yes-or-no field, confirm with the user whether to use a switch instead.

**Aim for about 7 ± 2 options in a checkbox group.** The number is a guideline from psychology, not a hard limit. Use judgment. For example, more items fit when every label is short. Going well past the guideline is a sign that a different pattern or component may fit better. `recursica-skill-working-memory` gives the reason.

- Lean toward fewer options when the options differ from each other, are hard to understand, or need specialist knowledge.
- If a checkbox group needs more options than the limit, use a multi-select dropdown instead.

**A long form is a valid reason to replace a checkbox group with a multi-select dropdown**, even below the limit. Six options that are easy to read are normally checkboxes. A multi-select dropdown can still be the right choice when the dropdown saves a lot of scrolling down the page.

**Stack checkbox items vertically. Never lay out checkbox items horizontally.** In a horizontal row of checkboxes, the persona cannot easily tell which box belongs to which label. If the layout needs the options in a row, use selectable chips instead of a checkbox group.

**Label placement is one decision per form, not per field.** This group uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**Check an option in advance only when the option passes both tests in `recursica-skill-screen-starting-state`.** About 90 percent of personas would choose the option. The option has no major effects later in the workflow. For example, never check "Subscribe to marketing emails" in advance.

**Put a selection rule in assistive text, not in a validation message.** The persona sees a validation message only after breaking the rule. For example, put "At least two options required" under the group. Show the assistive text with the assistive element. See `recursica-skill-assistive-element`.

**A select-all checkbox is allowed, and the select-all checkbox uses the indeterminate state.** When the persona selects all, then deselects one checkbox item, the select-all control changes to the indeterminate state.

**Treat a need for select all as a warning sign.** A checkbox group is the wrong control if checking checkbox items one at a time would tire the persona. A group of twenty checkboxes is one example. Fix the screen's structure before adding the select-all affordance (a visible cue that a control can be used, such as the underline on a link).

**To select table rows, add a checkbox to each table row and to the table header.** Put each row's checkbox in the leftmost cell of the table row. The header checkbox always follows three rules:

- A click on an indeterminate header checkbox **always makes the header checkbox fully checked.** The click never makes the header checkbox unchecked.
- A click on a fully checked header checkbox makes the header checkbox fully unchecked. A click on a fully unchecked header checkbox makes the header checkbox fully checked.
- The header checkbox becomes indeterminate **only** when the persona selects or deselects individual table rows. A click on the header checkbox never makes the header checkbox indeterminate.

**A checkbox may reveal more fields, and the whole form still submits together.** For example, checking "Car" may reveal a group of car details directly below the checkbox. Keep the revealed content right next to the checkbox that revealed the content.

**Never mix instant saving with saving the whole form together.** A checkbox group in a form that submits with a button must not save when the selection changes. For example, in a form with a Save button, checking "Email" saves nothing until the persona clicks Save.

**A disabled checkbox item and a read-only field are different components, not two styles of one component.**

- **Use a disabled checkbox item when the persona could make the item usable by first taking a different action.** A disabled item is still a checkbox and still clearly a control. The persona cannot use the disabled item right now.
- **Use a read-only field when the persona viewing the field never changes the value where the value is shown.** A read-only field, `read-only-field` in the standard UI kit, is a different component. A read-only field shows text, with no input at all.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

The checkbox component pairs each box with the item label, and provides the focus ring. Each app must:

- give the group a name
- make each checkbox's state available in code
- add the behavior in the two lists below

Apps most often miss the behavior in the two lists.

### Screen readers

- **Set a real label on every checkbox item (`checkbox-item`).** The item label is the accessible name (the name a screen reader reads out for a control). Text placed beside a box is not a label, and leaves the checkbox with no accessible name.
- **Set a separate label on the checkbox group (`checkbox-group`).** A screen reader must announce the group label when focus enters the group. A group label that only sits above the group in the reading order is not enough. Without the group label, the persona hears a list of options with no question.
- **The group label and the item labels do different jobs.** For example, the group label asks "How can we contact you?", and each item label names one answer, such as "Email". Never use the group label to do an item label's job. Never use an item label to do the group label's job. See `recursica-skill-label`.
- **Make the checked state available in code.** Never show the checked state only by a fill color or a check mark. A persona who cannot see the box must still hear "checked" or "not checked". The rule comes from `recursica-skill-design-system-conventions`.
- **Make the indeterminate state available in code as a mixed state**, not as a dash that exists only on screen. A persona using a screen reader hears "partially checked" from a mixed state, and hears nothing from a dash.
- **A select-all control must name what the control selects**, as in "Select all rows". Never use a bare "Select all" in a table header.
- **In a table, each row checkbox must name the table row.** Name the table row in one of two ways:

  - Put the name of the table row's item in the checkbox's accessible name.
  - Let the table row supply the item's name in code.

  Thirteen announcements of "checkbox, unchecked" tell the persona nothing.

- **When a checkbox reveals more fields, tell the persona before the persona checks the box.** Say that more fields will appear, in the item label or in the group's assistive text. Fields that appear below without an announcement are easy to miss when the page is read in order.

### Keyboard and non-mouse navigation

- **Space toggles a checkbox.** Personas expect the Space key. Do not remap Space, do not require Enter instead, and do not block Space.
- **The adapter (the Recursica component library for one framework, such as Mantine or Angular Material) handles the keys inside the checkbox.** Do not add custom key handlers to the box, and do not rebuild the toggling. A custom key handler or rebuilt toggling breaks behavior that works.
- **Every checkbox in a group is a separate tab stop** (a place the Tab key lands). A radio group works the opposite way, with one tab stop for the whole group. Do not add roving focus (where the arrow keys move between items that share one tab stop) inside a checkbox group. Do not repurpose Home and End. Home and End belong to the page.
- **Clicking or tapping the item label toggles the checkbox.** A real label connected to the box toggles the checkbox automatically, and gives the persona a bigger target. Do not show the label as text that is not connected to the box.
- **Do not move focus for the persona.** When a checkbox reveals fields below, focus stays on the checkbox. The persona reaches the new fields with the next Tab. Moving focus into the revealed fields takes a persona using a keyboard or a screen reader away from the checkbox.

## Styling set by tokens

**Never set or override the checkbox's styling.** The theme sets every visual property of the checkbox, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the checkbox's look. If the theme does not give a look the design needs, report the missing look as a design-system gap. See `recursica-skill-design-router`.

**Do not add margins or spacer elements in the following places:**

- between checkbox items
- between the group label and the checkbox items
- between the checkbox group and the elements next to the group

## Related skills

- `recursica-skill-selection-controls` — the selection-control rules:
  - which control a field gets: a checkbox, a switch, or a radio button
  - option counts
  - pre-selection
  - select all
  - how table row selection works
  - vertical layout only
  - when a change saves
- `recursica-skill-forms` — the form rules:
  - single-column layout
  - label placement, and the container width that decides label placement
  - one label placement per form
  - marking a field required or optional
  - when validation runs
  - save mode
  - the rule that no form control goes inside a card
- `recursica-skill-label` — the label rules:
  - the group label and the item labels
  - label text that makes sense without the text around the label
  - the required and optional markers
- `recursica-skill-assistive-element` — the help text and error text below the group, and the wording rules for both.
- `recursica-skill-working-memory` — the reason for the 7 ± 2 guideline. The skill also sets the line between recognizing an option and comparing options. The line decides when a long list is acceptable.
- `recursica-skill-tables` — the table structure around row selection and the header checkbox.
- `recursica-skill-design-system-conventions` — two design system conventions:
  - never showing a meaning in only one way
  - fixing the screen's structure instead of adding a mechanism, such as select all, to cope with a bad structure

## Open questions

- **How a checkbox group shows an error.** A checkbox group can have a selection rule that fails validation. No rule says how a checkbox group shows the validation error. If the theme has an error state for any of the three checkbox components, use that error state. Otherwise, confirm with the user.
- **Whether the theme has a multi-select dropdown.** `recursica-skill-selection-controls` requires a multi-select dropdown in two places. If the theme has a multi-select dropdown, use that multi-select dropdown. Otherwise, follow the steps under "Missing components" in `recursica-skill-design-router`.
  - A theme with no multi-select dropdown has a gap in the list of components. The gap is not permission to build a multi-select dropdown from other parts.
  - Do not put a checkbox group inside a dropdown.
  - Confirm with the user before using a transfer list instead.
  - When the persona must filter by several values, one build test used separate single-value filters that AND together (a row appears only if the row matches every filter). The workaround succeeded.
- **Whether a select-all control is a `checkbox-item` in the group, or a separate control outside the group.**
- **Limits on selection.** No rule says whether a persona may be limited to selecting _n_ options out of many.
- **How deep parent-child checkboxes may nest.** The indeterminate state implies a hierarchy of parent and child checkboxes. No rule says how many levels deep the hierarchy may go. No rule says how a parent checkbox's state is worked out beyond one level.

## Pre-flight checklist

- [ ] Selecting one option never rules out another option, and no single-choice question is built as checkboxes. `impact: medium`
- [ ] The group holds at least two items, and about 7 ± 2 or fewer. Label length and how alike the options are guide the count. `impact: medium`
- [ ] Checkbox items are stacked vertically. There is no horizontal group, and `side-by-side` is used only for label placement. `impact: medium`
- [ ] Label placement matches every other field in the same form. Each form has one placement at each breakpoint, with no mixing between fields or form sections. `impact: medium`
- [ ] `checkbox`, `checkbox-item`, and `checkbox-group` are used together. No form holds a bare `checkbox` without the item and the group. `impact: medium`
- [ ] The group has a real label, and every item has a real label. The group label never does an item label's job, and an item label never does the group label's job. `impact: high`
- [ ] The group label is announced when focus enters the group. `impact: high`
- [ ] The checked and indeterminate states are available in code, never shown only by a fill or a mark. `impact: high`
- [ ] Selection rules are in assistive text shown with the assistive element, and the required state is available in code. `impact: medium`
- [ ] A select-all control appears only where the group is long, and clicking an indeterminate header checkbox selects all. `impact: medium`
- [ ] Each row checkbox in a table names the table row, and the header checkbox names what the header checkbox selects. `impact: high`
- [ ] Space toggles the box, and every checkbox is a separate tab stop. `impact: high`
- [ ] The arrow keys do not move focus between items, and key handling comes from the adapter. `impact: medium`
- [ ] Clicking the item label toggles the box. `impact: medium`
- [ ] Focus is never moved for the persona, including when a checkbox reveals fields below. `impact: medium`
- [ ] The disabled state is used only for options that are unavailable for now. A value that can never be edited uses the read-only field. `impact: medium`
- [ ] Every variant, size, and state is one the knowledge MCP server lists for the theme. `impact: low`
- [ ] No styling is set or overridden on the checkbox. `impact: low`
- [ ] No container or spacer is added to change the checkbox's look. `impact: low`
- [ ] The group saves with the form, in the same save mode as every other part of the application. `impact: medium`
- [ ] Open questions were asked about, not decided: the group error state, the multi-select dropdown, where a select-all control sits, limits on selection, and nesting depth. `impact: medium`
