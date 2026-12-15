---
name: recursica-skill-loader
description: Rules for the Recursica loader, a spinner — when a wait needs a loader, sizes, the text that must go with the loader, and announcing the start and end of a wait. Use for loading states, regions still loading, and actions still running. Not for the result of the wait — see recursica-skill-toast.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# Loader

A loader shows that work is still in progress. A loader cannot show how much of the work is done, or how much time is left.

## When to use a loader

- The persona waits for an operation of unknown length, such as loading data or a recalculation. A submit action shows the wait in the submit button instead. See `recursica-skill-button`.
- One region of a page is still loading, and every other region of the page has loaded. The most common example is a dashboard whose widgets load at different speeds. A spinner is most useful in this case:

  - Show the content that has arrived.
  - Put a spinner in each region that is still loading.
  - Do not hide the whole page until every region loads.

- The wait is long enough for the persona to notice. If the operation will take more than about 3 seconds, show a loading indicator. `recursica-skill-feedback-messaging` sets the 3-second threshold. A spinner for a shorter wait flashes on and off and looks like a glitch.
- One region is loading, such as a card, a panel, or a modal. The loader can cover only that region, not the whole screen.

## When not to use a loader

| Situation                                              | Use instead                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The amount of work or the percentage done is known     | If the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes) has a determinate variant (one that shows how much is done), use the determinate variant. Otherwise, show nothing in place of the loader. Report that the screen needs a progress indicator, and see the open questions. |
| The operation finishes in under about 3 seconds        | Show no loading indicator. A spinner that flashes on and off distracts the persona more than the wait does.                                                                                                                                                                                                                                                          |
| The wait is over, and the screen must state the result | Text in the place where the result appears, or a toast for a global result. See `recursica-skill-toast`.                                                                                                                                                                                                                                                             |
| No data exists, and no data ever existed               | An empty state with content in the empty state, never a blank area. A dashboard never shows an empty state. See `recursica-skill-dashboards`.                                                                                                                                                                                                                        |
| A skeleton screen shown before the content             | **Nothing. Skeleton screens and ghost text are forbidden outright.** See "Variants" below.                                                                                                                                                                                                                                                                           |
| The operation failed                                   | An error message. Stop the spinner and say what happened.                                                                                                                                                                                                                                                                                                            |

**A loader is not an empty state, and not an error state.** A spinner that keeps turning after a request failed tells the persona the app is still trying. In fact, the app has stopped trying.

## Variants

**Use only the loader variants and options that the knowledge MCP server lists for the theme.** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant, an option, a type, or a state.

Each option below is described by role, such as "the largest size". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **In the standard UI kit, a loader is an indeterminate spinner.** An indeterminate spinner shows that work is happening, but not how much of the work is done. The indeterminate spinner is the most important fact about the loader.
- **In the standard UI kit, a loader has three sizes: `small`, `default`, and `large`.** Use the size names from the UI kit (the token file, `recursica_ui-kit.json`, that says which variants and states each component has). The code also uses the UI kit's size names. Each of the two adapters (the Recursica component library for one framework, such as Mantine or Angular Material) also accepts `sm`, `md`, and `lg` for the three sizes. `sm`, `md`, and `lg` work today, but the design system is specified in the UI kit's names. Only the design-system website shows sizes named xs, sm, and md.
- **If the theme has a determinate variant, use the determinate variant to show progress.** Without a determinate variant, a loader cannot show how far along the work is. Do not show progress in any other form, such as "45%". Report that the screen needs a progress indicator, and see the open questions.
- **Do not show an estimated time left, such as "About 2 minutes left".** A spinner cannot show how long the work will take.
- **If the theme has a slot for a label or text, put the loader's text in the theme's label slot.** Otherwise, place the text as a separate element.
- **If the theme gives the loader a shimmer, progress bar or type variant, use that loader variant.** The variant is part of the loader, not a separate progress component.
- **Never use a skeleton screen, even when the theme lists a skeleton screen.** Skeleton screens are forbidden outright. A skeleton screen shows gray placeholder shapes where content will appear. A skeleton screen is also called a skeleton loader or ghost elements. A skeleton screen is a loading indicator, like a spinner. The persona has to work out what the gray shapes are. The gray shapes tell the persona nothing about the content. `recursica-skill-layouts-and-templates` sets the rule: a loading page shows nothing until the page shows content.
- **Both adapters offer three loader types: Oval, Bars, and Dots.** All three types are available.

  - Use Oval, the default type in both adapters, unless a reason calls for a different type.
  - Do not use the type to signal any meaning.
  - Get the name of the type setting in code from the knowledge MCP server.

  Each adapter has a type setting for the three types. Each adapter styles each type, not the UI kit, so a type may look different in each adapter.

- **Only the design-system website shows a track for total progress and an indicator for the percentage done.** See the open questions.

## Rules

**Always show text with the loader, and make the text say what is happening.** Write "Loading invoices", not "Loading". If the theme has no label slot, place the text beside the loader or below the loader. The text tells the persona what the wait is for. The spinner only shows that a wait is underway.

**Show the loader only over the region that is loading.** Do not cover the whole screen while one card loads. Use a loader across the whole screen only for a wait that affects the whole screen.

**Do not show a loader for a wait under about 3 seconds.** Delay the loader, or leave the loader out. A spinner that appears and disappears at once distracts the persona. The spinner also makes a fast operation feel slower than the operation was. `recursica-skill-feedback-messaging` sets the 3-second threshold.

**Never let the spinning motion be the only signal.** `recursica-skill-design-system-conventions` forbids showing meaning in a single channel (color, shape, position or text, each a separate signal). The persona loses the animation more easily than any other channel:

- A screen reader cannot report the animation.
- The animation disappears when motion is reduced.
- A screenshot cannot show the animation.

The text with the loader is the second channel.

**Follow the operating system's reduced-motion setting** (a setting that asks for less animation). When motion is reduced or removed, two signals must still tell the persona about the wait without the animation:

- the text with the loader
- the screen reader announcement

**Keep the space the content will fill.** For example, a loading table keeps the height the rows will take. A loader smaller than the content makes the layout jump when the content arrives. The persona then loses the reading position in the text.

**Show one loader per loading region.** Do not nest loaders or stack loaders. Do not show a loader for a region inside a loader for the page.

**Do not leave a control usable behind a loader.** While a submit action is running, the control that started the submit action must not accept a second click. For example, a Save button that started saving a form must not accept a second click.

**Do not use a spinner to suggest that the data updates live.** When a dashboard's components refresh on different schedules, `recursica-skill-dashboards` requires text that says how up to date each component's data is. An example is "Updated 5 minutes ago".

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

A spinner is only animation. A persona using a screen reader knows a spinner is showing only when the app announces the spinner. The most common failure is a wait that starts and ends with no announcement. The persona then never learns that a wait started or ended. A control the keyboard cannot reach is a less common failure.

### Screen readers

- **Announce that loading has started, and announce that the content has arrived.** Both announcements are required. Apps most often skip the announcement that the content has arrived. When a spinner appears and disappears with no announcement, the persona never learns there was a wait or a result.
- **Say what is loading, and what arrived.** Announce "Loading invoices", then "24 invoices loaded". Do not announce only "Loading" or "Loader".
- **Announce the start and the end of loading politely, never assertively.** A polite announcement waits for a pause instead of interrupting. The announcement must not interrupt what the persona is reading or typing. The persona does not need to know at once that a wait started or finished. See `recursica-skill-live-regions`.
- **Put the live region (an area of the page that a screen reader announces automatically when the area's content changes) on the page before the loader appears.** The live region makes the announcement. A screen reader often never announces a live region added at the same moment as the live region's message.
- **Never announce progress that is not known.** Without a determinate variant, the app has no percentage, no step count, and no time estimate to report. Do not make up a percentage, a step count, or a time estimate.
- **The spinning motion tells assistive technology nothing.** The motion is a single visual channel. `recursica-skill-design-system-conventions` requires a second channel, which for a loader is the text and the announcement.
- **Do not announce every check, retry, or refresh.** A region that reloads on a schedule must not announce each reload. Announce only the changes the persona needs to know about.
- **If a load fails, announce the failure.** When a spinner disappears with no message, the persona assumes the load succeeded. `recursica-skill-live-regions` sets the priority of a failure announcement.

### Keyboard and non-mouse navigation

- **Never put focus on a loader.** A loader is not a control. Give the loader no `tabindex`, no click action, and no code that moves focus to the loader. When an element with focus disappears, the persona's place on the page is lost.
- **Never leave focus on a control that has disappeared behind the loader.** Before the control is removed or covered, move focus to an element that stays on the page. Otherwise, focus falls to the page body, and the persona's place on the page is lost entirely.
- **When a region's content is replaced, keep the persona's place.** If focus was inside the region when the content arrives, move focus to the region's heading or first interactive element. Never move focus to the top of the page.
- **Do not trap the keyboard behind a loader.** The following content must not stay behind the spinner as tab stops (places the Tab key lands) the persona can neither see nor hear:

  - content under the loader
  - content that has not arrived yet

- **Never show content the persona needs only on hover.** Above all, the text that says what is loading must stay visible.

## Styling set by tokens

**Never set or override the loader's styling.** The theme sets every visual property of the loader, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the loader's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. See `recursica-skill-design-router`.

**Never change the spinner's animation.** The theme sets the spinner's animation.

## Related skills

- `recursica-skill-design-system-conventions` — never showing meaning in a single channel, and one behavioral mode per application.
- `recursica-skill-dashboards` — the ban on shipping an empty dashboard. The dashboards skill covers text on how up to date each component's data is, for components on different refresh schedules.
- `recursica-skill-tables` — a loading table shows the loader by default. The tables skill lists error states for a table, including partial failure, as a topic no skill owns.
- `recursica-skill-buttons-links` — the button that starts any action shows the loading state while the action runs.
- `recursica-skill-live-regions` — announcing that loading started and finished, and what the app must cover beyond the loader's own announcement.

### Only if used on the same screen

- `recursica-skill-toast` — stating the result once the wait is over.

## Open questions

- **Showing progress.** The user decides how a wait of known length shows progress. Do not assemble a progress indicator from other parts. Do not name a separate progress component as if the theme had a progress component. If progress must be shown, confirm with the user instead of building a progress indicator. Confirm with the user only when the theme has no determinate variant.
- **Whether the loader may have a label.** Without a label slot, the app places the text beside the loader. No rule says where the text goes relative to the spinner. Confirm with the user only when the theme has no label slot.
- **Whether the three adapter loader types may be used.** Oval, Bars, and Dots are the three values of a type setting in both adapters. The question covers how each type looks and when to use each type. Only the design-system website shows a progress track. Confirm with the user before relying on a type other than the default. Confirm with the user only when the theme has no type variant.
- **When a spinner for the whole page is called for, instead of an empty page.** The threshold for showing a loader is about three seconds. The clearest case for a spinner is one region still loading on a page that has otherwise loaded. No rule says where a region ends and the whole page begins.
- **Loading and error states for a table**, including partial failure. `recursica-skill-tables` settles the loading state: a loading table shows the loader by default. `recursica-skill-tables` lists error states for a table as a topic no skill owns.
- **Whether the loader itself is delayed.** The 3-second threshold decides whether a wait needs a loader at all. No rule says whether the spinner also waits 3 seconds before appearing. No rule says whether the spinner appears at once for an operation expected to take longer.
- **Which size to use in which region that holds content.** A page, a panel, and a modal are each a region that holds content. No rule says whether a wait across the whole screen uses the largest size, or a different choice entirely. The largest size is `large` in the standard UI kit.

## Pre-flight checklist

- [ ] The persona waits for an operation of unknown length that takes longer than about 3 seconds. No shorter wait shows a loader. `impact: medium`
- [ ] The loader covers only the region that is loading, and the region has only one loader. `impact: medium`
- [ ] Text beside the loader says what is happening, and names what is loading. `impact: medium`
- [ ] The app claims no time estimate. The app claims no progress or percentage, unless the theme's determinate variant shows the progress. `impact: high`
- [ ] The spinning motion is not the only signal, and the screen respects the reduced-motion setting. `impact: high`
- [ ] The loader keeps the space the content will fill, so the layout does not jump when the content arrives. `impact: medium`
- [ ] The start and the end of loading are both announced politely. The announcements come from a live region that was on the page before the loader appeared. `impact: high`
- [ ] A failure stops the spinner and is announced as a failure, not left silent. `impact: high`
- [ ] Checks and retries are not announced on every cycle. `impact: medium`
- [ ] Focus is never put on the loader, and never left on a control that disappeared behind the loader. `impact: high`
- [ ] After a region's content is replaced, focus lands in the new content, not at the top of the page. `impact: high`
- [ ] Content under the loader, and content that has not arrived, is not left as hidden tab stops. `impact: high`
- [ ] The text that says what is loading does not appear only on hover. `impact: medium`
- [ ] The focus ring on the controls around the loader is intact. `impact: high`
- [ ] Every loader size is one the theme's UI kit lists, such as `small`, `default`, or `large` in the standard UI kit. No type, label, track, skeleton screen, or determinate variant is invented. `impact: low`
- [ ] No styling is set or overridden on the loader. No container or spacer is added to change the loader's look. `impact: low`
- [ ] The spinner's animation is not changed. `impact: low`
- [ ] Open questions were asked about, not decided: showing progress, a label on the loader, the three adapter loader types, a spinner for the whole page, loading and error states for a table, delaying the loader, and which size to use in which region that holds content. `impact: medium`
