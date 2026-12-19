# Probability of backtest overfitting (PBO)

> **PBO measures selection instability under the chosen validation procedure. It does not directly prove whether an economic edge exists.**

## Standard CSCV

The in-sample returns of all N variants are cut into S contiguous blocks of L = ⌊T/S⌋ periods. For every one of the C(S, S/2) ways to choose half the blocks as the training set:

1. the best variant by the selection metric on the training blocks is selected;
2. its rank ω among all variants on the remaining (test) blocks is computed, with ties split;
3. the logit λ = ln(ω / (1 − ω)) is recorded.

PBO = share of splits with λ ≤ 0: how often the in-sample winner falls to or below the median out of sample (Bailey, Borwein, López de Prado & Zhu, 2017).

## Purged and embargoed CSCV

Adjacent blocks share information when returns are serially dependent or when a strategy's positions span block edges. Two corrections remove in-sample observations next to a test block:

- **Purge** (p periods): removed from the end of a training block that is followed by a test block, and from the start of a training block that follows one.
- **Embargo** (e periods): removed additionally from the start of a training block that *follows* a test block (information leaking forward from the test period).

So a training block after a test block loses p + e at its head; a training block before a test block loses p at its tail. **The test side is never trimmed**, so out-of-sample scores are identical across designs and only selection changes.

Defaults: p = ⌈T^⅓⌉ (the stationary-bootstrap block length: the horizon treated as dependent), e = ⌈1% of T⌉ (López de Prado's rule of thumb). Both are configurable in the PBO view (v4.1), stored in the experiment configuration (so they change the experiment ID) and recorded in the search ledger.

Four designs are computed side by side: standard, purged, embargoed, purged + embargoed. When the conclusion (PBO ≥ 50%) differs between designs the app shows **"Validation methodology changes the conclusion."**, the Survives verdict is blocked, and the verdict's confidence is lowered.

## Guarantees (tested)

- With p = e = 0 the purged implementation reproduces standard CSCV exactly, for every metric.
- `stats.cscvLayout(T, S, mask, p, e)` returns the exact ranges each split uses. For all 70 splits of S = 8 the tests check that no in-sample observation lies within p periods before a test block or within p + e periods after one, and that the test ranges are unchanged.
- Determinism: the same inputs give identical logits.
- Edge cases are rejected with a clear message: S odd or < 2, fewer than 2 variants, blocks too short, purge + embargo leaving nothing of a block.
- An independent NumPy implementation reproduces all four designs to 1e-12 (`tests/crosscheck.py`).

## How to read it

- PBO near 50% is normal **even with a strong real edge**: when every variant earns, which one is selected matters little (calibration: 49–57% across scenarios).
- A high PBO says selection among *these* variants adds little out of sample. It does not say the family has no edge.
- A low PBO with a weak deflated Sharpe says selection is stable, not that the winner is good.

Code: `stats.js` → `cscvMetric`, `cscvPurged`, `cscvLayout`, `pboComparison`.
