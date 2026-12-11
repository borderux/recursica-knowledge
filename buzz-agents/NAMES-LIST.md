# The names list

The names list holds the names no repo may publish: clients, people and research participants. Every names check reads it. It is never committed. One person, the list's owner, keeps the one source, and one script makes every copy from it.

## The format

`local-redactions.json` is one JSON object, and [`local-redactions.schema.json`](local-redactions.schema.json) is its JSON Schema. Every reader checks the list against it: the loader every check uses, `names-list.mjs`, and CI. A list that doesn't fit is refused whole, never half-applied, and the problem is named by its key and number, never by its text. The names below are made up, as in [`local-redactions.example.json`](local-redactions.example.json):

```json
{
  "people": {
    "A": [
      "Jordan Quillfeather",
      "jordan@quillfeather.example",
      "Quillfeather",
      "Jordan"
    ],
    "B": ["Robin Example-Smythe", "Example-Smythe"]
  },
  "clients": {
    "acme": ["Acme Widgets", "acmewidgets.com", "acme-widgets"]
  },
  "client_people": {
    "acme_A": ["Morgan Fictitious", "Fictitious", "Morgan"]
  },
  "vendors": {
    "vendor_A": ["Placeholder Partners", "placeholderpartners.com"]
  },
  "participants": {
    "1": ["Casey Imaginary", "CaseyI.docx"]
  }
}
```

| Group           | Who                                           | Key                                                                  | Each spelling becomes, and a check reports |
| --------------- | --------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------ |
| `people`        | the team                                      | a capital letter: `A`, `B`, … `Z`, `AA`                              | "Person A"                                 |
| `clients`       | client organizations                          | the client's code name, lowercase: `acme`                            | the code name                              |
| `client_people` | people at a client                            | the client's code name, an underscore and a capital letter: `acme_A` | "Acme person A"                            |
| `vendors`       | subcontractors, delivery partners and vendors | `vendor_` and a capital letter: `vendor_A`                           | "Vendor A"                                 |
| `participants`  | study participants                            | a number: `1`                                                        | "Participant 1"                            |

- `people`, `clients` and `client_people` are required, even when empty: `{}`. `vendors` and `participants` are optional.
- A `client_people` key's code name must be a key in `clients`, or the list is refused.
- `refresh-local-redactions.mjs` writes `participants` from a client dataset and keeps every other group as it is.
- The list holds nothing else: no comments.

Rules for every spelling:

- **Casing doesn't count.** One spelling covers every casing, so "Acme Widgets" also catches "ACME WIDGETS" and "acme widgets".
- **Order doesn't count.** The checks apply the longest spelling first, so a person's full name is replaced whole before the first name alone.
- **A spelling is 3 characters or more,** and appears once in the whole list. A shorter one matches too much ordinary text.
- **A spelling matches as a whole word,** with `_` and `-` counted as separators. So a client's slug is also caught inside `<slug>_notes`.
- **No check ever prints a spelling.** Each prints the replacement: "Person A", the code name, "Acme person A", "Vendor A" or "Participant 1".

`node buzz-agents/scripts/names-list.mjs check <file>` checks a list against the schema and prints its keys and counts.

### What belongs in it

- **Every client you can reach:** its name, its short names, its slug as people type it, and its web domain. A client's own words for the people it serves and what it does identify it too. List the ones a person would use in a sentence.
- **Every person whose name must not be published:** full name, surname, first name, email addresses and handles. A team member goes under `people`, a person at a client under `client_people`, so a report says which client. A first name that is also an ordinary word, such as "Will", rewrites that word everywhere. Leave such a name out, or list it only with the surname.
- **Vendors:** each subcontractor, delivery partner and vendor, by name and domain.
- **Participants:** generate them, don't type them: `refresh-local-redactions.mjs --dataset <dataset>`.
- **Email addresses** go with their person. Every check already refuses any address whose domain isn't a placeholder, such as `example.com`, with no list needed (`lib/personal-data.mjs`). Listing an address makes a rewrite say "Person A", not "[email removed]".

### The old shape

`{ "manual": [{ "find", "replace", "label" }], "redactions": [...] }` is still read, exactly as before: in its own order and its own casing. A file may hold both shapes while it is converted. `names-list.mjs check` says how many old entries are left. Move each one to its group, then delete `manual` and `redactions`. While a file holds the old shape, each group of the new shape in it is checked against its own part of the schema. The old shape stops being read once every copy is converted.

## Who reads it

| Reader                                                             | What it reads                                                                                                              | Where                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| The kit's CI: the names step, and the agent method check           | the `LOCAL_REDACTIONS_JSON` secret, written to `buzz-agents/local-redactions.json` on the runner                           | GitHub                     |
| The stacks repo's CI (`checks/names-check.sh`)                     | the same secret, written into its checkout of the kit                                                                      | GitHub                     |
| The commit hooks in a clone of this repo, and the PreToolUse guard | `buzz-agents/local-redactions.json` in the clone or its main worktree, else `RECURSICA_NAMES_LIST`, else the Studio's copy | each computer that commits |
| The stacks repo's opt-in hooks                                     | the kit clone's list, as above                                                                                             | each computer that commits |
| `read-snippy-report.mjs`                                           | the clone's list, as above                                                                                                 | an operator's computer     |
| Alan's names check (the harness's `PRIVATE_FILES`)                 | the install's copy of `/opt/recursica-private/local-redactions.json`                                                       | the Studio                 |
| An environment's screener (the harness's `NAMES_LIST`)             | `/etc/recursica-harness/environments/<env>-names.txt`: names one a line, made into keyed digests at its install            | the Studio                 |

`RECURSICA_NAMES_LIST` names a list by its path, for a computer that keeps the source somewhere else, such as the list owner's own.

## The copies

There is one source, which the list's owner keeps, and these copies:

1. **The org secret `LOCAL_REDACTIONS_JSON`** on the GitHub org, shared with `recursica-knowledge`, `recursica-agent-stacks` and `recursica-sample-data` only. Each repo's CI reads it.
2. **The Studio's file, `/opt/recursica-private/local-redactions.json`:**
   - root:`_recursicanames`, mode 440, in a folder that is root:wheel 755.
   - The group's only member is the cluster's owner. Every clone on the Studio reads this file, so no clone keeps a copy of its own. No agent account can read it.
   - Each clone and worktree of this repo on the Studio has `buzz-agents/local-redactions.json` as a link to it, never a copy, so its commit hooks read it there. Git ignores the link. `names-list-install.sh` prints the step for a new clone: `ln -sfn /opt/recursica-private/local-redactions.json <clone>/buzz-agents/local-redactions.json`, as the owner, without sudo. A branch from before this format reads the list as empty until it merges main.
   - Alan's install copies it for Alan's account.
3. **Each sealed environment's screener list,** `/etc/recursica-harness/environments/<env>-names.txt`, root:wheel 600:

   - only what the environment needs: Border's `people`, its own client (the key in `clients` that is the environment's code name) and that client's `client_people`. No other client's names enter it, and neither do `vendors`, `participants` (the list doesn't say whose they are) or old-shape entries;
   - each such spelling of 1 to 3 words, one a line;
   - its screener's install keeps only keyed digests of them.

   An environment whose code name isn't a key in `clients` stops the script before anything changes. Only a sealed environment has a screener.

A clone on another computer, such as the owner's own, reads the source in place through `RECURSICA_NAMES_LIST`, or keeps `buzz-agents/local-redactions.json` in its main worktree.

**A repo-level secret overrides an org secret of the same name.** No repo has one today: each repo's CI shows the variable empty, which a set secret never is. Don't add one: change the source and sync again.

## Keeping them in step

On the Studio, from the owner's account, with the source wherever the owner keeps it:

```sh
node buzz-agents/scripts/names-list.mjs sync <source> [--environment <env>]... [--no-secret]
```

The script works in this order:

1. It checks the source, and that each environment named has its own client. A problem stops it before anything changes, naming the key and the spelling's number, never the spelling.
2. It sets the org secret for the two repos. `gh` must hold `admin:org`: `gh auth refresh -s admin:org`. With `--no-secret` it leaves the secret alone, for a secret set by hand.
3. It runs root's copy of the cluster kit's `circlechat/kit/names-list-install.sh` (in the private `borderux/recursica-cluster`) with sudo, the source on its standard input. That writes the Studio's file and the screener list of every environment named with `--environment` or already holding one, and makes the group if it is missing.
4. It prints the list's fingerprint, a SHA-256 prefix of what the checks apply.

Each copy prints the same fingerprint:

- the Studio's step at its end;
- each repo's CI in the "Agent method files" step;
- `node buzz-agents/scripts/names-list.mjs fingerprint <file>` for any file.

A copy with another fingerprint is out of step. Then each reader takes the new list at its next install:

- Alan: `sudo /opt/recursica-harness-deploy/current/deploy/install-harness.sh alan`.
- Each screener: `sudo /opt/recursica-harness-deploy/current/deploy/install-harness.sh --environment <env> screener`.

The script prints both commands.
