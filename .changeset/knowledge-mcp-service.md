---
"@recursica/knowledge": minor
---

The knowledge MCP server becomes the one way agents and programs read the skills, as a service.

- **`tools/knowledge-mcp/server.mjs --http`:** MCP Streamable HTTP at `http://127.0.0.1:<port>/mcp`, stateless, on loopback only, with a key for each caller. The server keeps only each key's hash, logs each call's caller and never a key, and answers 401 to a request with no known key. stdio mode stays for a person's Claude Code.
- **Every answer names the knowledge commit:** `structuredContent.commit`, and the text ends with `knowledge commit: <commit>`. Each call is answered from one commit: the server resolves `KNOWLEDGE_ROOT` once at the start of each call, so a switch of `KNOWLEDGE_ROOT` to a new commit needs no restart.
- **Callers send contents, never paths:** `skills_for_screen` takes `sources`, and `component_api` takes `packages`. The old `files` and `project_root` inputs stay for stdio only.
- **New tools:** `skill_text`, `agent_prompt` (only `barb`, `betty`, `checker` and `feisty`) and `knowledge_info`.
- **The manifest script takes contents** (`manifestSources`), and follows a local import of a `.tsx` file, which it missed before.
- **Kev reads the skills through the server** (`KNOWLEDGE_MCP_URL`, `KNOWLEDGE_MCP_KEY_FILE`), not `KNOWLEDGE_DIR`, and reports the commit. A run whose answers name two commits reads everything again once; a second switch fails the run.
