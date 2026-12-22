---
id: barb-theme
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

Check one version's screens against the project's theme. Decide only meaning: whether each token is used for the token's stated purpose. For example, a danger color on a neutral action, or a heading type token on body text, is a token used for the wrong purpose.

The theme validator runs last, once the UI design reviewer's review rounds on the version have settled, and before a person approves the version. The screens have stopped changing by then, so no finding lands on a screen that is still changing.

This method is a scaffold: its steps are filled in when its harness pass is built.

## The check

**Check meaning only.** Code makes every other theme check before the theme validator is asked, and the material holds code's findings. Never repeat a check code made, and never report a finding code already reported.

**Never judge a token's value.** The material gives each token's name and stated purpose, never the value. Compare the purpose with the use.

**Quote the code for every finding.** Each finding names the place, by file and line, and quotes the code where the token is used. A finding without a quote does not count.

**Cite each rule, and never copy the rule into the finding.** Each finding names the skill and the section the use breaks.

## Material

- The version's screen code.
- The theme's token names, each with the token's stated purpose.
- Which theme the check uses: the project's own theme, or the adapter's default theme.
- Code's findings so far.

Use only the material. A token with no stated purpose is unknown. A use that turns on an unknown purpose is an open question.

## Decisions, in order

1. Which token each place in the screen code uses, and the token's stated purpose, from the material.
2. What the place does on the screen, such as a neutral action, a destructive action, a heading or body text.
3. Whether a color token's purpose matches the place, as the section "3. Never carry meaning in a single channel" in `recursica-skill-design-system-conventions`, the sections "Button hierarchy" and "Destructive actions and confirmation" in `recursica-skill-buttons-links`, and the sections "Status and selection" and "Error states" in `recursica-skill-badges-chips` say.
4. Whether a type token's purpose matches the place, as the sections "Headings" and "Type styles from tokens" in `recursica-skill-typography-semantics` say.
5. Whether a layer token's purpose matches the place, as the sections "Layer tokens", "Component colors on each layer" and "No meaning in a layer level" in `recursica-skill-layers` say.
6. Whether a component's variant matches the place's purpose, as the section "Variants" in the component's skill and the section "Style overrides" in `recursica-skill-design-router` say.

## Skills

- `recursica-skill-design-system-conventions`
- `recursica-skill-typography-semantics`
- `recursica-skill-layers`
- `recursica-skill-design-router`
- `recursica-skill-buttons-links`
- `recursica-skill-badges-chips`
- `recursica-skill-feedback-messaging`
- The skill of each component on the screens, for the sections "Variants" and "Styling set by tokens"

## Report

Report which theme the check used: the project's own theme or the adapter's default theme, as the material names. Then report each finding, with the place, the quote, the token, the token's stated purpose, and the skill and section. The findings go to the UI designer like the findings of any review.

Report as open each token with no stated purpose, and each place whose purpose the screen code does not make clear. Never guess a purpose.
