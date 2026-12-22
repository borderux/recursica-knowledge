# Evals of the QA decision model

The QA decision model is only useful if it doesn't miss what the UI design reviewer's full review finds. These files are the
labels: the UI design reviewer's surviving findings per screen, in the format `eval.mjs` reads.

```sh
node bin/kev.mjs --json --root <app> <app>/<screen> > kev.json
node eval.mjs --kev kev.json --barb evals/<screen>.barb.json
```

The score that matters is **hold**: the share of the UI design reviewer's findings that the QA decision model did not clear. The QA decision model is
safe to lean on only when hold is 1 on every screen. **Catch** gives an unsure item half credit,
and **quiet** is the share of the QA decision model's leads that the UI design reviewer confirmed. `../README.md`, "Before trusting
it: eval", gives each formula.

## Results so far

Kev-engine: `jaredpalmer/kev-4b` on a 16 GB RTX 5070 Ti. Screens from the builder's prototype repo.

Each score runs from 0 to 1. The counts to the right of the scores are context.

| Screen                    | Lines | Review run              | Hold | Catch | Quiet | Review findings | Lead | Unsure | Missed | Leads real |
| ------------------------- | ----- | ----------------------- | ---- | ----- | ----- | --------------- | ---- | ------ | ------ | ---------- |
| delivery-customer-profile | 214   | single-pass¹            | 1.00 | 1.00  | 0.40  | 2               | 2    | 0      | 0      | 2 / 5      |
| delivery-customer-profile | 214   | full (checker + feisty) | 1.00 | 0.75  | 0.40  | 4               | 2    | 2      | 0      | 2 / 5      |
| delivery-manager          | 637   | single-pass¹            | 0.83 | 0.42  | 0.00  | 6               | 0    | 5      | 1      | 0 / 41     |

The scores come from the counts in the same table row. No screen had a not-checkable finding.

¹ Before the delegation cap of CircleChat 1.x's Hermes runtime was lifted, so these
findings were never challenged by feisty. The full-review row is the trustworthy one.

On delivery-manager, the UI design reviewer's findings ranked 42nd to 478th of 535 by the QA decision model's score: some signal,
not enough to be useful. That is why the UI design reviewer only runs the QA decision model on files under 300 lines.

## What would improve it, in order

1. **More full-review labels.** Every full review the UI design reviewer runs is one; its refuted findings are
   just as useful, as known false positives. Each review's harness writes them as QA decision model labels,
   one JSON line each, to its own label folder; CircleChat 1.x's reviewer wrote
   `kev-disagreements.md` in its reviews folder. A person reviews the labels and notes in a
   private repo first. Training reads only the reviewed ones from that repo's `main` branch:
   `$CC_DIR/kev-reviewed/kev-labels.jsonl`, which holds only real-review labels (an eval run's
   labels never reach it, nor a label that `data.excluded_labels` in site.json excludes), and `$CC_DIR/kev-reviewed/kev-disagreements.md`
   ("the QA decision model's review data" in the cluster kit's README, in the private `borderux/recursica-cluster`
   repository).
2. **Thresholds from those labels.** `KEV_FLAG` / `KEV_PASS` are guesses from two screens.
3. **Fine-tuning Kev-engine on the UI design reviewer's verdicts** once there are a few hundred labels. Its trainer
   runs on a Mac (MPS); 4B may also fit 16 GB with bf16 weights and checkpointing.
4. **A larger engine.** 9B runs on a Mac via MLX; 27B needs an 80 GB NVIDIA card.
