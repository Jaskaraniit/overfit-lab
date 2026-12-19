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

## Search ledger and degrees of freedom (Integrity → Search ledger)

Since v4.1 the search is kept in a **research search ledger** with three strictly separated kinds: **OBSERVED** (experiments recorded on this dataset, de-duplicated by ID), **DECLARED** (the researcher's own statements of extra alternatives, each with a note and a time stamp, labelled *User-declared, not independently verified*) and **UNKNOWN** (shown as "Possible", never given a probability).

> **Multiple-testing corrections only account for search that can be reconstructed or credibly disclosed.**

Fourteen dimensions are classified: strategy families, parameter ranges, parameter combinations, universes, time periods, lookbacks beyond the grid, rebalance schedule, cost assumptions, selection metrics, portfolio construction, weighting, validation method, re-optimisation schedule and out-of-sample choices.

The main corrections use the observed search only. Declared search is shown as a **sensitivity**: the deflated Sharpe recomputed at the lower and upper declared trial counts. If it would change the conclusion, the verdict's confidence drops and the requirement appears in "What would strengthen this research?".

The **Research Complexity Score** = 100 × (1 − e^(−bits/10)), with bits = Σ log₂(choices) split into observed, declared and unknown parts, reported as a range.

> **This is a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.**

Full rules, including how v4 declaration totals are migrated without double counting: [SEARCH-LEDGER.md](SEARCH-LEDGER.md).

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
  - "what would strengthen this research", families and portfolio (if run), red team, scores, auditor checklist and verdict;
  - (v4.1) execution-cost evidence levels, capacity, search-ledger summary, evidence matrix, model-risk ratings, the lineage hash and the verdict's confidence;
  - an **integrity hash** over its canonical JSON.

  Keys with undefined values are skipped exactly as JSON does, so a record verifies after any JSON round trip.

## Research lineage (Integrity → Research lineage)

Eleven stages, DATASET → PROTOCOL → SEARCH SPACE → VARIANTS → WINNER → SELECTION CORRECTION → ROBUSTNESS → RED TEAM → LOCKBOX → OOS → FINAL VERDICT, each with its inputs, outputs, configuration, time stamp, the responsible calculation and a hash chained to the stage before (SHA-256 of the parent hash and the canonical stage content; time stamps excluded). A replay re-runs the experiment and checks every stage hash. Lineage is the landing view of Auditor mode.

## Portable research archive

One experiment with its protocol, search ledger, dataset manifest, results, audit, calibration, report and SHA-256 hashes, as a ZIP that anyone can verify in the app or with `node scripts/verify-archive.js`. See [RESEARCH-ARCHIVE.md](RESEARCH-ARCHIVE.md).

## Provenance (Integrity → Data provenance)

The provenance record lists:

- the dataset name, source and date range;
- the number of observations and the assets or columns;
- the SHA-256 dataset hash;
- the transformations applied (log returns, warm-up removal, split, cost netting);
- the counts of missing, duplicate and invalid values;
- the load timestamp, software version and experiment ID.

It also answers the question: **can another researcher reproduce this exact dataset?** For simulated data, yes: the generator, seed and settings recreate it bit for bit. For uploads, yes if the same file is supplied (its SHA-256 must match). The file itself is not stored in the record.
