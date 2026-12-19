| Scenario | Naive PSR | DSR central | DSR aggr. | DSR cons. | RC | SPA | Step-down | PBO ≥ 50% | Purged PBO ≥ 50% | Methods disagree | Survives | Fragile | Not proven | Luck | False Survives | False Fragile | Power | Verdict error | N_eff aggr./central/cons. |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| No edge: 71 MA variants, 10 years | 37% | 3% | 7% | 2% | 5% | 5% | 5% | 57% | 55% | 1% | 1% | 4% | 45% | 51% | 1% | 4% | — | 5% | 3.0 / 6.8 / 11.0 |
| Weak edge: hidden trend 15%/yr | 64% | 10% | 25% | 5% | 15% | 23% | 13% | 53% | 55% | 13% | 3% | 19% | 57% | 21% | — | — | 23% | 21% | 2.9 / 6.4 / 10.0 |
| Moderate edge: hidden trend 25%/yr | 91% | 47% | 67% | 39% | 53% | 62% | 51% | 55% | 54% | 17% | 12% | 51% | 33% | 4% | — | — | 63% | 4% | 2.7 / 5.7 / 9.0 |
| Strong edge: hidden trend 35%/yr | 99% | 84% | 93% | 78% | 85% | 89% | 82% | 57% | 57% | 8% | 23% | 67% | 10% | 0% | — | — | 90% | 0% | 2.5 / 5.3 / 8.0 |
| Small search, no edge: 6 MA variants | 22% | 0% | 4% | 0% | 5% | 5% | 5% | 50% | 56% | 5% | 0% | 5% | 45% | 50% | 0% | 5% | — | 5% | 3.0 / 4.8 / 6.0 |
| Large search, no edge: 324 momentum variants | 45% | 1% | 9% | 1% | 1% | 1% | 2% | 53% | 55% | 1% | 0% | 2% | 43% | 55% | 0% | 2% | — | 2% | 3.8 / 11.6 / 27.0 |
| Short history (3 yrs), no edge | 34% | 3% | 9% | 1% | 4% | 8% | 3% | 49% | 50% | 6% | 0% | 8% | 41% | 51% | 0% | 8% | — | 8% | 3.0 / 6.5 / 10.0 |
| Short history (3 yrs), trend 35%/yr | 89% | 46% | 65% | 38% | 46% | 59% | 42% | 53% | 59% | 21% | 14% | 45% | 37% | 4% | — | — | 59% | 4% | 2.5 / 5.0 / 7.0 |
| Long history (25 yrs), trend 15%/yr | 76% | 18% | 39% | 10% | 27% | 31% | 24% | 54% | 54% | 15% | 5% | 25% | 57% | 12% | — | — | 31% | 12% | 2.9 / 6.5 / 11.0 |
| High correlation, no edge: 10 clusters × 10 (ρ 0.95) | 70% | 0% | 1% | 0% | 8% | 9% | 7% | 51% | 52% | 10% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 10.9 / 13.2 / 13.2 (truth 10) |
| Low correlation, no edge: 50 independent variants | 93% | 0% | 0% | 0% | 3% | 5% | 3% | 55% | 50% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 (truth 50) |
| Heavy tails, no edge: 50 Student-t(3) variants | 97% | 0% | 0% | 0% | 2% | 5% | 4% | 50% | 53% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 |
| Positive skew, no edge: 50 lottery-like variants | 95% | 0% | 0% | 0% | 7% | 3% | 5% | 49% | 52% | 7% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.0 / 49.5 / 50.0 |
| Negative skew, no edge: 50 short-vol-like variants | 93% | 0% | 0% | 0% | 3% | 17% | 2% | 53% | 49% | 17% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 49.1 / 49.5 / 50.0 |
| Correlated variants, no edge: 10 clusters × 5 (ρ 0.5) | 83% | 0% | 0% | 0% | 3% | 5% | 3% | 49% | 47% | 5% | 0% | 0% | 100% | 0% | 0% | 0% | — | 0% | 24.8 / 33.9 / 39.0 |
| Multiple strategy families, no edge: 6 families pooled | 85% | 1% | 7% | 0% | 4% | 4% | 4% | 55% | 55% | 5% | 0% | 5% | 69% | 27% | 0% | 5% | — | 5% | 5.5 / 16.2 / 33.0 |
| High transaction costs: trend 35%/yr at 30 bps | 96% | 79% | 90% | 67% | 76% | 84% | 77% | 49% | 51% | 11% | 25% | 60% | 14% | 1% | — | — | 85% | 1% | 2.5 / 5.4 / 9.0 |
| Low transaction costs: trend 35%/yr at 0 bps | 99% | 85% | 93% | 77% | 87% | 89% | 85% | 61% | 63% | 6% | 19% | 71% | 11% | 0% | — | — | 89% | 0% | 2.5 / 5.3 / 8.0 |
| Execution model at scale: trend 35%/yr, $1bn capital, $200m ADV, impact and financing | 83% | 73% | 77% | 71% | 60% | 64% | 62% | 33% | 34% | 15% | 25% | 48% | 23% | 3% | — | — | 73% | 3% | 1.3 / 1.7 / 2.0 |
| Regime-dependent edge: trend 35%/yr only in the first 60% of time | 97% | 56% | 76% | 47% | 60% | 68% | 57% | 57% | 59% | 15% | 10% | 59% | 29% | 2% | 10% | 59% | — | 69% | 2.7 / 5.8 / 9.0 |

150 simulated research projects per scenario, 300 bootstrap resamples, Overfit Lab 4.1.0 (methodology M4.1).
False Survives / False Fragile: share of no-edge (or decayed-edge) projects given that verdict, i.e. a false claim of evidence. Power: share of real-edge projects judged Survives or Fragile. Verdict error: false claims of evidence in no-edge rows, Most likely luck in real-edge rows. Not proven ("I don't know") is never counted as an error.
