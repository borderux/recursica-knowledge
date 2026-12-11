---
"@recursica/knowledge": minor
---

The cluster tooling and the retired Buzz and CircleChat 1.x agents are removed. The agents' cluster kit, which was in `circlechat/`, is now in Border's private repository. `nest/`, `scripts/bootstrap-nest.mjs`, the Buzz agent definitions and their export, restore and sync scripts, Janice (Agent auditor), and the Buzz, nest and CircleChat build targets are gone. `buzz-agents/` keeps only the names tools that this repository's hooks and CI, and the CI of other repositories, use. Porter, Claire, Loki, Barb and Betty lose their Buzz and CircleChat 1.x builds. Their builds for Claude Code, OpenCode, Grok, the harness and RecursicaChat 2.0 are unchanged, apart from Percy's review line.
