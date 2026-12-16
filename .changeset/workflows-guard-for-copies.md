---
"@recursica/knowledge": patch
---

A copy of the repository on another organization or server can turn off the release, the release reminder, the skill version check, and the commit email check in `.github/CONFIG.json`, which `.github/CONFIG.schema.json` documents. Every switch is on in this repository. Every job runs on the label in the `WORKFLOW_RUNS_ON` repository variable, which has no default, so a repository that has not set the variable fails at once instead of waiting for a runner. `docs/COPYING_THE_REPOSITORY.md` explains how to make and maintain a copy.
