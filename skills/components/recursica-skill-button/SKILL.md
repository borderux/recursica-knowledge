---
name: recursica-skill-button
description: Rules for the Recursica button — button versus link, button styles, sizes and content, how many primary buttons, labels, destructive actions, icon-only buttons, and accessibility. Use for any button, submit and cancel pair, toolbar, or row action. Not for a control that only goes to another page — see recursica-skill-link. Button hierarchy is in recursica-skill-buttons-links, and undo in recursica-skill-undo.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.1
---

# Button

A button performs an action, such as saving a form or deleting a record. A button may also start an action that opens a page, such as "Add invoice". A control that only goes somewhere is a link.

## When to use a button

- The action saves, submits, deletes, applies a change, or opens a modal.
- The persona stays on the same page after the action.
- The persona starts an action that opens a page. See "A button that opens a page" below.
- The action moves a process forward or back, such as Next and Back in a stepper. Next and Back change the step, not the page.

## When not to use a button

| Situation                                                                         | Use instead                                                                                                    |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| The control only goes to a different page or URL, such as a customer's name       | A link, with a real `href`. See `recursica-skill-link`.                                                        |
| A table row opens a related record, such as the customer on an order              | A link. A link has less visual weight than a button. A dense table needs less visual weight in each table row. |
| The persona chooses one of two to five options, such as a view, like List or Grid | A segmented control. See `recursica-skill-segmented-control`.                                                  |
| The persona turns a setting on or off, such as email alerts                       | A switch or a checkbox. See `recursica-skill-selection-controls`.                                              |
| A table row has more action buttons than the table row has room for               | Fewer actions in the table row, not smaller buttons. See `recursica-skill-tables`.                             |

**Never use a button's look for a control that only goes to a different page or URL.** For example, the order's number opens the order's page, so "Order 1043" is a link.

- If a control that only goes to a different page needs less visual weight, use a link. Never use a button in the text style instead. A link has less visual weight than a button.

## A button that opens a page

**When an action starts on another page, use the button's look and a real link in the code.** "Add invoice" is an example. The link has a real `href`, so "open in a new tab" works. See "An action that opens a page" in `recursica-skill-buttons-links`, which sets the rule and says how to build the control.

- A screen reader announces the control as a link. That is correct, because the control opens a page.
- Enter opens the page. Space does not. Never add a handler for Space.
- The control is never disabled. When the persona may not start the action, leave the control out.

## Variants

**Use only the button variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** Get the list with the server's `component_api` tool. Use the names the code uses. Never invent a variant or an option. Each theme can differ, because a designer can add variants and options in Theme Forge.

The rules below describe each option by role, such as "the primary style". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **Style.** Use the primary style for the main action, such as "Save invoice". Use the secondary style for the next most important action. Use the least prominent style for every other action. In the standard UI kit, the styles are `solid`, `outline` and `text`. The `text` style is also called "Ghost".
- **Size.** A button has a default size and a smaller size. The standard UI kit calls the smaller size `small`.
- **Content.** A button shows a label alone, an icon with a label, or an icon alone. The same variant puts an icon before the label, after the label, or on both sides of the label.
- **Disabled state.** How to turn on the disabled state is an open question.
- **Destructive action.** If the theme has a destructive style, use the destructive style. Color alone cannot mark a destructive action (an action that deletes data or cannot be undone).
  - Name the destructive action in the label, as in "Delete invoice".
  - Confirm an action only when the action is massively destructive, hard to recreate, and cannot be undone. See `recursica-skill-undo`.
- **Loading.** A loading button is a button whose action is still running, such as "Save invoice" while the save runs. If the theme has a loading state, use the loading state. Otherwise, show the loading button in the disabled look. Give the loading button an animated icon, with or without a label.
  - Never add a spinner beside the button.
  - Never change the label.
  - Never invent a state.
- **Success.** If the theme has a success state, use the success state. Otherwise, show any confirmation of a finished action outside the button, such as "Invoice saved" in a toast. See `recursica-skill-toast`.
- **Width.** If the theme has a full-width option, use the full-width option. Otherwise, never stretch a button to fill the container the button sits in, such as a card.

## Rules

**Write the label as a verb and an object.** Write "Save page", not "OK". Write "Delete invoice", not "Yes". The label alone must say what the button does. A screen reader often reads the label without the text around the button.

**Use one primary button per page, panel, or modal.** For example, a modal that edits an invoice has one primary button, "Save invoice".

- The primary button uses the primary style.
- The button for the next most important action uses the secondary style.
- Every other button uses the least prominent style.
- No other button in the same page, panel, or modal uses the primary style.

**Put action buttons at the bottom right of a form footer or a modal footer.** Put the primary button last in reading order. For example, a modal footer shows "Cancel", then "Save invoice" at the far right. `recursica-skill-buttons-links` sets this rule.

**Give every icon-only button a tooltip and an accessible name** (the name a screen reader reads out for a control). For example, a trash-can icon button gets the tooltip and the accessible name "Delete invoice". The tooltip is for sighted personas using a mouse. A screen reader does not read the tooltip unless the tooltip text is also the accessible name.

**Show a count in parentheses after the label, never in place of the label.** For example, a button that sets the status of selected items reads `Apply status`, then `Apply status (1)`, then `Apply status (102)`.

- The label words stay the same, and only the number changes.
- Never build the number into the label words, as in `Apply 102 statuses`.
- Never change the label words between one item and many items.

**Show no count when no item is selected.** Never show `(0)`.

- Add the count when the persona selects the first item.
- Remove the count when the last selected item is cleared.

A zero only repeats what the persona can already see. A zero also makes the button look as if an item is selected.

**Label a toggle button with the button's current state.** "Follow" becomes "Following" after the persona presses Follow.

**While a submit action runs, show the submit button as a disabled button with a spinner.** `recursica-skill-forms` requires a disabled button with a spinner. If the theme has a loading state, use the loading state. Otherwise, build the disabled button with a spinner from the disabled state and an icon, with or without a label. Animate the icon. Keep the button the same size and in the same place. A button that moves or resizes is no longer under the persona's pointer.

**Never use the smaller size to fit more side-by-side buttons**, in a toolbar, a footer, or a table row. Change the screen's structure instead of shrinking the buttons. Too many buttons side by side means the screen offers too many actions. See `recursica-skill-design-system-conventions`.

**Hide a button the persona has no permission to use.** Never show the button disabled instead. For example, a persona who cannot delete invoices sees no "Delete invoice" button. See `recursica-skill-navigation`.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

The button component shows the focus ring. The button component also responds to a press by click and by keyboard. The application must add every behavior in the two lists below.

### Screen readers

- **Give every button an accessible name.** Set the accessible name explicitly on an icon-only button. A screen reader does not read the icon. A button with no accessible name is read only as "button".
- **The accessible name should match the visible label.** When the accessible name and the label differ, the accessible name must still contain the label. A persona using voice control presses a button by saying the label.
- **Name the object in an action button in a table row or a list.** Put the object in the accessible name, as in "Delete invoice 1043". Or, in the code, set the object on the row as context for the button. A table of thirteen rows might show "Delete" in every table row. A screen reader then announces "Delete" thirteen times, with nothing to tell the rows apart.
- **Update the accessible name when a toggle button's label changes.** An accessible name that is out of date after a press is worse than no accessible name.
- **Spell out the count in the accessible name.** The label shows `Apply status (102)`, and the screen reader says "Apply status to 102 items." A bare number after the label, as in "Apply status 102", is unclear when heard. The number could be a quantity, an ID, or part of the name.
- **The count is the one allowed case where the accessible name and the label differ.** The count still follows the rule that the accessible name must contain the label. The accessible name keeps the label words. A persona using voice control can still say "Apply status".
- **Update the accessible name as the count changes.** With no item selected, the accessible name is `Apply status`, with no count. Do not announce every increase in the count while the persona selects items. The accessible name must be correct by the time the persona reaches the button.
- **Use a real `button` element, except for a button that opens a page**, never a `div` or a `span` with a click handler. A screen reader announces only a real `button` element as a button. Only a real `button` element responds to Enter and Space by default.
- **Put the meaning in the accessible name, not only in the icon.** A screen reader announces the accessible name of an icon-only button and nothing about the icon. `recursica-skill-design-system-conventions` requires every meaning to be shown in more than one way.
- **Mark a loading button as busy, and hide the animated icon from screen readers.** The animation is visual only. Without the busy state, a persona using a screen reader hears nothing and presses the button again.
- **Keep the accessible name while the button is busy**, or change the accessible name to another useful name, such as "Saving". Never leave the accessible name empty.

### Keyboard and non-mouse navigation

- **Do not intercept, remap, or block Enter or Space on a button.** Enter and Space both press a button.
- **Each button is a tab stop (a place the Tab key lands), in the order the buttons appear on screen.** A persona using a keyboard must reach the primary button without tabbing through the whole page.
- **Never show an action, label, or value the persona needs only on hover.** Show every action, or put the action in a menu the persona can reach. A hover action appears only while the pointer is over a table row or list item. Personas using a keyboard or touch cannot reach a hover action.
- **When a button opens a modal or a menu, move focus into the modal or menu.** When the modal or menu closes, return focus to the button. If focus is not returned, focus can go to the top of the page. A persona using a keyboard then has to tab through the whole page to get back to the button.
- **When a button does not open a modal or a menu, leave focus on the button after a press.** The persona can then press the button again.
- **A loading button is disabled.** A disabled button cannot receive focus and leaves the tab order. Nothing has focus while the action runs.
- **The animated icon follows the persona's reduced-motion preference** (a setting that asks for less animation).

## Styling set by tokens

**Never set or override the button's styling.** Do not add extra containers or spacers to change the button's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. The theme sets every visual property of the button, such as size, spacing, borders, colors and animation. See `recursica-skill-design-router`.

## Related skills

- `recursica-skill-buttons-links` — button versus link, label wording, button hierarchy and placement. The skill also covers confirming destructive actions, toggles, row actions, bulk actions, and buttons that open a modal.
- `recursica-skill-undo` — when an action gets an undo, and where the Undo button goes.
- `recursica-skill-forms` — what submit and cancel buttons do, the form's save mode, and where the form footer goes.
- `recursica-skill-design-system-conventions` — showing meaning in more than one way, and changing the screen's structure instead of shrinking controls to fit.

## Open questions

- **When to use the smaller size.** No rule says which screens use the smaller size.
- **Full-width buttons.** When the theme has no full-width option, no rule says whether a full-width button is ever allowed, or where.
- **The icon for a loading button.** A loading button uses the theme's loading state, or the disabled look with an animated icon. That part is settled. Which icon to use is not settled. Whether the UI kit or the adapter (the Recursica component library for one framework, such as Mantine or Angular Material) defines the animation is also unknown.
- **Split buttons and button groups.** Use a split button or a button group only when the theme has that component. Never build either one from separate buttons.
- **Setting the disabled state.** Nobody has confirmed that each adapter offers the disabled state as a setting. Check the button's settings with the knowledge MCP server, or confirm with the user, before relying on the disabled state.

## Pre-flight checklist

- [ ] No control that only goes to a different page or URL looks like a button. `impact: high`
- [ ] Every button that opens a page is a real link with an `href`. `impact: high`
- [ ] Every label is a verb and an object, and says what the button does without the text around the button. `impact: medium`
- [ ] Any count is in parentheses after label words that do not change, and no count appears at zero. `impact: medium`
- [ ] The accessible name spells out the count, as in "Apply status to 102 items", while the label shows the count in parentheses. `impact: medium`
- [ ] Each page, panel, or modal has exactly one button in the primary style. `impact: low`
- [ ] Every icon-only button has a tooltip and an accessible name. `impact: high`
- [ ] Every other button is a real `button` element, is in the tab order, and works with Enter and Space. `impact: high`
- [ ] No action appears only on hover. `impact: high`
- [ ] Every row action names the object, or gets the object from the row. `impact: high`
- [ ] Focus returns to the button when a modal or menu that the button opened closes. `impact: high`
- [ ] A loading button shows the theme's loading state, or the disabled look with an animated icon. The loading button has no spinner beside the button, no new label and no new state. The loading button does not move or resize. `impact: medium`
- [ ] A loading button is disabled, has its busy state indicated (e.g., aria‑busy), and keeps the accessible name. `impact: high`
- [ ] A loading button follows the persona's reduced-motion preference. `impact: medium`
- [ ] Every variant, size, and state is one the theme's UI kit lists, and no variant or option is invented. `impact: low`
- [ ] No styling is set or overridden on the button. `impact: low`
- [ ] No container or spacer is added to change the button's look. `impact: low`
- [ ] The focus ring comes from the button component. `impact: medium`
- [ ] Actions the persona has no permission for are hidden, not disabled. `impact: medium`
- [ ] Open questions were asked about, not decided: when to use the smaller size, full-width buttons, the icon for a loading button, split buttons and button groups, and setting the disabled state. `impact: medium`
