// Engine, pipeline and property tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stats.js');
const E = require('../engine.js');
const Rp = require('../report.js');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
const SYN = { source: 'synthetic', years: 6, oosYears: 1, lockYears: 1, vol: 0.18, trend: 0, regimeDays: 150, family: 'macross', gridN: 6, costBps: 2, longShort: true, S: 8, B: 120, seed: 11 };

test('RNG is deterministic and roughly standard normal; Student-t(6) has unit variance and fat tails', () => {
  const a = E.rng(42), b = E.rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
  const R = E.rng(1);
  const m = S.moments(Array.from({ length: 20000 }, () => R.normal()));
  close(m.mean, 0, 0.03); close(m.std, 1, 0.03); close(m.kurt, 3, 0.15);
  const mt = S.moments(Array.from({ length: 60000 }, () => R.studentT(6)));
  close(mt.std, 1, 0.04); assert.ok(mt.kurt > 4);
});

test('synthetic market hits its volatility target; universes share a factor', () => {
  const mk = E.simulateMarket({ days: 252 * 40, seed: 5, vol: 0.2, drift: 0, trend: 0, regimeDays: 100 });
  close(S.moments(mk.logRet).std * Math.sqrt(252), 0.2, 0.03);
  const u = E.simulateUniverse({ days: 5000, seed: 3, vol: 0.2, trend: 0, regimeDays: 100, assets: 3, corr: 0.5 });
  const C = S.corrMatrix(u.logRets);
  close(C[1], 0.5, 0.06); close(C[5], 0.5, 0.06);
});

test('single-asset variant returns equal the documented formula', () => {
  const mk = E.simulateMarket({ days: 900, seed: 2, vol: 0.2, drift: 0, trend: 0, regimeDays: 100 });
  const sw = E.sweep(mk.logRet, { family: 'macross', gridN: 3, costBps: 5, longShort: true });
  const prep = E.prepAsset(mk.logRet), fam = E.FAMILIES.macross;
  const t = sw.trials[1];
  const pos = fam.signal(prep.lp, prep.P, t.x, t.y, true, prep.sig, prep.Q);
  for (let k = 0; k < 200; k++) {
    const tt = k + sw.warm;
    close(t.ret[k], pos[tt - 1] * prep.simple[tt] - 5e-4 * Math.abs(pos[tt - 1] - pos[tt - 2]), 1e-15);
  }
});

test('no look-ahead: changing future returns never changes an earlier position (every family)', () => {
  for (const family of ['macross', 'tsmom', 'meanrev']) {
    const mk = E.simulateMarket({ days: 1500, seed: 9, vol: 0.2, drift: 0, trend: 0, regimeDays: 100 });
    const cut = 1100;
    const alt = Float64Array.from(mk.logRet); for (let t = cut; t < alt.length; t++) alt[t] = -alt[t] * 3;
    const g = E.FAMILIES[family].grid(4);
    const p1 = E.prepAsset(mk.logRet), p2 = E.prepAsset(alt);
    for (const x of g.xs) for (const y of g.ys) {
      if (!g.valid(x, y)) continue;
      const a = E.FAMILIES[family].signal(p1.lp, p1.P, x, y, true, p1.sig, p1.Q);
      const b = E.FAMILIES[family].signal(p2.lp, p2.P, x, y, true, p2.sig, p2.Q);
      for (let t = 0; t < cut; t++) assert.equal(a[t], b[t], `${family} ${x}/${y} t=${t}`);
    }
  }
});

test('alternating returns cannot be harvested (no same-bar trading)', () => {
  const T = 1500;
  const lr = Float64Array.from({ length: T }, (_, t) => (t % 2 ? -0.01 : 0.01));
  const sw = E.sweep(lr, { family: 'macross', gridN: 4, costBps: 0, longShort: true });
  for (const tr of sw.trials) assert.ok(Math.abs(S.moments(tr.ret).mean) < 0.0105, tr.label);
});

test('portfolio: weights never exceed gross 1, costs equal cost x turnover, inverse-vol tilts to calm assets', () => {
  const u = E.simulateUniverse({ days: 1600, seed: 4, vol: 0.2, trend: 0.2, regimeDays: 100, assets: 4, corr: 0.3 });
  u.logRets[0] = u.logRets[0].map(v => v * 3); // one volatile asset
  for (const weighting of ['equal', 'invvol']) {
    const a = E.sweep(u.logRets, { family: 'tsmom', gridN: 3, costBps: 0, longShort: true, weighting });
    const b = E.sweep(u.logRets, { family: 'tsmom', gridN: 3, costBps: 10, longShort: true, weighting });
    a.trials.forEach((t, k) => {
      for (let i = 0; i < t.ret.length; i++) {
        assert.ok(t.gross[i] <= 1 + 1e-6);
        close(t.ret[i] - b.trials[k].ret[i], 1e-3 * t.turn[i], 1e-6);
      }
    });
  }
  const eq = E.sweep(u.logRets, { family: 'tsmom', gridN: 3, costBps: 0, longShort: true, weighting: 'equal' }).trials[0];
  const iv = E.sweep(u.logRets, { family: 'tsmom', gridN: 3, costBps: 0, longShort: true, weighting: 'invvol' }).trials[0];
  assert.ok(S.moments(iv.ret).std < S.moments(eq.ret).std, 'inverse-vol lowers portfolio volatility here');
});

test('pipeline is deterministic: same config, same digest and ID; other seed, other digest', () => {
  const a = E.analyze(SYN), b = E.analyze(SYN), c = E.analyze({ ...SYN, seed: 12 });
  assert.equal(Rp.resultDigest(a), Rp.resultDigest(b));
  assert.equal(Rp.experimentRecord(a).id, Rp.experimentRecord(b).id);
  assert.notEqual(Rp.resultDigest(a), Rp.resultDigest(c));
  assert.doesNotThrow(() => structuredClone(a));
});

test('pipeline output is internally coherent', () => {
  const r = E.analyze({ ...SYN, gridN: 8, metric: 'sharpe' });
  assert.ok(r.ok);
  assert.equal(r.T, r.split.nIS);
  assert.equal(r.split.nIS, 6 * 252); assert.equal(r.split.nOOS, 252); assert.equal(r.split.nLock, 252);
  assert.ok(r.dsr.central.dsr <= r.psr0 + 1e-12, 'deflation can only lower the probability');
  assert.ok(r.dsr.raw.dsr <= r.dsr.central.dsr + 1e-12);
  assert.ok(r.eff.aggressive <= r.eff.central + 1e-9 && r.eff.central <= r.eff.conservative + 1e-9);
  assert.ok(r.eff.conservative <= r.N + 1e-9 && r.eff.implied <= r.N + 1e-9);
  assert.ok(r.haircut.bootstrap.srAnn <= r.winner.is.srAnn + 1e-12);
  for (const p of [r.rc.p, r.spa.pConsistent, r.haircut.bootstrap.pAdj, r.cscv.pbo]) assert.ok(p >= 0 && p <= 1);
  assert.equal(r.cscv.splits, S.binom(r.cscv.S, r.cscv.S / 2));
  assert.equal(r.curves.length, r.N);
  assert.ok(['survives', 'fragile', 'unproven', 'luck'].includes(r.verdict.key));
  const best = r.variants.reduce((a, v) => v.is.srAnn > a.is.srAnn ? v : a);
  assert.equal(best.k, r.best, 'winner = best in-sample Sharpe');
});

test('selection metric changes the winner rule and the robustness table covers every metric', () => {
  for (const metric of ['sortino', 'calmar', 'cagr']) {
    const r = E.analyze({ ...SYN, metric });
    const key = { sortino: 'sortinoAnn', calmar: 'calmar', cagr: 'cagr' }[metric];
    const best = r.variants.reduce((a, v) => v.is[key] > a.is[key] ? v : a);
    assert.equal(best.k, r.best, metric);
    assert.equal(r.robustness.length, 4);
    assert.equal(r.robustness.find(x => x.metric === metric).winner, r.best);
  }
});

test('lockbox: sealed by default and never computed; opening changes nothing in sample', () => {
  const a = E.analyze(SYN), b = E.analyze({ ...SYN, openLockbox: true });
  assert.equal(a.lockbox.sealed, true);
  assert.equal(a.lockbox.srAnn, undefined);
  assert.equal(a.split.visible, a.split.nIS + a.split.nOOS);
  assert.equal(b.lockbox.sealed, false);
  assert.ok(Number.isFinite(b.lockbox.srAnn));
  assert.equal(a.best, b.best);
  assert.equal(a.dsr.central.dsr, b.dsr.central.dsr);
  assert.equal(a.cscv.pbo, b.cscv.pbo);
  assert.equal(a.rc.p, b.rc.p);
});

test('leakage checks pass on clean sweeps and catch a family that peeks at tomorrow', () => {
  const r = E.analyze(SYN);
  for (const id of ['lookahead', 'selection', 'overlap']) assert.equal(r.checks.find(c => c.id === id).status, 'pass', id);
  E.FAMILIES.leaky = { ...E.FAMILIES.macross, signal(lp, P, x, y) { const T = lp.length, pos = new Float64Array(T); for (let t = y; t < T - 1; t++) pos[t] = lp[t + 1] > lp[t] ? 1 : -1; return pos; } };
  try {
    const bad = E.analyze({ ...SYN, family: 'leaky' });
    assert.equal(bad.checks.find(c => c.id === 'lookahead').status, 'fail');
    assert.equal(bad.verdict.key, 'unproven', 'a failed leakage check caps the verdict');
  } finally { delete E.FAMILIES.leaky; }
});

test('repeated testing is flagged from the ledger history', () => {
  const r = E.analyze({ ...SYN, openLockbox: true, history: { lockboxOpens: 3, configsOnDataset: 23, variantsOnDataset: 4000 } });
  assert.equal(r.checks.find(c => c.id === 'lockbox_state').status, 'fail');
  assert.equal(r.checks.find(c => c.id === 'reoptimised').status, 'fail');
  assert.equal(r.dsr.session.n, 4000);
  assert.ok(r.dsr.session.dsr <= r.dsr.raw.dsr + 1e-12);
});

test('short test periods are flagged', () => {
  const r = E.analyze({ ...SYN, oosYears: 0.5, lockYears: 0 });
  assert.equal(r.checks.find(c => c.id === 'oos_length').status, 'warn');
  assert.equal(r.checks.find(c => c.id === 'lockbox_length').status, 'fail');
});

// ------------------------------------------------------------- properties --

function noiseTrials(seed, N, T, edge = 0) {
  const R = E.rng(seed);
  return Array.from({ length: N }, (_, j) => ({ label: 'v' + j, ret: Float64Array.from({ length: T }, () => 0.01 * R.normal() + (j === 0 ? edge : 0)) }));
}

test('property: searching more variants never strengthens the evidence for the same winner', () => {
  const base = noiseTrials(5, 10, 1500, 0.0015);
  const extra = noiseTrials(6, 60, 1500).map(t => ({ ...t, ret: t.ret.map(v => v - 0.0004) })); // worse, independent
  const a = E.analyze({ source: 'arrays', trials: base, B: 300, S: 8 });
  const b = E.analyze({ source: 'arrays', trials: [...base, ...extra], B: 300, S: 8 });
  assert.equal(a.best, 0); assert.equal(b.best, 0);
  assert.ok(b.dsr.central.dsr <= a.dsr.central.dsr + 1e-9, `DSR ${a.dsr.central.dsr} -> ${b.dsr.central.dsr}`);
  assert.ok(b.dsr.raw.dsr <= a.dsr.raw.dsr + 1e-9);
  assert.ok(b.haircut.bootstrap.pAdj >= a.haircut.bootstrap.pAdj - 0.02);
});

test('property: identical copies are not counted as independent trials', () => {
  const base = noiseTrials(7, 8, 1500, 0.0006);
  const dup = [...base, ...base.map(t => ({ label: t.label + 'b', ret: Float64Array.from(t.ret) })), ...base.map(t => ({ label: t.label + 'c', ret: Float64Array.from(t.ret) }))];
  const a = E.analyze({ source: 'arrays', trials: base, B: 300, S: 8 });
  const b = E.analyze({ source: 'arrays', trials: dup, B: 300, S: 8 });
  close(b.eff.central, a.eff.central, 0.05);
  close(b.eff.clusters, a.eff.clusters, 0);
  close(b.dsr.central.dsr, a.dsr.central.dsr, 0.01);
  assert.ok(b.dsr.raw.dsr < a.dsr.raw.dsr, 'the raw count would wrongly penalise the copies');
});

test('property: shuffling time destroys a genuine trend edge', () => {
  const mk = E.simulateUniverse({ days: 4000, seed: 13, vol: 0.15, trend: 0.4, regimeDays: 200, assets: 1 }).logRets[0];
  const R = E.rng(99), sh = Float64Array.from(mk);
  for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
  const best = lr => Math.max(...E.sweep(lr, { family: 'macross', gridN: 6, costBps: 0, longShort: true }).trials.map(t => S.sharpe(t.ret) * Math.sqrt(252)));
  const a = best(mk), b = best(sh);
  assert.ok(a > 1.0, `trend Sharpe ${a}`);
  assert.ok(b < a - 0.5, `shuffled Sharpe ${b} vs ${a}`);
});

test('property: on pure noise the verdict is rarely positive', () => {
  let pos = 0;
  for (let s = 1; s <= 12; s++) { const r = E.analyze({ ...SYN, seed: 500 + s, B: 150 }); if (r.verdict.key === 'survives') pos++; }
  assert.ok(pos <= 1, `survives on noise ${pos}/12`);
});

test('property: a strong real edge is usually detected', () => {
  let found = 0;
  for (let s = 1; s <= 8; s++) { const r = E.analyze({ ...SYN, years: 10, seed: 700 + s, trend: 0.4, B: 150 }); if (r.dsr.central.dsr >= 0.95 && r.spa.pConsistent <= 0.05) found++; }
  assert.ok(found >= 6, `detected ${found}/8`);
});

// -------------------------------------------------------- other sources --

test('price-file pipeline: multi-asset portfolio with OOS and lockbox fractions', () => {
  const u = E.simulateUniverse({ days: 1800, seed: 3, vol: 0.2, drift: 0.03, trend: 0.1, regimeDays: 120, assets: 3, corr: 0.4 });
  const lines = ['date,A,B,C']; const p = [100, 100, 100]; const d = new Date(Date.UTC(2015, 0, 5));
  for (let i = 0; i < 1800; i++) { while (d.getUTCDay() % 6 === 0) d.setUTCDate(d.getUTCDate() + 1); for (let a = 0; a < 3; a++) p[a] *= Math.exp(u.logRets[a][i]); lines.push(d.toISOString().slice(0, 10) + ',' + p.map(x => x.toFixed(3)).join(',')); d.setUTCDate(d.getUTCDate() + 1); }
  const r = E.analyze({ source: 'prices', csv: lines.join('\n'), family: 'tsmom', gridN: 5, costBps: 2, longShort: true, weighting: 'invvol', oosFrac: 0.2, lockFrac: 0.1, B: 100, S: 8, todayMs: Date.UTC(2030, 0, 1) });
  assert.ok(r.ok, JSON.stringify(r.report));
  assert.equal(r.names.length, 3);
  const avail = 1799 - r.split.warm;
  assert.equal(r.split.nLock, Math.round(avail * 0.1));
  assert.ok(r.winner.is.effPositions > 1);
});

test('variant-file pipeline and legacy helpers', () => {
  const R = E.rng(8); const lines = ['date,a,b,c,d'];
  const d = new Date(Date.UTC(2016, 0, 4));
  for (let i = 0; i < 1000; i++) { while (d.getUTCDay() % 6 === 0) d.setUTCDate(d.getUTCDate() + 1); lines.push(d.toISOString().slice(0, 10) + ',' + [0, 1, 2, 3].map(() => (0.01 * R.normal()).toFixed(6)).join(',')); d.setUTCDate(d.getUTCDate() + 1); }
  const csv = lines.join('\n');
  const r = E.analyze({ source: 'variants', csv, B: 100, S: 8, todayMs: Date.UTC(2030, 0, 1) });
  assert.ok(r.ok);
  assert.equal(r.N, 4);
  assert.equal(r.checks.find(c => c.id === 'lookahead').status, 'warn', 'look-ahead cannot be verified for uploaded returns');
  assert.equal(E.matrixFromCSV(csv).trials.length, 4);
  assert.throws(() => E.nullProcess({ source: 'variants', csv }, 5, 1), /bootstrap null/);
});

test('null research process: deterministic, sized, and the comparison p-value is (1 + #>=)/(M + 1)', () => {
  const a = E.nullProcess(SYN, 12, 77), b = E.nullProcess(SYN, 12, 77);
  assert.deepEqual(a.winnersSR, b.winnersSR);
  assert.equal(a.winners.length, 12);
  const c = E.compareToNull(1.0, [0.2, 0.5, 1.2, 0.9]);
  close(c.p, 2 / 5, 1e-12); close(c.percentile, 0.75, 1e-12);
  // a real-edge winner should sit high in a no-edge null
  const r = E.analyze({ ...SYN, years: 10, trend: 0.4, seed: 701, B: 100 });
  const n = E.nullProcess({ ...SYN, years: 10, seed: 701 }, 30, 5);
  assert.ok(E.compareToNull(r.winner.is.srAnn, n.winnersSR).percentile > 0.9);
});
