# Contributing to Recursica Knowledge

Thank you for contributing to the Recursica Design System Agent Skills and Knowledge base!

Please refer to the appropriate guide depending on what you would like to contribute:

- **[Contributing Components](docs/CONTRIBUTING_COMPONENT.md)**: Guidelines for adding or updating UI component documentation in the `components/` directory.
- **[Contributing Skills](docs/CONTRIBUTING_SKILL.md)**: Guidelines for creating, extending, and versioning modular Claude Agent Skills in the `skills/` directory.
- **[Writing guide](WRITING.md)**: How every skill, agent instruction, doc, commit and pull request is written. Read it before writing anything here.

## 🛠️ Before your first commit

This repository is public, and a pushed commit keeps its email addresses for good, even after a rewrite.

1. Run `npm install`. It installs the commit hooks, which check each commit before it is made.
2. Set this repository's email address to your GitHub no-reply address. Find it at https://github.com/settings/emails, under "Keep my email addresses private":
   ```bash
   git config user.email <id>+<login>@users.noreply.github.com
   ```
   The commit hooks refuse a commit with any other address and print this command with your address filled in. CI refuses one too, but only after the push.
3. On the same GitHub page, turn on "Keep my email addresses private" and "Block command line pushes that expose my email". GitHub then refuses such a push even from a machine without the hooks.

## 👀 Review

**The team `@borderux/recursica-knowledge-reviewers` reviews each pull request that changes `skills/` or `.changeset/`.** `.github/CODEOWNERS` names the team, so GitHub asks the team for a review when the pull request opens.

---

## 🔄 Versioning & Publishing

If you are proposing general changes to the repository or want to publish/release new package versions:

- We use **Changesets** to manage version numbers and release changelogs.
- To create a changeset for the entire repository (`@recursica/knowledge` root package) or individual skills, run:
  ```bash
  npx changeset
  ```
- For detailed step-by-step instructions on how the Changesets workflow operates, see **[Contributing Skills (Changesets Guide)](docs/CONTRIBUTING_SKILL.md#🔄-versioning--changesets)**.
