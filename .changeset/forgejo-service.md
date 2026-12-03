---
"@recursica/knowledge": minor
---

CircleChat host kit: `circlechat/forgejo/install.sh` sets up a self-hosted Forgejo on the control Mac from site.json's `forgejo` block, in its own Colima VM, under its own hidden account, from a pinned image. Sign-in is Google only, for one Google Workspace domain: no password form, no password over the API, and no new account except through Google. Nothing is visible without signing in, every repository is private, and nothing leaves the computer but the sign-in. `circlechat/forgejo/check.sh` prints pass or fail, and CI runs it against the pinned image.
