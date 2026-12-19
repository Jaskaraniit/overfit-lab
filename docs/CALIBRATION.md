# Calibration

Does the method do what it claims? The calibration runs the full Overfit Lab pipeline on simulated research projects where the truth is known: no edge, or a hidden trend of known strength. It measures how often each test and each verdict is right.

**Setup:** 150 projects per scenario, 300 stationary-bootstrap resamples, Overfit Lab 4.1.0 (methodology M4.1), 20 scenarios. Unless stated otherwise, each project uses 71 moving-average variants, 10 in-sample years, 1 out-of-sample year and a 1-year lockbox (sealed). Reproduce with `npm run calibrate`, which runs two parallel parts and then merges them (`calibration/results.json`, `calibration/results.md`).

## Results

| Scenario | Naive PSR | DSR central | DSR aggr. | DSR cons. | RC | SPA | Step-down | PBO ≥ 50% | Purged PBO ≥ 50% | Methods disagree | Survives | Fragile | Not proven | Luck | False Survives | False Fragile | Power | Verdict error | N_eff aggr./central/cons. |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| No edge: 71 MA variants, 10 years | 37% | 3% | 7% | 2% | 5% | 5% | 5% | 57% | 55% | 1% | 1% | 4% | 45% | 51% | 1% | 4% | — | 5% | 3.0 / 6.8 / 11.0 |
| Weak edge: hidden trend 15%/yr | 64% | 10% | 25% | 5% | 15% | 23% | 13% | 53% | 55% | 13% | 3% | 19% | 57% | 21% | — | — | 23% | 21% | 2.9 / 6.4 / 10.0 |
| Moderate edge: hidden trend 25%/yr | 91% | 47% | 67% | 39% | 53% | 62% | 51% | 55% | 54% | 17% | 12% | 51% | 33% | 4% | — | — | 63% | 4% | 2.7 / 5.7 / 9.0 |
| Strong edge: hidden trend 35%/yr | 99% | 84% | 93% | 78% | 85% | 89% | 82% | 57% | 57% | 8% | 23% | 67% | 10% | 0% | — | — | 90% | 0% | 2.5 / 5.3 / 8.0 |
| Small search, no edge: 6 MA variants | 22% | 0% | 4% | 0% | 5% | 5% | 5% | 50% | 56% | 5% | 0% | 5% | 45% | 50% | 0% | 5% | — | 5% | 3.0 / 4.8 / 6.0 |
| Large search, no edge: 324 momentum variants | 45% | 1% | 9% | 1% | 1% | 1% | 2% | 53% | 55% | 1% | 0% | 2% | 43% | 55% | 0% | 2% | — | 2% | 3.8 / 11.6 / 27.0 |
| Short history (3 yrs), no edge | 34% | 3% | 9% | 1% | 4% | 8% | 3% | 49% | 50% | 6% | 0% | 8% | 41% | 51% | 0% | 8% | — | 8% | 3.0 / 6.5 / 10.0 |
| Short history (3 yrs), trend 35%/yr | 89% | 46% | 65% | 38% | 46% | 59% | 42% | 53% | 59% | 21% | 14% | 45% | 37% | 4% | — | — | 59% | 4% | 2.5 / 5.0 / 7.0 |
| Long history (25 yrs), trend 15%/yr | 76% | 18% | 39% | 10% | 27% | 31% | 24% | 54% | 54% | 15% | 5% | 25% | 57% | 12% | — | — | 31% | 12% | 2.9 / 6.5 / 11.0 |
| High correlation, no edge: 10 clusters × 10 (ρ 0.95) | 70% | 0% | 1% | 0% | 8% | 9% | 7% | 51% | 52% | 10% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 10.9 / 13.2 / 13.2 (truth 10) |
| Low correlation, no edge: 50 independent variants | 93% | 0% | 0% | 0% | 3% | 5% | 3% | 55% | 50% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 (truth 50) |
| Heavy tails, no edge: 50 Student-t(3) variants | 97% | 0% | 0% | 0% | 2% | 5% | 4% | 50% | 53% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 |
| Positive skew, no edge: 50 lottery-like variants | 95% | 0% | 0% | 0% | 7% | 3% | 5% | 49% | 52% | 7% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 |
| Negative skew, no edge: 50 short-vol-like variants | 93% | 0% | 0% | 0% | 3% | 17% | 2% | 53% | 49% | 17% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.1 / 49.5 / 50.0 |
| Correlated variants, no edge: 10 clusters × 5 (ρ 0.5) | 83% | 0% | 0% | 0% | 3% | 5% | 3% | 49% | 47% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 24.8 / 33.9 / 39.0 |
| Multiple strategy families, no edge: 6 families pooled | 85% | 1% | 7% | 0% | 4% | 4% | 4% | 55% | 55% | 5% | 0% | 5% | 69% | 27% | 0% | 5% | — | 5% | 5.5 / 16.2 / 33.0 |
| High transaction costs: trend 35%/yr at 30 bps | 96% | 79% | 90% | 67% | 76% | 84% | 77% | 49% | 51% | 11% | 25% | 60% | 14% | 1% | — | — | 85% | 1% | 2.5 / 5.4 / 9.0 |
| Low transaction costs: trend 35%/yr at 0 bps | 99% | 85% | 93% | 77% | 87% | 89% | 85% | 61% | 63% | 6% | 19% | 71% | 11% | 0% | — | — | 89% | 0% | 2.5 / 5.3 / 8.0 |
| Execution model at scale: trend 35%/yr, $1bn capital, $200m ADV, impact and financing | 83% | 73% | 77% | 71% | 60% | 64% | 62% | 33% | 34% | 15% | 25% | 48% | 23% | 3% | — | — | 73% | 3% | 1.3 / 1.7 / 2.0 |
| Regime-dependent edge: trend 35%/yr only in the first 60% of time | 97% | 56% | 76% | 47% | 60% | 68% | 57% | 57% | 59% | 15% | 10% | 59% | 29% | 2% | 10% | 59% | — | 69% | 2.7 / 5.8 / 9.0 |

150 simulated research projects per scenario, 300 bootstrap resamples, Overfit Lab 4.1.0 (methodology M4.1).
False Survives / False Fragile: share of no-edge (or decayed-edge) projects given that verdict, i.e. a false claim of evidence. Power: share of real-edge projects judged Survives or Fragile. Verdict error: false claims of evidence in no-edge rows, Most likely luck in real-edge rows. Not proven ("I don't know") is never counted as an error.

## How to read it

- In **no-edge** rows every "significant" is a false positive; the nominal rate is 5%.
- **False Survives / False Fragile**: a claim of evidence where there is none (or where the edge has gone).
- **Power**: real-edge projects judged Survives or Fragile.
- **Verdict error**: false claims in no-edge rows; *Most likely luck* in real-edge rows.
- **Not proven** ("I don't know") is the **inconclusive rate** and is never counted as an error. When the data cannot separate skill from luck, it is the honest answer.
- **False-positive rate** of each test: its "significant" share in a no-edge row. **False-positive rate of the verdict**: False Survives + False Fragile (= Verdict error in no-edge rows).

## Findings

What works:

1. **The naive test is badly miscalibrated under selection.** It finds an edge in 22–97% of no-edge searches.
2. **DSR (central/conservative), the Reality Check and the step-down bootstrap hold their size** in every no-edge scenario: 0–5% at the central count. The aggressive trial count is anti-conservative (up to 9%) and is never used by the verdict.
3. **False Survives verdicts are 0–1% in every no-edge scenario.** False Fragile verdicts are 0–8%, highest with only three years of data.
4. **Family-level multiple testing works.** Pooling six families (590 variants at grid 10, no edge) gives 85% naive false positives but only 1% central-DSR false positives, 0% Survives and 5% Fragile.
5. **Effective trials recover the truth when it is well defined.** For 50 independent variants every estimator gives about 50. For 10 clusters of near-copies (truth 10), the estimates span 10.9–13.2.

Where the method does badly (we do not hide these):

6. **SPA over-rejects (17%) on short-volatility-like returns.** The methods then disagree (17%), which keeps the verdict cautious rather than wrong.
7. **Power is limited.** A 15%/yr trend is detected (Survives or Fragile) only 23% of the time over 10 years and 31% over 25 years. *Survives* is rare even with a strong edge (23%), because it also requires a positive out-of-sample year, methods agreement and stable PBO.
8. **A decayed edge is often not detected.** When the trend disappears after 60% of the sample, 10% of projects still end *Survives* and 59% *Fragile*. One year of out-of-sample data cannot tell a decayed edge from a live one; a longer out-of-sample period or the lockbox can.
9. **PBO is not an edge test.** It stays at 49–63% even with a strong real edge, because every variant shares the edge. Purging and embargo change it little on these daily, weakly dependent returns.
10. **A stable plateau is necessary, not sufficient.** It appears in 2–7% of no-edge searches.
12. **Costs and capacity (v4.1).** A strong edge keeps 89% power at 0 bps and 85% at 30 bps. Under the dynamic execution model with $1bn of capital on $200m of daily volume, the participation limit stops the variants from reaching their targets: they become nearly identical (N_eff 1.3–2.0, PBO ≥ 50% in only 33% of runs) and power falls to 73%, with 3% judged *Most likely luck*. The capacity analysis is what reveals this; the in-sample Sharpe alone does not.
11. The programmatic rows (correlation, tails, skew) have a short out-of-sample period that fails the minimum-length check, so their verdicts are capped at *Not proven*. Read their test columns.

## Scenarios

| ID | Edge | Description |
|---|---|---|
| null, small, massive, short_null | none | 71 / 6 / 324 variants; 10 or 3 years |
| weak, moderate, strong | 15 / 25 / 35%/yr | hidden regime-switching trend |
| short_edge, long_weak | 35% / 15% | 3 and 25 years |
| corr_high, corr_mid, corr_low | none | 10 clusters × 10 at ρ 0.95; 10 × 5 at ρ 0.5; 50 independent |
| heavy, posskew, negskew | none | Student-t(3), lottery-like, short-volatility-like returns |
| families | none | all six single-asset strategy families pooled |
| costs_high, costs_low | 35% | 30 bps and 0 bps per unit of turnover |
| exec_capacity | 35% | dynamic execution model: $1bn capital, $200m ADV, k = 0.1, 10% participation, 100 bps financing, 50 bps borrow |
| regime_edge | decayed | trend only in the first 60% of the sample |
