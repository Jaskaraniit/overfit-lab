# Testing

```bash
npm test                         # unit, reference and property tests (node:test)
npm run crosscheck               # independent NumPy / SciPy / statsmodels / pandas re-implementations
python3 -m http.server 8766 &    # serve the app
npm run e2e                      # headless-Chrome browser suite (Playwright)
npm run calibrate                # Monte Carlo calibration (≈ 15 min on 2 cores, run in parallel parts)
```

## Unit, reference and property tests — 174 tests

| File | Focus |
|---|---|
| `tests/stats.test.js` | PSR, DSR (paper worked example 0.9004), exact E[max] (closed forms N = 2, 3; Monte Carlo), MinTRL, eigenvalues, effective trials, clustering, bootstrap, RC, SPA, haircut, SHA-256 (NIST vectors), CSCV |
| `tests/data.test.js` | CSV parsing and every validation error and warning |
| `tests/engine.test.js` | simulator, families, sweeps, splits, leakage checks, analysis pipeline, determinism |
| `tests/verdict_report_fool.test.js` | verdict rules and monotonicity, records, reports, "fool yourself" |
| `tests/v3.test.js` | landscape, regimes, rolling, walk-forward, Newey–West, sensitivity, lockbox isolation, contamination, UI-state independence, red team, protocol, budget, scores, audit, record integrity |
| `tests/v4.test.js` | purged/embargoed CSCV (equivalence to standard at zero purge, for every metric), PBO design comparison, step-down bootstrap (equals single-step for the winner, monotone, finds planted edges, rejects rarely under the null), methods agreement, the three epistemic states, volatility-timing causality, pooled families, rebalancing, decaying edge, cost model (square-root law), causal recovery regime, rolling alpha and hit rate, family comparison and portfolio analysis, v4 red-team attacks, scores and explained changes, degrees of freedom, "what would convince me", credibility quadrants, auditor checklist, provenance, record round trip, protocol criteria and v3 compatibility, gap-free report numbering, experiment-ID sensitivity |
| `tests/v41.test.js` (41 tests) | **search ledger**: observed, declared, unknown, no double counting (duplicate IDs, v4 totals), deterministic export, migration · **strategy library**: determinism, requirements enforced (no faked fundamentals), causality by look-ahead scramble, cross-sectional ranks, external-signal alignment and lag (never imputed) · **execution model**: monotonicity in spread, slippage, impact and commission, turnover, financing/borrow/cash, borrow availability, participation cap and capped fills, exact cost decomposition · **capacity** curve · **break-even** evidence levels · **PBO**: purge/embargo layout over all 70 splits (no leakage), test side never trimmed, determinism, edge cases, configurable purge/embargo in the experiment ID · **lineage**: all eleven stages, hash chain, replay reproducibility, upstream propagation · evidence matrix · model risk · "what would strengthen this research" · verdict confidence · **archive**: ZIP round trip and determinism, CRC-32, verification with re-run, modified file, edited manifest, missing file, version mismatch, protocol / record / ID tampering, failed re-run · digest independent of the browser ledger · report sections · banned overclaiming phrases |

**Properties covered:**

- increasing the search never improves the evidence;
- identical variants are not independent trials;
- shuffling time destroys a real edge;
- future data never changes a past position or label;
- seeds reproduce digests exactly;
- lockbox data cannot influence the winner;
- UI state cannot change results;
- degenerate cases (zero variance, tiny samples, identical variants) are handled.

## Independent cross-check — 38 quantities

`tests/crosscheck.py` re-implements the following in Python and compares them with the JavaScript output:

- PSR, DSR, exact and paper E[max], MinTRL, moments, eigenvalues and effective trials (NumPy/SciPy);
- Newey–West alpha, rolling Sharpe and beta, Moran's I and Wilson intervals (statsmodels/pandas);
- causal regime labels;
- **PBO under all four CSCV designs** and the **step-down bootstrap** on identical bootstrap draws;
- (v4.1) the **dynamic execution model** (participation cap with partial fills, square-root impact, financing, borrow, cash) re-implemented in NumPy, the **Donchian breakout** channels from pandas rolling windows, and **cross-sectional momentum** ranks.

Agreement is to machine precision.

## Browser suite — 87 checks

`tests/e2e.py` exercises the following in headless Chrome:

- the first run, the three dashboard questions, the six scores, the ten-stage pipeline, the credibility map, waterfall hover and chart zoom;
- every one of the 24 sections;
- (v4.1) evidence matrix, score disclaimer and verdict confidence; search-ledger coverage, declarations with notes and the no-double-counting conversion; break-even evidence strip, capacity curves and the execution model; PBO warning and purge/embargo controls; research lineage (eleven stages, details, replay); model risk; archive export, verified import with re-run, tampered file and missing file; the strategy library in Setup; Auditor mode landing on the lineage;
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

`.github/workflows/tests.yml` runs three jobs on every push and pull request: unit tests plus a command-line verification (with re-run) of `examples/example-archive.zip`; the Python cross-check; and the browser suite in headless Chrome.
