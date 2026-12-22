# Recursica Knowledge

Welcome to the central repository for **Recursica Design System Agent Skills and Knowledge**. This repository acts as a registered marketplace for Claude Code plugins and modular agent skills, allowing AI coding assistants to gain deep, procedural knowledge of the Recursica architecture, component definitions, and styling principles.

## 🚀 Getting Started & Installation

For detailed step-by-step setup guides (using the npm package or the Claude plugin marketplace), please see **[SETUP.md](SETUP.md)**.

---

## 🤖 Using the design agents in Claude Code

The UI designer, the UI design reviewer with its helpers the skill checker and the finding challenger, the knowledge maintainer and the writing editor with its helper the comparer can be installed for every project on your machine. The UI designer comes with its twelve specialists. The writing editor runs in Claude Code only. [agents/NAMES.md](agents/NAMES.md) lists every agent's name and job and what each one does. You need Node 20 or newer; nothing else to install.

**One-time setup**

1. Clone this repository into the folder where you keep your code. The UI designer looks for the rules, and for the projects it builds in, next to this folder.
2. Delete any agent files you copied in by hand — `betty.md`, `betty-*.md`, `barb.md`, `checker.md`, `feisty.md`, `alan.md`, `edie.md`, `comparer.md` — from `~/.claude/agents` and from any project's `.claude/agents` folder. The installer never overwrites a file it did not write, and a project's own copy overrides the shared one.
3. In this folder, run:

   ```bash
   npm run agents:install
   ```

   You should see nineteen ✓ lines for the agents and one for the Recursica knowledge MCP server. Twelve of the agents are the UI designer's specialists, such as `betty-frame` for the app's shell. The UI designer dispatches each specialist to plan one part of the design before it builds, and nobody else dispatches them. If one says "a copy this script did not write", delete that file and run it again.

   The installer also registers the Recursica knowledge MCP server in Claude Code for every project. The server runs from this folder and serves the skills in it. The UI designer and the UI design reviewer use it to look up the adapter's name for each design-system name, and the UI designer uses it to load skills. Add `--no-mcp` to skip it. It also removes the retired `@recursica/mcp` server if it finds one.

**Whenever the agents change**

```bash
git pull
npm run agents:install
```

`npm run agents:install:check` reports what is out of date without changing anything, including the knowledge MCP server, and lists any project copies that are overriding the shared ones. Keep this checkout on `main` — the UI design reviewer follows whatever branch it is on.

**Only the knowledge MCP server**

The server does not need the agents. To register only the server, run one of these in this folder:

```bash
npm run mcp:install                           # every project on this machine
npm run mcp:install -- --project ../my-app    # one project, for you only
npm run mcp:install:check                     # report, change nothing
```

The server runs from this folder, so it stays current as long as this checkout does.

The research analyst and the project librarian are not installed this way: they work with client data, and the protection around it cannot travel in a copied file. The interview writer runs on RecursicaChat 2.0 only. The project librarian, which answers questions about a project from the project's repos, runs in a harness only, and the knowledge MCP server serves its instructions. Agents running elsewhere update elsewhere — a RecursicaChat 2.0 server through the cluster's sync job, and instructions pasted into a Claude app Project by hand.

---

## ⚡ Using Recursica in Grok Build

[Grok Build](https://x.ai/news/grok-build-cli), xAI's coding agent, installs Recursica as one marketplace plugin. The plugin holds all 66 skills, the UI designer and the UI design reviewer with the UI design reviewer's helpers the skill checker and the finding challenger, and the Recursica knowledge MCP server. You need Grok Build and Node 20 or newer.

1. Add this repository as a marketplace. Nothing installs yet:

   ```bash
   grok plugin marketplace add borderux/recursica-knowledge
   ```

2. Install the plugin. `--trust` lets the plugin start its MCP server:

   ```bash
   grok plugin install recursica --trust
   ```

3. Let the UI designer's review reach the UI design reviewer's checkers. Grok allows one level of subagents by default, and the UI designer dispatches the UI design reviewer, which dispatches its checkers. Add these lines to `~/.grok/config.toml`. A plugin cannot set them for you:

   ```toml
   [subagents]
   max_depth = 2
   ```

4. Start a new Grok session. Run `grok inspect` to see the skills, the agents and the MCP server the plugin added.

In Grok the agents carry the plugin's name, so the UI designer is `recursica:betty` and the UI design reviewer is `recursica:barb`. Update the plugin with `grok plugin update recursica`. The knowledge maintainer and the writing editor maintain this repository and run in Claude Code only. The research analyst and the project librarian work with client data and are never in the plugin, and the interview writer runs on RecursicaChat 2.0 only.

---

## 🧳 The agents

Each agent's source is in [agents/](agents/), and [agents/NAMES.md](agents/NAMES.md) lists them with their jobs. The files built from them, ready to copy into a project, are in [portable/](portable/). Each agent's `PORTING.md` says what the agent needs and what it can't carry to another platform. The cluster that runs the agents on RecursicaChat 2.0 is Border's own, and its kit is in a private repository.

---

## 🤝 Contributing to our Knowledge

If you would like to document a new component or create a new Claude skill, please see [CONTRIBUTING.md](CONTRIBUTING.md) for detailed step-by-step instructions.

---

## 📦 Packaging and Building Skills

To package all agent skills into distributable `.zip` files:

```bash
npm run build
```

This build script scans the `skills/` directory — including the `components/` and `design-rules/` category folders — and compresses each individual skill folder into the `dist/` folder (e.g., `dist/recursica-skill-button.zip`). Any directory containing a `SKILL.md` is treated as a skill.
