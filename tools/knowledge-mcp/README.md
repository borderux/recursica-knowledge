# The knowledge MCP server

Serves this repository's skills to the agents that build, review and maintain them — the UI designer, the UI design reviewer,
the knowledge maintainer — so none of them has to hold the corpus in context. There are 66 skill files totalling
roughly a quarter of a million tokens, which does not fit alongside an application.

**It holds no copy of the skills.** It reads `skills/` in the checkout it runs from. An earlier
server duplicated the knowledge into its own published package, and the two drifted: an agent's
answer depended on which copy it had reached, and nothing said which. That is the failure this
one is shaped to avoid, and it is why the server runs from a checkout or an export of this repository, never from a
copy of its own.

## The rule it enforces

**`skill_family` never returns a single skill.** It returns the skill plus everything its
`## Related skills` section says it needs, transitively. Links listed under "Only if
the screen also uses those components" are alternatives — a table points at cards — and are returned as `seeAlso`, not
loaded. Following them used to pull six unused skills, about 25,000 tokens, into an ordinary
form-and-table screen. The parser is `crossLinks` in `scripts/screen-skill-manifest.mjs`, shared
with `skills_for_screen` so the two cannot disagree.

That is the point of the server rather than a feature of it. A component skill tells you what a
component is; a design-rules skill tells you whether it belongs on the screen. Working from the
first alone is the most common way to produce something individually correct and collectively
wrong, and it is what a "find me the closest matching skill" endpoint would do every time while
looking like it helped. **There is deliberately no search tool here.**

## Tools

| Tool                   | What it answers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `router`               | The decision order, the precedence when rules collide, and when to stop and ask. Call it first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `skills_for_screen`    | Which skills apply to real files, computed from their adapter imports rather than judged. Takes `sources`, each file as `{ path, text }`; stdio also takes `files`, absolute paths.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `skills_for_component` | The skill for one adapter component's own code, computed, never judged: `name`, such as `TextField` or `text-field`, gives the one component skill whose slug is that name with case and dashes set aside, and no design-rules skill. No such skill, or more than one, is an explicit no skill (`skills` empty, `match` `"none"` or `"ambiguous"`, `why`), never a near name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `skill_family`         | The rules themselves — always as a family. `detail: "contract"` returns only each skill's checklist, open questions and, for a component, its inventory and "When not to use …" table, at about a quarter of the size — for when the full family will not fit (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `skill_section`        | One section of one skill, for the reasoning behind a contract item.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `skill_text`           | One whole SKILL.md, frontmatter included: `{ slug, group, path, text }`. For a checker that walks one skill's checklist, never for building a screen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `agent_prompt`         | One agent's built prompt, front matter included: `{ name, path, text }`. With no `target`, or `target: "claude-code"`, it serves `portable/claude-code/agents/<name>.md` for `barb`, `betty`, `checker`, `comparer`, `feisty` and `intake` only. `intake` is the harness's intake step, which decides an agent's next step from one chat message and the agent's menu of actions. With `target: "harness"`, it serves `portable/harness/agents/<name>.md` for `analyst`, `claire`, `lexicon`, `persona`, `porter-adapter`, `porter-starter`, `porter-release` (which reads an adapter's release notes for one prototype repo), `tagger` and the UI designer's twelve specialists only (`betty-frame`, `betty-forms`, `betty-data-display`, `betty-states`, `betty-responsive`, `betty-objects`, `betty-flows`, `betty-screens`, `betty-copy`, `betty-mock-data`, `betty-dialogs` and `betty-accessibility`), its two short layout methods `betty-main-pages` and `betty-header-footer`, the UI design reviewer's `barb-theme` and `explainer` (which turns one of the QA decision model's leads into a plain question), and `stu`, which answers questions about a project from the project's repos: the prompt for a model with no tools, which a harness gives the material in the message. Any other name is refused. |
| `agent_names`          | Every agent's and helper's permanent ID, from `agents/names.json`: `{ path, agents: [{ id, was, name, job, of, what }] }`. `was` is the old ID, and `of` is the ID of the agent a helper works for. `name` and `job` are null where there is none. A helper's Name here is its current one. An agent's Name here is only its default, because an admin can change the Name on the agent's page. A commit from before the file answers with an error that says the file is not in that commit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `knowledge_info`       | The commit served now: `{ commit, committedAt, servedSince }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `skill_image`          | One image a skill ships, such as a layout template. A served skill lists its images under `images`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `list_skills`          | Slugs, categories and one-line descriptions, for when there are no files to compute from.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `component_api`        | Real prop types from the adapter version a project installs. Takes `packages`, each installed adapter package's `package.json` text and declaration files; stdio also takes `project_root`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**Every answer names the knowledge commit it came from.** A tools/call result carries
`structuredContent.commit`, the 40-character commit, and its text ends with the line
`knowledge commit: <commit>`. An error names the commit too. A review or a design records the
commit, so a finding can be traced to the rules it was checked against.

`skills_for_screen` **imports** `scripts/screen-skill-manifest.mjs` rather than reimplementing
it. That is a correctness requirement: the UI design reviewer computes applicability with the same module, and a
second implementation would drift from it silently — a review that checked the wrong set of
skills reads exactly like a review that found nothing.

**`skills_for_component` is the component manifest,** for a review of an adapter's own component
code rather than a screen. A component's file imports the UI kit it wraps, not a Recursica adapter,
so `skills_for_screen` would name no component skill, only the design rules that apply to every
screen. Those are about composing a screen, not about a component's implementation. The component
manifest takes the component's name and returns its own skill alone. It matches exactly: lower case,
letters and digits only, against the `recursica-skill-<name>` slugs of the `components` group.
`Radio` is not `radio-button`, and `Text` is neither `textarea` nor `text-field`: a near name would
check a component against another component's rules. The QA decision model's component mode asks it
(`tools/quick-qa-analyst-kev/README.md`).

## Full text first, contracts when it will not fit

An ordinary ten-component screen needs 31 skills. In full that is about 120,000 tokens; as
contracts it is about 30,000. The router tells agents to read the full family when it fits, and
to fall back to contracts, plus each component's Accessibility section, only when it does not.

**The default stays `full`, and the test says it should.** Two screens were each built twice by
the same model, once from contracts and once from full text, and reviewed blind against the full
skills. The contract builds read 59–66% less skill text and broke more rules: 9 high-severity
findings against 3, most of them accessibility rules that were in the contract's checklists but
applied less reliably without the prose that explains them. Use `contract` only where the full
family will not fit, and fetch each component's Accessibility section with it.

Responses carry no frontmatter. The description is for choosing a skill, and repeating it for
every skill in a family cost 6% of the response. `list_skills` still returns it.

## Two modes

**stdio, for a person's Claude Code.** On Claude Code, run `npm run mcp:install` in the checkout.
It registers the server for every project, and `npm run agents:install` runs the same step. By
hand, the server needs no arguments when it runs from the checkout. Use an absolute path.

```json
{
  "mcpServers": {
    "recursica-knowledge": {
      "command": "node",
      "args": [
        "/absolute/path/to/recursica-knowledge/tools/knowledge-mcp/server.mjs"
      ]
    }
  }
}
```

Set `KNOWLEDGE_ROOT` only if you are running the file from somewhere other than the checkout it
belongs to. It exits non-zero when it cannot find `skills/`, rather than starting up and serving
an empty corpus. In stdio mode the commit is the checkout's `HEAD`, read with git, and files the
checkout changed but did not commit are served as they are.

**HTTP, the service.** `node server.mjs --http` serves MCP Streamable HTTP at
`http://127.0.0.1:<KNOWLEDGE_MCP_PORT>/mcp`. On the cluster, the kit runs it as a service of its
own. The kit is in the private `borderux/recursica-cluster` repository.

- **Loopback only.** The server binds 127.0.0.1, and no setting moves it. It refuses a request
  with an `Origin` header, or with a `Host` other than `127.0.0.1` or `localhost` at its port.
- **A key per caller.** Each request carries `Authorization: Bearer <key>`. A request without a
  known key gets HTTP 401 and nothing else. `KNOWLEDGE_MCP_KEYS` names a JSON file of each
  caller's key hash, `{ "callers": { "<name>": { "sha256": "<hex>" } } }`. The server reads the
  file again whenever the file changes, so a new key needs no restart. The log names the caller
  of each call, and never a key.
- **Stateless.** A client may send `initialize`, `tools/list` and `tools/call` as plain JSON-RPC
  POSTs, with `Accept: application/json, text/event-stream`. Each answer is `application/json`,
  with no session id. A notification gets 202. GET gets 405.
- **Contents, never paths.** The service runs as its own account, which cannot read a caller's
  files. `skills_for_screen` takes `sources` and `component_api` takes `packages`. The service
  refuses `files` and `project_root` and leaves them out of `tools/list`.
- **One commit per answer.** `KNOWLEDGE_ROOT` is a link to one export, such as
  `/opt/recursica-knowledge/current`. The server resolves the link once at the start of each call,
  so a call reads one commit, and the next call follows the link to a new export with no restart.
  An export names its commit in `.knowledge-export.json`. The service refuses to answer from a tree
  that names no commit.

## Two failure shapes it refuses

Both were chosen because they produce an answer that looks like a good one:

- **A screen path that is not on disk is an error, not an empty manifest.** An empty skill set is
  indistinguishable from a screen with nothing on it, and it is how an unreviewed screen gets a
  clean review. With `sources`, a local import of a file that was not sent is listed under
  `uncovered.unsentFiles`.
- **A component with no declaration in the installed adapter is reported as absent**, with the
  adapters that were searched. A prop documented in a skill and missing from the installed
  package is a problem to find before building on it.
