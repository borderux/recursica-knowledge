---
name: recursica-skill-text-field
description: Rules for the Recursica text field — when free text is right, states and label placement, labels, placeholders, and help text, error copy, prefixes and suffixes, and disabled versus read-only. Use for any single-line text input. Not for multi-line text — see recursica-skill-textarea; not for quantities — see recursica-skill-number-input.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# Text field

A text field holds one line of text that the persona types freely.

## When to use a text field

- **The value is unpredictable**, such as a name, an address, a description or a reference. No fixed list of options could cover every value.
- **Typing is faster than choosing.** The persona knows the value well. The persona types the value faster than picking the value from a list or another control.
- **The text is short and fits on one line.**

## When not to use a text field

Use the component in the right column. Do not change a text field to fit the situation.

| Situation                                                                 | Use instead                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| The value comes from a known list of options, such as a country           | A dropdown, a radio group, or an autocomplete. See `recursica-skill-selection-controls`. |
| The answer is yes or no                                                   | A switch or a checkbox                                                                   |
| The text runs to several lines, such as a comment                         | `recursica-skill-textarea`                                                               |
| The persona types a quantity: a count, an amount, a rate or a measurement | `recursica-skill-number-input`. Free-form text is wrong for a value used in calculations |
| The persona viewing the field can never edit the value                    | A read-only field, a separate component that shows text with no input                    |

**Never use a disabled text field to show a value.** A value that nobody can ever edit where the value is shown does not belong in a form control. An order's creation date is one example.

## Variants

**Use only the text field variants, options and states that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. The code can use a different name from the name in Figma and the UI kit. A wrong name in code has no effect and shows no error. Never invent a variant or an option.

The rules below describe each option by role, such as "the label beside the field". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **A text field has an error state and a disabled state.** The standard UI kit calls the two states `error` and `disabled`.
- **Read-only is a separate component, the read-only field.** The standard UI kit calls the read-only field `read-only-field`. A read-only field has the same label-placement variant as a text field, and shows text instead of an input.

**Label placement is a variant.** A field's label sits beside the field or above the field. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`. The label beside the field is the house default. The label above the field is the fallback when the form's container is too narrow for both side by side. The container's width decides, not the viewport's width. See `recursica-skill-forms`.

**Set label placement explicitly on every field.** The house rule puts the label beside the input. The code library under an adapter may put the label above the input by default, at every container width. Set the label beside the input on every field. Use the names the code uses for the variant and the option.

**Never build a focus state or a placeholder state.** Every Recursica field already shows the focus border and the placeholder text.

## Rules

**Always give the text field a visible label.**

- Name exactly what the field holds, such as "Billing email". A persona using a screen reader hears the label without the context around the field.
- Write the label in sentence case, with no colon at the end.
- Keep the label short enough to fit on one line.

**Never put required information in the placeholder.** The placeholder disappears when the persona types the first character. Choose the placeholder by what the field does and the kind of data the field takes. Show a format example only when the value must follow that format, such as "name@acme.com". Otherwise, a generic hint, such as "Search", is fine.

**Put the rule for the field's value in the assistive text** (the help text below the field). The persona then reads the rule before typing a value that breaks the rule. The rule can be one of the following:

- A format, such as "Format: AB-1234".
- A character requirement, such as "Use letters and numbers only".
- A minimum, such as "Use 8 or more characters".

**Label placement is one decision per form, not per field.** This field uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**On error, replace the assistive text with the error message.** Do not add the error message to the assistive text. Replacing the assistive text keeps the field the same height, so the form below the field does not move. The error message must restate the rule that the value broke, such as "Use 8 or more characters". "Invalid input" is not an error message.

**Show the error state with an icon or the message text, as well as color.** `recursica-skill-design-system-conventions` requires more than color to show an error.

**Put a prefix or a suffix inside the field, never as part of the value.** A prefix or a suffix is text fixed to the start or the end of the field. For example, an email domain such as "@acme.com" goes after the value.

**Name a unit or a currency in the label by default, as in "Weight (kg)".** Use a prefix or a suffix for a unit or a currency only when the user asks for one.

- A currency symbol, such as "$", goes before an amount.
- A unit, such as "kg", goes after the value.

**A disabled text field and a read-only field are different components, not two styles of one component.**

- **A disabled text field** still looks like an input, but the persona cannot use the field at the moment. Use a disabled text field when the persona can make the field usable by first taking another action. For example, a "Company name" field stays disabled until the persona checks "Buying for a company". A disabled field cannot be edited, but a disabled field is not a read-only field.
- **A read-only field** is a separate component. A read-only field shows a label and text, with no input. Use a read-only field when the persona viewing the field never edits the value where the value is shown. For example, an order number on the order's detail page uses a read-only field.

**When values are often longer than the field, use a textarea or a detail view instead.** A value longer than the field scrolls sideways, past the right edge of the field. The persona cannot read a long value in full.

**Some values, such as a date, change format when the field has focus.** Without focus, a date shows in a readable format, such as "Oct 13, 2026". With focus, the date switches to a masked number format (a pattern that guides what the persona types), such as "MM/DD/YYYY". See `recursica-skill-dates-and-currency`.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

The app must add the behavior in the two lists below. Apps most often miss the behavior in the two lists. The text field connects the label to the input and shows the focus ring. The text field also responds to keys pressed inside the field.

### Screen readers

- **Give the text field a real label, not only placeholder text.** Never let the placeholder text be the accessible name (the name a screen reader reads out for a control). A screen reader does not announce placeholder text as a label, and the placeholder text disappears when the persona types. A field with no label has no accessible name.
- **The error message must be the text a screen reader announces.** The error message replaces the assistive text, and a screen reader reads only the error message. The error message must state the rule, not "Invalid input".
- **Give every clickable icon inside the field an accessible name.** Clickable icons include the icon that clears the field and the icon that opens a calendar. Hide every decorative icon from screen readers. A screen reader then never announces a decorative icon as an unlabeled graphic.
- **When a prefix or a suffix changes the value's meaning, state the meaning in the label or assistive text.** A currency symbol or a unit changes the value's meaning. For example, label a field with a "$" prefix "Price in US dollars". A screen reader may not announce a visual prefix or suffix with the value.
- **When a value's format changes on focus**, state the expected format in the assistive text, such as "Format: MM/DD/YYYY". The masked format is visual only, and a screen reader does not announce the masked format.

### Keyboard and non-mouse navigation

- **Never remove the field from the tab order.** Never make a pointer the only way to reach the field.
- **Make the tab order follow the visual order.** The single-column form rule in `recursica-skill-forms` keeps the two orders the same. Change the on-screen order and the DOM order (the order in the page's code) together.
- **Make every control inside the field a separate tab stop** (a place the Tab key lands). Make every control inside the field respond to Enter or Space as well as to clicks.
- **Do not move focus for the persona.** A persona using a keyboard or a screen reader can be partway through typing. A jump in focus then sends the persona's next keystrokes into a different field.
  - Do not move focus to the next field when a value looks complete, such as a full phone number.
  - Do not move focus on a keystroke.

## Styling set by tokens

**Never set or override the text field's styling.** The theme sets every visual property of the text field, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the text field's look. If the theme lacks a look the design needs, report the missing look as a gap in the design system. See `recursica-skill-design-router`.

Every single-line field has the same fixed height.

Never set or override how the label connects to the input or how keys work inside the field. The text field sets both behaviors.

**Never style an unfocused field to look disabled.** An editable field must look editable when the field does not have focus.

## Related skills

- `recursica-skill-forms` — the form rules for fields:
  - label placement and alignment
  - one placement per form
  - single-column layout
  - required versus optional marking
  - validation timing
  - error presentation
  - save mode
  - the rule that no form control goes inside a card
- `recursica-skill-selection-controls` — when a control with fixed options replaces free-form entry, and disabled versus read-only.
- `recursica-skill-dates-and-currency` — date, time, currency, and numeric formatting inside the field.
- `recursica-skill-design-system-conventions` — never show meaning in only one way.
- `recursica-skill-label` — the label rules:
  - label copy that names the object and makes sense without the context around the field
  - the required and optional markers
- `recursica-skill-assistive-element` — the text below the field:
  - the help text and error text below the field
  - why the error message replaces the help text instead of joining the help text

## Open questions

- **Character or word counters.** No rule says whether the text field supports a character or word counter. No rule says what happens when the persona reaches the character or word limit. Confirm with the user only when the theme has no counter option.
- **A clear or reset control inside the field.** No rule says whether the text field has a control that clears or resets the value. Confirm with the user only when the theme has no clear or reset option.
- **Password fields.** `recursica-skill-forms` allows a toggle that shows the password. No rule says whether a password variant of the text field exists. Confirm with the user only when the theme has no password variant.

## Pre-flight checklist

- [ ] The value cannot come from a fixed list of options. `impact: medium`
- [ ] The text field has a visible label, and the label makes sense without the context around the field. `impact: high`
- [ ] Label placement is side by side, unless the form's container is too narrow. `impact: low`
- [ ] Label placement is set explicitly to the side-by-side option, unless the form's container is too narrow. A field with no label placement set shows the label above the field, not the house default. The setting uses the name the code uses, looked up with `component_api`. `impact: low`
- [ ] Label placement matches every other field in the same form. Each form has one placement at each breakpoint, with no mixing between fields or form sections. `impact: medium`
- [ ] The placeholder text holds no required information. `impact: medium`
- [ ] The assistive text states the field's rule. On error, an error message that restates the rule replaces the assistive text. `impact: medium`
- [ ] The error state shows an icon or the message text, as well as color. `impact: high`
- [ ] Every clickable icon inside the field has an accessible name, and every decorative icon is hidden from screen readers. `impact: high`
- [ ] Every label placement, state and size is one the theme's UI kit lists, and no variant or option is invented. No size is set unless the theme's UI kit lists a size variant. `impact: low`
- [ ] No styling is set or overridden on the text field. `impact: low`
- [ ] No container or spacer is added to change the text field's look. `impact: low`
- [ ] Every unfocused field looks editable. `impact: medium`
- [ ] A value nobody can edit uses the read-only field. `impact: medium`
- [ ] Multi-line text uses a textarea, and a quantity uses a number input. `impact: medium`
- [ ] Open questions were asked about, not decided: character or word counters, a clear or reset control inside the field, and password fields. `impact: medium`
