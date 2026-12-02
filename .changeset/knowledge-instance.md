---
"@recursica/knowledge": minor
---

Knowledge MCP server: `knowledge.instance` in site.json runs a second server on the control computer, for a stack of its own. It has its own account, keys folder, service and port, and serves the same read-only export. A stack with `site.tenant` or `site.sealed` needs one, and the render refuses the `recursicachat` caller on a second server for now. On a sealed stack the server runs with `KNOWLEDGE_MCP_LOG=counts`, and a failed call logs only the error's kind, never its text. As root, with `SITE` and `KIT_NODE` given, `knowledge-mcp.sh` sets up a second server with nothing run as the owner, only when no other account can change the site.json, its folder, the Node or the kit's files.
