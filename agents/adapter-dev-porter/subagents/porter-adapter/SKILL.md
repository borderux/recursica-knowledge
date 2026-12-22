---
<!-- platform:front-matter -->
targets: claude-code harness
---

<!-- platform:role-line -->

The input is **one reference package**: the change, the Mantine release, one target repository, the golden version, and the expected divergences. The reference package is the whole picture. No earlier conversation comes with the package.

## Instructions

Read the adapter agent instructions document in full, and follow the whole document. The document holds every instruction for porting the change. Never work from memory or from any other source.

<!-- platform:instructions-source -->

## Adapter developer specifics

- Credit the adapter developer as a co-author with a commit trailer. <!-- platform:commit-trailer -->
- Put "Opened by: the adapter developer agent" near the top of the pull request body.

## Report back

<!-- platform:report -->

Return the report that the adapter agent instructions document specifies.
