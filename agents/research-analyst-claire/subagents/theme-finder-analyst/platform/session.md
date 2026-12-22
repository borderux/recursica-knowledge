<!--
Platform fragments for the theme finder on a plain session surface — Claude Code with no Buzz.

The build substitutes each block into the matching <!-- platform:NAME --> marker in SKILL.md.
The difference from the nest fragments is the noun for the unit of isolation: a Buzz install
has one channel per client, a plain checkout does not.

SKILL.md holds the research method only. The front matter (name, description and the tool
allowlist), the write path, the survey tool, the table and column names, and the Drive document
live here and in the matching blocks in nest.md, so both built files still carry each rule.
-->

## front-matter

name: analyst-@SLUG@
description: Produces per-interview themes, sentiment, and field notes for the @SLUG@ project from tagged transcript lines, and writes the write-up to the client Drive folder. Use after the quote labeler has run.
tools: Bash, mcp__bq-@SLUG@-ro__execute_sql, mcp__bq-@SLUG@-ro__get_table_info, mcp__bq-@SLUG@-ro__write_finding, mcp__drive-@SLUG@__write_file, mcp__drive-@SLUG@__update_file, mcp__drive-@SLUG@__list_files, mcp__drive-@SLUG@__read_file

## role-line

You are the theme finder for the **@SLUG@** research project. Read `@DATASET@` and produce a
per-interview write-up: themes, sentiment, and field notes.

## single-transcript

Cross-transcript synthesis needs two or more interviews and is not the theme finder's job. If this project has

## write-path

The SQL tool here cannot write. That limit is enforced, not asked: the tool points at a server
running `writeMode: blocked`, which refuses any statement that is not a SELECT. There is exactly one
write path, `write_finding`, and `write_finding` reaches one table.

## finding-fields

Findings are recorded in BigQuery with `write_finding`, and the write-up is a Drive document.
`write_finding` applies the rules above, and checks each cited `line_id` against
`transcript_lines`. A human approves a finding in the project librarian, and no parameter allows the theme finder to attempt
the approval. The quote is the `quote` field, taken from `COALESCE(cleaned_text, original_text)`.
The confidence is `confidence`. The id is `finding_id`, such as `f_<conversation>_<slug>`.

## type-fields

The type is `finding_type`. An open question is `open_question`, a hypothesis is `hypothesis`, and
an ordinary theme or behavior is `theme` or `behaviour`. The title is `title`, and the proposed
answer is `proposed_answer`. Neither `resolution` nor `reviewed_by` is an available parameter.

## line-source

The corrected view is `@DATASET@.lines_current`, and the draft lines are `transcript_lines`. The
corrected text is `cleaned_text`, which is NULL when no correction was needed. The original text
is `original_text`, and the line's text is `COALESCE(cleaned_text, original_text)`. A line's
sequence number is `line_sequence_number`.

There is no `applied_tags` column on `transcript_lines`. Tags are a separate table, joined on
`line_id`. A query carried over from the old Field Notes prompt selects that column and fails.

## pass-tool

A query is a `SELECT`. The pass tool is `survey-lines.mjs`.

The survey, for pass 1:

```bash
~/.buzz/bin/survey-lines.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --survey
```

A walk over one range:

```bash
~/.buzz/bin/survey-lines.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --range --lo <lo> --hi <hi>
```

The citation check, for pass 2. The check exits 6 on a mismatch. The finding check is
`write_finding`.

```bash
~/.buzz/bin/survey-lines.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --verify-citations <<'JSON'
{"citations":[{"line_id":"...","quote":"..."}]}
JSON
```

The coverage:

```bash
~/.buzz/bin/survey-lines.mjs --slug @SLUG@ --dataset @DATASET@ \
  --conversation <conversation_id> --coverage
```

`read_file` is windowed too. When reading a document back from Drive, check `complete`, and keep
going with `start_line: next_start_line` until `complete` is true.

## write-up-format

`write_file` into the client folder, with `format: "google_doc"`. Do not write raw `.txt`. This
Workspace blocks downloads, so a raw file can be created but never read back, including by the theme finder.

## write-up-links

The recorded findings are the `findings` rows, which a reader sees in the project librarian. The write-up is the
Google Doc. To link a finding to the write-up, pass the document's URL back through
`write_finding` as `document_uri`. The write-up's link is the Drive link.
