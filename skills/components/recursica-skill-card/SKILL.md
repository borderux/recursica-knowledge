---
name: recursica-skill-card
description: Rules for the Recursica card — the five tests a card set must pass, why many items is a table and one object is not a card, never a form in a card, and using space instead of a container. Use before wrapping content in a card, tile, or box. Not for tabular sets — see recursica-skill-tables.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.2.0
---

# Card

A card separates one repeating object from the object's peers (objects of the same kind, such as rows in a list). For example, a card shows one product in a list of six products. The cards that show one list form a card set. A card is not a container for grouping any content.

**Group content with space. Draw a boundary, such as a card's border, only around repeated items.** Too many cards is the most common mistake. Generated screens end up with boxes inside boxes, because a card looks like a safe way to group content. A card is not a safe way to group content.

## Five tests for a card

**Use a card only when all five tests pass.**

1. **Plurality.** The screen shows more than one object of the same kind, such as several products. Each object is one item. A single object is never a card.
2. **Finite and small.** The items form a short list with a fixed end, such as the three plans on a pricing page. Show a high plurality (a large number of items of the same kind) in a table.
3. **Repetition.** Every item has the same kinds of information, in the same arrangement. For example, every item shows a photo, a name and a price.
4. **A graphic.** Each item contains a graphic, such as a chart, an image or a photograph. Show data that is only text and numbers in a table.
5. **Separate, but together.** The persona needs to see each item as clearly separate from the other items. The persona also needs to see all the items as one group of the same kind of object.

**If any test fails, do not use a card.** Use a table or spacing instead, depending on which test failed.

**Test 4 has one exception, the aesthetic exception, and tests 1, 2, 3 and 5 have no exception.**

## The aesthetic exception

**A short list of repeating items with a fixed end may use cards with no graphic, when cards look better.** For example, three pricing plans that show only text and prices may be cards. This exception is called the aesthetic exception. No other card rule has an exception for looks.

- **The aesthetic exception waives test 4 only.** A high plurality still goes in a table. A single object is still not a card. A form is still never a card.
- **Use the aesthetic exception only occasionally.** If most card sets in an application use the exception, the exception has become the normal case. Then the reasoning about cards in that application has gone wrong.
- **State when a card set uses the aesthetic exception.** Say that the cards were chosen for looks, not as the default. Stating the choice keeps the choice visible and rare.

## When to use a card

- **The screen shows several repeating objects of the same type, and each object has the same kinds of information.** Examples are several products, several records or several search results.
- **Peer objects would otherwise be hard to tell apart.** A persona could misread where one object ends and the next object begins. For example, the persona could misread where one product ends and the next product begins.
- **Each item has a chart or an image that a table row could not show clearly.**

## When not to use a card

| Instead of a card                                                          | Use                                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A high plurality of items, a list with no fixed end, or a list that grows  | **A table**, with no exception. See `recursica-skill-tables`.                                          |
| Only data, meaning text and numbers with no graphic                        | **A table**, or cards chosen on purpose under the aesthetic exception                                  |
| The properties of one object                                               | A detail view or a form                                                                                |
| A form, a form section, or a single form control                           | No container. **Never a card.** See "Forms in cards" below.                                            |
| A region of a page that needs to look like one unit                        | White space and type hierarchy, with no box                                                            |
| A chart or a table, wrapped in a card only "to contain" the chart or table | Not a card. Use no container, or a container with a layer when the region needs a separate background. |
| A list of names or files that are all alike                                | A list                                                                                                 |
| An object too complex to summarize                                         | A separate page for the object, not a taller card                                                      |

**Never nest a card inside a card, and never build a whole screen out of cards.** A dashboard is a fixed layout with an order of importance. Each dashboard item sits in a container with a layer. Use cards only for a set of items that passes the five tests. A dashboard is not a grid of equally weighted boxes. See `recursica-skill-dashboards`.

## Forms in cards

**A card MUST NOT hold a form, a form section, or any single form control. The rule has no exception.** For example, a card never holds even one text field or one checkbox.

The rule follows from the five tests. A form shows the properties of one object, such as one customer's name, email and address. A form is not a list of repeating peers. A card's boundary around a form has no other object to separate the form from. `recursica-skill-forms` sets the form layout. The field components include the spacing that the form layout calls for.

## Spacing instead of cards

**If the five tests fail and content still needs grouping, use the three tools below, in the order listed.**

1. **White space.** Distance is the main way to group content. Put related items closer together than unrelated items.
2. **Type hierarchy.** A heading starts a group and shows the group's rank, such as a section or a subsection. The heading needs no drawn element, such as a line or a box.
3. **Layout structure.** The design system's layouts, grids and gutters (the gaps between columns and regions) place regions relative to each other.

## Variants

**Use only the card variants and options that the knowledge MCP server lists for the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes).** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

The rules below describe each option by the option's role, not by the option's name. The names in the standard UI kit (the unchanged UI kit in the official Recursica release) and on the design-system website are examples only.

- **A card can have a header, a content area, sections and a footer.** The header can hold an optional button, called the header button. A divider separates the sections.
- **A card can have a raised style or an outlined style.** The design-system website calls the two styles Elevation and Outline. Use the style choice only when the theme lists the style choice. Otherwise, confirm with the user.
- **Do not choose between the raised style and the outlined style at random.** No rule says where to use each style. See "Open questions".
- **A card can have a graphic slot.** A graphic slot holds the graphic that test 4 requires, such as an image or a chart.
  - The graphic slot sits above the card's content or below the card's content. A card can also have no graphic slot.
  - The website calls the three options Top, Bottom and None.
  - Use the graphic slot choice only when the theme lists the graphic slot choice. Otherwise, confirm with the user.
  - A card under the aesthetic exception has no graphic slot.
- **If the theme has a size variant, use the size variant.** Otherwise, do not build a wide card and a narrow card as variants.
- **A card is not a control.** When a card is a link or holds a link, see the rules for links under "Accessibility".

**A card sits on a layer (a numbered background level, 0 to 3, that sets the colors of the components on that level). A card is not a replacement for a layer.** A layer sets the background and the design values for an area of the screen. A card is the boundary around one object in a set of repeating peers. See `recursica-skill-layers`.

## Rules

**Give every card in a card set the same layout.** Show the same fields in every card, in the same order and the same slots. For example, every product card shows the photo, then the name, then the price. When the cards in a card set differ, the objects are probably not peers.

**Name the specific item in the card header**, not the category and not a field label. For example, write "Blue desk lamp", not "Product" or "Name".

**Put a card's actions in one area at most.** A card can have a header button and a footer. A card with actions in three places has too many places for actions.

**Do not put a table inside a card**, and do not put a card inside a table cell.

**Never use a card's padding to lay out content.** Use the page layout to move content away from an edge.

**Put a badge on a card in the upper-right corner.** `recursica-skill-badges-chips` sets the badge placement rule.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

**A screen reader must announce a card set as one list of objects.** The two failures below matter:

- A screen reader announces the card set as one long run of text, with no boundary between cards.
- A persona using a keyboard cannot activate a clickable card. Or the card's click area blocks the controls inside the card, such as a button.

### Screen readers

- **Announce a card set as a list, with the number of cards.** The cards in a card set are peers. A persona using a screen reader needs to know how many cards the list holds, such as six. The persona also needs to know which card the persona is on, such as the second of six.
- **Start every card with a heading**, at the same heading level in every card of the card set. The headings let the persona jump from card to card instead of reading every word.
- **The reading order must match the visual order.** If the graphic slot is at the top of the card, put the graphic slot first in the reading order.
- **Give an image in the graphic slot alternative text, or mark the image clearly as decorative.** A screen reader announces an unlabeled image as "graphic" in every card, and the word tells the persona nothing. A meaningful image with no alternative text loses information.
- **A chart in the graphic slot is not accessible alone.** `recursica-skill-data-visualization` requires a data table with every chart. The data table makes a chart card usable.
- **Do not rely on the card's border or elevation to show where a card ends.** The border or the elevation separates the objects only visually. In code, the list structure and the headings must separate the objects.
- **Name the object in every repeated control.** For example, five cards that each hold an "Edit" control give five identical announcements. Fix the announcement in one of two ways:
  - Put the item in the control's name, such as "Edit Blue desk lamp".
  - Give the item as context in the card's code. For example, an `aria-describedby` on the control can point to the card's heading.

### Keyboard and non-mouse navigation

- **A card the persona cannot act on is not a tab stop** (a place the Tab key lands). Do not give a static card a `tabindex` or a click handler.
- **If the whole card is a link, the card must hold no other element the persona can act on.** A button inside a clickable card gives a persona using a keyboard two overlapping targets. The persona cannot tell what a press activates. For example, a card that opens a product page cannot also hold an "Add to cart" button. `recursica-skill-tables` applies the same reasoning to clickable table rows.
- **Prefer making the card's heading the link, instead of the whole card.** The heading gives the link a real name. A link the size of the card is announced with every word in the card.
- **Never make any element appear on hover.** Personas using a keyboard or touch cannot reach an action that appears only when the pointer is over a card. Keep every card action visible, or put the action in a menu the persona can reach.
- **The tab order moves card by card**, in the visual order, not column by column against the layout.

## Styling set by tokens

**Never set or override the card's styling.** The theme sets every visual property of the card, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the card's look. If the design needs a look the theme does not give, report the missing look as a gap. See `recursica-skill-design-router`.

## Related skills

- `recursica-skill-design-system-conventions` — the general convention to group content with space, not with boxes.
- `recursica-skill-tables` — the alternative whenever a list has a high plurality or holds only data, and the rule for clickable table rows.
- `recursica-skill-dashboards` — why a grid of equally weighted cards has no hierarchy, and what to build instead.
- `recursica-skill-forms` — form layout, and the spacing the field components include.
- `recursica-skill-badges-chips` — where a badge or a chip goes on a card.
- `recursica-skill-data-visualization` — the chart in the graphic slot, and the data table every chart requires.

## Open questions

- **When the raised style applies, and when the outlined style applies.** The website calls the two styles Elevation and Outline. No rule says where to use either style. Confirm with the user before relying on either style.
- **How many cards count as a "small and finite" card set.** The limit is a judgment, not a number.
- **Card layout across breakpoints**, meaning how many cards fit across the screen, and what happens below desktop size.
- **Whether a persona may select a card** as part of a multi-select, and what the selected state looks like. Confirm with the user only when the theme has no selected state.
- **The empty state of a card set**, meaning what a card set shows with one card or no cards.
- **Whether the header button and the footer may both be used** in the same card.

## Pre-flight checklist

- [ ] All five tests pass, or the card set uses the aesthetic exception and is labeled a choice made for looks. `impact: medium`
- [ ] A high plurality went to a table, and a single object did not become a card. `impact: medium`
- [ ] No form, form section, or form control is inside a card. `impact: low`
- [ ] No card is nested inside a card, and the screen is not built out of cards. `impact: medium`
- [ ] No region has a box around the region where white space and type hierarchy could group the region instead. `impact: low`
- [ ] Every card in the card set has the same layout, and each card header names the specific item. `impact: medium`
- [ ] The card set is announced as a list with the number of cards. `impact: medium`
- [ ] Each card starts with a heading at the same level. `impact: medium`
- [ ] The reading order matches the visual order, and every image in a slot has alternative text or is marked decorative. `impact: high`
- [ ] Every chart in a slot has a data table. `impact: high`
- [ ] Every repeated control names the control's object. `impact: high`
- [ ] No static card is a tab stop, and a clickable card contains no other element the persona can act on. `impact: high`
- [ ] Every card variant, option and state is one the theme lists, and no variant or option is invented. `impact: low`
- [ ] No styling is set or overridden on the card. `impact: low`
- [ ] No container or spacer is added to change the card's look. `impact: low`
- [ ] Open questions were asked about, not decided: the raised style versus the outlined style, how many cards make a small finite card set, card layout across breakpoints, selectable cards, the empty state of a card set, the header button with the footer in one card. `impact: medium`
