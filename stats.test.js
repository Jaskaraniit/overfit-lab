// Unit tests for the statistical core and engine. Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stats.js');
const E = require('../engine.js');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);

test('normal CDF matches reference values', () => {
  close(S.normCdf(0), 0.5, 1e-9);
  close(S.normCdf(1.959963984540054), 0.975, 1e-13);
  close(S.normCdf(-1), 0.15865525393145707, 1e-13);
  close(S.normCdf(3), 0.9986501019683699, 1e-13);
  close(S.normCdf(-8), 6.22096057427178e-16, 1e-20);
});

test('inverse normal CDF round-trips and matches reference values', () => {
  close(S.normInv(0.975), 1.959963984540054, 1e-6);
  close(S.normInv(0.01), -2.3263478740408408, 1e-6);
  close(S.normInv(1e-6), -4.753424308822899, 1e-5);
  for (const p of [0.001, 0.02, 0.3, 0.5, 0.77, 0.99, 0.9999]) close(S.normCdf(S.normInv(p)), p, 1e-12, `p=${p}`);
});

test('moments: skew and raw kurtosis of a known sample', () => {
  const m = S.moments([1, 2, 3, 4, 100]);
  close(m.mean, 22, 1e-12);
  // by hand: m2=1522, m3=88920, m4=7520966.8 -> skew 1.4975367, raw kurtosis 3.2467165
  close(m.skew, 1.4975367, 1e-6);
  close(m.kurt, 3.2467165, 1e-6);
});

test('Deflated Sharpe reproduces the worked example in Bailey & López de Prado (2014)', () => {
  // Annual SR 2.5, 5 years of daily data (T=1250), skew -3, kurt 10, N=100, V[SR] = 0.5 annualized.
  const sr = 2.5 / Math.sqrt(250);
  const { dsr, sr0 } = S.dsr(sr, 1250, -3, 10, 100, 0.5 / 250);
  close(sr0, 0.1132, 5e-4, 'SR0');
  close(dsr, 0.9004, 2e-3, 'DSR');
});

test('PSR is 0.5 at the benchmark and rises with track record', () => {
  close(S.psr(0.1, 0.1, 500), 0.5, 1e-12);
  assert.ok(S.psr(0.05, 0, 2000) > S.psr(0.05, 0, 200));
});

test('MinTRL gives PSR = 1 - alpha at exactly that length', () => {
  const sr = 0.08, sk = -0.5, ku = 5;
  const n = S.minTRL(sr, 0, sk, ku, 0.05);
  close(S.psr(sr, 0, n, sk, ku), 0.95, 1e-6);
  assert.equal(S.minTRL(0, 0.1), Infinity);
});

test('expected max SR grows with the number of trials', () => {
  const v = 0.01;
  assert.ok(S.expectedMaxSR(10, v) < S.expectedMaxSR(100, v));
  assert.ok(S.expectedMaxSR(100, v) < S.expectedMaxSR(1000, v));
  assert.equal(S.expectedMaxSR(1, v), 0);
});

test('expected max SR agrees with Monte Carlo', () => {
  const R = E.rng(7), N = 50, sd = 0.1, reps = 4000;
  let acc = 0;
  for (let r = 0; r < reps; r++) {
    let m = -Infinity;
    for (let i = 0; i < N; i++) m = Math.max(m, sd * R.normal());
    acc += m;
  }
  close(S.expectedMaxSR(N, sd * sd), acc / reps, 0.006);
});

test('effective number of trials: independent ≈ N, duplicates ≈ 1', () => {
  const R = E.rng(3), T = 3000;
  const ind = Array.from({ length: 20 }, () => Float64Array.from({ length: T }, () => R.normal()));
  close(S.effectiveTrials(ind).nEff, 20, 1.0);
  const base = ind[0];
  const dup = Array.from({ length: 20 }, () => Float64Array.from(base, v => v * 2 + 1));
  close(S.effectiveTrials(dup).nEff, 1, 1e-6);
  // Two independent clusters of 10 identical series -> 2.
  const two = [...Array(10).fill(ind[0]), ...Array(10).fill(ind[1])];
  close(S.effectiveTrials(two).nEff, 2, 0.05);
});

test('Jacobi eigenvalues of a known matrix', () => {
  // [[2,1],[1,2]] -> 3, 1 ; 3x3 with known spectrum
  const ev = S.symEigenvalues([2, 1, 1, 2], 2);
  close(ev[0], 3, 1e-10); close(ev[1], 1, 1e-10);
  const ev3 = S.symEigenvalues([4, 1, 2, 1, 2, 0, 2, 0, 3], 3);
  close(ev3.reduce((a, b) => a + b, 0), 9, 1e-10);
  close(ev3[0] * ev3[1] * ev3[2], 4 * 6 - 1 * 3 + 2 * (-4), 1e-9); // determinant = 13
});

test('binomial coefficients', () => {
  assert.equal(S.binom(16, 8), 12870);
  assert.equal(S.binom(10, 5), 252);
});

test('CSCV: pure-noise trials give PBO near 1/2', () => {
  const R = E.rng(11), T = 2000, N = 40;
  const cols = Array.from({ length: N }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()));
  const cv = S.cscv(cols, 10);
  assert.equal(cv.splits, 252);
  assert.ok(cv.pbo > 0.3 && cv.pbo < 0.75, `PBO ${cv.pbo}`);
  assert.ok(cv.reg.slope < 0.5, 'IS performance should not predict OOS for noise');
});

test('CSCV: one genuinely skilled trial among noise gives low PBO', () => {
  const R = E.rng(12), T = 2500, N = 40;
  const cols = Array.from({ length: N }, (_, j) =>
    Float64Array.from({ length: T }, () => 0.01 * R.normal() + (j === 0 ? 0.0015 : 0)));
  const cv = S.cscv(cols, 10);
  assert.ok(cv.pbo < 0.1, `PBO ${cv.pbo}`);
  assert.ok(cv.pLoss < 0.05);
});

test('haircut Sharpe: more trials, bigger haircut; BHY between single and Bonferroni', () => {
  const sr = 1.0 / Math.sqrt(252), T = 252 * 10;
  const h10 = S.haircutSharpe(sr, T, 10), h100 = S.haircutSharpe(sr, T, 100);
  assert.ok(h100.bonferroni.haircut > h10.bonferroni.haircut);
  assert.ok(h10.bhy.haircut >= h10.bonferroni.haircut - 1e-12 || h10.bhy.pAdj >= h10.bonferroni.pAdj);
  assert.ok(h10.bonferroni.sr < sr && h10.bonferroni.sr > 0);
  close(S.haircutSharpe(sr, T, 1).bonferroni.haircut, 0, 1e-6);
});

test('max drawdown', () => {
  close(S.maxDrawdown([0.1, -0.5, 0.2]), 0.5, 1e-12);
  assert.equal(S.maxDrawdown([0.01, 0.01]), 0);
});


// ======================================================== v2 statistics ==

test('exact expected maximum matches closed forms for N = 2 and N = 3', () => {
  close(S.expectedMaxSRExact(2, 1), 1 / Math.sqrt(Math.PI), 1e-7);
  close(S.expectedMaxSRExact(3, 1), 3 / (2 * Math.sqrt(Math.PI)), 1e-7);
  close(S.expectedMaxSRExact(2, 4), 2 / Math.sqrt(Math.PI), 1e-7, 'scales with sqrt(V)');
  assert.equal(S.expectedMaxSRExact(1, 1), 0);
});

test('exact expected maximum agrees with Monte Carlo and with the paper formula for large N', () => {
  const R = E.rng(21);
  for (const N of [5, 40]) {
    let acc = 0; const reps = 20000;
    for (let r = 0; r < reps; r++) { let m = -Infinity; for (let i = 0; i < N; i++) m = Math.max(m, R.normal()); acc += m; }
    close(S.expectedMaxSRExact(N, 1), acc / reps, 0.02, `N=${N}`);
  }
  // Gumbel approximation converges for large N (relative error < 1%)
  for (const N of [1000, 100000]) assert.ok(Math.abs(S.expectedMaxSR(N, 1) / S.expectedMaxSRExact(N, 1) - 1) < 0.01);
});

test('paper approximation misbehaves for small N, exact does not', () => {
  // E[max] of 1.5 "trials" must lie between E[max of 1] = 0 and E[max of 2]
  const ex = S.expectedMaxSRExact(1.5, 1);
  assert.ok(ex > 0 && ex < S.expectedMaxSRExact(2, 1));
});

test('expected maximum is monotone in N (exact)', () => {
  let prev = 0;
  for (const N of [1.2, 2, 3, 7, 20, 100, 1e4, 1e6]) { const v = S.expectedMaxSRExact(N, 1); assert.ok(v > prev, `N=${N}`); prev = v; }
});

test('implied trials inverts the exact expected maximum', () => {
  for (const N of [1.7, 5, 37, 800]) close(S.impliedTrials(S.expectedMaxSRExact(N, 0.01), 0.01), N, N * 1e-6 + 1e-6, `N=${N}`);
  assert.equal(S.impliedTrials(-0.1, 0.01), 1);
});

test('DSR is monotone: more trials never increase it, longer history with the same Sharpe does', () => {
  const sr = 0.08, V = 1 / 1000;
  let prev = 1;
  for (const N of [1, 2, 10, 100, 1000, 1e5]) { const d = S.dsrExact(sr, 1500, -0.5, 6, N, V).dsr; assert.ok(d <= prev + 1e-15, `N=${N}`); prev = d; }
  assert.ok(S.dsrExact(sr, 3000, 0, 3, 20, V).dsr > S.dsrExact(sr, 1000, 0, 3, 20, V).dsr);
});

test('PSR penalises negative skew and fat tails for a positive Sharpe', () => {
  const base = S.psr(0.08, 0, 1000, 0, 3);
  assert.ok(S.psr(0.08, 0, 1000, -1, 3) < base);
  assert.ok(S.psr(0.08, 0, 1000, 0, 10) < base);
  assert.ok(Number.isFinite(S.psr(2, 0, 100, 5, 1)), 'guards a negative variance factor');
});

test('Lo annualisation: i.i.d. gives sqrt(q); positive autocorrelation lowers it', () => {
  const R = E.rng(4), n = 20000;
  const iid = Float64Array.from({ length: n }, () => R.normal());
  close(S.loAnnualisation(iid, 252).eta, Math.sqrt(252), 0.6);
  const ar = new Float64Array(n); for (let t = 1; t < n; t++) ar[t] = 0.3 * ar[t - 1] + R.normal();
  assert.ok(S.loAnnualisation(ar, 252).eta < Math.sqrt(252) * 0.85);
});

test('performance metrics on a hand-checked series', () => {
  const m = S.perfMetrics([0.1, -0.05, 0.02, 0, -0.1], 252);
  close(m.mean, -0.006, 1e-12);
  close(m.mdd, 1 - (0.95 * 1.02 * 1 * 0.9) / 1, 1e-12, 'drawdown from the first peak');
  close(m.hitRate, 2 / 4, 1e-12, 'zero-return periods are inactive');
  close(m.sortino, -0.006 / Math.sqrt((0.0025 + 0.01) / 5), 1e-12);
  const g = Math.exp((Math.log(1.1) + Math.log(0.95) + Math.log(1.02) + Math.log(0.9)) / 5 * 252) - 1;
  close(m.cagr, g, 1e-9);
  close(m.calmar, g / m.mdd, 1e-9);
});

test('block statistics compose to the whole-series statistics', () => {
  const R = E.rng(8); const x = Float64Array.from({ length: 600 }, () => 0.01 * R.normal() + 0.0004);
  const blocks = [0, 1, 2, 3, 4, 5].map(b => S.blockStats(x, b * 100, (b + 1) * 100));
  const full = S.perfMetrics(x, 252);
  close(S.scoreBlocks(blocks, 600, 'sharpe', 252), full.sr, 1e-12);
  close(S.scoreBlocks(blocks, 600, 'sortino', 252), full.sortino, 1e-12);
  close(S.scoreBlocks(blocks, 600, 'cagr', 252), full.cagr, 1e-9);
  close(S.scoreBlocks(blocks, 600, 'calmar', 252), full.calmar, 1e-9);
});

test('CSCV with a non-Sharpe metric: noise ~ 1/2, skill low', () => {
  const R = E.rng(31), T = 1200;
  const noise = Array.from({ length: 20 }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()));
  const cv = S.cscvMetric(noise, 8, 'calmar', 252);
  assert.ok(cv.pbo > 0.25 && cv.pbo < 0.8, `noise PBO ${cv.pbo}`);
  const skill = noise.map((c, j) => j === 3 ? c.map(v => v + 0.002) : c);
  assert.ok(S.cscvMetric(skill, 8, 'sortino', 252).pbo < 0.1);
});

test('QL eigenvalues match Jacobi on random correlation matrices', () => {
  const R = E.rng(9);
  for (const n of [3, 12, 40]) {
    const cols = Array.from({ length: n }, () => Float64Array.from({ length: 200 }, () => R.normal()));
    const C = S.corrMatrix(cols);
    const a = S.symEigenvaluesQL(C, n), b = S.symEigenvalues(C, n);
    a.forEach((v, i) => close(v, b[i], 1e-9, `n=${n} i=${i}`));
    close(a.reduce((x, y) => x + y, 0), n, 1e-9, 'trace');
  }
});

test('effective-trials estimators recover known block structures', () => {
  const R = E.rng(17), T = 3000;
  // 6 independent clusters of 8 near-identical variants
  const f = Array.from({ length: 6 }, () => Float64Array.from({ length: T }, () => R.normal()));
  const cols = [];
  for (let k = 0; k < 6; k++) for (let j = 0; j < 8; j++) cols.push(f[k].map(v => v + 0.05 * R.normal()));
  const e = S.effectiveTrialsV2(cols);
  for (const key of ['pr', 'erank', 'clusters']) close(e[key], 6, 0.6, key);
  assert.ok(e.n90 <= 6);
  assert.ok(e.aggressive <= e.central + 1e-9 && e.central <= e.conservative + 1e-9, 'estimators are ordered');
  // fully independent -> close to N
  const ind = Array.from({ length: 30 }, () => Float64Array.from({ length: T }, () => R.normal()));
  const ei = S.effectiveTrialsV2(ind);
  assert.ok(ei.erank > 27 && ei.clusters === 30, JSON.stringify([ei.erank, ei.clusters]));
});

test('identical variants count once; never-trading variants are excluded', () => {
  const R = E.rng(19), T = 1000;
  const a = Float64Array.from({ length: T }, () => R.normal());
  const cols = [a, Float64Array.from(a), Float64Array.from(a), new Float64Array(T), Float64Array.from({ length: T }, () => R.normal())];
  const e = S.effectiveTrialsV2(cols);
  assert.equal(e.degenerate, 1);
  assert.equal(e.clusters, 2);
  // eigenvalues (3, 1): effective rank exp(H(.75,.25)) = 1.755, participation ratio 16/10
  close(e.erank, Math.exp(-(0.75 * Math.log(0.75) + 0.25 * Math.log(0.25))), 0.02);
  close(e.pr, 1.6, 0.02);
});

test('effective trials subsample large sets deterministically', () => {
  const R = E.rng(23), T = 300;
  const cols = Array.from({ length: 80 }, () => Float64Array.from({ length: T }, () => R.normal()));
  const a = S.effectiveTrialsV2(cols, { maxN: 40 }), b = S.effectiveTrialsV2(cols, { maxN: 40 });
  assert.equal(a.subsampled, true);
  assert.equal(a.erank, b.erank);
  assert.ok(a.erank <= 80);
});

test('SHA-256 matches published test vectors', () => {
  assert.equal(S.sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(S.sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(S.sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(S.sha256('é'), require('crypto').createHash('sha256').update('é').digest('hex'));
});

test('stationary bootstrap segments cover T with the right mean block length', () => {
  const R = S.prng(3); let segs = 0, total = 0;
  for (let i = 0; i < 400; i++) { const s = S.stationarySegments(1000, 10, R); for (let k = 0; k < s.length; k += 2) { assert.ok(s[k] >= 0 && s[k] < 1000); total += s[k + 1]; } segs += s.length / 2; }
  assert.equal(total, 400 * 1000);
  close(400 * 1000 / segs, 10, 0.8, 'mean segment length (truncation lowers it slightly)');
});

test('bootstrap moments equal direct computation on the materialised resample', () => {
  const R = E.rng(29), T = 300, N = 4;
  const cols = Array.from({ length: N }, () => Float64Array.from({ length: T }, () => R.normal() * 0.01));
  const boot = S.bootstrapMoments(cols, 3, 7, 1234);
  // regenerate the same segments and recompute directly
  const rand = S.prng(1234);
  for (let b = 0; b < 3; b++) {
    const segs = S.stationarySegments(T, 7, rand);
    for (let j = 0; j < N; j++) {
      const x = []; for (let k = 0; k < segs.length; k += 2) for (let l = 0; l < segs[k + 1]; l++) x.push(cols[j][(segs[k] + l) % T]);
      const m = S.moments(x);
      close(boot.meanStar[b * N + j], m.mean, 1e-14);
      close(boot.srStar[b * N + j], m.mean / m.std, 1e-10);
    }
  }
});

test('Reality Check and SPA: about 5% rejections under the null, power under an edge', () => {
  let rejRC = 0, rejSPA = 0; const reps = 60;
  for (let r = 0; r < reps; r++) {
    const R = E.rng(100 + r), T = 500;
    const cols = Array.from({ length: 10 }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()));
    const boot = S.bootstrapMoments(cols, 300, 5, 7 + r);
    const t = S.realityCheckSPA(cols, boot);
    rejRC += t.rc.p <= 0.05; rejSPA += t.spa.pConsistent <= 0.05;
    assert.ok(t.spa.pLower <= t.spa.pConsistent + 1e-12 && t.spa.pConsistent <= t.spa.pUpper + 1e-12, 'SPA p ordering');
  }
  assert.ok(rejRC / reps <= 0.15 && rejSPA / reps <= 0.15, `null rejections RC ${rejRC}, SPA ${rejSPA} of ${reps}`);
  const R = E.rng(77), T = 1000;
  const cols = Array.from({ length: 10 }, (_, j) => Float64Array.from({ length: T }, () => 0.01 * R.normal() + (j === 2 ? 0.0015 : 0)));
  const t = S.realityCheckSPA(cols, S.bootstrapMoments(cols, 400, 5, 9));
  assert.ok(t.rc.p < 0.05 && t.spa.pConsistent < 0.05);
  assert.equal(t.rc.best, 2);
});

test('SPA is not dragged down by adding many poor variants; the Reality Check is', () => {
  const R = E.rng(55), T = 800;
  const good = Float64Array.from({ length: T }, () => 0.01 * R.normal() + 0.0009);
  const few = [good, ...Array.from({ length: 3 }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()))];
  const poor = Array.from({ length: 60 }, () => Float64Array.from({ length: T }, () => 0.03 * R.normal() - 0.002));
  const many = [...few, ...poor];
  const a = S.realityCheckSPA(few, S.bootstrapMoments(few, 400, 5, 3));
  const b = S.realityCheckSPA(many, S.bootstrapMoments(many, 400, 5, 3));
  assert.ok(b.rc.p >= a.rc.p, 'RC gets more conservative');
  assert.ok(b.spa.pConsistent - a.spa.pConsistent < 0.1, `SPA moved ${a.spa.pConsistent} -> ${b.spa.pConsistent}`);
});

test('bootstrap haircut: identical copies do not change the adjusted p; independent copies raise it', () => {
  const R = E.rng(61), T = 1000;
  const w = Float64Array.from({ length: T }, () => 0.01 * R.normal() + 0.0008);
  const srOf = cols => cols.map(c => S.sharpe(c));
  const one = [w, Float64Array.from({ length: T }, () => 0.01 * R.normal())];
  const copies = [...one, ...Array.from({ length: 20 }, () => Float64Array.from(one[1]))];
  const indep = [...one, ...Array.from({ length: 20 }, () => Float64Array.from({ length: T }, () => 0.01 * R.normal()))];
  const h1 = S.bootstrapHaircut(one, S.bootstrapMoments(one, 500, 5, 4), srOf(one), 0);
  const h2 = S.bootstrapHaircut(copies, S.bootstrapMoments(copies, 500, 5, 4), srOf(copies), 0);
  const h3 = S.bootstrapHaircut(indep, S.bootstrapMoments(indep, 500, 5, 4), srOf(indep), 0);
  close(h2.pAdj, h1.pAdj, 0.02, 'copies');
  assert.ok(h3.pAdj > h1.pAdj, 'independent alternatives');
  assert.ok(h1.srAdj <= S.sharpe(w));
});

test('quantile and extent', () => {
  close(S.quantile([3, 1, 2, 4], 0.5), 2.5, 1e-12);
  assert.deepEqual(S.extent([3, NaN, -1, 7]), [-1, 7]);
  const big = Float64Array.from({ length: 300000 }, (_, i) => i);
  assert.deepEqual(S.extent(big), [0, 299999]);
  assert.equal(S.histogram(big, 10).counts.reduce((a, b) => a + b, 0), 300000);
});
