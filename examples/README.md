# Examples

| File | What it is |
|---|---|
| `sample-prices.csv` | Three simulated indices, daily business days 2011–2023. Upload it in **Setup → Upload prices**. |
| `sample-strategy-returns.csv` | 30 correlated strategy-return columns over 2,000 days; two have a small real edge. Upload it in **Setup → Upload strategy returns**. |
| `example-record.json` | The complete experiment record (schema `overfit-lab/experiment@4`) of the *Real trend edge* preset, with the red team, families, portfolio, 10,000 universes, degrees of freedom, provenance, scores, auditor checklist and integrity hash. Verify it in **Auditor → verify an exported record**. |
| `example-report.html` | The matching 29-section HTML audit report, with the v4.1 evidence matrix, cost evidence levels, capacity table, search coverage, model risk and research lineage. Open it in any browser. |
| `example-archive.zip` | The same experiment as a portable research archive (9 files, SHA-256 hashes). Verify it with `node scripts/verify-archive.js examples/example-archive.zip --rerun`, or in **Auditor → Import archive**. It contains one example search declaration. |
| `sample-signals.csv` | A **simulated** monthly signal for the three indices in `sample-prices.csv`, only to show the format of the external-signal family (**Setup → Upload prices → External signals**, family "External signal"). It is not fundamental data. |

Regenerate everything with:

```bash
node scripts/build-examples.js
```

The output is deterministic: the same software version always writes the same ID and digest.
