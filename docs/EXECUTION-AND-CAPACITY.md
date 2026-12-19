# Execution model, capacity and break-even costs

Overfit Lab prices every variant's trades with one of three cost regimes. Every number below is an **input you choose**, not a measurement of any market.

| Regime | When | Cost per period |
|---|---|---|
| **Linear** (default) | No execution model | `costBps / 1e4 × Σᵢ |Δwᵢ|` |
| **Static** (v4 model, kept for old records) | A model without capital | The same linear form, at the per-unit-turnover rate of the v4 breakdown |
| **Dynamic execution model** (v4.1) | A model with capital > 0 | Below |

## Dynamic execution model

Weights wᵢ(t) are set at the close of t and earn the return of t+1. With Δᵢ = |wᵢ(t) − wᵢ(t−1)| the fraction of capital traded in asset i:

| Component | Formula | Notes |
|---|---|---|
| Commission | `commission/1e4 × Δᵢ` | bps of traded value |
| Fees | `fees/1e4 × Δᵢ` | exchange and regulatory |
| Spread | `spread/2/1e4 × Δᵢ` | half the quoted spread is paid per trade |
| Slippage | `slippage/1e4 × Δᵢ` | distance from the decision price |
| Market impact | `impactK × σᵢ(t−1) × √(capital × Δᵢ / ADV) × Δᵢ` | square-root law; σ is the asset's trailing daily volatility, known at t−1 |
| Financing | `financingBps/1e4/ppy × long exposure` | cost of carrying long positions |
| Borrow | `borrowBps/1e4/ppy × short exposure` | stock-loan fee on shorts |
| Cash | `− cashRate/1e4/ppy × (1 − gross exposure)` | interest earned on idle capital (a credit) |

**Liquidity constraints**

- **Borrow availability** a ∈ [0, 1]: every short weight is multiplied by a (a = 0: no shorting possible).
- **Participation limit** p: in one period no asset can be traded by more than `p × ADV / capital` of capital. Larger trades are filled partially and the rest is carried to later periods. The share of capped fills is reported.
- **Position limit**: reported as the largest position as a share of ADV; the capacity table flags the capital at which it is exceeded. It is a diagnostic, not enforced.

**Cash-financing assumption.** Strategies are fully collateralised: gross exposure never exceeds 1 (no leverage). Long exposure is charged financing, idle capital earns the cash rate, short proceeds earn nothing.

**Defaults** (`engine.EXEC_DEFAULTS`): commission 1 bp, fees 0.3 bp, spread 1.4 bp, slippage 0.5 bp, k = 0.1, capital $10m, ADV $1bn per asset, participation 10%, position limit 5%, financing / borrow / cash 0. These are round, illustrative numbers for a liquid large-cap instrument, not estimates.

## Cost components and the Sharpe waterfall

For the selected winner, the in-sample costs are split into explicit (commission + fees + half-spread), slippage, impact and carry (financing + borrow − cash). The Sharpe waterfall shows gross → after explicit costs → after slippage & impact → after financing & borrow → selection adjustment → haircut → robustness → out of sample.

## Break-even costs and evidence levels

The fixed winner is re-priced at 0, 1, 2, 5, 10, 15, 20, 30, 40, 50, 60, 75, 80 and 100 bps per unit of turnover (holding its positions), and its deflated Sharpe is recomputed with the same effective trials. Each level gets an evidence label computed from that result:

| Level | Rule |
|---|---|
| **STRONG** | DSR ≥ 95% |
| **CONDITIONAL** | 80% ≤ DSR < 95% |
| **WEAK** | 50% ≤ DSR < 80% and Sharpe > 0 |
| **FAILS** | DSR < 50% or Sharpe ≤ 0 |

The break-even Sharpe (Sharpe = 0) and the break-even evidence (DSR = 95%) are interpolated between levels. Under the dynamic model the "current" marker is the effective bps actually paid per unit of turnover.

## Capacity analysis

The winner's parameters are re-run at capital $100k, 300k, 1m, … 10bn (plus the current capital) under the execution model (the user's, or the defaults above when there is none), in sample only. For each capital:

net Sharpe · net return per year · total cost per year · impact per year · turnover · maximum drawdown · 95th-percentile participation · share of capped trades · largest position as a share of ADV.

From the curve: the capital at which the net Sharpe halves, the capital at which it reaches zero, where the participation limit starts to bind (> 5% of trades capped) and where the position limit is exceeded.

> **Model-based estimate** from the square-root impact law and the stated liquidity assumptions; **not an observed live-market fact.**

Why costs can *fall* at very large capital: once the participation limit binds, the strategy can no longer reach its target positions, so it trades less and pays less, but its returns decay. The net Sharpe and the capped-trade share show this.

## What this model leaves out

Liquidity that disappears in stress; impact that decays over time or is steeper than the square-root law; intraday execution; borrow recalls and hard-to-borrow lists; fee tiers; correlation between impact and the signal; taxes. Real costs vary by venue, size and time; these are inputs, not measurements.

Code: `engine.js` → `variantReturns`, `executionDetail`, `capacityAnalysis`; `research.js` → `costCurve`, `evidenceLevel`. Cross-checked against an independent NumPy implementation (`tests/crosscheck.py`, "exec model").
