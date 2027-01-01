---
name: recursica-skill-navigation
description: House rules for navigation and tabs — top bar versus sidebar, item counts, sub-levels opening on click, active states, breadcrumbs, collapsible groups, overflow, permissions, routing and browser history, and correct use of tabs. Use for sidebars, top bars, menus, breadcrumbs, tab bars, and routes. Not for forms or steppers — see recursica-skill-forms.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.4.0
---

# Navigation and tabs

This skill holds the house rules for the navigation of an application. The rules cover:

- primary and secondary navigation
- showing the items under a navigation item
- showing the persona where the persona is
- overflow
- routes and the browser history
- tabs

Treat each rule as a constraint. The rules are opinions, not neutral best practices.

The rules assume **complex enterprise web applications, designed for desktop first**, built on the Recursica design system. The design system decides how each component looks, including selected states, hover styling, spacing and color. This skill decides the structure, the interaction, and how routes behave.

**Never build a control that moves the persona to a new place and does a second action in one click.** Each of the following is a separate outcome:

- moving the persona to a new place
- applying a filter
- opening a region that holds content, such as a page, a panel or a modal
- switching a tab

When one click has two of the outcomes above, the control's label can honestly describe only one outcome.

**If a destination must open already filtered, make the filtered view a separate destination with a separate route.** For example, a "Late orders" view gets a route separate from the Orders page. A "Late orders" link goes to that route, and the link itself applies no filter. See convention 6 in `recursica-skill-design-system-conventions`.

**Make each navigation label name an object, not an action.** Write `Forms`, never `View forms`. `recursica-skill-names-and-terms` decides three questions about each navigation label:

- what each item is called
- whether a name is singular or plural
- how much a term may be shortened

## Governing principles

1. **Make every location a route.** Give each place the persona navigates to a separate URL and an entry in the browser history. A modal or a panel that a trigger opens gets a URL whenever possible, but no history entry. The route rule is the most important rule in this skill, because designs break the route rule most often.
2. **Fix the information architecture instead of working around the information architecture.** Information architecture is how the application's content is organized and labeled. `recursica-skill-information-architecture` sets the rules for information architecture. Each of the following is a symptom of a mistake in the information architecture:

   - navigation that overflows, wraps or scrolls
   - forms spread across tabs

   Do not add a workaround to cope with the mistake.

3. **The page itself must show where the persona is**, not only the navigation. Show the location with headings, breadcrumbs, or both. A selected state alone is not enough.

## Routing and browser history

**MUST give every view the persona can navigate to a separate route, reachable by the view's URL.** For example, the Orders page opens when the persona enters the Orders page's URL. Moving between views MUST add an entry to the browser history, so that the back and forward buttons work correctly. Designs break the route and history rule constantly. A missing route or history entry is a serious failure, not a finishing touch.

**MUST NOT create history entries for modals or panels.** A trigger, such as a button, opens a modal or a panel. The persona does not navigate to a modal or a panel. The browser history should record the difference between a place in the application and a temporary state. A history entry for a modal or a panel erases that difference.

**Give every panel, modal and tab an address whenever possible.** An address is a URL that opens the view with the panel, modal or tab already open. For example, a persona sends a coworker a link that opens the Orders page with one order's panel open. An address and a history entry are separate. Opening a panel or a modal changes the address, but adds no history entry.

**A confirmation modal gets no address.** For example, "Delete this invoice?" has no URL. A link that opens a confirmation makes no sense. See `recursica-skill-panels-modals`.

Apply the routing and history rules equally to moving through primary navigation, secondary navigation and tabs.

**Give each tab a separate route.** Give each tab a sub-path under the route of the view that holds the tabs. For example, an order page at `/orders/1042` puts the History tab at `/orders/1042/history`. A tab with a route can be linked to, restored, and reached with back and forward like any other location.

**Restore a layout through routing, not through a remembered preference.** Do not build "remember which tab was open" as stored UI state. When each tab is a route, going back to a tab's URL restores the tab, and the back button works. Any approach beyond routing is a question of how the code is built, not a design decision.

**Put the navigation on layer 0 beside the main content, unless the navigation or the main content needs containing.** A layer is a numbered background level, 0 to 3, that sets the colors of the components on that level. Layer 0 is the page itself.

- Confirm with the user whether the navigation or the main content needs containing.
- If containing is wanted, raise either the navigation or the main content to layer 1, not both.
- Keep the same choice across the whole application.

`recursica-skill-layers` sets the layer rules.

## Horizontal top bar vs. vertical sidebar

**A top bar or a sidebar is the designer's choice, not a rule.** Both work at the tablet breakpoint or wider. Use a common starting point:

- **Up to 4 top-level items:** start with a top bar. For example, Home, Orders and Reports fit a top bar.
- **5 or more top-level items:** start with a sidebar. A sidebar has room to stack the items, and a top bar runs out of width.

If the request says where the navigation goes, follow the request. Otherwise use the starting point, and ask no question about the choice. The designer may choose the other pattern at any time.

**Below the tablet breakpoint, never use a sidebar.** A sidebar there leaves almost no width for the content. Use a hamburger menu instead.

## Global tools

**Keep search, notifications, and the user or account menu out of primary navigation.** Search, notifications and the account menu are global tools. A global tool is used everywhere, and is not a destination in the information architecture. Put the global tools in another part of the application chrome (the header, navigation and footer around the content). Global tools in the primary navigation cause two problems:

- The global tools raise the number of navigation items.
- The global tools mix tools in with the destinations the navigation lists.

## Number of navigation items

**Aim for about 7 ± 2 items per navigation level, adjusted for how complex the subject matter is.** The number is a guideline from psychology, not a hard limit. Use judgment. For example, more items fit when every label is short. Going well past the guideline is a sign that a different pattern or component may fit better.

- **For complex subject matter, aim for about 5 items.**
- **For simple subject matter, allow up to 9 items.**

See `recursica-skill-working-memory` for the reasoning, the research, and the limits of the 7 ± 2 guideline.

**Treat too many items as the real defect, and the overflow as the symptom.** A horizontal navigation that runs out of room has almost always gone past 7 ± 2 items first. Keeping to 7 ± 2 items makes the overflow rules possible to enforce.

**If permissions hide navigation items, check the actual number of items for each role, not only the full list.** Each persona then sees a different item count. For example, an admin may see 9 items while a viewer sees 6.

## Order of navigation items

**Put the page where the persona starts first. Put the other pages in the order the persona uses the pages.** For example, a persona starts at Orders, then works in Invoices, then checks Reports. The navigation lists Orders, Invoices and Reports. Below the top level, order the items by use too.

**The order is a starting point.** A designer can choose a different order. When the request or an earlier answer names an order, follow the named order.

## Exposing sub-levels

**MUST reveal sub-navigation on click, not on hover.** Sub-navigation is the list of items under a navigation item. Clicking a primary navigation item has one of two results, depending on whether the item has a landing page:

- **No landing page:** the navigation expands in place to show the item's sub-navigation, like an accordion. For example, clicking "Settings" shows "Users" and "Billing" under "Settings".
- **Has a landing page:** the click goes to the landing page, and the item's sub-navigation also expands. For example, clicking "Orders" opens the Orders page and shows "Returns" under "Orders".

**Avoid navigation that opens on hover in complex navigation.** Hover causes two problems:

- Personas struggle to steer a mouse across menus that appear on hover.
- Sub-navigation that opens on hover is much harder to make accessible.

A large number of items may force a mega menu (a large panel that shows many links at once). A mega menu sometimes makes hover unavoidable. Treat hover in that case as a failure of the item count, not as a design option. Prefer sub-navigation that opens on a click and updates the screen.

## Choosing the sub-nav component

**An accordion has one level only, unless the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes) has a nesting option.** Without a nesting option, NEVER nest an accordion inside an accordion. If the navigation structure has several levels, use a tree instead.

**Use the simplest structure the content allows.** A plain list of links is a valid answer, and often the right answer. For example, five reports with no groups need only a list of five links. Use an accordion or a tree only when the content has a real hierarchy.

**MUST use semantic HTML** (HTML elements chosen by role, such as a button element for a button). Navigation is a list, ordered or unordered, and must be marked up as a list.

**A top-level item with no sub-navigation MUST stay directly navigable.** The persona can go straight to the item's page. For example, a Dashboard item with no sub-navigation is a link, not an accordion header that does nothing. Navigation often mixes two kinds of item:

- items the persona can go to directly
- groups that expand

Both kinds of item must work in the same navigation.

## Default state of collapsible groups

**Every collapsible group MUST start collapsed when the page first loads.** The only group that starts expanded is the group that contains the persona's current page. For example, on the Returns page, only the group that holds "Returns" starts expanded.

Expanding every group adds no value. With every group expanded, the group labels at the top level have no reason to exist.

**Group labels must be clear enough that the persona knows which group to expand without opening the group.** For example, "Billing" tells the persona what the group holds, and "Other" does not. If the group labels are not clear enough, fix the labels instead of expanding the group. Groups that start collapsed depend on clear group labels.

## Indicating location

A screen can show the persona's location in three ways. On every screen, use more than the first way.

1. **A selected state** on the active item. Tree and navigation components provide a selected state. Use the component's selected state. Do not invent a custom selected state.
2. **Clear page titles that show the hierarchy** through heading levels (H1, H2, and so on).
3. **Breadcrumbs**, using the breadcrumb component, where the depth of the page calls for breadcrumbs.

**Information on the page itself MUST show the location, whether or not the navigation is visible.** Show the location through headings, breadcrumbs, or both. Never rely on the navigation being on screen as the only answer to "where am I?"

## Hiding navigation

**Hiding the navigation entirely behind a hamburger menu or a similar control is acceptable when both conditions below hold:**

- The persona uses the navigation rarely.
- The screen space is needed.

Hidden navigation is not a compromise. For navigation the persona rarely touches, hiding the navigation is correct.

**If the persona moves back and forth between sections, keep the navigation visible at all times.** For example, a persona who switches between Orders and Customers all day needs the navigation in view. At the tablet breakpoint or wider, how often the persona uses the navigation decides whether to hide the navigation.

**NEVER collapse a vertical navigation into a rail of icons only.** A rail of icons is a narrow strip showing icons without labels. When space is needed, hide the navigation behind a hamburger menu that opens with the text labels still in place. A rail of icons has no real benefit. Fully hidden navigation that opens with clear labels beats always-visible navigation the persona has to decode.

**NEVER use icon-only primary navigation**, in any form. The ban on icon-only navigation holds at every width. A rail of icons is not an alternative for mobile or tablet. Icon-only navigation fails for two reasons:

- Beyond a handful of icons, nobody remembers what each icon means.
- Without a hover state, an icon has no affordance (a visible cue that a control can be used, such as the underline on a link).

One published design system shows the real-world extreme: a rail of fifteen icons. When the rail collapses, the rail shrinks the icons down to bare dots. The persona must hover over each dot to identify the dot. See `recursica-skill-responsive-layout` and `recursica-skill-icon-semantics`.

**Below the tablet breakpoint, collapse global navigation into a hamburger menu.** The menu that slides in shows both the icon and the text of each navigation item.

**NEVER use a bottom navigation bar.** A bottom navigation bar is not a house pattern at any width. Below the tablet breakpoint, use a hamburger menu instead.

**The navigation drawer is the menu a hamburger button opens, and the drawer is not a panel.** The drawer slides in like a panel, but holds the navigation. The panel rules do not apply to the drawer. A sidebar is the permanent navigation down the left side of the page. A sidebar is the wide-screen alternative to a top navigation bar. See `recursica-skill-panels-modals`.

**Use a drawer or a sidebar for the application's navigation, never both at the same time.** A drawer and a sidebar are both valid choices. Do not add an option to pin the drawer open as a sidebar. Show the navigation or hide the navigation, and keep the choice that simple.

**Know which devices, screen sizes and orientations the application supports before choosing the navigation pattern. Ask the user only when neither the request nor an earlier answer says which.** Do not add room for tablet or phone use to the navigation after the navigation pattern is chosen. `recursica-skill-responsive-layout` sets this rule.

## Overflow

**NEVER handle overflow in a horizontal navigation. Change the design instead.** Overflow means the items do not fit in the horizontal navigation. Overflow means the design is wrong. Each fix changes the structure:

- Switch to a vertical navigation.
- Shorten the labels and make the labels more specific. Long, vague labels are a common root cause. For example, "Customer account management" becomes "Accounts".

Navigation has three hard bans:

- **NEVER wrap horizontal navigation onto a second row.**
- **NEVER scroll navigation horizontally.** Horizontal navigation must be fully visible at all times. Avoid horizontal scrolling in any part of an enterprise application at almost any cost. In navigation, horizontal scrolling has no valid reason at all.
- **NEVER put navigation in a separate scrolling area.** Vertical navigation that scrolls _with the page_ is fine. A separate scrolling `div` only for the navigation is not allowed.

**A navigation the persona customizes is the only exception.** An ellipsis or "More" control that hides top-level items is acceptable only when both conditions below hold:

- The persona can customize the navigation.
- The persona chose what to hide.

For example, the persona moved "Archive" into "More" in the navigation settings. Without that explicit choice by the persona, no overflow state is acceptable in a horizontal navigation.

## Permissions and unavailable items

**MUST hide any navigation item the persona does not have permission to use.** No permission means no entry in the navigation. For example, a persona without billing access sees no "Billing" item.

- Do not show the item disabled.
- Do not show the item and then fail when the persona clicks the item.

**Disable a navigation item, rather than hide the item, when the persona can fix what makes the item unavailable.** The persona may be able to change the condition that blocks the item. Examples of such a condition:

- a setup step not done yet
- a missing prerequisite the persona controls

Show the blocked item disabled, and enable the item once the persona makes the change. The test is whether the persona has the power to fix the cause:

- Hide an item the persona can never reach.
- Disable an item the persona can unlock.

## Tabs

**Use tabs only when the content is parts of one whole.** The persona switches between tabs while looking at the same material. For example, an order's Details, Items and History tabs all describe one order.

**Open the first tab in reading order by default.** In a locale that reads left to right, the first tab is the leftmost tab. The eye starts on the left in such a locale. `recursica-skill-screen-starting-state` sets this rule.

**MUST NOT spread a form across tabs.** Tabs divide content into sections. Tabs never break up data entry. Give a form with several parts a stepper component (which walks the persona through numbered steps), not tabs. Never put the fields of one form, with one save button, on separate tabs. Each tab may hold the tab's own complete form, with the form's own save button. If a tab's form has unsaved changes, confirm with the persona before switching tabs. A panel asks the same way before closing.

**Use the tab component, keep the tab component's behavior, and do not add custom key handling.** The code library under the Recursica tab component decides how the keyboard works inside a set of tabs. For example, the code library decides whether the arrow keys or the Tab key move focus between tabs.

## Open questions

**Confirm with the user instead of choosing.** No house rule covers the topics below yet. See the never-guess rule in `recursica-skill-design-router`. Do not stretch a rule in this skill to fit the topics below.

- **Maximum depth.** The 7 ± 2 guideline covers the number of items in each level, not how many levels are acceptable.
- **Whether a dashboard or overview screen gets its own navigation item.** A dashboard with a navigation item follows the rule in the section "Order of navigation items".

## Out of scope

- **All color, visual design, and styling.** The Recursica components handle color, visual design and styling.
- **Keyboard interaction inside a component**: tab sets, trees and menus. The code library under each Recursica component decides the keyboard interaction.
- **Where global tools go and how global tools behave.** The global tools are search, notifications and the account menu. This skill rules only that global tools stay out of primary navigation.
- **Form layout, validation, saving, and steppers.** `recursica-skill-forms` covers form layout, validation, saving and steppers. This skill decides _that_ a form with several parts uses a stepper. `recursica-skill-stepper` decides how the stepper behaves.
- **Storing navigation state as a preference saved for the persona.** Routing covers the navigation state that needs restoring. Any approach beyond routing is a question of how the code is built.

## Pre-flight checklist

Check every item below before treating the navigation as done.

- [ ] The application uses a drawer or a sidebar for navigation, not both at once. `impact: low` `flexibility: 0.7`
- [ ] The application has no option to pin the drawer open. `impact: low` `flexibility: 0.8`
- [ ] Every view the persona can navigate to has its own route, reachable by URL. `impact: high` `flexibility: 0.2`
- [ ] Navigation adds entries to the browser history, and back and forward work correctly. `impact: high` `flexibility: 0.1`
- [ ] No modal or panel creates a history entry. Every panel, modal and tab has an address whenever possible. A confirmation modal has none. `impact: medium` `flexibility: 0.5`
- [ ] No tab state is kept as remembered UI state in place of a route. `impact: medium` `flexibility: 0.4`
- [ ] Each tab has its own sub-path under the route of the view that holds the tabs. `impact: medium` `flexibility: 0.5`
- [ ] No sidebar appears below the tablet breakpoint. `impact: medium` `flexibility: 0.4`
- [ ] Where the request says where the navigation goes, the navigation is there. Otherwise a top bar and a sidebar both pass. `impact: medium` `flexibility: 0.4`
- [ ] Each level holds about 7 ± 2 items, judged by label length and how complex the subject is. `impact: medium` `flexibility: 0.6`
- [ ] The item count holds for each role, after permissions hide items. `impact: medium` `flexibility: 0.6`
- [ ] The page where the persona starts is the first top-level item. The other items on each level follow in the order the persona uses the pages. Another order passes when the request, an earlier answer or a designer set the order. `impact: low` `flexibility: 0.6`
- [ ] Search, notifications, and the account menu are outside primary navigation. `impact: low` `flexibility: 0.7`
- [ ] Sub-navigation opens on click, not on hover. `impact: medium` `flexibility: 0.2`
- [ ] Clicking a primary item that has a landing page goes to the landing page and expands the item's sub-navigation. `impact: medium` `flexibility: 0.5`
- [ ] Clicking a primary item without a landing page expands the item in place. `impact: medium` `flexibility: 0.4`
- [ ] No accordion is nested inside another accordion unless the theme has a nesting option. `impact: medium` `flexibility: 0.5`
- [ ] Navigation structures with several levels use a tree. `impact: medium` `flexibility: 0.5`
- [ ] Navigation is marked up as a semantic ordered or unordered list. `impact: medium` `flexibility: 0.1`
- [ ] Top-level items with no sub-navigation are links the persona can go to directly. `impact: high` `flexibility: 0.1`
- [ ] Collapsible groups load collapsed, except the group containing the current page. `impact: medium` `flexibility: 0.5`
- [ ] Group labels are specific enough to choose between while the groups are collapsed. `impact: medium` `flexibility: 0.3`
- [ ] The active item uses the component's selected state. `impact: low` `flexibility: 0.2`
- [ ] The page itself shows the location through the page's heading hierarchy, breadcrumbs, or both. `impact: medium` `flexibility: 0.2`
- [ ] Navigation is hidden only where the navigation is used rarely, and stays visible where personas move between sections. `impact: medium` `flexibility: 0.5`
- [ ] The navigation has no icon-only rail and no icon-only primary navigation. Hidden navigation opens with text labels. `impact: medium` `flexibility: 0.7`
- [ ] Items the persona has no permission for are missing, not disabled. `impact: medium` `flexibility: 0.5`
- [ ] Items blocked by a condition the persona controls are disabled, and become enabled once the condition is fixed. `impact: medium` `flexibility: 0.3`
- [ ] Horizontal navigation does not wrap, does not scroll, and does not sit in a separate scrolling area. `impact: medium` `flexibility: 0.5`
- [ ] There is no overflow control, unless the persona can customize the navigation and chose to hide items. `impact: medium` `flexibility: 0.6`
- [ ] Tabs hold parts of one whole. No form spreads across tabs, and each form on a tab has the form's own save button. `impact: medium` `flexibility: 0.4`
- [ ] Switching away from a tab with unsaved changes asks the persona first. `impact: high` `flexibility: 0.4`
- [ ] Tab sets have no custom keyboard handling. `impact: medium` `flexibility: 0.2`
- [ ] Forms with several parts use a stepper. `impact: medium` `flexibility: 0.6`
- [ ] Open questions were asked about, not decided: the maximum depth, and whether a dashboard gets its own navigation item. `impact: medium` `flexibility: 0.0`
