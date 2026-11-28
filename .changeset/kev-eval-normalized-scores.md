---
"@recursica/knowledge": patch
---

Kev's eval, `tools/kev/eval.mjs`, reports three scores from 0 to 1 in place of counts. The counts stay beside each score as context.

- **Hold** is the share of full Barb's findings that Kev did not clear. A lead or an unsure item earns 1. A clear item or a skipped skill earns 0. A not-checkable finding is left out, because Kev's report lists the finding as not checked.
- **Catch** is the share of full Barb's findings that Kev led on. A lead earns 1 and an unsure item earns 0.5.
- **Quiet** is the share of Kev's leads that full Barb confirmed.

Kev is safe to lean on only when hold is 1 on every eval screen. The eval prints SAFE or NOT SAFE for the screen. Below 1, lower `KEV_PASS` for a finding Kev said clear, or `KEV_APPLIES` for a finding in a skipped skill. The eval lists every Barb finding with Kev's status and credit, and every lead Barb did not confirm.

The scoring moved into `tools/kev/src/score.mjs`, a pure function with its own unit test. The results table in `tools/kev/evals/README.md` gains the three scores.
