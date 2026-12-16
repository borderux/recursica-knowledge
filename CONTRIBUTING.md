# Contributing to Recursica Knowledge

Thank you for contributing to the Recursica Design System Agent Skills and Knowledge base!

Please refer to the appropriate guide depending on what you would like to contribute:

- **[Contributing Components](docs/CONTRIBUTING_COMPONENT.md)**: Guidelines for adding or updating UI component documentation in the `components/` directory.
- **[Contributing Skills](docs/CONTRIBUTING_SKILL.md)**: Guidelines for creating, extending, and versioning modular Claude Agent Skills in the `skills/` directory.
- **[Writing guide](WRITING.md)**: How every skill, agent instruction, doc, commit and pull request is written. Read it before writing anything here.

## 👀 Review

**The team `@borderux/recursica-knowledge-reviewers` reviews each pull request that changes `skills/` or `.changeset/`.** `.github/CODEOWNERS` names the team, so GitHub asks the team for a review when the pull request opens.

---

## 🔄 Versioning & Publishing

If you are proposing general changes to the repository or want to publish/release new package versions:

- We use **Changesets** to manage version numbers and release changelogs.
- **Every pull request adds a changeset** that names `@recursica/knowledge` with a bump and says what changed. CI fails a pull request that adds none, and an empty one from `npx changeset --empty`. Only Dependabot's own pull requests need none. To create one, run:
  ```bash
  npx changeset
  ```
- For detailed step-by-step instructions on how the Changesets workflow operates, see **[Contributing Skills (Changesets Guide)](docs/CONTRIBUTING_SKILL.md#🔄-versioning--changesets)**.
