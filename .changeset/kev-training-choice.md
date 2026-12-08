---
"@recursica/knowledge": patch
---

CircleChat kit: a person's training choice keeps a Kev label out of training. Where RecursicaChat offers the training choice, the question that asks for a verdict has a checkbox, "This feedback trains Kev.", checked by default. The review harness writes the person's choice into the label as `person.trains`.

- **The label format takes `person.trains`.** The push and the pull accept true or false, and refuse any other value. A label without the key stays valid and trains as before.
- **The nightly pull leaves out each label whose `person.trains` is false.** It also leaves out each earlier label with a person's verdict under the same id, so a withdrawn verdict never stands in for the one the person kept out. The review's own label, with no person, still feeds training. The pull prints one line with the count.
- **The hourly push still sends every label.** Nothing in the notes repo is deleted or rewritten. The pull request's body says how many labels a person kept out of training.
- **Demos and trials stay as they were.** Their stacks never show the checkbox, and their labels stay in the stack. A sealed stack still refuses `kev_labels` and `gateway.kev`.

### Upgrading

Nothing to run. The next nightly pull applies the rule.
