---
name: recursica-skill-responsive-layout
description: House rules for layouts narrower than desktop — tablet and small breakpoints, the maximum content width, responsive reflow versus adaptive removal, what may be dropped, navigation patterns, panels and modals becoming pages, no native mobile patterns, and tables below tablet. Use when a layout must work on tablets, phones, or narrow screens. Not for panel, modal, or page at desktop — see recursica-skill-panels-modals.
license: MIT
metadata:
  author: hi@borderux.com
  version: 1.2.0
---

# Responsive layout below desktop

Treat each house rule as a constraint. The house rules below cover layouts as a viewport gets narrower than desktop size. The house rules are opinions, not neutral best practices.

The house rules assume **complex enterprise web applications, designed for desktop first**. The team rarely designs below desktop size. Most house applications are aimed at desktop, and many have no design below desktop at all. Narrow layouts are rare, so the rules below rely heavily on asking instead of assuming.

## The three governing principles

1. **Treat a layout below desktop size as a decision, not a default.** Desktop is assumed. Either design the narrower layout on purpose, or state openly that the narrower layout is unsupported. A narrower layout is never the accidental result of the code.
2. **A responsive layout rearranges content, and an adaptive layout removes content.** For example, a responsive layout stacks cards in one column. An adaptive layout leaves a table off a phone screen. To reflow is to rearrange content so the content fits the space. Both are strategies, and people forget the adaptive strategy. Most people never ask which parts of the interface could be taken out.
3. **Let how the product is used decide what changes, not the number of pixels.** How the product is used means three facts:

   - who holds the device
   - where the persona is
   - what the persona is trying to do

   The persona's workflow decides what changes. If the workflow is not known, confirm the workflow with the user.

## Questions to ask before choosing any pattern

**Get the answer to each question below at the start, not during review. Ask the user only when neither the request nor an earlier answer settles the question.** Get the answers before choosing the navigation pattern. The answers change which navigation pattern fits. Answers that arrive later mean fixing the navigation pattern afterward.

1. **Which devices, screen sizes and orientations does the product support?** The answer is specific to each application. Desktop is assumed. For example, a tablet held sideways is wider than a tablet held upright. If tablet or phone use is real, build tablet or phone support in from the beginning.
2. **What does "responsive" mean to this client?** The word "responsive" hides three different promises. One promise cannot be swapped for another:

   - **The layout does not break.** Content reflows, but nothing beyond the reflow was checked.
   - **The smaller size is a designed, checked experience.**
   - **Phones are actively not supported.**

   When neither the request nor an earlier answer says which promise applies, confirm with the user. Do not assume the designed, checked experience because that promise sounds the most professional.

3. **What range of viewports does the business have?** For example, a factory floor of old, narrow desktops differs from screens guaranteed to be wide.

   - On the old, narrow desktops, responsive design is about getting narrower.
   - On screens guaranteed to be wide, responsive design is about what happens as the viewport gets wider.

4. **What is the main way people give input?** Mouse and keyboard is assumed. Touch is possible even on desktop. Real applications also have stranger input methods than touch:

   - A capacitive touchscreen senses a bare finger.
   - A resistive touchscreen needs pressure.
   - Some personas wear gloves and cannot take the gloves off.
   - On a factory floor, a joystick can stand in for a mouse.

   Each input method leads to a different interaction pattern.

## Breakpoints

A breakpoint is the screen width at which the layout changes. Recursica has exactly three breakpoints: **desktop, tablet and small device.** The theme sets the width of each breakpoint. The theme's grid sets the columns that content lines up to.

| Breakpoint       | What the breakpoint is                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| **Desktop**      | The widest breakpoint. The theme's layout also sets the maximum width of the main content area            |
| **Tablet**       | The width below which sidebars and side columns go, panels become pages, and only a table that fits stays |
| **Small device** | A phone                                                                                                   |

**At the tablet breakpoint or wider, keep sidebars and side columns.** A wide screen has more width than height. For example, a tablet held sideways keeps a sidebar.

**Below the tablet breakpoint, change the layout in three ways:**

- Move the main navigation into a hamburger menu.
- Stack a side column under the main content.
- Turn a secondary navigation sidebar into a bar under the header.

The layout templates in `recursica-skill-layouts-and-templates` show each change at four sizes.

**Apply the maximum content width to the main content area, not to the whole page.** Viewports wider than the maximum content width are normal. On a wider viewport:

- Do not stretch the main content to fill the wider viewport.
- Headers, footers, and other sticky chrome (the header, navigation and footer around the content) are not limited by the maximum content width. The chrome may stretch across the full viewport.

See `recursica-skill-layouts-and-templates`.

## Responsive and adaptive layouts

**A responsive layout reflows.** Components move and rewrap, but the same components and content stay on the screen. For example, three cards in a row stack into one column.

**An adaptive layout changes what is on the screen.** An adaptive layout does not rearrange elements or switch styles. An adaptive layout shows a different element, or does not offer a feature at all. For example, cards become a carousel, or a table becomes a stacked list on a phone.

**Use both strategies below desktop.** Teams skip the adaptive strategy.

**A narrow layout must be adaptive as well as responsive.** Replacing an element is enough, such as a sidebar with a hamburger menu. Leaving out a feature needs the user's yes first, as the next section says.

## Content a narrow layout may drop

**Decide what a narrow layout drops from how the product is used, and from nothing else.** The width does not decide. Facts about the persona's situation decide which parts of the interface are worth keeping. For example:

- A persona on a tablet or a phone is probably not sitting at a desk.
- Switching between apps is much harder on a phone than on a laptop.

**No part of the interface is fixed in advance as droppable or as protected from being dropped.** The team was asked whether any type of information must never be dropped, in any context. The answer was no.

**Always confirm with the user what a narrow screen drops. NEVER decide alone what a narrow screen loses.** For example, confirm with the user before a phone layout leaves out an Export button. Raise each part a narrow screen would drop as a question, as `recursica-skill-design-router` says. An agent that quietly drops a feature on a phone has invented a house rule.

**If an element cannot be shown well at the narrow size, a narrow layout may hide the element completely.** A table is the standard example.

## Viewport, not container

**Base the adaptation on the width of the viewport, not the width of the container the content sits in.** The viewport width is a safer signal than the container width. No case was found where content should adapt to the container's width.

**Treat a small viewport on a large machine as a small viewport.** For example, a persona may run the application in a browser window that is not full screen. A persona may also run the application in a split view on a laptop. When a narrow window reaches a breakpoint, the breakpoint should take effect.

## Panels and modals that become pages

**Show a panel as a page below tablet size.** A panel is an overlay that keeps the page in view. The persona uses a panel to work beside the page the persona came from. A small device has no room to lay a panel over the page. On a small device, the panel no longer lets the persona work beside the page. `recursica-skill-panels-modals` owns the panel rule.

**Below tablet size, show a modal as a page only when the persona does work in the modal.**

- **Show a modal as a page when the modal holds a small workflow, a form, or detail editing.** An example is a modal that edits an order's shipping address.
- **Keep a confirmation as a modal.** "Are you sure you want to delete this?" is not work. A confirmation can show at any size with no problem.

**On a small screen, every element meant to sit on top of other content loses that purpose.** The content underneath the element cannot be seen anyway.

## Platform patterns

**NEVER adopt iOS or Android interaction patterns.** The iOS sheet (a panel that slides up from the bottom on iPhones) is the specific case. Android has no iOS sheet. A persona who does not use iOS finds the iOS sheet confusing, not familiar. The iOS sheet is a habit learned on one platform, not an established best practice.

**Keep the same interaction patterns the desktop application uses.** Do not introduce a new pattern only for:

- a small device
- an operating system
- the programming language the application is written in

**The exception to the platform-pattern rules is a mobile-first native product.** The native-product exception applies only when the user clearly says the product is a mobile-first native product. A mobile-first native product would be a very specific kind of product. Recursica is focused on web applications, not native apps.

## Horizontal scrolling

**Avoid horizontal scrolling wherever possible**, at every width.

**Only two components may scroll horizontally: a carousel, and a table as a last resort.** A carousel is a row of items the persona swipes or clicks through. Carousels are used far more on mobile than on desktop.

**If content runs past the edge, the layout MUST show that more content is hidden.** Show items partly cut off at the side, so the persona can see more items to scroll to. For example, a carousel shows two full cards and part of a third card. The partly cut-off items, sometimes called scent, show the persona that the content scrolls sideways. When content stops exactly at the edge, the persona cannot see that more content exists.

**Scroll a table horizontally only when nothing else works.** See `recursica-skill-tables`. No other case was found to need horizontal scrolling.

## Tables

**Below the tablet breakpoint, show a table only when all of the table's columns fit the screen width.** A table that would need sideways scrolling has too much data for the space. Show a stacked list of the table's records there instead.

**Solve a narrow table with a stacked list, not by making the table swipeable.** For example, a phone layout of the Orders page shows each order as a list item. Horizontal scrolling then never comes up for a table below tablet size. At tablet size and above, `recursica-skill-tables` allows horizontal scrolling in a table only as a last resort, when nothing else works.

## Touch and input

**The team does not design specifically for touch.** Touch does not belong only to sizes below desktop.

**Give an application one main input method, and apply the main input method to the whole application.**

- An application designed for touch is built around touch everywhere, including on desktop.
- Every other application is built around mouse and keyboard everywhere.
- Never build an application for touch at one breakpoint and for a pointer at another.

**Recursica components handle touch the same way Recursica components handle every other kind of input.** Touch handling is built into the components. The screen design does not need to handle touch.

**Decide for each design whether touch targets get bigger on smaller devices.** The touch target decision is not a rule of the Recursica design system.

**An interaction that depends on hover must have a way to work without hover.** A touch device has no hover at all. `recursica-skill-design-system-conventions` makes the hover rule absolute: no part of the interface may be reachable by hover alone.

## Navigation below the tablet breakpoint

**Below the tablet breakpoint, move the main navigation into a hamburger menu. Never show a sidebar there.** A sidebar on a narrow screen leaves almost no width for the content. At the tablet breakpoint or wider, a top bar and a sidebar both work.

**In the navigation that slides in, show both the icon and the text of each navigation item.** For example, show the Orders icon next to the word "Orders". A hidden navigation exists so the navigation items are clear once the navigation opens. See `recursica-skill-navigation`, which forbids collapsing a navigation down to icons alone.

**NEVER use a bottom navigation bar. Use the hamburger menu at every narrow width.** A bottom navigation bar is sometimes suggested instead of a hamburger menu for a very simple navigation. A bottom navigation bar is not a house pattern.

**Do not use an icon-only rail as an alternative below desktop.** An icon-only rail is still banned at every width. Everyone in the discussion agreed on two reasons:

- Without a hover state, no affordance (a visible cue that a control can be used, such as the underline on a link) says what the icons mean.
- Beyond a handful of icons, nobody remembers what the icons mean.

One real case is extreme: a rail of fifteen icons collapses to bare dots. Each dot is identified only on hover. If a rail pattern were ever used, every icon in the rail would need a label.

**Icons for specialized business concepts do not work.** For example, no icon clearly means "Reconciliation" or "Purchase order". Because business-concept icons do not work, an icon rail fails worst in enterprise software. See `recursica-skill-icon-semantics`.

**A drawer is a panel, except for the navigation drawer.** The words "drawer" and "panel" name the same component: an area that slides in.

- The navigation drawer, the menu a hamburger button opens, is not a panel. The drawer slides in like a panel, but holds the navigation and follows `recursica-skill-navigation`.
- A sidebar is not a drawer. A sidebar stays on the screen permanently, down the left side. A sidebar is the wide-screen alternative to a top navigation.

**Knowing that mobile use is coming should change which navigation pattern is chosen at the start.** The knowledge should change not only how the navigation collapses at the end.

## Signs that a narrow layout was designed

A designed narrow layout shows two good signs. A narrow layout with neither sign was not designed:

1. **Content areas reflow.** The classic check is whether cards stack when the viewport gets narrower.
2. **The way content is shown changes between tiers.** For example, cards on desktop become a carousel on mobile. The swap from cards to a carousel is the clearest sign that someone designed the narrow layout. Someone decided to show the content differently on mobile, instead of shrinking the same component to fit.

**A fixed-width layout that does not reflow at all was named the worst anti-pattern of all.** The persona gets a zoomed-out page with tiny text and lines far too long. The persona has to zoom in and scroll around to read the page.

## Set by the theme or the component

- **How a component handles touch.** Touch handling is built into the component.
- **The breakpoint widths and the layout grid.** The theme sets both.
- **The maximum content width.** The theme's layout sets the maximum content width.

## Out of scope

- **Choosing a panel, a modal, or a page at desktop width** — `recursica-skill-panels-modals`.
- **Navigation structure, item counts, and overflow at desktop** — `recursica-skill-navigation`.
- **Table columns, alignment, and which fields get a column** — `recursica-skill-tables`.
- **The page layout, the layout templates, where the chrome goes, and layering** — `recursica-skill-layouts-and-templates`.
- **Which icon means what** — `recursica-skill-icon-semantics`.
- **Designing native applications.** Recursica is aimed at web applications.

## Open questions

- **An icon rail on tablet specifically.** An icon rail on tablet was suggested as a middle option, and the team pushed back. The ban on icon-only navigation stands. The team has not approved a tablet rail.
- **Which components have a defined look below desktop at all.** Only the panel, the table, and the swap from cards to a carousel were named.
- **Whether a carousel exists in the component inventory.** The carousel is named as the approved horizontally scrolling component, and as the mobile replacement for cards. Confirm the carousel exists before planning around a carousel.
- **Whether the tablet and small-device tiers each get a separate design**, or one narrow design serves both.

## Pre-flight checklist

- [ ] Support below desktop is a decision, not an assumption. `impact: medium` `flexibility: 0.0`
- [ ] The request, an earlier answer or the user says which of the three promises of "responsive" applies. `impact: medium` `flexibility: 0.0`
- [ ] The request, an earlier answer or the user says which devices, screen sizes and orientations the product supports. `impact: medium` `flexibility: 0.0`
- [ ] The navigation pattern was chosen after tablet and phone use was known. `impact: medium` `flexibility: 0.0`
- [ ] The range of viewports and the main input method come from the request or an answer, not from assuming. `impact: medium` `flexibility: 0.0`
- [ ] The component uses the theme-defined breakpoints, without hard‑coded values. `impact: low` `flexibility: 0.2`
- [ ] The main content area stops at the maximum content width. The chrome may stretch wider. `impact: low` `flexibility: 0.4`
- [ ] The narrow layout is adaptive as well as responsive. At least one element is replaced or removed, not only rewrapped. `impact: medium` `flexibility: 0.5`
- [ ] Every dropped part of the interface was raised first. `impact: medium` `flexibility: 0.0`
- [ ] No feature disappears at a breakpoint without notice. `impact: medium` `flexibility: 0.0`
- [ ] Adaptation is based on the viewport width, never on the container width. `impact: low` `flexibility: 0.6`
- [ ] Panels open as pages below tablet size. `impact: medium` `flexibility: 0.4`
- [ ] Modals where work is done become pages, and confirmations stay modals. `impact: medium` `flexibility: 0.5`
- [ ] The layout has no iOS or Android pattern, and no interaction pattern exists only below desktop. `impact: medium` `flexibility: 0.6`
- [ ] Horizontal scrolling appears only in a carousel, or in a table as a last resort when nothing else works. `impact: medium` `flexibility: 0.3`
- [ ] Content that runs past the edge shows items partly cut off at the side. `impact: medium` `flexibility: 0.3`
- [ ] Below the tablet breakpoint, a table appears only when all of the table's columns fit the screen width. `impact: medium` `flexibility: 0.5`
- [ ] A single main input method is specified for the entire application. `impact: medium` `flexibility: 0.5`
- [ ] No part of the interface is reachable by hover alone. `impact: high` `flexibility: 0.1`
- [ ] Below the tablet breakpoint, the main navigation sits in a hamburger menu. The menu shows the icon and the text of each item. `impact: medium` `flexibility: 0.2`
- [ ] Below the tablet breakpoint, no sidebar remains. Side columns stack under the main content. A secondary navigation sidebar becomes a bar under the header. `impact: medium` `flexibility: 0.5`
- [ ] No icon-only rail and no bottom navigation bar appear at any width. `impact: medium` `flexibility: 0.2`
- [ ] Content areas reflow, and cards, if any, stack or turn into a carousel. No fixed-width content fails to reflow. `impact: high` `flexibility: 0.2`
- [ ] Open questions were asked about, not decided: an icon rail on tablet, which components have a defined look below desktop, whether a carousel exists, separate tablet or small-device designs. `impact: medium` `flexibility: 0.0`
