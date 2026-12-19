// Calibration of Overfit Lab's statistical framework by Monte Carlo.
// Usage: node tests/calibration.js [seedsPerScenario=150] [B=300]
// Writes calibration/results.json and calibration/results.md.
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const S = require('../stats.js');

const n = +(process.argv[2] || 150);
const B = +(process.argv[3] || 300);
const base = { source: 'synthetic', years: 10, oosYears: 1, lockYears: 1, vol: 0.18, drift: 0, regimeDays: 150, family: 'macross', gridN: 9,
  costBps: 2, longShort: true, S: 10, B, metric: 'sharpe' };

// Variant matrices with known structure (correlation and distribution scenarios).
function matrix(seed, K, m, T, within, kind) {
  const R = E.rng(seed), trials = [];
  const fac = Array.from({ length: K }, () => Float64Array.from({ length: T }, () => R.normal()));
  for (let k = 0; k < K; k++) for (let j = 0; j < m; j++) {
    const r = new Float64Array(T);
    for (let t = 0; t < T; t++) {
      let z = Math.sqrt(within) * fac[k][t] + Math.sqrt(1 - within) * R.normal();
      if (kind === 'negskew') z = R() < 0.02 ? -6.86 : 0.14 + 0.6 * z;          // short-vol-like, mean 0, skew < 0
      else if (kind === 'posskew') z = R() < 0.02 ? 6.86 : -0.14 + 0.6 * z;      // lottery-like, mean 0, skew > 0
      else if (kind === 't3') z = R.studentT(3) * 0.8;                            // heavy tails (infinite kurtosis), unit-ish scale
      r[t] = 0.01 * z;
    }
    trials.push({ label: `c${k}v${j}`, ret: r });
  }
  return trials;
}
const arr = (seed, K, m, within, kind) => ({ source: 'arrays', ppy: 252, S: 10, B, metric: 'sharpe', oosFrac: 0.2, trials: matrix(seed, K, m, 3150, within, kind) });

const scenarios = [
  { id: 'null', edge: false, name: 'No edge: 71 MA variants, 10 years', cfg: s => ({ ...base, seed: 1000 + s, trend: 0 }) },
  { id: 'weak', edge: true, name: 'Weak edge: hidden trend 15%/yr', cfg: s => ({ ...base, seed: 2000 + s, trend: 0.15 }) },
  { id: 'moderate', edge: true, name: 'Moderate edge: hidden trend 25%/yr', cfg: s => ({ ...base, seed: 2500 + s, trend: 0.25 }) },
  { id: 'strong', edge: true, name: 'Strong edge: hidden trend 35%/yr', cfg: s => ({ ...base, seed: 3000 + s, trend: 0.35 }) },
  { id: 'small', edge: false, name: 'Small search, no edge: 6 MA variants', cfg: s => ({ ...base, seed: 3500 + s, trend: 0, gridN: 4 }) },
  { id: 'massive', edge: false, name: 'Large search, no edge: 324 momentum variants', cfg: s => ({ ...base, seed: 4000 + s, trend: 0, family: 'tsmom', gridN: 18 }) },
  { id: 'short_null', edge: false, name: 'Short history (3 yrs), no edge', cfg: s => ({ ...base, seed: 5000 + s, trend: 0, years: 3 }) },
  { id: 'short_edge', edge: true, name: 'Short history (3 yrs), trend 35%/yr', cfg: s => ({ ...base, seed: 6000 + s, trend: 0.35, years: 3 }) },
  { id: 'long_weak', edge: true, name: 'Long history (25 yrs), trend 15%/yr', cfg: s => ({ ...base, seed: 7000 + s, trend: 0.15, years: 25 }) },
  { id: 'corr_high', edge: false, name: 'High correlation, no edge: 10 clusters × 10 (ρ 0.95)', cfg: s => arr(8000 + s, 10, 10, 0.95), truthN: 10 },
  { id: 'corr_low', edge: false, name: 'Low correlation, no edge: 50 independent variants', cfg: s => arr(8500 + s, 50, 1, 0) , truthN: 50 },
  { id: 'heavy', edge: false, name: 'Heavy tails, no edge: 50 Student-t(3) variants', cfg: s => arr(9500 + s, 50, 1, 0, 't3') },
  { id: 'posskew', edge: false, name: 'Positive skew, no edge: 50 lottery-like variants', cfg: s => arr(9700 + s, 50, 1, 0, 'posskew') },
  { id: 'negskew', edge: false, name: 'Negative skew, no edge: 50 short-vol-like variants', cfg: s => arr(9000 + s, 50, 1, 0, 'negskew') },
];

const out = {};
const t0 = Date.now();
for (const sc of scenarios) {
  const acc = { plateau: 0, naive: 0, dsrA: 0, dsrC: 0, dsrK: 0, dsrRaw: 0, rc: 0, spa: 0, boot: 0, pboHigh: 0, oosPos: 0, nEff: [], implied: [], verdict: { survives: 0, fragile: 0, unproven: 0, luck: 0 }, psrNormal: 0, sr: 0 };
  for (let s = 1; s <= n; s++) {
    const r = E.analyze(sc.cfg(s));
    if (!r.ok) throw new Error(sc.id + ': ' + JSON.stringify(r.report.errors));
    acc.plateau += r.landscape && r.landscape.cls === 'stable plateau' ? 1 : 0;
    acc.naive += r.psr0 >= 0.95; acc.dsrA += r.dsr.aggressive.dsr >= 0.95; acc.dsrC += r.dsr.central.dsr >= 0.95; acc.dsrK += r.dsr.conservative.dsr >= 0.95;
    acc.dsrRaw += r.dsr.raw.dsr >= 0.95; acc.rc += r.rc.p <= 0.05; acc.spa += r.spa.pConsistent <= 0.05; acc.boot += r.haircut.bootstrap.pAdj <= 0.05;
    acc.pboHigh += r.cscv.pbo >= 0.5; acc.oosPos += r.oos ? r.oos.srAnn > 0 : 0; acc.verdict[r.verdict.key]++;
    acc.nEff.push([r.eff.aggressive, r.eff.central, r.eff.conservative]); acc.implied.push(r.eff.implied); acc.sr += r.winner.is.srAnn;
    // PSR ignoring the higher moments (normal assumption) — to show what the skew/kurtosis terms buy.
    acc.psrNormal += S.psr(r.winner.is.sr, 0, r.T, 0, 3) >= 0.95;
  }
  const med = a => S.quantile(a, 0.5);
  out[sc.id] = {
    name: sc.name, seeds: n, truthN: sc.truthN || null, edge: sc.edge,
    verdictError: sc.edge ? acc.verdict.luck / n : (acc.verdict.survives + acc.verdict.fragile) / n,
    plateauShare: sc.id.startsWith('corr') || ['heavy', 'posskew', 'negskew'].includes(sc.id) ? null : acc.plateau / n,
    rates: { naivePSR: acc.naive / n, naivePSRnormal: acc.psrNormal / n, dsrAggressive: acc.dsrA / n, dsrCentral: acc.dsrC / n, dsrConservative: acc.dsrK / n, dsrRawN: acc.dsrRaw / n,
      realityCheck: acc.rc / n, spa: acc.spa / n, bootstrap: acc.boot / n, pboAtLeastHalf: acc.pboHigh / n, oosPositive: acc.oosPos / n },
    verdicts: Object.fromEntries(Object.entries(acc.verdict).map(([k, v]) => [k, v / n])),
    nEffMedian: { aggressive: med(acc.nEff.map(x => x[0])), central: med(acc.nEff.map(x => x[1])), conservative: med(acc.nEff.map(x => x[2])), implied: med(acc.implied) },
    meanWinnerSharpe: acc.sr / n,
  };
  console.log(`${sc.id.padEnd(11)} ${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(out[sc.id].rates), JSON.stringify(out[sc.id].verdicts));
}
const dir = path.join(__dirname, '..', 'calibration');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ seedsPerScenario: n, bootstrap: B, version: E.VERSION, results: out }, null, 2));
const P = v => v === null || v === undefined ? '—' : (100 * v).toFixed(0) + '%';
const md = ['| Scenario | Naive PSR | DSR aggr. | DSR central | DSR cons. | RC | SPA | Boot | PBO≥50% | Plateau | Survives | Fragile | Not proven | Luck | Verdict error | N_eff aggr./central/cons./implied |', '|---|' + '---|'.repeat(15)];
for (const [id, r] of Object.entries(out)) md.push(`| ${r.name} | ${P(r.rates.naivePSR)} | ${P(r.rates.dsrAggressive)} | ${P(r.rates.dsrCentral)} | ${P(r.rates.dsrConservative)} | ${P(r.rates.realityCheck)} | ${P(r.rates.spa)} | ${P(r.rates.bootstrap)} | ${P(r.rates.pboAtLeastHalf)} | ${P(r.plateauShare)} | ${P(r.verdicts.survives)} | ${P(r.verdicts.fragile)} | ${P(r.verdicts.unproven)} | ${P(r.verdicts.luck)} | ${P(r.verdictError)} | ${[r.nEffMedian.aggressive, r.nEffMedian.central, r.nEffMedian.conservative, r.nEffMedian.implied].map(v => v.toFixed(1)).join(' / ')}${r.truthN ? ` (truth ${r.truthN})` : ''} |`);
fs.writeFileSync(path.join(dir, 'results.md'), md.join('\n') + '\n\nVerdict error: in no-edge rows the share of Survives + Fragile verdicts (a claim of evidence that is false); in edge rows the share of Most likely luck verdicts (a real edge dismissed). Not proven is never counted as an error: it is the honest answer when power is low.\n');
console.log('done in', ((Date.now() - t0) / 1000).toFixed(0), 's');
