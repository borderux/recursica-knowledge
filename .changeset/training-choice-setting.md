---
"@recursica/knowledge": minor
---

RecursicaChat: `recursicachat.training_choice` in site.json turns on the server's training choice. With `true`, `recursicachat/install.sh` writes `TRAINING_CHOICE=on` into the server's `run.sh`, which sets `CIRCLECHAT_TRAINING_CHOICE=on`. A question whose answer becomes a Kev label then shows a checkbox, "This feedback trains Kev.", checked by default. An unchecked answer stays out of training. Left out or `false`, the setting is off, as before. The site check refuses anything but true or false, and refuses `true` on a demo stack (`site.kind` `"demo"`): a demo's feedback never trains Kev, so it shows no checkbox. The server change takes effect when the server's job restarts.
