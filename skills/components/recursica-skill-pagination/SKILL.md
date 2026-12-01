---
name: recursica-skill-pagination
description: Rules for the Recursica pagination, a table's footer control — which tables page and which scroll, row counts from the table, page numbers as links, and announcing the page and handling focus. Use for paging a table or result set. Whether a table pages at all is in recursica-skill-tables.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Pagination

Pagination moves the persona between pages of one list of records. Pagination is a control in a table's footer, not a way to move around the application.

## When to use pagination

- **An inset table holds more records than the table's fixed number of table rows.** An inset table is a smaller table set inside a container, beside other elements. For example, a "Recent invoices" table in a container with a layer on a customer page is an inset table. `recursica-skill-tables` gives an inset table a fixed five or ten table rows. Paginate an inset table with more records than those table rows. For example, an inset table with ten table rows and 45 records needs pagination.
- **The inset table must not scroll**, up and down or side to side. Every table row shows without scrolling. The persona reaches the records that do not fit in the visible table rows through pagination.

## When not to use pagination

| Situation                                                             | Use instead                                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A full-size table fills the width and height of the table's container | Infinite scroll. `recursica-skill-tables` prefers infinite scroll, because pagination makes the persona click through records page by page |
| A feed built for continuous browsing                                  | Infinite scroll, chosen once for the whole application                                                                                     |
| Every record fits on one page                                         | No pagination. Never show pagination controls for a single page                                                                            |
| One continuous document runs long                                     | A different structure for the document. Confirm the structure with the user. Never paginate running text                                   |
| The persona needs to know the current location in the app             | `recursica-skill-breadcrumb`                                                                                                               |
| A process moves through ordered steps                                 | `recursica-skill-stepper`                                                                                                                  |

**Choose pagination or infinite scroll once for the whole application, not for each screen.** On every screen, full-size tables scroll and inset tables paginate. `recursica-skill-design-system-conventions` requires one behavior for the whole application. When tables mix the two behaviors, the persona cannot predict how any table behaves.

## Variants

**Use only the pagination variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

The rules below describe each option by role. The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

**Pagination has three groups of controls, and each group has a separate look.** A page number is a control that goes to one page of the table. The three groups are:

- **The current page number**, which marks the page the table shows now. In the standard UI kit, the group is `active-pages`.
- **The other page numbers.** In the standard UI kit, the group is `inactive-pages`.
- **The previous and next controls.** The previous control goes to the page before the current page. The next control goes to the page after the current page. In the standard UI kit, the group is `navigation-controls`.

Never restyle the page numbers to match the previous and next controls. Never restyle the previous and next controls to match the page numbers.

**The current-page style changes only how the current page number looks, not a state in the code.** The current-page style does not tell a screen reader which page is current. Mark the current page as current in code as well, as "Screen readers" below says.

**If the theme has a rows-per-page select or a results readout, use the theme's version.** A rows-per-page select lets the persona choose how many table rows each page shows. A results readout is a line such as "Showing 1–10 of 200". Either control is an extension of the pagination, added outside the build.

- Never build a rows-per-page select or a results readout.
- The requirements may call for a rows-per-page select or a results readout that the theme does not have. Then flag an opportunity to extend the pagination.

Both questions are listed under "Open questions".

**If the theme has any of the four items below, use the theme's version.**

- a first-page control
- a last-page control
- an ellipsis, as in "1 2 3 … 20"
- a way to shorten a long list of page numbers

The design-system website is the only source that shows the four items. The website describes each item as a behavior. "Rules" below settles the ellipsis. The first-page and last-page controls are listed under "Open questions".

## Rules

**Put pagination in the table's footer.** The design system provides the table footer as a fixed element. See `recursica-skill-tables`. Never place pagination as a separate control below the table.

**The table decides how many table rows each page shows, never the pagination.** An inset table shows a fixed number of table rows, usually five or ten.

**Never give the persona a rows-per-page control, unless the theme has a rows-per-page select.** Never build a rows-per-page control from other components.

**Make each page number a link with a real `href`, because a page is a location.** For example, page 3 of an Orders table has a separate URL and an entry in the browser history.

- `recursica-skill-buttons-links` requires a link for every element on the screen that moves the persona.
- `recursica-skill-navigation` requires every location to have a URL the persona can reach, with an entry in the browser history.

If a page of the table has no URL, the page number cannot have a real `href`. Fix the missing URL as a routing defect. Never build the page number as a button instead.

**The current page must stay the same after a reload and after the browser's back button.** A persona who goes to page 7, opens a record, and comes back must land on page 7.

**Show only the page numbers and the previous and next controls, unless the theme's UI kit lists more controls.**

- Never build a first-page control, a last-page control or a jump-to-page control from other components.
- Never build an ellipsis from other components to shorten the list of page numbers.

**On the first page, Previous has no page to go to. On the last page, Next has no page to go to.** Handle the control by what the control is:

- **A link:** leave the control out. Never disable a link. `recursica-skill-link` forbids a disabled link.
- **A button:** show the button disabled.

Use the same handling in every table in the application.

**Changing pages never re-sorts the table.** The table keeps the default sort, which `recursica-skill-tables` sets on the primary content column. For example, a Customers table sorted by name stays sorted by name on page 2.

**If a paginated table shows totals, the footer labels must say what each total covers.** A footer label says whether the total covers the current page or every record in the table. Personas confuse a total for the current page with a total for every record. `recursica-skill-tables` prefers infinite scroll for full-size tables for that reason.

**Never shrink the pagination controls or make the controls scroll to fit the footer.** A long list of page numbers is normal. For example, an Orders table may have 40 pages. Shorten the list with the theme's ellipsis, as in "1 2 3 … 40". If the theme has no ellipsis, follow the steps under "Missing components" in `recursica-skill-design-router`.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

Pagination is a row of small controls that all look alike. Without names added in code, a screen reader announces nothing useful for any pagination control. For example, a screen reader reads a page number as a bare "3". Every accessibility failure in pagination is a failure of naming or of focus.

### Screen readers

- **Make the pagination controls a navigation region with a name**, such as "Pagination". A page with several navigation regions must name each navigation region, such as "Invoice pages". Otherwise, a persona using a screen reader cannot tell the navigation regions apart in a landmark list (the list of labeled page regions a screen reader can jump between).
- **The current page must be announced as current.** On screen, color shows which page is current. Color is a single visual channel (color, shape, position or text, each a separate signal), and `recursica-skill-design-system-conventions` forbids color as the only way to show meaning. Mark the current page as current in code as well.
- **Give every control a name that says where the control goes**, such as "Page 3", "Next page" or "Previous page". A bare "3" is not a name. A bare chevron has no name at all.
- **Give the previous control and the next control a tooltip and an accessible name** (the name a screen reader reads out for a control). The previous and next controls show only an icon. The tooltip is for sighted personas using a mouse. `recursica-skill-buttons-links` requires both the tooltip and the accessible name.
- **After a page change, announce that new table rows arrived**, as in "Page 3 of 20, 10 invoices". The table rows change out of the persona's sight. Without the announcement, nothing tells the persona that the control worked.
- **The announcement must be polite.** The announcement must not play on every click while the persona pages quickly.
- **Mark a disabled Previous or Next button as disabled in code.** A lighter gray alone is not enough.
- **Mark up the pagination controls as a list**, as `recursica-skill-navigation` requires for all navigation. The list markup lets the persona hear how many pages there are.
- **If the theme has a truncation indicator, mark the indicator as decorative and hide the indicator from screen readers.** A truncation indicator is a mark between page numbers, such as the ellipsis in "1 2 3 … 20". An ellipsis read aloud between page numbers adds nothing.

### Keyboard and non-mouse navigation

- **Every control is a tab stop (a place the Tab key lands), in the order the controls appear on screen.** The order is the previous control, then the page numbers in order, then the next control.
- **After a page change, focus stays on the pagination control the persona activated.** For example, focus stays on the page number the persona clicked, or on the next control. The persona can then page again right away. Never move focus to another control.
- **Previous and Next are never disabled links.** "Rules" above says how to handle the two controls on the first page and the last page.
- **Never add custom key handling inside the pagination component.** The component library the code uses handles keyboard behavior inside each component. See `recursica-skill-navigation`.

## Styling set by tokens

**Never set or override the pagination's styling.** The theme sets every visual property of the pagination, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the pagination's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. See `recursica-skill-design-router`.

The theme also sets the focus ring and the area that responds to a click or a tap. Never change the focus ring or the area that responds to a click or a tap.

## Related skills

- `recursica-skill-tables` — whether a table paginates at all, and the five-to-ten row count for an inset table. The tables skill also sets the ban on scrolling inside a table, and the fixed header and footer. The tables skill also sets the default sort, and what totals cover on a paginated table.
- `recursica-skill-buttons-links` — when a control is a link or a button, the tooltip on an icon-only control, and disabled controls.
- `recursica-skill-navigation` — what counts as a location, routing and browser history, and semantic list markup for navigation.
- `recursica-skill-design-system-conventions` — one behavior for the whole application, and never showing meaning in only one way.
- `recursica-skill-live-regions` — announcing the new page and the new range of table rows after a page change.

### Only if used on the same screen

- `recursica-skill-link` — real `href`s, link names that name the destination, and why a link is never disabled.

## Open questions

- **First-page and last-page controls.** Only the design-system website shows first-page and last-page controls. Do not assume the theme has first-page and last-page controls. Do not build either control without confirming with the user. Confirm each control with the user only when the theme has no such control.
- **Rows per page as the persona's choice.** No rule says whether the persona may change the number of table rows on each page. Confirm with the user only when the theme has no rows-per-page select.
- **A results readout**, such as "Showing 1–10 of 200". No rule says whether a results readout is required, or where the readout sits next to the pagination controls. Confirm with the user only when the theme has no results readout.
- **Where pagination sits in the footer.** No rule says which side of the footer pagination takes. No rule says how pagination fits beside the totals the footer also shows.
- **Error states between pages.** `recursica-skill-tables` sets the loading state: a loading table shows the loader by default. No rule covers an error between pages.

## Pre-flight checklist

- [ ] The table is an inset table. Full-size tables use infinite scroll instead. `impact: medium`
- [ ] The choice between scrolling and paginating matches every other screen in the application. `impact: medium`
- [ ] The pagination controls sit in the table's fixed footer, and the table does not scroll. `impact: medium`
- [ ] A long list of page numbers uses the theme's ellipsis. The controls never shrink or scroll. `impact: medium`
- [ ] The table sets the number of table rows, five or ten, not the pagination. `impact: low`
- [ ] The footer has no rows-per-page select and no results readout, unless the theme has the control. A requirement for either one was flagged as a gap. `impact: low`
- [ ] No pagination controls are shown when the table has only one page. `impact: low`
- [ ] Every page number is a link with a real `href`. The current page stays the same after a reload and after the back button. `impact: medium`
- [ ] The pagination controls are a named navigation region, marked up as a list. `impact: medium`
- [ ] The current page is marked as current in code, not only by the current-page style. `impact: high`
- [ ] Every control has a name that says where the control goes. The previous and next controls have tooltips as well as names. `impact: high`
- [ ] A page change is announced politely, names the new page, and says that new table rows arrived. `impact: high`
- [ ] A disabled Previous or Next button is marked disabled in code, not only shown in gray. `impact: high`
- [ ] On the first and last page, a Previous or Next link is left out. A Previous or Next button is disabled instead. Every table handles both the same way. `impact: medium`
- [ ] Every control is a tab stop in on-screen order. After a page change, focus stays on the pagination control the persona activated. `impact: high`
- [ ] The pagination component has no custom key handling. `impact: medium`
- [ ] Changing pages did not change the default sort, and each total says what the total covers. `impact: high`
- [ ] Every variant, state and control is one the theme's UI kit lists. No variant, state, first-page or last-page control, or ellipsis is invented. `impact: low`
- [ ] No styling is set or overridden on the pagination. No container or spacer is added to change the pagination's look. `impact: low`
- [ ] Open questions were asked about, not decided: first-page and last-page controls, rows per page, a results readout, where pagination sits in the footer, and error states between pages. `impact: medium`
