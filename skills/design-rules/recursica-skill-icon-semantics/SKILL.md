---
name: recursica-skill-icon-semantics
description: House rules for icons — one icon set, when an icon needs a text label, tooltips on icon-only buttons, fixed meanings such as X for close and a trash can for delete, one meaning per icon, decorative icons, and status icons. Use when choosing an icon or deciding whether the icon needs a label. Not for tooltip behavior — see recursica-skill-tooltip.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# Icon semantics

**Treat every house rule below as a constraint.** The house rules are the team's opinions, not neutral best practices. The rules decide which icon stands for which meaning. The rules also decide when an icon may appear with no text label.

The rules assume **complex enterprise web applications** built on a configured icon set. The rules do not decide which icon set the theme uses or how the icons are drawn.

## The three governing principles

1. **Inconsistent icons are the clearest sign of a careless screen.** Two mistakes show that a screen was not designed with care:

   - Mixed icon styles on one screen, such as a filled bell next to an outline gear.
   - One function shown with different icons, such as "Export" as a download arrow in one table and a share icon elsewhere.

   No other mistake in the icon-semantics skill shows a careless screen as reliably.

2. **Fix an unclear icon with words, never with a better icon.** When an icon does not make a function's meaning obvious, add a text label or a tooltip. Searching for a cleverer symbol is the wrong fix.
3. **An icon belongs to an action, not to a place.** A pencil means edit wherever editing happens. A persona understands an icon only when the icon keeps one meaning everywhere.

## One icon set, one style

**Use only icons from the theme's icon set.**

**NEVER mix icon styles on the same screen.** An icon library draws each icon in several styles, such as filled (also called solid), outline and thin. Styles also differ in corner roundness and line thickness. Mixed styles are the clearest sign that a screen was put together from parts rather than designed.

**Use one icon style across the whole application, with no exception.**

**If the configured set has no icon for a meaning, do not bring in an icon from outside the set.** For example, when the set has no archive icon, do not add an archive icon from another library. Raise the missing icon as a gap, and leave the gap unfilled. See `recursica-skill-design-router`.

## When an icon may stand alone

**Icon-only buttons are valid and common.** An icon-only button shows an icon and no text label. An icon-only button is correct when:

- **The button is not the primary action** on the screen.
- **Many functions are available**, and labeling every function would take much more space than the labels add in clarity.

**Icon-only buttons often appear in the following places:**

- a toolbar
- a table row with several actions, such as edit and delete
- the "more" button, an ellipsis that opens a menu of more functions

**Every icon-only button MUST have a tooltip.** For example, a trash can button in a table row shows the tooltip "Delete invoice". The team said the tooltip rule never stops applying. No context, no lack of space and no well-known pattern makes an exception. `recursica-skill-tooltip` sets what a tooltip says and how a tooltip behaves. `recursica-skill-buttons-links` decides whether a control needs a tooltip at all, and states the same rule for buttons.

## When a text label is required

**If either test below applies, give the control a text label, with or without an icon.**

1. **The screen has a clear primary action, and every other action is clearly secondary.** Give the primary action a text label, such as "Create order" on an Orders page. Use icon-only controls only for the secondary actions.
2. **The icon is generic, and the function is specific.** For example, a star could mean "Favorite", "Rate" or "Mark as priority". An icon can be pleasant, helpful and easy to tell apart, and still not say what the function does. Different personas can also take different meanings from one icon. If there is any doubt about what a function means, give the function a label.

**Do not use a tooltip in place of a label in either case.** A tooltip is the minimum for an icon-only control. A tooltip does not make an unclear icon acceptable.

**A specialized business concept cannot be drawn as an icon.** For example, "Reconcile invoices" has no icon a persona would recognize. For a specialized concept, the text label gives the meaning, not the icon.

- An icon for a common action, such as edit, home or close, means the same action everywhere. A persona remembers a common icon for that reason.
- An icon invented for a function that exists in only one application is very hard to remember.
- In enterprise software, a business concept is often too abstract for any symbol to show. Personas do not agree on what an icon for such a concept means.

For the same reason, a navigation rail made only of icons fails worst in business systems. See `recursica-skill-navigation` and `recursica-skill-working-memory`.

## Icons inside established components

**An icon inside a labeled control needs no label and no tooltip of the icon's own.** For example, the arrow on a dropdown sits inside a labeled control. So does the chevron on an accordion.

**Give the close icon on a modal or a panel a tooltip, such as "Close".** The close pattern is well known, but a tooltip on the close icon does no harm.

**Every icon-only button gets a tooltip, even when the button comes with a component.** For example, the hamburger button and the X that removes a chip each get a tooltip. Only an icon inside a labeled control may skip the tooltip.

**If a built-in indicator shows a state, such as open or closed, the code must also hold the state.** The state must not be shown by the icon alone. Software such as a screen reader can read a state held in the code. For example, a screen reader can announce that an accordion item is open. `recursica-skill-design-system-conventions` and each component skill own this rule.

## Fixed meanings

**Each meaning in the table below must use the icon the table names.** Each icon in the table must keep the meaning the table gives the icon.

| Meaning            | Icon                                 | Note                                                                              |
| ------------------ | ------------------------------------ | --------------------------------------------------------------------------------- |
| **Close**          | An X                                 | Never a trash can                                                                 |
| **Delete**         | A trash can                          | Never an X. Close and delete are very different actions                           |
| **Dismiss a chip** | Always an X                          | An exception because of size. At chip size, a trash can cannot be understood      |
| **Menu**           | A hamburger icon: horizontal lines   | The number of lines may vary. The shape does not                                  |
| **More/overflow**  | An ellipsis: **horizontal** dots     | **NEVER the vertical kebab** (three dots stacked up and down)                     |
| **Edit**           | A pencil, everywhere editing happens | Editing a form and editing a page both use the pencil, because the action is edit |

## One icon, one meaning

**An icon keeps one meaning in every place.** Every use of an icon must have the same meaning, or at least the same basic action.

**Tie each icon to the icon's action wherever possible.** For example, the control that edits a form and the control that edits a page may both use a pencil. Both controls do the same action, edit. Reusing the pencil is correct, not a clash.

**The opposite mistake is more common: one function shown with a different icon in two places.** Different icons for one function are one of the two main signs of a careless screen. The governing principles above name both signs. The alignment review in `recursica-skill-screen-priority` catches the mistake.

## Decorative icons

**Apply the removal test to an icon: take the icon away.** If the persona would use the interface the same way without the icon, the icon is decorative.

**Decorative does not mean forbidden.** An icon may exist only to break up a page and give the eye a point to settle on.

**The allowed decorative icon is a landmarking icon.** A landmarking icon sits beside an H2 or H3 heading, such as a truck icon beside a "Shipping" heading. A landmarking icon helps the persona recognize where the persona is. A landmarking icon helps most when both conditions below are true:

- Several pages share an almost identical layout.
- Little else shows the persona is in the right place.

A landmarking icon makes each page look different and shows the persona where the persona is.

**A landmarking icon is a stated exception to the general removal test** in `recursica-skill-screen-priority`. The general removal test removes every element on the screen that the workflow does not need. A landmarking icon may stay even though the icon fails the removal test. No other part of the removal test changes.

**Assistive technology, such as a screen reader, must not announce a decorative icon.** A decorative icon has no meaning to announce.

## Status as an icon

**A status may be shown as an icon instead of as text.** A status is often shown with both an icon and a color, such as a green check for "Paid".

**Status icons help personas scan.** On a dense screen made almost entirely of text, reading even more text to find a status is hard work. An icon is faster to spot than text, most of all when the icon and the text appear together.

**Color never shows the status by itself.** `recursica-skill-design-system-conventions` requires that any meaning the persona must receive survives when one channel (color, shape, position or text, each a separate signal) fails. An icon and a color are two channels, but both channels are still only visual. A status icon therefore needs an accessible name (the name a screen reader reads out for a control) that says the status, such as "Overdue".

**In a table cell, pair a status icon with text.** See "Icons in tables" below.

## Icons in tables

**An icon alone in a table cell is only ever an icon-only button.**

**NEVER place an icon the persona cannot interact with alone in a table cell with no other information.** The team said the rule has no limit and no exception. A status column pairs each status icon with the status text, such as a check icon with "Paid".

`recursica-skill-tables` owns how icons line up in a table cell, and which columns a table has at all.

## Set by the theme or the component

- **The icon set the theme uses.** The theme always has a default icon set. A designer may choose a different icon set in the theme. Use the theme's icon set.
- **The look of each icon.** Every icon inherits the line thickness, corner roundness, fill, size and color.
- **The icon that comes with a component**, such as the indicator on a dropdown or an accordion. Do not add another icon on top of a built-in icon.

## Out of scope

- **Whether a control is a button or a link, and where the control sits** — `recursica-skill-buttons-links`. The buttons-and-links skill also decides between icon-only and text controls in table rows.
- **Tooltip content, placement, and behavior** — `recursica-skill-tooltip`.
- **Navigation made only of icons**, which is forbidden outright — `recursica-skill-navigation`.
- **What a status is called** — `recursica-skill-names-and-terms`.
- **Whether a badge may hold an icon** — `recursica-skill-badges-chips`, which lists the question as open.
- **Motion.** No Recursica skill decides whether an icon may animate.

## Open questions

- **The icon for each meaning outside the fixed-meanings table.** The team named icons only for close, delete, chip dismiss, menu, more, and edit. Raise the icon for every other meaning as a question, and do not choose the icon.
- **Whether a system may ever have more than one icon set.** The rule was stated as "typically" one icon set, with no example of when two icon sets would be right.
- **Which icon marks an external link**, and whether an external-link icon is required. The question is still open, as `recursica-skill-link` notes.
- **A status icon plus color outside a table.** A table cell requires text with a status icon. No decision says whether a status may be shown as an icon alone outside a table.
- **How many decorative icons are too many.** The team has not decided whether heading icons go on every heading of a level or only on some headings.
- **Icon size, and when a larger or smaller icon is called for.** Icon size was not discussed. The components decide icon size.

## Pre-flight checklist

- [ ] Every icon on the screen comes from one icon set and one style. The screen does not mix filled, outline and thin icon styles, or icons with different corner roundness and line thickness. `impact: low` `flexibility: 0.4`
- [ ] No icon comes from outside the configured icon set. A missing icon is raised as a gap, not filled from another icon set. `impact: low` `flexibility: 0.3`
- [ ] Every icon-only button has a tooltip, with no exceptions. `impact: medium` `flexibility: 0.3`
- [ ] The screen's clear primary action has a text label, and icon-only controls are used only for secondary functions. `impact: medium` `flexibility: 0.4`
- [ ] No generic icon stands alone for a specific function, and no tooltip stands in for a missing label. `impact: medium` `flexibility: 0.3`
- [ ] An X means close, a trash can means delete, and dismissing a chip is an X. `impact: high` `flexibility: 0.2`
- [ ] More is a horizontal ellipsis and never a vertical kebab, and edit is a pencil. `impact: low` `flexibility: 0.3`
- [ ] No icon has two different meanings, and every reused icon shares the same basic action. `impact: medium` `flexibility: 0.2`
- [ ] No function is shown with two different icons in any part of the application. `impact: medium` `flexibility: 0.3`
- [ ] Assistive technology announces no decorative icon. `impact: medium` `flexibility: 0.1`
- [ ] Every icon kept after failing the removal test is a landmarking icon beside a heading. `impact: low` `flexibility: 0.8`
- [ ] Every status shown as an icon has an accessible name, and the status never depends on color alone. `impact: high` `flexibility: 0.1`
- [ ] No icon the persona cannot interact with sits alone in a table cell. `impact: medium` `flexibility: 0.5`
- [ ] Open questions were asked about, not decided: icons for meanings outside the fixed-meanings table, more than one icon set, the external-link icon, status icons outside a table, how many decorative icons, and icon size. `impact: medium` `flexibility: 0.0`
