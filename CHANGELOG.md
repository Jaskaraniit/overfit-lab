# Changelog

All notable changes. Results change only when the methodology version changes. Each methodology change is explained here.

## v4.0.0 — 2026-12-20 · methodology M4.0

**Overfit Lab v4: a quantitative research due-diligence platform.**

### Interface (complete redesign)
- New visual identity:
  - a **theme system** with Research Light, Research Dark and Graphite (high contrast), switched instantly and persisted, applied before first paint;
  - IBM Plex Sans, Serif and Mono typography; quiet, square surfaces; charts as the focus.
- New application shell:
  - header with the experiment ID, a status chip (READY / RUNNING / COMPLETED / FAILED / CANCELLED), cancel, the verdict pill, theme, Researcher/Auditor mode, command palette and settings;
  - a numbered section rail that becomes a drawer on mobile.
- **Research execution screen**:
  - stage list driven by the engine's real progress messages, with measured progress bars where the engine reports a fraction;
  - elapsed time and cancellation;
  - **live charts from real intermediate data** (variant Sharpe distribution, landscape, bootstrap null, CSCV logits, null and universe distributions);
  - computation runs in Web Workers, so the UI stays responsive.
- New dashboard:
  - a final-verdict hero answering *What did I find? / How much did I search? / How much should I trust it?*;
  - six score instruments with explained changes since the previous experiment;
  - the **Research credibility map**, the Sharpe decay waterfall and a clickable **ten-stage pipeline** (status, key statistic, warnings, evidence, failure conditions);
  - **"What would convince me?"**;
  - every variant's equity curve.
- Every section opens with a reading guide: *what am I looking at, why it matters, what to conclude, assumptions, what can invalidate it*.
- Charts: hover tooltips, brush zoom with linked ranges, heat-map wheel zoom and pan, double-click reset, **PNG export**, accessible labels.
- Accessibility: skip link, keyboard navigation, visible focus, reduced-motion setting, readable contrast in every theme.
- Responsive from 320 px to desktop with no horizontal overflow (tested). Tables scroll internally.

### Statistics and research engine
- **Purged and embargoed CSCV**: PBO under four designs (standard, purged, embargoed, both) with documented purge and embargo lengths. The app flags when the conclusion depends on the design.
- **Step-down bootstrap** (Romano–Wolf StepM) on the same bootstrap draws.
- **Multiple-testing agreement**: DSR, Reality Check, SPA and step-down are compared. **METHODS DISAGREE** is shown and makes the verdict more cautious.
- **DSR audit**: the exact E[max] integral and the paper's approximation side by side for N = 5…1,000.
- New **volatility-timing** strategy family and a pooled **all-families** search.
- **Strategy family comparison** with family-level multiple testing: own-family vs pooled DSR, and a pooled bootstrap.
- **Portfolio-level overfitting**: correlation matrix, clusters, diversification, and the best of 2^K − 1 combinations deflated for the combination and strategy search.
- **Execution-cost model**: commission, exchange fees, spread, slippage and square-root market impact. The stress curve runs from 0 to 100 bps with break-even and evidence-threshold points.
- Regimes add **recovery**, plus CAGR, drawdown, hit rate and turnover per regime (still causal). Rolling analysis adds **alpha and hit rate**.
- **Red team: 20 attacks** (v3 had 12). New attacks: increased slippage, remove best year, remove worst market year, alternate universe, alternate rebalance frequency, longer history, purged validation, different weighting. Each attack carries its method.
- Engine options: `rebalance` (every k periods) and `edgeFraction` (a decaying or regime-specific edge for testing).

### Research integrity
- **Research degrees of freedom**: 14 kinds of choice classified OBSERVED / DECLARED / UNKNOWN, with a transparent complexity range. Documented as not an exact statistical quantity.
- **Data provenance**: answers "can another researcher reproduce this exact dataset?".
- **Research replay**: a hash-stamped chronological event log with play and step controls.
- **Pre-registration**: freezes date range, universe, validation method, lockbox period and the researcher's own evaluation criteria (hashed).
- **Auditor mode**: a nine-check process checklist (PASS / CONDITIONAL / FAIL). Researcher-only sections are hidden.
- **Six credibility scores** with documented rules and components (evidence of skill, selection robustness, OOS evidence, data integrity, research disclosure, reproducibility).

### Methodology changes (M3.0 → M4.0) and why results differ
- **Verdict**: two new conditions for *Survives*: the multiple-testing methods must agree, and the purged + embargoed PBO must be below 50% without the conclusion changing between designs. A v3 *Survives* can become *Real edge, but fragile* under v4. This is intentional: disagreement is now treated as uncertainty, not averaged away.
- **Three fundamental states**: *Real edge, but fragile* now maps to **Insufficient evidence**. It was a separate "some evidence, not robust" state in v3.
- **Evidence-of-skill score**: the median p now includes the Reality Check and the step-down p (v3: DSR, SPA, single-step bootstrap).
- **Selection-robustness score**: now includes 1 − purged+embargoed PBO.
- **Disclosure score**: replaces the flat "no declaration −20" with −30 × the share of UNKNOWN degrees of freedom.
- **Waterfall**: cost steps split into explicit costs and slippage & impact; labels shortened.
- **Experiment IDs and digests change** because the software and methodology versions are part of them, and the digest now includes the PBO designs and the step-down p. Simulated datasets also get new keys (the version is part of the dataset key).
- **Record schema** `overfit-lab/experiment@4`: canonical hashing now skips keys whose value is undefined (as JSON does), so records verify after any JSON round trip. Records without undefined values hash exactly as before.
- **Protocol comparison**: fields absent from older protocols are reported as *not frozen*, not as deviations.

### Tests
- 106 → **134** unit, reference and property tests.
- 30 → **35** independent Python cross-checks, including PBO under four designs and the step-down bootstrap.
- A new **66-check browser suite** covering themes, the palette, RUNNING / CANCELLED / FAILED states, auditor mode, lockbox discipline, exports and tamper detection, and mobile layouts.
- Calibration expanded to **18 scenarios**, adding moderate correlation, multiple families, high costs and a regime-dependent edge. It now reports false Survives, false Fragile, power and the inconclusive rate.

### Documentation
- New `docs/` covering methodology, architecture, calibration, research integrity, lockbox, auditor, red team, configuration, reproducibility and testing.
- New diagrams, `examples/`, `CONTRIBUTING.md` and this changelog.

## v3.0.0 — 2026-12-19 · methodology M3.0
- Quant Research Intelligence platform:
  - dark research-terminal UI;
  - parameter landscape with a stability score;
  - 10,000 alternate universes;
  - 12-attack red team;
  - regimes and rolling analysis;
  - cost stress curve;
  - search budget and pre-registration;
  - auditor verdict;
  - research replay of one experiment;
  - command palette;
  - 22-section report.
- Verdict metric-agreement threshold lowered from 100% to 75% (CAGR can disagree for reasons unrelated to skill).

## v2.0.0 — 2026-12-19 · methodology M2.0
- Validation platform:
  - effective-trial estimators (aggressive, central, conservative);
  - Reality Check, SPA and bootstrap haircut;
  - research-process null;
  - forward testing with IS / OOS / lockbox and leakage checks;
  - multi-asset universes;
  - experiment ledger;
  - verdict engine;
  - calibration.

## v1.0.0 — 2026-12-19
- First release: a backtest-overfitting lab with deflated Sharpe, CSCV/PBO and the "fool yourself" simulator.
