# Recursica Knowledge Setup Guide

This guide explains how to install and configure **Recursica Knowledge** in your development environment.

---

## 🔌 Option 1: Install via Claude Code Plugin Marketplace (CLI Plugin)

If you are using **Claude Code**, you can register this repository as a plugin marketplace and install the knowledge plugin globally or locally.

### 1. Add the Marketplace

Add the registry using the repository owner and name:

```bash
/plugin marketplace add borderux/recursica-knowledge
```

### 2. Install the Plugin

Once the marketplace is registered, discover and install the `recursica-knowledge` plugin:

```bash
/plugin install recursica-knowledge@recursica-knowledge
```

Claude Code will automatically load the skills and apply them dynamically on-demand.

### 3. Register the knowledge MCP server

The plugin holds the skills only. The Recursica knowledge MCP server serves the skills as whole families, and gives the adapter's name for each design-system name the skills use. It runs from a checkout of this repository. Clone the repository next to your projects, and in the clone run:

```bash
npm run mcp:install
```

That registers the server for every project. Run it again after moving the clone. The old `@recursica/mcp` server is retired; the command removes it if it is registered.

### 4. Install the design agents

The plugin holds no agents. The design agents come from the same clone. The design agents include Betty (UI designer) with her twelve specialists, and Barb (UI design reviewer). In the clone, run:

```bash
npm run agents:install
```

The command installs the agents for every project and registers the knowledge MCP server too. Run `git pull` and the command again whenever the agents change. [README.md](README.md) has the details.

---

## 📦 Option 2: Install via NPM (Workspace Package)

You can install the knowledge package directly into your project's `devDependencies`.

### 1. Install the Package

Run the following command in your project root:

```bash
npm install --save-dev @recursica/knowledge
```

### 2. Symlink Initialization (Automatic)

Once the installation completes, a `postinstall` hook automatically runs to link the packaged knowledge assets and skills into your project's `.agent/skills/` and `.claude/skills/` directories.

If you ever need to manually re-create or force the initialization of these symlinks, you can run:

```bash
npx recursica-knowledge
```

This symlinks the skills from `node_modules/@recursica/knowledge/` into your local workspace so that your AI assistant can discover them.
