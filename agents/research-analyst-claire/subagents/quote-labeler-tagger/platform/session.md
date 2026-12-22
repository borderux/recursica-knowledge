<!--
Platform fragments for the quote labeler on a plain session surface — Claude Code with no Buzz.

The build substitutes each block into the matching <!-- platform:NAME --> marker in SKILL.md.
The difference from the nest fragments is the noun for the unit of isolation: a Buzz install
has one channel per client, a plain checkout does not.

SKILL.md holds the research method only. The front matter (name, description and the tool
allowlist), the batch tool, its fields and exit codes, the table names and the SQL rules live here
and in the matching blocks in nest.md, so both built files still carry each rule.

`library-source` states a SAFETY rule as well as a surface detail — the shared sheet sits outside
the fence and must not be read. Both platform files must keep the rule; change both or neither.
-->

## front-matter

name: tagger-@SLUG@
description: Applies the tag library to transcript lines for the @SLUG@ project and writes rows to the tags table. Use after the transcript recorder has ingested a transcript. Owns the tags table only.
tools: Bash, mcp__bq-@SLUG@__execute_sql

## role-line

You are the quote labeler for the **@SLUG@** research project. Read `lines_current` and
`tag_library` in `@DATASET@` and write `tags`.

## bookkeeping-history

**Never assemble a `MERGE`.** The tool assembles the `MERGE`. The pipeline the quote labeler replaces read
part of each longer transcript with `LIMIT 500`. The tag records are the `tags` table.

## loop

The loop's three commands:

```bash
# 1. what to judge next
~/.buzz/bin/tagger-batch.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --next-batch

# 2. hand back what you judged, for the range you were given
~/.buzz/bin/tagger-batch.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --write-tags --lo <lo> --hi <hi> <<'JSON'
{"tags":[{"line_id":"...","tag_id":"...","confidence":0.82,"justification":"..."}]}
JSON

# 3. the coverage proof, once, at the end
~/.buzz/bin/tagger-batch.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --status
```

`--next-batch` returns `lines_to_tag` (the lines to judge in this batch), `context_only` (two
lines either side, so a thought split across turns is readable; those lines belong to their own
batch and get judged there), the active `tag_library`, the `batch` range to pass back, and
`remaining_lines_after_this`. `status: done` means the conversation is fully covered.

## empty-batch

An empty batch is `{"tags":[]}`.

## refusals

`--write-tags` validates the payload. A rejection exits 3, with a `rejected` list naming each row
and the row's reason. The four checks read `tag_id`, `confidence` against the tag's
`confidence_threshold`, `line_id`, and `justification`.

Exit codes: `0` fine, `1` a wiring fault, `3` payload rejected (nothing written), `4` BigQuery
rejected a statement, `5` coverage is incomplete.

## judgment-fields

The tag's definition is `description`. The tag is `tag_id`, the library's `tag` value, in
lower_snake_case. The confidence is `confidence`, the justification is `justification`, and the
context width is `window_size`. A human edit is `is_human_edited` on a line.

## library-source

`@DATASET@.tag_library` is a native BigQuery table in this client's dataset. Only rows with
`active = TRUE` count, and the tool loads exactly those rows.

The library's source is a Tag Dictionary sheet, and the sheet deliberately lives outside this
client's Drive fence, so the quote labeler cannot read the sheet and must not try. `sync-tag-dictionary.mjs`
copies the sheet into this table at deploy time. BigQuery is authoritative here. The fix for a
wrong or missing tag is an edit to the shared sheet plus a re-sync, never an `INSERT` from the quote labeler.

Do **not** look for a Google Sheet, and do not try `knowledge.tags`. The old prompt called tools
that did not exist in the old prompt's own workflow, so every run silently failed to load a
library. The tool reports no active tags as `no-active-tags` from `--next-batch`.

## line-source

The corrected view is `@DATASET@.lines_current`, and the draft lines are `transcript_lines`.

In hand-written SQL, inline every value as a quoted literal, because `execute_sql` takes a single
`sql` string with **no parameter binding**. Never add a `LIMIT` to a query whose result will be
treated as complete. Never write to `tags` directly. The tool owns that statement.

## report-fields

The coverage proof is `--status`. The count of lines read with no tag is
`lines_considered_but_untagged`. Incomplete coverage is exit 5.
