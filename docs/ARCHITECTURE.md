# Architecture

Overfit Lab is a static web application: HTML, CSS and plain JavaScript with no build step, no server and no runtime dependencies. The statistical core consists of pure UMD modules that run unchanged in the page, in a Web Worker and in Node (tests and calibration).

![Architecture](diagrams/architecture.svg)

## Research pipeline

![Research pipeline](diagrams/pipeline.svg)

Data flows one way:

```
config ─► data + validation (+ external signals) ─► sweep (variants × periods, execution model) ─► split IS | OOS | lockbox
       ─► in-sample statistics ─► effective trials ─► bootstrap (RC, SPA, haircut, step-down)
       ─► CSCV (4 designs, configurable purge/embargo) ─► metric robustness ─► OOS ─► (lockbox, only if opened)
       ─► landscape, costs (components, evidence levels), capacity, regimes, rolling, walk-forward
       ─► leakage checks ─► verdict (+ confidence) ─► record
       ─► search ledger · evidence matrix · lineage (hash chain) · model risk ─► report ─► research archive
```

The conceptual flow the README shows is: **Search → Selection Bias → Statistical Correction → Robustness → Execution Reality → Red Team → Lockbox → Out-of-Sample → Audit.**

Nothing after the in-sample block can feed back into selection. A test checks this by replacing every post-sample row with noise and re-running the selection; the winner must not move. Effective trials, the bootstrap and CSCV read only in-sample rows.

## Modules

| File | Responsibility |
|---|---|
| `stats.js` | PSR/DSR, exact and paper E[max], MinTRL, Lo, performance metrics, CSCV (fast Sharpe path, any-metric path, **purged/embargoed** path, four-design comparison), Householder+QL eigenvalues, effective trials, clustering, stationary bootstrap, Reality Check, SPA, single-step haircut, **step-down bootstrap**, **methods agreement**, SHA-256, seeded PRNG |
| `engine.js` | GARCH-t simulator (optional decaying edge), **modular strategy library** (8 families incl. breakout, vol-scaled and cross-sectional momentum, external signal; requirements checked, pooled "all"), external-signal alignment, sweeps with rebalancing, **dynamic execution model** (impact, financing, borrow, participation cap), cost decomposition, **capacity analysis**, IS/OOS/lockbox split, look-ahead and selection-leakage checks, `analyze`, **20-attack red team**, **family comparison**, **portfolio analysis**, research-process null |
| `research.js` | v4 static cost breakdown, cost stress curve with **break-even evidence levels**, landscape + stability score, regimes (incl. recovery), rolling statistics (incl. alpha, hit rate), walk-forward, Newey–West alpha, trial sensitivity, alternate universes |
| `protocol.js` | protocol spec, freeze (ID + SHA-256), verification, comparison, search budget, record hashing |
| `diligence.js` | six credibility scores and explained changes, **search ledger** (observed / declared / unknown) and degrees of freedom, provenance, **"what would strengthen this research?"**, credibility map, **evidence matrix**, **research lineage**, **model risk**, auditor checklist, ten-stage pipeline |
| `archive.js` | **portable research archive**: deterministic stored ZIP writer/reader (CRC-32), build, and verification (hashes, schemas, IDs, protocol, record integrity, version, re-run) |
| `verdict.js` | verdict rules, the three epistemic states and the verdict's confidence |
| `data.js` | CSV parsing and data-safety validation (errors and warnings) |
| `report.js` | experiment ID, result digest, JSON record (schema `overfit-lab/experiment@4`), 26-section HTML report with SVG charts |
| `fool.js` | "How easy is it to fool yourself?" Monte Carlo |
| `content.js` | methodology text, rules and the calibration table shown in the app |
| `charts.js` | canvas charts: line (crosshair, brush zoom, linked ranges), histogram, heat map (contours, wheel zoom, pan), 3-D surface, waterfall, scatter, bars, credibility map; PNG export |
| `worker.js` | runs `analyze`, `redteam`, `universes`, `null`, `families`, `portfolio` and `fool` off the main thread |
| `ui/core.js` | state and persistence, worker runner, **research execution screen**, themes and settings, routing, shared components, command palette |
| `ui/views-*.js` | the 24 sections (evidence, robustness, process; `views-v41.js`: research lineage, model risk, archive export and import) |
| `scripts/verify-archive.js` | command-line archive verification |
| `ui/boot.js` | start-up |
| `ui/app.css` | the visual system and the three themes |

## Background execution

`OL.runTask(task, config, onProgress)` starts a dedicated Web Worker per run:

- The worker posts `{type: 'progress', stage, f, data}` messages. `stage` is the engine's own stage name, `f` the measured fraction where the engine knows it, and `data` an optional **real** intermediate result: variant Sharpe ratios, the bootstrap null, CSCV logits, null winners so far, or universe maxima so far.
- The execution screen maps stage names to its list. It shows a measured progress bar only where the engine reports a fraction, and an indeterminate indicator otherwise. No progress is ever simulated.
- **Cancel** terminates the worker; partial results are discarded and the state becomes `CANCELLED`. An exception gives `FAILED` with the message.
- Where workers are unavailable (`file://`), the same functions run inline.

## Persistence (browser only)

| Key | Content |
|---|---|
| `overfitlab.ledger.v2` | experiment records and lockbox openings |
| `overfitlab.events.v4` | research replay event log |
| `overfitlab.protocols.v3` | frozen protocols |
| `overfitlab.declared.v3` | v4 search-declaration totals per dataset (migrated on read) |
| `overfitlab.declarations.v41` | v4.1 search declarations per dataset: dimension, extra alternatives, note, time |
| `overfitlab.cfg.v4`, `overfitlab.settings.v4`, `overfitlab.mode`, `overfitlab.fool.v4` | UI state (never affects results) |

The ledger can be exported to and imported from JSON (Experiments section). A single experiment, with its protocol, search ledger, audit and report, travels as a [research archive](RESEARCH-ARCHIVE.md).

## Themes

`ui/app.css` defines one token set (`--bg`, `--panel`, `--ink`, `--mute`, `--rule`, `--accent`, `--good`, `--bad`, `--warn`, …) for three themes: **Research Light**, **Research Dark** and **Graphite** (high contrast). Charts read the same tokens at draw time, so a theme switch redraws everything instantly. The theme is applied before first paint from `localStorage`.
