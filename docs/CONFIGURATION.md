# Configuration

All settings are made in the app (**Lab → Setup**, **⚙ Settings**) or passed to `OFEngine.analyze(cfg)` in Node. Defaults are in brackets.

## Data sources

| `source` | Input | Notes |
|---|---|---|
| `synthetic` | none | GARCH(1,1) Student-t market with a hidden trend you control. The truth is known, so you can test the method. |
| `prices` | CSV: first column dates, one price column per asset | Strategies are generated on these prices; every analysis is available. |
| `variants` | CSV: optional date column, one **return** column per strategy variant | Analyses that need prices (look-ahead re-run, shuffles, regimes, rebalancing, families, portfolio) are marked not applicable. |
| `arrays` | `cfg.trials = [{label, ret: Float64Array}]` | Programmatic use (tests, calibration). |

CSV validation rejects empty files, duplicate or non-monotonic dates, future dates, missing or non-positive prices, impossible values and insufficient length. It warns about reversed order, gaps, extreme moves, stale prices, short samples, levels uploaded as returns and duplicate variants. Examples are in [`examples/`](../examples).

## Simulated market

| Field | Meaning |
|---|---|
| `seed` [39] | generator seed: the dataset identity |
| `years` [10], `oosYears` [1], `lockYears` [2] | in-sample, out-of-sample and lockbox lengths |
| `vol` [0.18] | annual volatility |
| `trend` [0] | hidden trend (annual), sign switching with regimes: **the edge** |
| `edgeFraction` [1] | the trend exists only in the first share of the sample (a decaying, regime-specific edge) |
| `regimeDays` [150] | mean regime length |
| `assets` [1], `assetCorr` [0.3] | multi-asset universe with a common factor |

## Search

| Field | Meaning |
|---|---|
| `family` [`macross`] | `macross` (moving-average crossover), `tsmom` (time-series momentum), `meanrev` (Bollinger mean reversion), `voltiming` (volatility timing), `breakout` (Donchian), `volscale` (volatility-scaled momentum), `xsmom` (cross-sectional momentum, 3+ assets), `factor` (external signal, needs `signalsCsv` and 3+ assets), `all` (every *available* family pooled). See [STRATEGIES.md](STRATEGIES.md) |
| `gridN` [12] | grid points per parameter |
| `metric` [`sharpe`] | selection metric: `sharpe`, `sortino`, `calmar`, `cagr` |
| `longShort` [true] | long/short or long/flat |
| `weighting` [`equal`] | `equal` or `invvol` (multi-asset) |
| `rebalance` [1] | rebalance every k periods (positions held in between) |
| `costBps` [2] | cost per unit of turnover, in bps |
| `costModel` [none] | v4.1 dynamic execution model `{commission, fees, spread, slippage, impactK, capital, adv, participationLimit, positionLimit, financingBps, borrowBps, cashRate, borrowAvailability}` (active when `capital` > 0; defaults in `engine.EXEC_DEFAULTS`), or the v4 static model `{commission, fees, spread, slippage, impactK, dailyVolBps, positionSize, adv}`. See [EXECUTION-AND-CAPACITY.md](EXECUTION-AND-CAPACITY.md) |
| `signalsCsv` [none], `signalLag` [1] | external signal file for the `factor` family (uploaded prices only): wide CSV of dates × assets, aligned on or before each close and shifted by `signalLag` periods; never imputed |
| `oosFrac` [0.2], `lockFrac` [0.15] | out-of-sample and lockbox shares for uploaded data |
| `ppy` [0 = infer] | periods per year for uploaded data |

## Validation

| Field | Meaning |
|---|---|
| `B` [500] | stationary-bootstrap resamples (Settings) |
| `block` [⌈T^⅓⌉] | mean bootstrap block length |
| `S` [14] | CSCV blocks |
| `purge` [⌈T^⅓⌉], `embargo` [⌈1% of T⌉] | purged and embargoed CSCV; configurable in the PBO view (v4.1). See [PBO.md](PBO.md) |
| `shuffles` [40] | red-team shuffled-time searches (Settings) |
| `openLockbox` [false] | evaluate the lockbox (logged; use once) |

Settings that change results are part of the experiment ID. UI state (theme, density, motion, mode, current view) never is.

## Settings dialog

| Setting | Effect |
|---|---|
| Theme | Research Light, Research Dark or Graphite (high contrast); saved |
| Motion | System, Reduced or Full; Reduced disables every animation |
| Density | Comfortable or Compact |
| Bootstrap resamples, alternate universes, red-team shuffles | Precision versus time; seeded either way |
| Clear local research data | Deletes the ledger, protocols, declarations (v4 and v4.1) and events (asks for confirmation) |

## Presets

| Preset | What it shows |
|---|---|
| Pure noise, wide search | 129 MA crossovers on a market with no edge |
| Real trend edge | the same search with a hidden 35%/yr trend |
| Real trend, tortured search | 324 momentum variants on a trend |
| Decaying edge | the trend exists only in the first 60% of the sample |
| All families on noise | 590 variants across 6 families |
| Mean reversion on noise | 196 Bollinger variants |
| Three years, 300 variants | short sample, wide search |
| Six assets, weak edge | inverse-volatility portfolio |
