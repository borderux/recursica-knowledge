---
"@recursica/knowledge": patch
---

A copy of the repository on another organization or server can turn off the release, the release reminder, the changeset and skill version checks, and the commit email check in `.github/WORKFLOW_CONFIG.json`, which `.github/WORKFLOW_CONFIG.schema.json` documents and validates. Every switch is on in this repository. A copy whose runners lack the `ubuntu-latest` label names its label in the `WORKFLOW_RUNS_ON` repository variable. `docs/COPYING_THE_REPOSITORY.md` explains how to make and maintain a copy.
