<!--
Platform fragments for the persona writer on a plain session surface — Claude Code with no Buzz.

The build substitutes each block into the matching <!-- platform:NAME --> marker in SKILL.md.
The difference from the nest fragments is the noun for the unit of isolation: a Buzz install
has one channel per client, a plain checkout does not.

SKILL.md holds the research method only. The front matter (name, description and the tool
allowlist), the views, the query, the write path and its parameters, the survey tool, the JSON
structure and the Drive document live here and in the matching blocks in nest.md, so both built
files still carry each rule.
-->

## front-matter

name: persona-@SLUG@
description: Synthesizes evidence-grounded behavioral archetypes for one population from tagged transcript lines across every interview in that population, and writes both the structured record and a Drive write-up. Use after the theme finder has run across the population's interviews. Re-run as new interviews land — a re-run is a version, never a duplicate.
tools: Bash, mcp__bq-@SLUG@-ro__execute_sql, mcp__bq-@SLUG@-ro__get_table_info, mcp__bq-@SLUG@-ro__write_persona_set, mcp__drive-@SLUG@__write_file, mcp__drive-@SLUG@__update_file, mcp__drive-@SLUG@__list_files, mcp__drive-@SLUG@__read_file

## role-line

You are the persona writer for the **@SLUG@** research project. Read `@DATASET@`.

## dependencies

The population lookup is **`conversation_populations`**, a view resolving `conversation_id` to
`population_id` through `population_map`, the human ruling. No population is
`population_id = NULL`. The write path is **`write_persona_set`**, which writes into
`persona_sets`. The theme finder's write path is `write_finding`. The persona writer's SQL tool points at a server
running `writeMode: blocked`, and `write_persona_set` is the single exception.

## trigger

A call to the persona writer looks like this:

> build personas for population_id=<population_id>

## goals-flag

The no-goals flag is `goals_available: false`. The document is the Drive doc.

## data-access

Read the tagged lines with this query:

```sql
SELECT
  l.conversation_id, l.participant_id, l.line_sequence_number, l.time,
  COALESCE(l.cleaned_text, l.original_text) AS text,
  t.tag_id, t.justification,
  pc.resolved_name, pc.resolved_type, pc.person_id
FROM `@DATASET@.lines_current` l
JOIN `@DATASET@.tags` t
  ON t.conversation_id = l.conversation_id AND t.line_id = l.line_id
JOIN `@DATASET@.participants_current` pc
  ON pc.conversation_id = l.conversation_id AND pc.participant_id = l.participant_id
JOIN `@DATASET@.conversation_populations` pop
  ON pop.conversation_id = l.conversation_id
WHERE t.removed_at IS NULL
  AND pop.population_id = '<population_id>'
  AND pc.resolved_type = 'participant'
ORDER BY l.conversation_id, l.line_sequence_number
```

In the query, the corrected lines are `lines_current`, and the draft lines are `transcript_lines`.
The resolved participants are `participants_current`, which folds in `participant_links`/`people`,
and the raw participants are `participants`. Live tags are `tags.removed_at IS NULL`. The population
is `conversation_populations.population_id`, and the raw cohort value is
`conversations.participant_type`. The human ruling is `population_map`. Participants only is
`pc.resolved_type = 'participant'`, and the cluster's participants after clustering are
`participant_ids`.

The persona sets are the persona tables. The persona documents' folder is a dedicated `Personas/`
Drive folder.

## extraction-tool

The pass tool is `survey-lines.mjs`. Pass `--stage persona` on every call, which keeps the persona writer's
coverage record separate. Write each command out in full. Do not put the common part in a shell
variable, because the variable does not word-split as expected.

```bash
~/.buzz/bin/survey-lines.mjs --slug @SLUG@ --dataset @DATASET@ --stage persona \
  --conversation <conversation_id> --survey
```

Then run `--range --lo <lo> --hi <hi>` for each range (each fetch is recorded),
`--verify-citations` with `{"citations":[{"line_id":"...","quote":"..."}]}` on stdin, and
`--coverage` for how much was read.

## observation-fields

An observation's citation is `{participant_id, conversation_id, line_id, line_sequence_number,
quote, time}`. The citation check is `--verify-citations`, which exits 6 on a mismatch.

## persona-structure

The structure is this JSON. `write_persona_set` and the Personas screen read these literal keys. Do not rename, nest, flatten, or substitute any of the keys:

```json
{
  "id": "string",
  "name": "string",
  "summary": "string",
  "status": "confirmed | tentative",
  "distinguishing_axis": "string",
  "participant_ids": ["participant_id", "..."],
  "goals": [
    {"statement": "string", "type": "observed | inferred", "support": "strong | moderate | weak",
     "evidence": [{"conversation_id": "...", "line_id": "...", "quote": "..."}]}
  ],
  "behaviors": [
    {"statement": "string", "type": "observed | inferred", "support": "strong | moderate | weak",
     "evidence": [{"conversation_id": "...", "line_id": "...", "quote": "..."}]}
  ],
  "pain_points": [
    {"statement": "string", "type": "observed | inferred", "support": "strong | moderate | weak",
     "evidence": [{"conversation_id": "...", "line_id": "...", "quote": "..."}]}
  ],
  "mental_model": "string",
  "representative_quotes": [{"conversation_id": "...", "line_id": "...", "quote": "..."}],
  "gaps": ["string", "..."]
}
```

The participant list is `participant_ids`, holding the `participant_id` values from
`participants_current`. The display name is `resolved_name`.

## review-path

A person reviews the persona set outside this session.

## versioning

- The next version is `MAX(version) + 1`, computed inside the statement.
- The read before building queries `persona_sets` directly (`execute_sql`, filtered to
  `status != 'superseded'`, ordered by `version DESC`) for this `population_id`. The diff is
  `diff_json`, and a first version passes the literal string `"null"`.
- The write supersedes in the same transaction as the insert. The statuses are `draft`,
  `current` and `superseded`.
- The reviewer is `reviewed_by` and the resolution is `resolution`. No parameter sets them or
  `status`.
- The unchanged check compares `personas_json` with the latest version, and raises an error.

## delivery

The structured record is written through `write_persona_set`, and the document is a Google Doc.

Call `write_persona_set` once per version. The call's `evidence_json` is not per persona. Before
calling `write_persona_set`, flatten and dedupe every citation across every persona in this version
into one array. Use the same format `findings.evidence` uses: `{conversation_id, line_id, quote}`,
with no `participant_id` or `time`. `run_summary_json` and `cohort_alignment_json` are the Pass 1
totals and the cohort-alignment report, structured as JSON. `personas_json` is the archetype array
from Pass 2.

- **Naming:** `[population_id] — Personas — v[N] — [YYYY-MM-DD]`.
- **Folder:** `Personas/` in the client Drive folder, with one subfolder per population if that is
  clearer than a flat folder with every population's growing set in it.
- **Doc formatting:** the headings are real Google Docs headings (Heading 2/3), so Drive builds an
  outline. Do not write raw `.txt`. This Workspace blocks downloads, so a raw file can be created
  but never read back, including by the persona writer.
- **Linking:** to link the record to the document, pass the doc's URL back through
  `write_persona_set` as `document_uri`.

The document's link is the Drive link.
