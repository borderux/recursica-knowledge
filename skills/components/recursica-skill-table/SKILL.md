---
name: recursica-skill-table
description: Rules for the Recursica table component — the table, cell, header, and footer, sorting, cell text and width, currency cells, density, empty cells, footer totals, and data-table accessibility including row selection. Use for tables and data grids. For column, width, and pagination rules, use recursica-skill-tables.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Table

A table shows many records of one type, such as the orders on an Orders page. The persona compares the values in one column across the records.

> **On one adapter (the Recursica component library for one framework, such as Mantine or Angular Material), a table shows no spacing, type or color from the design system, and no error appears.** The UI kit (the token file, `recursica_ui-kit.json`, that says which variants and states each component has) has 101 tokens for the table. The 101 tokens cover the table frame, the header row, the body cells and the footer row. One adapter applies none of the 101 tokens. Another adapter applies all 101 tokens. Every rule below matches the UI kit.

## When to use a table

- **Use a table when the items are many, have no fixed end, or keep growing.** A table is the default for repeating records, with no exception.
- **Use a table when the content is only data**: text, numbers, dates, currency, or status.
- **Use a table when the persona compares values across records**, such as the totals of many orders. A table column lets the persona compare values. Cards do not let the persona compare values.
- **Use a table when sorting, filtering, or selecting table rows is part of the persona's task.**

## When not to use a table

| Situation                                                                 | Use instead                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A small set of items that passes the five tests in `recursica-skill-card` | `recursica-skill-card`                                        |
| The properties of one object, such as one order                           | A detail view or a form                                       |
| A list of names of one kind, with no other values for each name           | A list                                                        |
| The data has a parent-child hierarchy, such as folders inside folders     | `recursica-skill-tree`                                        |
| Laying out a page                                                         | A layout. A table is for data, never for positioning content. |

**When a table is too wide for the screen, change the table's structure instead of adding scrolling.** Use any of the following changes:

- Show fewer columns.
- Add a drill-down.
- Stack the text in the cells.

Use horizontal scrolling only as a last resort. `recursica-skill-tables` owns this rule.

## Variants

**Use only the table variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

The rules below describe each part and option by role, such as "the header row". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **A table has four parts:** the table frame, the header row, the body cells, and the footer row. In the standard UI kit, the four parts are `table`, `table-header`, `table-cell`, and `table-footer`.
- **The table frame** is the outer frame around every table row.
- **The header row** is the top table row. The header row holds the column headers, such as "Date" and "Total".
- **A body cell** holds one value of one record, such as the total of one order.
- **The footer row** is the bottom table row. The footer row holds the totals.
- **In the standard UI kit, the header row, the body cells, and the footer row each have a disabled state.** The meaning of the disabled state is an open question.
- **The header row includes the sort indicator, the sorted text style, and the unsorted text style.** Do not add a separate sort indicator or a separate sort text style.
- **Body cells and the footer row have a currency text style, separate from the normal text style.** Use the `currency-style` token for currency. Follow `recursica-skill-dates-and-currency` for alignment and precision.
- **If the theme has a density variant, such as compact, comfortable, or spacious, use the theme's density variant.** Never invent a density variant. `recursica-skill-tables` sets this rule.
- **If the theme has a selected-row state, a row hover state, or an expanded-row state, use the theme's state.** Never invent a selected-row state, a row hover state, or an expanded-row state. See "Open questions".

## Rules

**Show `NA` in a cell with a null value. Never leave the cell empty, and never show `0`.** For example, a product with no rating yet shows `NA` in the Rating column. An empty cell looks like a forgotten value, and a zero looks like a real value.

- `recursica-skill-tables` owns this rule. Read `recursica-skill-tables` for the full rule, including the text, the italics, and the neutral-500 color.
- The table skill repeats the rule only because the rule affects accessibility.
- If `recursica-skill-tables` differs from this paragraph, follow `recursica-skill-tables`.

**Give every table a default sort, and always show the sort indicator on the sorted column.** For example, an Orders table opens sorted by date, and the Date column header shows the sort indicator.

- Show the sort indicator even when the persona cannot change the sort.
- The header row has the sorted text style and the sort icon. Show the sorted text style and the sort icon together on the same column.

If the persona cannot see the order of the table rows, the persona has to guess the order. `recursica-skill-tables` owns this rule.

**Clicking a column header reverses the sort direction.** For example, clicking the sorted Date header switches the table rows from newest first to oldest first. The persona sorts by more than one column from a recognizable control. An example is an item in the column header's menu. A long-press may be a shortcut, never the only way in. `recursica-skill-tables` sets this rule.

**Right-align currency, show two decimal places on every value, and show the currency symbol in the column header.** For example, the column header reads `Debits (USD $)`, and each cell shows a plain amount, such as `250.00`.

- `recursica-skill-dates-and-currency` owns this currency format, including the fixed precision of two decimals.
- `recursica-skill-tables` owns column alignment by data type.
- Read `recursica-skill-dates-and-currency` and `recursica-skill-tables` rather than this summary. If those two skills differ from this summary, follow those two skills.
- This skill adds only the token for the currency format: the `currency-style` token on body cells and the footer row.

**MUST NOT wrap a cell's value in a text component.** Put the value in the cell directly. A body cell sets the text style of the cell's value. A text component has a different text style. A text component inside a cell replaces the table's text style with the text component's style. The rule under "Styling set by tokens" forbids replacing the table's text style.

**A text component around a cell's value is by far the most common cause of wrong type in a table.** In code, the text component looks like careful markup, not like an override. On screen, the column with the text component shows a different typeface from every other column in the table. For example, the column shows the brand's secondary typeface where the UI kit sets the primary typeface. The difference is visible on screen and invisible in a code diff.

**Check the type by comparing the columns on screen, not by reading the code.** Every column of one table shows in one typeface, one size, and one weight. If one column differs, look for a component wrapped around the values in that column.

**If a cell needs a second, less prominent line, use the approved cell in `recursica-skill-tables` that stacks two values.** For example, a Status cell shows "Open" with the opening date on a second line. Only the second line gets a different style. The primary value keeps the cell's text style.

**Put totals in the footer row**, in the footer row's currency text style.

**Make a table row clickable only when no other element in the table row is clickable.** If a table row holds a link, a button, or a checkbox, the table row is not a click target. For example, a table row with a selection checkbox does not open the record when clicked.

**Give every editable cell the same cue that the cell is editable, in every table.** For example, the cell shows a form field. `recursica-skill-tables` sets when a cell may be editable.

**Do not put a card in a cell, and do not wrap the table in a card.**

**A table has at most three frozen columns** (columns that stay in place while the other columns scroll horizontally). `recursica-skill-tables` owns this rule.

**A loading table shows the loader by default, and never shows skeleton rows.** `recursica-skill-tables` owns this rule.

**Below the tablet breakpoint, show a table only when all of the table's columns fit the screen width.** Otherwise, leave the table off. `recursica-skill-responsive-layout` owns this rule.

**Do not use the body cell's `max-width` token to fix a column that is too wide.** Set a column's width by the column's data type, as `recursica-skill-tables` describes.

- The `max-width` token alone limits nothing. A maximum width on a table cell is only a suggestion to the browser's automatic table layout.
- The automatic table layout sizes each column from the column's content, and often goes past the maximum width. In one real table, a column with a 200px maximum width measured 257px.
- The browser applies a width set by data type, and largely ignores `max-width`.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, which every Recursica component follows.

**A persona who cannot see a data table can use the table only when the table is a real table.** In a grid of `div` elements, a persona using a screen reader cannot tell which column holds a value. A table's meaning is the link between each value and the value's column.

### Screen readers

- **The table must be a real table, with real header cells**, each header cell connected to the header cell's column. A cell's meaning is the cell's column header. Without the connection, a value such as `250.00` is a number with no name.
- **The table needs an accessible name** (the name a screen reader reads out for a control) that says what the table's records are, such as "Open orders". A page with three tables and no table names cannot be navigated.
- **The sort state must be announced on the column header.** The announcement says three facts:

  - which column is sorted
  - in which direction the column is sorted
  - that the column header is the control that changes the sort

  The sorted text style shows the sort state only to a persona who can see the table.

- **Each table row's selection checkbox needs a name that identifies the checkbox's table row**, such as "Select invoice 1043", not five identical "Select" controls. The select-all checkbox in the header row needs a separate name. The select-all checkbox's indeterminate state (the partly selected state, shown as a dash, when some but not all items are selected) must be available to assistive technology.
- **`NA` must be real text in the cell.** A screen reader announces an empty cell as nothing. The `NA` rule has an accessibility reason as well as a visual reason.
- **Every repeated row action must name the record or other item the action acts on**, such as "Delete invoice 1043". Otherwise, the table row must give the record or item to the action as context in code.
  - One way is to mark the cell that names the record as the row header.
  - Another way is to point the action's `aria-describedby` at the cell that names the record.
- **A fixed header must still be the table's header row.** The fixed header is not a separate visual element placed above a table with no header row.
- **Never let a cell's meaning depend on color or an icon alone.** A status cell needs text, such as "Overdue".
- **Announce the result of a sort, a filter, or a page change.** Announce how many table rows there are now, such as "24 orders", or announce that the order changed. If the table updates with no announcement, the persona believes nothing happened.

### Keyboard and non-mouse navigation

- **Every control in the table can be reached in visual order.** The table's controls include the header sort controls, row checkboxes, links, and row actions.
- **The control that opens multi-column sort must work by keyboard.** A keyboard cannot press and hold, so a long-press shortcut never stands alone.
- **A column-visibility gear must be a real control that a keyboard can reach.** A column-visibility gear is a gear icon that lets the persona show or hide columns. The gear is an unadvertised affordance, and an unadvertised affordance must still be accessible.
- **Reordering columns must work without dragging.**
- **A clickable table row must be a single, real control with an accessible name.** A click handler on a `tr` element does not make a clickable table row. If one control for the whole table row is awkward, make a link in one cell the click target. A link in one cell is usually the better choice, such as an invoice number that links to the invoice.
- **A persona using a keyboard must be able to start and leave inline editing.** Pressing Escape abandons the edit, and focus returns to the cell.
- **Reveal nothing on hover.** Row actions that appear on hover cannot be reached by keyboard or by touch. For example, an Edit button that appears only under the pointer cannot be reached by keyboard.
- **Avoid a horizontal scrolling area. Use a horizontal scrolling area only as a last resort.** `recursica-skill-tables` allows horizontal scrolling only when nothing else fits the table. Horizontal scrolling makes a table close to unusable for a persona using a keyboard. The persona can bring an off-screen column into view only by pressing Tab without seeing where focus lands.
- **Focus must be visible on every control in the table**, and never hidden on a focused table row or cell.

## Styling set by tokens

**Never set or override the table's styling.** The theme sets every visual property of the table, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the table's look. If the theme does not give the look the design needs, report the missing look as a design-system gap. See `recursica-skill-design-router`.

Never set or override the styling of the header row, the body cells or the footer row either. A text component wrapped around a cell's value is the most common override of the table's text style. See "Rules".

## Related skills

- `recursica-skill-tables` — the owning design-rules skill. The tables skill covers table versus cards, column widths and alignment, truncation versus wrapping, and cells with two values. The tables skill also covers pagination versus infinite scroll, fixed header and footer, and default sort. The tables skill also covers sorting by more than one column, column visibility, and frozen columns. The tables skill also covers clickable table rows, inline editing, and totals.
- `recursica-skill-dates-and-currency` — currency alignment and precision, date format, and the currency symbol in the column header.
- `recursica-skill-design-system-conventions` — one behavioral mode per application, and never showing meaning in only one way. The design-system-conventions skill also covers unadvertised affordances and the keyboard way to use an unadvertised affordance.
- `recursica-skill-live-regions` — announcing a row count or result count that changes when the table is filtered, sorted, or refreshed.
- `recursica-skill-filters` — narrowing the table: the filter bar, search, date ranges, noun labels, and showing which filters are applied.

### Only if used on the same screen

- `recursica-skill-card` — the boundary: when repeating records are cards instead of a table.
- `recursica-skill-pagination` — the footer control for paging.
- `recursica-skill-checkbox` — row selection and the select-all checkbox in the header row, including the indeterminate state.

## Open questions

- **How a selected table row looks.** The question applies only to a table with row selection. Confirm with the user only when the theme has no selected-row state.
- **Row hover.** A clickable table row needs a visible cue that the row can be clicked. Confirm with the user only when the theme has no row hover state.
- **Table rows that expand, and nested detail.** No rule covers an expanding table row or nested detail. Confirm the tokens for an expanding table row with the user only when the theme has no expanded-row state.
- **What the disabled state means on a cell, a header, or a footer.** The disabled state may mean a value that is unavailable or a column that cannot be sorted. The disabled state may also have a different meaning.
- **A supported way to mark one value as missing.** The missing-value style is settled: `recursica-skill-tables` sets the literal text `NA`, in italics, in neutral 500. In the standard UI kit, a cell's disabled state applies to the whole cell. A component that shows only the value cannot change the cell around the value. If the theme or the code has a way to apply the missing-value style, use that way. Otherwise, take the color from the neutral palette token. Do not use the cell's disabled color, which is a different value.
- **The empty state**, and the difference between "no records yet" and "no results for these filters". `recursica-skill-design-router` lists the empty state as a topic that no skill owns.

## Pre-flight checklist

- [ ] The records are table data. The records are not a few items that each have a graphic, such as a chart or an image. `impact: medium`
- [ ] The table is a real table, with real header cells connected to the header cells' columns. The table has an accessible name. `impact: high`
- [ ] Horizontal scrolling appears only after fewer columns, a drill-down and stacked text all failed to fit the table. `impact: medium`
- [ ] Null cells show `NA` in the style `recursica-skill-tables` sets: italics, neutral 500, and the same text in every column. No cell is empty, and no zero stands in for a missing value. `impact: high`
- [ ] A deliberate default sort is set. The sorted column shows the sort indicator, even when the sort is fixed. The sort state is announced on the column header, not only styled. `impact: high`
- [ ] Sorting by more than one column opens from a recognizable control that works by keyboard. The column-visibility gear can be reached by keyboard, and columns can be reordered without dragging. `impact: high`
- [ ] Each row checkbox names the checkbox's table row. The select-all checkbox has a name and makes the indeterminate state available to assistive technology. `impact: high`
- [ ] Currency uses the `currency-style` token. The currency format comes from `recursica-skill-dates-and-currency` and `recursica-skill-tables`, not from this skill. The currency format is right-aligned, with the symbol in the column header and two decimals. `impact: medium`
- [ ] Totals sit in the footer row. `impact: medium`
- [ ] A clickable table row is a single real control, and the only control in that table row. `impact: high`
- [ ] Inline editing can be started and left from the keyboard. Every editable cell shows the same cue, in every table. `impact: high`
- [ ] Every repeated row action names the record or other item the action acts on. Nothing is revealed on hover. `impact: high`
- [ ] Every sort, filter, and page change announces the result. `impact: high`
- [ ] The table has no invented density variant, selected-row state, or hover state. `impact: low`
- [ ] No styling is set or overridden on the table, the header row, the body cells or the footer row. No container or spacer is added to change the table's look. `impact: low`
- [ ] No cell's value is wrapped in a text component. Every column of the table shows in the same typeface, size, and weight. The type was checked by comparing the columns on screen, not by reading the markup. `impact: low`
- [ ] A column that was too wide is fixed with a width set by data type, not with the cell's `max-width` token. `impact: low`
- [ ] A loading table shows the loader by default, never skeleton rows. Below the tablet breakpoint, a table appears only when all the table's columns fit the screen width. `impact: medium`
- [ ] Open questions were asked about, not decided: how a selected table row looks, row hover, table rows that expand and nested detail, the meaning of the disabled state on a cell, a supported way to mark a missing value, and the empty state. `impact: medium`
