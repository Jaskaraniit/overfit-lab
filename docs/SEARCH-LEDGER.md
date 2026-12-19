# Research search ledger

> **Multiple-testing corrections only account for search that can be reconstructed or credibly disclosed.**

Every correction in Overfit Lab (deflated Sharpe, Reality Check, SPA, step-down bootstrap, PBO) depends on how much searching was done. Some of that search the tool can see. Some of it only the researcher can report. Some of it nobody will ever report. The search ledger (v4.1) keeps these three kinds apart and never mixes them.

| Kind | Where it comes from | Used in the main corrections? |
|---|---|---|
| **OBSERVED** | Experiments recorded in this browser's ledger on this dataset (configuration, variants, time stamp, ID) | **Yes.** N and the effective number of trials come from it |
| **DECLARED** | The researcher's own declarations: dimension, number of extra alternatives, a note and a time stamp. Labelled *User-declared, not independently verified.* | **No.** Shown only as a sensitivity: the deflated Sharpe recomputed with the declared search |
| **UNKNOWN** | Anything neither recorded nor declared | Cannot be. Shown as **"Possible"**, with no probability attached |

## What is tracked

Fourteen dimensions, each classified OBSERVED, DECLARED, OBSERVED + DECLARED or UNKNOWN:

strategy families · parameter ranges · parameter combinations · universes / datasets · time periods · lookbacks beyond the grid · rebalance schedule · cost assumptions · selection metrics · portfolio construction (long/short) · weighting · validation method (CSCV blocks, bootstrap size, purge, embargo) · re-optimisation schedule · out-of-sample choices.

"Lookbacks beyond the grid" and "re-optimisation schedule" can never be observed by the tool; they are UNKNOWN until declared.

## No double counting

- **Experiments are de-duplicated by experiment ID.** Re-running the same configuration, or importing a ledger twice, never increases the observed search.
- **Declarations add alternatives tried *outside* the tool.** A v4.1 declaration states extra alternatives directly.
- **v3 / v4 declarations** stated a *total* ("3 metrics considered"). They are migrated automatically and converted to `extra = max(0, total − observed)`, so alternatives the tool already saw are never counted twice.

## The declared-search sensitivity

With observed N and the declared per-dimension multipliers mₖ = (observedₖ + declaredₖ) / observedₖ:

```
lower = N_observed + extra variants declared
upper = N_observed × Π mₖ + extra variants declared
```

Both are converted to effective trials with the same ratio N_eff / N as the observed search, and the deflated Sharpe is recomputed at each. If the significance conclusion at 95% changes between the observed and the upper declared search, the app says so, the verdict's confidence is lowered by one level, and "What would strengthen this research?" asks for a result that survives the declared search.

The upper bound treats choices as fully crossed, which overstates the search when they were not. That is why it is a sensitivity and not a correction.

## Research complexity score

```
bits = Σ log₂(choicesₖ)   over every dimension except the parameter combinations (already in N)
     = observed bits + declared bits + unknown bits (0 … log₂ 3 per unknown dimension)
complexity = 100 × (1 − e^(−bits/10))
```

> **This is a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.**

The score is shown as a range (unknown dimensions counted as 1 to 3 choices) together with its observed, declared and unknown parts.

## Export

`search-ledger.json` (schema `overfit-lab/search-ledger@1`) lists the experiments, the declarations (each with `verified: false`) and the classification of every dimension. The export is deterministic: the same ledger in any order gives the same bytes. It is part of the [research archive](RESEARCH-ARCHIVE.md).

## What the ledger cannot do

It cannot see work done in other software, in another browser, or before the data was loaded here, unless it is declared. A declaration is the researcher's word. The ledger makes undisclosed search visible as a *possibility*; it does not and cannot measure it.

Code: `diligence.js` → `searchLedger`, `degreesOfFreedom`, `migrateDeclared`. Tests: `tests/v41.test.js` (ledger section).
