---
name: recursica-skill-textarea
description: Rules for the Recursica textarea — when multi-line entry is right, states and label placement, the fixed row count, character limits with a stated rule, and multi-line accessibility. Use for comments, descriptions, and message fields. Not for single-line text — see recursica-skill-text-field.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Textarea

A textarea is a field where the persona types plain text on several lines.

## When to use a textarea

- **The expected answer is longer than one sentence**, such as a description, a justification or a note.
- **The persona writes text, not a value that names or identifies an item, such as a title.** Examples are a comment, feedback, a message or the details of a support ticket.
- **Line breaks are part of the value.** If the persona needs paragraphs, use a textarea.

**The field's label is the fastest check for whether a textarea is right.**

- If the label suggests prose, use a textarea.
- If the label does not suggest prose, rethink the label.

The labels `Description`, `Notes`, `Comments`, `Justification`, `Reason`, `Summary` and `Details` each tell the persona there is room to write. A single-line field with a label that asks for prose is a mismatch. The persona finds the mismatch by running out of space. The single-line field then scrolls sideways and hides the text the persona wrote.

## When not to use a textarea

For each case below, use the component in the right column instead of adapting a textarea.

| Situation                                                | Use instead                                                                                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The text is short and fits on one line                   | A text field. The size of the field tells the persona how much to write. See `recursica-skill-text-field`.                                         |
| The persona picks the value from a known list of options | A dropdown, a radio group, or an autocomplete. See `recursica-skill-selection-controls`.                                                           |
| The persona must apply bold, italics, or lists           | A rich text editor. See the open questions.                                                                                                        |
| The value is a number, a date, or a time                 | A number input, a date picker, or a time picker. See `recursica-skill-number-input`, `recursica-skill-date-picker`, `recursica-skill-time-picker`. |
| Nobody can ever edit the value where the value is shown  | A read-only field, which shows the label and the text with no input. See `recursica-skill-read-only-field`.                                        |
| The persona only reads long text and writes nothing      | Body text on the page, not a field.                                                                                                                |

**Do not use a textarea to make a short field look important.** Size the field to the expected answer. For example, do not make a `Title` field a textarea to make the title look important. A large textarea for a one-line answer leads the persona to write more than the answer needs.

**Do not use a disabled textarea to show text.** Text that nobody can ever edit where the text is shown does not belong in a form control.

## Variants

**Use only the textarea variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Never invent a variant or an option.

**Use the names the code uses.** Get the list of variants and options with the server's `component_api` tool. The name in code can differ from the name in Figma and the UI kit. A wrong name in code has no effect and shows no error.

Each option below is described by role, such as "the label beside the field". A name from the standard UI kit (the unchanged UI kit in the official Recursica release) is only an example.

- **A textarea has an error state and a disabled state.** In the standard UI kit, the two states are `error` and `disabled`.
- **The theme sets the number of rows, and the textarea's height stays fixed.**

  - Do not set the number of rows on any one textarea, even to fit a particular answer.
  - Do not set a height.
  - Do not wrap the textarea in a container to stretch the textarea.

  If the fixed height is wrong for a case, confirm with the user. See the open questions.

- **If the theme has a size variant or a width property, use the theme's variant or property.**
- **Show a read-only value with the read-only field, not with a read-only state on the textarea.** The read-only field is a separate component. The read-only field shows a label and text, with no input. The read-only field has the same label-placement variant as the textarea.

**Label placement is a variant.** A field's label sits beside the field or above the field. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`. The label beside the field is the house default. The label above the field is the fallback when the form's container is too narrow for both side by side. The container's width decides, not the viewport's width. See `recursica-skill-forms`.

**Set label placement explicitly on every field.** The house rule puts the label beside the input. The code library under an adapter may put the label above the input by default, at every container width. Set the label beside the input on every field. Use the names the code uses for the variant and the option.

**Never build a focus state or a placeholder state.** Every Recursica field already shows the focus border and the placeholder text.

## Rules

**Always give the textarea a visible label.**

- Name exactly what the field holds, such as `Delivery instructions`.
- Write the label in sentence case, with no colon at the end.

A persona using a screen reader hears the label alone, without the text around the field.

**Never put required information in the placeholder.** The placeholder disappears when the persona types the first character. Choose the placeholder by what the field does and the kind of data the field takes. Show a format example only when the value must follow that format, such as "name@acme.com". Otherwise, a generic hint, such as "Search", is fine.

**Put the rules for the answer in the help text.** For example, "Order number and what went wrong, up to 500 characters". The help text states each rule for the answer:

- what to include
- any minimum
- any maximum

The persona then sees the rules before breaking a rule.

**Never enforce a character limit the persona cannot see.** If the field has a maximum, such as 500 characters, state the maximum before the persona starts typing. The persona must be able to tell how close the text is to the maximum.

- If the theme has a character counter, use the theme's counter.
- If the design needs a counter and the theme has none, confirm with the user instead of building a counter.

**Never cut off or delete the text the persona typed.**

- Do not quietly drop characters past a limit.
- Do not clear the field when validation fails.

The text belongs to the persona.

**On error, replace the help text with the error message.** Do not add the error message to the help text. Replacing the help text keeps the field's height the same, so the form below the field does not move.

**The error message must restate the rule.** For example, write "Enter at least 20 characters", not "Invalid input".

**Never show the error state with color alone.** Pair the error state with an icon or with the error message. `recursica-skill-design-system-conventions` sets this rule.

**Do not add spacing around a textarea to make up for the textarea's height.** A textarea is the tallest field in a form, and the difference in height is expected. The theme sets the spacing between fields and between form sections. `recursica-skill-forms` sets this rule.

**Label placement is one decision per form, not per field.** This field uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**Never put the label of one textarea above the field because the textarea is tall.** A label above a textarea often looks better. A tall field beside a one-line label looks unbalanced in a narrow container. Even so, the width of the form's container decides label placement, not the height of the field. If the form's labels are side by side, the textarea's label is side by side too.

**A disabled textarea and a read-only field are different components, not two styles of one component.**

- **Disabled textarea.** A disabled textarea still looks like an input, but the persona cannot use the textarea right now. Use a disabled textarea when the persona could make the textarea usable by taking another step first. For example, a "Delivery notes" textarea stays disabled until the persona checks "Schedule delivery". A field that only exists for one answer, such as `Other reason`, is hidden instead, and appears when the persona picks `Other`. See `recursica-skill-forms`.
- **Read-only field.** A read-only field is a different component that shows a label and text, with no input. Use a read-only field when the persona viewing the value never edits the value where the value is shown.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

The textarea component connects the label to the input and shows the focus ring. The app must add the behavior in the two lists below. Enter and Tab behave differently inside a textarea, so the keyboard rules matter more than for a single-line field.

### Screen readers

- **Give the textarea a real label.** Never let the placeholder text be the accessible name (the name a screen reader reads out for a control). A screen reader does not announce placeholder text as a label, and the placeholder text disappears when the persona types. A field with no label has no accessible name.
- **State the limit, and what to write in the field, in the help text.** Put the maximum in words the persona hears on reaching the field, such as "Up to 500 characters". A visible character counter is not connected to the field. A screen reader may never announce the counter.
- **Make a screen reader announce the field as multi-line.** The textarea must be a real multi-line control, not a single-line input styled to look tall. A screen reader then tells the persona that line breaks are allowed.
- **The app, not the textarea component, is responsible for any icon placed inside the field.**
  - Give a clickable icon an accessible name.
  - Hide a decorative icon from screen readers.
- **A screen reader announces the error message.** The error message replaces the help text and is the only text a screen reader reads for the field.
- **Do not announce every keystroke.** A live count that updates on every character interrupts the screen reader at each key press. If a screen reader must announce progress toward a limit, announce progress sparingly. For example, announce progress once when the text nears the limit. Keep the limit in help text.

### Keyboard and non-mouse navigation

- **Never remove the field from the tab order.** Never make a pointer the only way to reach the field.
- **Tab must move focus out of the field, not insert a tab character.** Tab is the only way a persona using a keyboard can leave a textarea.
- **Enter inserts a line break and must not submit the form.** Never make Enter submit the form from inside a textarea. Never make a key combination the only way to add a new line.
- **Escape must not clear the field or delete the text the persona entered.**
- **Every control inside the field is a separate tab stop (a place the Tab key lands)** and works with Enter or Space. A control inside the field, such as an icon button, must not respond only to clicks.
- **Do not move focus automatically** when the text reaches a set length or a limit.
- **If the text in the field scrolls, the persona must be able to scroll the text from the keyboard.** Keyboard scrolling must work with focus inside the field. The arrow keys, Page Up and Page Down must scroll the text. A persona using a keyboard cannot reach text that only a pointer can scroll to.
- **Never make the persona resize the field to read or finish the text.** A persona using a keyboard cannot use a drag handle. The field must be usable at the size the field is given.
- **Never show information needed to complete the field only on hover**, including the limit and the rules for the answer.

## Styling set by tokens

**Never set or override the textarea's styling.** The theme sets every visual property of the textarea, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the textarea's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. See `recursica-skill-design-router`.

The textarea component connects the label to the input and handles the keys inside the field. Do not set or override the label connection or the key handling.

**Never style an unfocused textarea to look disabled.** An editable field must look editable when the field does not have focus.

## Related skills

- `recursica-skill-forms` — label placement and one placement per form, single-column layout, and the rule against custom spacing. The skill also covers when to validate, microcopy, save mode, and the rule against form controls inside a card.
- `recursica-skill-label` — the label component, the label-placement variant, and marking a field as required or optional.
- `recursica-skill-assistive-element` — the help text and error text below the field, and why the error message replaces the help text.
- `recursica-skill-design-system-conventions` — showing meaning in more than one way.

### Only if used on the same screen

- `recursica-skill-text-field` — the field for one line of text. The skill also covers the rule that sends a value too long for one line to a textarea.
- `recursica-skill-read-only-field` — the component for text the persona never edits where the text is shown.

## Open questions

- **Growing to fit the text.** The UI kit fixes the number of rows. The design-system website shows a vertical-resize variant with the options `auto` and `custom`. The UI kit and the website disagree. The user must answer two questions:

  - Does the field grow with the text?
  - Does the field have a handle the persona can drag?

  Do not rely on a resize variant without confirming with the user. Confirm with the user only when the theme has no resize variant.

- **Text longer than the fixed number of rows.** A source outside the UI kit describes a "default fixed height before content truncation". No source says whether the extra text scrolls or is cut off. Cutting off the text a persona typed would be a serious problem. Do not rely on either behavior without confirming with the user.
- **The character counter.** The design-system website shows a character counter. Nobody has settled where a count goes or what happens at the limit. `recursica-skill-assistive-element` has the same open question. Do not rely on a counter without confirming with the user. Confirm with the user only when the theme has no character counter.
- **A rich text editor.** Confirm with the user only when the theme has no rich text editor. Do not build a rich text editor out of a textarea.
- **A minimum length.** No rule says whether a minimum length is a limit the component supports, or only a validation message.

## Pre-flight checklist

- [ ] The expected answer is longer than one line, and a single-line field would be wrong. `impact: medium`
- [ ] No field with a label that promises prose (`Description`, `Notes`, `Comments`, `Justification`, `Reason`, `Summary`, `Details`) is built as a single-line text field. `impact: medium`
- [ ] The textarea has a visible label, and the label makes sense without the text around the field. `impact: high`
- [ ] Label placement is side by side, unless the form's container is too narrow. `impact: low`
- [ ] Label placement matches every other field in the same form. Each form has one placement at each breakpoint, with no mixing between fields or form sections. The textarea's label is stacked only when the whole form is stacked. `impact: medium`
- [ ] No required information is in the placeholder text. `impact: medium`
- [ ] The help text says what to include and any limit. On error, an error message that restates the rule replaces the help text. `impact: medium`
- [ ] The error state has a signal that is not color. `impact: high`
- [ ] Every character limit the field enforces is stated, and no text is quietly cut off or cleared. `impact: high`
- [ ] A screen reader announces the field as multi-line. Any clickable icon added to the field has an accessible name, and any decorative icon is hidden from screen readers. `impact: high`
- [ ] Tab leaves the field. Enter inserts a line break and does not submit the form. Escape does not clear the field. `impact: high`
- [ ] Text that overflows the field scrolls from the keyboard. The persona never needs to resize the field to finish the text. `impact: high`
- [ ] Focus never moves automatically, and no live count is announced on every keystroke. `impact: high`
- [ ] No styling is set or overridden on the textarea. No container or spacer is added to change the textarea's look. `impact: low`
- [ ] No number of rows and no height is set on the textarea. The textarea has no wrapper and no custom margins. `impact: low`
- [ ] Every variant, size, and state is one the theme's UI kit lists, and no variant or option is invented. `impact: low`
- [ ] Text that nobody can edit uses the read-only field, not a disabled textarea. `impact: medium`
- [ ] Open questions were asked about, not decided: growing to fit the text, text longer than the fixed number of rows, the character counter, a rich text editor, and a minimum length. `impact: medium`
