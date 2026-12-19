# Overfit Lab

**Overfit Lab is a quantitative research due-diligence platform designed to determine whether a backtest result deserves to be trusted.**

[![tests](https://github.com/Jaskaraniit/overfit-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/Jaskaraniit/overfit-lab/actions/workflows/tests.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-open-1f4f9c)](https://jaskaraniit.github.io/overfit-lab/)
![Version](https://img.shields.io/badge/version-4.1.0-555)
![Dependencies](https://img.shields.io/badge/runtime%20dependencies-none-2ea44f)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

### [▶ Open the live demo](https://jaskaraniit.github.io/overfit-lab/)

The app runs entirely in your browser: nothing to install, and no data leaves your machine.

![Overfit Lab dashboard (Research Dark theme)](screenshots/dashboard-dark.png)

> ## Did I discover an edge, or did my research process manufacture one?

```
Search → Selection Bias → Statistical Correction → Robustness → Execution Reality → Red Team → Lockbox → Out-of-Sample → Audit
```

> **Corrections can only account for research that can be reconstructed or credibly disclosed.**

---

## Why this exists

Try enough strategies and one of them will look brilliant on pure noise.

A Sharpe ratio estimated from *T* years has a standard error of about 1/√T. Try 71 moving-average crossovers on a market with **no edge**, keep the best, and an ordinary significance test calls it significant **37% of the time**. Over heavy-tailed returns the figure is **97%**. The winner's statistics are real; the edge usually is not. What produced them is the search.

Correcting for this is hard, because the size of the search is rarely known. Correlated variants are not independent trials, and researchers switch metrics, families, cost assumptions and test periods after seeing results. Each such choice is a hidden test. On top of that, every correction relies on assumptions that can fail.

Overfit Lab treats the **whole research process** as the object of study:

- how much was searched, including the choices that were never written down;
- how the winner was selected;
- whether the result survives selection-aware tests, purged cross-validation, perturbation, costs, regimes and twenty deliberate attacks;
- whether held-out data was respected;
- whether the plan was fixed before the results were seen;
- whether anyone could reproduce it.

It answers three questions on one screen: **What did I find? How much did I search? How much should I trust it?**

It is comfortable saying **"I don't know"**. Every conclusion is one of three states: **evidence of skill**, **insufficient evidence**, or **evidence against**. There is no AI chatbot, no black-box scoring and no fabricated precision: every number comes from a documented procedure.

---

## Features

### Evidence: is the winner better than luck?
- **Deflated Sharpe ratio** with the exact expected-maximum integral, plus a **DSR audit** against the paper's approximation for N = 5…1,000.
- **Effective number of trials** (aggressive / central / conservative / bootstrap-implied) with a **sensitivity curve** and the break-even N.
- **White's Reality Check, Hansen's SPA, a bootstrap max-Sharpe haircut and the Romano–Wolf step-down bootstrap** on shared stationary-bootstrap draws. When they disagree, the app shows **METHODS DISAGREE** and becomes more cautious.
- **PBO under four CSCV designs**: standard, purged, embargoed, and purged + embargoed, with **configurable purge and embargo** and an exact leakage test. *"Validation methodology changes the conclusion"* when it does.
- **"Could I have found this by chance?"**: an exact replay of your research process on no-edge markets, and **10,000 alternate universes** in a cancellable worker (P50 / P90 / P95 / P99, percentile, empirical p, expected maximum).
- **Parameter landscape**: heat map, contours, 3-D surface and slices, with zoom and pan, plateau and unstable-region detection, and a documented **Parameter Stability Score**.

### Robustness: does it survive contact with reality?
- **Attack this research**: one button runs **20 red-team attacks**, each with its method and pass / warn / fail rule.
- **Strategy library** of eight modular families: MA trend, time-series momentum, mean reversion, volatility timing, **Donchian breakout**, **volatility-scaled momentum**, **cross-sectional momentum / relative strength**, and an **external-signal** family for your own fundamental data (*fundamental strategies require external fundamental data*; nothing is faked or imputed). Family comparison with **family-level multiple testing**.
- **Portfolio-level overfitting**: correlation matrix, clusters, diversification, and the best of 2^K − 1 combinations deflated for the search.
- **Execution reality**: commission, fees, half-spread, slippage, square-root market impact, financing, borrow, cash interest, borrow availability and a participation cap with partial fills. Costs decomposed in a Sharpe waterfall, and an **evidence level at every cost** from 0 to 100 bps (STRONG / CONDITIONAL / WEAK / FAILS).
- **Capacity analysis**: the winner re-run from $100k to $10bn: net Sharpe, costs, impact, turnover, drawdown, participation and capped trades. Labelled a *model-based estimate*.
- **Regimes** (bull, bear, high/low volatility, crisis, recovery; all causal) and **rolling** Sharpe, volatility, drawdown, alpha, beta and hit rate.
- **Metric robustness** across Sharpe, Sortino, Calmar and CAGR, plus a **"How easy is it to fool yourself?"** simulator.

### Research integrity: can the process be trusted?
- **Pre-registration**: freeze the research protocol (ID + SHA-256). Later deviations are highlighted.
- **Research search ledger**: 14 kinds of choice, each OBSERVED, DECLARED or UNKNOWN, kept strictly apart. Declarations carry notes and time stamps and are labelled *user-declared, not independently verified*; they appear only as a sensitivity, never in the main corrections. Unknown search is shown as *possible*, with no invented probability.
- **Research lineage**: DATASET → PROTOCOL → SEARCH SPACE → VARIANTS → WINNER → SELECTION CORRECTION → ROBUSTNESS → RED TEAM → LOCKBOX → OOS → VERDICT, each stage clickable with inputs, outputs, configuration and a chained SHA-256; replay checks every hash.
- **Portable research archive**: one ZIP with protocol, record, search ledger, dataset manifest, results, audit, calibration, report and hashes. Import it, or run `node scripts/verify-archive.js`, to get **INTEGRITY: VERIFIED / FAILED** with exactly what changed, including a re-run of the results.
- **Strict lockbox**: the preview never shows performance; every opening is confirmed, hashed and logged; reuse and post-lockbox research are flagged.
- **Research replay**: a hash-stamped chronological audit trail you can step through.
- **Data provenance**: can another researcher reproduce this exact dataset?
- **Auditor mode**: nine process checks give PASS, CONDITIONAL or FAIL, plus exact re-run verification and **tamper detection** for exported records.
- **Evidence matrix**: nine categories rated STRONG / MODERATE / WEAK / UNKNOWN by documented rules, next to six **diagnostic scores** (*not a probability and not a statistical quantity*) and a **research credibility map**.
- **Verdict confidence** (HIGH / MODERATE / LOW) that drops, with reasons, when methods disagree or the conclusion depends on a modelling choice.
- **"What would strengthen this research?"**: a numbered, prioritised list computed from the actual weaknesses.
- **Model risk**: eight assumptions rated for the current experiment.

### Interface
- A theme system: **Research Light, Research Dark and Graphite** (high contrast). Themes switch instantly and are remembered.
- A **live research execution screen**: real stage progress, elapsed time, cancellation, and live charts from intermediate results. Computation runs in Web Workers, so the interface never freezes.
- A clickable ten-stage research pipeline, a **Ctrl/⌘ + K command palette**, chart export to PNG, keyboard navigation, reduced motion, and layouts from 320 px to desktop.
- A 29-section **HTML audit report**, a JSON record with an integrity hash, and the research archive.

---

## Screenshots

| Research execution (live) | Multiple testing |
|---|---|
| ![Run screen](screenshots/run-screen.png) | ![Multiple testing](screenshots/multiple-testing.png) |
| **Attack this research** | **PBO under four designs** |
| ![Red team](screenshots/red-team.png) | ![PBO](screenshots/pbo.png) |
| **Parameter landscape (3-D)** | **Strategy families** |
| ![Landscape](screenshots/landscape-3d.png) | ![Families](screenshots/families.png) |
| **Research Light: pure noise, "Evidence against"** | **Auditor mode (Graphite)** |
| ![Light theme](screenshots/dashboard-light.png) | ![Auditor](screenshots/auditor-graphite.png) |
| **Research lineage (v4.1)** | **Search ledger (v4.1)** |
| ![Research lineage](screenshots/lineage.png) | ![Search ledger](screenshots/search-ledger.png) |
| **Execution & capacity (v4.1)** | **Archive verification (v4.1)** |
| ![Execution and capacity](screenshots/execution-capacity.png) | ![Archive](screenshots/archive-verify.png) |
| **Evidence matrix (v4.1)** | **Mobile** |
| ![Evidence matrix](screenshots/evidence-matrix.png) | <img src="screenshots/mobile.png" width="300" alt="Mobile"> |

More: [model risk](screenshots/model-risk.png) · [degrees of freedom](screenshots/degrees-of-freedom.png) · [portfolio](screenshots/portfolio.png) · [regimes](screenshots/regimes.png) · [costs](screenshots/costs.png) · [chance](screenshots/chance.png) · [replay](screenshots/replay.png) · [contours](screenshots/landscape.png) · [Graphite dashboard](screenshots/dashboard-graphite.png)

---

## Architecture

![Research pipeline](docs/diagrams/pipeline.svg)

The app is static HTML, CSS and JavaScript with **no build step, no server and no runtime dependencies**. The statistical core consists of pure UMD modules that run unchanged in the page, in a Web Worker and in Node. Data flows one way, and nothing after the in-sample period can feed back into selection; this is tested by scrambling every later row.

Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), with a [module diagram](docs/diagrams/architecture.svg).

---

## Statistical methodology

| Method | What it answers | Reference |
|---|---|---|
| **Deflated Sharpe ratio** | Is the winner better than the best of N skill-less variants? PSR against SR₀ = √V·E[max of N], with the exact integral; the paper's closed form is shown alongside | Bailey & López de Prado (2014) |
| **Expected maximum** | Exact ∫x·N·φ(x)·Φ(x)^(N−1)dx (Simpson); matches closed forms for N = 2, 3 and Monte Carlo | — |
| **Effective trials** | How many independent bets were made? Participation ratio, effective rank, n90, clusters at ρ 0.5, bootstrap-implied. *An estimate, not an observable fact.* | Roy & Vetterli (2007) |
| **PBO / CSCV** | Does in-sample selection carry information out of sample? *Measures instability from selection; not a test of an economic edge.* | Bailey et al. (2017) |
| **Purged / embargoed PBO** | Does PBO survive the removal of leakage between adjacent blocks? Four designs; flags a change of conclusion | López de Prado (2018) |
| **Reality Check** | Does any variant beat cash, accounting for the search? | White (2000) |
| **SPA** | The same, studentised and less sensitive to poor variants (consistent p) | Hansen (2005) |
| **Bootstrap haircut** | The family-wise p-value and haircut Sharpe of the winner (stationary bootstrap) | Politis & Romano (1994) |
| **Step-down bootstrap** | Which variants are significant, controlling the family-wise error? | Romano & Wolf (2005) |
| **Newey–West** | Alpha against the market with HAC standard errors | Newey & West (1987) |
| **Parameter stability** | 100 × (½·neighbour ratio + ½·top-quartile share of neighbours); Moran's I for spatial structure | Moran (1950) |
| **Multiple-testing agreement** | DSR, RC, SPA and step-down compared; **METHODS DISAGREE** makes the verdict more cautious | Harvey & Liu (2015) |
| **Execution & capacity** | Do costs, impact, financing and size erase the edge? Square-root impact, participation cap, evidence level per cost | Almgren et al. (2005) |

**The verdict.** It follows named, documented rules in `verdict.js`, and every condition is shown with its value. The result maps to **three states**:

- **Evidence of skill**: the result *Survives*.
- **Insufficient evidence**: the result is *Some evidence, but fragile* or *Not proven*.
- **Evidence against**: the result is *Most likely luck*, or the unseen data is significantly negative.

Each verdict carries a **confidence** (HIGH / MODERATE / LOW, with reasons). It is about the verdict, not a probability that the strategy works.

**Scores.** The six credibility scores (0–100) are rule-based context for the verdict, never part of it: *Diagnostic score — not a probability and not a statistical quantity.* The nine-category **evidence matrix** shows where the evidence is strong, weak or simply missing.

Full formulas and assumptions are in [docs/METHODOLOGY.md](docs/METHODOLOGY.md).

---

## Research integrity

> **Statistical correction only accounts for research choices that have been disclosed.**

| Mechanism | What it does |
|---|---|
| **Pre-registration** | Freezes dataset, date range, universe, family, ranges, metric, costs, execution model, rebalancing, validation, purge/embargo, lockbox and evaluation criteria under a protocol ID and SHA-256. Deviations are highlighted; a late freeze is flagged |
| **Search ledger** | Fourteen kinds of research choice, OBSERVED / DECLARED / UNKNOWN, never mixed; experiments de-duplicated by ID; declared search shown only as a DSR sensitivity. Research Complexity Score = 100·(1 − e^(−bits/10)) split into observed, declared and unknown parts: *a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials* |
| **Research lineage** | Eleven stages from dataset to verdict with a chained SHA-256 and replay |
| **Research archive** | Portable ZIP; verification of files, schemas, IDs, protocol, record integrity, version and a re-run |
| **Lockbox** | No performance before opening; one confirmed, hashed, logged opening; repeated opening and post-lockbox research fail the check; lockbox rows can never influence selection (tested) |
| **Replay & audit trail** | Every operation is logged with timestamp, experiment ID, hash, configuration and result |
| **Provenance** | Dataset hash, range, observations, transformations, validation counts, software version: "can another researcher reproduce this exact dataset?" |
| **Auditor** | Nine process checks, PASS / CONDITIONAL / FAIL, each explained; exact re-run verification; integrity check of exported records |

See [RESEARCH-INTEGRITY](docs/RESEARCH-INTEGRITY.md), [SEARCH-LEDGER](docs/SEARCH-LEDGER.md), [RESEARCH-ARCHIVE](docs/RESEARCH-ARCHIVE.md), [LOCKBOX](docs/LOCKBOX.md) and [AUDITOR](docs/AUDITOR.md).

---

## Red-team system

**ATTACK THIS RESEARCH** runs 20 seeded attacks, and each one states its method and its pass, warning and fail conditions before showing the result:

- parameter perturbation;
- alternative selection metrics;
- alternative periods;
- higher costs and increased slippage;
- removing the best year and removing the worst market year;
- shuffled time order (the whole search, 40×);
- bootstrap variations;
- shorter and longer history;
- regimes;
- a larger search;
- the trial-count assumption;
- market exposure;
- periodic re-optimisation;
- an alternate universe;
- an alternate rebalance frequency;
- purged validation;
- a different portfolio weighting.

On pure noise the alternate-universe and larger-search attacks break the result. A real trend passes 19 of 20. See [docs/RED-TEAM.md](docs/RED-TEAM.md).

---

## Calibration

The whole pipeline was run on **150 simulated research projects per scenario** where the truth is known (300 bootstrap resamples, v4.1.0, methodology M4.1). Here is an excerpt; all 20 scenarios are in [docs/CALIBRATION.md](docs/CALIBRATION.md).

| Scenario | Naive PSR | DSR central | Step-down | Methods disagree | False Survives | False Fragile | Inconclusive | Power |
|---|---|---|---|---|---|---|---|---|
| No edge, 71 variants, 10 years | 37% | 3% | 5% | 1% | 1% | 4% | 45% | — |
| No edge, 324 variants | 45% | 1% | 2% | 1% | 0% | 2% | 43% | — |
| No edge, 6 families pooled (590 variants) | 85% | 1% | 4% | 5% | 0% | 5% | 69% | — |
| No edge, short-volatility returns | 93% | 0% | 2% | 17% | 0% | 0% | 100% | — |
| Weak edge, 15%/yr trend | 64% | 10% | 13% | 13% | — | — | 57% | 23% |
| Strong edge, 35%/yr trend | 99% | 84% | 82% | 8% | — | — | 10% | 90% |
| Strong edge at 0 bps / 30 bps costs | 99% / 96% | 85% / 79% | 85% / 77% | 6% / 11% | — | — | 11% / 14% | 89% / 85% |
| Strong edge, $1bn capital on $200m ADV (execution model) | 83% | 73% | 62% | 15% | — | — | 23% | 73% |
| Edge that disappears after 60% of the sample | 97% | 56% | 57% | 15% | 10% | 59% | 29% | — |

*Inconclusive* = Not proven ("I don't know"), never counted as an error.

What this shows, including where the method does badly:

- **The naive test is badly miscalibrated** under selection: 22–97% false positives. The selection-aware tests hold near 5% or below.
- **False "Survives" verdicts are 0–1%** under every no-edge scenario; false "Fragile" up to 8% with three years of data.
- **SPA over-rejects (17%) on short-volatility returns.** The methods then disagree and the verdict stays cautious.
- **Power is limited.** A 15%/yr edge is detected only 23–31% of the time. *Insufficient evidence* is the honest answer there.
- **Capacity matters.** At $1bn on $200m of daily volume the participation limit makes variants nearly identical and power falls from 90% to 73%; the capacity analysis shows why.
- **A decayed edge is often not caught.** 10% of decayed-edge projects still end *Survives*. A longer out-of-sample period or the lockbox is needed.
- **PBO stays near 49–63% even with a strong edge.** It measures selection instability, not the existence of an edge.

---

## Limitations

> **Corrections can only account for research that can be reconstructed or credibly disclosed.**

**Solved or substantially improved in v4.1**

- Search outside the tool can now be **declared** (with notes and time stamps) and is shown as a sensitivity, separately from observed search; re-runs never inflate the count.
- Costs are no longer a single number: a **dynamic execution model** with impact, financing, borrow and liquidity limits, an evidence level per cost, and a **capacity** curve.
- Results no longer have to be trusted from the author's browser: a **portable archive** that anyone can verify and re-run.
- The path from data to verdict is explicit: **research lineage** with a hash chain.
- Purge and embargo are configurable and checked for leakage over every split.
- Four similar strategy families became **eight**, including cross-sectional and external-signal strategies.

**Fundamentally unobservable** (no software can fix these)

- **Undisclosed research.** Search that was neither recorded nor declared cannot be counted. It is shown as *possible*, never as a number.
- **The true number of independent trials.** Effective trials are an estimate, bracketed, never observed.
- **Whether declarations are honest.** A declaration is the researcher's word.
- **The future.** No correction, calibration or lockbox can make live performance certain.
- **Hidden flaws in uploaded data** (survivorship, restatements, vendor look-ahead).

**Method limitations**

- DSR treats effective trials as independent normal bets; the Reality Check and SPA test mean returns against cash; SPA over-rejects under heavy negative skew.
- Purge and embargo lengths are judgement calls; PBO measures selection instability, not an economic edge.
- The execution and capacity model uses inputs, not measurements: square-root impact, constant liquidity, no leverage, no intraday execution. Capacity figures are model-based estimates.
- Fundamental strategies require external fundamental data, which the tool does not have and never fabricates.
- Regimes are simple causal rules; alternate universes use an equicorrelated parametric null.
- Scores, the complexity score, evidence-matrix levels and model-risk ratings are bookkeeping devices, not statistics.
- Power is limited at realistic sample sizes. The audit trail lives in browser storage (exportable).

Full list: [docs/LIMITATIONS.md](docs/LIMITATIONS.md) · [docs/MODEL-RISK.md](docs/MODEL-RISK.md).

---

## Reproducibility

```bash
git clone https://github.com/Jaskaraniit/overfit-lab.git
cd overfit-lab
python3 -m http.server 8766          # then open http://localhost:8766/index.html
```

Any static server works, and so does GitHub Pages. Web Workers need `http(s)://`, not `file://`. Without them the app falls back to running inline.

- **Experiment ID** = SHA-256(software version, methodology version, dataset hash, configuration).
- **Result digest**: re-running reproduces it exactly. Auditor → *Verify reproducibility* checks this in the app.
- **Record integrity hash**: embedded in the HTML report and checkable in Auditor mode.
- **Research archive**: verify anywhere, including a re-run of the results:

```bash
node scripts/verify-archive.js examples/example-archive.zip --rerun
```

Reproduce the bundled example from the command line:

```bash
node scripts/build-examples.js   # writes the example record, report and research archive
```

See [docs/REPRODUCIBILITY.md](docs/REPRODUCIBILITY.md).

---

## Project structure

```
index.html            application shell
ui/                   app.css (themes) · core.js (state, runner, run screen, palette) · views-*.js (24 sections) · boot.js
stats.js              PSR/DSR, E[max], bootstrap, RC, SPA, step-down, CSCV (+ purged/embargoed), eigen, SHA-256
engine.js             simulator, strategy library, external signals, execution model, capacity, sweeps, leakage checks, analysis, red team, families, portfolio
research.js           cost curve and evidence levels, landscape, regimes, rolling, walk-forward, Newey–West, alternate universes
protocol.js           pre-registration, comparison, search budget, record integrity
diligence.js          scores, search ledger, evidence matrix, lineage, model risk, provenance, "what would strengthen", auditor, pipeline
archive.js            portable research archive: ZIP, build, verify
verdict.js            verdict rules, the three epistemic states and confidence
data.js               CSV parsing and validation
report.js             experiment ID, digest, JSON record, HTML report
fool.js               "fool yourself" Monte Carlo
charts.js             canvas charts (hover, zoom, pan, PNG export)
content.js            methodology text and calibration table shown in the app
worker.js             background computation
tests/                unit · cross-check (Python) · browser (Playwright) · calibration
calibration/          measured calibration results
examples/             sample CSVs (prices, returns, simulated signals), an example record, report and archive
scripts/              build-examples.js · verify-archive.js
docs/                 methodology, statistics, architecture, calibration, integrity, protocol, search ledger, execution & capacity, PBO, archive, model risk, strategies, lockbox, auditor, red team, configuration, reproducibility, limitations, testing, diagrams
screenshots/          images used in this README
```

---

## Testing

| Suite | Count | Command |
|---|---|---|
| Unit, reference and property tests (node:test) | **175** | `npm test` |
| Independent cross-check against NumPy / SciPy / statsmodels / pandas | **38** quantities | `npm run crosscheck` |
| Browser suite (headless Chrome, Playwright) | **87** checks | `python3 -m http.server 8766 & npm run e2e` |
| Monte Carlo calibration | **20** scenarios × 150 projects | `npm run calibrate` |
| Archive verification with re-run | example archive | `node scripts/verify-archive.js examples/example-archive.zip --rerun` |

- **Properties tested:**
  - more search never improves the evidence;
  - identical variants are not independent;
  - shuffled time destroys a real edge;
  - the future never changes the past;
  - seeds reproduce digests;
  - the lockbox cannot influence the winner;
  - UI state cannot change results;
  - purged CSCV with zero purge equals standard CSCV;
  - the step-down bootstrap equals the single-step test for the winner;
  - no in-sample observation lies within purge/embargo of a test block (every split);
  - costs rise monotonically with spread, slippage, impact and turnover; fills never exceed the participation limit;
  - declarations never change the observed search, and the same experiment is never counted twice;
  - a modified, missing or re-hashed archive file is detected; lineage replays reproduce every hash;
  - no user-facing text claims proof, guarantees or a known number of trials.
- **Browser checks:**
  - themes, the palette, and the RUNNING / COMPLETED / CANCELLED / FAILED states;
  - responsiveness during runs, Auditor mode, lockbox discipline;
  - exports, archive export / verify / tamper / missing file, lineage replay;
  - no horizontal overflow from 320 px to 1024 px, and zero console errors.

CI runs the unit, cross-check and browser suites, and verifies the example archive, on every push. See [docs/TESTING.md](docs/TESTING.md).

---

## Documentation

[Methodology](docs/METHODOLOGY.md) · [Statistics](docs/STATISTICS.md) · [Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md) · [Search ledger](docs/SEARCH-LEDGER.md) · [Execution & capacity](docs/EXECUTION-AND-CAPACITY.md) · [PBO](docs/PBO.md) · [Research archive](docs/RESEARCH-ARCHIVE.md) · [Model risk](docs/MODEL-RISK.md) · [Strategies](docs/STRATEGIES.md) · [Limitations](docs/LIMITATIONS.md) · [Calibration](docs/CALIBRATION.md) · [Research integrity](docs/RESEARCH-INTEGRITY.md) · [Lockbox](docs/LOCKBOX.md) · [Auditor](docs/AUDITOR.md) · [Red team](docs/RED-TEAM.md) · [Configuration](docs/CONFIGURATION.md) · [Reproducibility](docs/REPRODUCIBILITY.md) · [Testing](docs/TESTING.md) · [Examples](examples/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## What changed in v4.1

v4.1 hardens research integrity without a redesign: a search ledger that separates observed, declared and unknown search; eight modular strategy families with honest data requirements; a dynamic execution model, capacity analysis and break-even evidence levels; a portable, verifiable research archive; research lineage with a hash chain; configurable purged/embargoed PBO; an evidence matrix, verdict confidence, model risk and "What would strengthen this research?". The fragile verdict was renamed *Some evidence, but fragile*. Details in the [CHANGELOG](CHANGELOG.md).

## What changed from v3

v4 brings a complete UI redesign with three themes and a live execution screen. It adds purged and embargoed PBO, the step-down bootstrap, a method-agreement check that makes the verdict more cautious, family- and portfolio-level multiple testing, an execution-cost model, 20 red-team attacks (up from 12), research degrees of freedom, provenance, replay, an auditor checklist, "what would convince me?", the credibility map, and three fundamental verdict states. Results differ from v3 where the methodology became stricter; every change is explained in the [CHANGELOG](CHANGELOG.md).

## Author

Built by **Jaskaran Singh**, an independent research project on backtest overfitting, selection bias and research integrity.

## License

MIT. See [LICENSE](LICENSE).

## References

Bailey & López de Prado (2012, 2014) · Bailey, Borwein, López de Prado & Zhu (2014, 2017) · White (2000) · Hansen (2005) · Romano & Wolf (2005) · Politis & Romano (1994) · Harvey & Liu (2015) · Harvey (2017) · Lo (2002) · Newey & West (1987) · Roy & Vetterli (2007) · Moran (1950) · Ang & Timmermann (2012) · Almgren et al. (2005) · Simmons, Nelson & Simonsohn (2011) · López de Prado (2018). Full citations are in the app's Methodology section.

---
*A research-validation tool, not investment advice. It never claims a strategy is proven or guaranteed.*
