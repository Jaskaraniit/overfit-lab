// v3: research analytics, protocol/audit layer, lockbox hardening, DSR extremes and UI-state independence.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stats.js');
const E = require('../engine.js');
const RS = require('../research.js');
const P = require('../protocol.js');
const V = require('../verdict.js');
const Rp = require('../report.js');
const F = require('../fool.js');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
const SYN = { source: 'synthetic', years: 6, oosYears: 1, lockYears: 1, vol: 0.18, trend: 0, regimeDays: 150, family: 'macross', gridN: 6, costBps: 2, longShort: true, S: 8, B: 120, seed: 11 };

// ---------------------------------------------------------------- DSR extremes
test('DSR is finite and in [0,1] at extreme inputs', () => {
  for (const [sr, T, sk, ku, N, Vv] of [[0.5, 30, 0, 3, 2, 1 / 29], [0.2, 30, -3, 30, 1e9, 1 / 29], [-0.3, 500, 3, 30, 1e6, 0.002], [3, 5000, -3, 50, 10, 1e-4], [0, 1e6, 0, 3, 1e9, 1e-6]]) {
    const d = S.dsrExact(sr, T, sk, ku, N, Vv).dsr;
    assert.ok(Number.isFinite(d) && d >= 0 && d <= 1, JSON.stringify([sr, T, sk, ku, N, d]));
  }
  assert.ok(S.expectedMaxSRExact(1e9, 1) > S.expectedMaxSRExact(1e6, 1));
  close(S.expectedMaxSRExact(1e9, 1), Math.sqrt(2 * Math.log(1e9)) - (Math.log(Math.log(1e9)) + Math.log(4 * Math.PI) - 2 * 0.5772156649) / (2 * Math.sqrt(2 * Math.log(1e9))), 0.05, 'Gumbel asymptotics at N=1e9');
});
test('DSR: short histories give weak evidence even for large Sharpe ratios', () => {
  const sr = 2 / Math.sqrt(252);
  assert.ok(S.dsrExact(sr, 63, 0, 3, 20, 1 / 62).dsr < S.dsrExact(sr, 2520, 0, 3, 20, 1 / 2519).dsr);
  assert.ok(S.dsrExact(sr, 63, 0, 3, 20, 1 / 62).dsr < 0.95);
});
test('DSR: negative skew and high kurtosis lower the evidence for a positive Sharpe', () => {
  const a = S.dsrExact(0.08, 1500, 0, 3, 20, 1 / 1499).dsr, b = S.dsrExact(0.08, 1500, -2, 3, 20, 1 / 1499).dsr, c = S.dsrExact(0.08, 1500, 0, 25, 20, 1 / 1499).dsr;
  assert.ok(b < a && c < a);
});
test('paper closed form and exact expected maximum stay close for large N, and the paper example still reproduces', () => {
  for (const N of [50, 1000, 1e5]) assert.ok(Math.abs(S.expectedMaxSR(N, 1) / S.expectedMaxSRExact(N, 1) - 1) < 0.03, 'N=' + N);
  close(S.dsr(2.5 / Math.sqrt(250), 1250, -3, 10, 100, 0.5 / 250).dsr, 0.9004, 2e-3);
});

// ---------------------------------------------------------------- research.js
test('cost curve: current level equals the net Sharpe, zero cost the gross, and Sharpe falls with cost', () => {
  const r = E.analyze({ ...SYN, costBps: 5 });
  const cur = r.costs.rows.find(x => x.current);
  close(cur.winnerSR, r.winner.is.srAnn, 1e-9);
  close(r.costs.rows[0].winnerSR, r.grossSR, 1e-9);
  for (let k = 1; k < r.costs.rows.length; k++) assert.ok(r.costs.rows[k].winnerSR <= r.costs.rows[k - 1].winnerSR + 1e-12);
  const be = r.costs.breakEvenSharpe;
  if (Number.isFinite(be.at) && !be.below) { const k = r.costs.rows.findIndex(x => x.bps >= be.at); assert.ok(r.costs.rows[k].winnerSR <= 0 && r.costs.rows[k - 1].winnerSR > 0); }
});
test('landscape classification: plateau, narrow peak, random surface, no positive region; Moran on a checkerboard is -1', () => {
  const grid = f => { const c = []; for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) c.push({ i, j, v: f(i, j) }); return c; };
  const plateau = RS.landscape(grid((i, j) => 1 - 0.02 * ((i - 4) ** 2 + (j - 4) ** 2)), 9, 9, 4, 4);
  assert.equal(plateau.cls, 'stable plateau'); assert.ok(plateau.score >= 70);
  const R = E.rng(3);
  const spikeVals = grid((i, j) => (i === 4 && j === 4 ? 2 : 0.1 + 0.01 * (i + j)));
  assert.equal(RS.landscape(spikeVals, 9, 9, 4, 4).cls, 'narrow peak');
  const noise = grid(() => R.normal()); let wi = 0, wj = 0, wv = -Infinity; for (const c of noise) if (c.v > wv) { wv = c.v; wi = c.i; wj = c.j; }
  assert.equal(RS.landscape(noise, 9, 9, wi, wj).cls, 'unstable / random landscape');
  assert.equal(RS.landscape(grid(() => -1), 9, 9, 4, 4).cls, 'no positive region');
  close(RS.landscape(grid((i, j) => ((i + j) % 2 ? 1 : -1)), 9, 9, 0, 1).moran, -1, 1e-9);
});
test('regime labels are causal: changing later market data never changes an earlier label', () => {
  const R = E.rng(5), n = 1200;
  const mkt = Float64Array.from({ length: n }, () => 0.01 * R.normal());
  const strat = Float64Array.from({ length: n }, () => 0.01 * R.normal());
  const a = RS.regimes(strat, mkt, 252);
  const m2 = Float64Array.from(mkt); for (let t = 800; t < n; t++) m2[t] = -0.05;
  const b = RS.regimes(strat, m2, 252);
  for (const k of ['trend', 'vol', 'stress']) for (let t = 0; t <= 800; t++) assert.equal(a.labels[k][t], b.labels[k][t], `${k} t=${t}`);
  const up = RS.regimes(strat, Float64Array.from({ length: n }, () => 0.002), 252);
  assert.ok(up.labels.trend.slice(200).every(x => x === 'bull'));
  assert.ok(a.table.reduce((s, x) => s + (['bull', 'bear'].includes(x.regime) ? x.n : 0), 0) === n - 126);
});
test('rolling statistics equal direct computation', () => {
  const R = E.rng(9), n = 600, W = 50;
  const x = Float64Array.from({ length: n }, () => 0.01 * R.normal() + 0.0005), m = Float64Array.from({ length: n }, () => 0.01 * R.normal());
  const ro = RS.rolling(x, m, null, W, 252);
  const t = 400, win = x.subarray(t - W + 1, t + 1), mw = m.subarray(t - W + 1, t + 1);
  close(ro.sharpe[t], S.sharpe(win) * Math.sqrt(252), 1e-9);
  const L = S.linreg(Array.from(mw), Array.from(win)); close(ro.beta[t], L.slope, 1e-9);
  assert.equal(ro.sharpe[W - 2], null);
});
test('Newey-West alpha recovers a known alpha and beta', () => {
  const R = E.rng(12), n = 5000;
  const x = Float64Array.from({ length: n }, () => 0.01 * R.normal());
  const y = x.map(v => 0.0008 + 1.5 * v + 0.005 * R.normal());
  const a = RS.nwAlpha(y, x, 5);
  close(a.beta, 1.5, 0.02); close(a.alpha, 0.0008, 0.0002); assert.ok(a.tAlpha > 6);
});
test('trial sensitivity: break-even N is where DSR crosses 95% and DSR falls with N', () => {
  const sr = 1.2 / Math.sqrt(252), T = 2520, V = 1 / 2519;
  const s = RS.trialSensitivity(sr, T, 0, 3, V, { raw: 100 });
  for (let k = 1; k < s.grid.length; k++) assert.ok(s.grid[k].dsr <= s.grid[k - 1].dsr + 1e-12);
  close(S.dsrExact(sr, T, 0, 3, s.breakEven.n, V).dsr, 0.95, 1e-6);
  assert.equal(RS.trialSensitivity(0.001, T, 0, 3, V, { raw: 10 }).breakEven.never, true);
});
test('alternate universes: matches the exact formula for independent variants, correlation shrinks the maximum, seeds reproduce', () => {
  const a = RS.parametricNull({ sims: 6000, N: 50, T: 2520, rho: 0, seed: 4 });
  close(a.mean, a.expectedMaxIndependent, 0.02);
  const b = RS.parametricNull({ sims: 6000, N: 50, T: 2520, rho: 0.9, seed: 4 });
  assert.ok(b.mean < a.mean - 0.3);
  assert.deepEqual(RS.parametricNull({ sims: 200, N: 20, T: 500, rho: 0.3, seed: 9 }).maxima, RS.parametricNull({ sims: 200, N: 20, T: 500, rho: 0.3, seed: 9 }).maxima);
  const t = RS.parametricNull({ sims: 40, N: 10, T: 300, rho: 0.2, seed: 2, dist: 't4' }); assert.equal(t.path, true); assert.ok(t.maxima.every(Number.isFinite));
  const s = RS.parametricNull({ sims: 40, N: 10, T: 300, rho: 0.2, seed: 2, dist: 'skew' }); assert.ok(s.maxima.every(Number.isFinite));
  assert.throws(() => RS.parametricNull({ sims: 5000, N: 10, T: 300, seed: 1 }, null, () => true), /cancelled/);
});
test('locate and Wilson interval', () => {
  const L = RS.locate(1, [0.5, 1, 2, 0.2]);
  close(L.p, 3 / 5, 1e-12); close(L.percentile, 0.5, 1e-12);
  const [lo, hi] = RS.wilson(5, 100); assert.ok(lo < 0.05 && hi > 0.05 && lo > 0.01 && hi < 0.12);
});

// ---------------------------------------------------------------- engine v3
test('analysis output: waterfall, series, unseen evidence, lockbox preview without performance', () => {
  const r = E.analyze({ ...SYN, costBps: 5 });
  assert.ok(r.waterfall[0].value >= r.waterfall[1].value, 'costs can only lower the Sharpe');
  assert.equal(r.series.ret.length, r.split.nIS + r.split.nOOS);
  assert.equal(r.unseen.periods, r.split.nOOS); assert.equal(r.unseen.includesLockbox, false);
  assert.deepEqual(Object.keys(r.lockbox).sort(), ['preview', 'sealed', 'years']);
  assert.deepEqual(Object.keys(r.lockbox.preview).sort(), ['dataHash', 'endPeriod', 'periods', 'startPeriod']);
  const o = E.analyze({ ...SYN, costBps: 5, openLockbox: true });
  assert.equal(o.unseen.periods, o.split.nOOS + o.split.nLock);
  assert.equal(o.series.ret.length, o.split.total);
  assert.equal(o.lockbox.preview.dataHash, r.lockbox.preview.dataHash, 'preview hash identifies the same lockbox');
  assert.equal(r.methodology, E.METHODOLOGY);
});
test('lockbox cannot influence the winner: rewriting lockbox data leaves selection and in-sample statistics unchanged', () => {
  const u = E.simulateUniverse({ days: 2400, seed: 3, vol: 0.2, drift: 0.03, trend: 0.1, regimeDays: 120, assets: 2, corr: 0.4 });
  const mk = (alter) => {
    const lines = ['date,A,B']; const p = [100, 100]; const d = new Date(Date.UTC(2012, 0, 2));
    for (let i = 0; i < 2400; i++) { while (d.getUTCDay() % 6 === 0) d.setUTCDate(d.getUTCDate() + 1); for (let a = 0; a < 2; a++) p[a] *= Math.exp(alter && i > 2190 ? 0.03 * Math.sin(i) : u.logRets[a][i]); lines.push(d.toISOString().slice(0, 10) + ',' + p.map(x => x.toFixed(4)).join(',')); d.setUTCDate(d.getUTCDate() + 1); }
    return lines.join('\n');
  };
  const c = { source: 'prices', family: 'macross', gridN: 5, costBps: 2, longShort: true, oosFrac: 0.15, lockFrac: 0.1, B: 100, S: 8, todayMs: Date.UTC(2030, 0, 1) };
  const a = E.analyze({ ...c, csv: mk(false) }), b = E.analyze({ ...c, csv: mk(true) });
  assert.ok(a.ok && b.ok);
  assert.equal(a.best, b.best);
  assert.equal(Rp.resultDigest(a), Rp.resultDigest(b));
  assert.notEqual(a.lockbox.preview.dataHash, b.lockbox.preview.dataHash, 'the lockbox did change');
});
test('a search run after the lockbox was opened by another configuration fails the lockbox check, sealed or not', () => {
  const r = E.analyze({ ...SYN, history: { lockboxOpens: 1, lockboxOpenedByOther: true, configsOnDataset: 2, variantsOnDataset: 21 } });
  const c = r.checks.find(x => x.id === 'lockbox_state');
  assert.equal(c.status, 'fail'); assert.match(c.title, /after the lockbox/);
  assert.equal(r.verdict.key, 'unproven');
});
test('changing unrelated UI state cannot change statistical results', () => {
  const a = E.analyze(SYN), b = E.analyze({ ...SYN, theme: 'dark', view: 'landscape', mode: 'auditor', lsView: 'surface', paletteOpen: true });
  assert.equal(Rp.resultDigest(a), Rp.resultDigest(b));
  assert.equal(Rp.experimentId(E.VERSION, a.dataset.hash, a.cfg, E.METHODOLOGY), Rp.experimentId(E.VERSION, b.dataset.hash, b.cfg, E.METHODOLOGY));
});
test('red team: twenty documented attacks (v4), valid statuses, deterministic', () => {
  const a = E.redTeam(SYN, { shuffles: 8 }), b = E.redTeam(SYN, { shuffles: 8 });
  assert.equal(a.tests.length, 20); // v3 had 12; v4 adds slippage, best/worst year, universe, rebalance, longer, purged, weighting
  for (const t of a.tests) { assert.ok(['pass', 'warn', 'fail', 'n/a'].includes(t.status)); assert.ok(t.attack && t.detail && t.rule && t.method, t.id); }
  assert.deepEqual(a.tests.map(t => [t.status, t.value]), b.tests.map(t => [t.status, t.value]));
  assert.equal(Object.values(a.counts).reduce((x, y) => x + y, 0), 20);
});
test('red team on uploaded variants marks price-dependent attacks as not applicable', () => {
  const R = E.rng(8); const lines = ['a,b,c,d'];
  for (let i = 0; i < 1500; i++) lines.push([0, 1, 2, 3].map(() => (0.01 * R.normal()).toFixed(6)).join(','));
  const rt = E.redTeam({ source: 'variants', csv: lines.join('\n'), B: 100, S: 8, todayMs: Date.UTC(2030, 0, 1) }, { shuffles: 5 });
  for (const id of ['perturb', 'costs', 'shuffle', 'regimes', 'beta']) assert.equal(rt.tests.find(t => t.id === id).status, 'n/a', id);
});

// ---------------------------------------------------------------- protocol & audit
const spec0 = P.protocolSpec({ source: 'synthetic', family: 'macross', gridN: 6, costBps: 2, longShort: true, metric: 'sharpe', years: 6, oosYears: 1, lockYears: 1, assets: 1 }, 'h1', { xs: [3, 5], ys: [20, 50] });
test('protocol: deterministic hash, verification, and tamper detection', () => {
  const a = P.freezeProtocol(spec0, 'H1: trend', '2026-12-19T00:00:00+00:00'), b = P.freezeProtocol(spec0, 'H1: trend', 'another time');
  assert.equal(a.hash, b.hash); assert.match(a.id, /^PR-[0-9A-F]{10}$/);
  assert.ok(P.verifyProtocol(a));
  assert.ok(!P.verifyProtocol({ ...a, spec: { ...a.spec, costBps: 0 } }));
  assert.notEqual(P.freezeProtocol(spec0, 'H2').hash, a.hash);
});
test('protocol comparison exposes every deviation', () => {
  const p = P.freezeProtocol(spec0, 'h');
  const same = P.compareProtocol(p, spec0, { opens: 0 }, 0); assert.equal(same.ok, true);
  const changed = P.compareProtocol(p, { ...spec0, selectionMetric: 'calmar', costBps: 0 }, { opens: 2 }, 3);
  const labels = changed.deviations.map(d => d.field).sort();
  assert.deepEqual(labels, ['costBps', 'lockbox', 'selectionMetric']);
  assert.equal(changed.late, true);
  assert.equal(changed.rows.find(r => r.field === 'timing').status, 'late');
  const tampered = P.compareProtocol({ ...p, hypotheses: 'edited later' }, spec0, { opens: 0 }, 0);
  assert.ok(tampered.deviations.some(d => d.field === 'integrity'));
});
test('search budget arithmetic', () => {
  const b = P.searchBudget({ configs: 3, variants: 300 }, { families: 3, metrics: 2, extraVariants: 50 }, { N: 100, nEff: 10 });
  assert.equal(b.declared.multiplier, 6); assert.equal(b.declared.lower, 350); assert.equal(b.declared.upper, 1850);
  close(b.declared.nEffUpper, 185, 1e-9);
  assert.equal(P.searchBudget({ configs: 1, variants: 0 }, null, { N: 100, nEff: 10 }).declared, null);
});
test('evidence scores follow their documented rules', () => {
  const r = E.analyze(SYN);
  const s0 = P.evidenceScores(r, {});
  assert.equal(s0.reproducibility, 50); assert.equal(s0.disclosure, 100 - 40 - 20);
  const fails = r.checks.filter(c => c.status === 'fail').length, warns = r.checks.filter(c => c.status === 'warn').length;
  assert.equal(s0.integrity, Math.max(0, 100 - 40 * fails - 10 * warns));
  const s1 = P.evidenceScores(r, { reproduced: true, protocol: { late: false, deviations: 0 }, declared: { x: 1 }, configs: 1 });
  assert.equal(s1.reproducibility, 100); assert.equal(s1.disclosure, 100);
  const rt = { tests: [{ status: 'pass' }, { status: 'warn' }, { status: 'fail' }, { status: 'n/a' }] };
  assert.equal(P.evidenceScores(r, { redTeam: rt }).robustness, 50);
  for (const k of ['selection', 'oos', 'robustness', 'integrity', 'reproducibility', 'disclosure']) assert.ok(s0[k] >= 0 && s0[k] <= 100, k);
  // log-evidence scale: p = 5% maps to 43, 1% to 67, 0.1% to 100
  const fake = { ...r, dsr: { ...r.dsr, central: { ...r.dsr.central, dsr: 0.95 } }, spa: { ...r.spa, pConsistent: 0.05 }, haircut: { ...r.haircut, bootstrap: { ...r.haircut.bootstrap, pAdj: 0.05 } } };
  assert.equal(P.evidenceScores(fake, {}).selection, 43);
  const strong = { ...fake, dsr: { ...r.dsr, central: { ...r.dsr.central, dsr: 0.9999 } }, spa: { ...r.spa, pConsistent: 0.0001 }, haircut: { ...r.haircut, bootstrap: { ...r.haircut.bootstrap, pAdj: 0.0001 } } };
  assert.equal(P.evidenceScores(strong, {}).selection, 100);
});
test('audit verdict paths', () => {
  const ok = { checks: [{ status: 'pass', title: 'x' }], reproduced: true, protocol: { deviations: [], late: false }, declared: true, lockboxSealed: false };
  assert.equal(P.auditVerdict(ok).verdict, 'PASS');
  assert.equal(P.auditVerdict({ ...ok, lockboxSealed: true }).verdict, 'CONDITIONAL');
  assert.equal(P.auditVerdict({ ...ok, protocol: null }).verdict, 'CONDITIONAL');
  assert.equal(P.auditVerdict({ ...ok, reproduced: undefined }).verdict, 'CONDITIONAL');
  assert.equal(P.auditVerdict({ ...ok, reproduced: false }).verdict, 'FAIL');
  assert.equal(P.auditVerdict({ ...ok, protocol: { deviations: [{ label: 'Selection metric' }], late: false } }).verdict, 'FAIL');
  assert.equal(P.auditVerdict({ ...ok, checks: [{ status: 'fail', title: 'Look-ahead detected' }] }).verdict, 'FAIL');
  assert.equal(P.auditVerdict({ ...ok, recordIntegrity: false }).verdict, 'FAIL');
});
test('exported records carry an integrity hash that detects tampering', () => {
  const r = E.analyze(SYN), rec = Rp.experimentRecord(r);
  assert.ok(P.recordIntegrity(rec));
  const back = JSON.parse(JSON.stringify(rec)); assert.ok(P.recordIntegrity(back));
  back.validation.dsr.central.dsr = 0.99; assert.ok(!P.recordIntegrity(back));
  const html = Rp.reportHTML(r);
  const emb = JSON.parse(html.match(/<script type="application\/json" id="experiment">([\s\S]*?)<\/script>/)[1]);
  assert.ok(P.recordIntegrity(emb));
  assert.equal(rec.methodologyVersion, E.METHODOLOGY);
});

// ---------------------------------------------------------------- verdict epistemics
test('verdict distinguishes evidence of skill, insufficient evidence and evidence against', () => {
  const base = { dsrCentral: 0.99, dsrConservative: 0.98, dsrAggressive: 0.995, spaP: 0.01, rcP: 0.01, bootP: 0.01, pbo: 0.2, metricAgreement: 1, oosSR: 0.8, lockbox: { sealed: false, srAnn: 0.5 }, checks: [], unseen: { psr0: 0.9 } };
  assert.equal(V.decide(base).epistemic.key, 'skill');
  assert.equal(V.decide({ ...base, dsrCentral: 0.7, dsrConservative: 0.6, spaP: 0.08, bootP: 0.09 }).epistemic.key, 'insufficient');
  assert.equal(V.decide({ ...base, dsrCentral: 0.3, spaP: 0.5, bootP: 0.5 }).epistemic.key, 'against');
  const neg = V.decide({ ...base, dsrCentral: 0.7, dsrConservative: 0.6, spaP: 0.08, bootP: 0.09, unseen: { psr0: 0.01 } });
  assert.equal(neg.key, 'unproven'); assert.equal(neg.epistemic.key, 'against');
  assert.match(neg.epistemic.text, /not proof/);
});

// ---------------------------------------------------------------- fool
test('fool simulator: costs lower the true Sharpe of the pick; PBO stays a probability', () => {
  const p = { N: 300, years: 5, rho: 0.3, structure: 'factor', edge: 0.05, noise: 0.15, edgeFrac: 0.2, assets: 1, reopt: 0, metric: 'sharpe', seed: 3, reps: 200 };
  const a = F.simulate(p), b = F.simulate({ ...p, costBps: 30, turnover: 20 });
  assert.ok(b.last.truth < a.last.truth);
  for (const c of a.curve) if (c.pbo !== null) assert.ok(c.pbo >= 0 && c.pbo <= 1);
});
