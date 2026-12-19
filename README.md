# Overfit Lab

**Statistical due diligence for quantitative research.**

[![tests](https://github.com/Jaskaraniit/overfit-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/Jaskaraniit/overfit-lab/actions/workflows/tests.yml)
![JavaScript](https://img.shields.io/badge/JavaScript-no%20dependencies-f7df1e)
![Runs in browser](https://img.shields.io/badge/runs-in%20the%20browser-2ea44f)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
[![Live demo](https://img.shields.io/badge/live%20demo-open-8a2be2)](https://jaskaraniit.github.io/overfit-lab/)

> *Can I trust the entire research process that produced this backtest result?*

Search enough strategies and one of them will look brilliant on pure noise. Overfit Lab audits that search, not only the final number. It runs or ingests a strategy search, picks the winner the way researchers usually do, and charges the winner for everything that happened along the way. That covers how many variants were tried and how correlated they were, how much the winner depends on its exact parameters, whether it survives costs, regimes and red-team attacks, whether held-out data was respected, and whether the research plan was fixed before the results were seen.

It answers three questions on one screen: **What did I find? How much did I search? How much should I trust it?** It is willing to answer *"I don't know"*. Every conclusion is labelled as evidence of skill, insufficient evidence, or evidence against the claim.

Everything runs in the browser (Web Workers): no server, no build step, no runtime dependencies, no AI chatbot. Every number comes from a documented statistical procedure.

### [▶ Live demo: jaskaraniit.github.io/overfit-lab](https://jaskaraniit.github.io/overfit-lab/)

Open it in any browser. Nothing to install, and all calculations run on your machine.

![Dashboard](screenshots/dashboard.png)

## Quick start

```bash
git clone https://github.com/Jaskaraniit/overfit-lab.git
cd overfit-lab
python3 -m http.server 8765      # then open http://localhost:8765/index.html
```

Pick a preset in **Setup** (for example *Pure noise, wide search* or *Real trend edge*) and compare the verdicts.

## Screenshots

| Selection adjustment | Parameter landscape |
|---|---|
| ![Selection adjustment](screenshots/selection-adjustment.png) | ![Parameter landscape](screenshots/parameter-landscape.png) |
| **Attack this research (red team)** | **Lockbox** |
| ![Red team](screenshots/red-team.png) | ![Lockbox](screenshots/lockbox.png) |
| **Auditor mode** | **Mobile** |
| ![Audit](screenshots/audit.png) | <img src="screenshots/mobile.png" width="260" alt="Mobile"> |

---

## Why selection is dangerous

A Sharpe ratio estimated from *T* years has a standard error of about 1/√T. Try 100 parameter settings on a market with no edge, keep the best, and a naive t-test calls it significant most of the time. In this project's calibration the naive test found an "edge" in **40% of 71-variant searches with no edge at all**, and in **97% of searches over heavy-tailed returns**. Every correction for that rests on assumptions that can fail. The answer also depends on choices the researcher makes: how to count correlated variants, which metric to select on, and how often the held-out data was looked at. Overfit Lab shows the corrections side by side and makes every assumption visible.

> **Statistical correction only accounts for research choices that have been disclosed.** If you tried things outside this tool and do not declare them, every adjusted number here is too optimistic.

## Features

| Area | What you get |
|---|---|
| **Dashboard** | KPI strip (raw vs adjusted Sharpe, DSR, effective trials, OOS, PBO), research-health bars, epistemic label, and a clickable 7-stage pipeline: DATA → SEARCH → WINNER → SELECTION ADJUSTMENT → ROBUSTNESS → LOCKBOX → FINAL VERDICT. |
| **Sharpe decay waterfall** | Gross → after costs → after selection-bias correction → multiple-testing haircut → neighbouring parameters → out-of-sample → lockbox. Hover any step for its cause. |
| **Parameter landscape** | Heat map with contours, rotatable 3D surface, slices with 10/50/90th-percentile bands, any metric. A *Parameter Stability Score* (neighbourhood ratio, top share, prominence, Moran's I) classifies the winner as a stable plateau, moderate, narrow peak, unstable/random, or no positive region. |
| **Could I have found this by chance?** | (1) The full research process replayed on no-edge markets. (2) *Run 10,000 alternate universes*: a parametric null with configurable variants, length, correlation, tails and skew. It runs in a cancellable worker with progress and reports P50/P90/P95/P99, your percentile and a Wilson interval. |
| **Attack this research (red team)** | 12 attacks, each with a stated pass/warn/fail rule: parameter perturbation, alternative metrics, sub-periods, cost stress, 40 seeded time-shuffles, bootstrap variation, recent data only, regimes, a larger search, trial-count assumptions, market beta, re-optimisation. |
| **Regimes and rolling** | Causal regime labels (trailing trend, volatility vs past median, 20% drawdown crisis), per-regime Sharpe, rolling Sharpe/beta/drawdown on linked, zoomable charts, yearly walk-forward re-selection, Newey–West alpha t. |
| **Costs** | Sharpe and DSR across 0–50 bps with interpolated break-even costs. |
| **Metric robustness** | The winner, DSR, bootstrap p, PBO and OOS under Sharpe, Sortino, Calmar and CAGR, with an agreement measure (75% required, rationale documented). |
| **Effective-trials sensitivity** | DSR as a continuous function of N with the break-even N marked. *Effective trials is an estimate, not an observable fact.* |
| **Search budget** | Known (this tool), declared (your other attempts) and unknown search, with upper and lower bounds on the adjusted evidence. |
| **Pre-registration** | *Freeze research protocol* produces a protocol ID and SHA-256 hash of hypotheses and design. Later runs are compared field by field (deviations, plus a "late" flag when frozen after research began). |
| **Lockbox** | Preview shows only the lockbox's size, dates and data hash, never its performance. Opening it needs explicit confirmation. Each opening is logged with a hash. A second opening, or a search run after the lockbox was seen, is flagged as contamination, and the lockbox can never influence selection (tested). |
| **Auditor mode** | PASS / CONDITIONAL / FAIL on the research *process*: integrity, reproducibility (one-click exact re-run), disclosure, lockbox discipline. It can verify an exported JSON or HTML record against its integrity hash. |
| **Evidence scores** | Six 0–100 indices (selection, out-of-sample, robustness, integrity, reproducibility, disclosure). Each has a published rule and sits next to the categorical verdict, never in place of it. |
| **Fool yourself** | Monte Carlo of researchers, now with transaction costs, DSR, PBO and false-discovery rates. |
| **Replay, palette, report** | Step-by-step replay of the experiment; Ctrl/⌘+K command palette; a 22-section HTML report with embedded SVG charts and the JSON record, plus JSON and CSV exports. |

The UI is dark-first and styled as a research terminal, with IBM Plex type. It is responsive from 320 px to desktop with no horizontal scrolling. Every long-running task shows RUNNING / COMPLETED / FAILED / CANCELLED and can be cancelled.

## Methodology

All Sharpe ratios are per period internally and annualised by √(periods per year) for display. Kurtosis is raw (3 = normal).

### Core tests

All Sharpe ratios are per period internally and annualised by √(periods per year) for display. Kurtosis is raw (3 = normal).

**Probabilistic and deflated Sharpe ratio** (Bailey & López de Prado 2012, 2014).
`PSR(SR*) = Φ((SR − SR*)·√(T−1) / √(1 − γ₃SR + (γ₄−1)/4·SR²))`. The DSR sets SR* to the expected maximum of N independent N(0, V) Sharpe estimates. Two deliberate choices, both documented in the app:

1. **The exact expected maximum** `√V·∫x·N·φ(x)·Φ(x)^(N−1)dx` (Simpson rule) is used instead of the paper's extreme-value closed form. The closed form is still computed and reported, and the test suite reproduces the paper's worked example with it (DSR = 0.9004). For small N the closed form overstates the expected maximum and turns negative for N < 2, which matters once N is an *effective* count such as 2.4.
2. **V = max(cross-sectional variance of the variants' Sharpe ratios, 1/(T−1))**. Neighbouring parameter settings have nearly equal Sharpe ratios, so their spread understates the spread of independent bets. The second term is the sampling variance of a Sharpe estimate under the null.

**Effective number of trials.** All estimators come from the correlation matrix of in-sample variant returns. Variants that never trade are excluded and reported. Eigenvalues are computed with Householder tridiagonalisation and implicit QL.
- *Aggressive*: min(participation ratio (Σλ)²/Σλ², effective rank). Kindest to the researcher.
- *Central*: effective rank exp(−Σpᵢ ln pᵢ) (Roy & Vetterli 2007).
- *Conservative*: max(components explaining 90% of the variance, average-linkage clusters at ρ = 0.5, effective rank).
- *Bootstrap-implied*: the N whose exact expected maximum equals the bootstrap null mean of max(SR*ₖ − SRₖ).
- *Raw N* and *every search on this dataset* (from the ledger) as upper bounds.

**Bootstrap layer.** Politis–Romano stationary bootstrap (mean block T^(1/3)). Resampled means and Sharpe ratios are computed from circular prefix sums, so each resample costs (segments × N) rather than (T × N).
- *White's Reality Check*: `V = max √T d̄ₖ`, `V* = max √T (d̄*ₖ − d̄ₖ)`.
- *Hansen's SPA*: studentised, with recentring functions g_l, g_c and g_u (threshold −√(2 ln ln T)) giving lower, consistent and upper p-values.
- *Bootstrap haircut*: single-step max-T on Sharpe ratios. `p_adj = (1 + #{max(SR* − SR) ≥ SR_win})/(B+1)`, converted back to an equivalent single-test Sharpe. This is the resampling analogue of the Harvey–Liu haircut, and it keeps the correlation between variants.

**PBO / CSCV** (Bailey, Borwein, López de Prado & Zhu 2017). All C(S, S/2) splits of S contiguous blocks. Sortino, CAGR and Calmar use per-block sufficient statistics that compose exactly in time order, including drawdown across block boundaries.

**Research-process null.** The same family, grid, costs and selection rule are applied to M markets with no edge. For simulated data these come from the generator with its edge removed. For uploaded prices they are demeaned returns, block-bootstrapped jointly across assets.


### Research-quality analytics

* **Parameter Stability Score** = 100 × (½·clamp(median neighbour Sharpe / winner Sharpe, 0, 1) + ½·share of the grid within 50% of the winner). Moran's I is computed without the winner cell, so a single spike does not count as spatial structure. Calibration: a "stable plateau" appears in 2–7% of no-edge searches, so a plateau is **necessary, not sufficient**.
* **PBO** measures instability caused by selecting among variants. **PBO is not an independent test for the existence of an economic edge**: it stays near 50% even with a strong real edge, because every variant shares that edge.
* **Reality Check, SPA and the bootstrap haircut** are reported separately. When they disagree, the disagreement is shown, not averaged.
* **Evidence scores** use a log-evidence scale: 100 × min(1, −log₁₀ p / 3), so p = 5% → 43, 1% → 67, 0.1% → 100.
* **Verdict engine.** Survives / Real edge, but fragile / Not proven / Most likely luck. Thresholds are named constants (DSR 0.95, p 0.05, luck p 0.10, PBO 0.5, metric agreement 0.75). No threshold was tuned to make a strategy pass. Each condition is shown with its value.

## Architecture

```
index.html    layout and styles (dark-first, responsive, no framework)
app.js        UI: 18 views, routing, state, worker tasks + cancellation, ledger,
              protocols, lockbox flow, auditor mode, replay, command palette
charts.js     canvas charting: crosshair, brush-zoom, linked ranges, heat map +
              contours, rotatable surface, waterfall, histograms
content.js    methodology cards, verdict rules, calibration table shown in the app
stats.js      PSR/DSR, exact E[max], MinTRL, Lo, metrics, CSCV, eigenvalues (QL),
              effective trials, clustering, stationary bootstrap, RC, SPA, haircut, SHA-256
research.js   cost curve, landscape + stability score, regimes, rolling stats,
              walk-forward, Newey–West alpha, trial sensitivity, alternate universes
protocol.js   pre-registration, protocol comparison, search budget, evidence scores,
              audit verdict, record integrity hash
data.js       CSV parsing and data-safety validation
engine.js     simulators, strategy families, sweeps, IS/OOS/lockbox split, leakage
              checks, the analysis pipeline, red team, research-process null
verdict.js    transparent verdict and epistemic rules
fool.js       "How easy is it to fool yourself?" Monte Carlo
report.js     experiment IDs, digests, JSON records, 22-section HTML report
worker.js     analyze / null / fool / universes / redteam off the main thread
tests/        unit, property, reference, SciPy/statsmodels cross-check, browser, calibration
```

Every module except `app.js` and `charts.js` is a pure UMD module. Each one runs unchanged in the browser, in a Web Worker and in Node. Data flows one way: `config → data + sweep + split → in-sample statistics → bootstrap / CSCV / robustness / landscape → OOS → (lockbox, only if opened) → leakage checks → verdict → record`. Nothing after the in-sample block can feed back into selection. The tests check this by changing every post-sample row and re-running the selection.

## Example

Preset *Pure noise, wide search*: a simulated market with **no edge**, seed 39, 129 moving-average crossovers over 10 years.

| | Value |
|---|---|
| Winner | MA 27/50, in-sample Sharpe **0.86** (naive PSR 99.7%: "significant") |
| Effective trials (aggr. / central / cons. / implied) | 2.4 / 5.8 / 10.0 / 11.5 |
| DSR at those counts | 98.0% / 93.3% / 88.6% / 87.2% |
| Reality Check / SPA / bootstrap p | 0.076 / 0.052 / 0.068 (haircut Sharpe 0.47) |
| 10,000 alternate universes | winner at the 91st percentile, p = 0.089 (95% CI 0.084–0.095) |
| Landscape | moderate, stability score 81 |
| Out-of-sample Sharpe | **−1.69** |
| Verdict | **Not proven**, labelled *evidence against the claim* |

Contrast preset *Real trend edge* (seed 34, 35%/yr hidden trend): winner MA 5/40, Sharpe 1.64, stable plateau (score 80), DSR 1.000, SPA p < 0.002, OOS Sharpe 2.28, all 12 red-team attacks pass. The verdict is **Survives**, still provisional until the lockbox is opened.

## Validation

```bash
npm test                        # 106 unit, reference and property tests (node:test)
npm run crosscheck              # 30 quantities vs NumPy / SciPy / statsmodels / pandas
npm run serve & npm run e2e     # 66 headless-Chrome checks
npm run calibrate               # Monte Carlo calibration, 14 scenarios (~8 min)
```

* **Reference values.** The DSR worked example (0.9004) is reproduced. E[max] matches the closed forms for N = 2 and 3. SHA-256 matches the NIST vectors. Eigenvalues match NumPy to 9e-16. Newey–West alpha, rolling Sharpe/beta, Moran's I and Wilson intervals match statsmodels/pandas to ~1e-15.
* **Properties tested.** Searching more never improves the evidence. Identical variants are not independent trials. Shuffling time destroys a real edge. Future data never affects an earlier position or the selection. Seeds reproduce digests exactly. The lockbox cannot influence the winner. UI state (mode, view, theme) cannot change results. DSR behaves at its extremes (N = 1, huge N, T tiny, heavy tails). The verdict is monotone in its inputs.
* **Browser checks.** Every view and preset, uploads and invalid data, the lockbox flow and contamination, red team, alternate universes with cancellation, protocol freeze/compare, auditor verification, waterfall hover, the command palette, exact reproduction, the report, layouts at 320/375/390/430/768/1024 px with no horizontal scroll, and zero console errors.

### Calibration

200 simulated research projects per row, 300 bootstrap resamples (`calibration/results.md`). Cells show the share of projects in which each test called the winner significant at 95%. In no-edge rows every "significant" is a false positive (nominal 5%).

| Scenario | Naive PSR | DSR aggr. | DSR central | DSR cons. | RC | SPA | Boot | PBO≥50% | Plateau | Survives | Fragile | Not proven | Luck | Verdict error | N_eff aggr./central/cons./implied |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| No edge: 71 MA variants, 10 years | 40% | 8% | 3% | 2% | 6% | 5% | 5% | 54% | 5% | 1% | 5% | 48% | 47% | 6% | 3.0 / 6.8 / 11.0 / 8.9 |
| Weak edge: hidden trend 15%/yr | 66% | 26% | 10% | 6% | 14% | 22% | 12% | 52% | 16% | 4% | 18% | 57% | 21% | 21% | 2.9 / 6.4 / 10.0 / 8.3 |
| Moderate edge: hidden trend 25%/yr | 91% | 67% | 49% | 39% | 54% | 63% | 52% | 55% | 45% | 14% | 49% | 33% | 4% | 4% | 2.7 / 5.8 / 9.0 / 7.3 |
| Strong edge: hidden trend 35%/yr | 99% | 93% | 86% | 81% | 87% | 90% | 84% | 55% | 68% | 34% | 57% | 9% | 1% | 1% | 2.5 / 5.3 / 8.0 / 6.4 |
| Small search, no edge: 6 MA variants | 22% | 4% | 1% | 1% | 5% | 5% | 5% | 51% | 2% | 1% | 4% | 44% | 52% | 5% | 3.0 / 4.8 / 6.0 / 4.9 |
| Large search, no edge: 324 momentum variants | 45% | 11% | 2% | 1% | 3% | 3% | 3% | 51% | 7% | 0% | 4% | 42% | 55% | 4% | 3.8 / 11.6 / 27.0 / 17.3 |
| Short history (3 yrs), no edge | 36% | 10% | 2% | 1% | 4% | 8% | 3% | 48% | 5% | 0% | 8% | 41% | 51% | 8% | 3.0 / 6.5 / 10.0 / 9.2 |
| Short history (3 yrs), trend 35%/yr | 89% | 64% | 45% | 38% | 46% | 59% | 42% | 54% | 37% | 14% | 45% | 37% | 5% | 5% | 2.5 / 5.1 / 7.0 / 6.4 |
| Long history (25 yrs), trend 15%/yr | 75% | 40% | 19% | 9% | 28% | 32% | 25% | 56% | 20% | 5% | 27% | 55% | 13% | 13% | 2.9 / 6.5 / 11.0 / 8.2 |
| High correlation, no edge: 10 clusters × 10 (ρ 0.95) | 69% | 1% | 0% | 0% | 7% | 9% | 6% | 50% | — | 0% | 0% | 100% | 0% | 0% | 10.9 / 13.2 / 13.2 / 19.9 (truth 10) |
| Low correlation, no edge: 50 independent variants | 92% | 0% | 0% | 0% | 4% | 6% | 3% | 51% | — | 0% | 0% | 100% | 0% | 0% | 49.0 / 49.5 / 50.0 / 50.0 (truth 50) |
| Heavy tails, no edge: 50 Student-t(3) variants | 97% | 0% | 0% | 0% | 3% | 5% | 4% | 50% | — | 0% | 0% | 100% | 0% | 0% | 49.1 / 49.5 / 50.0 / 50.0 |
| Positive skew, no edge: 50 lottery-like variants | 96% | 0% | 0% | 0% | 8% | 3% | 7% | 49% | — | 0% | 0% | 100% | 0% | 0% | 49.0 / 49.5 / 50.0 / 34.4 |
| Negative skew, no edge: 50 short-vol-like variants | 94% | 1% | 1% | 1% | 4% | 18% | 3% | 53% | — | 0% | 0% | 100% | 0% | 0% | 49.1 / 49.5 / 50.0 / 50.0 |

Verdict error: in no-edge rows the share of Survives + Fragile verdicts (a claim of evidence that is false); in edge rows the share of Most likely luck verdicts (a real edge dismissed). Not proven is never counted as an error: it is the honest answer when power is low.

What this shows, including where the methods do badly:

* **The naive test is badly miscalibrated** under selection: 22–97% false positives.
* **DSR (central/conservative), the Reality Check and the bootstrap haircut hold their size** in every no-edge scenario. DSR is conservative with independent variants (0%), so it can miss weak edges.
* **The aggressive trial count is anti-conservative** (8–11%). It is shown as a bound and never used by the verdict.
* **SPA over-rejects (18%) on short-volatility-like returns**, so the verdict never relies on SPA alone.
* **False-evidence verdicts stay at 4–8% under the null.** Most no-edge searches end as *Not proven* or *Most likely luck*.
* **Power is limited.** A 25%/yr trend is detected about half the time; a 15%/yr trend rarely, even over 25 years. *Not proven* is the honest answer there, and it is never counted as an error.
* **Effective trials.** For 50 independent variants every estimator recovers ≈50. For 10 clusters of near-copies (truth 10) the estimates span 10.9–19.9, so the "true N" is genuinely ambiguous when correlation is below one.
* The programmatic rows have a short out-of-sample period that fails the minimum-track-record check, so their verdicts are capped at *Not proven*. Read their test columns.

## Reproducibility

* **Experiment ID** = `OL-` + 10 hex digits of SHA-256(software version, methodology version `M3.0`, dataset hash, normalised configuration).
* **Records** (`overfit-lab/experiment@3`) hold the dataset hash, configuration, seeds, methodology settings, protocol, declared search, every statistic, red-team results, scores, audit, verdict and an **integrity hash** over the canonical record. The HTML report embeds the record, and Auditor mode can verify it.
* **Result digest.** *Reproduce* re-runs a recorded configuration and confirms the digest matches exactly.

## Limitations

* The corrections only see disclosed search. Work done before uploading data is invisible unless declared.
* DSR treats effective trials as independent normal bets, and which count to use is a judgement. The app shows the whole sensitivity curve instead of choosing one silently.
* Reality Check and SPA test mean returns against cash, even when selection used Sortino, Calmar or CAGR.
* The bootstrap haircut is single-step (winner only), not step-down.
* CSCV uses contiguous blocks without purging or embargo.
* The portfolio model is simple: close-to-close execution, linear costs, no borrow, financing, slippage or capacity.
* Regime labels are simple, causal rules, not a fitted regime model. Alternate universes use a parametric equicorrelated null.
* The ledger, protocols and lockbox log live in this browser's storage. Clearing it erases the history the disclosure score relies on.

## Run it

```bash
python3 -m http.server 8765      # any static server; workers need http(s), not file://
# open http://localhost:8765/index.html
```

It also works on **GitHub Pages** (Settings → Pages → deploy from branch `main`, folder `/`), since it is a static site.

No install is needed. Node ≥ 18 runs the tests. The cross-check needs numpy, scipy, pandas and statsmodels, and the browser tests need Playwright with Chrome.

## Author

Built by **Jaskaran Singh** as an independent research project on backtest overfitting and selection bias.

## Contributing

1. **Keep the statistics in pure modules** (`stats.js`, `research.js`, `protocol.js`, `engine.js`). They must run in Node, a Worker and the browser with no dependencies.
2. **Every new statistic needs a reference test** (a published value, a closed form, or the Python cross-check) and, where it feeds a decision, a calibration row.
3. **Thresholds are named constants with a written rationale.** Do not change a threshold to make an example pass. Re-run `npm run calibrate` and report the change in error rates.
4. **No fabricated precision.** Show intervals where they exist, say "not applicable" where a test does not apply, and keep "I don't know" as an allowed answer.
5. Run `npm test`, `npm run crosscheck` and `npm run e2e` before opening a pull request. Bump `METHODOLOGY` in `engine.js` whenever results can change.

## Roadmap

* Purged and embargoed CSCV; a step-down Romano–Wolf (StepM) procedure.
* Benchmarks other than cash for the Reality Check and SPA.
* ONC clustering as a further effective-trials estimator.
* A Python package exposing the same engine for notebooks.

## License

MIT. See [LICENSE](LICENSE).

## References

Bailey & López de Prado (2012, 2014) · Bailey, Borwein, López de Prado & Zhu (2014, 2017) · White (2000) · Hansen (2005) · Harvey & Liu (2015) · Harvey (2017) · Romano & Wolf (2005) · Politis & Romano (1994) · Lo (2002) · Newey & West (1987) · Roy & Vetterli (2007) · Moran (1950) · Ang & Timmermann (2012) · López de Prado (2018). Full citations are in the app's Methodology view.

---
Research-validation tool. Not investment advice. It never claims a strategy is proven or guaranteed.
