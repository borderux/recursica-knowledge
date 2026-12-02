---
"@recursica/knowledge": minor
---

CircleChat host kit: a person can mark every Kev label up to a cutoff as excluded from training. The labels stay in the private notes repo, and Kev never trains on them.

- **`data.excluded_labels` in site.json** lists cutoffs, each `{ "before": "<UTC time>", "reason": "<one line>" }`, such as `[{ "before": "2026-12-03T08:00:00Z", "reason": "answers given before the questions were clear" }]`. A label is excluded when its `at` is before any entry's `before`. With an entry, a label whose `at` isn't a time is excluded too. Without the setting, nothing is excluded.
- **The config check refuses, by name,** a setting that isn't a list, an entry with any key but `before` and `reason`, a `before` that isn't a UTC time ending in `Z`, and an empty or multi-line `reason`. The setting needs `data.repo`.
- **The nightly pull leaves the excluded labels out** of `$CC_DIR/kev-reviewed/kev-labels.jsonl`, and prints a line for each entry, with its count and reason, and one for labels with no readable time. A setting the config check would refuse stops the pull: it removes `kev-labels.jsonl` and exits 1, so training reads no label until the setting is fixed.
- **The hourly push still sends every label.** Nothing is deleted or rewritten. The pull request's body says how many of the labels in `kev-labels.jsonl` are excluded, for each entry with its reason.

### Upgrading

Nothing to do. To exclude labels, add `data.excluded_labels` to site.json and rerun the config check.
