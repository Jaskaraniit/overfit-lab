# Portable research archive

A research archive lets a reviewer check an experiment without trusting the author's browser. It is a plain ZIP (stored, uncompressed: any unzip tool can open it) with nine files:

| File | Schema | Contents |
|---|---|---|
| `protocol.json` | `overfit-lab/protocol@1` | The frozen protocol (ID, hash, specification, hypotheses, criteria, time), or `{frozen: false}` |
| `experiment.json` | `overfit-lab/experiment@4` | The full experiment record with its own integrity hash |
| `search-ledger.json` | `overfit-lab/search-ledger@1` | Observed experiments and user declarations (each `verified: false`) |
| `dataset-manifest.json` | `overfit-lab/dataset-manifest@1` | Dataset hash, provenance, transformations, how to re-obtain the data |
| `results.json` | `overfit-lab/results@1` | Result digest, verdict and confidence, headline statistics, cost levels, capacity |
| `audit.json` | `overfit-lab/audit@1` | Auditor checklist, evidence matrix, research lineage (hash chain), model risk |
| `calibration.json` | `overfit-lab/calibration@1` | The calibration study the methodology version was checked against |
| `report.html` | — | The human-readable report |
| `hashes.json` | `overfit-lab/archive@1` | SHA-256 of every file, software version, methodology version, experiment ID, archive hash |

The raw data file is **not** included (it may be large or confidential). The manifest records its SHA-256; a re-run needs a file with the same hash. Synthetic experiments are recreated from the seed.

## Export

Report & export → **Export research archive (ZIP)**, or Auditor → **Export research archive**. File name: `overfit-lab-archive-<experiment ID>.zip`. The ZIP has fixed time stamps, so the same experiment exported twice gives identical bytes apart from the creation time recorded in `hashes.json`.

## Verification

Auditor → **Import archive or files** (a ZIP, or the loose files), or from the command line:

```bash
node scripts/verify-archive.js examples/example-archive.zip --rerun
node scripts/verify-archive.js my-archive.zip --rerun --data prices.csv   # uploaded data
```

| Check | Fails when |
|---|---|
| All files present | any of the nine files is missing |
| File hashes | a file's SHA-256 differs from `hashes.json` (the file is named) |
| Manifest self-consistency | `hashes.json` itself was edited (its archive hash does not match its own file list) |
| Schemas | a JSON file is invalid or has the wrong schema |
| Experiment ID | the files refer to different experiments |
| Record integrity | `experiment.json` does not match its own integrity hash |
| Result digest | `results.json` and `experiment.json` disagree |
| Protocol hash | the protocol content does not match its frozen hash, or the record names another protocol |
| Version compatibility | **fails** if the methodology version differs (results are not comparable); **warns** if only the software minor version differs |
| Re-run reproduces results | re-running the recorded configuration gives a different digest (needs the data) |

Result: **INTEGRITY: VERIFIED** or **INTEGRITY: FAILED**, with every check and a "What changed" list. A verified archive whose ID matches the current experiment raises the reproducibility category of the evidence matrix; a failed one lowers it.

Editing a file *and* its hash in `hashes.json` is caught by the manifest self-hash; editing `hashes.json` consistently *and* every file is caught by the record integrity hash and the protocol hash, which are computed over the content. Rebuilding an entire consistent archive from scratch is possible for anyone with the code, which is why the re-run check exists: it ties the numbers to the data and the configuration.

## What VERIFIED does not mean

> VERIFIED means the files are exactly what Overfit Lab produced for this experiment. It does not show that all research was disclosed.

An archive cannot contain search that was never recorded or declared.

Code: `archive.js` (`zip`, `unzip`, `build`, `verify`), `scripts/verify-archive.js`, `ui/views-v41.js`. Tests: round trip, determinism, CRC-32 check value, modified file, missing file, edited manifest, protocol / record / ID tampering, version mismatch, failed re-run (`tests/v41.test.js`); export, import, tamper and missing file in the browser (`tests/e2e.py`).
