# Research integrity

Statistics can only correct for what they can see. The integrity layer makes the research process visible: what was decided before the search, what was searched, what was looked at, in which order, and whether it can be reproduced.

> **Statistical correction only accounts for research choices that have been disclosed.**

## Pre-registration (Integrity → Pre-registration)

**Freeze research protocol** records the following:

| Item | Example |
|---|---|
| Dataset | SHA-256 of the data |
| Date range | `2011-01-03 → 2023-08-25` or the number of periods |
| Universe | simulated assets and correlation, or the uploaded asset names |
| Strategy family | `macross`, `tsmom`, `meanrev`, `voltiming`, `all` |
| Parameter ranges | the exact grid |
| Selection metric | Sharpe / Sortino / Calmar / CAGR |
| Transaction costs | bps per unit of turnover |
| Positions, portfolio construction, rebalance frequency | long/short, weighting, rebalance step |
| Validation method | CSCV blocks, bootstrap B |
| Lockbox period | years or share, opened once |
| Evaluation rule | out-of-sample winner, then one lockbox evaluation |
| Hypothesis and evaluation criteria | free text written by the researcher (hashed, not compared) |

The protocol receives an ID (`PR-` + 10 hex digits) and a SHA-256 hash over its canonical JSON, together with a timestamp. Later research is compared field by field:

- *unchanged*;
- *changed*: a **deviation**, highlighted and failing the auditor's disclosure check;
- *not frozen*: the field did not exist when the protocol was frozen (v3 protocols);
- *late*: the protocol was frozen after research on this dataset had already begun.

If the protocol content is edited after freezing, the hash check fails.

## Research degrees of freedom (Integrity → Degrees of freedom)

There are fourteen kinds of choice: strategy families, parameter ranges, parameter combinations, universes, time periods, lookbacks beyond the grid, rebalance frequency, cost assumptions, selection metrics, portfolio construction, weighting, validation methodology, re-optimisation schedule and out-of-sample choices. Each one is:

- **OBSERVED**: the tool saw the alternatives, as distinct settings recorded on this dataset in this browser;
- **DECLARED**: the researcher stated how many alternatives were tried, here or elsewhere;
- **UNKNOWN**: neither.

`bits = Σ log₂(choices)` over every item except the combinations, which are already counted in N. The complexity index is `100 × (1 − e^(−bits/10))`. It is reported as a range: unknown items count as 1 alternative for the lower bound and 3 for the upper bound. Implicit trials are `N × 2^bits`.

**This is a bookkeeping device, not an exact statistical quantity.** Choices are correlated and unequally consequential, and counting them as crossed overstates the search when they were not.

The search budget turns declarations into a lower bound (declared variants added) and an upper bound (alternatives multiplied) on the trial count. Effective trials are scaled by the current run's N_eff/N.

## Research replay (Overview → Research replay)

Every operation is appended to an event log with a timestamp, the experiment ID, a hash where relevant, the configuration and the result. The logged operations are: dataset loaded, protocol frozen, search declared, variants evaluated, winner selected, DSR calculated, red team, null simulations, family and portfolio analyses, lockbox opened, reproduction checked and record exported. The final verdict is appended at the end of the replay.

The replay steps through the events in order (play, previous/next, arrow keys), so an auditor can see whether a protocol came before the search and whether anything was searched after the lockbox was opened.

## Audit trail and records

- **Experiment ID** = `OL-` + 10 hex digits of SHA-256(software version, methodology version, dataset hash, canonical configuration). UI state (theme, mode, view) is never part of it.
- **Result digest** = SHA-256 of the rounded key results. Re-running a configuration must reproduce it exactly.
- **Record** (`overfit-lab/experiment@4`) contains:
  - dataset, configuration, seeds and methodology settings;
  - every statistic, the PBO designs, step-down and methods agreement;
  - the cost model, provenance and degrees of freedom;
  - "what would convince me", families and portfolio (if run), red team, scores, auditor checklist and verdict;
  - an **integrity hash** over its canonical JSON.

  Keys with undefined values are skipped exactly as JSON does, so a record verifies after any JSON round trip.

## Provenance (Integrity → Data provenance)

The provenance record lists:

- the dataset name, source and date range;
- the number of observations and the assets or columns;
- the SHA-256 dataset hash;
- the transformations applied (log returns, warm-up removal, split, cost netting);
- the counts of missing, duplicate and invalid values;
- the load timestamp, software version and experiment ID.

It also answers the question: **can another researcher reproduce this exact dataset?** For simulated data, yes: the generator, seed and settings recreate it bit for bit. For uploads, yes if the same file is supplied (its SHA-256 must match). The file itself is not stored in the record.
