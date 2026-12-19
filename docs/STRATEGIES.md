# Strategy library

Each family is a module in `engine.js → FAMILIES` with the same interface:

```js
{
  name, short,
  grid(n)            // → { xs, ys, xLabel, yLabel, valid(x, y) }: the parameter grid with n values per axis
  maxLookback(grid)  // warm-up needed before the first position
  signal(lp, P, x, y, longShort, sig)   // single-asset families: position in [−1, 1] from data up to t
  cross(prep, x, y, o)                  // cross-sectional families: positions for every asset at once
  requires(o, A)     // optional: null if usable, else the reason (shown to the user; the family is never faked)
  label(x, y)
}
```

Positions at the close of t earn the return of t+1. Every family is tested for causality: scrambling every return after a cut never changes a position before it (`tests/v41.test.js`, the leakage check in every run).

| Family | Key | Rule | Parameters |
|---|---|---|---|
| Moving-average crossover | `macross` | Long when the fast MA of log price is above the slow MA; short (or flat) otherwise | fast, slow |
| Time-series momentum | `tsmom` | Sign of the trailing x-period return, with an entry threshold | lookback, threshold |
| Bollinger mean reversion | `meanrev` | Fade z-scores beyond the band; exit at the mean | window, band |
| Volatility timing | `voltiming` | Long when short-term volatility is below y × long-term volatility | window, ratio |
| **Donchian breakout** (v4.1) | `breakout` | Long on a new x-period closing high, short on a new low; exit on the opposite ⌈y·x⌉-period channel | channel, exit fraction |
| **Volatility-scaled momentum** (v4.1) | `volscale` | Sign of the x-period return, sized to target volatility y / trailing 60-day volatility, capped at 1 (never leverages) | lookback, target vol |
| **Cross-sectional momentum / relative strength** (v4.1) | `xsmom` | Rank assets by trailing x-period return; long the top fraction y, short the bottom fraction. Needs 3+ assets | ranking lookback, fraction |
| **External signal / fundamental factor** (v4.1) | `factor` | Rank assets by a user-supplied signal averaged over x periods; long the top, short the bottom. Needs a signal file and 3+ assets | smoothing, fraction |
| All families (pooled) | `all` | Every *available* family in one search; corrections use the pooled N | — |

The single-asset families run on every asset of a universe and are combined equally or by inverse volatility.

## Fundamental strategies

> **Fundamental strategies require external fundamental data.**

Overfit Lab does not have fundamental data and never fabricates, simulates or imputes it. The `factor` family is only available when you upload prices **and** a signal file (Setup → Upload prices → External signals):

- a wide CSV: first column dates, one column per asset, named like the price columns;
- each close uses the latest signal dated **on or before** it, shifted by the publication lag (default 1 period) to avoid look-ahead;
- dates before the first signal, and blank cells, stay missing (no position); nothing is filled in from other assets;
- the signal file's SHA-256 is folded into the dataset hash, so the experiment ID changes with it;
- the dataset report states: *"Signal values are user-supplied and not verified."*

`examples/sample-signals.csv` is a **simulated** score for the sample prices, provided only to show the format.

Requirements are checked everywhere a family can be chosen: a family whose requirements fail is refused with its reason, and `all` only pools families that are available.

## Adding a family

Add an entry to `FAMILIES` with the interface above; the sweep, pooled search, red team, family comparison, portfolio analysis, calibration and UI pick it up. Add a causality test and, if the rule is new, a NumPy cross-check.
