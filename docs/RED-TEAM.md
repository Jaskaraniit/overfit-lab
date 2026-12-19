# Red team: "Attack this research"

The red team is one button, **ATTACK THIS RESEARCH**, which runs 20 deliberate attempts to break the selected result. It runs in a worker with a progress bar and is fully seeded, so the same configuration always gives the same results.

Each attack declares its **method**, its **pass, warning and fail conditions**, its **result** and an **explanation**. The result shows a tally of PASSED / WARNINGS / FAILED / N/A.

> In-sample attacks cannot detect selection luck on their own: a lucky winner on noise often survives perturbation, costs and regimes. The attacks that confront the search itself are search size, trial count, shuffled time and alternate universe.

| # | Attack | Method | Pass | Warn | Fail |
|---|---|---|---|---|---|
| 1 | Parameter perturbation | median of the winner's grid neighbours | keeps ≥ 70% | 40–70% | < 40% |
| 2 | Alternate selection metrics | re-select by Sharpe, Sortino, Calmar, CAGR; DSR of each | all 4 agree | 3 agree | otherwise |
| 3 | Alternate periods | first vs second half of the in-sample period | both > 0 and weaker ≥ ⅓ stronger | both > 0 | otherwise |
| 4 | Transaction-cost stress | 2× costs and +10 bps | 2× keeps ½ the Sharpe and +10 bps > 0 | 2× > 0 | otherwise |
| 5 | Shuffled time order | whole search on K time-permuted markets (default 40) | p ≤ 0.05 | p ≤ 0.20 | p > 0.20 |
| 6 | Bootstrap variations | ½ and 2× block length, second seed | significant under all | depends | none |
| 7 | Shorter history (recent sample) | last half and last quarter only | last quarter keeps ½ | > 0 | ≤ 0 |
| 8 | Regime sensitivity | each causal regime with ≥ 1 year | positive in all | negative in < ½ | otherwise |
| 9 | Larger search | DSR at 2× and 10× the effective trials | significant at 10× | at 2× | not significant now |
| 10 | Effective-trial assumption | DSR under every N_eff estimator | all significant | some | none |
| 11 | Market exposure | Newey–West alpha t on the equal-weight market | t ≥ 2 | 1–2 | < 1 |
| 12 | Periodic re-optimisation | yearly walk-forward re-selection | > 0 and ≥ ½ IS Sharpe | > 0 | ≤ 0 |
| 13 | Increased slippage | +2× modelled slippage and impact (≥ 5 bps) | keeps ½ the Sharpe | > 0 | ≤ 0 |
| 14 | Remove best year | drop the winner's best in-sample year | keeps ½ | > 0 | ≤ 0 |
| 15 | Remove worst market year | drop the market's worst in-sample year | keeps ½ | > 0 | ≤ 0 |
| 16 | Alternate universe | winner's exact parameters on a new draw of the generator (or leave one asset out) | PSR(0) ≥ 95% | Sharpe > 0 | ≤ 0 |
| 17 | Alternate rebalance frequency | weekly (5) and monthly (21) rebalancing | worse one keeps ½ | > 0 | ≤ 0 |
| 18 | Longer history | re-select on IS + OOS (never the lockbox) | same or adjacent winner, still significant | one of the two | neither |
| 19 | Purged and embargoed validation | PBO under four CSCV designs | < 50% under all | conclusion depends on design | ≥ 50% purged + embargoed |
| 20 | Different portfolio weighting | equal ↔ inverse volatility (or vol-targeted sizing for one asset) | keeps ½ | > 0 | ≤ 0 |

Attacks that need prices (shuffles, regimes, rebalancing and others) are marked **N/A** for uploaded strategy returns, together with the reason.

On the bundled examples, pure noise (seed 39) passes 13, warns on 5 and fails 2: the larger-search and alternate-universe attacks. A real 35%/yr trend (seed 34) passes 19 and warns on 1.
