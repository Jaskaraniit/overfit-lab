# Limitations

Overfit Lab evaluates whether a backtest deserves to be trusted. It does not, and cannot, show that a strategy will make money.

> **Corrections can only account for research that can be reconstructed or credibly disclosed.**

## Solved or substantially improved in v4.1

| Problem | What v4.1 does |
|---|---|
| Search done outside the tool was invisible | The search ledger records declared search separately, with notes and time stamps, and shows its effect on the deflated Sharpe as a sensitivity |
| Re-runs inflated or deflated the search count | Experiments are de-duplicated by ID; declarations never change the observed search |
| One linear cost number | Dynamic execution model: spread, slippage, square-root impact, financing, borrow, cash, borrow availability and a participation cap |
| No view of size | Capacity analysis from $100k to $10bn |
| Break-even cost gave one number | Evidence level at every cost from 0 to 100 bps |
| Results could only be checked in the author's browser | Portable research archive with in-app and command-line verification and a re-run |
| The path from data to verdict was implicit | Research lineage with a hash chain and replay |
| Fixed purge and embargo | Configurable, with an exact leakage test over every split |
| Four similar strategy families | Eight, including breakout, vol-scaled and cross-sectional momentum and an external-signal family |
| Scores could be read as probabilities | Labelled as diagnostic scores; nine-category evidence matrix with documented rules; verdict confidence with reasons |

## Fundamentally unobservable

These cannot be solved by any software, and Overfit Lab does not pretend otherwise:

- **Undisclosed research.** Search done elsewhere and not declared cannot be counted. The ledger shows it as "Possible", never as a number.
- **The true number of independent trials.** Effective trials are estimated from correlations within the recorded search; they bracket a quantity that is not observable.
- **The honesty of declarations.** A declaration is the researcher's word.
- **The future.** No correction, calibration or lockbox can make live performance certain. A lockbox is one more sample, not the future.
- **Whether uploaded data is clean.** Survivorship bias, restated data and look-ahead in vendor data cannot be detected from the file.

## Method limitations

- The deflated Sharpe treats effective trials as independent normal bets.
- Reality Check and SPA test mean returns against cash, even when selection used another metric.
- Bootstrap tests assume the history represents the null; they cannot create unseen market states.
- Purge and embargo lengths are judgement calls; the app shows four designs so the dependence is visible.
- PBO measures selection instability under the chosen validation procedure, not the existence of an edge.
- Regimes are simple causal rules, not a fitted model.
- Power is limited: a 15%-a-year trend is detected only 23–31% of the time (see [CALIBRATION.md](CALIBRATION.md)). "Not proven" is frequent and is the honest answer when data cannot separate skill from luck.
- A decayed edge is often not detected with one out-of-sample year.

## Execution and capacity

- Costs and liquidity are inputs, not measurements. Impact follows the square-root law with constant liquidity; real impact can be steeper and liquidity disappears in stress.
- Strategies are fully collateralised (gross exposure ≤ 1); leverage is not modelled.
- The position limit is reported, not enforced. Intraday execution, fee tiers, borrow recalls and taxes are not modelled.
- Capacity figures are model-based estimates.

## Data

- Fundamental strategies require external fundamental data. Overfit Lab never generates or imputes it; the external-signal family uses only what you upload, without verification.
- Uploaded files are not stored in records or archives; re-running needs the same file (same SHA-256).
- Everything runs and is stored in the browser; clearing site data deletes the local ledger (export it first).

## Scores and indices

The credibility scores, the research complexity score, the evidence-matrix rules and the model-risk severities are bookkeeping devices with documented rules. They are not probabilities and not statistical quantities.
