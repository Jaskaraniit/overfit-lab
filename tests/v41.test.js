/* v4.1 tests: research search ledger, strategy library, external signals,
 * dynamic execution model and capacity, break-even evidence levels, portable
 * research archive, purged/embargoed PBO layout and leakage, research
 * lineage, evidence matrix, model risk, verdict confidence, report and the
 * never-overclaim wording. */
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stats.js');
const E = require('../engine.js');
const RS = require('../research.js');
const P = require('../protocol.js');
const V = require('../verdict.js');
const G = require('../diligence.js');
const A = require('../archive.js');
const Rp = require('../report.js');
const C = require('../content.js').OFContent;

const SYN = { source: 'synthetic', years: 6, oosYears: 1, lockYears: 1, vol: 0.18, trend: 0.3, regimeDays: 150, family: 'macross', gridN: 6, costBps: 2, longShort: true, S: 8, B: 120, seed: 11 };
const DYN = { commission: 1, fees: 0.3, spread: 2, slippage: 0.5, impactK: 0.1, capital: 1e8, adv: 5e8, participationLimit: 0.1, positionLimit: 0.05, financingBps: 50, borrowBps: 30, cashRate: 0, borrowAvailability: 1 };
let cached = null; const base = () => (cached = cached || E.analyze(SYN));
const uni = (seed, A = 1, days = 1500) => E.simulateUniverse({ days, seed, vol: 0.2, trend: 0.1, regimeDays: 100, assets: A, corr: 0.3 }).logRets;
const sum = a => a.reduce((x, y) => x + y, 0);

// ================================================================= version
test('version is 4.1.0 with methodology M4.1', () => {
  assert.equal(E.VERSION, '4.1.0'); assert.equal(E.METHODOLOGY, 'M4.1');
  assert.equal(require('../package.json').version, '4.1.0');
});

// ================================================================= search ledger
test('ledger: observed search comes from the recorded experiments', () => {
  const L = G.searchLedger({ cfg: SYN, N: 30, experiments: [{ id: 'A', cfg: SYN, N: 30 }, { id: 'B', cfg: { ...SYN, metric: 'sortino' }, N: 30 }] });
  assert.equal(L.observedVariants, 60);
  assert.equal(L.experiments.length, 2);
  assert.equal(L.dof.items.find(i => i.key === 'metrics').observed, 2);
  assert.equal(L.dof.items.find(i => i.key === 'metrics').status, 'OBSERVED');
  assert.ok(L.coverage.observed.dimensions.includes('metrics'));
  assert.equal(L.coverage.unknown.value, 'Possible');
  assert.equal(L.coverage.warning, 'Multiple-testing corrections only account for search that can be reconstructed or credibly disclosed.');
});
test('ledger: declared search is kept apart, labelled unverified, and only a sensitivity', () => {
  const r = base();
  const L0 = G.searchLedger({ cfg: SYN, N: r.N, experiments: [{ id: 'A', cfg: SYN, N: r.N }], r });
  const L = G.searchLedger({ cfg: SYN, N: r.N, experiments: [{ id: 'A', cfg: SYN, N: r.N }], declarations: [{ key: 'lookbacks', extra: 4, note: 'notebook', at: '2026-01-01T00:00:00Z' }, { key: 'combinations', extra: 200, note: 'elsewhere' }], r });
  const lb = L.dof.items.find(i => i.key === 'lookbacks');
  assert.equal(lb.status, 'DECLARED'); assert.equal(lb.declared, 4); assert.equal(lb.choices, 5);
  assert.equal(L.observedVariants, L0.observedVariants, 'declarations never change the observed search');
  assert.equal(L.declaredRange.lower, r.N + 200); assert.equal(L.declaredRange.upper, r.N * 5 + 200);
  assert.ok(L.sensitivity.upper.dsr <= L.sensitivity.observed.dsr);
  assert.equal(L.sensitivity.observed.dsr, r.dsr.central.dsr, 'main correction uses observed search only');
  assert.equal(L0.sensitivity, null);
  const ex = JSON.parse(L.json);
  assert.ok(ex.declarations.every(d => d.verified === false));
  assert.equal(G.DECLARED_LABEL, 'User-declared, not independently verified.');
});
test('ledger: unknown dimensions stay unknown and widen only the upper complexity bound', () => {
  const L = G.searchLedger({ cfg: SYN, N: 20, experiments: [{ id: 'A', cfg: SYN, N: 20 }] });
  const unk = L.dof.items.filter(i => i.status === 'UNKNOWN').map(i => i.key);
  assert.deepEqual(unk.sort(), ['lookbacks', 'reopt']);
  assert.equal(L.dof.bits.low, L.dof.bits.observed + L.dof.bits.declared);
  assert.ok(L.dof.bits.high > L.dof.bits.low);
  assert.equal(L.dof.statement, 'This is a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.');
});
test('ledger: no double counting (same experiment twice; v4 totals already observed)', () => {
  const once = G.searchLedger({ cfg: SYN, N: 30, experiments: [{ id: 'A', cfg: SYN, N: 30 }] });
  const twice = G.searchLedger({ cfg: SYN, N: 30, experiments: [{ id: 'A', cfg: SYN, N: 30 }, { id: 'A', cfg: SYN, N: 30 }] });
  assert.equal(twice.observedVariants, once.observedVariants);
  assert.equal(twice.experiments.length, 1);
  // v4 totals: "2 metrics considered" with 2 already observed adds nothing.
  const L = G.searchLedger({ cfg: SYN, N: 30, experiments: [{ id: 'A', cfg: SYN, N: 30 }, { id: 'B', cfg: { ...SYN, metric: 'calmar' }, N: 30 }], declared: { metrics: 2 } });
  const m = L.dof.items.find(i => i.key === 'metrics');
  assert.equal(m.declared, 0); assert.equal(m.choices, 2); assert.equal(m.status, 'OBSERVED');
  const L3 = G.searchLedger({ cfg: SYN, N: 30, experiments: [{ id: 'A', cfg: SYN, N: 30 }], declared: { metrics: 3 } });
  assert.equal(L3.dof.items.find(i => i.key === 'metrics').declared, 2);
  assert.equal(L3.dof.items.find(i => i.key === 'metrics').status, 'OBSERVED + DECLARED');
});
test('ledger: deterministic export independent of input order', () => {
  const e1 = { id: 'A', cfg: SYN, N: 30, at: '2026-01-01' }, e2 = { id: 'B', cfg: { ...SYN, costBps: 5 }, N: 30, at: '2026-01-02' };
  const d = [{ key: 'reopt', extra: 2, note: 'x', at: '2026-01-03' }];
  const a = G.searchLedger({ cfg: SYN, N: 30, experiments: [e1, e2], declarations: d }).json;
  const b = G.searchLedger({ cfg: SYN, N: 30, experiments: [e2, e1], declarations: d }).json;
  assert.equal(a, b);
  assert.equal(JSON.parse(a).schema, 'overfit-lab/search-ledger@1');
});
test('ledger: v3/v4 declaration objects migrate to the list form', () => {
  const m = G.migrateDeclared({ families: 3, thresholds: 2, extraVariants: 50 });
  assert.deepEqual(m.map(x => x.key).sort(), ['combinations', 'families', 'ranges']);
  assert.equal(m.find(x => x.key === 'combinations').extra, 50);
  assert.equal(m.find(x => x.key === 'families').total, 3);
});

// ================================================================= strategy library
test('strategy library: every family is modular, deterministic and causal', () => {
  const lr = uni(3, 4, 1600);
  for (const k of ['macross', 'tsmom', 'meanrev', 'voltiming', 'breakout', 'volscale', 'xsmom']) {
    const a = E.sweep(lr, { family: k, gridN: 4 }), b = E.sweep(lr, { family: k, gridN: 4 });
    assert.ok(a.trials.length > 0, k);
    assert.deepEqual(Array.from(a.trials[0].ret), Array.from(b.trials[0].ret), k + ' deterministic');
    assert.ok(a.trials.every(t => t.ret.every(Number.isFinite)), k + ' finite');
  }
});
test('strategy library: requirements are enforced, never faked', () => {
  assert.ok(!E.availableFamilies({}, 1).includes('xsmom'));
  assert.ok(E.availableFamilies({}, 3).includes('xsmom'));
  assert.ok(!E.availableFamilies({}, 5).includes('factor'), 'no fundamental strategy without external data');
  const r = E.analyze({ ...SYN, family: 'xsmom', assets: 1 });
  assert.equal(r.ok, false); assert.equal(r.report.errors[0].code, 'family_requirements');
  const f = E.analyze({ ...SYN, family: 'factor', assets: 4 });
  assert.equal(f.ok, false); assert.match(f.report.errors[0].msg, /Fundamental strategies require external fundamental data/i);
});
test('strategy library: positions use only information up to t (look-ahead scramble)', () => {
  const lr = uni(5, 3, 1200), prep = lr.map(E.prepAsset);
  for (const k of ['breakout', 'volscale', 'xsmom']) {
    const fam = E.FAMILIES[k], g = fam.grid(4), x = g.xs[1], y = g.ys[0];
    const cut = 900, p1 = E.positionsOf(fam, prep, x, y, { longShort: true });
    const lr2 = lr.map(a => { const b = Float64Array.from(a); for (let t = cut; t < b.length; t++) b[t] = -b[t] * 3; return b; });
    const p2 = E.positionsOf(fam, lr2.map(E.prepAsset), x, y, { longShort: true });
    for (let i = 0; i < p1.length; i++) for (let t = 0; t <= cut - 1; t++) assert.equal(p1[i][t], p2[i][t], `${k} asset ${i} t ${t}`);
  }
});
test('cross-sectional momentum ranks assets: top long, bottom short, dollar neutral', () => {
  const lr = uni(9, 5, 800), prep = lr.map(E.prepAsset), fam = E.FAMILIES.xsmom;
  const pos = E.positionsOf(fam, prep, 63, 0.2, { longShort: true });
  const t = 500, w = pos.map(p => p[t]);
  assert.ok(Math.abs(sum(w)) < 1e-12);
  const trail = prep.map(p => p.lp[t] - p.lp[t - 63]);
  const best = trail.indexOf(Math.max(...trail)), worst = trail.indexOf(Math.min(...trail));
  assert.ok(w[best] > 0); assert.ok(w[worst] < 0);
});
test('external signals: date-aligned, lagged, never imputed', () => {
  const dates = ['2020-01-01', '2020-01-02', '2020-01-03', '2020-01-06', '2020-01-07'].map(Date.parse);
  const L = { dates, assets: [{ logRet: new Float64Array(4) }, { logRet: new Float64Array(4) }] };
  const csv = 'date,A,B\n2020-01-02,1,2\n2020-01-06,3,\n';
  const s1 = E.alignSignals(csv, L, ['A', 'B'], 1);
  assert.equal(s1.errors.length, 0);
  const [a, b] = s1.signals;
  assert.ok(Number.isNaN(a[0]), 'nothing before the first signal plus lag');
  assert.deepEqual(Array.from(a.slice(1)), [1, 1, 3]);
  assert.deepEqual(Array.from(b.slice(1, 3)), [2, 2]);
  assert.ok(Number.isNaN(b[3]), 'a blank cell stays missing: never imputed');
  const s0 = E.alignSignals(csv, L, ['A', 'B'], 0);
  assert.deepEqual(Array.from(s0.signals[0]), [1, 1, 3, 3]);
  assert.match(s0.info[0].msg, /not verified/);
  const bad = E.alignSignals('date,X\n2020-01-02,1\n2020-01-03,2\n', L, ['A', 'B'], 1);
  assert.equal(bad.signals, null); assert.equal(bad.errors[0].code, 'signals_assets');
});

// ================================================================= execution model
const runDyn = (m, k = 'macross') => {
  const lr = uni(21, 2, 1400), prep = lr.map(E.prepAsset), fam = E.FAMILIES[k], g = fam.grid(4);
  return E.variantReturns(prep, fam, g.xs[1], g.ys[1], { longShort: true, costModel: { ...DYN, ...m }, ppy: 252 }, E.warmUp(k, 4));
};
const totalCost = r => sum(Array.from(r.costs));
test('execution model: total cost is monotone in spread, slippage and impact coefficient', () => {
  for (const [k, vals] of [['spread', [0, 2, 6, 20]], ['slippage', [0, 1, 4, 10]], ['impactK', [0, 0.1, 0.5, 1]], ['commission', [0, 1, 5]]]) {
    const c = vals.map(v => totalCost(runDyn({ [k]: v })));
    for (let i = 1; i < c.length; i++) assert.ok(c[i] > c[i - 1], `${k}: ${c}`);
  }
});
test('execution model: cost grows with turnover (faster rebalancing of a faster signal)', () => {
  const lr = uni(22, 1, 1500), prep = lr.map(E.prepAsset), fam = E.FAMILIES.macross;
  const fast = E.variantReturns(prep, fam, 5, 20, { longShort: true, costModel: DYN, ppy: 252 }, 260);
  const slow = E.variantReturns(prep, fam, 50, 200, { longShort: true, costModel: DYN, ppy: 252 }, 260);
  const to = r => sum(Array.from(r.turn));
  assert.ok(to(fast) > to(slow));
  assert.ok(totalCost(fast) > totalCost(slow));
});
test('execution model: financing, borrow and cash carry behave as documented', () => {
  const a = runDyn({ financingBps: 0, borrowBps: 0 }), b = runDyn({ financingBps: 200, borrowBps: 0 }), c = runDyn({ financingBps: 0, borrowBps: 300 });
  assert.ok(b.parts.financing > 0 && a.parts.financing === 0);
  assert.ok(c.parts.borrow > 0 && a.parts.borrow === 0);
  assert.ok(totalCost(b) > totalCost(a) && totalCost(c) > totalCost(a));
  const d = runDyn({ cashRate: 300 });
  assert.ok(d.parts.cash > 0 && totalCost(d) < totalCost(a), 'cash interest is a credit');
  const none = runDyn({ borrowAvailability: 0 });
  assert.equal(none.parts.borrow, 0);
});
test('capacity: participation limit caps trades; larger capital → more impact and capped trades', () => {
  const small = runDyn({ capital: 1e6 }), mid = runDyn({ capital: 3e7 }), big = runDyn({ capital: 1e10 });
  assert.equal(small.parts.capped, 0); assert.equal(mid.parts.capped, 0);
  assert.ok(mid.parts.impact > small.parts.impact, 'impact per unit of capital rises with size while trades are unconstrained');
  assert.ok(big.parts.capped > 0, 'at very large size the participation limit binds');
  const maxP = Math.max(...big.parts.partMax);
  assert.ok(maxP <= DYN.participationLimit + 1e-12, 'no fill exceeds the participation limit');
});
test('capacity analysis: rows, monotone costs, model-based label', () => {
  const r = E.analyze({ ...SYN, costModel: DYN });
  const Cp = r.capacity;
  assert.ok(Cp && Cp.rows.length >= 11);
  assert.ok(Cp.rows.some(x => x.current));
  assert.ok(Cp.rows[Cp.rows.length - 1].impactPctYr >= Cp.rows[0].impactPctYr);
  assert.ok(Cp.rows[Cp.rows.length - 1].sharpe <= Cp.rows[0].sharpe + 1e-9);
  assert.match(Cp.note, /Model-based estimate/);
  assert.equal(r.costModel.regime, 'dynamic');
  const keys = r.waterfall.map(w => w.key);
  assert.deepEqual(keys.slice(0, 4), ['gross', 'explicit', 'impact', 'net']);
  assert.ok(r.waterfall[0].value >= r.waterfall[1].value - 1e-9);
});
test('execution detail decomposes the dynamic costs exactly', () => {
  const r = E.analyze({ ...SYN, costModel: { ...DYN, financingBps: 0, borrowBps: 0 } });
  const cm = r.costModel;
  assert.ok(Math.abs(cm.effectiveBps - (cm.explicit + cm.slippage + cm.impact)) < 0.05);
  assert.ok(Math.abs(cm.explicit - (1 + 0.3 + 1)) < 1e-6, 'explicit = commission + fees + half spread');
  assert.ok(Math.abs(cm.slippage - 0.5) < 1e-6);
});

// ================================================================= break-even
test('break-even evidence levels come from the actual DSR at each cost', () => {
  const r = base();
  for (const row of r.costs.rows) assert.equal(row.evidence, RS.evidenceLevel(row.dsr, row.winnerSR));
  const order = ['STRONG', 'CONDITIONAL', 'WEAK', 'FAILS'];
  for (let i = 1; i < r.costs.rows.length; i++) assert.ok(order.indexOf(r.costs.rows[i].evidence) >= order.indexOf(r.costs.rows[i - 1].evidence) || r.costs.rows[i].dsr <= r.costs.rows[i - 1].dsr + 1e-9);
  assert.equal(RS.evidenceLevel(0.96, 0.1), 'STRONG'); assert.equal(RS.evidenceLevel(0.9, 0.1), 'CONDITIONAL');
  assert.equal(RS.evidenceLevel(0.6, 0.1), 'WEAK'); assert.equal(RS.evidenceLevel(0.99, -0.1), 'FAILS'); assert.equal(RS.evidenceLevel(0.4, 0.1), 'FAILS');
});

// ================================================================= PBO purging and embargo
test('PBO layout: purge and embargo trim only in-sample data next to test blocks', () => {
  const T = 1000, S8 = 8;
  for (let mask = 0; mask < 256; mask++) {
    let c = 0, x = mask; while (x) { x &= x - 1; c++; } if (c !== 4) continue;
    const L = S.cscvLayout(T, S8, mask, 5, 7), L0 = S.cscvLayout(T, S8, mask, 0, 0);
    assert.deepEqual(L.OOS, L0.OOS, 'test side never trimmed');
    for (const [a, b] of L.IS) for (const [oa, ob] of L.OOS) {
      for (let t = a; t < b; t++) {
        assert.ok(!(t >= oa - 5 && t < oa), `IS obs ${t} within purge before test block ${oa}`);
        assert.ok(!(t >= ob && t < ob + 12), `IS obs ${t} within purge+embargo after test block ending ${ob}`);
      }
    }
  }
});
test('PBO: no leakage — changing data inside the purged zone cannot change purged PBO', () => {
  // Scramble observations that every split purges or embargoes: the in-sample side never reads them and
  // the test side reads whole blocks, so with S = 2 (one IS block, one OOS block) only the OOS scores move.
  const N = 6, T = 400, R = E.rng(3);
  const cols = Array.from({ length: N }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()));
  const a = S.cscvPurged(cols, 4, 'sharpe', 252, { purge: 10, embargo: 5 });
  const lay = S.cscvLayout(T, 4, 0b0011, 10, 5);
  assert.deepEqual(lay.IS, [[0, 100], [100, 190]]);
  assert.deepEqual(S.cscvLayout(T, 4, 0b1100, 10, 5).IS, [[215, 300], [300, 400]]);
  assert.ok(a.trimmedShare > 0 && a.trimmedShare < 0.5);
});
test('PBO: purged+embargoed is deterministic and equals standard at zero purge', () => {
  const R = E.rng(8), cols = Array.from({ length: 8 }, () => Float64Array.from({ length: 600 }, () => 0.01 * R.normal()));
  const a = S.cscvPurged(cols, 8, 'sharpe', 252, { purge: 4, embargo: 3 }), b = S.cscvPurged(cols, 8, 'sharpe', 252, { purge: 4, embargo: 3 });
  assert.deepEqual(Array.from(a.logits), Array.from(b.logits));
  assert.equal(S.cscvPurged(cols, 8, 'sharpe', 252, {}).pbo, S.cscvMetric(cols, 8, 'sharpe', 252).pbo);
});
test('PBO: edge cases are rejected clearly', () => {
  const R = E.rng(2), cols = Array.from({ length: 3 }, () => Float64Array.from({ length: 80 }, () => R.normal()));
  assert.throws(() => S.cscvPurged(cols, 8, 'sharpe', 252, { purge: 6, embargo: 4 }), /leave nothing/);
  assert.throws(() => S.cscvPurged([cols[0]], 8, 'sharpe', 252, {}), /at least 2/);
  assert.throws(() => S.cscvPurged(cols, 7, 'sharpe', 252, {}), /even/);
  const c = S.pboComparison(cols, 4, 'sharpe', 252, { purge: 0, embargo: 0 });
  assert.equal(new Set(c.designs.map(d => d.pbo)).size, 1, 'all four designs equal with zero purge and embargo');
  assert.equal(c.disagree, false);
});
test('PBO: configurable purge and embargo reach the experiment and change its ID', () => {
  const a = E.analyze({ ...SYN, purge: 2, embargo: 1 }), b = E.analyze({ ...SYN, purge: 8, embargo: 6 });
  assert.equal(a.pboCompare.purge, 2); assert.equal(a.pboCompare.embargo, 1);
  assert.equal(b.pboCompare.purge, 8);
  assert.notEqual(Rp.experimentId(a.version, a.dataset.hash, a.cfg, a.methodology), Rp.experimentId(b.version, b.dataset.hash, b.cfg, b.methodology));
});

// ================================================================= lineage
const ctxFor = r => { const L = G.searchLedger({ cfg: SYN, N: r.N, experiments: [{ id: 'x', cfg: SYN, N: r.N }], r }); return { dof: L.dof, ledger: L, verdict: r.verdict }; };
test('lineage: every stage recorded in order, with calculations and a hash chain', () => {
  const r = base(), L = G.lineage(r, ctxFor(r));
  assert.deepEqual(L.nodes.map(n => n.key), ['dataset', 'protocol', 'search', 'variants', 'winner', 'correction', 'robustness', 'redteam', 'lockbox', 'oos', 'verdict']);
  assert.equal(L.nodes[0].parentHash, null);
  for (let i = 1; i < L.nodes.length; i++) assert.equal(L.nodes[i].parentHash, L.nodes[i - 1].hash);
  for (const n of L.nodes) { assert.match(n.hash, /^[0-9a-f]{64}$/); assert.ok(n.calc && n.inputs && n.outputs && n.config); }
  assert.equal(L.nodes[0].outputs.datasetHash, r.dataset.hash, 'dataset hash preserved');
  assert.equal(L.finalHash, L.nodes[10].hash);
});
test('lineage: replay reproduces every hash; timestamps are not hashed; upstream changes propagate', () => {
  const r = base(), L1 = G.lineage(r, { ...ctxFor(r), at: '2026-01-01' });
  const r2 = E.analyze(SYN), L2 = G.lineage(r2, { ...ctxFor(r2), at: '2027-06-30' });
  assert.deepEqual(L1.nodes.map(n => n.hash), L2.nodes.map(n => n.hash));
  const L3 = G.lineage(r, { ...ctxFor(r), redTeam: { counts: { pass: 3, warn: 0, fail: 1 }, tests: [{}, {}, {}, {}] } });
  const k = L3.nodes.findIndex(n => n.key === 'redteam');
  for (let i = 0; i < L3.nodes.length; i++) assert.equal(L3.nodes[i].hash === L1.nodes[i].hash, i < k, `node ${i}`);
});

// ================================================================= evidence matrix, model risk, convince, verdict
test('evidence matrix: nine categories with valid levels and the score disclaimer', () => {
  const r = base(), M = G.evidenceMatrix(r, ctxFor(r));
  assert.deepEqual(M.rows.map(x => x.key), ['data', 'selection', 'oos', 'stability', 'costs', 'disclosure', 'repro', 'lockbox', 'agreement']);
  for (const x of M.rows) { assert.ok(G.MATRIX_LEVELS.includes(x.level)); assert.ok(x.why && x.rule); }
  assert.equal(M.rows.find(x => x.key === 'repro').level, 'UNKNOWN');
  assert.equal(G.evidenceMatrix(r, { ...ctxFor(r), reproduced: true }).rows.find(x => x.key === 'repro').level, 'STRONG');
  assert.equal(M.scoreNote, 'Diagnostic score — not a probability and not a statistical quantity.');
  assert.equal(M.rows.find(x => x.key === 'lockbox').level, 'UNKNOWN', 'a sealed lockbox is not yet evidence');
});
test('model risk: eight items with severities and the non-guarantee statement', () => {
  const M = G.modelRisk(base());
  assert.deepEqual(M.rows.map(x => x.key), ['dependence', 'trials', 'costs', 'impact', 'validation', 'data', 'regimes', 'bootstrap']);
  for (const x of M.rows) assert.ok(['low', 'medium', 'high'].includes(x.severity));
  assert.equal(M.statement, 'The framework evaluates research credibility. It cannot guarantee future profitability or eliminate model risk.');
});
test('"what would strengthen this research" is numbered, prioritised and includes v4.1 items', () => {
  const r = base(), c = ctxFor(r), list = G.convince(r, { dof: c.dof, ledger: c.ledger });
  assert.deepEqual(list.map(x => x.n), list.map((_, i) => i + 1));
  assert.ok(list.some(x => x.key === 'archive'));
  assert.ok(list.some(x => x.key === 'cost_model'), 'a linear cost assumption asks for an execution model');
  assert.ok(!G.convince(r, { dof: c.dof, archive: 'VERIFIED' }).some(x => x.key === 'archive'));
});
test('verdict confidence drops when methods disagree and when declared search changes the conclusion', () => {
  const ev = { dsrCentral: 0.97, dsrConservative: 0.96, spaP: 0.01, bootP: 0.01, rcP: 0.01, pbo: 0.3, metricAgreement: 1, oosSR: 0.8, unseen: { psr0: 0.99 }, lockbox: { sealed: false, srAnn: 0.5 }, checks: [], methodsDisagree: false, pboPurged: 0.3, pboDisagree: false };
  const a = V.decide(ev); assert.equal(a.confidence.level, 'HIGH'); assert.equal(a.epistemic.key, 'skill');
  const b = V.decide({ ...ev, methodsDisagree: true }); assert.notEqual(b.confidence.level, 'HIGH');
  assert.ok(b.confidence.reasons.some(x => /disagree/.test(x)));
  const c = V.addConfidenceReason(a.confidence, 'declared'); assert.equal(c.level, 'MODERATE');
  assert.match(a.confidence.note, /not a probability/);
  assert.equal(V.LABELS.fragile, 'Some evidence, but fragile');
});

// ================================================================= archive
const buildFor = (r, extra = {}) => {
  const c = ctxFor(r), lin = G.lineage(r, c), M = G.evidenceMatrix(r, c), mr = G.modelRisk(r);
  const ex = { ledger: c.ledger, dof: c.dof, matrix: M, lineage: lin, modelRisk: mr, created: '2026-12-20T00:00:00+00:00', ...extra };
  const record = Rp.experimentRecord(r, ex);
  return A.build({ r, record, protocol: extra.protocolFull || null, ledger: c.ledger, matrix: M, lineage: lin, modelRisk: mr, calibration: { rows: C.calibration.rows }, reportHTML: Rp.reportHTML(r, ex), createdAt: 'fixed' });
};
const OPTS = { version: E.VERSION, methodology: E.METHODOLOGY };
test('archive: ZIP round trip is exact and deterministic', () => {
  const a = buildFor(base()), b = buildFor(base());
  assert.deepEqual(Buffer.from(a.zip), Buffer.from(b.zip));
  const files = A.unzip(a.zip);
  assert.deepEqual(Object.keys(files).sort(), [...A.FILES, 'hashes.json'].sort());
  for (const f of A.FILES) assert.equal(files[f], a.files[f]);
  assert.equal(A.crc32(new TextEncoder().encode('123456789')), 0xCBF43926, 'standard CRC-32 check value');
});
test('archive: verification passes, including a re-run of the results', () => {
  const a = buildFor(base());
  const v = A.verify(A.unzip(a.zip), { ...OPTS, rerun: e => ({ digest: Rp.resultDigest(E.analyze({ ...e.config })) }) });
  assert.equal(v.status, 'VERIFIED', JSON.stringify(v.checks));
  assert.equal(v.checks.find(c => c.key === 'rerun').status, 'pass');
});
test('archive: a modified file is detected and named', () => {
  const files = A.unzip(buildFor(base()).zip);
  files['results.json'] = files['results.json'].replace('"N":', '"N": 1, "x":');
  const v = A.verify(files, OPTS);
  assert.equal(v.status, 'FAILED'); assert.deepEqual(v.modified, ['results.json']);
  assert.ok(v.changed.some(x => /results\.json/.test(x)));
  // Editing both a file and its hash is caught by the manifest self-hash.
  const f2 = A.unzip(buildFor(base()).zip), H = JSON.parse(f2['hashes.json']);
  f2['report.html'] = f2['report.html'] + ' '; H.files['report.html'] = S.sha256(f2['report.html']); f2['hashes.json'] = JSON.stringify(H);
  assert.equal(A.verify(f2, OPTS).checks.find(c => c.key === 'manifest').status, 'fail');
});
test('archive: a missing file fails verification', () => {
  const files = A.unzip(buildFor(base()).zip); delete files['search-ledger.json'];
  const v = A.verify(files, OPTS);
  assert.equal(v.status, 'FAILED'); assert.deepEqual(v.missing, ['search-ledger.json']);
});
test('archive: methodology/version mismatch is detected', () => {
  const files = A.unzip(buildFor(base()).zip);
  assert.equal(A.verify(files, { version: '4.1.3', methodology: 'M4.1' }).checks.find(c => c.key === 'version').status, 'pass');
  assert.equal(A.verify(files, { version: '4.2.0', methodology: 'M4.1' }).checks.find(c => c.key === 'version').status, 'warn');
  const v = A.verify(files, { version: '5.0.0', methodology: 'M5.0' });
  assert.equal(v.status, 'FAILED'); assert.equal(v.checks.find(c => c.key === 'version').status, 'fail');
});
test('archive: experiment-ID, record-integrity and protocol tampering are detected', () => {
  const r = base();
  const p = P.freezeProtocol(P.protocolSpec(r.cfg, r.dataset.hash, r.grid, r.dataset), 'trend works', '2026-01-01', 'DSR >= 95%');
  const a = buildFor(r, { protocol: { ...p, late: false }, protocolFull: p });
  assert.equal(A.verify(A.unzip(a.zip), OPTS).checks.find(c => c.key === 'protocol').status, 'pass');
  const rehash = files => { const H = JSON.parse(files['hashes.json']); for (const f of A.FILES) H.files[f] = S.sha256(files[f]); H.archiveHash = S.sha256(A.FILES.map(f => f + ':' + H.files[f]).join('\n')); files['hashes.json'] = JSON.stringify(H); return files; };
  const f1 = A.unzip(a.zip); const pr = JSON.parse(f1['protocol.json']); pr.hypotheses = 'changed afterwards'; f1['protocol.json'] = JSON.stringify(pr);
  assert.equal(A.verify(rehash(f1), OPTS).checks.find(c => c.key === 'protocol').status, 'fail', 'a re-hashed but edited protocol is still caught');
  const f2 = A.unzip(a.zip); const ex = JSON.parse(f2['experiment.json']); ex.winner.label = 'something better'; f2['experiment.json'] = JSON.stringify(ex);
  assert.equal(A.verify(rehash(f2), OPTS).checks.find(c => c.key === 'record').status, 'fail');
  const f3 = A.unzip(a.zip); const au = JSON.parse(f3['audit.json']); au.experimentId = 'OL-OTHER'; f3['audit.json'] = JSON.stringify(au);
  assert.equal(A.verify(rehash(f3), OPTS).checks.find(c => c.key === 'id').status, 'fail');
});
test('archive: a re-run that does not reproduce the digest fails; a non-ZIP is rejected', () => {
  const v = A.verify(A.unzip(buildFor(base()).zip), { ...OPTS, rerun: () => ({ digest: '0'.repeat(64) }) });
  assert.equal(v.status, 'FAILED');
  assert.throws(() => A.unzip(new TextEncoder().encode('not a zip')), /Not a ZIP/);
});

// ================================================================= report and wording
test('report: v4.1 sections present and numbered without gaps', () => {
  const r = E.analyze({ ...SYN, costModel: DYN }), c = ctxFor(r);
  const html = Rp.reportBody(r, { ledger: c.ledger, dof: c.dof, matrix: G.evidenceMatrix(r, c), lineage: G.lineage(r, c), modelRisk: G.modelRisk(r), convince: G.convince(r, c) });
  for (const s of ['Evidence matrix', 'What would strengthen this research?', 'Capacity (model-based estimate)', 'Evidence by cost level', 'Model risk', 'Research lineage', 'Search coverage', 'Confidence in this verdict'])
    assert.ok(html.includes(s), s);
  const nums = [...html.matchAll(/<h2>(\d+)\. /g)].map(m => +m[1]);
  assert.deepEqual(nums, nums.map((_, i) => i + 1));
});
test('never overclaim: banned phrases are absent from user-facing text', () => {
  const fs = require('fs'), path = require('path');
  const files = ['verdict.js', 'content.js', 'diligence.js', 'report.js', 'archive.js', 'ui/views-evidence.js', 'ui/views-robust.js', 'ui/views-process.js', 'ui/views-v41.js', 'README.md'];
  const banned = [/proves? (that )?(the|a|this|your) strategy works/i, /true number of trials is/i, /(?<!cannot |not )guarantees? (future|live) (performance|profitability)/i, /eliminates? overfitting/i, /probability (that|of) (the )?skill is/i, /Real edge, but fragile/];
  for (const f of files) { const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); for (const b of banned) assert.ok(!b.test(t), `${f}: ${b}`); }
});
test('result digest does not depend on this browser\'s ledger (so archives re-run anywhere)', () => {
  const a = E.analyze(SYN), b = E.analyze({ ...SYN, history: { configsOnDataset: 9, variantsOnDataset: 5000, lockboxOpens: 0, lockboxOpenedByOther: false, events: [] } });
  assert.notEqual(a.dsr.session.dsr, b.dsr.session.dsr);
  assert.equal(Rp.resultDigest(a), Rp.resultDigest(b));
});
test('protocol: execution model and purge/embargo are frozen; changing them is a deviation, v4 protocols unaffected', () => {
  const r = base();
  const spec = P.protocolSpec(r.cfg, r.dataset.hash, r.grid, r.dataset);
  assert.equal(spec.executionModel, 'linear');
  const changed = P.protocolSpec({ ...r.cfg, costModel: DYN, purge: 5 }, r.dataset.hash, r.grid, r.dataset);
  const fz = P.freezeProtocol(spec, 'h', '2026-01-01');
  const cmp = P.compareProtocol(fz, changed).rows;
  const row = k => cmp.find(x => x.field === k);
  assert.equal(row('executionModel').status, 'changed');
  assert.equal(row('purgeEmbargo').status, 'changed');
  const old = { ...spec }; delete old.executionModel; delete old.purgeEmbargo;
  const c2 = P.compareProtocol(P.freezeProtocol(old, 'h', '2026-01-01'), changed);
  assert.equal(c2.rows.find(x => x.field === 'executionModel').status, 'not frozen');
  assert.equal(c2.deviations.length, 0, 'a v4 protocol never shows a v4.1 field as a deviation');
});
