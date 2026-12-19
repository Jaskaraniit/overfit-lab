# Examples

| File | What it is |
|---|---|
| `sample-prices.csv` | Three simulated indices, daily business days 2011–2023. Upload it in **Setup → Upload prices**. |
| `sample-strategy-returns.csv` | 30 correlated strategy-return columns over 2,000 days; two have a small real edge. Upload it in **Setup → Upload strategy returns**. |
| `example-record.json` | The complete experiment record (schema `overfit-lab/experiment@4`) of the *Real trend edge* preset, with the red team, families, portfolio, 10,000 universes, degrees of freedom, provenance, scores, auditor checklist and integrity hash. Verify it in **Auditor → verify an exported record**. |
| `example-report.html` | The matching 26-section HTML audit report. Open it in any browser. |

Regenerate everything with:

```bash
node scripts/build-examples.js
```

The output is deterministic: the same software version always writes the same ID and digest.
