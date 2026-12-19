// Data-safety tests: every suspicious input is reported, never silently fixed.
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../data.js');
const E = require('../engine.js');

const TODAY = Date.UTC(2026, 11, 19);
function prices(n, opts = {}) {
  const lines = [opts.header ?? 'date,close'];
  let p = 100; const d = new Date(Date.UTC(2018, 0, 1));
  for (let i = 0; i < n; i++) {
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
    p *= 1 + 0.01 * Math.sin(i * 1.7);
    lines.push(d.toISOString().slice(0, 10) + ',' + p.toFixed(4));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return lines;
}
const codes = r => [...r.report.errors.map(e => 'E:' + e.code), ...r.report.warnings.map(w => 'W:' + w.code)];

test('clean price file passes with frequency detected', () => {
  const r = D.loadPrices(prices(800).join('\n'), { todayMs: TODAY });
  assert.deepEqual(r.report.errors, []);
  assert.equal(r.ppy, 252);
  assert.equal(r.assets[0].logRet.length, 799);
  assert.match(r.hash, /^[0-9a-f]{64}$/);
});

test('empty, header-only and non-numeric files are refused', () => {
  assert.ok(codes(D.loadPrices('', { todayMs: TODAY })).includes('E:empty'));
  assert.ok(codes(D.loadPrices('date,close\n', { todayMs: TODAY })).includes('E:too_short'));
  assert.ok(codes(D.loadPrices('date,name\n2020-01-01,a\n2020-01-02,b\n2020-01-03,c', { todayMs: TODAY })).includes('E:no_numeric'));
  assert.ok(codes(D.loadVariants('', { todayMs: TODAY })).includes('E:empty'));
});

test('duplicate timestamps are an error, not de-duplicated', () => {
  const l = prices(400); l.splice(50, 0, l[50]);
  assert.ok(codes(D.loadPrices(l.join('\n'), { todayMs: TODAY })).includes('E:duplicate_timestamps'));
});

test('non-monotonic timestamps are an error; a fully reversed file is reordered with a warning', () => {
  const l = prices(400); [l[100], l[101]] = [l[101], l[100]];
  assert.ok(codes(D.loadPrices(l.join('\n'), { todayMs: TODAY })).includes('E:non_monotonic'));
  const rev = prices(400); const body = rev.slice(1).reverse();
  const r = D.loadPrices([rev[0], ...body].join('\n'), { todayMs: TODAY });
  assert.deepEqual(r.report.errors, []);
  assert.ok(codes(r).includes('W:reversed'));
  const fwd = D.loadPrices(prices(400).join('\n'), { todayMs: TODAY });
  assert.deepEqual(Array.from(r.assets[0].logRet), Array.from(fwd.assets[0].logRet));
});

test('future timestamps are an error', () => {
  const l = prices(400); l.push('2031-01-02,123.4');
  assert.ok(codes(D.loadPrices(l.join('\n'), { todayMs: TODAY })).includes('E:future_timestamps'));
});

test('missing, zero and negative prices are errors', () => {
  const a = prices(400); a[10] = a[10].split(',')[0] + ',';
  assert.ok(codes(D.loadPrices(a.join('\n'), { todayMs: TODAY })).includes('E:missing_values'));
  const b = prices(400); b[20] = b[20].split(',')[0] + ',0';
  assert.ok(codes(D.loadPrices(b.join('\n'), { todayMs: TODAY })).includes('E:non_positive'));
  const c = prices(400); c[30] = c[30].split(',')[0] + ',-5';
  assert.ok(codes(D.loadPrices(c.join('\n'), { todayMs: TODAY })).includes('E:non_positive'));
});

test('gaps, extreme moves and stale prices are warnings', () => {
  const l = prices(600);
  l.splice(200, 40); // ~8 weeks missing
  l[300] = l[300].split(',')[0] + ',5000';
  for (let i = 400; i < 412; i++) l[i] = l[i].split(',')[0] + ',77.7';
  const c = codes(D.loadPrices(l.join('\n'), { todayMs: TODAY }));
  for (const k of ['W:missing_timestamps', 'W:extreme_moves', 'W:stale_prices']) assert.ok(c.includes(k), k + ' in ' + c);
});

test('insufficient and short histories', () => {
  assert.ok(codes(D.loadPrices(prices(100).join('\n'), { todayMs: TODAY })).includes('E:insufficient'));
  assert.ok(codes(D.loadPrices(prices(500).join('\n'), { todayMs: TODAY })).includes('W:short_history'));
});

test('multi-asset price files keep one series per column', () => {
  const l = prices(400).map((x, i) => i === 0 ? 'date,A,B' : x + ',' + (50 + i * 0.1).toFixed(2));
  const r = D.loadPrices(l.join('\n'), { todayMs: TODAY });
  assert.equal(r.assets.length, 2);
  assert.deepEqual(r.assets.map(a => a.name), ['A', 'B']);
});

test('variant files: missing values refused, impossible returns refused, levels converted with a warning, duplicates flagged', () => {
  const rows = ['a,b,c']; for (let i = 0; i < 300; i++) rows.push([0.01 * Math.sin(i), 0.01 * Math.cos(i), 0.01 * Math.sin(i)].join(','));
  const ok = D.loadVariants(rows.join('\n'), { todayMs: TODAY });
  assert.deepEqual(ok.report.errors, []);
  assert.ok(codes(ok).includes('W:duplicate_variants'));
  const miss = rows.slice(); miss[5] = '0.01,,0.02';
  assert.ok(codes(D.loadVariants(miss.join('\n'), { todayMs: TODAY })).includes('E:missing_values'));
  const imp = rows.slice(); imp[7] = '0.01,-1.2,0.02';
  assert.ok(codes(D.loadVariants(imp.join('\n'), { todayMs: TODAY })).includes('E:impossible_returns'));
  const lv = ['x,y']; for (let i = 0; i < 300; i++) lv.push(`${100 + i},${100 + i * 0.5}`);
  const L = D.loadVariants(lv.join('\n'), { todayMs: TODAY });
  assert.ok(codes(L).includes('W:levels'));
  assert.ok(Math.abs(L.trials[0].ret[0] - 0.01) < 1e-12);
  assert.ok(codes(D.loadVariants('a\n1\n2', { todayMs: TODAY })).includes('E:few_variants'));
});

test('dataset hash ignores line endings and trailing spaces but not content', () => {
  const a = prices(300).join('\n');
  assert.equal(D.datasetHash(a), D.datasetHash(a.replace(/\n/g, '\r\n') + '   \n'));
  assert.notEqual(D.datasetHash(a), D.datasetHash(a.replace('100', '101')));
});

test('malformed CSV never throws: quoted fields, semicolons, ragged rows', () => {
  const t = '"date";"close"\n"2020-01-01";"1,5"\n2020-01-02;2\n2020-01-03\n';
  assert.doesNotThrow(() => D.loadPrices(t, { todayMs: TODAY }));
  assert.doesNotThrow(() => D.loadVariants('a,b\n1\n,,,\n"x', { todayMs: TODAY }));
});

test('the pipeline refuses invalid data instead of analysing it', () => {
  const l = prices(1200); l.splice(500, 0, l[500]);
  const r = E.analyze({ source: 'prices', csv: l.join('\n'), family: 'macross', gridN: 4, costBps: 2, longShort: true, todayMs: TODAY, B: 50 });
  assert.equal(r.ok, false);
  assert.ok(r.report.errors.some(e => e.code === 'duplicate_timestamps'));
});
