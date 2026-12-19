// Builds the files in examples/: sample input CSVs and a complete example
// experiment (JSON record + HTML report) from the "Real trend edge" preset.
// Usage: node scripts/build-examples.js
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const RS = require('../research.js');
const G = require('../diligence.js');
const Rp = require('../report.js');
const out = path.join(__dirname, '..', 'examples');
fs.mkdirSync(out, { recursive: true });

// 1. Sample prices: three simulated indices, business days from 2011.
const u = E.simulateUniverse({ days: 3300, seed: 77, vol: 0.18, drift: 0.03, trend: 0.08, regimeDays: 160, assets: 3, corr: 0.35 });
const lines = ['date,Index A,Index B,Index C']; const P = [100, 100, 100]; let d = Date.UTC(2011, 0, 3);
for (let t = 0; t < 3300; t++) { const wd = new Date(d).getUTCDay(); if (wd === 6) d += 2 * 864e5; else if (wd === 0) d += 864e5; for (let a = 0; a < 3; a++) P[a] *= Math.exp(u.logRets[a][t]); lines.push(new Date(d).toISOString().slice(0, 10) + ',' + P.map(v => v.toFixed(4)).join(',')); d += 864e5; }
fs.writeFileSync(path.join(out, 'sample-prices.csv'), lines.join('\n') + '\n');

// 2. Sample strategy returns: 30 variants (two with a small real edge) over 2,000 days.
const R = E.rng(2026); const vars = ['date,' + Array.from({ length: 30 }, (_, j) => 'v' + (j + 1)).join(',')]; d = Date.UTC(2015, 0, 5);
for (let t = 0; t < 2000; t++) { const wd = new Date(d).getUTCDay(); if (wd === 6) d += 2 * 864e5; else if (wd === 0) d += 864e5; const f = R.normal(); vars.push(new Date(d).toISOString().slice(0, 10) + ',' + Array.from({ length: 30 }, (_, j) => (0.006 * (0.6 * f + 0.8 * R.normal()) + (j < 2 ? 0.0004 : 0)).toFixed(6)).join(',')); d += 864e5; }
fs.writeFileSync(path.join(out, 'sample-strategy-returns.csv'), vars.join('\n') + '\n');

// 3. A complete experiment.
const cfg = { source: 'synthetic', family: 'macross', gridN: 12, costBps: 2, longShort: true, metric: 'sharpe', S: 14, B: 500, assets: 1, assetCorr: 0.3, weighting: 'equal', rebalance: 1,
  seed: 34, years: 10, oosYears: 1, lockYears: 2, vol: 0.18, trend: 0.35, drift: 0, regimeDays: 150, edgeFraction: 1 };
const r = E.analyze(cfg);
const redTeam = E.redTeam(cfg, { shuffles: 40 });
const families = E.familyComparison(cfg);
const portfolio = E.portfolioAnalysis(cfg);
const universes = RS.parametricNull({ sims: 10000, N: Math.round(r.eff.central), T: r.T, rho: 0, dist: 'normal', seed: 20261219, ppy: r.ppy });
const dof = G.degreesOfFreedom({ cfg, N: r.N, experiments: [{ cfg }], allDatasets: 1, declared: null });
const ctx = { redTeam, dof, configs: 1, reproduced: true };
const scores = G.scores(r, ctx);
const audit = G.auditChecklist({ r, dof, reproduced: true });
const extra = { redTeam, families, portfolio, universes, universesLocate: RS.locate(r.winner.is.srAnn, universes.maxima), dof, scores, audit, reproduced: true,
  provenance: G.provenance(r, { experimentId: Rp.experimentRecord(r).id, loadedAt: '2026-12-20T10:00:00+00:00' }), convince: G.convince(r, ctx), created: '2026-12-20T10:00:00+00:00' };
const rec = Rp.experimentRecord(r, extra);
fs.writeFileSync(path.join(out, 'example-record.json'), JSON.stringify(rec, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'example-report.html'), Rp.reportHTML(r, extra));
console.log('examples written:', rec.id, r.verdict.label, `red team ${JSON.stringify(redTeam.counts)}`);
