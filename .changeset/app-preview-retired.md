---
"@recursica/knowledge": minor
---

CircleChat host kit: `site.app_preview: "retired"` turns off the always-on app preview for a stack. The full setup then starts no `betty-proto` container and runs no `tailscale serve` rule for `site.preview_port`. It removes neither one left from before, and names each with the command to remove it. The setup never names a Tailscale Service, so a Service another program runs on the computer stays as it is. Any other value of `site.app_preview` stops the config check.
