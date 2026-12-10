# The names tools

This folder held the Buzz agents' definitions until Buzz retired. What is left is the tooling that
keeps names and identifiers out of this public repository. This repository's hooks and CI use it,
and so do the CI runs of the stacks and sample-data repositories, which call these paths, so the
folder keeps its name.

```text
buzz-agents/
├── NAMES-LIST.md                     what goes in the names list, and where its copies live
├── placeholders.json                 every {{TOKEN}} and @TOKEN@ an agent may carry, and the redactions
├── local-values.example.json         copy to local-values.json (gitignored) for this machine's values
├── local-redactions.example.json     the names list's shape, with made-up entries
├── local-redactions.schema.json      the JSON Schema every reader checks the names list against
├── lib/
│   ├── names-list.mjs                reads and checks the names list
│   ├── placeholders.mjs              tokens, redactions and where each file lives
│   ├── personal-data.mjs             email addresses and phone numbers, by shape
│   └── commit-trailers.mjs           the operator's commit trailers
└── scripts/
    ├── check-text-for-names.mjs      the names check: a file, or text on stdin
    ├── names-list.mjs                sync, split and fingerprint the names list
    ├── refresh-local-redactions.mjs  writes the participants group from a client dataset
    ├── hook-guard-published-text.mjs PreToolUse hook: names in a commit, PR, branch or tag
    └── hook-guard-commit-trailers.mjs PreToolUse hook: the operator's trailers on a commit
```

The agents themselves are in [`../agents/`](../agents/), and their built files in
[`../portable/`](../portable/).

## Identifiers are not stored — they are supplied at install

A prompt that names a cloud project or a repository is describing **one** installation.
Storing those values here would publish infrastructure inventory in a public repository
and would hand the next community a prompt pointing at somebody else's resources. So
they are not stored. Prompts keep a `{{TOKEN}}` where the value goes, and the value is
supplied when the agent is installed.

[`placeholders.json`](placeholders.json) is the registry: every token, what it is, and
where to find its value. The values for the machine you are on go in
`local-values.json`, which is gitignored — copy
[`local-values.example.json`](local-values.example.json) and fill it in.

```bash
cp buzz-agents/local-values.example.json buzz-agents/local-values.json
```

`scripts/install-agents.mjs` fills the tokens in when it installs an agent that carries any, and
`scripts/build-agents.mjs` fails when a built file holds a token `placeholders.json` does not
declare.

`placeholders.json` also carries **redactions** — one-way scrubs for text that should
never be stored at all, such as a former maintainer's home directory.

### No name goes in a versioned file — not one, not ever

Redactions in `placeholders.json` are regexes so that a rule never has to spell out the
text it removes. A name breaks that: there is no expression matching "this client", or
"the people in their interviews", and nothing else.

`placeholders.json` used to carry seven such literals anyway — a client slug, two
participant names, an operator's name, a live sheet id, a key-id fragment, a participant
token — on the argument that the history already held them, so the working tree cost
nothing. **That argument is retired.** The working tree is what a person reads, what a
clone ships, and what a search engine indexes; "already leaked" is not a licence to leak
again. They were removed, and nothing identifying goes back in.

Everything literal lives in **`local-redactions.json`**, the names list, gitignored. Its shape is
the JSON Schema [`local-redactions.schema.json`](local-redactions.schema.json), and every reader
refuses a list that doesn't fit. [NAMES-LIST.md](NAMES-LIST.md) says what goes in it and where its
copies live:

| Part            | Each spelling becomes, and is reported as | Where it comes from             | Survives regeneration |
| --------------- | ----------------------------------------- | ------------------------------- | --------------------- |
| `people`        | `Person A`                                | Written by hand                 | **Yes**               |
| `clients`       | the client's code name                    | Written by hand                 | **Yes**               |
| `client_people` | `Acme person A`, for `acme_A`             | Written by hand                 | **Yes**               |
| `vendors`       | `Vendor A`, for `vendor_A`                | Written by hand                 | **Yes**               |
| `participants`  | `Participant 1`                           | Generated from the live dataset | No — rebuilt each run |

```bash
node buzz-agents/scripts/refresh-local-redactions.mjs \
  --key ~/.buzz/.secrets/claire-<slug>-service-user.json \
  --dataset research_<slug>            # repeatable; --dry-run to look first
```

It reads `participants.participant_name` and `conversations.document_name`, so that half
derives from the data rather than from whoever last noticed a leak. **Re-run it after
ingesting new transcripts** — the guard only covers names it has seen. It carries every other
group through untouched, because nothing can re-derive a client's names: delete them and they are
gone for good.

Three details that came out of the datasets it has run against:

- **Boundaries are alphanumeric, not `\b`.** `\b` counts `_` as a word character, so
  `\bslug\b` never matched `research_<slug>` — and composed forms are how a slug actually
  travels: `research_<slug>`, `claire-<slug>-service-user`, `bq-<slug>.yaml`. The rule read
  as though it covered the slug and covered only the spelling nobody uses.
- It also derives the **name-bearing tail of each filename**. A transcript stored as
  `<Cohort> Interview Transcript - <Name>.docx` gets written in reports as
  `<Name>.docx`, which a whole-string redaction misses. That derivation is also what
  caught a person who appeared only in a filename and never in `participants`.
- It does **not** split participant names into single words unless you pass
  `--split-names`. Splitting turned an ordinary English word that happened to be
  somebody's surname into a redaction, which then rewrote that word in an unrelated code
  comment. A redaction that corrupts prose is one somebody switches off.

### Commit messages get the same check

A commit message is published exactly as typed, cannot be edited after a push, and is as
readable as any file in the tree — it also survives every later cleanup **of** the tree.

`.husky/commit-msg` now runs every message through the same rules:

```bash
node buzz-agents/scripts/check-text-for-names.mjs <file>   # or pipe on stdin
```

Pipe an issue body, a PR description or a release note through it before posting one, or
run `npm run check:names <file>`.

It checks **both** kinds of thing this repository keeps out of its files: the literal
redactions above, and the configured **token values** from `local-values.json` — a project
id or a Drive folder is as absent from the tree as a name is, and for the same reason.
Token hits are reported as `the value of {{BQ_PROJECT}}`, naming the token and never the
value.

It reports **labels only** — printing the matched string would put the name in the
terminal, the CI log and the shell history, which is the same disclosure with extra steps.
It only warns when `local-redactions.json` is missing: a hook that blocks every commit on a
fresh clone is a hook somebody deletes.

> **The hook is inert until `npm install` has run in the checkout.** Husky installs
> git's `core.hooksPath` from the `prepare` script, so a clone that has never installed
> dependencies has no hooks at all — not this one and not `pre-commit`. Check with
> `git config core.hooksPath`; empty means nothing is running. This is worth knowing
> before treating the hook as the last line of defence: it guards the person who set the
> repo up to be guarded.
>
> CI covers the gap where the `LOCAL_REDACTIONS_JSON` org secret holds a copy of the list:
> `names-list.mjs sync` sets it from the one source (see [NAMES-LIST.md](NAMES-LIST.md)).

> Tokens cover identifiers, not judgement. An agent's instructions still document how the team
> works, and this repository is public. Read them before adding them here.
