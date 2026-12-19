# Statistics reference

Every statistic in Overfit Lab, where it is computed and what independently checks it. Definitions and reasoning are in [METHODOLOGY.md](METHODOLOGY.md).

| Statistic | Function | Independent check |
|---|---|---|
| Sharpe, Sortino, Calmar, CAGR, drawdown, moments | `stats.perfMetrics` | NumPy/SciPy moments |
| Probabilistic Sharpe ratio (PSR) | `stats.psr` | SciPy |
| Deflated Sharpe ratio (DSR) with exact E[max] | `stats.dsrExact`, `stats.expectedMaxSRExact` | SciPy integral; paper worked example 0.9004 |
| Paper E[max] approximation (audit) | `stats.expectedMaxSR` | SciPy |
| Minimum track record length | `stats.minTRL` | SciPy |
| Effective trials (aggressive / central / conservative / implied) | `stats.effectiveTrialsV2` | NumPy eigenvalues; calibration against known truth |
| Stationary bootstrap | `stats.bootstrapMoments` | determinism tests |
| White's Reality Check, Hansen's SPA | `stats.realityCheckSPA` | calibration size under the null |
| Single-step haircut | `stats.bootstrapHaircut` | equals step-down for the winner |
| Romano–Wolf step-down | `stats.stepdownBootstrap` | NumPy on identical draws (bit for bit) |
| Methods agreement | `stats.methodsAgreement` | unit tests |
| PBO (CSCV), any metric | `stats.cscvMetric` | NumPy |
| Purged / embargoed PBO, four designs | `stats.cscvPurged`, `stats.pboComparison`, `stats.cscvLayout` | NumPy (all four designs); leakage test over every split |
| Newey–West alpha | `research.nwAlpha` | statsmodels |
| Rolling Sharpe, beta, alpha, hit rate | `research.rolling` | pandas |
| Moran's I, landscape stability | `research.landscape` | NumPy |
| Causal regimes | `research.regimes` | Python re-implementation; future-invariance test |
| Wilson interval | `research.wilson` | statsmodels |
| Cost stress curve, break-even, evidence levels | `research.costCurve`, `research.evidenceLevel` | unit tests |
| Execution model and cost components | `engine.variantReturns`, `engine.executionDetail` | NumPy re-implementation (to 1e-12) |
| Capacity curve | `engine.capacityAnalysis` | unit tests (monotone impact, participation cap) |
| Breakout channels, cross-sectional ranks | `engine.FAMILIES` | pandas rolling windows; NumPy ranks |

Bookkeeping measures, **not statistics**: credibility scores, research complexity score, evidence-matrix levels, model-risk severities, verdict confidence. Each has a documented rule and is labelled as such in the app.
