# Reproducibility

Every random step is seeded, and every result can be reproduced bit for bit.

## Identity

- **Experiment ID**: `OL-` + the first 10 hex digits of SHA-256({software version, methodology version, dataset hash, canonical configuration}). The same data and the same settings always give the same ID; different settings give a different one.
- **Result digest**: SHA-256 of the key results rounded to 1e-9 (N, winner, Sharpe, every DSR, PBO under every design, RC, SPA, bootstrap and step-down p, OOS, effective trials). Since v4.1 the DSR at "every search on this dataset" is excluded: it depends on the browser's ledger, not on the experiment, and a re-run elsewhere (archive verification) must reproduce the digest.
- **Lineage hash**: the last hash of the research-lineage chain; a replay must reproduce every stage hash.
- **Record integrity**: SHA-256 of the canonical JSON record. It is embedded in the HTML report and can be verified in Auditor mode.

## Seeds

| Seed | Default | Where it is set |
|---|---|---|
| Market | `seed` | Setup |
| Bootstrap | derived from the market seed (`subSeed(seed, 17)`) | automatic, recorded |
| Look-ahead / selection scrambles | derived | automatic |
| Red-team shuffles and alternate universe | derived (`subSeed(seed, 4049)`, `subSeed(seed, 7717)`) | automatic, recorded |
| Research-process null | user | Could it be chance? |
| Alternate universes | user (default 20261219) | Could it be chance? |

## Reproduce an experiment

**In the app:** **Experiments → re-run** loads a recorded configuration and runs it; the ledger shows ✓ when the digest matches. **Auditor → Verify reproducibility** re-runs the current one.

**From the command line:**

```bash
git clone https://github.com/Jaskaraniit/overfit-lab.git && cd overfit-lab
node -e "
const E = require('./engine.js'), Rp = require('./report.js');
const cfg = { source: 'synthetic', family: 'macross', gridN: 12, costBps: 2, longShort: true, metric: 'sharpe', S: 14, B: 500,
  assets: 1, assetCorr: 0.3, weighting: 'equal', rebalance: 1, seed: 34, years: 10, oosYears: 1, lockYears: 2,
  vol: 0.18, trend: 0.35, drift: 0, regimeDays: 150, edgeFraction: 1 };
const r = E.analyze(cfg), rec = Rp.experimentRecord(r);
console.log(rec.id, rec.digest, r.verdict.label);"
```

This prints the ID and digest of the "Real trend edge" example in [`examples/example-record.json`](../examples/example-record.json). Regenerate the example files with `node scripts/build-examples.js`.

## Verify a research archive

```bash
node scripts/verify-archive.js examples/example-archive.zip --rerun
```

checks every file hash, schema, experiment ID, the protocol hash and the record integrity, then re-runs the archived configuration and compares the digest. Exit code 0 means INTEGRITY: VERIFIED. For uploaded data add `--data file.csv` (its SHA-256 must equal the archived dataset hash). See [RESEARCH-ARCHIVE.md](RESEARCH-ARCHIVE.md).

## Reproduce an uploaded dataset

The record stores the dataset's SHA-256, not the file. Supply the same file: if its hash matches, every number reproduces. The provenance section states this explicitly for each experiment.

## What changes the numbers

| Change | Effect |
|---|---|
| A new methodology version (`METHODOLOGY` in `engine.js`) | new IDs and digests, by design; documented in the [CHANGELOG](../CHANGELOG.md) |
| Bootstrap B, block, CSCV S, purge, embargo, cost / execution model (incl. capital, ADV, limits, financing), rebalance, edge fraction, signal file and lag | part of the ID (the signal file through the dataset hash) |
| v4.0 → v4.1 | methodology M4.1: new IDs and digests (execution model, cost levels, digest without the session DSR); v4.0 numbers for the same configuration are unchanged except where documented in the CHANGELOG |
| Theme, mode, view, density, motion | never affect results (tested) |
