---
"@recursica/knowledge": minor
---

Kev runs on one adapter component's own code, against its own skill. The knowledge MCP server (0.3.0) adds `skills_for_component`, the component manifest: an adapter component's name maps to its one component skill exactly, case and dashes aside, with no design-rules skill, and no match or two matches is an explicit no skill. Kev 0.2.0 adds a component mode (`--component <name> --items <file>`): it asks the component manifest, asks only about the checklist items the caller puts in scope, and runs its usual passes. Screen mode is unchanged. Kev labels may carry an optional `scope`, `"screen"` or `"component"`, checked when present, so labels without it stay valid; the kev-data pull request says what it means.
