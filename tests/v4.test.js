/* v4 tests: purged/embargoed CSCV, step-down bootstrap, methods agreement,
 * new strategy family, pooled families, rebalancing, decaying edges, cost
 * model, regimes and rolling extensions, red-team additions, family and
 * portfolio analysis, the diligence layer (scores, degrees of freedom,
 * provenance, "what would convince me", credibility, auditor, pipeline),
 * protocol and record integrity, and the v4 report. */
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stats.js');
const E = require('../engine.js');
const RS = require('../research.js');
const P = require('../protocol.js');
const V = require('../verdict.js');
const G = require('../diligence.js');
const Rp = require('../report.js');

const SYN = { source: 'synthetic', years: 6, oosYears: 1, lockYears: 1, vol: 0.18, trend: 0, regimeDays: 150, family: 'macross', gridN: 6, costBps: 2, longShort: true, S: 8, B: 120, seed: 11 };
const cols = (seed, N, T, edges = []) => { const R = E.rng(seed); return Array.from({ length: N }, (_, j) => Float64Array.from({ length: T }, () => 0.01 * R.normal() + (edges.includes(j) ? 0.0012 : 0))); };
let cached = null; const base = () => (cached = cached || E.analyze(SYN));

// ------------------------------------------------------------------ purged CSCV
test('purged CSCV with purge = embargo = 0 reproduces standard CSCV exactly, for every metric', () => {
  const C = cols(5, 16, 1200);
  for (const m of ['sharpe', 'sortino', 'calmar', 'cagr']) {
    const a = S.cscvMetric(C, 10, m, 252), b = S.cscvPurged(C, 10, m, 252, {});
    assert.equal(a.pbo, b.pbo, m); assert.equal(a.splits, b.splits);
    assert.deepEqual(Array.from(a.logits), Array.from(b.logits), m);
  }
});
test('purging and embargo remove only in-sample observations, the more the larger they are', () => {
  const C = cols(6, 12, 1200);
  const a = S.cscvPurged(C, 10, 'sharpe', 252, { purge: 5 }), b = S.cscvPurged(C, 10, 'sharpe', 252, { purge: 5, embargo: 10 }), c = S.cscvPurged(C, 10, 'sharpe', 252, { purge: 20, embargo: 10 });
  assert.ok(a.trimmedShare > 0 && a.trimmedShare < b.trimmedShare && b.trimmedShare < c.trimmedShare);
  assert.equal(a.splits, S.binom(10, 5));
  assert.throws(() => S.cscvPurged(C, 10, 'sharpe', 252, { purge: 60, embargo: 10 }), /leave nothing/);
});
test('PBO comparison reports four designs and flags a change of conclusion', () => {
  const pc = S.pboComparison(cols(7, 14, 1400), 10, 'sharpe', 252, { threshold: 0.5 });
  assert.deepEqual(pc.designs.map(d => d.key), ['standard', 'purged', 'embargoed', 'both']);
  assert.equal(pc.disagree, new Set(pc.designs.map(d => d.pbo >= 0.5)).size > 1);
  assert.ok(pc.range[0] <= pc.range[1] && pc.purge >= 1 && pc.embargo >= 1);
  const forced = S.pboComparison(cols(7, 14, 1400), 10, 'sharpe', 252, { threshold: pc.designs[0].pbo + 1e-9 });
  if (pc.designs.some(d => d.pbo > pc.designs[0].pbo)) assert.equal(forced.disagree, true);
});

// ------------------------------------------------------------------ step-down bootstrap
test('step-down bootstrap: winner p equals the single-step p; adjusted p monotone in rank; finds planted edges', () => {
  const C = cols(5, 20, 1400, [0, 1, 2]);
  const boot = S.bootstrapMoments(C, 400, 11, 9), sr = C.map(c => S.sharpe(c));
  const w = sr.indexOf(Math.max(...sr));
  const st = S.stepdownBootstrap(boot, sr), hc = S.bootstrapHaircut(C, boot, sr, w);
  assert.equal(st.pAdj[w], hc.pAdj);
  for (let r = 1; r < st.order.length; r++) assert.ok(st.pAdj[st.order[r]] >= st.pAdj[st.order[r - 1]]);
  const sig = Array.from(st.pAdj).map((p, j) => p <= 0.05 ? j : -1).filter(j => j >= 0);
  assert.ok(sig.length >= 2 && sig.every(j => [0, 1, 2].includes(j)), JSON.stringify(sig));
});
test('step-down bootstrap under the null rarely rejects', () => {
  const C = cols(8, 20, 1200), boot = S.bootstrapMoments(C, 300, 11, 3), sr = C.map(c => S.sharpe(c));
  assert.ok(S.stepdownBootstrap(boot, sr).nSignificant <= 1);
});
test('methods agreement: unanimous or disagreeing, never forced', () => {
  assert.equal(S.methodsAgreement({ dsr: 0.99, rcP: 0.01, spaP: 0.01, stepP: 0.01 }).state, 'all significant');
  assert.equal(S.methodsAgreement({ dsr: 0.5, rcP: 0.3, spaP: 0.4, stepP: 0.5 }).state, 'none significant');
  const d = S.methodsAgreement({ dsr: 0.99, rcP: 0.2, spaP: 0.01, stepP: 0.08 });
  assert.equal(d.disagree, true); assert.equal(d.significant, 2);
});

// ------------------------------------------------------------------ verdict
const good = { dsrCentral: 0.99, dsrConservative: 0.98, spaP: 0.01, bootP: 0.01, pbo: 0.2, metricAgreement: 1, oosSR: 1, lockbox: { sealed: false, srAnn: 1 }, checks: [], unseen: { psr0: 0.99 }, methodsDisagree: false, pboPurged: 0.25, pboDisagree: false };
test('verdict: method disagreement or a purging-dependent PBO makes the verdict more cautious', () => {
  assert.equal(V.decide(good).key, 'survives');
  assert.equal(V.decide({ ...good, methodsDisagree: true }).key, 'fragile');
  assert.equal(V.decide({ ...good, pboDisagree: true }).key, 'fragile');
  assert.equal(V.decide({ ...good, pboPurged: 0.6 }).key, 'fragile');
});
test('verdict: exactly three fundamental epistemic states', () => {
  const keys = new Set();
  for (const e of [good, { ...good, methodsDisagree: true }, { ...good, dsrCentral: 0.7, dsrConservative: 0.6, spaP: 0.3, bootP: 0.3 }, { ...good, dsrCentral: 0.2, dsrConservative: 0.1, spaP: 0.6, bootP: 0.6 }, { ...good, unseen: { psr0: 0.01 }, dsrCentral: 0.6, spaP: 0.2, bootP: 0.2 }])
    keys.add(V.decide(e).epistemic.key);
  assert.deepEqual([...keys].sort(), ['against', 'insufficient', 'skill']);
  assert.match(V.decide({ ...good, methodsDisagree: true }).epistemic.text, /disagree/);
});

// ------------------------------------------------------------------ engine
test('volatility-timing family: causal (look-ahead check passes) and on the grid', () => {
  const r = E.analyze({ ...SYN, family: 'voltiming', gridN: 5 });
  assert.ok(r.ok); assert.equal(r.checks.find(c => c.id === 'lookahead').status, 'pass');
  assert.ok(r.landscape && r.N === 25);
});
test('pooled search across all families counts every family and has no landscape', () => {
  const r = E.analyze({ ...SYN, family: 'all', gridN: 5 });
  const n = E.availableFamilies({}, 1).reduce((a, k) => a + E.sweep(E.simulateUniverse({ days: 2500, seed: 1, vol: 0.2, trend: 0, regimeDays: 100 }).logRets, { family: k, gridN: 5 }).trials.length, 0);
  assert.equal(r.N, n); assert.equal(r.landscape, null);
  assert.equal(r.checks.find(c => c.id === 'lookahead').status, 'pass');
});
test('rebalance = 1 is identical to the default; slower rebalancing lowers turnover', () => {
  const u = E.simulateUniverse({ days: 1800, seed: 3, vol: 0.2, trend: 0.2, regimeDays: 120 }).logRets;
  const prep = u.map(E.prepAsset), f = E.FAMILIES.macross;
  const a = E.variantReturns(prep, f, 10, 50, { longShort: true, costBps: 2 }, 300), b = E.variantReturns(prep, f, 10, 50, { longShort: true, costBps: 2, rebalance: 1 }, 300), c = E.variantReturns(prep, f, 10, 50, { longShort: true, costBps: 2, rebalance: 21 }, 300);
  assert.deepEqual(Array.from(a.ret), Array.from(b.ret));
  const to = x => x.turn.reduce((s, v) => s + v, 0);
  assert.ok(to(c) < to(a));
});
test('decaying edge: data before the cut-off is identical, after it the trend is gone', () => {
  const o = { days: 2000, seed: 9, vol: 0.18, trend: 0.4, regimeDays: 150 };
  const a = E.simulateUniverse(o).logRets[0], b = E.simulateUniverse({ ...o, edgeFraction: 1 }).logRets[0], c = E.simulateUniverse({ ...o, edgeFraction: 0.5 }).logRets[0];
  assert.deepEqual(Array.from(a), Array.from(b));
  assert.deepEqual(Array.from(a.subarray(0, 1000)), Array.from(c.subarray(0, 1000)));
  assert.notDeepEqual(Array.from(a.subarray(1000)), Array.from(c.subarray(1000)));
});
test('analysis exposes purged PBO, step-down, agreement and cost model', () => {
  const r = base();
  assert.equal(r.pboCompare.designs.length, 4);
  assert.ok(r.stepdown.pWinner > 0 && r.stepdown.pWinner <= 1);
  assert.equal(r.agreement.rows.length, 4);
  assert.equal(r.costModel.total, 2);
  assert.ok(['explicit', 'net', 'selection', 'haircut'].every(k => r.waterfall.some(w => w.key === k)));
});

// ------------------------------------------------------------------ research.js
test('cost model: totals add up, square-root impact, single figure without a model', () => {
  const m = RS.costBreakdown({ commission: 1, fees: 0.5, spread: 2, slippage: 1, impactK: 0.1, dailyVolBps: 100, positionSize: 1e6, adv: 1e8 }, 0);
  assert.ok(Math.abs(m.total - (m.explicit + m.implicit)) < 0.02);
  assert.equal(m.explicit, 2.5);
  const m4 = RS.costBreakdown({ commission: 1, fees: 0.5, spread: 2, slippage: 1, impactK: 0.1, dailyVolBps: 100, positionSize: 4e6, adv: 1e8 }, 0);
  assert.ok(Math.abs(m4.impact / m.impact - 2) < 0.02);
  const s = RS.costBreakdown(null, 7); assert.equal(s.explicit, 7); assert.equal(s.implicit, 0); assert.equal(s.modelled, false);
});
test('regimes: recovery label is causal and conditional; table has CAGR, drawdown, hit rate, turnover', () => {
  const R = E.rng(4), T = 2000;
  const mkt = Float64Array.from({ length: T }, (_, t) => (t > 600 && t < 800 ? -0.004 : t >= 800 && t < 1000 ? 0.003 : 0) + 0.01 * R.normal());
  const strat = Float64Array.from({ length: T }, () => 0.008 * R.normal()), turn = Float64Array.from({ length: T }, () => 0.05);
  const a = RS.regimes(strat, mkt, 252, undefined, turn);
  const row = a.table.find(x => x.regime === 'recovery');
  assert.ok(row && row.n > 0 && Number.isFinite(row.cagr) && Number.isFinite(row.hit) && row.turnover > 0);
  const mkt2 = Float64Array.from(mkt); for (let t = 1500; t < T; t++) mkt2[t] = -0.05;
  const b = RS.regimes(strat, mkt2, 252);
  assert.deepEqual(a.labels.phase.slice(0, 1500), b.labels.phase.slice(0, 1500));
  assert.deepEqual(a.labels.trend.slice(0, 1500), b.labels.trend.slice(0, 1500));
});
test('rolling: alpha and hit rate are computed and bounded', () => {
  const R = E.rng(2), T = 800, m = Float64Array.from({ length: T }, () => 0.01 * R.normal()), x = m.map(v => 0.5 * v + 0.0004 + 0.005 * R.normal());
  const ro = RS.rolling(x, m, null, 126, 252);
  const hits = ro.hit.filter(v => v !== null), al = ro.alpha.filter(v => v !== null);
  assert.ok(hits.every(v => v >= 0 && v <= 1) && al.length === T - 125);
  assert.ok(Math.abs(ro.beta[T - 1] - 0.5) < 0.25);
});

// ------------------------------------------------------------------ families & portfolio
test('family comparison: every available family, pooled N is their sum, deterministic', () => {
  const c = { ...SYN, gridN: 5, B: 100 };
  const a = E.familyComparison(c), b = E.familyComparison(c);
  assert.equal(a.families.length, E.availableFamilies({}, 1).length);
  assert.equal(a.pooled.N, a.families.reduce((s, f) => s + f.N, 0));
  assert.ok(a.pooled.nEff >= Math.max(...a.families.map(f => f.nEff)) - 1e-9);
  assert.deepEqual(JSON.stringify(a.overall), JSON.stringify(b.overall));
  assert.throws(() => E.familyComparison({ source: 'arrays', trials: [] }), /prices or simulated/);
});
test('portfolio analysis: 2^K − 1 combinations, counting the strategy search lowers the DSR', () => {
  const p = E.portfolioAnalysis({ ...SYN, gridN: 5 });
  const K = p.strategies.length;
  assert.equal(p.search.combinations, Math.pow(2, K) - 1);
  assert.ok(p.search.best.dsrAll <= p.search.best.dsrCombos + 1e-12);
  assert.equal(p.corr.length, K * K);
  for (let i = 0; i < K; i++) assert.ok(Math.abs(p.corr[i * K + i] - 1) < 1e-3);
});

// ------------------------------------------------------------------ red team
test('red team v4 attacks have methods and deterministic results', () => {
  const rt = E.redTeam(SYN, { shuffles: 6 });
  for (const id of ['slippage', 'bestyear', 'worstyear', 'universe', 'rebalance', 'longer', 'purged', 'weighting']) {
    const t = rt.tests.find(x => x.id === id); assert.ok(t, id); assert.ok(t.method.length > 10, id);
  }
  assert.equal(Object.keys(E.ATTACK_METHODS).length, 20);
});

// ------------------------------------------------------------------ diligence layer
test('scores: six scores in [0, 100] with documented rules and explained changes', () => {
  const r = base(), dof = G.degreesOfFreedom({ cfg: SYN, N: r.N, experiments: [{ cfg: SYN }], allDatasets: 1 });
  const a = G.scores(r, { dof, configs: 1 }), b = G.scores(r, { dof, configs: 4, reproduced: true });
  for (const k of ['skill', 'robustness', 'oos', 'integrity', 'disclosure', 'reproducibility']) { assert.ok(a[k] >= 0 && a[k] <= 100, k); assert.ok(G.SCORE_RULES[k].length > 30, k); }
  const ch = G.explainChange(a, b);
  assert.deepEqual(ch.map(x => x.key).sort(), ['disclosure', 'reproducibility']);
  assert.ok(ch.every(x => x.reasons.length > 0));
});
test('degrees of freedom: declared beats observed, unknown widens the range, complexity monotone', () => {
  const d0 = G.degreesOfFreedom({ cfg: SYN, N: 20, experiments: [{ cfg: SYN }], allDatasets: 1 });
  assert.ok(d0.items.some(i => i.status === 'UNKNOWN'));
  assert.ok(d0.complexity.high >= d0.complexity.low);
  const d1 = G.degreesOfFreedom({ cfg: SYN, N: 20, experiments: [{ cfg: SYN }], allDatasets: 1, declared: { lookbacks: 4, reopt: 2, families: 3 } });
  assert.equal(d1.items.find(i => i.key === 'lookbacks').status, 'DECLARED');
  assert.equal(d1.unknown, 0);
  assert.ok(d1.complexity.low > d0.complexity.low);
  const d2 = G.degreesOfFreedom({ cfg: SYN, N: 20, experiments: [{ cfg: SYN }, { cfg: { ...SYN, metric: 'sortino' } }, { cfg: { ...SYN, costBps: 5 } }], allDatasets: 1 });
  assert.equal(d2.items.find(i => i.key === 'metrics').observed, 2);
  assert.ok(d2.bits.low > d0.bits.low);
});
test('"what would convince me" is derived from the actual weaknesses', () => {
  const r = base(), dof = G.degreesOfFreedom({ cfg: SYN, N: r.N, experiments: [{ cfg: SYN }] });
  const c = G.convince(r, { dof });
  const keys = c.map(x => x.key);
  assert.ok(keys.includes('lockbox') && keys.includes('protocol') && keys.includes('redteam') && keys.includes('repro'));
  if (r.dsr.central.dsr < 0.95) assert.ok(keys.includes('dsr'));
  const opened = E.analyze({ ...SYN, openLockbox: true });
  assert.ok(!G.convince(opened, { dof, protocol: { late: false }, reproduced: true, redTeam: { counts: { fail: 0 }, tests: [] } }).some(x => x.key === 'protocol' || x.key === 'repro'));
});
test('credibility quadrants and auditor checklist', () => {
  assert.equal(G.credibility({ robustness: 80, oos: 80, integrity: 100 }, null).quadrant, 'Credible');
  assert.equal(G.credibility({ robustness: 20, oos: 80, integrity: 100 }, null).quadrant, 'Fragile');
  assert.equal(G.credibility({ robustness: 80, oos: 20, integrity: 100 }, null).quadrant, 'Unproven');
  assert.equal(G.credibility({ robustness: 20, oos: 20, integrity: 40 }, null).quadrant, 'Overfit');
  const r = base(), a = G.auditChecklist({ r });
  assert.equal(a.rows.length, 9);
  assert.ok(['PASS', 'CONDITIONAL', 'FAIL'].includes(a.verdict));
  assert.equal(a.rows.find(x => x.key === 'lockbox').status, 'WARN');
  assert.equal(G.pipeline(r, {}).length, 10);
});
test('provenance answers whether the dataset can be reproduced', () => {
  const r = base(), p = G.provenance(r, { fileName: 'x.csv' });
  assert.match(p.reproducible, /seed/);
  assert.ok(p.rows.find(([k]) => k === 'Dataset hash (SHA-256)')[1].length === 64);
});

// ------------------------------------------------------------------ protocol & records
test('canonical hashing ignores undefined fields, so records survive a JSON round trip', () => {
  const r = base();
  const rec = Rp.experimentRecord(r, { portfolio: null, created: undefined });
  const back = JSON.parse(JSON.stringify(rec));
  assert.equal(P.recordIntegrity(back), true);
  back.verdict.label = 'Survives'; assert.equal(P.recordIntegrity(back), false);
  assert.equal(rec.schema, 'overfit-lab/experiment@4');
  assert.ok(rec.validation.pboDesigns && rec.validation.stepdown && rec.validation.methodsAgreement);
});
test('protocols: criteria are hashed; v3 protocols without new fields are "not frozen", not deviations', () => {
  const r = base();
  const spec = P.protocolSpec({ ...SYN, metric: 'sharpe' }, r.dataset.hash, r.grid, r.dataset);
  const p = P.freezeProtocol(spec, 'trend', 'now', 'accept if DSR >= 95%');
  assert.ok(P.verifyProtocol(p));
  assert.equal(P.verifyProtocol({ ...p, criteria: 'accept anything' }), false);
  const old = P.freezeProtocol(Object.fromEntries(Object.entries(spec).filter(([k]) => !['dateRange', 'universe', 'validation', 'lockbox'].includes(k))), 'h', 'then');
  const cmp = P.compareProtocol(old, spec, { opens: 0 }, 0);
  assert.equal(cmp.ok, true);
  assert.ok(cmp.rows.some(x => x.status === 'not frozen'));
  const changed = P.compareProtocol(p, P.protocolSpec({ ...SYN, metric: 'calmar' }, r.dataset.hash, r.grid, r.dataset), { opens: 0 }, 0);
  assert.deepEqual(changed.deviations.map(d => d.field), ['selectionMetric']);
});
test('report numbers its sections without gaps, with and without optional sections', () => {
  const r = base();
  const nums = h => [...h.matchAll(/<h2>(\d+)\. /g)].map(m => +m[1]);
  const plain = nums(Rp.reportBody(r, {}));
  assert.deepEqual(plain, plain.map((_, i) => i + 1));
  assert.ok(plain.length >= 22);
  const fam = E.familyComparison({ ...SYN, gridN: 4, B: 60 });
  const full = nums(Rp.reportBody(r, { families: fam, audit: G.auditChecklist({ r }) }));
  assert.equal(full.length, plain.length + 2);
  assert.deepEqual(full, full.map((_, i) => i + 1));
});
test('experiment IDs change with v4 settings that change results, and only with them', () => {
  const id = c => Rp.experimentId(E.VERSION, 'h', E.normalizeConfig(c), E.METHODOLOGY);
  assert.equal(id(SYN), id({ ...SYN, rebalance: 1, edgeFraction: 1 }));
  assert.notEqual(id(SYN), id({ ...SYN, rebalance: 5 }));
  assert.notEqual(id(SYN), id({ ...SYN, costModel: { commission: 1 } }));
  assert.equal(id(SYN), id({ ...SYN, shuffles: 80 }));
});
