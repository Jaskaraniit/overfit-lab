# Model risk

> **The framework evaluates research credibility. It cannot guarantee future profitability or eliminate model risk.**

Every number in an Overfit Lab audit rests on assumptions. The Model risk view (v4.1) lists eight of them, shows what was assumed in the current experiment, and rates how much the conclusion depends on each.

| Item | Assumption | Severity rule |
|---|---|---|
| Return dependence | Returns are weakly dependent; the stationary bootstrap with mean block ⌈T^⅓⌉ captures it | medium if the block length is > 5 periods, else low |
| Effective number of trials | Correlated variants count as fewer independent trials; three estimators bracket it | **high** if the deflated Sharpe crosses 95% within the bracket |
| Transaction costs | Linear, static or dynamic execution model with user inputs | **high** if significance is lost below twice the assumed cost (+5 bps); medium for uploaded (net) returns |
| Market impact & capacity | Square-root impact with the stated ADV; constant liquidity | **high** if the modelled net Sharpe reaches zero within 10× the current capital |
| Validation structure | Contiguous CSCV blocks; purge and embargo remove serial leakage | **high** if the PBO conclusion changes between designs |
| Data quality | Prices are correct, adjusted, survivorship-free and point-in-time | high with validation errors, medium with warnings |
| Regime definition | Causal regimes from trailing trend, volatility and drawdown of the market proxy | medium when regimes are evaluated (other definitions can disagree) |
| Bootstrap assumptions | Resampling the observed history represents the null distribution | medium if B < 500 |

The rules are judgemental and documented here; they are not statistical tests.

## Risks the list does not detect

Survivorship bias and look-ahead in uploaded data; restated data; structural breaks after the sample; crowding; capacity shared with other traders; operational and execution failures; anything about the future.

## How confidence uses it

The verdict's **confidence** (HIGH / MODERATE / LOW) falls one level for each reason the conclusion depends on a modelling choice: methods disagree, PBO depends on the validation design, the DSR crosses 95% within the effective-trials bracket, the declared search would change the conclusion, significance is lost within twice the assumed cost, the lockbox is still sealed. Confidence is a qualitative label about the verdict, **not a probability that the strategy works**.

Code: `diligence.js` → `modelRisk`; `verdict.js` → `confidence`, `addConfidenceReason`.
