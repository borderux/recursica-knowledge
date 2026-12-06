# @recursica/knowledge

## 0.13.0

### Minor Changes

- b83c195: CircleChat host kit: `circlechat/check-agent.sh <handle>` checks how one agent behaves on a running CircleChat. Run it on the stack's control computer, by hand, after `setup-agent.sh`, which prints the command and never runs it. It works in a private throwaway channel, on throwaway tasks, and archives them at the end. It checks four things:

  - A request that arrives during a running turn still gets answered. Its run waits in the agent's queue and never fails.
  - A question gets asked once, then waits through heartbeats until a reply, and the agent then acts.
  - A task moved to review gets no comment, status change or file from the agent.
  - A reply past the chat limit (2,000 characters, or 600 with `CHECK_DELIVERABLES_ONLY=1` for a deliverables-only agent) is posted as its opening paragraph, with the whole reply attached as `reply.md`.

  It prints one PASS, FAIL or SKIP line per check and exits 1 on any failure. Each wait has a time limit, set by a `CHECK_*` variable. The check needs the CircleChat fork's agent queue.

  The check signs in as its own CircleChat account, made only for the check, and signs out at the end. The account is a member of the agents' workspace and never an admin, and the check stops when the account has another role. The email is `site.check_account` in site.json, or `agent-check@<site.public_host>`. The password is the new `CC_CHECK_PASSWORD` secret in the stack's GitHub environment: the "Deploy secrets" workflow passes it, and the secrets helper writes it to `$CC_DIR/agent-check.env` only, mode 600, owned by the owner. `kit/check-account.mjs` makes the account inside CircleChat's api container, with CircleChat's own password hashing, and sets the role back to member when the role changed. The account is locked except while a check runs: locked, its stored password is the hash of a random secret nothing keeps, and its sessions are ended, so the delivered password signs in nowhere. The secrets deploy and the full setup leave it locked. `check-agent.sh` unlocks it, runs the check, and locks it again on every way out, a failed check, an error and Ctrl-C included. The password reaches the container on stdin and is never printed.

  A member sees no run's error text and no agent's deliverables-only setting, so check 1 fails on any failed run of the request, and check 4 takes the setting from `CHECK_DELIVERABLES_ONLY`.

  Tests run the check on GitHub against a stand-in CircleChat that gives a member only what CircleChat gives a member and refuses the admin-only routes, and a scripted stand-in agent. Other tests cover the account step, the password file and the workflow's list of secrets, and the smoke install makes the account against CircleChat's real database.

  The rules for reading a request are in CircleChat's prompt for every agent, not in Loki's persona: the person's newest comment is the request and the title is a label, a request that names its deliverable is clear, and an agent asks once, then waits. Loki's persona is unchanged, and a test checks that it never contradicts those rules.

- 545eb27: CircleChat host kit: each agent that pushes to GitHub has a GitHub App of the agent's own. The app replaces a personal access token. The agents are Alan, Betty and Porter, and later Otto.

  - **`github_apps` in site.json.** Each agent's entry holds the app ID, the installation ID, the slug, the repos and the permissions. Each app has Contents and Pull requests, and Alan's app adds Issues.
  - **The private key stays with root.** Each app's key is the GitHub environment secret `APP_KEY_<AGENT>`. The secrets helper writes the key to a root-owned file outside the stack's folder. No agent, container, `.env` file or backup holds the key.
  - **A token service on the control computer.** The service makes an installation token for each agent, for the agent's repos and permissions. Each token lasts at most one hour. The service makes a new token when the token has 15 minutes left.
  - **The agent gets only the token.** The token goes to the agent's `.env` as `<AGENT>_GITHUB_TOKEN`. A port job asks the service for a token over Tailscale, with the job's task key. The job's token covers only the job's repo.
  - **Commits use the app's bot identity,** `<app-slug>[bot]`, with the bot's noreply email address.
  - **A manifest for each app.** `node circlechat/github/manifest.mjs` prints each agent's manifest and the steps to create the app.
  - **The key check finds private keys.** The check fails when a private key is in CircleChat's database, an agent's home or a backup.

  A stack with no `github_apps` block keeps working, with no push access.

  ### Upgrading

  1. Create each agent's app, as "GitHub access for agents" in `circlechat/README.md` describes. Save each app's private key as `APP_KEY_<AGENT>`.
  2. Add the `github_apps` block to site.json.
  3. Copy `circlechat/deploy/deploy-secrets.yml` to the private repo again. The new workflow passes each app's key.
  4. Deploy the secrets, then rerun `setup-host.sh` and `setup-node.sh`. Rerun `setup-agent.sh` for each agent.
  5. Delete `ALAN_GITHUB_PAT`, `BETTY_GITHUB_PAT` and `PORTER_GITHUB_PAT` from each GitHub environment, and revoke each token on GitHub.

- 53238fa: Alan on RecursicaChat 2.0 (version 0.3.0). There code runs each of his runs, and he proposes small changes to the skills' pre-flight checklists from what Barb's reviews show. A person reviews each pull request on GitHub and merges it. Alan never merges.

  - His RecursicaChat instructions are `portable/recursicachat/agents/alan/INSTRUCTIONS.md`, built from the new `agents/alan/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who he is, a run's five parts (gather, classify, draft, publish and report), the kinds of case, the checks each draft passes, and the three messages people send (`@alan signals`, `@alan status` and `@alan stop`). They also say how to answer any other message, and that a chat reply's one tool is propose_plan, for posting a plan.
  - A draft changes one checklist item: a rewording, or a move into the checklist's last sub-list, "Confirmed with the user, not in the code". Each pull request comes from an `alan/` branch, and carries counts and knowledge commits only.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, three starters, and the routes his runs ask for by role, `judge` and `reasoning`. The model is the stack's route, in `agents.alan.recursicachat` in site.json.
  - `PORTING.md` describes him on RecursicaChat. A test checks the built instructions.
  - His Buzz prompt, his Claude Code and opencode agents and his CircleChat persona are unchanged.

- e2081da: CircleChat host kit: `site.app_preview: "retired"` turns off the always-on app preview for a stack. The full setup then starts no `betty-proto` container and runs no `tailscale serve` rule for `site.preview_port`. It removes neither one left from before, and names each with the command to remove it. The setup never names a Tailscale Service, so a Service another program runs on the computer stays as it is. Any other value of `site.app_preview` stops the config check.
- 3a02efb: Barb on RecursicaChat 2.0 (version 0.2.0). There she runs every review in one fixed order (the code checks, Kev's first pass, a checker per skill, Feisty on every finding), and never skips Kev. The report gives the findings, the checks not made, and adapter issues drafted for a person to file.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/barb/INSTRUCTIONS.md`, built from the new `agents/barb/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who she is, the review's steps and report, the messages people send (`@barb review <screen path or pull request>`, `@barb right <n>` and `@barb wrong <n> <why>`), that the answers become Kev's training labels, that screenshots are not reviewed yet, and that a chat reply's one tool is propose_plan, for posting a plan.
  - Her `SKILL.md` runs the review with a shell and subagents, and skips Kev on a large file or a full review, so a `platform/recursicachat.md` alone would have claimed tools she has no access to there. Her RecursicaChat body is its own file, as Claire's is.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and three starters. The model is the stack's route, in `agents.barb.recursicachat` in site.json.
  - `PORTING.md` describes her on RecursicaChat. A test checks the built instructions.
  - Her Buzz prompt, her Claude Code agent and her CircleChat persona are unchanged.

- 4fe1bdf: Betty on RecursicaChat 2.0 (version 0.2.0). There she works through the brief stage: she pins the inputs, makes the facts sheet, asks each conflict as a "Needs you" question with its options as buttons, writes the brief, and asks people to approve it. People decide every conflict, and the record goes on a pull request in the project's private prototype repo, which a person merges.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/betty/INSTRUCTIONS.md`, built from the new `agents/betty/SKILL.recursicachat.md` and `platform/recursicachat.md`. They say who she is, the brief stage in order, the three messages people send (`@betty brief <design slug>`, `@betty status` and `@betty stop`), how to answer any other message, and that a chat reply's one tool is propose_plan, for posting a plan. The map and the prototype stages come later, and the instructions say so.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and three starters. The model is the stack's route, in `agents.betty.recursicachat` in site.json.
  - `PORTING.md` describes the fence on RecursicaChat. A test checks the built instructions.
  - Her Buzz prompt, her Claude Code agent and her CircleChat persona are unchanged.

- 338f72e: Betty 0.3.0 and Barb 0.4.0: thirteen specialists for their harnesses, served by the knowledge server.

  - `agents/betty/subagents/betty-<part>/` holds one method file for each part of a design: `betty-frame`, `betty-forms`, `betty-data-display`, `betty-states`, `betty-responsive`, `betty-objects`, `betty-flows`, `betty-screens`, `betty-copy`, `betty-mock-data`, `betty-dialogs` and `betty-accessibility`. Each is built for the harness only, to `portable/harness/agents/<name>.md`.
  - `betty-frame` is written in full. It proposes the app's shell for a Designer to approve before any screen is built: the navigation model, the layout template, the header and footer, the breadcrumbs, the shell on a phone, and the tokens the shell uses. Each decision cites the design-rules skill and section it followed. Each decision it cannot settle becomes an open question, never a guess.
  - The other eleven are scaffolds: the role, the material, the decisions, the skills and what each reports as open. Each one's steps are filled in when its harness pass is built.
  - Barb's `barb-theme` is a scaffold too. It runs last on a version, once Barb's rounds have settled and before a person approves the version. It judges only whether each token is used for the token's stated purpose, after code checks for hard-coded values, unknown tokens and restyled components. Each finding quotes the code, and code drops a finding whose quote does not match. It reports which theme it checked against.
  - `agent_prompt` with `target: "harness"` serves all thirteen.

- 4bcf647: A skill's `## Pre-flight checklist` may end with a sub-list headed `### Confirmed with the user, not in the code`. The sub-list holds each checklist item about how the design was made: what the user confirmed or asked, the object map, or where a decision came from. No screen's code can show such an item. `AGENT.md` and `WRITING.md` describe the sub-list. No skill has the sub-list yet: each move of items into a sub-list comes as its own pull request.

  - **`skills:structure:check`** accepts the sub-heading once, as the last block of the checklist, with at least one `- [ ]` item. The check refuses the sub-heading outside the checklist, with no items, twice, or with other content after the items. The check also refuses any other sub-heading in the checklist, so a misspelled sub-heading is caught.
  - **Kev** sets the sub-list's items aside as not checkable, with no question to the engine, the way Kev sets aside an item the "checkable from source" question rejects.
  - **Every other checklist reader** still counts the sub-list's items as checklist items: the manifest check, the version bump, the skill review, the open-questions check, the writing check, and the knowledge server's `contract` detail.

- a41f174: Every checklist item in every skill ends with an impact: `` `impact: high` ``, `` `impact: medium` `` or `` `impact: low` ``. The impact says how much breaking the item hurts a persona, and a review weighs each finding by the impact of the finding's item. No item's words changed. `docs/CONTRIBUTING_SKILL.md` gives the format and the rubric, and the skill template has an example item.

  - **`skills:structure:check`** refuses a checklist item with no impact tag, two tags, another value, or a tag anywhere but the end of the item's last line.
  - **Every checklist reader strips the tag** and returns the impact as its own field: `checklistItems` in `scripts/lib/skill-sections.mjs`, and `checklist` and `loadSkill` in Kev. So code that matches an item word for word, such as Kev's labels, sees the same text as before. Kev's scoring also strips a tag that a finding copied.
  - **`skills:versions`** records an impact added or changed as a minor bump, and **`skills:review`** flags the change once instead of as a lost code span.
  - **The open-questions check** reads the topics without the tag.

  ### Upgrading

  A review harness that reads checklist items with its own parser must strip the trailing tag before this release reaches the harness's knowledge server. Otherwise each item's text carries the tag, and any match by text fails.

- 27a6620: ## CircleChat host kit changes since 0.12.0

  The CircleChat host kit changed in many places since 0.12.0. The changes below are grouped by area.

  ### Model keys and the gateway router

  - **Only the model gateway holds the cloud keys.** Every agent and every port job sends each model request to the stack's gateway. LiteLLM reads the keys from `model-keys.env`, so no container's settings show a key.
  - **A router sits in front of LiteLLM.** The router checks each agent's gateway key, picks the model, and writes one spend log line per request. The router passes on only model requests, so LiteLLM's admin endpoints stay out of reach.
  - **`model_keys` and `agents` in `site.json`.** `model_keys` names each cloud key, with the key's provider, model and agents. `agents` sets each agent's routes and cloud switch.
  - **Each task's "Cloud models" setting decides when a cloud model answers.** The choices are Cluster only, Cloud after a wait, and Cloud now. A route lists only the cluster's models, so a busy cluster never calls a cloud model.
  - **Each key lives in GitHub as `MODEL_KEY_<NAME>`.** `deploy/set-model-keys.sh` asks for each value at the keyboard and saves the value as a GitHub secret.
  - **Port jobs get a task key.** A port job calls the gateway with a key for one task, and holds no cloud key.
  - **The key check fails when a cloud key leaks.** `gateway/key-check.mjs` looks in CircleChat's database, the agent homes and the backups. The check never follows a symlink.
  - **Every Hermes setting that picks a model points at the gateway.** The setting covers the main model, compression summaries, side tasks and subagents. `setup-agent.sh` stops and names each setting that would still skip the gateway.
  - **The gateway accepts a key from each network the gateway joins.** Before this fix, every agent got `403 outside_cluster`.

  ### Model servers

  - **A computer can run several model servers.** Each node in `site.json` lists `servers`, of the kind `ollama` or `mlx-lm`. An mlx-lm server runs on a Mac only.
  - **Any agent can use any server and model.** A route names a model as `<node>/<server id>/<model id>`. The spend log names the server and the model, so runs compare by model.
  - **Each model records its memory.** The config check refuses a node whose models need more than the node's `model_memory_gb`.
  - **Ollama's settings come from `site.json`.** An Ollama server sets `context_length`, `parallel` and `keep_alive`.
  - **Agents never reach a model server's own API.** The outgoing filter closes every model server port, so only the gateway reaches a model server.

  ### Client and demo stacks

  - **A stack runs on the computers picked for the stack.** `site.computers` names one computer or the whole cluster. `kit/stack-site.mjs` writes the stack's `site.json` from the cluster's `site.json`, with free ports.
  - **A demo stack follows a client stack's rules.** A demo gets cloud keys only with a recorded permission: who granted the permission, the date and who pays. Without a yes, a demo runs on local models only.
  - **Limits make a large computer act like a smaller one.** `nodes[].limits` caps a stack's CPUs, memory and model memory. The setup leaves out each model that does not fit, and names the model.
  - **`offboard.sh check` checks the cluster's own stack too.** The check covers each model server, Kev's model, the job runner and the gateway.

  ### Security fixes

  - **Root runs the kit only from a checkout outside the agents' workspace.** `kit/check-kit.sh` refuses a checkout inside a workspace, and a checkout another account can change.
  - **Root never follows a symlink an agent planted.** `kit/safe-files.mjs` takes every write in the workspace and the agent homes. `sync-skills.sh` and `setup-agent.sh` run as the stack's owner, never as root.
  - **No kit script runs git in the shared workspace.** An agent can change a checkout's git hooks, and git runs the hooks.
  - **A secrets deploy and a release upgrade need no password-free sudo.** The secrets helper and the root update job take each step that needs root. The database password passes on stdin, never on a command line.
  - **The job runner listens only on loopback and Tailscale.**
  - **The firewall rules pass Tailscale's addresses only on the Tailscale adapter.** The rules cover pf on a Mac and the Windows firewall.
  - **CircleChat's caddy, postgres and redis images are pinned by digest.**
  - **No setting holds a value from one install.** `site.stack_name`, `site.timezone` and `site.cloud_models.payer` replace the values the kit had built in.

  ### Slack messages

  - **Each Slack message names the computer or the stack that sent the message.** A computer can set an emoji in `nodes[].slack_icon`. Slack shows both only when the Slack app has the `chat:write.customize` scope.
  - **The backup and the restore test report every failure to Slack, once.**
  - **The update job posts when Lima or Colima has a new release.**

  ### The network check

  - **The cluster agent checks each computer's network every 5 minutes.** The agent posts in the cluster's Slack channel when one of three things happens:
    - The default route leads to a router other than `nodes[].router`.
    - github.com resolves to an address outside GitHub's own ranges.
    - The computer's office network address changes.

  ### Kev's private notes

  - **Kev's disagreement notes go to a private repo.** The notes can quote the application's code. The hourly job pushes only to the repo in `data.repo`, and refuses a public repo.
  - **A person reviews the notes before Kev's training reads them.** Each change opens a pull request. Training reads only the notes on the private repo's `main` branch.
  - **The job is off by default.** With no `data.repo`, neither job runs.

  ### The setup on a Mac

  - **The kit runs Colima and Ollama as LaunchDaemons.** A full `setup-host.sh` on a Mac installs both. The setup stops when a second Colima or Ollama daemon runs outside the kit.
  - **Each Colima VM stops cleanly before a Mac restart.** A VM can lose writes when macOS restarts under the VM.
  - **The gateway's port for port jobs goes through `tailscale serve`.** Colima's VM does not hold the Mac's Tailscale address.
  - **The gateway and the backup work under Colima.** The stack's owner owns the gateway's secrets and the backup's staging folder. Colima reads the Mac's files as the owner.
  - **Root jobs get `HOME` and the full path to `chown`.** The backup and the restore test failed on a Mac without both.
  - **The setup serves CircleChat and the app preview on the tailnet.** With `site.proxy` set to `tailscale`, the setup runs `tailscale serve` and checks the result.

  ### Upgrading

  Make each change below on an existing install before upgrading:

  1. **Add `site.stack_name` and `site.timezone` to `site.json`.** Set `stack_name` to the name of the stack's GitHub environment. Set `timezone` to the time zone the reboot buttons used. Without `stack_name`, the backups move to a new path, and the secrets helper accepts only `cluster`.
  2. **Rename the GitHub secret `ANTHROPIC_API_KEY` to `MODEL_KEY_DEFAULT`.** Move `PORTER_ANTHROPIC_API_KEY` to a `MODEL_KEY_<NAME>` secret too, and list `porter` in that key's agents.
  3. **Remove `data.kev_disagreements_branch` from `site.json`.** The config check refuses the setting. Set `data.repo` to a private repo to keep the notes job.
  4. **Clone the kit to a checkout outside the agents' workspace,** such as `~/recursica-knowledge`. Root refuses to run a checkout inside the workspace.
  5. **Rerun `setup-host.sh` and `install-cluster.sh` from that checkout.** Also rerun `install-secrets-helper.sh`, and `setup-pc.sh` on Linux or in WSL.

- 09cdc2a: CircleChat host kit: `setup-agent.sh` registers CircleChat's own MCP server, the `circlechat-mcp.mjs` CircleChat puts in each agent's home, in the agent's Hermes settings, for every agent but Loki. Commenting on a task (`task_comment`), moving a task (`update_task`) and attaching files to a task (`share_to_task`) become tool calls the agent makes mid-turn.

  - The entry takes only those three tools. Each sends one action to CircleChat's `/agent-api/act`, which runs the same executor and checks as an action in the agent's reply, so a tool call can do nothing the agent's actions cannot. `share_to_task` attaches only a regular file under `/workspace`, at most 20 MB and never through a link; the CircleChat fork's server has the tool from its pull request #30 on. Every other tool stays off, `upload_file` included, which uploads any file in the container and skips those checks.
  - The server signs each call with the agent's own bot token. The entry names `${CC_BOT_TOKEN}`, which Hermes fills in from the token CircleChat hands the agent's container, so no token is written in the home. The entry replaces the one CircleChat writes with `CC_MCP_TOOLS=on`, which holds the token in its arguments.
  - The config is read and written through `kit/safe-files.mjs`, and a symlinked `circlechat-mcp.mjs` stops the setup. A home without the file gets no entry, and the setup says so.

  `kit/mcp-entry.mjs` takes `--env NAME=VALUE` and `--include TOOL`, and `setMcpServer` writes a server's `env` and `tools.include`, refusing a name that could break the YAML.

- e88d258: Claire on RecursicaChat 2.0 (version 0.2.0). On RecursicaChat she analyzes a study in a research repo in GitHub, not in BigQuery and Drive. She proposes terms, tagged quotes, findings, personas and themes as a pull request, which a research reviewer merges.

  - Her RecursicaChat instructions are `portable/recursicachat/agents/claire/INSTRUCTIONS.md`, built from the new `agents/claire/SKILL.recursicachat.md` and `platform/recursicachat.md`. Her Buzz prompt and her Claude Code agent are unchanged.
  - She works one interview and one pass per turn, and keeps her progress on her pull request's branch, so a restart or a long study loses nothing.
  - `runtime/recursicachat.json`: autonomy `ask`, the Docker sandbox, and four starters.
  - Her repo tools come from the Claire repos MCP server, which runs outside the RecursicaChat server through her two GitHub Apps. An admin adds it on the server and grants it to Claire alone.
  - `scripts/build-agents.mjs`: an agent can keep one target's body in `SKILL.<target>.md` when its method differs there. `scripts/check-writing.mjs` checks those files too.

- 381b057: CircleChat host kit: cloud-model requests in Slack. In CircleChat, a person who is not an approver asks to move a task off "Cluster only". An approver answers the request in the stack's Slack channel.

  - **`cloud_approvers` in site.json.** Each entry holds the person's CircleChat email and Slack user ID.
  - **A receiver on the stack's own network.** `cc-cloud-requests` takes CircleChat's request webhook and checks the webhook's signature. The receiver then posts the request in the stack's channel, with an Approve and a Deny button. The post mentions each approver. The receiver has no published port.
  - **Only a cloud approver presses either button.** "Approve" needs the person's authenticator code, like "Resume". "Deny" needs no code. The cluster agent on the stack's control computer checks the person again. The agent then calls CircleChat's answer API with the service token and the approver's email. The Slack app replies in the thread with the result.
  - **Two secrets in root-only files.** `setup-host.sh` makes `CLOUD_APPROVAL_TOKEN` and `CLOUD_REQUEST_WEBHOOK_SECRET` once, in `cloud-approvals/` in the stack's folder. CircleChat's api reads both from the files, and gets `CLOUD_APPROVERS` and `CLOUD_REQUEST_WEBHOOK_URL`.

  A stack with no `cloud_approvers` keeps working as before. The requests need the CircleChat fork's cloud-model requests.

  ### Upgrading

  1. Add `cloud_approvers` and `site.slack_channel_id` to the stack's site.json.
  2. Enroll each approver who is not on `APPROVERS`: `node circlechat/cluster/enroll.mjs <slack user id, lowercase>`. Save each secret as `TOTP_SECRET_<SLACK USER ID>`, and deploy the cluster's secrets.
  3. Rerun `setup-host.sh` in a terminal, so the setup can make the two secret files.

- ae19ef4: CircleChat kit: the cluster agents watch each computer's kit services, and each other at each computer's Tailscale address.

  - **Each computer watches every other computer.** Each agent asks every other computer's agent at that computer's Tailscale address, `tailnet_address` or `address` in site.json. Before, a helper asked the control computer at `host.docker.internal`, which only the control computer's containers resolve. So no helper watched the control computer. A computer silent for 3 minutes posts in the cluster's channel, and again when the computer answers.
  - **Kit services in each report.** Each agent's `/status` lists the state of the computer's kit services. The services are kev-engine, jobd and the RustDesk server's two containers. An Ollama server joins once a route names one of the server's models. A watching computer posts when a service has been down for 3 minutes, and again when the service answers. The report holds names and states only.
  - **Restarts.** A kit service or container that restarts more than 3 times in an hour gets one post in the cluster's channel.
  - **No error each minute on a helper.** The egress step reads only the filter logs that exist, so a helper with no stack folder logs no error. A test now covers the step.

  The config check warns about a computer no other agent can reach. `install-cluster.sh` writes the agents' Tailscale addresses too. A running agent picks up the change when the agent restarts, with `install-cluster.sh` or a kit release.

- bec29f0: CircleChat host kit: `circlechat/forgejo/install.sh` sets up a self-hosted Forgejo on the control Mac from site.json's `forgejo` block, in its own Colima VM, under its own hidden account, from a pinned image. Sign-in is Google only, for one Google Workspace domain: no password form, no password over the API, and no new account except through Google. Nothing is visible without signing in, every repository is private, and nothing leaves the computer but the sign-in. `circlechat/forgejo/check.sh` prints pass or fail, and CI runs it against the pinned image.
- 8e174d8: CircleChat host kit: the gateway's spend log notes a request that names no route. Such a request, for example one naming a model, still goes to the agent's first route, as before, and its line now carries `asked`, the name it gave (cut to 80 characters). An agent asks for a route by its role and never names a model, so `asked` shows any agent or tool that still does. A later change can refuse these requests once the log stays clear.
- 13b44db: The model gateway passes a program's Kev-engine requests to the engines, for a program whose gateway block lists Kev's computers.

  - **`gateway.kev` in a `recursicachat.services` entry** names the computers whose Kev-engine the program's key may reach, best first, such as `"kev": ["machine-2"]`. The config check refuses a computer that isn't a node, runs no Kev-engine, or has an engine listening on a loopback address only, which the gateway in Docker can't reach. `gateway.json` gets each engine's URL, from the `--host` in its kev-engine service's command, or the computer's address.
  - **`POST /v1/systemone`** on the gateway takes the program's gateway key and sends the request to the first engine, with the engines' own key in place of the program's. An engine that can't be reached, or answers 429 or 5xx, passes the request to the next. With none answering, the program gets 502, naming each engine's failure. An agent's key, and a program's key with no `gateway.kev`, get 403. The program's caps count these requests, and the spend log names the route `kev` and the engine, never a question or an answer.
  - **The engines' key** is the gateway's copy of `KEV_ENGINE_KEY`, `kev-engine.key` in its state folder. `setup-host.sh` writes it from `.env`, and the secrets helper writes it whenever the deployed key differs. The gateway reads the file at each request, so a rotated key applies with no restart, and a changed `KEV_ENGINE_KEY` still recreates no gateway.

  A program now reaches Kev-engine without holding the engines' key, under the same caps as its model requests.

- 463f06a: A program that only asks models, such as an eval, gets a gateway key of its own without a service on the RecursicaChat 2.0 server.

  - **A `recursicachat.services` entry with a gateway block and no `agents`** drives no agent. The config check takes it, and an entry with neither agents nor a gateway block is still refused.
  - **`rc-service.sh` gives such an entry only its gateway key,** in the entry's `file` itself: the entry's account's own, mode 400, in a folder that belongs to root, checked on the gateway as for any service key. The server gets no service, no token and no driven agent for it.
  - The gateway gives it the handle `svc-<name>`, with its routes, its two caps and any `kev` computers, as for any program.
  - **Removing the entry and rerunning `setup-host.sh` makes the gateway refuse its key.** No other entry's key or token changes.

- 9f7b248: CircleChat host kit: a cluster model's reply carries Ollama's own timings. LiteLLM's Ollama chat transform keeps Ollama's token counts and drops its timings. `gateway/start-litellm.py` now wraps that transform before LiteLLM starts, so the reply's `usage` gets `prompt_eval_duration`, `eval_duration` and `load_duration`, in nanoseconds, from Ollama's `/api/chat` reply. A caller that reads those fields, such as a harness's model client, can then show the server's own time. The token counts and every other field of the reply stay as LiteLLM makes them.

  Only a model on Ollama's own chat API gets the timings: a model with `context_length` in site.json, which LiteLLM reaches as `ollama_chat/<model>`. A streamed reply and a model on Ollama's OpenAI-compatible API carry no timings. LiteLLM now runs inside the script's own process, through LiteLLM's own `litellm` command, so the wrap holds. When LiteLLM's code differs from what the wrap expects, as a newer image might, the script writes one line to stderr and starts LiteLLM as before.

  The change takes effect when the gateway's LiteLLM container restarts on the new `start-litellm.py`.

- 9221172: CircleChat host kit: the gateway's spend log shows where each model request's time went. Each line gets `gateway_wait_ms` (the request's arrival to the send of the try that answered, with the retries and back-offs while the cluster is busy), `upstream_ms` (that send to the answer's end), `tries`, and for a cluster model `server_wait_ms`, the estimated wait for a free slot at the model server, with `ahead`, the request's place in that queue.

  LiteLLM drops Ollama's own timings, so the gateway estimates the server's wait from the requests it sends: each cluster model has its server's `parallel` slots from site.json (an mlx-lm server has one), and a request sent while every slot is busy waits until the oldest request ahead of it ends. A server with no `parallel` in site.json logs no server wait. `gateway.json` now names each route's cluster models in order and each cluster model's `parallel`. Nothing changes for a request's routing.

- e5024af: Kev runs on one adapter component's own code, against its own skill. The knowledge MCP server (0.3.0) adds `skills_for_component`, the component manifest: an adapter component's name maps to its one component skill exactly, case and dashes aside, with no design-rules skill, and no match or two matches is an explicit no skill. Kev 0.2.0 adds a component mode (`--component <name> --items <file>`): it asks the component manifest, asks only about the checklist items the caller puts in scope, and runs its usual passes. Screen mode is unchanged. Kev labels may carry an optional `scope`, `"screen"` or `"component"`, checked when present, so labels without it stay valid; the kev-data pull request says what it means.
- bf5f8e1: CircleChat host kit: the Kev notes push has a GitHub App of the push's own. The app replaces the personal access token `KEV_DATA_GITHUB_PAT`.

  - **`data.github_app` in site.json.** The block holds the app ID, the installation ID and the slug. The app's one repo is `data.repo`, the private notes repo.
  - **The permissions are fixed in the kit.** The app has Contents and Pull requests, both read and write, and Metadata read. site.json can't add a permission or a repo.
  - **The token service makes the push's token.** The token covers only `data.repo`, and lasts at most one hour. The service writes the token to `$CC_DIR/kev-data.env` as `KEV_DATA_GITHUB_TOKEN`, with mode 600, and never writes through a symlink.
  - **The private key stays with root.** The key is the GitHub environment secret `APP_KEY_KEV_DATA`. The secrets helper writes the key to `kev-data.pem`, next to the agents' keys.
  - **Each notes commit uses the app's bot identity,** `<app-slug>[bot]`.
  - **The old token is retired.** The secrets helper removes `KEV_DATA_GITHUB_PAT` from `kev-data.env`, and asks to delete the secret.
  - **A manifest for the app.** `node circlechat/github/manifest.mjs kev-data` prints the app's manifest and the steps to create the app.

  ### Upgrading

  1. Protect the notes repo with `bash circlechat/github/protect-repo.sh <owner>/<repo>`, so only a repo admin merges a pull request.
  2. Create the push's app, as "Kev's review data" in `circlechat/README.md` describes. Install the app on the notes repo only.
  3. Save the app's private key as `APP_KEY_KEV_DATA`. Send the key to `gh secret set` on stdin, then delete the key file with `shred`.
  4. Add `data.github_app` to site.json.
  5. Copy `circlechat/deploy/deploy-secrets.yml` to the private repo again. The new workflow no longer passes `KEV_DATA_GITHUB_PAT`.
  6. Deploy the secrets, and rerun `setup-host.sh`.
  7. Delete `KEV_DATA_GITHUB_PAT` from each GitHub environment, and revoke the token on GitHub.

- b768deb: CircleChat host kit: `setup-node.sh` never restarts a running Kev engine on its own. Before, a rerun restarted kev-engine whenever the engine's command or secrets file changed, by hand or in the update job's run, which stopped the engine's work.

  - **A held restart:** when a running Kev engine's unit would change, the setup writes nothing and restarts nothing. The engine keeps running with the old unit. The setup prints one line, `Held for a person: ...`, with what would change and the command that applies the change.
  - **To apply:** `KIT_RESTART_KEV=1 <kit>/circlechat/setup-node.sh <computer>`, as the owner, when the engine is idle. The update job runs the setup with `KIT_HOLD_NETWORK=1`, which ignores `KIT_RESTART_KEV`.
  - **One post:** the setup records the held change in `~/.recursica-kit/held-restarts/<service>`. Each hour, the update job posts once in the cluster's channel for each held change, again for a newer change or after 24 hours, as for held network changes (`cluster/held-restarts.mjs`). The record clears once a person applies the change, or once the unit no longer changes.
  - **No hold** for an engine with no unit yet, or an engine that doesn't run: the engine installs and starts as before.

  ### Upgrading

  Nothing to run. The first update that carries this change edits the job installer in `kit/lib.sh`, so the update job asks a person to run `install-cluster.sh` once, as for any edit there.

- 97654dc: CircleChat host kit: a Kev engine runs from a copy of the Kev code that root owns, at a pinned commit, with checked model files, and offline. Before, the engine ran `uv run` from a person's own checkout, which the person's account could change, nothing checked the model files, and the engine contacted Hugging Face at each start.

  - **The `kev` block:** a Kev engine in a node's `services` names `kev.code` (repo and a full commit id), `kev.model` (`org/name@<commit>`) and `kev.weights` (the SHA-256 of each file of the engine's model and the base model), and `args` with `--port`. The config check refuses an engine with no `kev` block, a `dir` or a `command`, a revision that isn't a full commit id, or a SHA-256 that isn't 64 hex characters.
  - **The copy:** `setup-node.sh` builds `/opt/recursica-kev/<commit>` once: `git clone`, the commit checked out, `uv sync --frozen --extra serve` with uv's own Python in the copy, then root takes the copy. The engine runs the copy's `venv/bin/python -m kev.serve`, never uv. A good copy is left alone, and a copy of an older commit stays in place.
  - **The hashes:** before the engine's unit is installed, the setup checks each listed file in the Hugging Face cache, after downloading any missing file. A missing file or a wrong SHA-256 refuses the engine, and the setup exits nonzero after the other services. `node circlechat/kit/kev-engine.mjs check <site.json> <node>` runs the same check alone and changes nothing.
  - **Offline:** each model must resolve from the cache with `HF_HUB_OFFLINE=1`, and the engine's unit always runs with `HF_HUB_OFFLINE=1`.
  - **The update job** builds no copy and downloads no model. The job's run prints `Held for a person: ...` with the command to run by hand.

  ### Upgrading

  The kit refuses a site.json whose Kev engine has no `kev` block, and a kit from before this change refuses a Kev engine with no `dir` and `command`. So copy the new site.json to each computer right after the update that carries this change, then on each computer with a Kev engine, as the owner:

  1. `circlechat/setup-node.sh <computer>`: builds the copy, downloads any missing model file and checks every file. A running engine's restart waits for a person.
  2. When the engine is idle: `KIT_RESTART_KEV=1 circlechat/setup-node.sh <computer>`.

  The person's own checkout, such as `~/kev`, is no longer used. Remove the checkout by hand if nothing else needs the checkout.

- efdd087: CircleChat host kit: a person can mark every Kev label up to a cutoff as excluded from training. The labels stay in the private notes repo, and Kev never trains on them.

  - **`data.excluded_labels` in site.json** lists cutoffs, each `{ "before": "<UTC time>", "reason": "<one line>" }`, such as `[{ "before": "2026-12-03T08:00:00Z", "reason": "answers given before the questions were clear" }]`. A label is excluded when its `at` is before any entry's `before`. With an entry, a label whose `at` isn't a time is excluded too. Without the setting, nothing is excluded.
  - **The config check refuses, by name,** a setting that isn't a list, an entry with any key but `before` and `reason`, a `before` that isn't a UTC time ending in `Z`, and an empty or multi-line `reason`. The setting needs `data.repo`.
  - **The nightly pull leaves the excluded labels out** of `$CC_DIR/kev-reviewed/kev-labels.jsonl`, and prints a line for each entry, with its count and reason, and one for labels with no readable time. A setting the config check would refuse stops the pull: it removes `kev-labels.jsonl` and exits 1, so training reads no label until the setting is fixed.
  - **The hourly push still sends every label.** Nothing is deleted or rewritten. The pull request's body says how many of the labels in `kev-labels.jsonl` are excluded, for each entry with its reason.

  ### Upgrading

  Nothing to do. To exclude labels, add `data.excluded_labels` to site.json and rerun the config check.

- 4a85b8d: CircleChat host kit: every real design review feeds Kev, and no eval run ever can. The review harnesses' Kev labels go to the private notes repo, for a person to review, beside Barb's notes.

  - **`kev_labels` in a `recursicachat.services` entry** names the folder where that review harness writes its Kev labels, one JSON line each (Kev labels, version 1). The config check takes a full path only, on the cluster's own stack with `data.repo` set, outside the server's folders, the entry's `state`, another entry's folder, and every checkout and stack folder.
  - **The hourly push gathers every `*.jsonl` file in every label folder** and merges the new lines into `kev-labels.jsonl` on its notes branch: main's file, then each new line once, in order, so a person's later decision stays after the earlier line. The visibility check before each push, the single pull request and the bot identity stay as they were.
  - **The push refuses a folder** that is a symlink, belongs to another account than the entry's, is writable by its group or others, or sits in a git checkout, **and a file** that is a symlink, has a second hard link, belongs to another account or is writable by its group or others. One line names each refused path. Nothing from it is pushed, the rest still is, and the job exits 1.
  - **A file with any eval label, or any line that isn't a label, is refused whole,** with the file's name and the count of such lines.
  - **The nightly pull writes `$CC_DIR/kev-reviewed/kev-labels.jsonl`** from the repo's `main` branch only, keeps only the labels with `"run": "review"`, and prints the count it dropped. So an eval label can't reach training, even if a person merged one.

  ### Upgrading

  1. Have each review harness's installer make its label folder: the service's account, the group `staff`, mode 0750, each file 0640.
  2. Add `kev_labels` to the harness's entry in `recursicachat.services`, and rerun `setup-host.sh`.

- cce8977: CircleChat host kit: CircleChat 1.x is gone from the kit. The kit no longer installs, starts, updates, backs up or checks CircleChat 1.x, its agents or its Slack notifier. The kit keeps the model gateway, the job runners and the port-job path, Kev, the app preview, the GitHub token service, the RecursicaChat 2.0 server's scripts, the cluster's services and the update job.

  Removed:

  - `setup-agent.sh`, `sync-skills.sh`, `check-agent.sh` and the agent check's own account (`kit/agent-check.mjs`, `kit/check-account.mjs`).
  - The Slack notifier (`notify/`) and the cloud-model requests in Slack (`cluster/cloud-requests.mjs`, the Approve and Deny buttons).
  - The cluster agent's Stop and Resume buttons and the one-time consents of 1.x's agents' filter.
  - 1.x's backup and test restore (`backup/`), the release watcher and the storage move (`kit/carry-storage.sh`).
  - The Hermes helpers for 1.x's agent homes, and the router's read of 1.x's database.

  A site.json that still sets `site.circlechat`, `site.check_account`, `cloud_approvers`, `notify.slack`, `notify.events` or `notify.people` still loads. The config check warns for each one.

  New names: the stack's folder is `~/recursica-stack`, the agents' workspace is `~/recursica-workspace`, and the gateway's Docker network is `gateway-models`. A client stack's folder is `~/tenants/<name>/stack`. A computer keeps 1.x's names until a person runs `circlechat/migrate-off-1x.sh`. Until then every script and job uses the old names.

  `setup-host.sh` has a new held step: the removal of 1.x's jobs. The hold on network steps now also covers steps that can interrupt running work. The image refresh runs `setup-host.sh --upgrade` with `KIT_HOLD_NETWORK=1`.

- 0ede5ac: CircleChat host kit: a new site.json setting, `updates.follow`, picks how the kit checkout moves on each computer. `"releases"` is the default and keeps the current rule: only an approved kit release installs. With `"main"`, the hourly update job, `cluster-updater`, moves the kit checkout on every computer to each new commit on main. Every computer follows main, the control computer and each helper. Before, a helper's kit checkout never moved, because a helper hosts no stack.

  Each hour, on a computer whose kit follows main, the update job takes six steps (`cluster/follow-main.mjs`):

  1. The job fetches `origin/main` into the kit checkout, as the owner.
  2. GitHub must show each new commit as verified. One commit that GitHub doesn't verify stops the update, and the cluster's Slack channel gets one alert for the commit.
  3. The update waits until RecursicaChat 2.0 is quiet, the rule of kit #257. A helper runs no server, so a helper never waits.
  4. The kit checkout fast-forwards to the new commit.
  5. The job runs each setup the change touches again: `setup-host.sh` on the control computer, and `setup-node.sh` and `install-cluster.sh` on each computer. The job never runs `rc-deploy`.
  6. The cluster's channel gets one line: the computer, the old and new commit, and the result.

  A setup runs again only when the owner has password-free sudo, because each setup calls sudo. Without password-free sudo, the line names each command to run by hand. On the control computer, `setup-host.sh --upgrade` still runs with root's own steps.

  A failed setup posts the last lines of the setup's output. Text that looks like a key or a token is hidden. The kit checkout stays at the new commit for a person to look at. The next update waits for a newer commit on main, and runs the failed setup again.

  A kit that follows main installs no release. The control computer posts no new release, and "Upgrade now" installs nothing. `updates.follow` belongs in the cluster's own site.json only. The config check refuses the setting in a client or demo stack's site.json.

- 15ff792: CircleChat host kit: a new kit release installs only after an approver approves the release in Slack. The approval needs an authenticator code.

  - **One post per release.** Each hour, the update job on the cluster's control computer looks for a new kit release. The job posts the release once in the cluster's Slack channel, with the version, the release notes and an "Install" button.
  - **One approval for the whole cluster.** "Install" needs an approver and a 6-digit authenticator code, like "Resume". The Slack app sends the approval to the cluster agent on every computer. Each computer installs the release at the next hourly check.
  - **Held until approved.** Until an approval, every computer holds the release, and nothing installs. The job posts a reminder once a day.
  - **A new major version still asks first.** "Upgrade now" now needs an authenticator code, and counts as the release's approval.
  - **A log of each approval.** Each computer logs the release, the approver, the time and the computer in `/var/lib/agent-cluster/release-approvals.log`.

  Every other update keeps the same rules. Such updates include images, Ollama, the operating system and the CircleChat fork's commits.

  ### Upgrading

  The update job holds each kit release after this release. To install a release, an approver presses "Install" in the cluster's Slack channel. Each approver needs an authenticator code from `enroll.mjs`.

- 3b7b438: CircleChat kit: with `updates.follow` set to `"main"`, the update job restarts each kit service whose own code changed since the service started. Before, a running service kept the service's old code after a fast-forward. Only a setup or a reboot restarted the service.

  - **A service's own code** is the service's entry file and each file the entry imports. The job compares each file's change time with the service's start time.
  - **At once:** the cluster agent, which runs the network check, the cluster's Slack app, jobd and the GitHub token service.
  - **When RecursicaChat is quiet:** the model gateway and LiteLLM. kev-engine runs from the engine's own checkout, so a kit change never restarts kev-engine.
  - **The model gateway** runs a copy of the router's files. When the copy differs from the kit's files, the job copies the files again and restarts the gateway.
  - **One post per restart** in the cluster's channel, with the service and the kit's commit.

  The job never restarts RecursicaChat this way, and never runs a setup this way. A service whose code didn't change never restarts.

- 35302d7: Knowledge MCP server: `knowledge.instance` in site.json runs a second server on the control computer, for a stack of its own. It has its own account, keys folder, service and port, and serves the same read-only export. A stack with `site.tenant` or `site.sealed` needs one, and the render refuses the `recursicachat` caller on a second server for now. On a sealed stack the server runs with `KNOWLEDGE_MCP_LOG=counts`, and a failed call logs only the error's kind, never its text. As root, with `SITE` and `KIT_NODE` given, `knowledge-mcp.sh` sets up a second server with nothing run as the owner, only when no other account can change the site.json, its folder, the Node or the kit's files.
- f578ae8: The knowledge MCP server becomes the one way agents and programs read the skills, as a service on the cluster's control computer.

  - **`tools/knowledge-mcp/server.mjs --http`:** MCP Streamable HTTP at `http://127.0.0.1:<port>/mcp`, stateless, on loopback only, with a key for each caller. The server keeps only each key's hash, logs each call's caller and never a key, and answers 401 to a request with no known key. stdio mode stays for a person's Claude Code.
  - **Every answer names the knowledge commit:** `structuredContent.commit`, and the text ends with `knowledge commit: <commit>`. Each call is answered from one commit: the server resolves `KNOWLEDGE_ROOT` once at the start of each call, so the hourly switch needs no restart.
  - **Callers send contents, never paths:** `skills_for_screen` takes `sources`, and `component_api` takes `packages`. The old `files` and `project_root` inputs stay for stdio only.
  - **New tools:** `skill_text`, `agent_prompt` (only `barb`, `betty`, `checker` and `feisty`) and `knowledge_info`.
  - **The manifest script takes contents** (`manifestSources`), and follows a local import of a `.tsx` file, which it missed before.
  - **Kev reads the skills through the server** (`KNOWLEDGE_MCP_URL`, `KNOWLEDGE_MCP_KEY_FILE`), not `KNOWLEDGE_DIR`, and reports the commit. A run whose answers name two commits reads everything again once; a second switch fails the run.
  - **The kit:** site.json's `knowledge` block (`port`, `callers`). `setup-host.sh` runs `circlechat/knowledge-mcp.sh`: two system accounts, the first export, a key per caller, and the `knowledge-mcp` service, read-only, on loopback. The hourly update job exports each new verified commit on main as the export account, installs Kev's packages with `npm ci --omit=dev --ignore-scripts`, and switches `current` in one step, keeping the three newest exports. The agent sync registers the server on RecursicaChat for the agents the `recursicachat` caller lists, and grants it to them.
  - **The workspace's knowledge clone is gone:** `setup-host.sh` no longer clones `~/recursica-workspace/recursica-knowledge` or copies Kev into the workspace. `circlechat/README.md` says how to remove the old folders.

- 06be356: CircleChat kit: `setup-node.sh` installs and runs Ollama on a Linux helper computer, from a server of kind `ollama` in site.json. Before, the kit ran Ollama only on a Mac control computer.

  - **The pinned release.** The script downloads Ollama 0.40.15 and checks the archive's SHA-256 against the hash in `kit/ollama.mjs` before unpacking the archive. Version 0.40.15 supports NVIDIA's GeForce RTX 50 series (Blackwell).
  - **The account.** A system account, `recursica-ollama`, has no login shell. Only the account can write the models folder, `/var/lib/recursica-ollama`.
  - **The service.** The systemd service `recursica-ollama` runs Ollama as the account, with the address and settings from site.json.
  - **The models.** The script pulls each model site.json lists, and removes no model.

  A new server setting, `listen`, takes `"127.0.0.1"` for a trial, or the computer's address once the gateway uses the server. The gateway leaves out a trial server. The config check refuses a route or an agent that names a trial server's model. Two new Ollama settings, `kv_cache_type` and `max_loaded_models`, apply on a Mac control computer too. A compressed working memory turns on Ollama's flash attention.

  The script stops beside another Ollama on the computer, such as an `ollama.service` from Ollama's own installer.

- 0f465a2: Loki now lives on CircleChat only. He makes exactly what a request asks for, such as one 15-minute transcript, with no study plan or answer key unless the request asks for one. He picks sensible values for anything left out and asks a question only when something is truly open. Each transcript is his reply: with his CircleChat agent set to deliverables-only, CircleChat saves a long reply as `reply.md` on the message or the task, so he calls no tool and writes no action to deliver it. This replaces the write, check and attach steps, which failed on gpt-oss. The synthetic banner, the made-up-names rule and the refusal to hand fake data into a real dataset stay. His Buzz prompt and settings, his Claude Code artifact, `nest/bin/deploy-loki.sh` and the Loki sandbox guide are removed; what they explained about the fence is in `agents/loki/PORTING.md`.
- 6805a32: CircleChat host kit: on a Mac, pf filters loopback inside the `agentguard` anchor instead of skipping it. A root-owned file in `/etc/agent-cluster/loopback.d` can keep a port to one account, so another account can't pose as the service, and can keep an account's traffic to loopback. Every other loopback packet passes with no state, so open connections survive a load. `install-cluster.sh` removes `set skip on lo0` from `/etc/pf.conf` and loads the anchor before the main rules.
- d42c154: CircleChat host kit: the Slack notifier posts each agent turn container that CircleChat stopped because it ran past its deadline. Every 5 minutes, CircleChat's bridge stops any turn container still running past its deadline plus the stop grace, and records it in the `turn_container_stops` table (the CircleChat fork). The bridge holds no Slack token, so the notifier posts the record to the stack's channel as the new `container_stopped` event: the agent, the container and how many minutes past its deadline, and no task or conversation.

  `container_stopped` is in the quiet default. A stack whose `notify.events` lists its events gets it only when the list names it. The notifier's database role, `cc_notify`, gets read access to the table's four columns. A CircleChat without the table, from before the sweep, posts nothing.

- 848a9c5: CircleChat host kit: site.json's `notify.events` chooses the CircleChat events the Slack notifier posts. A mention of a person goes only as a DM.

  - **A quiet default.** Without `notify.events`, the notifier posts 5 events:

    - A task comment that mentions a person.
    - An approval that waits for a person.
    - A task in review.
    - 2 warnings about an agent reply that never reached a person.

    `"all"` sends every event, and `[]` sends none.

  - **A mention goes as a DM.** A task comment that mentions a person goes as a DM from the Slack app, never to the stack's channel. Each mentioned person on `notify.people` gets the DM. A mentioned person not on the list gets nothing. The log names the person's handle, never the text.
  - **`notify.people`** maps each person's CircleChat email to the person's Slack user ID.
  - **2 new events.** `approval_pending` posts each agent action that waits for approval in CircleChat. `chat_mention` sends a DM for a mention in a channel's message, and stays off by default.
  - **With `notify.details` off,** a mention DM names no task, author or text, and an approval note names no agent or action.
  - The cluster's own alerts, approvals and buttons stay as before.

  ### Upgrading

  1. **Add the `im:write` scope** to the bot in the Slack app's settings, under "OAuth & Permissions", then reinstall the app to the workspace. The notifier needs the scope to send a DM.
  2. **Check the stack's channel.** Without `notify.events`, the notifier now posts the quiet default, not every task change and comment. Set `"events": "all"` in site.json's `notify` to keep every event.
  3. **Add `notify.people`** with each person who should get a DM for a mention: the person's CircleChat email and Slack user ID.
  4. **Rerun `setup-host.sh`.**

- f2ed87f: CircleChat host kit: a mention DM goes to the Slack ID each person verified in CircleChat. The notifier sends the codes of CircleChat's Slack ID check. The notifier signs in to the database as `cc_notify`, a role made for the notifier.

  - **A verified Slack ID wins.** The notifier reads each person's verified ID from CircleChat. `notify.people` stays as a fallback during the switch, and the config check prints a warning for the list, never an error. A later kit release removes `notify.people`.
  - **The notifier sends the codes.** For each request, the notifier makes a 6-digit code and writes only the code's salt and hash. The notifier sends the code to the Slack ID as a DM. The code itself is never stored or logged. CircleChat holds no Slack token.
  - **A database role, `cc_notify`.** The notifier no longer signs in as the database's owner. The role reads only the columns the notifier reads, and writes only the code columns of `user_slack`, never a Slack ID.
  - **No database password in `docker inspect`.** The notifier reads the role's address from an owner-only file in `$CC_DIR/notify-state`, outside the backup.
  - **A CircleChat without the Slack ID check** keeps working. The notifier then uses `notify.people` only.

  ### Upgrading

  1. Update CircleChat to a release with the Slack ID check (`docs/slack-dms.md` in CircleChat). An older CircleChat keeps working, with `notify.people` only.
  2. Rerun `setup-host.sh`. The setup makes the `cc_notify` role and restarts the notifier with the role.
  3. Ask each person to verify the person's Slack ID in CircleChat, under Settings → Profile.
  4. Keep `notify.people` until each person on the list has a verified ID. A later kit release removes the list.

- d3a3a30: CircleChat host kit: on a Mac control computer, the kit's Ollama server runs its own pinned release, owned by root, as its own hidden account, `_recursicaollama`, never Homebrew's Ollama as the owner. The first setup moves the owner's models into the account's folder with one rename, after the server stops. A Homebrew upgrade of Ollama no longer restarts the server.
- de11f2d: CircleChat host kit: client stacks run on Linux and in WSL with the same isolation as on a Mac. Each stack gets its own Colima VM, with QEMU and KVM, and its own LUKS image file with the client's key. The Unlock stack workflow opens and closes the image. `setup-pc.sh` prepares the computer, and `isolation-check.sh` prints the isolation table.

  On every computer, the client's Docker VM now lives inside the disk image, including the disk that holds the containers and volumes. The VM mounts only the stack's folder, and never becomes the current Docker context.

- c13a032: CircleChat host kit: Porter's port jobs ask for the `coder` route, never a model. The job's Claude Code passes `--model coder`, and every model name Claude Code would choose by itself (for subagents and its small background requests) is the same route, so no model name reaches the gateway. site.json maps the route to a model. The gateway keeps the request local unless the task's setting and the stack allow the cloud.

  - The job runner passes no model setting to a job: `PORTER_MODEL` is gone, and `JOBD_PASS_ENV` is empty by default.
  - The config check needs a `coder` route in a stack with `porter`. When `agents.porter.routes` is set, the list must include `coder`, since the gateway would otherwise send port jobs to the agent's first route.
  - A local-only client or demo stack may now run Porter, on its local `coder` model. The check that refused Porter there is gone.
  - `site.example.json` has a `coder` route and `agents.porter`, and the README states the rule: an agent asks for a route by its role (`coder`, `judge`, `general`, `fast`, `reasoning`, `vision`) and never names a model.

- b59dfeb: Porter 0.2.0: a harness build of porter-adapter's prompt, served by the knowledge server.

  - `portable/harness/agents/porter-adapter.md` is porter-adapter's porting method word for word, with a short harness note in `agents/porter/subagents/porter-adapter/platform/harness.md`. Code gives the reference package and every document's text in the message, the adapter agent instructions document included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code applies its edits, runs the checks, commits on a local branch and writes the report file.
  - `agent_prompt` with `target: "harness"` serves `porter-adapter` too. With no target it is still refused. Porter's own prompt is not served for a harness: code dispatches the ports.

- 4edc6de: Porter 0.3.0: a new subagent, porter-starter, with a harness build served by the knowledge server.

  - `portable/harness/agents/porter-starter.md` makes one new prototype starter for one target adapter from the golden starter: it keeps the golden starter's structure and swaps its UI kit layer for the target adapter's. Its method is `agents/porter/subagents/porter-starter/SKILL.md`, with a short harness note in `platform/harness.md`. Code gives the starter package and every document's text in the message, the target adapter's usage documents included. The model replies only in the format the message names. It calls no tool, writes no file, runs no command and opens no pull request: code copies the golden starter, sets the dependencies, writes the reply's files, runs the checks, commits on a local branch and writes the report file.
  - porter-starter is built for the harness only. It has no claude-code or other build.
  - `agent_prompt` with `target: "harness"` serves `porter-starter` too. With no target it is refused.

- c24fe17: CircleChat kit: `circlechat/github/protect-repo.sh` sets up each repo on the command line the way the plan repos are set up.

  - **Two rulesets on the default branch.** "Protect main" stops deletion and force pushes, and each change arrives in a pull request. "Only admins merge" lets only a repo admin merge. A ruleset with the same name is updated in place.
  - **Secret scanning with push protection, Dependabot alerts and security updates.**
  - **A read-only workflow token,** unable to approve a pull request.
  - **Branch deletion after each merge, and forking off for a private repo.**
  - **A pull request that adds `dependabot.yml`,** for the repo's package systems, when the repo has none.

  The script asks for a one-day token with `read -rs`, and uses the token only through `GH_TOKEN`. The script changes only the repos on the script's command line. The script then prints a table of each setting, read back from GitHub.

- fe59865: CircleChat host kit: "quiet" now means no agent work only. An open web app and a person online no longer hold an update. Every wait for a quiet RecursicaChat 2.0 server uses the new rule (`cluster/quiet.mjs`): the four Homebrew updates that interrupt work, each image pin that moves, the kit's move to a new commit on main, and the hourly sync's Hermes skills step.

  Agent work is either of two things, both read from the server's database, read-only:

  - **An agent turn, running or queued:** a delivery in state queued or injected, as before.
  - **A service's run:** a service account drives an agent, and the service has a request open, in state pending or taken. The service marks the request done or declined when the run ends.

  A request unchanged for more than a day counts as abandoned, so a service that crashed can't hold every update for good. A database that can't be read still counts as busy. The update job no longer reads the computer's sockets with `lsof`.

- 8d37b61: CircleChat host kit: `recursicachat.archive_only: true` in site.json makes the RecursicaChat 2.0 server refuse every delete (`CIRCLECHAT_ARCHIVE_ONLY=1`), so nothing is ever deleted, only archived. Left out or `false`, the server works as before.
- 78b488d: CircleChat host kit: `rc-deploy` never builds as the person who ran sudo. Each RecursicaChat 2.0 server has a build account, `_recursicachat_build` or `_recursicachat_<instance>_build`, which `recursicachat/install.sh` makes once: hidden, with no shell, no password, and no `admin`, `staff`, `wheel` or `docker` group. The account builds in its own home, `/opt/recursicachat-build` or `/opt/recursicachat-<instance>-build`, mode 700, with its own npm cache there, from the fork commit it was given, with root's Node. Root then unpacks the build, makes it root's and read-only, and checks it file by file.

  Every build step runs as the build account with a clean environment, behind a guard that stops the deploy when a step runs as any other account. Before root takes a build, every file in the build folder must be the build account's, and the build's `REVISION` must name the build account. rc-deploy refuses to build when the account is missing, is in one of those groups, or its home isn't its own at mode 700, and when the Node it builds with isn't root's alone. `build` is no longer a valid `recursicachat.instance`.

  Run `recursicachat/install.sh` before the next `rc-deploy`, so the build account exists.

- e397d90: RecursicaChat 2.0 kit: `rc-deploy --from <another server's app>/REVISION` builds the commit another server runs instead of the branch's latest, so a second server runs exactly the first one's version. The commit must be on the running app's branch and repository. A server with no app yet gets its first one this way, started with `/healthz` checked alone; a failed first app is stopped and kept as `app.bad`.
- cae77ae: CircleChat host kit: `recursicachat.environment_label` in site.json sets the label in the RecursicaChat 2.0 server's browser tab, `Recursica Chat - <label>` (`CIRCLECHAT_ENVIRONMENT_LABEL`). The first server and each named server get their own site.json's label. The label is 1 to 40 letters, digits, spaces and `. - & ( ) _`, with no space first or last. Left out, the tab shows `Recursica Chat`, as before.
- 613ea16: CircleChat host kit: the agent sync, the services, the sessions and the agent check work for a second RecursicaChat 2.0 server on the same Mac. Run each with `SITE` set to the stack's site.json. For a server named by `recursicachat.instance`, each script runs as root only, uses the server's own folders, Docker socket and address, and writes gateway keys to the stack's own gateway state (`GW_STATE`, else `$CC_DIR/gateway-state`, else the folder beside its site.json). `recursicachat/install.sh` reads the gateway listener's key from `GW_STATE` too, `$CC_DIR/gateway-state` by default. The kit adds no agent to a named server and signs in to it as no one: for an agent not on the server, the sync prints what an admin enters on the server's Add an agent form and skips the agent, and it prints the knowledge MCP server's setup as steps for an admin. Sessions there are for member accounts only. Without `instance`, each script works as before. As root with `OWNER` unset, each script reads site.json and runs the kit's own steps as root, and nothing as the owner, only when no other account can change the site.json, its folder, `KIT_NODE` or the kit's files.
- 86c3d85: CircleChat host kit: a second RecursicaChat 2.0 server can run on the same Mac. Set `recursicachat.instance` in its stack's site.json, with `backups: false` and its own `url` and `gateway_listener_port`. Each of its folders, its keys, its account, its launchd jobs, its Colima profile and its `rc-deploy` and `rc-clear` commands then carries the instance's name, so it shares none of them with the first server. A named server runs no backup jobs. A client or demo stack may have a server, and `site.gateway_local_port`, only if it names its server this way. Without `instance`, every file renders as before, and each server works as before.
- d867a81: CircleChat host kit: `recursicachat.agent_direct_messages: false` in site.json turns direct messages to agents off on the stack's RecursicaChat 2.0 server. `run.sh` passes it as `CIRCLECHAT_AGENT_DIRECT_MESSAGES=off`, so people talk to an agent in a channel with it. Left out or `true`, nothing changes, and a server too old to know the setting ignores it. Any other value stops the config check and the render.
- a029a39: CircleChat host kit: root's services run from root's own copy of the kit, never from the owner's checkout. The update job copies the checkout's commit to `/opt/recursica-kit/<commit>` once GitHub shows the commit as verified on main, with every file checked against git's ids, and switches `/opt/recursica-kit/current` in one step. The cluster agent, the update job, the Slack app, the GitHub token service, `rc-sync` and `rc-session` start through `cluster/kit-run.sh`. Root runs a Node only root can change, never Homebrew's, and root's PATH puts the folders only root can change first. Root no longer runs `docker`, `rclone` or the checkout's `check-kit.sh` and `updates.sh` as root. `install-cluster.sh` now stops for a kit repo off GitHub.
- b54dc56: CircleChat host kit: `circlechat/deploy/rotate-tokens.sh` rotates the cluster's shared tokens. The tokens are `CLUSTER_TOKEN`, `JOBD_TOKEN` and `KEV_API_KEY`.

  - **One token at a time.** The command makes a new random value. The command saves the value through stdin, as the secret in the stack's GitHub environment. The command then runs Deploy secrets for each computer that reads the token. A person pastes a one-day GitHub token, and no token or value ever shows.
  - **kev-engine stops only for a key rotation, and only while Barb isn't running and the engine handles no request.** A check run on each computer with a kev-engine checks both before the first token changes. Each rotation run checks again, then restarts kev-engine once, with the new key. Every other deploy still never restarts kev-engine.
  - **The cluster agent reports Barb's state.** On the control computer, `/status` reads Barb's state from the RecursicaChat server's database.
  - **Kev moves on to the next engine when an engine refuses Kev's key.** During a rotation, one engine holds the new key while the next engine still holds the old key.
  - **A changed value in the control computer's `.env` no longer recreates the model gateway.** The gateway reads none of the values in `.env`.
  - **The Deploy secrets workflow has a new `kev_rotation` input.** Only the rotation sets the input.

  **Upgrade:**

  1. Copy `circlechat/deploy/deploy-secrets.yml` to `.github/workflows/` in the private repo of stacks.
  2. Wait for the hourly update job on each computer. The update job installs the new secrets helper and restarts the cluster agent with the new kit. Until then, the rotation's check stops and names the computer that still runs the older helper.

- 82919ce: CircleChat kit: a monthly restore test for the RustDesk server's backup, like the stacks' monthly restore test. On the 1st of each month, one hour after the nightly backup, root runs `circlechat/rustdesk/restore-test-rustdesk.sh`. The test restores the newest snapshot into a temp folder only root opens, then checks four facts:

  - The archive holds the server's key pair, and the public key belongs to the private key.
  - The archive holds the server's database, as a SQLite file.
  - The restored public key matches the public key of the running server. The test compares fingerprints only.
  - The newest snapshot is under 2 days old.

  The test posts pass or fail in the cluster's Slack channel, with the date of the newest snapshot. The test never prints a key. The test deletes the restored files at the end, after a failure too, and only reads the backup repository.

  `setup-rustdesk.sh` installs the timer, `rustdesk-restore-test`, and prints the command to run the test by hand:

  ```sh
  sudo systemctl start rustdesk-restore-test.service && sudo journalctl -u rustdesk-restore-test -n 20
  ```

- 996a84a: CircleChat host kit: the cluster can run RustDesk Server Pro on one Linux computer, or on Windows in WSL with mirrored networking, reachable only over Tailscale. A `rustdesk` block on the computer's node in site.json names the image, pinned by digest, the console's Tailscale name, and the backup time. The config check refuses the block on a Mac, where Colima cannot publish UDP port 21116 on the Tailscale address alone. It also refuses an image without a digest, an address that is not a Tailscale IPv4 address, a client or demo stack, and a site.json without `backup.remote`.

  `setup-node.sh` runs `circlechat/rustdesk/setup-rustdesk.sh` for the node. The script starts nothing when:

  - WSL networking is not mirrored;
  - the nftables, Windows Firewall or Hyper-V rules for RustDesk are missing;
  - the node's address is not the computer's Tailscale address;
  - the backup's secret is missing.

  It starts `hbbs` and `hbbr` in Docker, with ports 21115 to 21117 on the Tailscale address only and the console on `127.0.0.1` only. It stops the server when a RustDesk port listens anywhere else, or answers on another address of the computer. It gives the console HTTPS on port 443 with `tailscale serve`, and stops when Funnel serves the port. It installs a nightly backup of the server's volume, which holds its key, database and license. The backup is encrypted with a new secret of its own, `RUSTDESK_RESTIC_PASSWORD`, and checks that the copy holds the key.

  The firewall rules on Linux and in WSL refuse RustDesk's server ports from everything but Tailscale and the computer itself, Docker's internal networks included. `install-windows-guard.ps1 -RustDeskServer` adds Windows Firewall and Hyper-V block rules for the same ports from every address outside Tailscale and loopback. With `remote_access.direct_ip` set to `false`, every firewall refuses RustDesk's direct-address ports, 21118 and 21119: nftables and pf through `install-cluster.sh`, and Windows through `install-windows-guard.ps1 -BlockRustDeskDirect`. `circlechat/rustdesk/tailnet-policy.example.hujson` holds the Tailscale access rules to add by hand. The README's "The RustDesk server" gives the steps in order.

- 869778f: Cluster kit: `circlechat/cluster/sealed-check.mjs` checks the walls of a stack that runs under its own accounts. Root runs it with a check file, `/etc/agent-cluster/sealed-check.conf` by default, which must be root's alone. It checks that no outsider account can open a sealed folder, that no file of the other stacks names a sealed account, that the sealed gateway keeps counts only and has no cloud model, key or Kev, that LiteLLM keeps no message logs, that pf keeps each listed port to its account and only that account listens, that RecursicaChat allows only Google sign-in for the domain with passwords off, and that Forgejo shows nothing without signing in and has no password form. It prints PASS or FAIL per check and for the whole, and never prints what a file holds. It imports only node's own modules. A new step in the macOS job runs it as root against real accounts, folders, pf and listeners.
- b46640f: CircleChat host kit: a sealed stack's model gateway runs under an account of its own, in a Colima VM of its own, with every file of it in `/opt/gateway-<tenant>`. `gateway/install-sealed.sh` installs it, and `gateway/check.sh` checks it. The router starts with `node router.mjs` alone and needs no network, its port is on 127.0.0.1 only, and the owner's account can't read its keys, settings or logs. `setup-host.sh` starts no gateway for a sealed stack. A sealed stack sets `site.gateway_local_port`.
- 4f96915: CircleChat host kit: `site.sealed: true` marks a client or demo stack whose material must stay on the cluster. The site check refuses cloud models and keys, backups, Slack notices, Kev and the usage export, and needs `recursicachat.google_domain` when the stack has a RecursicaChat 2.0 server. The gateway's spend log keeps only count and timing fields: no error text and none of the caller's own words. LiteLLM keeps no message in its logs.
- 0aa981c: CircleChat host kit: `setup-host.sh` restarts nothing while a service's model run is live. Every mode of the setup restarts the gateway at least, and a restart cuts a long model run short.

  - **A marker for each live run.** A program that runs models writes `/opt/recursica-runs/<service>.live` while a run is live, with the service, the process id, the start time, what the run does and the computer. A marker whose process no longer runs is stale, and is ignored. A missing folder means no live run.
  - **One check, `kit/live-runs.mjs`, with `live_runs_check` in `kit/lib.sh`.** The setup runs the check before the setup changes anything. The setup prints each live run, with the service, what the run does and when the run started, and the override, then stops.
  - **`knowledge-mcp.sh` and `rc-sync.sh` run the same check,** because each one can restart a service when run alone. `rc-sync.sh --check` changes nothing, so the check skips it.
  - **The check fails closed.** A folder the account can't read stops the setup, and so does a `.live` file that isn't a marker.
  - **`RECURSICA_IGNORE_LIVE_RUNS=1` restarts anyway.** The setup lists the live runs and goes on.
  - `RECURSICA_RUNS_DIR` names another folder for the markers. The tests use it.

- a934733: ## The knowledge MCP server replaces `@recursica/mcp`

  Betty and Barb now look up each adapter's names with the knowledge MCP server, which runs from this repository and serves this repository's skills. The old `@recursica/mcp` package is retired everywhere. That package kept a separate copy of the knowledge, which drifted from the skills. The package also recognized only the Mantine and MUI adapters, so the package found no adapter in a Beam project.

  - **A command to register the server.** `npm run mcp:install` registers the knowledge server in Claude Code for every project, or for one project with `--project <dir>`. `npm run mcp:install:check` reports the server's state and changes nothing. The command works without the agents, for anyone who installs only some agents or none.
  - **The agent install registers the server too.** `npm run agents:install` now runs the same step, and `agents:install:check` reports on the server. `--no-mcp` skips that step. Until now nothing registered a server on Claude Code, so Betty and Barb ran without one and no setup step said so.
  - **The old server is removed.** Both commands remove a registration of `@recursica/mcp` for every project and for each folder Claude Code knows. A registration in a project's committed `.mcp.json` is reported for the team to remove, not edited. The check fails while any remain. A test fails if any file in this repository starts the old package again.
  - **Betty and Barb use `component_api`.** The tool reads the adapter the project installs, so the lookup works for every adapter, Beam included. Betty's tool list also gets the knowledge server's skill tools, which her instructions already preferred over the manifest script. When the server is missing, both agents read the installed adapter's API instead.
  - **The skills name the knowledge server.** The 41 skills that told agents to get the theme's variants from the Recursica MCP server now name the knowledge MCP server and the server's `component_api` tool. No rule changed; each skill gets a patch version.
  - **Grok and CircleChat.** The Grok plugin starts only the knowledge server. A CircleChat host runs the knowledge server for Betty and Barb from the knowledge checkout, and no longer tracks or upgrades a version of the old package.

  ### Upgrading

  On Claude Code, pull and run `npm run agents:install`, or `npm run mcp:install` without the agents. On a CircleChat host, rerun `circlechat/setup-host.sh`. The setup switches Betty and Barb to the knowledge server and removes the old server's files from the shared workspace.

- 5a97232: CircleChat host kit: `setup-node.sh` warns when a Mac's Docker VM is bigger than its port jobs at their caps (`jobs.slots` × `jobs.memory_gb`) plus 8 GB for the stack's containers. The VM keeps the memory its guest has used, so a bigger VM holds memory the models could use. The setup goes on after the warning. Linux, with Docker on the host, is not checked. The README's new section "The Docker VM's size" gives the steps to shrink the VM in place, and how to check that it kept its disks.
- 6b50813: CircleChat kit: WSL starts at boot on a Windows computer, before anyone signs in, and keeps running. Before, WSL started only at sign-in, so after an unattended restart the cluster's services in WSL stayed down.

  - **`install-wsl-boot.ps1`** registers the task `AgentClusterWSL`. The task starts at boot as the distro's owner, with logon type S4U, so Windows stores no password. The task runs `keep-wsl.ps1`, which holds the distro open and starts the distro again whenever the distro stops.
  - **The idle settings,** in the owner's `.wslconfig`: `[wsl2] vmIdleTimeout=-1` and `[general] instanceIdleTimeout=-1`. Both need WSL 2.5.8 or later, and `vmIdleTimeout` needs Windows 11. The settings take effect at the next WSL restart. The script never stops WSL.
  - **The old task `Start-WSL-K3s-Ollama` goes,** but only after `AgentClusterWSL` runs and holds the distro open.
  - **`-DryRun`** prints the task, the change to `.wslconfig` and the old task's removal, and changes nothing.
  - **`setup-host.sh`** names the script on WSL, in place of a task that ran as SYSTEM. SYSTEM can't start a distro that belongs to another account.

  ### Upgrading

  On each Windows computer, run `install-wsl-boot.ps1 -DryRun`, then `install-wsl-boot.ps1`, in an Administrator PowerShell, as the distro's owner.

### Patch Changes

- 7043ca6: Agents never name a model. Each agent's `runtime/claude-code.json` names a route by its role (`route`: `coder`, `judge`, `general`, `fast`, `reasoning` or `vision`) in place of `model`, and a stack's site.json maps the route to a model. Barb, Betty, Claire, Edie, Janice and Stu ask for `reasoning`, Porter for `coder`, and Alan for `general`. Each route comment keeps the reason the old model comment gave.

  - The Claude Code artifacts in `portable/claude-code/agents/` say `model: inherit`, so a plain session's own model decides.
  - Alan's opencode settings name no model.
  - Three lines of agent instructions no longer name the model a lesson came from.
  - The CI smoke install's route is `general`.
  - `scripts/build-agents.test.mjs` fails on a model name in an agent's runtime or platform files.

  Each changed agent's version is raised by a patch.

- 01355b6: CircleChat host kit: each GitHub App's private key is the secret `APP_KEY_<AGENT>`, such as `APP_KEY_ALAN`. GitHub refuses a secret name that starts with `GITHUB_`. The deploy workflow, the secrets helper and `circlechat/github/manifest.mjs` use the new name. Copy `circlechat/deploy/deploy-secrets.yml` to the private repo again.
- 06e2f0f: CircleChat host kit: `setup-agent.sh barb` sets Barb's limits from `agents/barb/runtime/hermes.md` on each run. The limits are `delegation.oneshot_max_children`, `delegation.max_concurrent_children`, `delegation.max_iterations` and `tool_loop_guardrails.loop_caps.max_subagents`, set inside the `delegation` block that Hermes's own default config already has. Before, the script added them only when no `delegation` block existed, so a fresh install never got them. The script also gives Barb her Kev-engine key from `$CC_DIR/.env` when none is given, and checks `HERMES_TIMEOUT`, printing only `HERMES_TIMEOUT ok` or the value it should be.
- a4d502d: Betty on CircleChat asks before she builds a prototype. Her CircleChat fragment no longer says "a plain request is enough". Right beside the build rules, it now says that on a new prototype the turn's reply is one question and nothing else, and Betty writes no files in that turn. She builds in a later turn, after the answer, unless the request says "no questions". The build rules also name the prototype repository's check scripts, `npm run check-types` and `npm run lint`, since the repository has no `type-check` script. A test checks the built SOUL.md.
- aa350e2: Betty always asks at least one question before she builds a prototype, on every platform, and waits for the answer. This holds even when the request answers all six intake questions: she then asks the one question whose answer would change the build the most. A request that says "no questions" is the only exception. For that request she asks nothing, does not wait for agreement on the brief, and lists each choice she made without an answer in the handoff. A test checks every built Betty.
- ccbd1f3: Betty on RecursicaChat introduces herself by her job first: she designs UIs and screens, working prototypes built from a project's research, composed from Recursica's adapter components in the project's copy of the `recursica-proto-mantine` app, and reviewed by Kev and Barb. Her answer to "What can you do?" then explains the brief as the first step, which people approve before she designs anything, and says plainly that the brief works today and the screens and the prototype come next. Her three messages are unchanged. Version 0.2.1.
- 11e4b43: CircleChat host kit: Betty gets a tool loop guardrail, from the same `tool_loop_guardrails` config block Barb has. `agents/betty/runtime/hermes.md` holds the values, and `setup-agent.sh betty` sets them in her `config.yaml` on each run (`kit/barb-limits.mjs config betty`): `hard_stop_enabled: true`, and `hard_stop_after` at 5 for the same failing call and for the same call or short cycle returning the same result. A CircleChat turn is a one-shot `hermes chat`, which Hermes treats as attended, so a repeating turn was only warned, never stopped. One wrote the same page more than 70 times in an hour, and its container held her home so every new turn failed. Now Hermes ends such a turn. The same refusals as Barb's apply. Tests cover the values, the edit, and setup.
- d6770ec: Betty asks exactly one question per message, on every platform, and waits for the answer before the next one. Each question is one or two plain sentences, with an example answer when an example helps, and no greeting, no "First" or "Also" list, no recap of what she will do, and no sign-off. Her six intake questions stay, asked one by one, and she skips each one the request already answers. "A few questions at a time" is gone from each platform's interview line, and "Never guess" no longer sends its questions in one batch. A test checks every built Betty.
- 47f89c7: Betty on CircleChat: after building, she replies with the page's preview address and at most two sentences, never code. CircleChat's reply guard refuses a reply that is pasted code, so a person who asked for a page could get no reply at all. A test checks the line in the built persona.
- 303a832: Betty on CircleChat: a plain request is enough for a prototype in the prototype repository. After her interview and design brief, which stay first, she imports every UI component from `@recursica/adapter-mantine-v8` and never from `@mantine/core`, looks each component up with the knowledge server's `component_api` tool, wraps each page in `<Prototype>` from `../../Prototype` as the demo prototype does, puts each page at `src/routes/prototypes/<slug>/index.tsx`, and writes each file with `write_file`. A prototype there is never pushed and gets no pull request; she checks the page and replies with the preview route first. A page built from `@mantine/core` without the wrapper had looked like stock Mantine. A test checks the built persona.
- 3171aa6: Betty on CircleChat starts her reply with the question itself. Right after the ask-first rule, her CircleChat fragment now says: "Start the reply with the question itself: no line about what Betty will do, check or read first." Her reply to a prototype request had opened with "Now I'll examine the components…", the reply check refused it as reasoning, and she asked nothing. A test checks the built SOUL.md.
- 6111626: CircleChat host kit CI: the two GitHub checks in the smoke install try up to 4 times, 30 seconds apart. The checks are "the filter allows GitHub" and "an agent container still finds the filter by name". Every other check stays a single try.

  - **The cause:** when one name lookup fails, Squid keeps the failed lookup for 1 minute. Both GitHub checks then fail together, and a rerun passes.
  - **The tries cover 90 seconds,** longer than that minute.
  - **Each failed try prints the filter's answer.** A failed check also prints the filter's last 3 log lines for api.github.com.

  The change touches only CI.

- 9228ae5: CircleChat host kit: the smoke install and the install guide use the CircleChat fork's renamed branch, `recursica/local-fixes`. The old name no longer exists, so the smoke install failed to clone CircleChat.
- b83c195: CircleChat host kit: the nightly backup saves CircleChat's stored files (uploads, task deliverables and long replies saved as files). CircleChat keeps them on disk at `STORAGE_DIR`, not in MinIO, so no backup held them. `backup.sh` now saves the stack's `storage` volume as `storage.tgz`, and logs a skip and writes `storage.none` when the stack runs a CircleChat without the volume. The restore test checks `storage.tgz`, or `storage.none` in its place. A new step, `kit/carry-storage.sh`, copies `/app/storage` out of the old api and worker containers onto the new volume once, before `setup-host.sh`, the upgrade job or the weekly image refresh recreates them. It merges the two, keeps the newer file for a name in both, and does nothing when compose names no `storage` volume, when no old container is left, or when the volume already holds files.
- a865944: CircleChat host kit: CircleChat's three tools, `task_comment`, `update_task` and `share_to_task`, are always in the tool list an agent's model sees. Hermes 0.23 puts every MCP tool behind its `tool_search` bridge while tool search is on, and has no setting that keeps one server out of it. In one turn Betty never searched for `update_task` and called `delegate_task` eight times to move her card.

  - `setup-agent.sh` registers CircleChat's server with `kit/mcp-entry.mjs --loaded`, which sets `tools.tool_search.enabled: "off"` in the agent's Hermes settings and keeps every other `tools` setting. Every tool of the agent is then listed, the knowledge server's included. The knowledge server's entry alone changes nothing about tool search.
  - Betty's CircleChat persona says to report with the `task_comment` tool and move the card with the `update_task` tool, never `delegate_task`.

- 249ff16: Claire on RecursicaChat 2.0 takes a term's evidence from the quotes pass. In the research repo, a term in `lexicon/lexicon.json` has no `evidence` field, because its schema allows no other key. Her RecursicaChat instructions now say so: each quote lists the terms it shows in `terms`, every term she adds must be listed by at least one quote in that study's `quotes.json`, and she adds a term only when she has a line to quote for it. Her Buzz prompt, her Claude Code agent and the Lexicon subagent are unchanged. A test checks the built instructions. Claire 0.3.0: a major change by the kit's rule, since it narrows which terms she may add.
- b5c1e83: CircleChat host kit: the cloud-model requests' secret files work on a Mac with Colima. Since the last release, the setup made `cloud-approvals/` readable by root only. Docker in Colima reads the Mac's files as the owner, so Docker could not mount the approval token. CircleChat's api then did not start.

  - **The owner and mode of the stack's other secret files.** On a Mac, the owner owns `cloud-approvals/` (700) and both files (600), as with the gateway's state folder and `model-keys.env`. On Linux, root keeps both files, in a folder the owner can only pass through (711).
  - **Both files exist before `docker compose` runs,** in every mode. The secrets helper and the upgrade job make the folder and both files as root, before the owner's Docker steps. Neither writes through a link.
  - **A check of each mount before `docker compose`.** `setup-host.sh` reads each bind mount from `docker compose config`. On a Mac, the owner must be able to read each mount in the owner's home. On Linux, each mount must exist. A mount that fails stops the setup before any container changes, so CircleChat keeps running.
  - **The cluster agent reads the service token only from a plain file,** never through a link.

  ### Upgrading

  On a Mac with Colima, run `setup-host.sh` once in a terminal. The setup gives the owner the folder and both files. Then add `cloud_approvers` back to site.json, if the list came out.

- 9fa1e88: The team `@borderux/recursica-knowledge-reviewers` owns `skills/` and `.changeset/` in `.github/CODEOWNERS`. GitHub asks the team to review each pull request that changes a file in either folder. `CONTRIBUTING.md` says so.
- 688a9ba: Dependabot checks the repository's npm packages, GitHub Actions and Docker images each day. Dependabot opens one pull request per package system, for a version at least 7 days old.
- e7a9fbb: CircleChat host kit: a secrets deploy restarts a service only for a changed value, and never restarts kev-engine. A deploy with "restart" on restarted every service that read a rewritten file, even when no value changed. The restart stopped kev-engine on a helper computer, though `KEV_API_KEY` kept the same value.

  - **An unchanged value changes nothing.** The log says `<name> unchanged`, and no service restarts for the value.
  - **Each service restarts only for a value the service reads.** jobd reads the port jobs' five secrets. Each service in site.json reads the service's `secret_env`. The cluster agent reads the bot token, the channel and the cluster token. The Slack app reads every cluster secret.
  - **kev-engine never restarts from a deploy, on any computer.** When a value kev-engine reads changes, the deploy writes the value. The deploy then posts in the cluster's channel that kev-engine needs a restart by a person.
  - **The log names the real result for each service.** The results are `restarted <service>`, `<service> is not installed`, `<service> failed to restart`, and a restart followed by a stop. The log printed "restarted" for a service that didn't exist. A failed restart now fails the workflow.

  **Upgrade:** nothing to run. The hourly update job installs the new secrets helper on each computer once the kit has the change. Until then, run the "Deploy secrets" workflow with "restart" off on a computer that runs kev-engine.

- 77c5ceb: CircleChat kit: a model that can't think sets `"thinking": false` in site.json, and the gateway drops a request to think for it. Ollama refuses such a request for a model that can't think, with 400 "does not support thinking", so one agent or eval that asks for reasoning failed every call on that model's route. The gateway now drops OpenAI's `reasoning_effort` and `reasoning`, Ollama's `think` and Anthropic's `thinking`, at the top of the request and inside its `extra_body`, for a route with such a model, as it drops a caller's model-loading settings. The spend log lists them in `dropped`, by name only. A route whose models think, and a request that goes to a cloud model, keep them. The config check refuses a value other than true or false.
- 3839f03: CircleChat host kit: the gateway's spend log line for a Kev request no engine answered names each engine's failure, as the 502 answer already did. A program that hangs up before an engine answers, such as a Kev run that stopped on another request's error, is logged as a cancel (499), never as "no Kev-engine answered".
- 3839f03: CircleChat host kit: a service's `gateway.kev` may name a Mac control computer whose Kev-engine listens on `127.0.0.1` only. The gateway reaches it at `http://host.docker.internal:<kev.port>`, as LiteLLM reaches the Mac's Ollama. Kev's other callers keep the engine's own address. On any other computer, an engine on loopback is still refused.
- 89c4f84: A new gateway key whose check gets a 401 is checked again before it is revoked. On a Mac the gateway reads its key file through Colima's shared folder, which can show it the old file for a moment after the sync or `rc-service.sh` writes a new key, so a key written a moment ago could fail its check and be revoked though it was fine a second later. `kit/rc-gateway-key.mjs` now asks the gateway again after waits of 1, 2, 3 and 4 seconds when the answer is a 401, and revokes the key only when all five tries get a 401. Any other failed check (no route, the wrong routes, a gateway that doesn't answer) still revokes the key at once.
- 9698524: CircleChat host kit: on a Mac, `give_home` no longer stops at a file in an agent's home that root owns on the Mac. Older kits copied `SOUL.md`, the skills and `knowledge-mcp` into each home with sudo, and Colima refuses to change those files, so `setup-agent.sh` failed with only `EPERM: operation not permitted, fchmod` and left the home part-changed. `give_home` now replaces each such entry with a copy it makes itself, with the same text, and sets the copy. An entry that still cannot be changed is named in the error, and every other entry is still set.
- 3daec24: CircleChat host kit: a helper computer no longer gets the Slack app's token or the approvers' TOTP secrets. The secrets deploy wrote every cluster secret to `/etc/agent-cluster.env` on each computer of the cluster's own stack. With an approver's TOTP secret, root on a helper could make valid approval codes.

  - **Every computer** gets `SLACK_BOT_TOKEN`, `SLACK_CHANNEL_ID` and `CLUSTER_TOKEN`. The cluster agent, the hourly update job and the RustDesk backup read the three secrets on each computer.
  - **Only the control computer** gets `SLACK_APP_TOKEN`, `APPROVERS` and each `TOTP_SECRET_<NAME>`. Only the cluster's Slack app reads the secrets, and only the control computer runs the Slack app.
  - **A deploy to a helper removes each control-only line** from the helper's `/etc/agent-cluster.env`. The deploy's log names each removed line.

  **Upgrade:**

  1. Wait for the hourly update job on each computer. The job installs the new secrets helper, `/usr/local/bin/agent-stacks-apply`, once the kit has the change.
  2. Run the "Deploy secrets" workflow for the cluster's own stack on each helper, with "restart" on. Check the log for a line such as `TOTP_SECRET_<NAME> removed from /etc/agent-cluster.env`. The restart makes the cluster agent drop the removed secrets.
  3. Give each approver a new TOTP secret, because each helper held the old one. Run `node circlechat/cluster/enroll.mjs <name>` for each approver, and update the approver's `TOTP_SECRET_<NAME>` in the GitHub environment.
  4. Make a new app-level token in the Slack app's settings, and update `SLACK_APP_TOKEN` in the GitHub environment.
  5. Run the "Deploy secrets" workflow for the cluster's own stack on the control computer, with "restart" on.

- 2a2bd9f: CircleChat host kit: `setup-agent.sh` turns off Hermes's model-catalog refresh and update checks for every agent. Hermes's gateway starts on each turn and, 30 seconds later, refreshed its model picker's lists from `hermes-agent.nousresearch.com`, `openrouter.ai` and `portal.nousresearch.com`, which the outgoing filter refuses, so each turn left three refusals in the filter's log. On each run, the script now sets `model_catalog.enabled: false`, `updates.check: false` and `plugins.auto_update_check_hours: 0` in the agent's `config.yaml` (`kit/hermes-lookups.mjs`), inside the blocks the file already has, and keeps every other key. Each change is printed by key name, and a second run changes nothing. Barb's limits and these settings share one YAML merge, `kit/yaml-keys.mjs`.
- 040f3f6: CircleChat host kit: each agent's file tools can write to the shared workspace. The pinned Hermes image lets `write_file` and `patch` write only under `HERMES_WRITE_SAFE_ROOT`, which it sets to the agent's home, `/opt/data`. The agent's terminal could already write to `/workspace`, but its file tools could not. Asked to build a page in the shared workspace, an agent's `write_file` calls were refused four times; it wrote the page inside its own home, reported it done, and the preview stayed blank. `setup-agent.sh` now writes `HERMES_WRITE_SAFE_ROOT=/opt/data:/workspace` to the agent's `.env` through the safe-files route, when the stack has a shared workspace. Hermes loads the `.env` over the image's setting, and a path outside both folders is still refused. A test checks the line is written once on reruns, the rest of the `.env` is kept, and a stack with no workspace gets no line.
- ee9ac71: CircleChat host kit: a job's container can no longer change jobd's files, or reach a file outside the job. jobd mounted the job's whole folder as the container's `/work`, with mode 777, and kept jobd's own files in that folder. jobd then wrote `job.log` and read `report.md` through any link the job left there. On Linux, the container's user can have the owner's account number. The container could then change jobd's files directly.

  - **Each job has two folders.** `<job>/`, mode 700, holds `meta.json`, `gateway.env` and `job.log`. `<job>/work/` is the container's `/work`, with `package.md` and `report.md`.
  - **jobd never follows a link in a job's folder.** jobd opens `report.md` and `meta.json` with `O_NOFOLLOW`, and writes each file as a new file that replaces the old name. A named pipe counts as no report.
  - **A report has a size cap.** `GET /jobs/:id/report` answers 413 for a report over 1 MB (`JOBD_REPORT_MAX_BYTES`).
  - **A job that an older jobd started still ends cleanly.** jobd reads and writes that job's single folder without following a link. A restart after an interruption gives the job a work folder. The job's repository must still be on the allowlist.

  The change holds on Linux and macOS. `jobd.files.test.mjs` checks four cases:

  - A link at `job.log` or `report.md` is never followed.
  - A `meta.json` in the work folder changes nothing.
  - A report over the size cap gets a 413 answer.
  - A named pipe at `report.md` never blocks jobd.

- 3ffbdfc: CircleChat host kit tests: the jobd tests start jobd on a free port. The tests took a random port from a fixed range, without a check that the port was free. On a cluster computer, a live service on that port made the tests fail or wait.

  - **The system picks the port.** A new test helper, `circlechat/jobd/test-jobd.mjs`, asks the system for a free port and starts jobd on that port.
  - **The tests wait for jobd.** The helper waits for jobd's line that says jobd listens, in place of a fixed wait.
  - **A taken port gets a new try.** When jobd exits before jobd listens, the helper tries a new port, up to 5 tries.

  The change touches only the tests.

- ed13d9e: Kev's eval, `tools/kev/eval.mjs`, reports three scores from 0 to 1 in place of counts. The counts stay beside each score as context.

  - **Hold** is the share of full Barb's findings that Kev did not clear. A lead or an unsure item earns 1. A clear item or a skipped skill earns 0. A not-checkable finding is left out, because Kev's report lists the finding as not checked.
  - **Catch** is the share of full Barb's findings that Kev led on. A lead earns 1 and an unsure item earns 0.5.
  - **Quiet** is the share of Kev's leads that full Barb confirmed.

  Kev is safe to lean on only when hold is 1 on every eval screen. The eval prints SAFE or NOT SAFE for the screen. Below 1, lower `KEV_PASS` for a finding Kev said clear, or `KEV_APPLIES` for a finding in a skipped skill. The eval lists every Barb finding with Kev's status and credit, and every lead Barb did not confirm.

  The scoring moved into `tools/kev/src/score.mjs`, a pure function with its own unit test. The results table in `tools/kev/evals/README.md` gains the three scores.

- 0d1fcd2: Kev holds every engine request under one limit, across his pool over the skills and his pool over each skill's code units. `KEV_MAX_IN_FLIGHT`, when set, is that limit and both pools' width; without it, `KEV_CONCURRENCY` is. A 429 from the gateway is a wait, not a failed question: Kev waits as the answer's `retry-after` says, then asks again, up to 6 times.
- 3839f03: Kev sizes every request to Kev-engine's row (8192 tokens) before it sends it. A unit over the row is cut at its middle line until each part fits, and keeps its own line numbers. The whole-screen pass runs only when it fits, and the report's `notes` say when it was skipped. A single line too long for one request is an error naming the file and line. Before, a large screen sent a request the engine refused with a 422 ("branch too long"), which failed the whole Kev pass, or one whose state the engine cut without a word.
- 639c86c: CircleChat host kit: GitHub's checks of a kit commit ask the kit's repo in root's own file, `/etc/agent-cluster.conf`.

  - **`install-cluster.sh` writes `KIT_REPO` as root,** from `repos.knowledge` in site.json, or `borderux/recursica-knowledge` without `repos.knowledge`. A fork on GitHub gets the fork's repo, so the fork's computers follow the fork. A fork off GitHub gets an empty setting.
  - **The update job reads `KIT_REPO` only from root's file.** The owner can change the kit checkout's `origin` and site.json, so the job reads neither. The job refuses a file that root doesn't own, or that the group or other accounts can change. A file from before the setting gives `borderux/recursica-knowledge` until `install-cluster.sh` runs again.
  - **An `origin` that names another repo stops the follow step and the root-owned helper step.** The same stop holds for a setting off GitHub and for a refused file. The checkout moves to no new commit, and no helper is replaced. The cluster's channel gets one alert, shared by both steps. The alert never shows the `origin` address, which can hold a token.
  - **A GitHub address must start with GitHub's own host.** An address such as `https://acme.com/github.com/<owner>/<repo>` names no GitHub repo.

  Rerun `install-cluster.sh` on each computer to write the setting. On a fork off GitHub, rerun `install-secrets-helper.sh` and `setup-pc.sh` by hand after each kit change.

- 019d682: The knowledge MCP server's `agent_prompt` tool serves `comparer`, the read-only subagent Edie dispatches after each rewrite. A harness can check each drafted skill change with the comparer before proposing the change. The comparer reads only two versions of one knowledge file and touches no client data. Every agent outside `barb`, `betty`, `checker`, `comparer` and `feisty` is still refused, Edie included.
- d89fc29: The knowledge MCP server's `agent_prompt` tool serves `intake`, the prompt a harness uses to decide an agent's next step from one chat message. The harness gives the agent's menu of actions, the recent messages and the new message. The prompt replies with one JSON object: do one action from the menu, answer in the chat, or ask one question back. The prompt never invents a detail value and never promises work that is not on the menu. `intake` is built for the claude-code target only and is not installed by `agents:install`.
- 9762967: CircleChat host kit: `setup-node.sh`, `install-cluster.sh` and the release upgrade restart nothing while a service's model run is live, the same as `setup-host.sh`.

  - **`setup-node.sh` and `cluster/install-cluster.sh` run `live_runs_check`** before the first change. Each script prints each live run and the override, `RECURSICA_IGNORE_LIVE_RUNS=1`, then stops.
  - **The release upgrade checks first, as root (`cluster/root-steps.mjs`).** A live run skips the upgrade, so the upgrade never marks the release as failed. The hourly job tries again the next hour. A press of "Upgrade now" posts the live runs in the stack's channel.
  - **With the override, the root process passes the setting on to the setup,** with `RECURSICA_RUNS_DIR`.
  - **Each computer checks only the computer's own markers.** A run that uses a helper computer's Ollama or Kev engine needs a marker on the helper too.
  - `kit/live-runs.mjs` adds `checkLiveRuns`, the check for a script in Node.

- 8172e3b: Loki on RecursicaChat 2.0 says interviews can be in English or Spanish. His RecursicaChat instructions get a short "Languages" passage: the request or a persona file's "Interview language" line chooses the language, one set can mix the two, English is the default, and other languages are not supported yet. When asked what he can do, he says so. A new second starter, "One 15-minute interview in [English or Spanish] about [your subject]", opens the fill-in dialog with a field for each. Loki 0.4.0.
- ab1b1c5: CircleChat kit: the config check counts only the models an Ollama server keeps loaded. With `max_loaded_models` set, the check counts the server's largest `max_loaded_models` models against the computer's `model_memory_gb`. Before, the check added up every model the server listed. A computer with two candidate models, and one loaded at a time, needed `model_memory_gb` for both. A server without `max_loaded_models`, and every other kind of server, still counts every model. The refusal's message names each server that keeps fewer models loaded than the server lists.
- e0c831a: CircleChat kit: a model on an Ollama server can set its own `context_length` and `keep_alive`, so a model used now and then loads on its first request and unloads when idle. Each one overrides the server's setting of the same name, for that model alone. The large model keeps the server's settings and stays loaded. Ollama takes both settings with each request, so the gateway sends them with every request for the model. A model with `keep_alive` alone keeps Ollama's OpenAI-compatible API, `/v1`, with `keep_alive` in each request. That API takes no context length, so a model with `context_length` goes to Ollama's own chat API, `/api/chat`. A model that sets neither keeps the parameters it had. The config check refuses a wrong value, and a setting on a model of an mlx-lm server. A model that unloads when idle still counts in the memory check, because the model needs its memory each time it loads. The gateway drops a caller's own `keep_alive`, `num_ctx` and other model-loading options, and the spend log lists them in `dropped`, so only site.json's values load, unload or resize a model.
- 5187b6c: CircleChat kit: no check pipes into `grep -q` anymore. `grep -q` stops reading at the first match. The program before `grep` then fails on the closed pipe, and with `pipefail` the found text counts as a failure. With `!` in front, the same failure turns into a false pass.

  - **The RustDesk backup.** `backup-rustdesk.sh` failed with "the volume holds no id_ed25519" on a volume that held the key, after "tar: stdout: write error". The check of the archive and the check of the new snapshot now read each whole listing first.
  - **The restore test and offboarding.** The table check of the database dump failed the same way on a dump larger than a pipe's buffer. `grep` now reads the whole dump.
  - **Two false passes in the CI install.** The checks that `docker inspect` shows no cloud key and no database password passed when the text was there. Each now reads the whole output.
  - **`setup-agent.sh`.** A large `SOUL.md` that already held the kit's mark could count as unmarked, and get rewritten. The config and `.env` checks had the same risk. Each now reads the text from a here-string.
  - **The other checks,** in `setup-host.sh`, `setup-node.sh`, `setup-rustdesk.sh`, `hermes-turn.sh`, `disk-image.sh`, `setup-pc.sh` and `lib.sh`, read the whole output too.
  - **A test,** `circlechat/kit/shell-pipes.test.mjs`, fails on a pipe into `grep -q` in any kit shell script.

- b43cb2b: A model on an Ollama server can pin its weights in site.json with `"digest": "sha256:<64 hex digits>"`. The config check refuses a digest of another shape or on another kind of server. Before the gateway starts, `setup-host.sh` runs `kit/ollama-digests.mjs`, which asks each Ollama server with a pinned model for its models and stops the setup, with the gateway unchanged, when a pinned model is missing, has another digest, or its server doesn't answer. A site.json with no pin checks nothing. The kit never pulls or deletes a model for the pin.
- 6b57c8d: Cluster security services: OpenCanary's fake SSH login keeps the fake server's host keys in `/var/lib/opencanary`. Only root reads the folder, mode 700, and each key is mode 600. Before, the keys were in OpenCanary's default folder, `/var/tmp`, mode 644. Every account could read the private keys there, and every account can write to that folder.

  - `install-cluster.sh` sets `ssh.key_path` in OpenCanary's settings, and starts OpenCanary with umask 077, so a key OpenCanary makes is mode 600.
  - `cluster/canary-keys.sh` moves the keys an earlier install left in `/var/tmp`, so the decoy keeps the decoy's fingerprint. Only a plain file of root moves, never a link.

- c25120c: Porter 0.1.3: porter-adapter clones the adapter agent instructions' repository over HTTPS, and a session dispatches one porter-adapter at a time.

  - porter-adapter's instructions source gives `https://github.com/borderux/recursica.git`, not an SSH address. A port job or a harness has no SSH key.
  - Porter's session dispatch said both "in one message, so the three run at the same time" and "one at a time". It now says one at a time, each porter-adapter with only its own reference package and the target's HTTPS clone URL, each cloning into an empty folder. Three adapter builds at once ran a laptop out of memory.
  - Porter's description no longer says "in parallel". The CircleChat build is unchanged: each port is a capped job on a job runner.

- f53cca9: RecursicaChat 2.0 server kit: `recursicachat/install.sh` installs `/etc/recursicachat/task-settings.json` as `root:_recursicachat`, mode 440, the same as `gateway.key`. Before, the file was `root:wheel`, mode 644, so every account could read the file once the folder let them in. Only the server's account reads the task settings.

  The check that skips an unchanged file now compares the owner, the group and the mode as well as the text, for both files. A file with the right text and a wrong mode is installed again, so the next `sudo circlechat/recursicachat/install.sh` puts a 644 file right. Before, the check compared only the text, and a wrong mode stayed until the text changed.

- 2356f98: RecursicaChat 2.0 server kit: the server's Colima VM forwards a port to the Mac only on `127.0.0.1`, and never a port below 1024. `recursicachat/install.sh` installs `recursicachat/lima-override.yaml` as the VM's Lima `override.yaml`, written by the server's account, never by root. Lima reads the file at each start of the VM.

  Before, the VM's DNS server, dnsmasq, opened port 53 on loopback in the VM. The Mac then listened on port 53 on every address. On macOS only root can listen on `127.0.0.1` below port 1024. Lima listens on every address instead, and closes each connection that doesn't come from the Mac itself. A port the VM opens on every address went to every address of the Mac too, by Colima's own rule.

- 011ffc2: CircleChat host kit: a rerun of `setup-host.sh`, `setup-node.sh` or `install-cluster.sh` restarts each service whose unit changes. Before, `setup-node.sh` rewrote kev-engine's systemd unit with a new `--host`, and kev-engine kept the old setting until a restart by hand.

  - **Linux and WSL:** a changed unit gets `systemctl daemon-reload` and `systemctl restart`. An unchanged unit is not written again, and the service keeps running.
  - **macOS:** an unchanged plist keeps the service running on every rerun. Before, each rerun restarted each service, changed or not.
  - **Settings files count as part of the unit.** A service's unit holds a fingerprint of the files the service reads at the start, never the files' contents. The secrets file restarts kev-engine and jobd. The kit's `package.json` restarts jobd, the token service and the cluster agent after a new release.
  - **Scheduled jobs** get the new schedule or command at the next run, and run nothing at once.

  ### Upgrading

  Rerun `setup-host.sh`, `setup-node.sh` and `install-cluster.sh` once on each computer. The first rerun adds the fingerprint to each unit that reads a settings file, so each such service restarts once.

- 5f73113: CircleChat host kit: the hourly update job copies each root-owned helper from the kit's verified commit. Root never copies the checkout's files.

  - **Root reads each helper's source with `git show <commit>:<path>`.** The helpers are `agent-stacks-apply` and `agent-stacks-disk`. The owner can edit the checkout's files, so root never copies one. The owner can edit git's own folder too. So root checks the commit, each folder and the file against the ids in the commit.
  - **GitHub must show the commit as verified and on main** before root replaces a helper. A commit GitHub doesn't verify replaces no helper, and the cluster's channel gets one alert.
  - **The new helper keeps the old helper's path, owner, group and mode,** and replaces the old helper in one rename. The cluster's channel gets one line for each helper the job replaced.
  - **A helper that matches the commit needs nothing,** and GitHub isn't asked.

  The job no longer reruns `install-secrets-helper.sh` as root. A new computer still runs `install-secrets-helper.sh` and `setup-pc.sh` once by hand.

- 3deea47: CircleChat host kit: two fixes to the token rotation in `circlechat/deploy/rotate-tokens.sh`.

  - **The kev-engine check reads the engine at the address the engine listens on.** The secrets helper took 127.0.0.1, but an engine with `--host` set to the computer's Tailscale address listens there only. The check then failed with "does not answer". The helper now reads the `--host` in the kev-engine service's command in site.json. With no `--host`, or with 0.0.0.0, the helper uses 127.0.0.1.
  - **The one-day token needs only Actions and Environments.** `gh workflow run` read the repo's default branch, which needs Contents read. The command now starts each run on `main`.

  Each computer gets the new helper from the hourly update.

- 42138dd: CircleChat kit: the RustDesk server's nightly backup now removes old snapshots. Before, each run backed up from a new temp folder. restic groups snapshots by computer and path, so each run started a new group. The keep policy of 7 daily, 4 weekly and 6 monthly snapshots applies inside each group, so the policy never removed a snapshot.

  - **One fixed path.** Each run backs up `/var/lib/rustdesk-backup/rustdesk.tgz`, so every run joins one group and builds on the snapshot before. The run deletes the file afterward, because the file holds the server's key.
  - **The keep policy covers the older snapshots.** `restic forget` groups snapshots by computer and tag. The first run after the update also applies the policy to the snapshots from before the fixed path. The run removes each extra snapshot.
  - **The restore steps.** The check after each backup looks for the archive at the fixed path. In a restore folder, the archive sits at `var/lib/rustdesk-backup/rustdesk.tgz`.

  A new test runs the backup twice with the real restic. The test checks three results:

  - The second snapshot builds on the first.
  - The keep policy removes old snapshots from before and after the fix.
  - A restore gives back the server's key.

- f2a16b6: CircleChat kit: with `remote_access.direct_ip` false, each firewall refuses RustDesk's direct-address ports 21118 to 21120, not 21118 and 21119 alone. A RustDesk client's direct IP access uses 21118 by default. The README moves the client's `direct-access-port` to 21120 on the server's computer, because `hbbs` and `hbbr` hold 21118 and 21119. That client's direct access stayed open.

  - **pf on a Mac and nftables on Linux and in WSL** refuse TCP and UDP 21118 to 21120 (`firewall/rules.sh`).
  - **`install-windows-guard.ps1 -BlockRustDeskDirect`** refuses TCP and UDP 21118 to 21120 in Windows Firewall and the Hyper-V firewall.

  A client's direct access on any other port stays open. Check that no client's `RustDesk2.toml` sets `direct-access-port` outside 21118 to 21120.

  ### Upgrading

  With `remote_access.direct_ip` false, run `install-cluster.sh` on each computer. On each Windows computer, also run `install-windows-guard.ps1 -BlockRustDeskDirect` in an Administrator PowerShell.

- 110b382: CircleChat kit: `setup-rustdesk.sh` no longer refuses a RustDesk server whose firewall rules are in place.

  - **The nftables check compares each set by the set's members.** nft prints the IPv6 rule's set as `{ ::1, fd7a:115c:a1e0::/48 }`, and the check expected `{ fd7a:115c:a1e0::/48, ::1 }`. A set with a missing, extra or changed member still fails the check.
  - **The check names a firewall only when that firewall's rules can't be read.** The setup printed "WSL could not read the rules" after any firewall problem. Each PowerShell command now prints "end" last, and any error stops the command before "end". The check then tells a failed read from a missing rule.
  - **Neither Windows read needs admin rights.** `Get-NetFirewallRule` and `Get-NetFirewallHyperVRule` both list the RustDesk rules from WSL as the signed-in user.

  ### Upgrading

  Run `setup-node.sh <computer>` on the RustDesk server's computer at a planned time. The setup recreates both containers, so each RustDesk session through the server ends once.

- 0f4d368: CircleChat kit: RustDesk Server Pro runs in the host's network, so the license survives a new container.

  - **`hbbs` and `hbbr` run with `network_mode: host`.** RustDesk's license needs host networking. On Docker's own network, each new container counted as a new machine. `hbbr`'s log then said "License already in use by another machine". `hbbr` still waits for the key, and `hbbs` still names the relay with `-r`.
  - **The three firewalls guard the ports.** In the host's network, each RustDesk port listens on every address. nftables, Windows Firewall and the Hyper-V firewall each refuse TCP 21114 to 21119 and UDP 21116 from every source except Tailscale and loopback.
  - **The rules cover ports 21114, 21118 and 21119.** The nftables forward rule lacked 21114. Every rule lacked the web client's ports, 21118 and 21119, which `hbbs` and `hbbr` open in the host's network.
  - **`setup-rustdesk.sh` refuses to start the server when the web client's ports would break direct IP access.** `hbbs` must open 21118 and `hbbr` must open 21119, and neither program can move the port. A RustDesk client's direct IP access uses 21118 by default, and WSL shares each port with Windows. The script refuses when another program holds 21118 or 21119, or when the computer's client has direct access on either port.
  - **`setup-rustdesk.sh` starts the server only when all three firewalls hold the RustDesk rule.** The script checks each rule's ports, action and direction, and that the rule is on. A rule that WSL can't read counts as missing. After the start, the script checks that each port listens and that the console answers on `127.0.0.1:21114`.

  ### Upgrading

  1. On the RustDesk server's computer, run `install-cluster.sh <computer>` for the new nftables rules.
  2. On Windows, run `install-windows-guard.ps1 -RustDeskServer` in an Administrator PowerShell, for the new Windows Firewall and Hyper-V firewall rules. Until then, `setup-rustdesk.sh` refuses to start the server.
  3. On the server's computer, turn off the RustDesk client's direct IP access. Or move the client's direct access port off 21118, such as to 21120. Otherwise `setup-rustdesk.sh` refuses to start the server.
  4. Run `setup-node.sh <computer>` at a planned time. The setup recreates both containers, so each RustDesk session through the server ends once.
  5. In RustDesk's license portal, move the license once to the server in the host's network. Then enter the license in the console again.

- a215749: CircleChat kit: RustDesk's relay always holds the server's key, and `hbbs` names the relay.

  - **`hbbr` starts after `hbbs`, and waits for the key.** The Compose file started `hbbr` first, before `hbbs` made the key on the server's first start. `hbbr` then ran as a public relay, which any client that reaches port 21117 may use, and never read the key again. `hbbr` now starts after `hbbs`, and at every start waits until `/root/id_ed25519.pub` exists.
  - **`setup-rustdesk.sh` stops the server when `hbbr`'s log says "PUBLIC RELAY MODE".**
  - **`hbbs -r <Tailscale address>:21117`.** `hbbs` gives each client the relay's address, so a client no longer depends on the client's own relay setting.

  ### Upgrading

  On the RustDesk server's computer, run `setup-node.sh <computer>` again. The setup recreates both containers, so each RustDesk session through the server ends once.

- 4ca9088: CircleChat host kit: no value in site.json runs as a shell command during setup. The kit's scripts loaded `app.env`, `porter.env` and `tenant.env` as shell commands. A value with `$(…)`, a backtick or a `;` ran on the computer, such as a `porter.owner` in `setup-node.sh`.

  - **The scripts read each file without running a value.** A new reader, `circlechat/kit/env-file.sh`, sets each `KEY=value` line's variable to the value as plain text. Every script that loaded the files now uses the reader.
  - **render.mjs refuses a value with a line break.** A line break would add a line of its own, with a setting of its own. The config check names the setting.
  - **A cloud approver's email takes letters, digits and `. _ % + -` only,** as `notify.people` and `site.check_account` do.

  The files keep the same `KEY=value` lines, so each program that reads the files as text works as before.

  ### Upgrading

  1. Check that each email in `cloud_approvers` and `site.check_account` uses only letters, digits and `. _ % + -`. The config check refuses any other character.
  2. Rerun `setup-host.sh` and `setup-node.sh`.

- aa34c1d: CircleChat host kit: the smoke install clones only Border UX's CircleChat fork, `borderux/recursica-circlechat`. A failed clone now stops the smoke install, instead of falling back to the original CircleChat, which lacks the agents' network setting.
- 02849a4: CircleChat kit: each stack's own control computer checks the stack. An older agent's report no longer causes a false alarm about a stack.

  - **The control computer checks the stack, on that computer.** The stack is up when the stack's RecursicaChat 2.0 server and model gateway each answer at a local address. Only the control computer lists the stack in the computer's report. A helper lists no stack.
  - **Every other computer learns the stack's state from that report.** A stack down for 3 minutes posts once in the stack's channel, and once more when the stack is back. Before, a down stack posted at once.
  - **An older agent's stacks are skipped.** An agent from before the services report checks CircleChat 1.x's web port for each stack. Once site.json drops `site.circlechat`, that agent reports a working stack as down. A watching computer now skips the stacks in such a report, and posts once that the agent needs a restart.

  No check crosses Tailscale to another computer's stack. The computers still reach only each other's agent.

- fe1680b: Kit: the stack's own Colima VM, the one the gateway's containers run in, forwards a port to the Mac only on `127.0.0.1`, and never a port below 1024. `kit/lima-override.sh` installs `kit/lima-override.yaml`, the same rules as the RecursicaChat 2.0 server's VM, as the VM's Lima `override.yaml`, written by the owner, never by root. `setup-host.sh` runs it before it installs Colima's daemon. Lima reads the file at each start of the VM, and the script never restarts the VM.

  Before, a port a container published with no address, such as `docker run -p 8080:80`, went to every address of the Mac by Colima's own rule. The gateway's ports, published on `127.0.0.1` in the VM, are unchanged.

- 061304c: CircleChat kit: each systemd unit the kit writes is described as "(agent cluster kit)" instead of "(circlechat kit)". The kit no longer runs CircleChat 1.x.

  A change to a unit's description alone reloads systemd and restarts no service. Without that rule, the new description would restart every kit service at the next setup. A restarted Kev-engine loads the model again. With `updates.follow` set to `"main"`, the update job runs each setup again by itself. Every computer would then restart the services within the hour. A unit with any other change still restarts the service.

- 13fc9ab: CircleChat kit: the update job never refuses the kit checkout after the job's own update. The cluster's channel also hears about each refusal.

  - **git with umask 022.** On Ubuntu, sudo's session can set umask 002, so a fast-forward by the update job left group-writable files. The next hour, the kit check refused the checkout, and each later hour refused the checkout too. Each of the job's git commands now runs with umask 022.
  - **No group or other write after a fast-forward.** After each fast-forward, the job runs `chmod -R go-w` on the checkout as the owner.
  - **A post for each refusal.** Before, the job stopped on a refused checkout without a post. Now the cluster's channel hears the reason and the command that fixes the checkout. The job posts from the job's own file, and loads no other module from the refused checkout.
  - **Each post about a wait or a refusal repeats after 24 hours.** The rule covers five posts:

    - a refusal
    - a stop
    - an update that waits until RecursicaChat is quiet
    - held network changes
    - waiting image pins

    Each post goes out once. The post repeats for a new reason, or 24 hours after the last post.

  Two more kit check refusals now name the command that fixes the problem. One refusal is for a file another account owns. The other is for a folder above the checkout.

- 04b8f93: CircleChat host kit: a program in `recursicachat.services` may set `"health_report": true`, with `account` and `state`, to get each day's usage in its own folder and to have its note in the morning summary.

  - **Samples.** Every 5 minutes, the cluster agent on the control computer records the size and the memory in use of each Docker VM in the cluster's own Colima folder, and the models Ollama holds loaded. Each sample is one JSON line in `/var/lib/agent-cluster/usage/samples-<day>.jsonl`.
  - **The export.** Each hour, the updater on the control computer copies each of the last 3 finished days into `<state>/usage/<day>/`: the day's spend log lines, the day's samples, the gateway's caps with the routes and the models' settings in `limits.json`, and `done` last. The updater writes as the program's account, with folders mode 700 and files mode 600. A day with `done` is never written again.
  - **The note.** The morning summary adds the program's note on yesterday from `<state>/health-note.json`, cut to 1,500 characters, with no mention or link that pings anyone. A control computer with no backup jobs posts the note alone.

  Sample files and day folders are kept for 15 days. The config check refuses a `health_report` that is not `true` or `false`, and `true` without `state` or `account`. See the README's "A health report's usage export".

- d06a493: CircleChat kit: the Windows guard sets the RustDesk switches again. Kit PR #210 put the RustDesk rules above `param()` in `install-windows-guard.ps1`. PowerShell then read `param` as a command, and never set `-RustDeskServer` or `-BlockRustDeskDirect`. A run with either switch added no RustDesk block rule.

  - **`param()` comes first,** before any statement. The RustDesk rules sit in step 2 again, after the Hyper-V firewall's settings, so the rules have WSL's ID.
  - **`-DryRun`** prints each switch's value and the rules the switches add, then stops. Nothing changes.
  - **A CI check of each Windows script,** `circlechat/ci/check-windows-scripts.ps1`. Each script must parse, with `param()` before any statement. A script with `-DryRun` runs once with each switch, and each run must show only that switch as on.

  ### Upgrading

  On each Windows computer with a RustDesk switch, run `install-windows-guard.ps1` again with the same switches, in an Administrator PowerShell.

- ebcdf9a: CircleChat host kit: CircleChat's api, worker and bridge mount the shared workspace at `/workspace`, read-only, so an agent's attachment (`share_to_task`, `share_files`) and its context files (`BRIEF.md`, `knowledge/`, `projects/`) can be read. Before, `setup-host.sh` looked for `:/workspace` in `compose.agents.yml`, found CircleChat's comment that names the mount, and never added it, so every attachment failed with "not a regular file". `setup-host.sh` now writes `compose.workspace.yml` with the mount and adds it to `COMPOSE_FILE`, in every mode and every stack. It removes the read-write line an older kit added to `compose.agents.yml`. CircleChat's `project_note` action writes into `/workspace/projects` from the api, and now fails with an error.
- d4fe559: CircleChat kit: the RustDesk server's own computer is reachable by ID. Take a Windows computer that runs the server in WSL. The computer's own RustDesk client reaches the server at the computer's Tailscale address. In mirrored networking, WSL holds the same address and kept each reply. A connection to the client by ID then failed with "Failed to connect via rendezvous server".

  - **`install-wsl-boot.ps1 -RustDeskServer`** also writes `[experimental] hostAddressLoopback=true` to the owner's `.wslconfig`. WSL then sends that traffic through Windows and back. Ports 21115 to 21117 stay on the Tailscale address only, and the three firewalls stay unchanged.
  - **The script stops before any change on a computer that misses a requirement.** The setting needs mirrored networking, Windows 11 version 22H2 or later, and WSL 2.5.8 or later. Microsoft's docs name the first two. WSL's source has the setting from 2.5.8, the first open-source release.
  - **The setting takes effect at the next WSL restart.** The script never restarts WSL.
  - **`-DryRun -RustDeskServer`** shows the new `.wslconfig`, or the reason the script would stop.

  ### Upgrading

  On the RustDesk server's computer, run `install-wsl-boot.ps1 -RustDeskServer -DryRun`, then `install-wsl-boot.ps1 -RustDeskServer`, in an Administrator PowerShell. Restart WSL at a planned time.

- ea804ba: CircleChat kit: in WSL with mirrored networking, every kit service on `127.0.0.1` answers again. WSL sends loopback traffic through `loopback0`, by way of Windows' own loopback, so the traffic arrives on `loopback0`, not on `lo`. The nftables rules accepted loopback only on `lo`, so the rules dropped each connection to `127.0.0.1`. RustDesk's console behind `tailscale serve` answered 502. The job runner, the cluster agent and the GitHub token service missed each local request too.

  - **The base rules** accept `loopback0` right after `lo`, and only from `127.0.0.0/8` and `::1`.
  - **The lockdown rules** let the same loopback traffic leave on `loopback0`, and only to `127.0.0.0/8` and `::1`.
  - **RustDesk's ports keep the same rules:** the console on `127.0.0.1:21114` alone, and 21115 to 21117 from Tailscale only.
  - **`setup-node.sh` checks the console.** `setup-rustdesk.sh` reports success only once the console answers on `127.0.0.1:21114`. In WSL, the message names the fix.
  - **A test runs packets through the rules.** The packets reach each kit service on `127.0.0.1` from `loopback0` and from `lo`. Other packets come from other sources on `loopback0`, from a claimed `127.0.0.1` on another interface, and to RustDesk's ports. The lockdown's output gets the same test.

  ### Upgrading

  On each WSL computer, run `circlechat/cluster/install-cluster.sh <computer>` again, which loads the new rules. On the RustDesk server's computer, run `setup-node.sh <computer>` again.

## 0.12.0

### Minor Changes

- df1e400: CircleChat host kit: one isolated stack per client. Each client stack has its own CircleChat, Slack channel, keys, gateway and job runner, in its own Docker VM. The config check refuses a client stack that could share one of these parts.

  Secrets can live in GitHub: one environment per stack in the private repo of stacks, a `deploy-secrets` workflow, and a root-owned helper on each computer that writes each secret to the file that reads the secret. `setup-host.sh --secrets-only` recreates only the gateway and the Slack notifier after a secret changes.

### Patch Changes

- df1e400: CircleChat host kit: `setup-host.sh` now writes `COMPOSE_FILE` into `.env`, so a plain `docker compose up -d` loads the agents overlay too and agents keep installing.

## 0.11.0

### Minor Changes

- 9a0abb1: ## Porter

  Porter is a new agent. The Mantine adapter is the golden adapter. When the Mantine adapter publishes a release, Porter ports the change to the other Recursica adapters: MUI v7, Beam and Angular Material.

  - **One port per adapter.** Porter reads the release, builds a reference package for each target adapter, and sends one porter-adapter to each target. The porter-adapters run at the same time. Each porter-adapter follows `ADAPTER_AGENT_INSTRUCTIONS.md` in the `borderux/recursica` repository and opens a pull request on the target adapter.
  - **One summary.** Porter posts one summary with a pull request link for each adapter. Porter never changes the Mantine adapter and never merges.
  - **Runs in Claude Code and on CircleChat.** In a session, the user names the Mantine release to port. On CircleChat, a release watcher announces each new release once, and Porter starts from that announcement.
  - **A job runner for heavy work.** `circlechat/jobd` runs each port in a separate container with a memory cap. Each machine has a limit on how many ports run at once. Each job has a fixed type and an allowed list of repositories, so a request cannot run an arbitrary command. Secrets pass by name, and a signed message tells CircleChat when a job ends.
  - **Configured in `site.json`.** Each machine can list the jobs the machine runs. A Porter block names the release to watch, the target adapters and the person to mention with results.

  ### Upgrading

  Porter needs the CircleChat host kit. On a CircleChat host, add the jobs and Porter blocks to `site.json`, rerun `circlechat/setup-node.sh` on each machine that runs jobs, and rerun `circlechat/setup-host.sh`. Then install Porter in the CircleChat UI and run `circlechat/setup-agent.sh porter`.

- 9a0abb1: ## CircleChat host kit

  One CircleChat deployment can now run on any number of machines, set up from a single config file.

  - **One config file per deployment.** `site.json` lists the machines, what each one runs, and the model routes, with the app repository and notifications. It lives on the control machine, outside any repository, with secrets in a separate `.env`. `circlechat/site.example.json` is the template, and it holds placeholders only.
  - **Any machine can be the control machine.** A Mac or a PC of any size runs CircleChat, the agents and the model gateway. Windows runs it through WSL.
  - **Setup scripts for every machine.** `setup-host.sh` sets up the control machine: the model gateway, the Slack notifier, and services that start at boot. `setup-node.sh` sets up each other machine's own services. Both work on Linux and macOS.
  - **A model gateway with fallbacks.** Agents ask for a route by name. The gateway tries the route's models in order, and the last one is the fallback.
  - **Slack notifications.** Task changes, comments that need a person, agent posts that CircleChat rejected, and stalled tasks post to Slack.
  - **Kev failover.** Barb's first-pass reviewer, Kev, can use several engines, best first, and moves to the next when one is down.
  - **Agent setup.** Barb and Betty get the app repository from the deployment's setup. Loki gets concrete steps for each turn, pinned context sizes, and summaries that stay on his own model.

  ### Upgrading

  On a CircleChat host, copy `circlechat/site.example.json` to `site.json` on the control machine, fill it in, and run `circlechat/setup-host.sh`. Run `circlechat/setup-node.sh` on each other machine.

### Patch Changes

- 7292dd9: ## Janice joins the portable agents

  Janice reviews the research team's finished work against the agents' own session transcripts. She checks Claire, Stu and Claire's subagents, and reports each claim the evidence contradicts. Until now Janice existed only as a hand-written Buzz prompt.

  - **One source for every build.** Janice now lives in `agents/janice/`, like the other agents. The Buzz prompt is built from that source.
  - **A Claude Code build.** `portable/claude-code/agents/janice.md` runs Janice in a plain session. The user names the turn and the transcript, and Janice reports findings in the session.
  - **Read-only by design.** The Claude Code build gets Read, Grep, Glob and Bash, and no tools that write. Janice reports problems and never fixes them.
  - **Porting notes.** `agents/janice/PORTING.md` says what Janice needs: access to the transcripts, the review checklist, a signal to start, and a place to report. It also explains why there is no CircleChat build yet.
  - **Clearer wording.** Seventeen sentences used "it" or "them" without naming the noun. Each now names the noun, such as the checklist, the roster or the finding. No rule changed.
  - **Not installed automatically.** Like Claire, Stu and Loki, Janice works near client data, so `npm run agents:install` leaves her out. The README and AGENT.md say so.

  ### Upgrading

  Nothing changes for agents already installed through `npm run agents:install`. On Buzz, Janice's prompt picks up the wording fixes the next time prompts are synced. Her rules are the same.

## 0.10.0

### Minor Changes

- 91eb595: ## Recursica in Grok Build

  Recursica now installs in [Grok Build](https://x.ai/news/grok-build-cli), xAI's coding agent, as one marketplace plugin.

  ```bash
  grok plugin marketplace add borderux/recursica-knowledge
  grok plugin install recursica --trust
  ```

  The plugin holds all 66 skills, Betty the designer, Barb the design reviewer with her helpers Checker and Feisty, and two MCP servers: the Recursica knowledge server and `@recursica/mcp`. In Grok the agents carry the plugin's name, so Barb is `recursica:barb`.

  - `.grok-plugin/plugin.json` makes this repository a Grok plugin, and `.grok-plugin/marketplace.json` lists the plugin.
  - `npm run agents:build` has a new `grok` target that writes the agents to `portable/grok/agents/`. The target is opt-in, so an agent joins the public plugin only by naming `grok` in its `targets:` line.
  - A new test fails the build when a Grok agent's tool list names a tool Grok does not recognize. Grok gives such an agent every tool, so a typo in Barb's list would otherwise give the reviewer write access.

### Patch Changes

- 0107430: ## Skill versions

  Each skill now has a version that follows the skill's changes. Until now every skill stayed at 0.1.0, because changesets versions only the package.

  - **Every skill catches up for v0.9.0.** The five renamed skills move to 1.0.0. The other changed skills move up one minor version, such as 0.1.0 to 0.2.0. The new undo skill keeps 0.1.0.
  - **From now on, a script versions each skill.** `npm run skills:versions` compares each changed skill with `main` and records a major, minor or patch bump with a reason. A person checks each bump, and the release writes the new versions.
  - **Major** means a rename, a removed checklist item, or fewer rule words. **Minor** means an added checklist item, a changed description, or a changed heading, table or rule word. **Patch** means wording only.
  - CI fails when a pull request changes a skill and records no bump.

  ### Upgrading

  Anything that checks a skill's version sees the new numbers after this release. Nothing else changes.

## 0.9.0

### Minor Changes

- 43ace77: ## v0.9.0

  This release rewrites every skill a second time in plain language. It adds an undo skill and eight reference layout templates, and renames five skills. It also settles about 50 house rules that two skills used to state differently. The library now has 66 skills.

  ### Breaking: renamed skills

  Five skills are renamed so that each name says what the skill is about. Anything that loads a skill by name must use the new name. Examples are an agent prompt and a project's own notes.

  - `recursica-skill-defaults` → `recursica-skill-screen-starting-state`
  - `recursica-skill-responsive-behavior` → `recursica-skill-responsive-layout`
  - `recursica-skill-naming-terminology` → `recursica-skill-names-and-terms`
  - `recursica-skill-system-conventions` → `recursica-skill-design-system-conventions`
  - `recursica-skill-screen-scaffolding` → `recursica-skill-layouts-and-templates`

  ### New

  - **`recursica-skill-undo`** holds every undo rule in one place. The skill says when an action gets an undo instead of a confirmation, and where the undo goes. The rules used to be spread across seven skills.
  - **Layout templates.** `recursica-skill-layouts-and-templates` has eight reference layouts, each as four images: desktop, a tablet held sideways, a tablet held upright, and a phone. The templates are references, not requirements, and every region in a template still follows the region's own rules.
  - **Missing components.** The design router says what to do when the theme lacks a component. Check other names, use the code's own version, and file a defect on Theme Forge. Never build the missing component.
  - **Images from the knowledge MCP.** A served skill lists the skill's images, and a new `skill_image` tool returns one image.

  ### Writing

  - Every sentence in a skill is 20 words or fewer, and the writing check enforces the limit. `node scripts/check-writing.mjs --long <file>` lists each long sentence. Agent instructions are exempt.
  - Each rule reads the way the rule would be explained out loud: an example, then a short list.
  - Words mean one thing each. "The theme" is what a designer sets in Theme Forge, and "the code" is what the application installs. "The persona" is anyone using the software. "The user" is the person the agent works with, and stands in for the team and any approver.
  - The theme sets the breakpoint widths, the layout grid, the maximum content width and the icon set. No skill states numbers for those values.

  ### House rules settled in this release

  **Layout and navigation**

  - At the tablet breakpoint or wider, sidebars and side columns stay. Below the tablet breakpoint, navigation moves into a hamburger menu and side columns stack. A table stays only if every column fits.
  - The agent confirms with the user which devices, screen sizes and orientations the application supports.
  - A top bar holds about three or four items that will not grow. More items, or items expected to grow, get a sidebar.
  - Breadcrumbs follow the depth of the application. A shallow application has none, and a top-level page never has one.
  - Every page, panel, modal and tab gets an address whenever possible. Opening a panel or a modal adds no history entry. A confirmation gets no address.
  - The navigation drawer is not a panel.
  - A layer is a style applied to a container, and a card is a component that sits on a layer. KPI tiles and dashboard items sit in a container with a layer, not in cards.
  - Each tab may hold the tab's own complete form. One form never spreads across tabs. Switching away from a tab with unsaved changes asks first.

  **Saving, messages and undo**

  - A control outside a form saves right away. Forms keep one save mode for the whole application. Drafts save when lost work would cost real rework.
  - A toast confirms success only when the result is out of view. Different events may stack briefly, and duplicates combine.
  - The button that starts any action shows the loading state. A loading button is disabled.
  - A delete that can be undone gets an undo instead of a confirmation.

  **Controls and content**

  - A field that could hold several values shows chips, one type of value per group. A value that is only ever single is a badge. A badge never shows an error.
  - Every icon-only button gets a tooltip, including the hamburger button and a chip's remove control.
  - A checkbox starts checked only when about 90 percent of personas would choose the option. The option must also have no major later effects.
  - A switch belongs in the page's content. Chrome, filter bars and toolbars use a segmented control.
  - A field that only exists for one answer is hidden until that answer is picked. A field the persona should know about is disabled until the enabling step.
  - Every field error shows below the field and replaces the help text.
  - A date or time range is one control when both ends are required. An optional end makes the range two fields.
  - A date shows a short month, the day and a four-digit year, in the order of the persona's locale.
  - A placeholder shows a format example only when the format is required. A label has at most three words.
  - An explanation never sits on the page. The explanation goes behind a tooltip, a popover or a link to help.

  **Tables and charts**

  - Table cells are not editable, except for a small edit to one cell where a mistake costs little. An editable cell saves right away.
  - Only inset tables paginate. A full-size table loads more rows as the persona scrolls. The rows may scroll inside a table fixed in place.
  - A chart always comes from a charting library, never from components. The chart's colors come from a palette in the theme.
  - 7 ± 2 is a guideline, not a hard limit. Going well past the guideline suggests a different pattern.

  ### Upgrading

  ```bash
  git pull
  npm run agents:install
  ```

  Update any prompt or note that loads a renamed skill by the old name. On a CircleChat host, also run `circlechat/sync-skills.sh`.

  **Full changelog:** https://github.com/borderux/recursica-knowledge/compare/@recursica/knowledge@0.8.0...main

## 0.8.0

### Minor Changes

- bbafacc: ## v0.8.0

  This release adds 13 design-rules skills, four agents that design and review screens and maintain the knowledge, and a plain-language rewrite of every skill. The release covers 95 merged changes since v0.7.0.

  ### New design-rules skills

  Thirteen skills join the design rules:

  - `recursica-skill-defaults` — what a screen shows before the user touches the screen
  - `recursica-skill-feedback-messaging` — toasts, banners, success and error messages
  - `recursica-skill-filters` — filter bars, search over a list and date ranges
  - `recursica-skill-icon-semantics` — fixed icon meanings and when an icon needs a label
  - `recursica-skill-information-architecture` — the object map an app is built on, agreed before any screen
  - `recursica-skill-layers` — the numbered background levels that set component colors
  - `recursica-skill-live-regions` — what a screen reader announces when content changes
  - `recursica-skill-naming-terminology` — names and terms in an interface
  - `recursica-skill-panels-modals` — choosing between a panel, a modal and a page
  - `recursica-skill-responsive-behavior` — layouts below desktop
  - `recursica-skill-screen-priority` — ranking what matters on a screen
  - `recursica-skill-screen-scaffolding` — the header, navigation, footer and regions of a page
  - `recursica-skill-typography-semantics` — headings, emphasis and type styles

  The library now has 65 skills: 39 component skills, 23 design-rules skills, 2 psychology skills and the design router.

  ### Every skill rewritten in plain language

  - **WRITING.md** sets the rules for all text in the repository: American English, specific nouns instead of pronouns, the subject first, short sentences at a 9th-grade reading level, and designer vocabulary.
  - **Variants come from the project.** A component skill tells the agent to get the project's variants from the Recursica MCP server, because a designer can add variants in Theme Forge. A skill never says what a component lacks. Where a rule depends on an option, the skill says "If the project has X, use X. Otherwise, …".
  - **No theme details.** The theme sets sizes, spacing, borders, colors and animation, so no skill lists those properties or the tokens behind the properties. Each "Styling set by tokens" section holds one instruction: never set or override the styling.
  - **No code or library names** in any skill. Skills work the same for every adapter.
  - **Short, consistent headings** in every component skill: When to use, When not to use, Variants, Rules, Accessibility, Styling set by tokens, Related skills, Open questions and Pre-flight checklist.
  - **Decisions recorded.** House rules settled during the rewrite are in `docs/open-questions.md`. For example, a panel is never modal, a link can be the primary call to action, a field never shows success, and a table scrolls sideways only as a last resort.

  ### Agents

  - **Betty** designs and builds screens on Recursica from a product request, and opens a pull request with a live preview.
  - **Barb** reviews a screen against the skills and reports each violation with a file and line. Barb writes nothing. Checker and Feisty, two helper subagents, check each skill and test each finding.
  - **Alan** maintains the knowledge. Alan turns designer feedback and Barb's findings into pull requests against the skills.
  - **Edie** rewrites skills and agent instructions to follow WRITING.md. A read-only comparer subagent checks that no rule changed. Edie runs in Claude Code only.
  - **Kev** (`tools/kev`) gives Barb a fast first pass over a screen.
  - **Research agents** that work with client data, Claire, Stu and Loki, are now in the portable format. They run only where their data fence can be enforced.
  - Agents are defined once in `agents/<name>/` and built for Claude Code, Buzz and CircleChat.

  ### Install and update

  - **One command installs or updates the design agents in Claude Code:** `npm run agents:install`. `npm run agents:install:check` reports what is out of date.
  - **CircleChat setup scripts** install Betty, Barb and Alan on a self-hosted CircleChat.
  - **The knowledge MCP server** serves the skills to agents.

  ### Checks and tooling

  - `npm run skills:check` runs every skill check: structure, glossary definitions, shared passages, open questions, wiring to the agents, and the writing check.
  - `npm run writing:flags` lists pronouns and vague words for a person to review. In CI, each flag is a warning on the pull request.
  - `npm run skills:manifest` works out which skills apply to a screen from the components the screen imports, now including Angular component names.
  - `npm run skills:routing` scores how well a model picks the right skill from the descriptions.

  ### Safety

  - Commits, pull requests and issues are checked for client names, personal email addresses and phone numbers before the text is published.
  - A hook requires the operator's sign-off trailers on every commit an agent makes.
  - Agents that handle client data run inside a tool fence, set per agent and per community.
  - Agents cannot read source from a checkout that git does not track, or read the operator's credential store.

  ### Upgrading

  ```bash
  git pull
  npm run agents:install
  ```

  On a CircleChat host, also run `circlechat/sync-skills.sh`.

  **Full changelog:** https://github.com/borderux/recursica-knowledge/compare/@recursica/knowledge@0.7.0...main

## 0.7.0

### Minor Changes

- d9505a9: Revised skills layout

## 0.6.0

### Minor Changes

- 4827885: Updated Table description in docs

## 0.5.0

### Minor Changes

- fecda27: Added docs for missing components

## 0.4.0

### Minor Changes

- e78ec51: Added Table to component docs

## 0.3.0

### Minor Changes

- 0ebfc62: Revised layout of repo

## 0.2.0

### Minor Changes

- 407b8f0: Updated release
