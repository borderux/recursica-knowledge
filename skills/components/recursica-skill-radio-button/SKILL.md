---
name: recursica-skill-radio-button
description: Rules for the Recursica radio button and group — one exclusive choice, option counts, caution with pre-selection, disabled versus read-only, and single-tab-stop arrow-key accessibility. Use for choosing exactly one option. Not for choosing several options — see recursica-skill-checkbox; not for options in a horizontal row — see recursica-skill-segmented-control.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Radio button

A radio group has one group label and several options. Exactly one option may be selected. For example, a "Shipping speed" group offers Standard, Express and Overnight.

## When to use a radio button

- **Use a radio group when the options rule each other out, and the persona must choose exactly one option.** For example, an order ships at one speed, never two. Radio buttons are the only correct control for a choice of exactly one option.
- **Use a radio group when the persona should see every option at once.** The options sit in a stacked list that is easy to scan. The persona should not have to open a control, such as a dropdown, to find out which options exist.
- **Use a radio group when the options are few enough to compare on the screen**, within the 7 ± 2 guideline under "Rules".
- **A radio group saves the chosen option under the application's save mode**, like every other field in the form.

## When not to use a radio button

| Instead of a radio group                                                                     | Use                                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| The persona may select any number of options, from zero to all                               | `recursica-skill-checkbox`                                                                                   |
| The value is binary, such as email alerts on or off. The opposite value is known and unique. | `recursica-skill-switch`. See the binary-inverse test in `recursica-skill-selection-controls`.               |
| The choice has well over the 7 ± 2 guideline                                                 | `recursica-skill-dropdown`, with a single selection                                                          |
| The persona must type to find the value in a long list of familiar options                   | `recursica-skill-autocomplete`                                                                               |
| The options must sit side by side in a horizontal row                                        | `recursica-skill-segmented-control`. Never lay out a radio group's options in a row, and never use tabs.     |
| The persona does not have to choose any option                                               | First check whether the field is a choice of one option at all. See `recursica-skill-selection-controls`.    |
| The persona chooses an action, such as "Send invoice", not a value                           | `recursica-skill-button`                                                                                     |
| The persona viewing the field can never edit the value                                       | `recursica-skill-read-only-field`. The read-only field shows the label and the value as text, with no input. |

**Never use checkboxes for options that rule each other out.** A checkbox means "select as many as apply". Checkboxes let the persona submit two answers to a question that has one answer, such as two shipping speeds. The rule has no exception.

## Variants

**Use only the radio button variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

Each option below is described by role, such as "the selected state". A name from the standard UI kit (the unchanged UI kit in the official Recursica release) is only an example.

**A radio field has three components: a group, items and radio buttons. Use all three components together.**

- **A group** holds the items. The group sets the label placement. The standard UI kit calls the group `radio-button-group`.
- **An item** holds one option's label, such as "Express", and pairs the label with one radio button. The standard UI kit calls the item `radio-button-item`.
- **A radio button** is the circle that shows whether the item's option is selected. The standard UI kit calls the radio button `radio-button`.

Never build a radio group in a form from radio buttons alone, without the group and the items.

- **A radio button has a selected state and an unselected state.** In the standard UI kit, the variant is `selection-states`, with the options `selected` and `unselected`.
- **Set label placement on the group, not on each item.** Label placement is one decision for the whole field.
- **Set the disabled state on the item.** In the standard UI kit, the variant is `states`, with the option `disabled`. A disabled item makes one option unavailable while the persona can still choose among the other options.
- **Never use an indeterminate state.** A radio group is never partly selected.
- **If the theme has a size variant, use the size variant.**
- **Read-only is a separate component.** The read-only field, `read-only-field` in the UI kit, shows text instead of an input.

**Label placement is a variant, the same variant every field has.** A group's label sits beside the stack of options or above the stack of options. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`.

**Label placement sets where the group label sits, never which way the options run.** The options always stack vertically. Never use the side-by-side label placement to put the radio buttons in a row.

## Rules

**Give a radio group at least two options.** A single radio button gives the persona no choice. A single radio button also cannot be deselected once the radio button is selected.

**Aim for about 7 ± 2 options in a radio group.** The number is a guideline from psychology, not a hard limit. Use judgment. For example, more items fit when every label is short. Going well past the guideline is a sign that a different pattern or component may fit better. `recursica-skill-working-memory` and `recursica-skill-selection-controls` state the same guideline. Use fewer options when any one of the following is true:

- The options are different from each other.
- The options are hard to grasp.
- The options need specialist knowledge.

Above the limit, use a dropdown.

**Be very careful about selecting an option in advance.** Pre-select an option only when the option is correct for nearly everyone. For example, pre-select Standard shipping only when nearly every order ships Standard.

Most personas do not know how to deselect a radio button. A radio button also cannot be deselected once the radio button is selected. A pre-selected option therefore becomes the persona's answer without the persona choosing the option. `recursica-skill-selection-controls` sets the pre-selection rule, and that skill's rule governs a radio group. No house rule says to select the top option.

**By convention, a radio group requires an answer.** The persona cannot move on until the persona selects one option. A radio group with no option selected and no answer required is unusual and confusing. For that radio group, check whether the field is a choice of one option at all.

**A radio group used for progressive disclosure (revealing more content after a choice) may start with no option selected.** For example, a "Delivery" group shows the address fields only after the persona selects "Ship to my address". No option is selected in advance, and no content is revealed until the persona chooses an option. Starting with no option selected follows the pre-selection caution above. The radio group is not an exception to the caution.

**Stack the options vertically, never horizontally.** `recursica-skill-selection-controls` forbids a horizontal radio group outright. In a row of radio buttons, the persona cannot easily tell which circle belongs to which label.

- If the layout needs the options in a row, use a segmented control instead.
- A segmented control is limited to 2–5 options.
- Never use tabs in place of a horizontal radio group.

**Label placement is one decision per form, not per field.** This group uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**Put the rule for choosing an option in the assistive text.** For example, the assistive text "Select one shipping speed" states the rule. Do not put the rule in a validation message that appears only after a failed submit. Show the rule for choosing with the assistive element. See `recursica-skill-assistive-element`.

**A radio option may reveal more fields, and the whole form still submits together.** For example, selecting "Ship to my address" reveals the address fields.

- Show the revealed fields directly below the radio group.
- Show the revealed fields as soon as the persona selects the option.

The persona then sees which option added the fields.

**Never mix instant saving with saving on submit.** A radio group in a form that submits with a button must not save when the selection changes.

**A disabled item and a read-only field are different components, not two styles of one component.**

- **A disabled item** is still a radio button and still looks like a control. The persona cannot select the disabled item right now. Use a disabled item when the persona could make the option selectable by taking a different action first. For example, Overnight is disabled until the persona removes an oversized item from the cart.
- **A read-only field** is a different component, with no input. Use a read-only field when the persona viewing the field never changes the value where the value is shown. For example, the order details page shows the shipping speed of a past order.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

The group, item and radio button components provide three behaviors:

- Pairing each radio button with the item label.
- Controlling where focus goes inside the radio group.
- Showing the focus ring.

The application provides three parts of the radio group:

- The group's accessible name (the name a screen reader reads out for a control).
- The selected state, available in code.
- The behavior under "Screen readers" and "Keyboard and non-mouse navigation".

### Screen readers

- **Give every option a real label, set on the item.** The item label is the option's accessible name. Text placed beside a radio button is not a label.
- **Give the radio group a label, set on the group.** A screen reader must announce the group label when focus enters the radio group. Text placed above the group in the reading order is not enough. Without a group label, the persona hears the options without the question the options answer. For example, the persona hears "Standard, Express, Overnight" but never hears "Shipping speed". A missing group label is the worst failure a radio group can have.
- **A screen reader must announce the radio group as a group, with the option's position in the group**, as in "option 2 of 5". The announcement tells the persona that the options are alternatives, not separate fields.
- **The selected state must be available in code**, never shown only by a fill color or a dot. A persona who cannot see the radio button must still hear "selected" or "not selected". `recursica-skill-design-system-conventions` requires the selected state in code.
- **A screen reader announces a pre-selected option as the current answer.** A persona using a screen reader hears the pre-selected option as a decision the persona made. The pre-selection caution under "Rules" exists for that reason.
- **State that an option reveals more fields before the persona chooses the option.** Put the statement in the item label or in the group's assistive text. For example, the assistive text says that "Ship to my address" asks for an address.

### Keyboard and non-mouse navigation

- **The whole radio group is one tab stop** (a place the Tab key lands). Tab moves focus into the radio group, and the next Tab moves focus out of the group. Tab does not step through the options. Do not make each option a separate tab stop. Each checkbox in a checkbox group is a separate tab stop, and each radio button is not.
- **The arrow keys move between the options in the radio group, and moving to an option selects the option.**
  - Up Arrow and Left Arrow move to the previous option.
  - Down Arrow and Right Arrow move to the next option.
  - The arrow keys wrap around. From the last option, the next option is the first option. From the first option, the previous option is the last option.
  - Home and End move to the first and last option.
- **Space selects the focused option** when the focused option is not selected. Do not remap Space, and do not require Enter.
- **The radio group component handles the keys and the roving focus (where the arrow keys move between items that share one tab stop) inside the group.** Do not add custom key handling, set `tabindex` by hand, or rebuild the wrap-around. Custom key handling, a hand-set `tabindex` or a rebuilt wrap-around breaks keyboard behavior that the radio group component provides.
- **Clicking or tapping the item label selects the label's option.** A label connected in code to the radio button selects the option when clicked. The connected label also gives the persona a bigger area to click or tap. Text placed beside the radio button without a connection in code does not select the option.
- **Do not move focus for the persona.** When an option reveals fields below the radio group, focus stays in the group. The persona reaches the new fields with the next Tab. Never move focus to the next field when the persona selects an option.

## Styling set by tokens

**Never set or override the radio button's styling.** The theme sets every visual property of the radio button, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the radio button's look. If the theme does not give a look the design needs, report the missing look as a design-system gap. See `recursica-skill-design-router`.

Never set or override the styling of the radio group or the radio items either.

**Do not add margins or spacer elements between the options or around the radio group.**

## Related skills

- `recursica-skill-selection-controls` covers the following topics:
  - choosing between a radio group, checkboxes, a switch and a dropdown
  - option counts
  - the pre-selection caution
  - the vertical-only layout
  - the controls to use for options in a row
  - when a choice is saved
- `recursica-skill-forms` covers the following topics:
  - single-column layout
  - label placement, and the container-width test for label placement
  - one placement per form
  - marking required and optional fields
  - when to validate
  - progressive disclosure
  - the save mode
- `recursica-skill-label` covers the following topics:
  - the group label and the item labels
  - label text that makes sense without the text around the label
  - the required and optional markers
- `recursica-skill-assistive-element` — the help text and error text below the group, and the wording rules for both.
- `recursica-skill-working-memory` — the research behind the 7 ± 2 guideline, and the difference between recognizing an option and comparing options.
- `recursica-skill-design-system-conventions` — never convey meaning in only one way.

### Only if used on the same screen

- `recursica-skill-segmented-control` — the control for choosing one option from options in a row, used instead of a horizontal radio group.

## Open questions

- **The error state of a radio group.** A required radio group can still fail validation. No rule says how a radio group shows an error. If the theme has an error state on any of the three radio components, use that error state. Otherwise, confirm with the user.
- **Clearing a radio group.** The design rules assume the persona cannot deselect a selected radio button. The caution about pre-selection exists for that reason. No rule says whether a radio group may offer an explicit way to clear the selection, or a "None" option.
- **Radio buttons inside a table row.** The design rules mention radio buttons in a table row once, as an alternative to a switch. No rule sets radio buttons in a table row as a pattern.

## Pre-flight checklist

- [ ] The options rule each other out, and no choice of one option is built from checkboxes. `impact: high`
- [ ] The radio group holds at least two options, and about 7 ± 2 or fewer. Label length and how alike the options are guide the count. `impact: medium`
- [ ] The options are stacked vertically. No radio group runs in a row, and the side-by-side option is used only for label placement. `impact: medium`
- [ ] Label placement matches every other field in the same form. Each form has one placement at each breakpoint, with no mixing between fields or form sections. `impact: medium`
- [ ] The group, item, and radio button components are used together. `impact: medium`
- [ ] No option is selected in advance unless the option is right for nearly everyone. `impact: medium`
- [ ] The radio group has a real label that states the question. `impact: high`
- [ ] Every option has a real label that states the option's value. `impact: high`
- [ ] A screen reader announces the radio group as a group and announces the group label when focus enters the group. `impact: high`
- [ ] A screen reader can announce the option's position in the group. `impact: medium`
- [ ] The selected state is available in code, never shown only by a fill or a dot. `impact: high`
- [ ] The rule for choosing an option is in the assistive text set on the radio components. `impact: medium`
- [ ] The required state is available in code. `impact: high`
- [ ] The radio group is one tab stop. The arrow keys move between the options and select the option focus moves to. Home and End reach the first and last options, and Space selects. `impact: high`
- [ ] Key handling, `tabindex`, and the wrap-around inside the group come from the radio group component. `impact: medium`
- [ ] Clicking the item label selects the option. `impact: high`
- [ ] Focus is never moved for the persona, including when an option reveals fields below the radio group. `impact: high`
- [ ] The disabled state is used only for options that are unavailable for now. Values that can never be edited use the read-only field. `impact: medium`
- [ ] Every variant, size, and state is one the theme's UI kit lists, and no variant or option is invented. `impact: low`
- [ ] No styling is set or overridden on the radio button, the radio group or the radio items. No container or spacer is added to change the radio button's look. `impact: low`
- [ ] The radio group saves with the form. The save mode matches every other field and control in the application. `impact: medium`
- [ ] Open questions were asked about, not decided: the group error state, clearing a group, and radio buttons in table rows. `impact: medium`
