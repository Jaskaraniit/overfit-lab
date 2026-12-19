// Verdict engine, experiment records/reports and the researcher-mistake simulator.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../verdict.js');
const E = require('../engine.js');
const Rp = require('../report.js');
const F = require('../fool.js');

const good = { dsrCentral: 0.99, dsrConservative: 0.98, dsrAggressive: 0.995, spaP: 0.01, rcP: 0.01, bootP: 0.01, pbo: 0.2, metricAgreement: 1, oosSR: 0.8,
  lockbox: { sealed: false, srAnn: 0.5 }, checks: [{ status: 'pass', title: 'x' }] };

test('verdict: every rule path', () => {
  assert.equal(V.decide(good).key, 'survives');
  assert.equal(V.decide(good).provisional, false);
  const sealed = V.decide({ ...good, lockbox: { sealed: true } });
  assert.equal(sealed.key, 'survives'); assert.equal(sealed.provisional, true);
  assert.equal(V.decide({ ...good, pbo: 0.6 }).key, 'fragile');
  assert.equal(V.decide({ ...good, dsrConservative: 0.9 }).key, 'fragile');
  assert.equal(V.decide({ ...good, metricAgreement: 0.5 }).key, 'fragile');
  assert.equal(V.decide({ ...good, metricAgreement: 0.75 }).key, 'survives', '3 of 4 metrics suffice');
  assert.equal(V.decide({ ...good, lockbox: { sealed: false, srAnn: -0.2 } }).key, 'fragile');
  assert.equal(V.decide({ ...good, oosSR: -0.1 }).key, 'fragile');
  assert.equal(V.decide({ ...good, dsrCentral: 0.3, spaP: 0.4, bootP: 0.5 }).key, 'luck');
  assert.equal(V.decide({ ...good, dsrCentral: 0.7, dsrConservative: 0.6, spaP: 0.08, bootP: 0.09 }).key, 'unproven');
  const failed = V.decide({ ...good, checks: [{ status: 'fail', title: 'Look-ahead detected' }] });
  assert.equal(failed.key, 'unproven'); assert.match(failed.fired, /Look-ahead/);
});

test('verdict: rules list exposes value, threshold and outcome for each condition', () => {
  const d = V.decide({ ...good, pbo: 0.6 });
  assert.equal(d.rules.length, 11); // v4: + methods agreement, + purged PBO
  for (const r of d.rules) { assert.ok(r.label && r.need !== undefined && 'pass' in r); }
  assert.equal(d.rules.find(r => r.id === 'pbo').pass, false);
  assert.deepEqual(d.thresholds, V.THRESHOLDS);
});

test('verdict: monotone — improving any input never lowers the verdict', () => {
  const rank = { luck: 0, unproven: 1, fragile: 2, survives: 3 };
  const bad = { ...good, dsrCentral: 0.3, dsrConservative: 0.2, spaP: 0.5, bootP: 0.5, pbo: 0.7, metricAgreement: 0, oosSR: -1 };
  const steps = [['dsrCentral', 0.99], ['spaP', 0.01], ['bootP', 0.01], ['dsrConservative', 0.99], ['pbo', 0.1], ['metricAgreement', 1], ['oosSR', 1]];
  let cur = { ...bad }, prev = rank[V.decide(cur).key];
  for (const [k, v] of steps) { cur = { ...cur, [k]: v }; const r = rank[V.decide(cur).key]; assert.ok(r >= prev, k); prev = r; }
  assert.equal(prev, 3);
});

test('experiment ID depends on version, data and configuration, not on lockbox state or history', () => {
  const c = { source: 'synthetic', family: 'macross', gridN: 5, costBps: 2, longShort: true, metric: 'sharpe', seed: 3, years: 5, vol: 0.2, trend: 0, regimeDays: 100 };
  const a = Rp.experimentId('2.0.0', 'h', c);
  assert.equal(a, Rp.experimentId('2.0.0', 'h', { ...c, openLockbox: true, history: { x: 1 } }));
  assert.notEqual(a, Rp.experimentId('2.0.0', 'h2', c));
  assert.notEqual(a, Rp.experimentId('2.0.1', 'h', c));
  assert.notEqual(a, Rp.experimentId('2.0.0', 'h', { ...c, gridN: 6 }));
  assert.match(a, /^OL-[0-9A-F]{10}$/);
});

test('experiment record, CSV and HTML report are complete and well-formed', () => {
  const r = E.analyze({ source: 'synthetic', seed: 4, years: 5, oosYears: 1, lockYears: 1, vol: 0.2, trend: 0.1, regimeDays: 120, family: 'macross', gridN: 5, costBps: 2, longShort: true, B: 100, S: 8 });
  const rec = Rp.experimentRecord(r);
  for (const k of ['schema', 'id', 'created', 'software', 'dataset', 'config', 'searchSpace', 'selectionMetric', 'seeds', 'methodology', 'winner', 'validation', 'checks', 'verdict', 'digest'])
    assert.ok(k in rec, k);
  assert.equal(rec.schema, Rp.SCHEMA);
  assert.match(rec.created, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
  const back = JSON.parse(JSON.stringify(rec)); assert.equal(back.id, rec.id);
  const csv = Rp.variantsCSV(r).split('\n');
  assert.equal(csv.length, r.N + 1);
  assert.equal(csv[0].split(',').length, csv[1].split(',').length);
  const html = Rp.reportHTML(r);
  assert.match(html, /^<!DOCTYPE html>/);
  for (let i = 1; i <= 22; i++) assert.ok(html.includes(`<h2>${i}. `), "section " + i);
  for (const s of ['Raw result', 'Statistically adjusted', 'Out of sample']) assert.ok(html.includes(s), s);
  const embedded = html.match(/<script type="application\/json" id="experiment">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(embedded).digest, rec.digest);
  assert.ok(!/<script(?! type="application\/json")/.test(html.replace(/<script type="application\/json"/, '')), 'no executable script');
});

test('report escapes uploaded labels', () => {
  const lines = ['<img src=x onerror=1>,b']; for (let i = 0; i < 400; i++) lines.push(`${(0.01 * Math.sin(i)).toFixed(5)},${(0.01 * Math.cos(i * 1.3)).toFixed(5)}`);
  const r = E.analyze({ source: 'variants', csv: lines.join('\n'), B: 50, S: 6, todayMs: Date.UTC(2030, 0, 1) });
  assert.ok(r.ok);
  const html = Rp.reportHTML(r);
  assert.ok(!html.includes('<img src=x'));
});

test('fool simulator: apparent Sharpe rises with search while the truth stays at zero; DSR keeps false positives near zero', () => {
  const r = F.simulate({ N: 2000, years: 5, rho: 0.2, structure: 'factor', edge: 0, noise: 0.15, edgeFrac: 0, assets: 1, reopt: 0, metric: 'sharpe', seed: 3, reps: 400 });
  const c = r.curve;
  assert.ok(c[c.length - 1].apparent > c[0].apparent + 0.8);
  assert.ok(c.every(p => p.truth === 0));
  assert.ok(Math.abs(r.last.oos) < 0.12, 'OOS of the pick is ~0');
  assert.ok(c[0].naive > 0.02 && c[0].naive < 0.09, `single test ~5%: ${c[0].naive}`);
  assert.ok(r.last.naive > 0.8, 'naive false positives explode');
  assert.ok(c.every(p => p.dsr <= 0.08), 'DSR false positives stay small');
});

test('fool simulator: correlation limits selection bias; neighbour structure and re-optimisation work; seeds reproduce', () => {
  const p = { N: 1000, years: 5, structure: 'factor', edge: 0, noise: 0.15, edgeFrac: 0, assets: 1, reopt: 0, metric: 'sharpe', seed: 9, reps: 300 };
  const lo = F.simulate({ ...p, rho: 0.0 }), hi = F.simulate({ ...p, rho: 0.95 });
  assert.ok(hi.last.apparent < lo.last.apparent - 0.5);
  const nb = F.simulate({ ...p, rho: 0.9, structure: 'neighbour' });
  assert.ok(Number.isFinite(nb.last.apparent));
  const wf = F.simulate({ ...p, rho: 0.3, reopt: 5 });
  assert.ok(wf.walkForward && wf.walkForward.isSR > wf.walkForward.oosSR + 0.5);
  assert.deepEqual(F.simulate(p).curve, F.simulate(p).curve);
});

test('fool simulator: with a real edge the pick is usually a real-edge variant and OOS stays positive', () => {
  const r = F.simulate({ N: 100, years: 10, rho: 0.2, structure: 'factor', edge: 0.12, noise: 0.15, edgeFrac: 0.1, assets: 1, reopt: 0, metric: 'sharpe', seed: 2, reps: 300 });
  assert.ok(r.last.truth > 0.5 * r.srTrueAnn);
  assert.ok(r.last.oos > 0.3);
  const pm = F.simulate({ N: 60, years: 3, rho: 0.2, structure: 'factor', edge: 0, noise: 0.15, edgeFrac: 0, assets: 1, reopt: 2, metric: 'calmar', seed: 2, reps: 6 });
  assert.equal(pm.pathMode, true);
  assert.ok(Number.isFinite(pm.last.apparent));
});
