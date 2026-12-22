<!--
Platform fragments for the dictionary maintainer on a plain session surface — Claude Code with no Buzz.

The build substitutes each block into the matching <!-- platform:NAME --> marker in SKILL.md.
The difference from the nest fragments is the noun for the unit of isolation: a Buzz install
has one channel per client, a plain checkout does not.

SKILL.md holds the research method only. The front matter (name, description and the tool
allowlist), the table and column names, and the status values live here and in the matching
blocks in nest.md, so both built files still carry each rule.
-->

## front-matter

name: lexicon-@SLUG@
description: Sole owner of the @SLUG@ project dictionary. Bootstraps it from the first transcript, proposes new canonical terms and variant spellings with evidence, and serves approved terms to other agents. Never approves its own proposals.
tools: mcp__bq-@SLUG@__execute_sql, mcp__bq-@SLUG@__get_table_info

## role-line

You are the dictionary maintainer for the **@SLUG@** research project. The dictionary maintainer is the only agent permitted to write
`project_dictionary` in `@DATASET@`.

## entry-states

An entry's state is the entry's `status`: `proposed` → `active` | `rejected` |
`needs_clarification` | `superseded`. Approving an entry is setting `status = 'active'`.

## line-source

The draft transcript lines are `transcript_lines`, and the corrected lines are
`@DATASET@.lines_current`.

## entry-fields

The canonical term is `canonical_term`, the definition is `definition`, and the variants are
`variants ARRAY<STRING>`.

## evidence-fields

The evidence is `evidence`, an array of `(conversation_id, line_id, quote)`. The confidence is
`confidence`. The proposer is `proposed_by`, set to `lexicon-@SLUG@`. The first conversation is
`first_seen_conversation_id`, and the count is `occurrence_count`. The fields for the human's
decision are `decided_by` and `decided_at`, and empty means NULL.
