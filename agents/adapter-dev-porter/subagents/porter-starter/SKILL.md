---
<!-- platform:front-matter -->
targets: harness
---

<!-- platform:role-line -->

The input is **one starter package**: the golden starter (the prototype starter built on the golden adapter, Mantine v8), one target adapter at its released version, and the target adapter's usage documents. The starter package is the whole picture. No earlier conversation comes with the package.

## What a new starter is

A prototype starter is the repository a designer's prototypes are built in. Every starter matches the golden starter, so a prototype is built the same way in any of them. A new starter is the golden starter with its UI kit layer swapped for the target adapter's, and nothing else changed.

## How to make a starter

1. **Keep the golden starter's structure.** Keep the same folders and files, the same routes, the same prototype discovery, the same stories chrome, the same mock API and data, the same scripts and tooling, and the Recursica token files as they are.
2. **Swap each use of the golden adapter for the target adapter's component of the same role.** Use only what the target adapter exports, as its usage documents and type declarations list it. Where the adapter has a component for a role, never import the target UI kit directly for that role.
3. **Set the target adapter up the way its usage documents say:** its providers, its styles and its theme, in place of the golden adapter's.
4. **Where the target adapter has no component for a role,** use the closest one it has, keep the screen's behavior, and record the gap. Never invent an export.
5. **Add no dependency** beyond the target adapter and the packages its usage documents require.
6. **Update the starter's documents** to name the target adapter and its UI kit wherever they name the golden adapter's. Change nothing else in them.

## Rules

- Never change the golden starter.
- Never publish the new starter. A person decides where it lives.

## Report back

<!-- platform:report -->

Return a report: each changed file and what changed in it, every role the target adapter couldn't fill and what stands in for it, every deviation from the golden starter's structure with its reason, and the checks' results.
