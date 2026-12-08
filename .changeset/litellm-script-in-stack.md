---
"@recursica/knowledge": patch
---

CircleChat host kit: LiteLLM runs a copy of `gateway/start-litellm.py` in the stack's new `litellm-app` folder, never the kit's own file. On a Mac, Docker runs in Colima's VM, which sees the owner's home folder but not root's copy of the kit in `/opt`. Docker made an empty folder in the VM in place of the script, and LiteLLM stopped at each start. The router then waited on LiteLLM, so every model request hung.

- `setup-host.sh` copies the script into `litellm-app` before LiteLLM starts, and mounts the copy.
- The router can write `gateway-app`, so the script has a folder of its own.
- The hourly update job restarts LiteLLM when the copy differs from the kit's script, after the job copies the script again, as the job does for the router's files.
- A test fails when a container that `setup-host.sh` or `setup-node.sh` starts mounts a file from the kit's folder.

Run `setup-host.sh --secrets-only` once on each control computer to move LiteLLM to the copy.
