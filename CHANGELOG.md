# Changelog

All notable changes. Results change only when the methodology version changes. Each methodology change is explained here.

## v4.1.0 site fixes — 2026-12-20 (no change to results)

- Scripts, styles and the worker now load with a version tag (`?v=4.1.1`), so a browser holding cached v4 files can no longer mix old and new code after an update.
- Dashboard: when the verdict rules say *Not proven* but the unseen data is significantly negative, the card now says so ("RULES: NOT PROVEN · UNSEEN DATA: AGAINST") instead of showing two conflicting labels; the verdict's confidence drops one level in that case, and the confidence pill is neutral rather than green.
- Execution & capacity: the evidence strip no longer overflows ("CONDITIONAL" shortened to "COND." with the full level on hover); the section badge shows the evidence level at the current cost instead of a misleading "0 bp".
- Research lineage: arrows stay attached to their stage when the chain wraps.
- Search ledger on phones: the long note column is hidden below 700 px.

## v4.1.0 — 2026-12-20 · methodology M4.1

**Research integrity hardening.** Nothing was redesigned; weaknesses were fixed, everything that worked was kept, and every change has tests and documentation.

### Added
- **Research search ledger** (Integrity → Search ledger): fourteen dimensions classified OBSERVED / DECLARED / OBSERVED + DECLARED / UNKNOWN; experiments de-duplicated by ID; declarations with dimension, extra alternatives, note and time stamp, labelled *User-declared, not independently verified*; coverage panel (observed / declared external / unknown "Possible", no probability); declared search shown only as a DSR sensitivity; deterministic `search-ledger.json` export; v4 totals migrated without double counting. [docs/SEARCH-LEDGER.md](docs/SEARCH-LEDGER.md)
- **Research Complexity Score** split into observed, declared and unknown bits, with the statement that it is a bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.
- **Strategy library**: Donchian breakout, volatility-scaled momentum, cross-sectional momentum / relative strength (3+ assets), and an external-signal family for user-supplied fundamental or other data (date-aligned, lagged, never imputed; hash folded into the dataset hash). Families declare requirements and are refused with a reason when unmet; `all` pools only available families. "Fundamental strategies require external fundamental data." [docs/STRATEGIES.md](docs/STRATEGIES.md)
- **Dynamic execution model**: commission, fees, half-spread, slippage, square-root impact on trailing volatility, financing on longs, borrow on shorts, interest on idle cash, borrow availability, participation cap with partial fills, position-limit diagnostic. Cost decomposition of the winner and a four-step cost waterfall. [docs/EXECUTION-AND-CAPACITY.md](docs/EXECUTION-AND-CAPACITY.md)
- **Capacity analysis**: the winner re-run at $100k–$10bn; net Sharpe, net return, costs, impact, turnover, drawdown, participation and capped trades; capital at which the Sharpe halves and reaches zero. Labelled a model-based estimate.
- **Break-even evidence levels** per cost (STRONG / CONDITIONAL / WEAK / FAILS) computed from the DSR at each level; cost grid extended with 40, 60 and 80 bps.
- **Portable research archive** (ZIP: protocol, experiment, search ledger, dataset manifest, results, audit, calibration, report, hashes) with in-app and command-line verification (`scripts/verify-archive.js`): missing and modified files, edited manifest, schemas, experiment IDs, protocol hash, record integrity, version compatibility, re-run of the results. **INTEGRITY: VERIFIED / FAILED** with what changed. [docs/RESEARCH-ARCHIVE.md](docs/RESEARCH-ARCHIVE.md)
- **Research lineage** (DATASET → … → FINAL VERDICT): eleven clickable stages with inputs, outputs, configuration, time stamp, calculation and a chained SHA-256; replay check. The landing view of Auditor mode.
- **Configurable purge and embargo** in the PBO view; `stats.cscvLayout`; the exact warnings "PBO measures selection instability under the chosen validation procedure…" and "Validation methodology changes the conclusion." [docs/PBO.md](docs/PBO.md)
- **Evidence matrix**: nine categories rated STRONG / MODERATE / WEAK / UNKNOWN by documented rules. Scores labelled "Diagnostic score — not a probability and not a statistical quantity."
- **Verdict confidence** (HIGH / MODERATE / LOW) lowered, with reasons, when methods disagree, the PBO design matters, the DSR crosses 95% within the trial bracket, declared search changes the conclusion, significance is lost within twice the cost, or the lockbox is sealed.
- **Model risk** view: eight assumptions rated for the current experiment, with "The framework evaluates research credibility. It cannot guarantee future profitability or eliminate model risk." [docs/MODEL-RISK.md](docs/MODEL-RISK.md)
- **"What would strengthen this research?"** (renamed from "What would convince me?"): numbered, prioritised, with new items for the execution model, capacity, declared search and archive verification.
- Report sections: evidence matrix, confidence, evidence by cost level, capacity, search coverage, model risk, research lineage.
- Docs: SEARCH-LEDGER, EXECUTION-AND-CAPACITY, RESEARCH-ARCHIVE, PBO, MODEL-RISK, STRATEGIES, STATISTICS, PROTOCOL, LIMITATIONS. Examples: `example-archive.zip`, `sample-signals.csv` (simulated, format only).
- Tests: `tests/v41.test.js` (41 tests), three new NumPy/pandas cross-checks, 21 new browser checks; calibration scenarios `costs_low` and `exec_capacity`; CI verifies the example archive.

### Changed
- Methodology **M4.1** (new experiment IDs and digests). With a linear cost and no execution model, every v4 statistic of an existing configuration is unchanged; the waterfall's cost steps and the cost grid are new.
- The result digest no longer includes the DSR at "every search on this dataset", which depended on the browser's ledger rather than the experiment (needed for archives to re-run anywhere).
- Verdict label **"Real edge, but fragile" → "Some evidence, but fragile"**: the old label claimed more than the evidence supports.
- PBO-dependence banner now reads "Validation methodology changes the conclusion."
- Degrees of freedom: observed and declared alternatives are added instead of taking the maximum, and declarations never change the observed count.
- Family comparison, portfolio analysis and the families null only use families whose requirements are met; "All families on noise" preset now has 590 variants across 6 families.
- Auditor mode lands on Research lineage.

### Fixed
- Engine sweeps in the null process, red team, families and portfolio now pass the periods-per-year and external signals consistently.
- Archive verification of a synthetic experiment would have failed in the browser because the digest depended on the local ledger (see Changed).
- The lineage's verdict stage read a non-existent field; it now records the epistemic state.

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
