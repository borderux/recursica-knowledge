---
name: recursica-skill-time-picker
description: Rules for the Recursica time picker — when a time of day needs a time picker, a 12- or 24-hour clock as the persona's preference, seconds, time zones, a date and a time on one line, and clock popover accessibility. Use for time fields. Not for a date — see recursica-skill-date-picker. Formatting rules are in recursica-skill-dates-and-currency.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Time picker

A time picker is a form field that records a time of day, such as "Start time: 9:30 AM". Each time picker has a visible label. The persona types the time in the field, or picks the time, such as from a clock popover.

## When to use a time picker

- **Use a time picker when the persona must set a specific time of day.** Examples are a start time, an end time, a reminder or an appointment.
- **Use a time picker when the persona must state the hours and minutes exactly**, such as 9:35 AM. A time picker is not for choosing a time from a short list.
- **Use a time picker when the exact time matters to the task.** When any nearby time would do, the persona is not setting a specific time.

## When not to use a time picker

**Never adapt a time picker to fit one of the situations below.** Use the alternative in the right column.

| Situation                                                                                    | Use instead                                                                                                                 |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| The persona picks a rough or relative time, such as "in 30 minutes"                          | A number and a unit. "In 30 minutes" is an offset, not a time of day. Record the number and the unit.                       |
| The persona chooses from a few set times, such as 9 AM, 12 PM or 3 PM                        | A segmented control or a dropdown. See `recursica-skill-selection-controls`.                                                |
| The value is a length of time, such as how long a meeting lasts, not a time of day           | A number input for each unit. Write `3h 20m`, never `3:20`. See `recursica-skill-dates-and-currency`.                       |
| The value is a calendar date                                                                 | A date picker. See `recursica-skill-date-picker`.                                                                           |
| The task is a schedule that repeats or depends on conditions, such as "Every Monday at 3 PM" | A page, panel, modal, or other view built for scheduling. A schedule like "Every Monday at 3 PM" needs more than one field. |
| Nobody can ever edit the value in this place                                                 | A read-only field, which shows the label and the text with no input. See `recursica-skill-read-only-field`.                 |

**A date and a time together are one control on one line of the form.** For example, "Meeting starts" is one label for a date and a time.

- Put a date picker and the time picker on one line of the form. With a 12-hour clock, the AM/PM control goes on the same line.
- Give the line one label.
- Never build a separate component that combines a date and a time.

See `recursica-skill-forms`.

**Never use a disabled time picker to show a time.** A time that nobody can ever edit in this place needs no form control. For example, the time an order was placed needs no form control on the order's page.

## Variants

**Use only the time picker variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ.

- Get the list with the server's `component_api` tool.
- Before using a variant, look up the variant's name in code with the same tool. Use the name the code uses.
- Never invent a variant or an option.

The code can use a different name from the name in Figma and the UI kit (the token file, `recursica_ui-kit.json`, that says which variants and states each component has). A wrong name in code has no effect and shows no error.

The rules below describe each option by role, such as "the error state". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

**Label placement is a variant.** A field's label sits beside the field or above the field. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`. The label beside the field is the house default. The label above the field is the fallback when the form's container is too narrow for both side by side. The container's width decides, not the viewport's width. See `recursica-skill-forms`.

**Set label placement explicitly on every field.** The house rule puts the label beside the input. The code library under an adapter may put the label above the input by default, at every container width. Set the label beside the input on every field. Use the names the code uses for the variant and the option.

**Never build a focus state or a placeholder state.** Every Recursica field already shows the focus border and the placeholder text.

- **The time picker has an error state and a disabled state.** In the standard UI kit, the state variant is `states`, with the options `error` and `disabled`.
- **The clock format is not a variant.** The persona's preference sets a 12-hour clock, as in 2:30 PM, or a 24-hour clock, as in 14:30. The rules below say how.
- **When seconds must show, use the theme's seconds variant.** The seconds rule under "Rules" says when seconds show. If the theme has no seconds variant, never add one.
- **A time range with a required start and a required end is one control**, such as 9:00 AM to 5:00 PM. When the end time is optional, use two separate fields. If the theme has a range variant, use the range variant. Otherwise, confirm with the user before building a range control.
- **Show a read-only time with the read-only field component, never with a read-only state of the time picker.** A value nobody can edit does not belong in a form control. The read-only field has the same label-placement variant as the time picker, and no input.

## Rules

**Always give the time picker a visible label.** Name exactly what the field holds, as in "Start time", not "Time". A persona using a screen reader hears the label alone, without the context around the field. Use sentence case, with no colon at the end of the label.

**Label placement is one decision per form, not per field.** This field uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields like this one that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**Set a 12-hour or a 24-hour clock from the persona's preference.** For example, a US locale shows 2:30 PM, and a German locale shows 14:30.

- The persona's locale or an explicit setting for the persona decides the clock format.
- The clock format is not a design decision.
- Keep the clock format the same on every screen.

**Use the persona's locale and the persona's time zone, never the locale or time zone of the tenant** (the organization whose account the application runs under). For example, a persona in Chicago sees Chicago time, even when the tenant is in London.

**State the time zone clearly in each of three cases:**

- The time shown is not in the persona's time zone.
- The persona's time zone cannot be found.
- The persona has switched time zones.

**Do not convert a time to the persona's time zone when the place where the event happened matters.** For example, an event happened at 11:00 PM local time. Converted to the persona's time zone, the event shows 8:00 PM. The converted time leads the persona to the wrong conclusion.

- Show the time in the time zone where the event happened.
- Label the time zone.
- Give the persona a way to switch the time to the persona's own time zone.

See `recursica-skill-dates-and-currency`.

**Show seconds only when the values being compared are under a minute, across several objects.** Once one value shows seconds, every value in the compared group shows seconds.

**The persona must be able to type the time and to pick the time.**

- Never force the persona to type when picking would be faster.
- Never make picking the only way to enter a time. A persona who knows the time types the time and moves on.

**State the expected format in help text.** For example, the help text says whether the field expects `9:00 AM` or `09:00`. Without help text, the persona has to guess the format. The persona guesses from a mask that appears on focus, or from a field that expects `HH:MM` without saying so.

**On error, replace the help text with the error message.** Do not add the error message to the help text. Replacing the help text keeps the field the same height, so the form below the field does not shift.

**The error message must restate the rule.** For example, "Enter a time after 9:00 AM" is an error message. "Invalid time" is not an error message.

**Pair the error state with a signal that is not color**, either an icon or the error message. `recursica-skill-design-system-conventions` requires the second signal.

**A disabled time picker and a read-only field are different components, not two styles of one component.**

- **Disabled time picker.** A disabled time picker is still a field, and still looks clearly like an input. The persona cannot use the field yet. Use a disabled time picker when the persona can make the field usable by taking a different action first. For example, "End time" stays disabled until the persona sets "Start time".
- **Read-only field.** A read-only field is a different component. A read-only field shows a label and text, with no input. Use a read-only field when the persona viewing the field never edits the value in this place.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

**Follow the rules below for the three parts of a time picker that the application builds:**

- the clock trigger (the control that opens the clock popover)
- the AM/PM control
- the clock popover

A time picker most often fails accessibility at the three parts the application builds. The time picker component connects the label to the input and provides the focus ring.

### Screen readers

- **Set a real label in the time picker component**, such as "Start time". Never let placeholder text be the accessible name (the name a screen reader reads out for a control). A screen reader does not announce placeholder text as a label. Placeholder text also disappears when the persona types. A field with no label has no accessible name.
- **Name the clock icon when the icon is a control**, as in "Choose time". Hide a decorative clock icon from screen readers. A screen reader announces an unlabeled clickable icon without saying what the icon does.
- **State the expected format in the help text.** The help text must say whether the field expects `9:00 AM` or `09:00`, and whether the field accepts seconds. A persona using a screen reader gets nothing from a visual mask.
- **State the time zone in text**, such as "9:00 AM PT", not by position or color. A persona cannot learn a time zone that the screen only implies. Without a time zone label, a converted time or a non-local time shows the persona the wrong time. The persona sees no sign that the time is wrong.
- **Name the unit in the help text when the unit is not obvious.** For example, name the unit when the field takes a 24-hour time in a 12-hour locale.
- **The error message is the text a screen reader announces.** The error message replaces the help text, and becomes the only text the screen reader reads. The error message must state the rule, including the format.

### Keyboard and non-mouse navigation

- **Never remove the field from the tab order.** Never make reaching the field depend on a pointer, such as a mouse.
- **Every control inside the field is a separate tab stop** (a place the Tab key lands), such as the clock trigger and an AM/PM control. Each control works with Enter or Space. Never build a control inside the field that responds only to clicks.
- **Typing must always work.** The popover is never the only way to enter a value. A persona using a keyboard must be able to type the time and move on, without opening the popover.
- **The popover must be fully usable by keyboard.**
  - The popover opens from the keyboard.
  - The arrow keys move between values, and Enter selects a value.
  - Escape closes the popover and returns focus to the field the popover opened from.
  - Never leave focus in a closed popover, and never drop focus to the top of the page.
- **Never move focus ahead automatically between the parts of a time.** For example, never jump from hour to minute to AM/PM as the persona types. An automatic jump puts a persona using a keyboard or a screen reader in an unchosen part of the time. An automatic jump also moves focus away from a persona fixing a typo.
- **Do not move focus for the persona** when a value looks complete. For example, typing "9:30" does not move focus to the next field. When the popover closes, do not move focus into a different field.
- **Keep every part the persona needs to complete the field visible without hover.** The parts include the format, the time zone and the clock trigger.

## Styling set by tokens

**Never set or override the time picker's styling.** The theme sets every visual property of the time picker, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the time picker's look. If the theme does not give a look the design needs, report the missing look as a design-system gap. See `recursica-skill-design-router`.

The time picker's width is fixed.

**Do not set or override the time picker's built-in behavior.** The built-in behavior covers the link between the label and the input, and what each key does inside the field. The time picker component sets both.

**Never style a time picker without focus to look disabled.** An editable field must look editable at rest.

## Related skills

- `recursica-skill-dates-and-currency` — the date and time format rules:
  - 12-hour versus 24-hour clocks
  - time zones
  - when not to convert a time to the persona's time zone
  - seconds
  - the format of a duration
  - the rule that focus decides the format
- `recursica-skill-forms` — the form rules:
  - label placement, and one placement per form
  - the exception for a control made of several inputs, which puts a date and a time on one line
  - validation timing
  - save mode
- `recursica-skill-label` — the label component, the label-placement variant, and the rule of one label for a control made of several inputs.
- `recursica-skill-assistive-element` — the help text and error text below the field, and why the error text replaces the help text.
- `recursica-skill-selection-controls` — when a list of preset times replaces free entry, and a disabled control versus a read-only field.
- `recursica-skill-design-system-conventions` — showing meaning in more than one way, such as color and an icon.

### Only if used on the same screen

- `recursica-skill-date-picker` — the date input on a line that holds a date and a time.

## Open questions

- **The AM/PM control.** Only the design-system website shows an AM or PM selector inside the field, hidden when the clock is 24-hour. The AM/PM selector might be part of the time picker, or a separate select on the same line. No source states which design is correct. Do not rely on the AM/PM selector without confirming with the user.
- **What the popover contains.** Only the design-system website shows a "dial or input picker" that a dropdown indicator opens. No source states the step between times in the popover. The step might be every minute, every five minutes, or every fifteen minutes. Do not rely on any popover content without confirming with the user.
- **Whether a time has a masked format while the field has focus**, as a date does. The rule in `recursica-skill-dates-and-currency` that focus decides the format gives only a date example.
- **Seconds.** Whether the field can accept seconds at all is unknown. Confirm with the user only when the theme has no seconds variant.
- **Time ranges.** How a start time and an end time are checked against each other is not stated. For example, no source says whether an end time may come before the start time. Confirm with the user only when the theme has no range variant.
- **The UI kit defines a disabled state, but the design-system website does not show one.** Treat the list of states that the knowledge MCP server gives for the theme as the authority. Flag the missing disabled state on the website.

## Pre-flight checklist

- [ ] The value is a time of day, not an offset, a duration, or one of a few set times. `impact: medium`
- [ ] Every time picker has a visible label that makes sense without the context around the field. A date and a time on one line are one control with one label. `impact: high`
- [ ] Label placement is side by side, unless the container is too narrow. `impact: low`
- [ ] Label placement matches every other field in the same form. Each form has one placement at each breakpoint, with no mixing between fields or form sections. `impact: medium`
- [ ] A 12-hour or 24-hour clock follows the persona's preference, and stays the same on every screen. `impact: medium`
- [ ] The time is in the persona's time zone, or the time zone is stated. `impact: high`
- [ ] A time from an event in a different place is shown in that place's time zone. The time zone is labeled, and the persona can convert the time. `impact: high`
- [ ] Seconds appear only when values under a minute are compared across several objects. Then every value in the compared group shows seconds. `impact: medium`
- [ ] Both typing and picking work, and neither one is the only way. `impact: medium`
- [ ] The expected format is stated in help text. `impact: medium`
- [ ] Help text and error text are set through the time picker component. The error message replaces the help text and restates the rule. `impact: medium`
- [ ] The error state has a signal that is not color. `impact: high`
- [ ] Every control inside the field has an accessible name, is a separate tab stop, and works with Enter or Space. The controls include the clock trigger and the AM/PM control. Decorative icons are hidden from screen readers. `impact: high`
- [ ] The popover opens from the keyboard, and the arrow keys move between values. Escape closes the popover and returns focus to the field. `impact: high`
- [ ] Focus never jumps ahead automatically between hour, minute, and AM/PM, and is never moved for the persona. `impact: medium`
- [ ] Every variant and state is one the knowledge MCP server lists for the theme. `impact: low`
- [ ] No size variant, seconds variant, or range variant is added unless the server lists one for the theme. `impact: low`
- [ ] No warning state or inline clock is added unless the server lists one for the theme. `impact: low`
- [ ] No styling is set or overridden on the time picker. No container or spacer is added to change the time picker's look. `impact: low`
- [ ] Every field without focus looks editable, not disabled. `impact: medium`
- [ ] Times that cannot be edited use the read-only field, not a disabled time picker. `impact: medium`
- [ ] Open questions were asked about, not decided: the AM/PM control, what the popover contains, a masked format while the field has focus, seconds, time ranges, and the disabled state missing from the design-system website. `impact: medium`
