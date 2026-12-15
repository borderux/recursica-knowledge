---
name: recursica-skill-tree
description: Rules for the Recursica tree — when data is a real hierarchy, collapsed by default, depth limits, why indentation alone is not enough, and tree keyboard and screen-reader behavior. Use for folder structures, category trees, and nested lists. Not for flat records — see recursica-skill-table; not for single-level sections — see recursica-skill-accordion.
license: MIT
metadata:
  author: hi@borderux.com
  version: 0.3.0
---

# Tree

A tree shows items inside other items, such as folders inside folders. A parent item holds child items. The persona opens a parent item to see the parent item's children. The persona opens only the parent items the persona needs.

## When to use a tree

- **The data is a true hierarchy.** The meaning of a node (one item in the tree) depends on the node's parent. For example, a folder sits inside a folder, or a category sits inside a category. A "2026" folder inside "Invoices" holds the invoices from 2026.
- **The hierarchy goes deeper than two levels, or the depth varies.** A hierarchy that is only ever two levels deep is an accordion.
- **The depth of the hierarchy varies, and the persona needs to see where an item sits in the hierarchy.** For example, the persona needs to know that a file sits in "Invoices", then "2026". Knowing only that an item exists is not enough for the persona.
- **The persona is exploring, not comparing.** A tree helps the persona find one item. A table helps the persona compare many items.
- **Content must show and hide at more than one level.** For example, a section opens to show subsections, and a subsection opens to show pages. `recursica-skill-navigation` states that an accordion has one level unless the theme (the design a designer sets in Theme Forge: the token values, the components, and each component's variants, states and sizes) has a nesting option. When the content has several levels, use a tree.

## When not to use a tree

| Situation                                                                                                         | Use instead                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The records are peers (objects of the same kind, such as rows in a list), with no parent records or child records | A table. See `recursica-skill-table`.                                                                                                                          |
| Sections of content are stacked at one level, such as the questions on a help page                                | An accordion. See `recursica-skill-accordion`.                                                                                                                 |
| The persona moves between areas of the application, such as Orders and Settings                                   | Navigation. See `recursica-skill-navigation`.                                                                                                                  |
| The persona chooses one value in a form, and the values form a hierarchy, such as product categories              | A dropdown or an autocomplete, unless the hierarchy itself is the point of the choice. Confirm with the user whether the hierarchy is the point of the choice. |
| The hierarchy is only ever two levels deep                                                                        | An accordion. See `recursica-skill-accordion`.                                                                                                                 |
| The persona moves items between two sets                                                                          | A transfer list. See `recursica-skill-transfer-list`.                                                                                                          |

**When no item has children, the data is not a tree.** Flat data shown in a tree is a list with indentation that means nothing.

## Variants

**Use only the tree variants and options that the knowledge MCP server lists for the theme.** A designer can add variants and options in Theme Forge, so each theme can differ. Get the list with the server's `component_api` tool, and use the names the code uses. Never invent a variant or an option.

The rules below describe each variant and option by role, such as "the selected option". The names in the standard UI kit (the unchanged UI kit in the official Recursica release) are examples only.

- **A node is selected or not selected.** In the standard UI kit, the variant is `selection-states`, with the options `unselected` and `selected`.
- **A node's expand control is separate from the node's label.** The expand control opens and closes the node. Selecting a node and expanding a node are different actions, with a mouse and with the keyboard. The two actions differ because the expand control is separate from the label.
- **If the theme has an expanded state or a collapsed state, use the theme's state.** Otherwise, do not invent a rotation or a second icon token (a named design value, such as a color or a size, set by the design system) to show an open node. See "Open questions".

## Rules

**Show every node collapsed by default.** Open only the nodes the persona needs for the current task.

- `recursica-skill-navigation` sets the collapsed-by-default rule for trees and accordions.
- Opening every node adds no value, because the parent node labels then have no reason to exist.

**Let the data set how many nodes each level shows.** Sort the nodes at each level so the persona can scan the nodes. A tree is for finding one item, and the 7 ± 2 guideline does not apply to finding. A level that grows very long can be grouped one level deeper. See chunking in `recursica-skill-working-memory`.

**Label a node with what the node is, not where the node sits.** Do not label a node "Level 2". Name what the node is instead, such as "Invoices". Do not add numbers that repeat the node's place in the nesting, such as "2.3.1".

**A node label must be clear enough to choose the node while the node's children are hidden.** For example, a node labeled "Misc" makes the persona open the node to learn what the node holds. If the persona has to expand a node to learn what the node holds, rewrite the label.

**Use a tree for a real hierarchy, and an accordion for showing and hiding sections at one level.** For example, a folder structure uses a tree, and the questions on a help page use an accordion. `recursica-skill-navigation` states that an accordion has one level unless the theme has a nesting option. The navigation skill also states that content with several levels uses a tree.

- Never nest an accordion to look like a tree.
- Never put a tree inside an accordion panel.
- If the sections are peers at one level, use an accordion. See `recursica-skill-accordion`.

The choice between a tree and an accordion is settled. Every case is one or the other.

**Do not put a form, a table, or a card inside a tree node.** A node is a label, not a container.

**Do not calculate indentation by hand.** The theme sets how far each level of the tree is indented.

**Never show depth with indentation alone.** Indentation is one visual channel (color, shape, position or text, each a separate signal). `recursica-skill-design-system-conventions` requires a second channel. In a tree, the second channel is each node's level, set in the code.

**In a tree used for navigation, make every node that has a page a link with a real URL.** A parent node with no page expands in place, as `recursica-skill-navigation` says. The tree follows `recursica-skill-navigation`, including the rule that a sub-level opens on click, never on hover.

## Accessibility

The rules below add to the accessibility baseline in `recursica-skill-design-system-conventions`, including the focus ring, which every Recursica component follows.

The tree has the most specific keyboard rules of any component, and the keyboard rules most often ignored. A persona using a keyboard or a screen reader cannot use a tree of clickable nested `div` elements. A tree built that way has no level, no expand state, and no keyboard access.

### Screen readers

- **A screen reader must announce the tree as a tree, and each node as a tree item.** The nesting must be real structure in the code, not only indentation on screen.
- **Each node must report the node's level, and the node's position among the nodes at the same level**, as in "level 3, 2 of 7". A persona using a screen reader cannot see indentation. Without the level and the position, the persona cannot tell where the current node sits in the tree.
- **A node with children must report whether the node is expanded or collapsed.** A node with no children must not report that the node can expand.
- **The selected state must be set in code**, never shown only by the selected node's fill or color.
- **An expand control that is separate from the node needs a separate accessible name** (the name a screen reader reads out for a control). The expand control's accessible name must include the node's label, as in "Expand Marketing", not "Expand".
- **Announce the change when a node expands.** Announce how many child nodes appeared, as in "Marketing expanded, 4 items". At the least, announce that the node is expanded.
- **A node's icon is decorative and must be hidden from screen readers.** The expand state tells a persona using a screen reader that a node has children. A folder icon does not.
- **The tree needs an accessible name** that says which hierarchy the tree shows, as in "Product categories".

### Keyboard and non-mouse navigation

- **The tree is a single tab stop** (a place the Tab key lands). Tab moves focus into the tree, and then out of the tree. Do not make every node a tab stop, and do not add tabindex to nodes.
- **The Up Arrow and Down Arrow keys move focus between the visible nodes, across levels.** Which nodes are visible depends on which nodes are expanded.
- **The Right Arrow key expands a collapsed node, then moves focus into the node. The Left Arrow key collapses an expanded node, then moves focus to the node's parent.** Do not change what the arrow keys do. Personas know the Right Arrow and Left Arrow key behavior from trees in other tools.
- **Home moves focus to the first visible node, and End moves focus to the last visible node.**
- **Enter activates the focused node.** Enter selects the node, or opens the link when the node is a link. The persona must be able to tell expanding a node apart from activating a node. Telling the two actions apart matters because the expand control and the node are separate controls.
- **Never move focus automatically** when a node expands. Focus stays on the node the persona acted on.
- **Never show a node's actions or the node's expand control only on hover.**

## Styling set by tokens

**Never set or override the tree's styling.** The theme sets every visual property of the tree, such as size, spacing, borders, colors and animation. Do not add extra containers or spacers to change the tree's look. If the design needs a look the theme does not give, report the missing look as a design-system gap. See `recursica-skill-design-router`.

## Related skills

- `recursica-skill-navigation` covers six topics:
  - nodes collapsed by default
  - sub-levels that open on click and not on hover
  - the rule that an accordion has one level unless the theme has a nesting option
  - the rule that content with several levels uses a tree
  - routing when the tree is navigation
  - permissions
- `recursica-skill-working-memory` — the reason for the limit on visible nodes at each level.
- `recursica-skill-design-system-conventions` — never show meaning in only one channel.

### Only if used on the same screen

- `recursica-skill-accordion` — the alternative for sections at one level, and when to use an accordion instead of a tree.
- `recursica-skill-table` — the alternative when the data turns out to be flat.

## Open questions

- **The look of an expanded node compared with a collapsed node.** The look of an expanded node is the biggest open question about the tree. Confirm with the user only when the theme has no expanded state.
- **Choosing several items in a tree**, with or without checkboxes. The design rules do not cover choosing several items in a hierarchy. Confirm with the user only when the theme has no option for choosing several items.
- **A maximum depth.** No rule sets a maximum number of levels. A tree with no limit on levels is a real usability problem.
- **Selecting a parent node.** No rule says whether a parent node can be selected, or only a node with no children.
- **Loading children only when a node opens**, and what the node shows while the children load. When the theme has a loading state, confirm with the user only whether children load when a node opens.
- **Dragging to reorder nodes or move a node to a new parent.** If dragging is allowed, `recursica-skill-design-system-conventions` also requires a way to reorder and move nodes without dragging.
- **The empty state of the tree**, and what an expanded node with no children shows.
- **Treat every open question above as a question nobody has answered.** Never treat an open question as a decision that someone forgot to write down. The design-system website adds nothing about the tree. Unlike most component skills, the tree skill has the UI kit (the token file, `recursica_ui-kit.json`, that says which variants and states each component has) as the only source.

## Pre-flight checklist

- [ ] The data is a true hierarchy. No flat list is shown indented as a tree. `impact: medium`
- [ ] Nodes are collapsed by default, and only the nodes the persona needs for the current task are open. `impact: medium`
- [ ] The nodes at each level are sorted so the persona can scan the nodes. `impact: medium`
- [ ] Each node label names what the node is. Each node label is clear enough to choose the node while the node is collapsed. `impact: medium`
- [ ] A real hierarchy uses a tree, and sections at one level use an accordion, as in `recursica-skill-accordion`. No accordion is nested to look like a tree, and no form, table, or card is inside a node. `impact: medium`
- [ ] A screen reader announces the tree as a tree, with an accessible name. Each node reports the node's level, position, and expanded state. `impact: high`
- [ ] A node with no children does not report that the node can expand. `impact: medium`
- [ ] The selected state is set in code, not shown only by color. The expand control's accessible name includes the node's label. `impact: high`
- [ ] The tree is a single tab stop. Up Arrow and Down Arrow move focus. Right Arrow expands, and Left Arrow collapses. `impact: high`
- [ ] Home and End move focus to the first and last visible nodes. Enter activates the focused node. `impact: high`
- [ ] Focus stays on a node when the node expands. The focus ring is visible, and looks different from the selected state. `impact: high`
- [ ] No part of the tree appears only on hover. Sub-levels open on click. `impact: high`
- [ ] No styling is set or overridden on the tree. No container or spacer is added to change the tree's look. `impact: low`
- [ ] Indentation comes from the theme, and no expanded state or icon was invented. `impact: low`
- [ ] Every variant, option, and state is one the knowledge MCP server lists for the theme. No variant or option is invented. `impact: low`
- [ ] Open questions were asked about, not decided: the look of an expanded node, choosing several items, a maximum depth, selecting a parent node, loading children when a node opens, dragging to reorder or move a node, and the empty state. `impact: medium`
