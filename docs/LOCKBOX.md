# The strict lockbox

The lockbox is the final stretch of data, after the out-of-sample period, that no part of the research has seen.

## Guarantees and how they are tested

| Guarantee | Implementation | Test |
|---|---|---|
| No performance information before opening | The preview is computed from the market rows only: number of periods, position and a SHA-256 data hash. No return, Sharpe or rank of any variant is computed. | Browser test: the preview contains no Sharpe |
| Lockbox data cannot influence selection | Selection, effective trials, the bootstrap and CSCV read in-sample rows only | Unit test: change every lockbox row of an uploaded price file → identical winner, DSR, PBO, RC, SPA. Leakage check: scramble every post-sample row → same winner |
| Every opening is hashed and recorded | An explicit confirmation dialog, then `{datasetKey, experimentId, timestamp, dataHash}` is appended to the ledger and to the replay log | Browser test |
| Repeated opening is detected | Opening the lockbox of a dataset more than once fails the `lockbox_state` check: "Lockbox opened N times on this dataset" | Unit test |
| Post-lockbox research is detected | Any configuration run on a dataset whose lockbox was opened by another configuration fails: "Searched after the lockbox was seen" | Unit + browser tests |

## Reading the result

- **Sealed**: the verdict is *provisional*, and "What would strengthen this research?" asks for the lockbox to be opened once, when the research is final.
- **Opened once, positive**: the strongest piece of evidence the process can produce, provided the lockbox is long enough. The lockbox-length check compares it with the minimum track record at the haircut Sharpe.
- **Evidence matrix**: *Lockbox integrity* is UNKNOWN while sealed (discipline intact, final test not run), STRONG once opened once after the research, WEAK if reused or researched after opening. The lineage records the LOCKBOX stage with its data hash and opening time.
- **Opened, negative or reused**: a lockbox can be used only once. A failed lockbox cannot be re-tested; only a new, independent period can.
