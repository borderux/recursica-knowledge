---
"@recursica/knowledge": patch
---

Kev sizes every request to Kev-engine's row (8192 tokens) before it sends it. A unit over the row is cut at its middle line until each part fits, and keeps its own line numbers. The whole-screen pass runs only when it fits, and the report's `notes` say when it was skipped. A single line too long for one request is an error naming the file and line. Before, a large screen sent a request the engine refused with a 422 ("branch too long"), which failed the whole Kev pass, or one whose state the engine cut without a word.
