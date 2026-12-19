# Statistical methodology

Overfit Lab v4.1 · methodology version **M4.1**. Every number shown in the app comes from one of the procedures below. Thresholds are named constants (`verdict.js`, `research.js`, `diligence.js`); nothing is tuned to make a strategy pass.

All Sharpe ratios are computed per period and annualised by √(periods per year) for display. Kurtosis is raw (3 = normal). Returns are simple returns net of costs unless stated otherwise.

![How evidence is aggregated](diagrams/methodology.svg)

---

## 1. The problem

A Sharpe ratio estimated from *T* periods has a standard error of roughly 1/√T. If you try *N* variants on data with no edge and keep the best, its expected Sharpe is the expected maximum of *N* noisy estimates, which is well above zero. A naive significance test ignores the search and calls that best variant significant most of the time. In the calibration, the naive test finds an "edge" in **37% of 71-variant searches on pure noise**, and in 93–97% of searches over heavy-tailed or skewed returns (see [CALIBRATION.md](CALIBRATION.md)).

Every method below charges the winner for the search in a different way, under different assumptions. Overfit Lab shows them side by side and states the assumptions.

## 2. Probabilistic and deflated Sharpe ratio

**PSR** (Bailey & López de Prado, 2012): the probability that the true Sharpe exceeds a benchmark SR\*, accounting for sample length, skew γ₃ and kurtosis γ₄:

```
PSR(SR*) = Φ( (SR − SR*) · √(T − 1) / √(1 − γ₃·SR + (γ₄ − 1)/4 · SR²) )
```

**DSR** (Bailey & López de Prado, 2014) raises the benchmark to SR₀, the expected maximum Sharpe of *N* skill-less trials:

```
SR₀ = √V · E[max of N i.i.d. N(0, 1)]
V   = max( cross-sectional variance of the variants' Sharpe ratios , 1/(T − 1) )
DSR = PSR(SR₀)
```

### Expected maximum: exact integral vs. paper approximation (DSR audit)

- **Production (exact):** `E[max] = ∫ x · N · φ(x) · Φ(x)^(N−1) dx`, computed by Simpson's rule on 4,000 intervals. It matches the closed forms for N = 2 (1/√π) and N = 3 (3/(2√π)) and Monte Carlo.
- **Reference (paper):** `(1 − γ)·Φ⁻¹(1 − 1/N) + γ·Φ⁻¹(1 − 1/(N·e))`, with γ the Euler–Mascheroni constant. This is an asymptotic approximation that overstates the benchmark for small *N*.

The app's **Multiple testing → DSR audit** table shows both at N = 5, 10, 25, 50, 100, 500 and 1,000, with their difference. Every decision uses the exact value. The formula is never switched silently. The paper's worked example (DSR 0.9004) is reproduced in the unit tests.

## 3. Effective number of trials

Correlated variants are not independent bets, so *N* has to be estimated. **This is an estimate, not an observable fact.** From the in-sample correlation matrix (eigenvalues by Householder + QL):

| Estimator | Definition |
|---|---|
| Participation ratio | (Σλ)² / Σλ² |
| Effective rank | exp(entropy of λ/Σλ) (Roy & Vetterli, 2007) |
| n90 | eigenvalues needed for 90% of the variance |
| Clusters | average-linkage clusters at ρ = 0.5 |
| Bootstrap-implied | N whose exact E[max] equals the bootstrap null mean of max(SR\* − SR) |

These are combined as **aggressive** = min(participation ratio, effective rank), **central** = effective rank, and **conservative** = max(n90, clusters, effective rank). The verdict requires the DSR to be significant at both the central and the conservative count. **Effective-trial sensitivity** draws DSR as a function of N on a log scale and marks the **break-even N**, the largest search under which the winner would still be significant.

## 4. Bootstrap tests

All bootstrap tests share one set of **stationary-bootstrap** resamples (Politis & Romano, 1994): mean block length ⌈T^⅓⌉ by default, *B* resamples (default 500), fixed seed. Means and variances are computed from circular prefix sums, so the cost is O(B·N·segments).

- **White's Reality Check** (2000): H₀ says no variant has a positive mean return over cash. The p-value is the share of resamples whose centred maximum statistic √T·max(d̄\* − d̄) reaches the observed √T·max(d̄).
- **Hansen's SPA** (2005): the studentised version with the recentring function g(·). Three p-values are reported (lower, consistent, upper), and the consistent one is used for decisions. *Known weakness: it over-rejects on short-volatility-like negative skew (17% in calibration).*
- **Bootstrap max-Sharpe haircut** (single-step): the family-wise p-value of the winner from the distribution of max_k(SR\*_k − SR_k). The **haircut Sharpe** is the single-test Sharpe with the same p-value. It is an evidence level, not an expected return.
- **Step-down bootstrap (Romano–Wolf StepM, new in v4)**: variants are ordered by observed Sharpe. The adjusted p of the k-th is the monotone maximum, over j ≤ k, of `(#{b: max_{i ≥ j}(SR*_b,i − SR_i) ≥ SR_(j)} + 1)/(B + 1)`. It controls the family-wise error rate, can declare several variants significant, and equals the single-step p for the winner. It is checked bit for bit against an independent NumPy implementation.
- **BHY and Bonferroni** haircuts (Harvey & Liu, 2015) treat the central N as independent tests. They are shown for comparison only.

### Multiple-testing agreement (v4)

There are four decisions at 5%: DSR (central N), Reality Check, SPA and step-down. Every one significant gives *all significant*; none gives *none significant*. Anything else gives **METHODS DISAGREE**: the app shows a banner, the verdict cannot be *Survives*, and the epistemic state is at best *Insufficient evidence*. Methods are never averaged into a false consensus.

## 5. Probability of backtest overfitting (PBO)

**CSCV** (Bailey, Borwein, López de Prado & Zhu, 2017) proceeds as follows:

1. Cut the in-sample period into S contiguous blocks (default 14).
2. For every split into S/2 "train" and S/2 "test" blocks (3,432 splits at S = 14), pick the best variant on train and compute its rank on test.
3. Record λ = logit(rank / (N + 1)).
4. PBO is the share of splits with λ ≤ 0, that is, where the winner lands at or below the median variant out of sample.

The selection metric (Sharpe, Sortino, Calmar or CAGR) is the one used for the search, and block statistics compose exactly.

> **PBO measures selection instability under the chosen validation procedure. It does not directly prove whether an economic edge exists.**

A strong common edge keeps PBO near 50%, because every variant earns. Calibration shows 57% with a real 35%/yr trend.

### Purged and embargoed CSCV (v4)

Serially dependent returns leak information from a test block into adjacent train blocks. For each train block b:

- **purge**: drop the last `purge` observations if block b+1 is a test block, and the first `purge` if block b−1 is a test block;
- **embargo**: drop a further `embargo` observations at the start of a train block that follows a test block.

Test blocks are never trimmed. The defaults are purge = ⌈T^⅓⌉ (the bootstrap block length) and embargo = ⌈1% of T⌉, López de Prado's rule of thumb. Four designs are reported: standard, purged, embargoed, and purged + embargoed. If the conclusion (PBO above or below 50%) differs between designs, the app says **"Validation methodology changes the conclusion."** and the verdict becomes more cautious. Since v4.1 purge and embargo are configurable in the PBO view and recorded in the configuration; `stats.cscvLayout` exposes the exact ranges each split uses, and a test checks every split for leakage. Details: [PBO.md](PBO.md). With purge = embargo = 0 the result equals standard CSCV exactly, and an independent NumPy implementation agrees on all four designs.

## 6. Minimum track record length and the Lo adjustment

MinTRL is the number of periods needed for PSR(SR\*) ≥ 95% at the observed Sharpe, skew and kurtosis. It is reported against 0 and against the luck benchmark SR₀. "What would strengthen this research?" uses it at the haircut Sharpe to state how much unseen data would be needed. The Lo (2002) annualisation for autocorrelated returns is reported for reference.

## 7. Robustness analytics

- **Parameter Stability Score** = 100 × (½·clamp(ratio, 0, 1) + ½·topShare). Here ratio = median of the winner's grid neighbours (radius 1) ÷ winner, and topShare = the share of those neighbours in the grid's top quartile. Moran's I (winner cell excluded) measures spatial structure. The classes are: no positive region · unstable/random (I < 0.2) · narrow peak (ratio < 0.5) · moderate (< 0.8) · stable plateau. A plateau appears in 2–7% of no-edge searches, so **a plateau is necessary, not sufficient**. The UI also marks the plateau region (cells ≥ 80% of the winner, connected to it) and unstable cells (more than 2.5× the grid's median neighbour difference). These are descriptive aids only.
- **Metric robustness**: winner and DSR under each selection metric. *Survives* needs 75% agreement (3 of 4), because CAGR rewards leverage and can disagree for reasons unrelated to skill.
- **Execution costs (v4.1)**: a linear cost, or a dynamic execution model: commission + fees + ½ spread + slippage per unit traded, square-root impact k·σ_{t−1}·√(capital·Δ/ADV)·Δ, financing on long exposure, borrow on short exposure, interest on idle cash, borrow availability and a participation cap with partial fills. The winner's costs are decomposed (explicit, slippage, impact, carry). A stress curve over 0–100 bps gives the break-even Sharpe, the cost at which DSR falls below 95%, and an **evidence level per cost** (STRONG DSR ≥ 95% · CONDITIONAL 80–95% · WEAK 50–80% with Sharpe > 0 · FAILS). **Capacity**: the winner re-run at capital $100k–$10bn (model-based estimate). Details: [EXECUTION-AND-CAPACITY.md](EXECUTION-AND-CAPACITY.md).
- **Regimes** (causal, computed from the equal-weight market with information up to t−1):
  - bull/bear: sign of the trailing 126-period return;
  - high/low volatility: 63-period volatility vs the median of all earlier values;
  - crisis: drawdown beyond 20%;
  - recovery: at least 10% below the peak with a positive trailing 63-period return.

  Per regime the app reports Sharpe, CAGR, drawdown, hit rate and turnover. A unit test proves that changing future data never changes past labels.
- **Rolling**: Sharpe, volatility, drawdown, alpha, beta and hit rate over a chosen window. Windows with negative rolling Sharpe are shaded.
- **Walk-forward**: yearly re-selection on an expanding window.
- **Newey–West alpha**: OLS on the equal-weight market with HAC standard errors (5 lags), checked against statsmodels.

## 8. Families and portfolios (v4)

- **Strategy families**: moving-average trend, time-series momentum, Bollinger mean reversion, volatility timing, Donchian breakout and volatility-scaled momentum (plus cross-sectional momentum with 3+ assets and an external-signal family when the user supplies signal data) are swept on the same data and warm-up ([STRATEGIES.md](STRATEGIES.md)). Each family winner is deflated by its own family's effective trials and by **all families pooled**, and a pooled bootstrap max-Sharpe p-value is given. When families differ genuinely in true Sharpe, the cross-sectional variance V makes the pooled DSR very strict; the null-variance version (V = 1/(T−1)) is shown beside it. *Fundamental strategies require external fundamental data*: the external-signal family uses only what the user uploads, date-aligned and lagged, and never imputed.
- **Portfolio-level overfitting**: the candidates are each family's winner plus the best variants of distinct correlation clusters (up to 8). The app reports:
  - the correlation matrix in cluster order;
  - the equal-weight portfolio, its diversification ratio and effect;
  - the best of all 2^K − 1 equal-weight combinations, deflated over the combinations (N_eff of the combination returns) and over combinations × the strategy search.

## 9. Null experiments

- **Research-process null**: the whole search is replayed M times on markets with no edge. For simulated data the same generator is used with trend 0. For uploaded prices, a stationary bootstrap (mean block 20) of each asset's demeaned returns is used, resampled jointly. Your winner's percentile and empirical p = (#{null ≥ yours} + 1)/(M + 1) come with a Wilson interval.
- **Alternate universes**: a parametric null of the best-of-N Sharpe with configurable N, T, equicorrelation ρ and distribution (normal fast mode; Student-t(4) or negative-skew paths). The default is 10,000 universes in a cancellable worker, and the app reports P50/P90/P95/P99 and the simulated vs exact expected maximum.

## 10. Verdict engine and the three states

Rules are applied in order (thresholds in `verdict.js`):

1. Any failed data or leakage check gives **Not proven**.
2. DSR (central) < 50% with SPA and bootstrap p > 0.10 gives **Most likely luck**.
3. Survives requires all of the following:
   - DSR ≥ 95% at the central and the conservative N;
   - SPA and bootstrap p ≤ 0.05;
   - PBO < 50% under every design, with the purged + embargoed PBO < 50%;
   - metric agreement ≥ 75%;
   - out-of-sample Sharpe > 0;
   - lockbox Sharpe > 0 if the lockbox is opened;
   - the multiple-testing methods agree.

   If all hold, the verdict is **Survives**. It is provisional while the lockbox is sealed.
4. Otherwise, any of DSR central ≥ 95%, SPA ≤ 0.05 or bootstrap ≤ 0.05 gives **Some evidence, but fragile**.
5. Else **Not proven**.

These map onto **three fundamental states**:

- **EVIDENCE OF SKILL**: Survives.
- **INSUFFICIENT EVIDENCE**: Fragile or Not proven. "I don't know" is a legitimate answer.
- **EVIDENCE AGAINST**: Most likely luck, or unseen-data PSR(0) < 5%. Evidence against a claim is not proof that no edge exists.

**Confidence (v4.1).** The verdict carries a qualitative confidence, HIGH, MODERATE or LOW, starting at HIGH and falling one level for each reason the conclusion depends on a modelling choice: the multiple-testing methods disagree; the PBO conclusion depends on the validation design; the DSR crosses 95% within the effective-trials bracket; counting the user-declared search would change the conclusion; significance is lost within twice the assumed cost; the lockbox is still sealed; neither significance nor evidence against. Each reason is shown. Confidence is about the verdict, **not a probability that the strategy works**.

## 10a. Evidence matrix (v4.1)

Nine categories, each STRONG / MODERATE / WEAK / UNKNOWN by a documented rule (`diligence.evidenceMatrix`):

| Category | STRONG | MODERATE | WEAK | UNKNOWN |
|---|---|---|---|---|
| Data integrity | score ≥ 90 | ≥ 60 | below | — |
| Selection robustness | score ≥ 70 | ≥ 50 | below | — |
| Out-of-sample evidence | unseen PSR(0) ≥ 95% | ≥ 80% | below | no unseen data |
| Parameter stability | stable plateau | moderate | narrow peak / unstable | no grid |
| Cost robustness | still STRONG at 2× cost (or +10 bps) | STRONG or CONDITIONAL at the assumed cost | below | net returns uploaded |
| Research disclosure | protocol frozen first, no deviations, nothing unknown | protocol, or ≤ 3 unknown | otherwise, or any deviation | — |
| Reproducibility | digest reproduced (and archive not failed) | — | mismatch or failed archive | not verified |
| Lockbox integrity | opened once after the research | — | reused or research after opening | sealed / none |
| Statistical agreement | all methods significant | methods disagree | none significant | — |

UNKNOWN means the evidence does not exist yet, not that it is bad.

## 11. Credibility scores (rule-based, 0–100)

> **Diagnostic score — not a probability and not a statistical quantity.**

The scores are context for the verdict, never part of it. Each comes with its components, and the dashboard explains why a score changed since the previous experiment.

| Score | Rule |
|---|---|
| Evidence of skill | 100 × min(1, −log₁₀ p / 3), with p = median of {1 − DSR, RC p, SPA p, step-down p}. 43 ≈ 5% significance, 67 ≈ 1%, 100 ≈ 0.1% |
| Selection robustness | mean of the available components: stability score, 100 × metric agreement, 100 × (1 − purged+embargoed PBO), red-team pass share |
| OOS evidence | the same log scale applied to 1 − PSR(0) on all unseen data |
| Data integrity | 100 − 40 per failed check − 10 per warned check − 5 per data warning |
| Research disclosure | 100 − 40 without a protocol (−20 if frozen late) − 15 per deviation − 30 × share of UNKNOWN degrees of freedom − 5 per extra configuration (max −30) |
| Reproducibility | 100 if an exact re-run reproduced the digest, 0 if not, 50 while unverified; −20 for an uploaded file not stored with the record |

## 12. Known limitations of the methods

- Every correction only sees disclosed search.
- DSR treats effective trials as independent normal bets.
- Reality Check and SPA test mean returns against cash even when the selection used another metric.
- Purge and embargo lengths are judgement calls.
- Regime labels are simple causal rules, not a fitted regime model.
- The degrees-of-freedom complexity and the credibility scores are bookkeeping indices, **not exact statistical quantities**.
- The execution and capacity model is a model with user inputs; capacity figures are model-based estimates.
- Declared search is the researcher's word; unknown search cannot be measured.

See [LIMITATIONS.md](LIMITATIONS.md) for the full list, and [MODEL-RISK.md](MODEL-RISK.md) for how each assumption is rated per experiment.
