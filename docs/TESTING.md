# Testing

```bash
npm test                         # unit, reference and property tests (node:test)
npm run crosscheck               # independent NumPy / SciPy / statsmodels / pandas re-implementations
python3 -m http.server 8766 &    # serve the app
npm run e2e                      # headless-Chrome browser suite (Playwright)
npm run calibrate                # Monte Carlo calibration (≈ 15 min on 2 cores, run in parallel parts)
```

## Unit, reference and property tests — 134 tests

| File | Focus |
|---|---|
| `tests/stats.test.js` | PSR, DSR (paper worked example 0.9004), exact E[max] (closed forms N = 2, 3; Monte Carlo), MinTRL, eigenvalues, effective trials, clustering, bootstrap, RC, SPA, haircut, SHA-256 (NIST vectors), CSCV |
| `tests/data.test.js` | CSV parsing and every validation error and warning |
| `tests/engine.test.js` | simulator, families, sweeps, splits, leakage checks, analysis pipeline, determinism |
| `tests/verdict_report_fool.test.js` | verdict rules and monotonicity, records, reports, "fool yourself" |
| `tests/v3.test.js` | landscape, regimes, rolling, walk-forward, Newey–West, sensitivity, lockbox isolation, contamination, UI-state independence, red team, protocol, budget, scores, audit, record integrity |
| `tests/v4.test.js` | purged/embargoed CSCV (equivalence to standard at zero purge, for every metric), PBO design comparison, step-down bootstrap (equals single-step for the winner, monotone, finds planted edges, rejects rarely under the null), methods agreement, the three epistemic states, volatility-timing causality, pooled families, rebalancing, decaying edge, cost model (square-root law), causal recovery regime, rolling alpha and hit rate, family comparison and portfolio analysis, v4 red-team attacks, scores and explained changes, degrees of freedom, "what would convince me", credibility quadrants, auditor checklist, provenance, record round trip, protocol criteria and v3 compatibility, gap-free report numbering, experiment-ID sensitivity |

**Properties covered:**

- increasing the search never improves the evidence;
- identical variants are not independent trials;
- shuffling time destroys a real edge;
- future data never changes a past position or label;
- seeds reproduce digests exactly;
- lockbox data cannot influence the winner;
- UI state cannot change results;
- degenerate cases (zero variance, tiny samples, identical variants) are handled.

## Independent cross-check — 35 quantities

`tests/crosscheck.py` re-implements the following in Python and compares them with the JavaScript output:

- PSR, DSR, exact and paper E[max], MinTRL, moments, eigenvalues and effective trials (NumPy/SciPy);
- Newey–West alpha, rolling Sharpe and beta, Moran's I and Wilson intervals (statsmodels/pandas);
- causal regime labels;
- **PBO under all four CSCV designs** and the **step-down bootstrap** on identical bootstrap draws.

Agreement is to machine precision.

## Browser suite — 66 checks

`tests/e2e.py` exercises the following in headless Chrome:

- the first run, the three dashboard questions, the six scores, the ten-stage pipeline, the credibility map, waterfall hover and chart zoom;
- every one of the 22 sections;
- theme switching and persistence, the command palette, settings and reduced motion;
- **RUNNING → COMPLETED**, **CANCELLED** and **FAILED** states, and responsiveness during a run;
- the red team (20 attacks), the null process, 10,000 universes, families, portfolio, and the landscape modes and zoom;
- protocol freeze, declarations, reproducibility, the auditor checklist;
- exports (HTML, JSON, PNG), record verification and tamper detection;
- the lockbox preview, confirmation, logging and contamination, and protocol deviations;
- research replay and Auditor mode;
- CSV upload and validation, digest determinism across themes and modes, the "fool yourself" sliders;
- keyboard navigation and accessible chart labels;
- no horizontal overflow at 320, 375, 390, 430, 768 and 1024 px;
- zero console errors.

## Continuous integration

`.github/workflows/tests.yml` runs the unit tests and the Python cross-check on every push and pull request.
