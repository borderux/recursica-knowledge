---
name: recursica-skill-file-input
description: Rules for the Recursica file input, the compact choose-a-file field — when a file input fits and when the larger upload area fits instead, stating accepted types and size limits up front, and keyboard access. Use for a file or attachment field in a form. Not for a drop area with a file list — see recursica-skill-file-upload.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# File input

A file input is a single-line field where the persona picks a file from the persona's device. A file input looks and behaves like a text field. For example, an "Attachment" field on a support ticket is a file input.

> **The file input is not built yet.** Both Recursica component libraries ship the file input as a stub (an empty placeholder) that shows a placeholder. Neither component library applies any of the 40 `file-input` variables that the UI kit (the token file, `recursica_ui-kit.json`, that says which variants and states each component has) exports. A screen built on the file input today shows a placeholder, with no error.
>
> Until the file input is built:
>
> - Use the browser's own file picker, a native `<input type="file">`, as the code's version. Give the picker a label and help text, as `recursica-skill-label` and `recursica-skill-assistive-element` say.
> - Report the missing file input, following the steps under "Missing components" in `recursica-skill-design-router`.
> - Never build a styled stand-in for the file input from other components.
>
> The rules below describe the file input as intended. The rules are correct about what the UI kit defines.

## When to use a file input

- **The file is one field among many.** Examples are an attachment on a support ticket, a document on a submission, and an avatar on a profile. The file is one detail of the ticket, the submission or the profile, not the purpose of the screen.
- **The form is dense**, and a large drop area would take up too much of the form.
- **The persona adds one file or a few files.** The persona does not need a list to manage the files.

## When not to use a file input

| Situation                                                          | Use instead                                                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| The persona adds several files and manages the files in a list     | A file upload. See `recursica-skill-file-upload`.                                                     |
| Uploading is the purpose of the screen or the section              | A file upload, whose larger drop area has the right visual weight. See `recursica-skill-file-upload`. |
| The file comes from Google Drive, Dropbox, or OneDrive             | The file picker of that service. A file input reads files from the persona's device only.             |
| The persona manages folders, renames files, or moves files         | A table of the stored files. See `recursica-skill-tables`.                                            |
| The persona types a path or a URL                                  | A text field. See `recursica-skill-text-field`.                                                       |
| An attached file is shown, and the persona cannot replace the file | A read-only field. See `recursica-skill-read-only-field`.                                             |

**Do not use a file input to manage many files.** A file input picks a file. A file input is not a file manager. Do not use a file input when the persona needs to do any of the following:

- See upload progress.
- Retry a file.
- Reorganize files.

## Variants

**Use only the file input variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Never invent a variant or an option.

**Get the list with the server's `component_api` tool.** Use the names the code uses.

The rules below describe each option by role, such as "the error state". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **A file input has an error state and a disabled state.** In the standard UI kit, the state variant is `states`, with the two options `error` and `disabled`.
- **A file input is a single-line form field and looks like a text field.**
- **A file input shows one icon.** The icon tells the persona that the field takes a file.
- **If the theme has a progress, success, or error state for each file, use that state for upload feedback.** Upload feedback is what the persona sees about an upload, such as the upload's progress or result. Otherwise, see "Upload feedback" in the open questions.
- **If the theme has a drop-zone variant, use the drop-zone variant.** A drop zone is an area where the persona drags and drops a file. Otherwise, see "A drop target on the file input" in the open questions.
- **If the theme has a variant for more than one file, use that variant.** Otherwise, see "More than one file in one field" in the open questions.
- **If the theme has a file chip, a dismiss control, or a clear control, use that chip or control.** Otherwise, see "The file chip and the clear icon" in the open questions.

**Never build a focus state or a placeholder state.** Every Recursica field already shows the focus border and the placeholder text.

**Label placement is a variant.** A field's label sits beside the field or above the field. In the standard UI kit, the variant is `layouts`, with the options `side-by-side` and `stacked`. The label beside the field is the house default. The label above the field is the fallback when the form's container is too narrow for both side by side. The container's width decides, not the viewport's width. See `recursica-skill-forms`.

## Rules

**Label placement is one decision per form, not per field.** This field uses the same label placement as every other field in the form. Apply the container-width test once, to the whole form. The result sets the placement of every field in the form. Short fields that would fit side by side follow the result too. A form may change placement at a breakpoint. A form never mixes placements at one breakpoint. A form section never gets a separate placement. `recursica-skill-forms` sets this rule.

**State both the accepted file types and the size limit in help text, before the persona picks a file.** For example, the help text under the field reads "PDF or PNG, up to 10 MB". Stating the file types and the size limit first lets the persona pick a file the field accepts. `recursica-skill-assistive-element` sets the rules for help text.

**Also limit the file picker to the accepted file types.** The help text tells the persona which file types the field accepts. The limit makes the file picker offer only the accepted file types, such as PDF and PNG. Use both the help text and the limit on the file picker, never only one.

**Choosing a file does not start an upload.** Choosing a file saves nothing, so the form's save mode does not apply to choosing a file. The save mode says when a form saves. A form saves each field on change, or saves every field together on submit.

- The upload starts when the persona clearly asks for the upload, never as a side effect of choosing a file.
- When the form saves every field together, the upload finishes before the form submits.

This upload rule is settled. This upload rule does not conflict with the rule in `recursica-skill-forms` that a form uses one save mode.

**Show the file the persona picked.** The name of the picked file is the field's value. For example, after the persona picks `quarterly-report.pdf`, the field shows `quarterly-report.pdf`. A field that looks empty after the persona picks a file looks as if the pick failed.

**Never put a field rule in the placeholder.** For example, "PDF or PNG, up to 10 MB" goes in the help text, not the placeholder. The placeholder disappears as soon as the field has a value. Choose the placeholder by what the field does and the kind of data the field takes. Show a format example only when the value must follow that format, such as "name@acme.com". Otherwise, a generic hint, such as "Search", is fine.

**On error, replace the help text with the error message.** Do not show the error message in addition to the help text. Replacing the help text keeps the field the same height, so the fields below the file input stay in place.

**The error message must restate the rule the file broke**, as in "Choose a file under 10 MB", not "Invalid file".

**Pair the error state with a signal that is not color.** `recursica-skill-design-system-conventions` sets this rule.

**Truncate a long file name. Do not let the field grow to fit the file name.** A file input is one line high. A file name that ends in an ellipsis (…) is better than a field that grows and moves nearby content. Assistive technology must still get the full file name.

**Never use a disabled file input to show an attached file.** A screen where the persona can never replace the attached file needs no form control for the file.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

The app must add every behavior in the two lists below. A file input is a form field and follows the same rules as every other form field. Most failures come from a control that works only with a mouse or another pointer.

### Screen readers

- **Give the file input a real label, such as "Attachment".** The field's icon does not name the field. A placeholder is not a label. A field with no label has no accessible name (the name a screen reader reads out for a control).
- **The accepted file types and the size limit must be in text linked to the field in code.** Put the accepted file types and the size limit in the file input's help text.
  - Do not show the accepted file types and the size limit in separate text beside the field.
  - Do not show the accepted file types and the size limit only in an error message. The error message for a rejected file appears only after the persona picks the file.
- **A screen reader must announce the name of the picked file as the field's value.** When the visible file name is truncated, the full file name must still be available.
- **Give any clear or remove control an accessible name that includes the file name**, as in "Remove quarterly-report.pdf", not "Clear".
- **The app must announce a removed file.** The app must also announce a rejected file and the reason the field rejected the file.
- **The field's icon is decorative and must be silent.** The icon is only a visual signal. The label and the help text say what the field takes.
- **Never show that a file is attached by the field's look alone.** A screen reader must be able to read the field's value, and the value must also be visible on screen.

### Keyboard and non-mouse navigation

- **Use a native file input (an `<input type="file">` element), which the Tab key reaches and Enter or Space activates.** Never use a `div` with a click handler that opens a hidden input. Only a native file input supports Enter, Space and the right screen reader announcement without extra code.
- **A drop zone must never be the only way to add a file.** When the file input supports drag and drop, drag and drop is an extra way to add a file. Drag and drop never replaces the file input, which the keyboard can reach.
- **Each clear or remove control is a separate tab stop** (a place the Tab key lands), in the order the controls appear on screen. Each clear or remove control works with Enter or Space.
- **When the persona removes a file, move focus on purpose, back to the file input.** Focus must not jump to the top of the page.
- **Do not move focus for the persona, except after the persona removes a file.** When the persona returns from the operating system's file dialog, focus stays on the file input.
- **Never show content the persona needs only on hover.** The size limit, the accepted file types, and the remove control must all show without hover.

## Styling set by tokens

**Never set or override the file input's styling.** The theme sets every visual property of the file input, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the file input's look. If the theme does not give a look the design needs, report the missing look as a design-system gap. See `recursica-skill-design-router`.

Do not change the space between the label and the file input. Do not change the space between the file input and the next item in the form.

**Never style an unfocused file input so that the field looks disabled.** An editable field must look editable when the persona is not using the field.

## Related skills

- `recursica-skill-label` — the label text, the label placement, and the required or optional marker.
- `recursica-skill-assistive-element` — the help text that states the accepted file types and the size limit, and the error message.
- `recursica-skill-forms` — the form rules a file input follows:
  - single-column layout
  - one label placement per form
  - the container width that switches label placement
  - when validation runs
  - the form's save mode
  - the rule against form controls in a card
- `recursica-skill-design-system-conventions` — the conventions a file input follows:
  - never giving meaning through only one signal
  - a second way to do any action that needs a drag or a long press

### Only if used on the same screen

- `recursica-skill-file-upload` — the larger drop area with a list of uploaded files, and when the larger drop area replaces the file input.

## Open questions

- **Upload feedback.** The persona needs feedback on an upload. Do not invent a spinner, a progress bar, or a checkmark. Confirm with the user only when the theme has no progress, no success, or no error state for each file.
- **More than one file in one field.** Only the design-system website shows a "multiple files" content option. Whether a file input may hold more than one file, and how the file input then looks, is not settled. Do not rely on the "multiple files" option without confirming with the user. Confirm with the user only when the theme has no variant for more than one file.
- **The file chip and the clear icon.** Only the design-system website shows each file as a chip the persona can dismiss. Only the design-system website shows the optional icon that clears every file. Do not rely on the chip or the clear icon without confirming with the user. Confirm with the user only when the theme has no file chip, no dismiss control, or no clear control.
- **Retrying after the field rejects a file or an upload fails.** No rule says whether the persona can retry in the same field. No rule says what the field shows while a retry waits.
- **A drop target on the file input.** If the design needs drag and drop, confirm with the user. Confirm with the user only when the theme has no drop-zone variant.
- **Truncating file names.** No rule says how much of a long file name to show. No rule says from which end to truncate the file name.

## Pre-flight checklist

- [ ] The file is one field among many, so a separate upload area does not fit. `impact: medium`
- [ ] The file input has a real, visible label. The label placement matches every other field in the same form, with one placement per form, as `recursica-skill-forms` requires. `impact: high`
- [ ] The help text states the accepted file types and the size limit before the persona picks a file. The file picker offers only the accepted file types. `impact: medium`
- [ ] The placeholder holds no field rule. `impact: medium`
- [ ] The name of the picked file shows as the field's value. The full file name is available even when the visible name is truncated. `impact: high`
- [ ] On error, an error message that restates the broken rule replaces the help text. `impact: high`
- [ ] The error state has a signal that is not color. `impact: high`
- [ ] The control is a native file input (an `<input type="file">` element), in the tab order, and Enter or Space activates the control. `impact: high`
- [ ] A drop zone is never the only way to add a file. Any drag and drop is an extra way to add a file. `impact: high`
- [ ] Each clear or remove control is a tab stop, with an accessible name that includes the file name. `impact: high`
- [ ] Removed files and rejected files are announced. After a removal, focus is moved on purpose. `impact: high`
- [ ] The field's icon is silent. The required state follows `recursica-skill-label`. `impact: medium`
- [ ] Choosing a file does not start an upload. The upload starts when the persona clearly asks for the upload. When the form saves every field together, the upload finishes before the form submits. `impact: high`
- [ ] Every variant, size, and state is one the theme's UI kit lists, and no variant or option is invented. `impact: low`
- [ ] No styling is set or overridden on the file input. `impact: low`
- [ ] No container or spacer is added to change the file input's look. `impact: low`
- [ ] Every file input without focus looks editable, not disabled. `impact: medium`
- [ ] Open questions were asked about, not decided: progress, success, more than one file, chips, and retrying. `impact: medium`
