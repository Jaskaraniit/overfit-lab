# Auditor mode

The **Auditor** toggle in the header switches to a separate, read-only experience for whoever has to sign off on the research.

- The **Setup** and **Fool yourself** sections are hidden, and navigating to them redirects to **Research lineage**, the landing view of Auditor mode (v4.1).
- A header badge shows **AUDITOR MODE**.
- Every evidence and integrity section remains available.

## Research lineage (landing view)

The eleven stages from DATASET to FINAL VERDICT, each clickable: inputs, outputs, configuration, timestamp, the responsible calculation, and a SHA-256 hash chained to the previous stage. **Replay and compare** re-runs the experiment and checks every stage hash. A change anywhere upstream changes every hash below it. See [RESEARCH-INTEGRITY.md](RESEARCH-INTEGRITY.md#research-lineage-integrity--research-lineage).

## Model risk

Eight assumptions with their severity for the current experiment ([MODEL-RISK.md](MODEL-RISK.md)).

## The checklist

The auditor judges the research **process**, not the strategy.

| Check | PASS | WARN | FAIL |
|---|---|---|---|
| Data integrity | no data errors or warnings | data warnings | data errors |
| Look-ahead | positions before every cut are bit-for-bit identical after scrambling later data | uploaded variants (cannot be verified) | a position changed |
| Selection leakage | the winner is unchanged when every post-sample row is scrambled, and periods do not overlap | — | the winner moved, or periods overlap |
| Lockbox discipline | opened once, nothing after | sealed (final test not run) | reused, or research after opening |
| Search disclosure | protocol frozen before research, no deviations, no UNKNOWN degrees of freedom | no protocol, a late protocol, or unknown items | deviations from the protocol |
| OOS evidence | unseen-data PSR(0) ≥ 95% | ≥ 50% | below 50%, or no unseen data |
| Multiple testing | DSR ≥ 95% and the methods agree | the methods disagree, or DSR ≥ 50% | DSR below 50% |
| Parameter stability | stable plateau | moderate sensitivity, or no grid | narrow peak, random surface, or no positive region |
| Reproducibility | an exact re-run reproduced the digest | not yet verified | digest mismatch, or an altered record |

The final verdict is **FAIL** if any check fails, **CONDITIONAL** if any warns, and **PASS** otherwise. Every row carries its explanation.

## Verification tools

- **Verify reproducibility** re-runs the exact configuration in a worker and compares result digests.
- **Portable research archive** (v4.1): export the experiment as a ZIP, or import one (ZIP or loose files) and get **INTEGRITY: VERIFIED** or **INTEGRITY: FAILED** with every check: missing and modified files, schemas, experiment IDs, protocol hash, record integrity, version compatibility and a re-run of the results when the data is available. See [RESEARCH-ARCHIVE.md](RESEARCH-ARCHIVE.md).
- **Verify an exported record** accepts a JSON record or an HTML report (the embedded record is extracted) and checks it against its integrity hash. A single edited character is detected.
