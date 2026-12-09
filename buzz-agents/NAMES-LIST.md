# The names list

The names list holds the names no repo may publish: clients, people and research participants. Every names check reads it. It is never committed. One person, the list's owner, keeps the one source, and one script makes every copy from it.

## The format

`local-redactions.json` is one JSON object. The names below are made up:

```json
{
  "people": {
    "A": ["Jordan Quillfeather", "Quillfeather", "Jordan"],
    "B": ["Robin Example-Smythe", "Example-Smythe"]
  },
  "clients": {
    "acme": ["Acme Widgets", "acmewidgets.com", "acme-widgets"]
  },
  "client_people": {
    "acme_A": ["Morgan Fictitious", "Fictitious", "Morgan"]
  },
  "participants": {
    "1": ["Casey Imaginary", "CaseyI.docx"]
  }
}
```

- **`people`:** a person is a capital letter. Each of the person's spellings becomes "Person A" in a rewrite, and a check that finds one reports "Person A".
- **`clients`:** a client is the client's code name, lowercase, such as the one its environment uses. Each spelling becomes the code name, and a check reports the code name.
- **`client_people`:** a person at a client is the client's code name, an underscore and a capital letter, such as `acme_A`. Each spelling becomes "Acme person A", and a check reports "Acme person A". The code name must be a key in `clients`, or the list is refused.
- **`participants`:** research participants, numbered. Each spelling becomes "Participant 1", and a check reports "Participant 1". `refresh-local-redactions.mjs` writes this part from a client dataset and keeps every other part as it is.

Rules for every spelling:

- **Casing doesn't count.** One spelling covers every casing, so "Acme Widgets" also catches "ACME WIDGETS" and "acme widgets".
- **Order doesn't count.** The checks apply the longest spelling first, so a person's full name is replaced whole before the first name alone.
- **A spelling is 3 characters or more.** A shorter one matches too much ordinary text.
- **A spelling matches as a whole word,** with `_` and `-` counted as separators. So a client's slug is also caught inside `research_<slug>`.
- **No check ever prints a spelling.** Each prints the key: "Person A", the code name, "Acme person A" or "Participant 1".

`local-redactions.example.json` is this example. `node buzz-agents/scripts/names-list.mjs check <file>` checks a list and prints its keys and counts.

### What belongs in it

- **Every client you can reach:** its name, its short names, its slug as people type it, and its web domain. A client's own words for the people it serves and what it does identify it too. List the ones a person would use in a sentence.
- **Every person whose name must not be published:** an operator's full name, surname and first name, and anyone else's who comes up in the work. A person who works at a client goes under `client_people`, so a report says which client. A first name that is also an ordinary word, such as "Will", rewrites that word everywhere. Leave such a name out, or list it only with the surname.
- **Participants:** generate them, don't type them: `refresh-local-redactions.mjs --dataset <dataset>`.
- **Email addresses: none.** Every check already refuses any address whose domain isn't a placeholder, such as `example.com`, with no list needed (`lib/personal-data.mjs`). A client's domain goes under the client, which catches the address too. A person's name in an address is caught by the person's spellings.

### The old shape

`{ "manual": [{ "find", "replace", "label" }], "redactions": [...] }` is still read, exactly as before: in its own order and its own casing. A file may hold both shapes while it is converted. `names-list.mjs check` says how many old entries are left. Move each one to `people` or `clients`, then delete `manual` and `redactions`. The old shape stops being read once every copy is converted.

## Who reads it

| Reader                                                             | What it reads                                                                                                              | Where                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| The kit's CI: the names step, and the agent method check           | the `LOCAL_REDACTIONS_JSON` secret, written to `buzz-agents/local-redactions.json` on the runner                           | GitHub                     |
| The stacks repo's CI (`checks/names-check.sh`)                     | the same secret, written into its checkout of the kit                                                                      | GitHub                     |
| The commit hooks in a clone of this repo, and the PreToolUse guard | `buzz-agents/local-redactions.json` in the clone or its main worktree, else `RECURSICA_NAMES_LIST`, else the Studio's copy | each computer that commits |
| The stacks repo's opt-in hooks                                     | the kit clone's list, as above                                                                                             | each computer that commits |
| `export-agents.mjs`, `sync-prompts.mjs`, `read-snippy-report.mjs`  | the clone's list, as above                                                                                                 | an operator's computer     |
| Alan's names check (the harness's `PRIVATE_FILES`)                 | the install's copy of `/opt/recursica-private/local-redactions.json`                                                       | the Studio                 |
| An environment's screener (the harness's `NAMES_LIST`)             | `/etc/recursica-harness/environments/<env>-names.txt`: names one a line, made into keyed digests at its install            | the Studio                 |

`RECURSICA_NAMES_LIST` names a list by its path, for a computer that keeps the source somewhere else, such as the list owner's own.

## The copies

There is one source, which the list's owner keeps, and these copies:

1. **The org secret `LOCAL_REDACTIONS_JSON`** on the GitHub org, shared with `recursica-knowledge` and `recursica-agent-stacks` only. Each repo's CI reads it.
2. **The Studio's file, `/opt/recursica-private/local-redactions.json`:**
   - root:`_recursicanames`, mode 440, in a folder that is root:wheel 755.
   - The group's only member is the cluster's owner. Every clone on the Studio reads this file, so no clone keeps a copy of its own. No agent account can read it.
   - Alan's install copies it for Alan's account.
3. **Each environment's screener list,** `/etc/recursica-harness/environments/<env>-names.txt`, root:wheel 600:
   - every spelling of 1 to 3 words, one a line, from the same list;
   - its screener's install keeps only keyed digests of them.

A clone on another computer, such as the owner's own, reads the source in place through `RECURSICA_NAMES_LIST`, or keeps `buzz-agents/local-redactions.json` in its main worktree.

**A repo-level secret overrides an org secret of the same name.** No repo has one today: each repo's CI shows the variable empty, which a set secret never is. Don't add one: change the source and sync again.

## Keeping them in step

On the Studio, from the owner's account, with the source wherever the owner keeps it:

```sh
node buzz-agents/scripts/names-list.mjs sync <source> [--environment <env>]...
```

The script works in this order:

1. It checks the source. A problem stops it before anything changes, naming the key and the spelling's number, never the spelling.
2. It sets the org secret for the two repos. `gh` must hold `admin:org`: `gh auth refresh -s admin:org`.
3. It runs root's copy of `circlechat/kit/names-list-install.sh` with sudo, the source on its standard input. That writes the Studio's file and the screener list of every environment named with `--environment` or already holding one, and makes the group if it is missing.
4. It prints the list's fingerprint, a SHA-256 prefix of what the checks apply.

Each copy prints the same fingerprint:

- the Studio's step at its end;
- each repo's CI in the "Agent method files" step;
- `node buzz-agents/scripts/names-list.mjs fingerprint <file>` for any file.

A copy with another fingerprint is out of step. Then each reader takes the new list at its next install:

- Alan: `sudo <root's harness copy>/deploy/install-harness.sh alan`.
- Each screener: `sudo <root's harness copy>/deploy/install-harness.sh --environment <env> screener`.

The script prints both commands.
