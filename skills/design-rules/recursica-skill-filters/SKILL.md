---
name: recursica-skill-filters
description: House rules for filtering a collection — filters understandable before use, noun labels, one convention for unfiltered, relative date ranges, multi-select filters, lone on/off toggles, and showing the applied state of the filters. Use for a filter bar, a search over a list, or a date range. Not for the table itself — see recursica-skill-tables.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# Filters

A filter is a control that narrows down a collection, such as a table or a list, to fewer items. The filter rules are the team's house rules and opinions, not neutral best practices. Treat each rule as a constraint.

The rules assume **complex enterprise web applications, designed for desktop first**. In such an application, the same people filter the same collections every day. Filtering is not a form, because filtering saves nothing. The rules for filters differ from the form rules in `recursica-skill-forms`.

## The three governing principles

1. **A persona must know what a filter does before using the filter.** The filter's label and the matching column header must show what the filter narrows, with no other help. For example, a filter labeled `Status` narrows the Status column. If a persona must try a control to learn what the control does, the control is not a filter. Trying a control means using the control and watching the table for the result. The persona is left to guess.
2. **Every filter uses one convention for "not filtering."** A filter bar is the group of filters for one collection. A filter that narrows nothing is in the neutral state. Every filter in a filter bar starts in the same kind of neutral state. For example, every filter shows `All`, or every filter is empty. When some filters show `All` and other filters are empty, one unfiltered state looks like two different states.
3. **Filtering saves nothing.** A filter changes which items are shown, and nothing else. A filter has no save mode, such as a Save button. A filter has no unsaved-changes state and no confirmation. See `recursica-skill-feedback-messaging`.

## Labels

**A filter's label is a noun that names the field the filter narrows.** A field is one piece of data that each collection item holds, such as a name or a status. Never label a filter with a verb, or with the action the persona is taking.

- **`Name`, not `Search`.** The persona is not filtering a field called "search". The persona is filtering by name.
- **`Status`, `Department`, `Requested`.** Each label uses the same name for the field as the table uses.

**A filter's label must match the header of the column the filter narrows.** For example, a filter labeled `Requested` narrows the column headed `Requested`. When the filter label and the column header differ, the persona cannot tell which field the filter narrows. One of the two names is then wrong. See `recursica-skill-names-and-terms`.

**A placeholder is not a label, and a placeholder never does the label's job.** When the label is a noun that names the field, the placeholder shows what kind of value the filter accepts. For example, a filter labeled `Name` with the placeholder `New hire or requester` is clear. A filter labeled `Search` with the same placeholder is not clear.

**Never use text that ends in an ellipsis in place of a label.** For example, a control identified only by the text `Change status to…` inside the control's input has no label at all.

## Defaults and the neutral state

**Pick one convention for "not filtering," such as `All` or an empty control, and use that convention across the whole filter bar.**

**NEVER mix conventions.** For example, a filter bar where some filters show `All` and other filters are empty mixes two conventions. Both conventions mean the filter narrows nothing. The mix makes the filters look as if the filters behave differently, when the filters behave the same. A mix of conventions is the most common filter-bar mistake, and avoiding the mix costs nothing.

**Every filter starts off when the page loads.** The persona sees the full list first. A persona may not notice a filter that is already on, and may think data is missing. One exception is allowed. A filter may start on only when both conditions are true:

- The filter is so obviously right that the filter must be the default view.
- The persona would probably never turn the filter off.

For example, "Open orders only" may start on when both conditions are true. A filter that starts on must show as on, so the persona can turn the filter off. `recursica-skill-screen-starting-state` sets this rule.

**A default that filters must be visible as a filter.** When the collection loads already narrowed, the filter doing the narrowing must show as applied. For example, when the Orders page loads with open orders only, the Status filter shows `Open`. Never show a screen that quietly hides rows while every filter shows the neutral state. Set a default filter. Never filter the data itself.

## Dates

**Prefer one control that lists relative date ranges over a pair of empty date inputs.** A relative date range is a range people work in, such as `This month`, `Last 30 days` or `This quarter`. The control also offers a Custom option. Custom opens a modal for entering an exact range.

**Avoid two bare date inputs.** For example, `Start date on/after` and `Start date on/before` are two empty inputs for one range. Nothing on the screen shows that the two inputs belong together. The persona has to work out that the two inputs form one range.

**Name a date field for the event the date records.** For example, a column that holds the date a request was raised is named `Requested` or `Request date`, not `Start date`. Every filter built on a `Start date` column with that date repeats the wrong name. See `recursica-skill-names-and-terms`.

## Filter controls

**Make a filter multi-select when the filter's field has a known set of categories, such as statuses.** People filtering a queue want two statuses at once far more often than one status. A single-select filter forces the persona to run the search twice.

**If the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes) has a multi-select control, use the theme's multi-select control.** Otherwise, follow the steps under "Missing components" in `recursica-skill-design-router`.

- Do not build a multi-select control out of other parts.
- Until the gap is closed, the working substitute is separate single-value filters that all apply at once.

See `recursica-skill-selection-controls` and `recursica-skill-dropdown`.

**A single on/off control in a filter bar is a filter on one field.** For example, a control that shows archived rows filters on the Status field.

- Label the control with the field's name, like every other filter.
- Show the field as a column in the table, so the persona can see what the control changed.
- Disable the control when every row has the same value for the field. The control then has no effect.

**Use a segmented control, not a switch, for any toggle in a filter bar.** A switch belongs in a form. See `recursica-skill-selection-controls`.

## Applied filters

**The persona must be able to tell the current applied state of every filter without opening each filter.** Show applied filters as chips the persona can remove, such as a `Status: Open` chip. Removing a chip runs the search again. See `recursica-skill-badges-chips`.

**A filter and the filter's chip share one state.** Removing the chip clears the filter.

**Announce the result of filtering, such as "12 results".** Filtering changes the number of rows without moving the focus. A persona using a screen reader hears nothing about the change unless the application announces the change. Make the announcement polite and debounced:

- Polite means the screen reader finishes speaking first.
- Debounced means the announcement waits until the persona pauses, not on every keystroke.

`recursica-skill-autocomplete` also announces the result count politely, without interrupting the typing.

**Filtering down to zero results is not an empty collection.** "No results for these filters" and "nothing here yet" are different states, with different next steps.

## Composition

**Place filters above the collection the filters narrow.** The filters narrow that collection only, not another table or list on the page.

**Never mix the filter bar with actions that work on the data.** Three kinds of control must not sit in the same group as the filters:

- bulk actions, such as `Delete selected`
- exports
- controls for creating new items, such as `New order`

The three kinds of control are not filters. A disabled action control among the filters looks like a broken filter. `recursica-skill-buttons-links` owns this rule.

**Filters combine with AND.** Every applied filter narrows the results further. A row appears only if the row matches every applied filter. For example, `Status: Open` and `Department: Sales` show only open rows in Sales.

**Add a filter only for a field that appears in the collection.** For example, add a Department filter only when the table shows a Department column.

## Set by the theme or the component

- **The look and spacing of the filter controls, and the wrapping of the filter bar.** The components and the layout set the look, the spacing and the wrapping.
- **The table's columns.** `recursica-skill-tables` sets the columns.
- **The debounce delay, and the choice to run a typed filter while the persona types or on submit.** The debounce delay and the typed-filter behavior follow the rule "One behavioral mode per application" in `recursica-skill-design-system-conventions`.

## Out of scope

- **The table, the table's columns, sorting and pagination** — `recursica-skill-tables`.
- **Which control a form field gets** — `recursica-skill-selection-controls`. Filtering is not a form.
- **The typed lookup field** — `recursica-skill-autocomplete`.
- **Names and terms** — `recursica-skill-names-and-terms`.
- **Building queries, indexing and performance.** Queries, indexing and performance are not interface concerns.

## Open questions

- **The house set of relative date ranges.** The relative-range pattern is settled. The specific ranges, and which range is the default, are not settled.
- **Whether filters are kept** across navigation, sessions or personas, and whether a persona can save or share a filtered view.
- **Where the applied-filter chips sit** relative to the filter bar and the collection, and whether a clear-all control exists.
- **How many filters a filter bar may hold** before the filter bar needs a different structure. Whether rarely used filters may be hidden behind a control is also undecided.
- **Whether a filter may ever be a text search across several fields at once.** How to label a multi-field search filter is also undecided, because a filter label must name one field.
- **The neutral-state convention** — whether the house uses an explicit `All` option or an empty control. Every filter bar must use one convention consistently. The house has not chosen which convention.

## Pre-flight checklist

- [ ] Every filter label is a noun that names the field, never a verb, and matches the column the filter narrows. `impact: medium` `flexibility: 0.3`
- [ ] No placeholder does a label's job, and no control is identified only by ellipsis text inside the control. `impact: high` `flexibility: 0.1`
- [ ] Every filter in the filter bar uses the same neutral-state convention. The filter bar never mixes `All` with empty filters. `impact: medium` `flexibility: 0.3`
- [ ] Every filter starts off. A filter starts on only when both conditions under "Defaults and the neutral state" are true. `impact: medium` `flexibility: 0.6`
- [ ] Any default that narrows the collection is visible in the filter control that sets the default. `impact: high` `flexibility: 0.2`
- [ ] Dates use a relative-range control with a Custom option, not a pair of bare date inputs. `impact: medium` `flexibility: 0.7`
- [ ] Every date field is named for the event the date records. `impact: medium` `flexibility: 0.4`
- [ ] Category filters are multi-select. Where the theme has no multi-select control, the steps for a missing component were followed. No multi-select control is built from other parts. `impact: medium` `flexibility: 0.5`
- [ ] The filter bar holds no switch. Every toggle in the filter bar is a segmented control. `impact: low` `flexibility: 0.8`
- [ ] Every filter matches data visible in the collection. `impact: medium` `flexibility: 0.4`
- [ ] The applied state of the filters is visible without opening each filter. `impact: medium` `flexibility: 0.2`
- [ ] Each filter and the filter's chip stay in sync. `impact: medium` `flexibility: 0.1`
- [ ] Filtering announces how many results the filters returned. Zero results shows as "filtered down to nothing", not as an empty collection. `impact: high` `flexibility: 0.1`
- [ ] No bulk action, export, or create control sits in the filter group. `impact: medium` `flexibility: 0.6`
- [ ] Open questions were asked about, not decided: the house set of relative date ranges, whether filters are kept, where the applied-filter chips sit, how many filters a filter bar may hold, a text search across several fields, and the neutral-state convention. `impact: medium` `flexibility: 0.0`
