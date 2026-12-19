# Research protocol (pre-registration)

A protocol states, before the search, what will be tested and how it will be judged. Freezing it gives it an ID and a SHA-256 hash; every later experiment on the dataset is compared with it field by field.

## Frozen fields

| Field | Content |
|---|---|
| Dataset, data source, date range, sample periods | SHA-256 of the data; in-sample / out-of-sample / lockbox lengths |
| Universe | simulated assets and correlation, or the uploaded asset names |
| Strategy family and parameter ranges | e.g. `breakout`, the exact grid |
| Selection metric | Sharpe / Sortino / Calmar / CAGR |
| Transaction costs | bps per unit of turnover |
| **Execution model** (v4.1) | the full execution model, or `linear` |
| Positions, portfolio construction, rebalancing | long/short, weighting, rebalance step |
| Validation method | CSCV blocks, bootstrap B |
| **Purge & embargo** (v4.1) | the chosen values, or the defaults |
| **External signals** (v4.1) | the publication lag, when a signal file is used |
| Lockbox and evaluation rule | opened once; out-of-sample winner, then one lockbox evaluation |
| Hypothesis and evaluation criteria | the researcher's own text (hashed, not compared) |

## Comparison

Each field is *unchanged*, *changed* (a **deviation**: highlighted, it fails the auditor's disclosure check and makes the research-disclosure category of the evidence matrix WEAK) or *not frozen* (the field did not exist when an older protocol was frozen; never a deviation). The protocol hash is re-checked on every comparison; editing a frozen protocol is detected. A protocol frozen after searches already exist on the dataset is marked **late**.

## In archives and lineage

`protocol.json` in a [research archive](RESEARCH-ARCHIVE.md) is verified against its hash and against the protocol the experiment record names. The PROTOCOL stage of the [research lineage](RESEARCH-INTEGRITY.md#research-lineage-integrity--research-lineage) records its ID, hash, time and deviations.

## What a protocol cannot do

It cannot prove that it was written before the research happened elsewhere, only that it came before the searches recorded here. Combined with the [search ledger](SEARCH-LEDGER.md), it makes the order of events auditable for everything the tool can see.

Code: `protocol.js` → `protocolSpec`, `freezeProtocol`, `verifyProtocol`, `compareProtocol`.
