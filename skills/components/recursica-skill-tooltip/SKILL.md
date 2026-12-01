---
name: recursica-skill-tooltip
description: Rules for the Recursica tooltip — a short label for a control with no visible label, nothing essential or interactive inside, showing on focus, and closing with Escape. Use for icon-only button labels and cut-off text. Not for rich or interactive content — see recursica-skill-hover-card-popover; not for field help — see recursica-skill-text-field.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Tooltip

A tooltip is a short text label for a control that has no visible label. For example, a trash-can button with no text shows the tooltip "Delete invoice".

## When to use a tooltip

- **A control shows only an icon.** `recursica-skill-buttons-links` requires a tooltip on every icon-only button, with no exceptions.
- **Visible text is cut off with an ellipsis (…).** A tooltip shows the full text. For example, a file name shown as "Q3 budget rev…" gets a tooltip with the whole file name.
- **A control has an unusual function that needs one short phrase of explanation.** A persona new to the software may not understand the function from the label alone.
  - Add the tooltip only when the control's label is clear without the tooltip.
  - Never use a tooltip to make up for a weak label.

## When not to use a tooltip

| Situation                                                        | Use instead                                                                                                      |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The persona needs the information to complete a task             | The page. Show the information on the page, in view.                                                             |
| The tooltip content is richer than a short phrase                | `recursica-skill-hover-card-popover`                                                                             |
| The tooltip content holds a link, a button, or any other control | The kind of hover card or popover that holds controls. See `recursica-skill-hover-card-popover`.                 |
| A button's label is weak                                         | A better label. See `recursica-skill-buttons-links`.                                                             |
| A field needs a format rule, a hint, or an error                 | Assistive text, which stays on screen. See `recursica-skill-text-field`.                                         |
| A control needs a name for assistive technology                  | An accessible name (the name a screen reader reads out for a control). A tooltip is a description, never a name. |
| The persona must give an acknowledgment or make a decision       | `recursica-skill-modal`                                                                                          |
| The explanation is a paragraph long                              | The page, or a panel. See `recursica-skill-panel`.                                                               |

## Variants

**Use only the tooltip variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

The rules below describe each part and option by role. The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **Parts.** A tooltip has two parts: the text and a beak. A beak is the small pointer from the tooltip to the trigger (the element that shows the tooltip).
- **Placement.**
  - If the theme has a placement variant, use the placement variant.
  - Otherwise, do not set a position on the tooltip.
  - Do not position the beak by hand.
  - Placement is an open question. See "Open questions".
- **Size.** The theme limits how wide and how tall a tooltip can be.
  - If the theme has a size variant, use the size variant.
  - Otherwise, put in a tooltip only content that fits inside the tooltip's size limits.
- **Content.** If the theme has a custom-content variant, use the custom-content variant. Otherwise, put only text in a tooltip.

**Choose between a tooltip and a hover card or popover by what goes inside, never by the look.** A tooltip and a hover card or popover are two different components that look almost the same.

- **Tooltip.** A tooltip holds a short text label for a control that has no visible label.
- **Hover card or popover.** A hover card or popover holds richer content, shown beside an element on the page. See `recursica-skill-hover-card-popover`.

Neither component may hold content the persona needs to complete a task. Neither component may be the only place a piece of information appears.

## Rules

**Write the tooltip text as one short phrase that names the control.** Write "Delete invoice", not a sentence such as "Click here to delete this invoice." A tooltip is a label, not instructions.

**Never make a tooltip the only place a piece of information appears.** A touch device has no hover. A persona using touch may never see the tooltip. Put information that matters on the page, in the accessible name, or in assistive text as well.

**Never put a control or a link inside a tooltip.** To click a control in a tooltip, the persona moves the pointer from the trigger onto the tooltip. The pointer must reach the tooltip before the tooltip closes. Put a control or a link in a popover instead.

**Do not use a tooltip as the label of a form field.** A form field gets a visible label and assistive text that stays on screen. For example, an Email field shows the label "Email", not an info icon with the tooltip "Email". See `recursica-skill-text-field`.

**A button with both an icon and a label rarely needs a tooltip.** An example is a "Save" button with a disk icon. `recursica-skill-buttons-links` makes a tooltip optional on a button with an icon and a label. That tooltip is only for extra information about an unusual function.

**Do not use a tooltip to show a validation message or an error.** An error must stay on screen and be connected to the field the error is about. For example, "Enter a valid email address" is the Email field's error text, not a tooltip. See `recursica-skill-forms`.

**When text is cut off again and again, change the column widths or the layout.** For example, when most names in a Customer column end in "…", widen the Customer column. Do not cut the text off and add a tooltip in place of new column widths or a new layout. A tooltip does not fix a column that is too narrow. See `recursica-skill-tables` and `recursica-skill-design-system-conventions`.

**Do not use the browser's `title` attribute as a tooltip.** Text in the `title` attribute does not appear on keyboard focus and cannot be dismissed. Screen readers do not reliably read the `title` attribute. Use the tooltip component.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

Give every tooltip every behavior in the two lists below. A tooltip is the component most often used in place of a missing accessible name. A tooltip cannot replace an accessible name.

### Screen readers

- **Connect each tooltip to the tooltip's control in the code.** A screen reader then announces the tooltip text as the control's description. Tooltip text in a separate element next to the control is announced as unrelated text, or not at all.
- **A tooltip never stands in for the accessible name of a control with no label.** The control needs an accessible name of the control's own. An icon-only button gets both an accessible name and a tooltip. If the button has only one of the two, the button must have the accessible name, not the tooltip. For example, a trash-can button has the accessible name "Delete invoice" and the tooltip "Delete invoice".
- **The accessible name should match the tooltip text.** A persona who controls the screen by voice must be able to activate the control by saying the tooltip text. For example, the persona says "Click Delete invoice".
- **Never put a meaning only in a tooltip.** A tooltip is a single channel (color, shape, position or text, each a separate signal). `recursica-skill-design-system-conventions` forbids showing any meaning the persona must receive in only one channel.
- **No content inside a tooltip is announced as a control**, because a tooltip contains no controls.
- **Text that is cut off must be available in full in the code**, not only in the tooltip. A persona using a screen reader does not see where the text is cut off. The persona must not hear a cut-off value.
- **The tooltip must not be announced as a live region** (an area of the page that a screen reader announces automatically when the area's content changes). A tooltip is a description, which a screen reader reads when the persona reaches the control. A tooltip is not an alert that interrupts the persona.

### Keyboard and non-mouse navigation

- **A tooltip must appear on keyboard focus as well as on hover.** A tooltip that appears only on hover is invisible to every persona using a keyboard. For that persona, an icon-only button with a hover-only tooltip has no label.
- **A tooltip must stay visible long enough to read.** The tooltip must not disappear while the pointer or focus is still on the control. The tooltip must never hide automatically while the persona is reading the tooltip.
- **A tooltip must close with Escape without moving focus.** A tooltip can cover the content under the tooltip, and Escape lets the persona close the tooltip. Focus stays on the control after the tooltip closes.
- **A tooltip must not contain a control or a link.** A tooltip has no controls. A tooltip needs no Tab key behavior inside. If the content needs a tab stop (a place the Tab key lands), build a popover instead of a tooltip.
- **Never move focus into a tooltip.** A tooltip cannot take focus, and a tooltip is never a tab stop.
- **The tooltip's trigger must be able to take focus.** A tooltip attached to an element that cannot take focus never appears for a persona using a keyboard.
- **No content the persona needs may appear only on hover.** For a tooltip, the hover rule means that no content the persona needs may be in a tooltip at all.

## Styling set by tokens

**Never set or override the tooltip's styling.** The theme sets every visual property of the tooltip, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the tooltip's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. See `recursica-skill-design-router`.

The tooltip's beak is part of the tooltip component. Do not draw a separate beak, and do not move the tooltip's beak.

## Related skills

- `recursica-skill-buttons-links` — the button rules for tooltips:
  - which controls must have a tooltip
  - which controls may have a tooltip
  - the rule that a tooltip never makes up for a weak label
- `recursica-skill-design-system-conventions` — the screen-wide rules for tooltips:
  - never showing a meaning in only one channel
  - changing the screen's structure instead of cutting text off and adding a tooltip

### Only if used on the same screen

- `recursica-skill-hover-card-popover` — the related component for richer content, or for content the persona can interact with. The skill also holds the rule against showing needed content only on hover. The hover card and the popover must also follow that rule.
- `recursica-skill-text-field` — visible labels, assistive text, and error text. All three stay on screen, and none of the three is a tooltip.

## Open questions

- **Placement.** Only the design-system website shows a position variant of top, left, right, and bottom. Only the design-system website shows a beak alignment variant of start, middle, and end, and a position setting. When the theme has no placement variant, confirm with the user before relying on placement.
- **Custom content.** Only the design-system website shows the content types "text" and "custom". When the theme has no custom-content variant, confirm with the user before relying on custom content.
- **Show and hide delays.** No token (a named design value, such as a color or a size, set by the design system) or rule defines the delay before the tooltip shows or the delay before the tooltip hides. No token or rule defines any time after which the tooltip hides automatically.
- **Touch behavior.** A touch screen has no hover. No rule says how a persona using touch reaches the content of a tooltip.
- **Targets that cannot take focus.** No rule says whether a tooltip may attach to an element the persona cannot interact with. Examples include a table cell with cut-off text and a chart label. A tooltip on an element that cannot take focus never appears for a persona using a keyboard.
- **The viewport edge.** No rule says what happens when a tooltip reaches the edge of the viewport.

## Pre-flight checklist

- [ ] Each tooltip's text is a short label or phrase, not instructions and not a paragraph. `impact: medium`
- [ ] Every icon-only control has a tooltip, and no tooltip makes up for a weak label. `impact: medium`
- [ ] No tooltip holds content needed to complete a task, and no information appears only in a tooltip. `impact: high`
- [ ] No control, link, or other element the persona can interact with is inside a tooltip. `impact: high`
- [ ] No form field relies on a tooltip for the field's label, hint, format rule, or error. `impact: high`
- [ ] No text is cut off and given a tooltip where the column widths or layout should change instead. `impact: medium`
- [ ] The browser's `title` attribute is not used as the tooltip. `impact: medium`
- [ ] Each tooltip is connected to the tooltip's control and announced as the control's description. `impact: high`
- [ ] The control has an accessible name of the control's own. The tooltip is not the accessible name. `impact: high`
- [ ] The accessible name and the tooltip text match. `impact: medium`
- [ ] Values that are cut off are available in full in the code. `impact: high`
- [ ] The tooltip appears on keyboard focus as well as on hover, and stays visible long enough to read. `impact: high`
- [ ] Escape closes the tooltip without moving focus, and focus never enters the tooltip. `impact: high`
- [ ] The trigger can take focus, and the trigger's focus ring is not hidden. `impact: high`
- [ ] Every variant and option on the tooltip is one the knowledge MCP server lists for the theme. No placement, size, or content variant is set unless the theme has one, and no variant or option is invented. `impact: low`
- [ ] No styling is set or overridden on the tooltip. `impact: low`
- [ ] No container or spacer is added to change the tooltip's look. `impact: low`
- [ ] Open questions were asked about, not decided: placement, custom content, show and hide delays, touch behavior, targets that cannot take focus, and the viewport edge. `impact: medium`
