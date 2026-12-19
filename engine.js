/*
 * engine.js — market simulation, strategy sweeps, sample splits and the full
 * validation pipeline.
 *
 * Depends on stats.js (OFStats), data.js (OFData) and verdict.js (OFVerdict).
 * No DOM. Runs in the page, in worker.js and in Node.
 *
 * Sample design
 *   IN-SAMPLE (IS)        the only data the search and the winner selection see.
 *   OUT-OF-SAMPLE (OOS)   validation period right after IS; the winner is scored
 *                         here, and every look is counted as a test.
 *   LOCKBOX               final period, evaluated only on an explicit request
 *                         (cfg.openLockbox) and logged in the experiment ledger.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./stats.js') : root.OFStats;
  const D = node ? require('./data.js') : root.OFData;
  const V = node ? require('./verdict.js') : root.OFVerdict;
  const RS = node ? require('./research.js') : root.OFResearch;
  const api = factory(S, D, V, RS);
  if (node) module.exports = api;
  else root.OFEngine = api;
})(typeof self !== 'undefined' ? self : this, function (S, D, V, RS) {
  'use strict';

  const VERSION = '3.0.0';
  /** Methodology version: bumps whenever a statistical rule or threshold changes. */
  const METHODOLOGY = 'M3.0';

  // ------------------------------------------------------------ random ----

  /** mulberry32: small, fast, seedable PRNG returning floats in [0,1). */
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    next.normal = () => {
      if (spare !== null) { const s = spare; spare = null; return s; }
      let u = 0;
      while (u === 0) u = next();
      const v = next();
      const r = Math.sqrt(-2 * Math.log(u));
      spare = r * Math.sin(2 * Math.PI * v);
      return r * Math.cos(2 * Math.PI * v);
    };
    /** Student-t with nu dof, scaled to unit variance (nu > 2). */
    next.studentT = (nu) => {
      let chi = 0;
      for (let i = 0; i < nu; i++) { const z = next.normal(); chi += z * z; }
      return next.normal() / Math.sqrt(chi / nu) / Math.sqrt(nu / (nu - 2));
    };
    return next;
  }

  /** Derive independent sub-seeds from a master seed (splitmix-style). */
  function subSeed(seed, k) {
    let z = (seed * 0x9E3779B1 + k * 0x85EBCA77) >>> 0;
    z = Math.imul(z ^ (z >>> 16), 0x7feb352d) >>> 0;
    z = Math.imul(z ^ (z >>> 15), 0x846ca68b) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) || 1;
  }

  // ------------------------------------------------------------ market ----

  /**
   * Synthetic single-asset daily market: GARCH(1,1) volatility (alpha .06,
   * beta .92, finite fourth moment), Student-t(6) shocks and an optional hidden
   * two-state trend regime adding +/- `trend` annual drift, switching on average
   * every `regimeDays` days. trend = 0: nothing to find.
   */
  function simulateMarket(o) {
    const u = simulateUniverse({ ...o, assets: 1 });
    return { logRet: u.logRets[0], regime: u.regimes[0], ppy: 252 };
  }

  /**
   * Synthetic multi-asset universe. Each asset has its own GARCH variance and
   * its own hidden regime; shocks share one common factor with correlation
   * `corr`. Asset 1 of a 1-asset universe is identical to simulateMarket.
   */
  function simulateUniverse(o) {
    const A = Math.max(1, o.assets | 0 || 1), n = o.days, ppy = 252;
    const R = rng(o.seed);
    const h0 = (o.vol * o.vol) / ppy;
    const alpha = 0.06, beta = 0.92;
    const omega = h0 * (1 - alpha - beta);
    const mu = (o.drift || 0) / ppy;
    const pSwitch = 1 / Math.max(o.regimeDays || 150, 2);
    const rho = A > 1 ? Math.min(Math.max(o.corr ?? 0.3, 0), 0.99) : 0;
    const logRets = [], regimes = [];
    const h = new Float64Array(A).fill(h0), eps = new Float64Array(A), s = new Int8Array(A);
    for (let i = 0; i < A; i++) { logRets.push(new Float64Array(n)); regimes.push(new Int8Array(n)); s[i] = R() < 0.5 ? 1 : -1; }
    for (let t = 0; t < n; t++) {
      const f = A > 1 ? R.studentT(6) : 0;
      for (let i = 0; i < A; i++) {
        h[i] = omega + alpha * eps[i] * eps[i] + beta * h[i];
        if (R() < pSwitch) s[i] = -s[i];
        regimes[i][t] = s[i];
        const z = A > 1 ? Math.sqrt(rho) * f + Math.sqrt(1 - rho) * R.studentT(6) : R.studentT(6);
        eps[i] = Math.sqrt(h[i]) * z;
        logRets[i][t] = mu + s[i] * (o.trend || 0) / ppy + eps[i];
      }
    }
    return { logRets, regimes, names: Array.from({ length: A }, (_, i) => A === 1 ? 'Asset' : 'Asset ' + (i + 1)), ppy };
  }

  // -------------------------------------------------------- strategies ----

  const linspace = (a, b, n) => n === 1 ? [a] : Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
  const geomspace = (a, b, n) => n === 1 ? [a] : Array.from({ length: n }, (_, i) => a * Math.pow(b / a, i / (n - 1)));
  const uniqInts = arr => [...new Set(arr.map(Math.round))];

  /**
   * Strategy families. grid(n) gives the two parameter axes; signal() returns
   * the position decided at the close of day t (held over t+1), using data up
   * to and including t only.
   */
  const FAMILIES = {
    macross: {
      name: 'Moving-average crossover',
      short: 'MA crossover',
      grid(n) {
        const xs = uniqInts(geomspace(3, 60, n));
        const ys = uniqInts(geomspace(20, 250, n));
        return { xs, ys, xLabel: 'fast window', yLabel: 'slow window', valid: (x, y) => x < y };
      },
      maxLookback: g => Math.max(...g.ys),
      signal(lp, P, x, y, longShort) {
        const T = lp.length, pos = new Float64Array(T);
        for (let t = y; t < T; t++) {
          const f = (P[t + 1] - P[t + 1 - x]) / x;
          const s = (P[t + 1] - P[t + 1 - y]) / y;
          pos[t] = f > s ? 1 : (longShort ? -1 : 0);
        }
        return pos;
      },
      label: (x, y) => `MA ${x}/${y}`,
    },
    tsmom: {
      name: 'Time-series momentum',
      short: 'Momentum',
      grid(n) {
        const xs = uniqInts(geomspace(10, 250, n));
        const ys = linspace(0, 1.2, n).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'lookback (days)', yLabel: 'entry threshold (σ)', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs) + 60,
      signal(lp, P, x, k, longShort, sig) {
        const T = lp.length, pos = new Float64Array(T);
        for (let t = x; t < T; t++) {
          const m = lp[t] - lp[t - x];
          const band = k * sig[t] * Math.sqrt(x);
          pos[t] = m > band ? 1 : (m < -band ? (longShort ? -1 : 0) : 0);
        }
        return pos;
      },
      label: (x, y) => `Mom ${x}d, ${y}σ`,
    },
    meanrev: {
      name: 'Bollinger mean reversion',
      short: 'Mean reversion',
      grid(n) {
        const xs = uniqInts(geomspace(5, 120, n));
        const ys = linspace(0.5, 2.5, n).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'window (days)', yLabel: 'entry z-score', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs),
      signal(lp, P, x, k, longShort, sig, Q) {
        const T = lp.length, pos = new Float64Array(T);
        let p = 0;
        for (let t = x; t < T; t++) {
          const m = (P[t + 1] - P[t + 1 - x]) / x;
          const v = (Q[t + 1] - Q[t + 1 - x]) / x - m * m;
          const sd = Math.sqrt(Math.max(v, 1e-14));
          const z = (lp[t] - m) / sd;
          if (p === 0) { if (z < -k) p = 1; else if (z > k && longShort) p = -1; }
          else if (p === 1 && z >= 0) p = 0;
          else if (p === -1 && z <= 0) p = 0;
          pos[t] = p;
        }
        return pos;
      },
      label: (x, y) => `BB ${x}d, z ${y}`,
    },
  };

  /** Precompute per-asset series used by the signals (all causal). */
  function prepAsset(logRet) {
    const T = logRet.length;
    const lp = new Float64Array(T);
    let acc = 0;
    for (let t = 0; t < T; t++) { acc += logRet[t]; lp[t] = acc; }
    const P = new Float64Array(T + 1), Q = new Float64Array(T + 1);
    for (let t = 0; t < T; t++) { P[t + 1] = P[t] + lp[t]; Q[t + 1] = Q[t] + lp[t] * lp[t]; }
    const sig = new Float64Array(T);
    let s1 = 0, s2 = 0;
    for (let t = 0; t < T; t++) {
      s1 += logRet[t]; s2 += logRet[t] * logRet[t];
      if (t >= 60) { s1 -= logRet[t - 60]; s2 -= logRet[t - 60] * logRet[t - 60]; }
      const n = Math.min(t + 1, 60);
      sig[t] = Math.sqrt(Math.max(s2 / n - (s1 / n) * (s1 / n), 1e-12));
    }
    const simple = new Float64Array(T);
    for (let t = 0; t < T; t++) simple[t] = Math.expm1(logRet[t]);
    return { lp, P, Q, sig, simple, T };
  }

  /**
   * Returns of one variant on a universe of assets, net of costs.
   * Weights at the close of t: equal (pos/A) or inverse-volatility
   * (pos_i/sigma_i / sum_j 1/sigma_j), so gross exposure never exceeds 1.
   * Return at t+1: sum_i w_i(t) r_i(t+1) - cost * sum_i |w_i(t) - w_i(t-1)|.
   * Returns per-period net return, turnover and gross/net exposure from `warm`.
   */
  function variantReturns(prep, fam, x, y, o, warm) {
    const A = prep.length, T = prep[0].T;
    const pos = prep.map(p => fam.signal(p.lp, p.P, x, y, o.longShort, p.sig, p.Q));
    const n = T - warm;
    const ret = new Float64Array(n), turn = new Float32Array(n), gross = new Float32Array(n), net = new Float32Array(n), herf = new Float32Array(n);
    const cost = (o.costBps || 0) / 1e4;
    const wPrev = new Float64Array(A), wPrev2 = new Float64Array(A), w = new Float64Array(A);
    const weights = t => {
      if (o.weighting === 'invvol' && A > 1) {
        let den = 0;
        for (let i = 0; i < A; i++) den += 1 / prep[i].sig[t];
        for (let i = 0; i < A; i++) w[i] = pos[i][t] / prep[i].sig[t] / den;
      } else for (let i = 0; i < A; i++) w[i] = pos[i][t] / A;
    };
    // weights decided at close of (warm-2) and (warm-1)
    weights(warm - 2); wPrev2.set(w);
    weights(warm - 1); wPrev.set(w);
    for (let t = warm; t < T; t++) {
      let r = 0, tc = 0, g = 0, nt = 0, h2 = 0;
      for (let i = 0; i < A; i++) {
        r += wPrev[i] * prep[i].simple[t];
        tc += Math.abs(wPrev[i] - wPrev2[i]);
        g += Math.abs(wPrev[i]); nt += wPrev[i]; h2 += wPrev[i] * wPrev[i];
      }
      const k = t - warm;
      ret[k] = r - cost * tc; turn[k] = tc; gross[k] = g; net[k] = nt; herf[k] = h2 > 0 ? (g * g) / h2 : 0;
      weights(t); wPrev2.set(wPrev); wPrev.set(w);
    }
    return { ret, turn, gross, net, herf };
  }

  /**
   * Parameter sweep of one family over a universe (array of log-return series
   * of equal length). Backward compatible: sweep(logRet, o) for one asset.
   */
  function sweep(universe, o) {
    if (universe instanceof Float64Array || (Array.isArray(universe) && typeof universe[0] === 'number')) universe = [universe];
    const fam = FAMILIES[o.family];
    if (!fam) throw new Error('Unknown strategy family: ' + o.family);
    const T = universe[0].length;
    const g = fam.grid(o.gridN);
    const warm = fam.maxLookback(g) + 2;
    if (T - warm < 250) throw new Error(`Series too short: ${T} observations, the sweep needs at least ${warm + 250}.`);
    const prep = universe.map(prepAsset);
    const trials = [];
    g.ys.forEach((y, j) => g.xs.forEach((x, i) => {
      if (!g.valid(x, y)) return;
      const r = variantReturns(prep, fam, x, y, o, warm);
      trials.push({ x, y, i, j, label: fam.label(x, y), ...r });
    }));
    return { grid: { xs: g.xs, ys: g.ys, xLabel: g.xLabel, yLabel: g.yLabel }, trials, warm, family: fam.name, familyKey: o.family };
  }

  /**
   * Identity of a simulated dataset: the generator's parameters (not the
   * search settings), so different searches of one market share a key.
   */
  function syntheticKey(cfg) {
    return S.sha256(JSON.stringify(['synthetic', VERSION, cfg.seed, cfg.years, cfg.oosYears ?? 1, cfg.lockYears ?? 2, cfg.vol, cfg.drift || 0, cfg.trend,
      cfg.regimeDays, cfg.assets || 1, (cfg.assets || 1) > 1 ? (cfg.assetCorr ?? 0.3) : 0]));
  }

  /** Warm-up length a family needs (so splits can be sized before simulating). */
  function warmUp(family, gridN) { const f = FAMILIES[family]; return f.maxLookback(f.grid(gridN)) + 2; }

  // ------------------------------------------------- legacy CSV helpers ----
  // Kept for backward compatibility; the platform uses data.js loaders.
  function parseCSV(text) { return D.parseCSV(text); }
  function inferPeriodsPerYear(dates) { return D.inferPeriodsPerYear(dates.map(d => Date.parse(d)).filter(Number.isFinite)); }
  function pricesFromCSV(text) {
    const r = D.loadPrices(text, { todayMs: Infinity });
    if (r.report.errors.length) throw new Error(r.report.errors[0].msg);
    const a = r.assets[r.assets.length - 1];
    return { logRet: a.logRet, ppy: r.ppy, column: a.name, n: a.n };
  }
  function matrixFromCSV(text) {
    const r = D.loadVariants(text, { todayMs: Infinity });
    if (r.report.errors.length) throw new Error(r.report.errors[0].msg);
    return { trials: r.trials, ppy: r.ppy, isPrices: r.isLevels };
  }

  // ------------------------------------------------------------ helpers ----

  function downsample(arr, points) {
    const step = Math.max(1, Math.floor(arr.length / points));
    const out = [];
    for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
    if ((arr.length - 1) % step) out.push(arr[arr.length - 1]);
    return out;
  }
  function logEquity(ret) {
    const out = new Float64Array(ret.length);
    let e = 0;
    for (let t = 0; t < ret.length; t++) { e += Math.log1p(Math.max(ret[t], -0.999999)); out[t] = e; }
    return out;
  }
  const mean = a => { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; };

  /** Per-variant metrics on a slice [a, b). */
  function sliceMetrics(tr, a, b, ppy, costBps) {
    const r = tr.ret.subarray(a, b);
    const m = S.perfMetrics(r, ppy);
    const mo = S.moments(r);
    let to = 0, g = 0, nt = 0, h = 0, hn = 0;
    if (tr.turn) {
      for (let t = a; t < b; t++) { to += tr.turn[t]; g += tr.gross[t]; nt += tr.net[t]; if (tr.herf[t] > 0) { h += tr.herf[t]; hn++; } }
    }
    const n = b - a;
    return { ...m, skew: mo.skew, kurt: mo.kurt, turnover: to / n * ppy, costDrag: to / n * ppy * (costBps || 0) / 1e4,
      gross: g / n, net: nt / n, effPositions: hn ? h / hn : 0 };
  }

  function scoreOf(m, metric) { const v = S.METRICS[metric].get(m); return Number.isFinite(v) ? v : (v > 0 ? 1e6 : -1e6); }
  /** The selection step, isolated so the leakage check can re-run it. */
  function selectWinner(trials, nIS, ppy, metric) {
    return argmaxBy(trials.map(t => S.perfMetrics(t.ret.subarray(0, nIS), ppy)), metric);
  }
  function argmaxBy(list, metric) { let b = 0; list.forEach((m, k) => { if (scoreOf(m, metric) > scoreOf(list[b], metric)) b = k; }); return b; }

  /** Choose CSCV block count so the work stays bounded. */
  function chooseS(T, N, requested, metric) {
    let s = requested || 14;
    const budget = metric === 'sharpe' ? 2.5e8 : 2e7;
    while (s > 4 && (Math.floor(T / s) < 20 || S.binom(s, s / 2) * s * N > budget)) s -= 2;
    return s;
  }

  // ------------------------------------------------------------ pipeline ----

  /**
   * Build the trial set and the IS/OOS/LOCKBOX split for a config.
   * Returns { ok:false, report } on invalid data.
   */
  function buildTrials(cfg) {
    const report = { errors: [], warnings: [], info: [] };
    let trials, grid = null, family = null, ppy = 252, market = null, hash, dataset, universe = null, warm = 0, names = null, split;
    if (cfg.source === 'synthetic') {
      ppy = 252;
      warm = warmUp(cfg.family, cfg.gridN);
      const nIS = Math.round(cfg.years * ppy), nOOS = Math.round((cfg.oosYears ?? 1) * ppy), nLock = Math.round((cfg.lockYears ?? 2) * ppy);
      const u = simulateUniverse({ days: warm + nIS + nOOS + nLock, seed: cfg.seed, vol: cfg.vol, drift: cfg.drift || 0,
        trend: cfg.trend, regimeDays: cfg.regimeDays, assets: cfg.assets || 1, corr: cfg.assetCorr });
      universe = u.logRets; names = u.names;
      const sw = sweep(universe, cfg);
      trials = sw.trials; grid = sw.grid; family = sw.family;
      market = { regimes: u.regimes.map(r => downsample(Array.from(r.slice(warm)), 600)) };
      hash = syntheticKey(cfg);
      dataset = { kind: 'synthetic', hash, rows: warm + nIS + nOOS + nLock, assets: names, description: `Simulated GARCH-t market, seed ${cfg.seed}` };
      report.info.push({ code: 'synthetic', msg: `Simulated ${cfg.assets || 1} asset${(cfg.assets || 1) > 1 ? 's' : ''}, seed ${cfg.seed}: hidden trend ${(cfg.trend * 100).toFixed(0)}% a year.` });
      split = { nIS, nOOS, nLock };
    } else if (cfg.source === 'prices') {
      const L = D.loadPrices(cfg.csv, { ppy: cfg.ppy || 0, todayMs: cfg.todayMs });
      Object.assign(report, L.report);
      hash = L.hash;
      if (L.report.errors.length) return { ok: false, report, hash };
      ppy = L.ppy;
      universe = L.assets.map(a => a.logRet); names = L.assets.map(a => a.name);
      warm = warmUp(cfg.family, cfg.gridN);
      const avail = universe[0].length - warm;
      if (avail < 300) { report.errors.push({ code: 'insufficient', msg: `After the ${warm}-period warm-up only ${Math.max(avail, 0)} periods remain; at least 300 are needed for IS, OOS and lockbox.` }); return { ok: false, report, hash }; }
      const sw = sweep(universe, cfg);
      trials = sw.trials; grid = sw.grid; family = sw.family;
      const nLock = Math.round(avail * (cfg.lockFrac ?? 0.15)), nOOS = Math.round(avail * (cfg.oosFrac ?? 0.2));
      split = { nIS: avail - nLock - nOOS, nOOS, nLock };
      dataset = { kind: 'prices', hash, rows: L.assets[0].n, assets: names, start: L.dates ? new Date(L.dates[0]).toISOString().slice(0, 10) : null, end: L.dates ? new Date(L.dates[L.dates.length - 1]).toISOString().slice(0, 10) : null, description: `Uploaded prices: ${names.join(', ')}` };
    } else if (cfg.source === 'variants') {
      const L = D.loadVariants(cfg.csv, { ppy: cfg.ppy || 0, todayMs: cfg.todayMs });
      Object.assign(report, L.report);
      hash = L.hash;
      if (L.report.errors.length) return { ok: false, report, hash };
      ppy = L.ppy;
      trials = L.trials.map((t, k) => ({ ...t, i: k, j: 0 }));
      family = 'Uploaded variants';
      const T = trials[0].ret.length;
      const nLock = Math.round(T * (cfg.lockFrac ?? 0.15)), nOOS = Math.round(T * (cfg.oosFrac ?? 0.2));
      split = { nIS: T - nLock - nOOS, nOOS, nLock };
      dataset = { kind: 'variants', hash, rows: T, variants: trials.length, description: `Uploaded variant matrix (${trials.length} columns)` };
    } else if (cfg.source === 'arrays') {
      // Programmatic use (tests, calibration): cfg.trials = [{label, ret: Float64Array}], cfg.ppy.
      ppy = cfg.ppy || 252;
      trials = cfg.trials.map((t, k) => ({ label: t.label || 'v' + (k + 1), ret: t.ret, i: k, j: 0 }));
      family = 'Programmatic variants';
      const T = trials[0].ret.length;
      const nLock = Math.round(T * (cfg.lockFrac ?? 0)), nOOS = Math.round(T * (cfg.oosFrac ?? 0));
      split = { nIS: T - nLock - nOOS, nOOS, nLock };
      hash = S.sha256('arrays:' + T + ':' + trials.length + ':' + Array.from(trials[0].ret.slice(0, 50)).join(','));
      dataset = { kind: 'arrays', hash, rows: T, variants: trials.length, description: 'Programmatic variants' };
    } else throw new Error('Unknown data source: ' + cfg.source);
    // Equal-weight market return aligned with the trial returns (for regimes, beta, rolling).
    let mkt = null;
    if (universe) {
      const n = universe[0].length - warm;
      mkt = new Float64Array(n);
      for (let t = 0; t < n; t++) { let s = 0; for (const u of universe) s += Math.expm1(u[warm + t]); mkt[t] = s / universe.length; }
    }
    return { ok: true, report, trials, grid, family, ppy, market, hash, dataset, universe, warm, names, split, mkt };
  }

  /**
   * Data-leakage and process checks. Every check returns status pass/warn/fail.
   */
  function leakageChecks(cfg, B, winnerIdx, isMetrics, metric, history, lockboxOpened, minTRLyears) {
    const checks = [];
    const add = (id, status, title, detail) => checks.push({ id, status, title, detail });
    const { nIS, nOOS, nLock } = B.split;
    // 1. Look-ahead: for a sample of variants (winner included) and several cut
    //    points inside the in-sample period, scramble every return from the cut
    //    on and recompute the positions. Positions decided before the cut must
    //    be bit-for-bit identical; a strategy that peeks even one bar ahead fails.
    if (B.universe) {
      const fam = FAMILIES[cfg.family];
      const sample = [];
      const step = Math.max(1, Math.floor(B.trials.length / 10));
      for (let k = 0; k < B.trials.length; k += step) sample.push(k);
      if (!sample.includes(winnerIdx)) sample.push(winnerIdx);
      const cuts = [0.25, 0.5, 0.75, 1].map(f => B.warm + Math.max(2, Math.floor(nIS * f)) - 1);
      const R = rng(subSeed(cfg.seed || 1, 313));
      const base = B.universe.map(prepAsset);
      let changed = 0, compared = 0;
      for (const c of cuts) {
        const alt = B.universe.map(r => { const a = Float64Array.from(r); for (let t = c; t < a.length; t++) a[t] = (R() - 0.5) * 0.1; return a; }).map(prepAsset);
        for (const k of sample) {
          const t = B.trials[k];
          for (let i = 0; i < base.length; i++) {
            const p1 = fam.signal(base[i].lp, base[i].P, t.x, t.y, cfg.longShort, base[i].sig, base[i].Q);
            const p2 = fam.signal(alt[i].lp, alt[i].P, t.x, t.y, cfg.longShort, alt[i].sig, alt[i].Q);
            for (let s = 0; s < c; s++) { compared++; if (p1[s] !== p2[s]) { changed++; break; } }
          }
        }
      }
      add('lookahead', changed === 0 ? 'pass' : 'fail', changed === 0 ? 'No look-ahead detected' : 'Look-ahead detected',
        changed === 0
          ? `For ${sample.length} variants (winner included) the returns after four cut points inside the in-sample period were replaced with noise; every position decided before each cut stayed bit-for-bit identical (${compared.toLocaleString()} positions compared).`
          : `Positions decided before a cut changed when only later data was altered (${changed} cases): the strategy uses information from the future.`);
    } else {
      add('lookahead', 'warn', 'Look-ahead cannot be verified', 'Variant returns were uploaded, so the signals cannot be re-run on altered data. Overfit Lab can only check that selection uses in-sample rows.');
    }
    // 2. Selection independence: scramble every row after the in-sample period
    //    (for all variants) and run the selection again; the winner must not move.
    {
      const R = rng(subSeed(cfg.seed || 1, 991));
      const scrambled = B.trials.map(t => {
        const r = Float64Array.from(t.ret);
        for (let i = nIS; i < r.length; i++) r[i] = (R() - 0.5) * 0.2;
        return { ret: r };
      });
      const w2 = selectWinner(scrambled, nIS, B.ppy, metric);
      add('selection', w2 === winnerIdx ? 'pass' : 'fail', w2 === winnerIdx ? 'Selection used in-sample data only' : 'Selection depends on post-sample data',
        `Every out-of-sample and lockbox row was replaced with random numbers and the selection re-run: the winner ${w2 === winnerIdx ? 'did not change' : 'changed'}. Effective trials, the bootstrap and CSCV also read in-sample rows only.`);
    }
    // 3. Ordering / overlap
    const ok = nIS > 0 && nOOS >= 0 && nLock >= 0;
    add('overlap', ok ? 'pass' : 'fail', ok ? 'In-sample, out-of-sample and lockbox do not overlap' : 'Periods overlap',
      `In-sample periods 1–${nIS}, out-of-sample ${nIS + 1}–${nIS + nOOS}, lockbox ${nIS + nOOS + 1}–${nIS + nOOS + nLock} (after a ${B.warm}-period indicator warm-up). Positions are set at a close and earn the next period's return, so no embargo is needed between segments.`);
    // 4. Test lengths
    const y = n => n / B.ppy;
    const lenStatus = n => n === 0 ? 'fail' : y(n) < 1 ? 'warn' : 'pass';
    add('oos_length', lenStatus(nOOS), nOOS ? `${y(nOOS).toFixed(1)} years of out-of-sample data` : 'No out-of-sample period',
      nOOS ? (y(nOOS) < 1 ? 'Less than a year: the out-of-sample Sharpe has a standard error near 1 and confirms almost nothing.' : 'Enough to catch a collapse, not enough to confirm a modest edge on its own.') : 'Without an out-of-sample period the winner is never scored on unseen data.');
    const needLock = Number.isFinite(minTRLyears) ? minTRLyears : Infinity;
    add('lockbox_length', nLock === 0 ? 'fail' : y(nLock) < Math.min(needLock, 1) ? 'warn' : y(nLock) < needLock ? 'warn' : 'pass',
      nLock ? `${y(nLock).toFixed(1)} years of lockbox data` : 'No lockbox',
      nLock ? `To confirm the haircut Sharpe at 95% the lockbox would need about ${Number.isFinite(needLock) ? needLock.toFixed(1) + ' years' : 'an unlimited history (haircut Sharpe is zero)'}; ${y(nLock) >= needLock ? 'it is long enough.' : 'it is shorter, so a pass is weak evidence and a fail is not proof of luck.'}` : 'Without a lockbox there is no final untouched test.');
    // 5. Repeated testing (from the ledger)
    const h = history || {};
    const opens = h.lockboxOpens || 0;
    if (opens > 0 && h.lockboxOpenedByOther) {
      add('lockbox_state', 'fail', 'Searched after the lockbox was seen',
        `The lockbox of this dataset was opened by an earlier configuration (${opens} opening${opens > 1 ? 's' : ''} recorded). Any search run afterwards could have been steered by what it showed, so for this configuration the lockbox is in-sample data, opened or not.`);
    } else
    add('lockbox_state', lockboxOpened ? (opens > 1 ? 'fail' : 'pass') : 'pass',
      lockboxOpened ? (opens > 1 ? `Lockbox opened ${opens} times on this dataset` : 'Lockbox opened once') : 'Lockbox untouched',
      lockboxOpened ? (opens > 1 ? 'Each look after a change of settings turns the lockbox into another in-sample period. Treat the result as in-sample.' : 'This is the first look at the lockbox for this dataset.') : 'Nothing in this analysis has read the lockbox rows. Open it once, when the research is final.');
    const configs = h.configsOnDataset || 1;
    add('reoptimised', configs > 10 ? 'fail' : configs > 3 ? 'warn' : 'pass',
      configs > 1 ? `${configs} configurations tried on this dataset` : 'First configuration on this dataset',
      configs > 1 ? `Your ledger shows ${configs} distinct set-ups (families, grids, costs, metrics) run on the same data, ${(h.variantsOnDataset || 0).toLocaleString()} variants in all. Those earlier searches are not in N; the robustness tab shows the deflation with them included.` : 'No earlier searches of this dataset are recorded in your ledger.');
    return checks;
  }

  /**
   * Full validation pipeline. Pure function of cfg (plus cfg.history from the
   * ledger); every random step is seeded from cfg.seed / cfg.bootSeed.
   */
  /** Engine defaults applied to every configuration (shared with the UI so experiment IDs agree). */
  function normalizeConfig(cfg) {
    return { metric: 'sharpe', B: 500, block: 0, S: 14, oosYears: 1, lockYears: 2, assets: 1, assetCorr: 0.3, weighting: 'equal', ...cfg };
  }

  function analyze(cfg, onProgress) {
    const prog = (stage, f) => onProgress && onProgress(stage, f);
    const t0 = Date.now();
    cfg = normalizeConfig(cfg);
    prog('Loading data', 0.01);
    const Bt = buildTrials(cfg);
    if (!Bt.ok) return { ok: false, report: Bt.report, datasetHash: Bt.hash, version: VERSION };
    const { trials, ppy, split } = Bt;
    const { nIS, nOOS, nLock } = split;
    const N = trials.length;
    if (N < 2) return { ok: false, report: { ...Bt.report, errors: [...Bt.report.errors, { code: 'few_variants', msg: 'Need at least 2 variants.' }] }, version: VERSION };
    if (nIS < 120) return { ok: false, report: { ...Bt.report, errors: [...Bt.report.errors, { code: 'insufficient', msg: `Only ${nIS} in-sample periods after the out-of-sample and lockbox split.` }] }, version: VERSION };
    const metric = cfg.metric;
    const ann = Math.sqrt(ppy);

    prog('Measuring each variant in sample', 0.05);
    const isCols = trials.map(t => t.ret.subarray(0, nIS));
    const isM = trials.map(t => sliceMetrics(t, 0, nIS, ppy, cfg.costBps));
    const best = selectWinner(trials, nIS, ppy, metric);
    const b = isM[best];
    const srIS = isM.map(m => m.sr);
    const mSR = mean(srIS);
    const varCross = srIS.reduce((a, v) => a + (v - mSR) * (v - mSR), 0) / (N - 1);
    const varNull = 1 / (nIS - 1);
    const varSR = Math.max(varCross, varNull);

    prog('Estimating independent trials', 0.12);
    const eff = S.effectiveTrialsV2(isCols, { maxN: 500 });

    prog('Bootstrapping the whole search', 0.2);
    const block = cfg.block || Math.max(5, Math.round(Math.pow(nIS, 1 / 3)));
    const Bn = N * nIS > 4e6 ? Math.min(cfg.B, 200) : cfg.B;
    const bootSeed = cfg.bootSeed || subSeed(cfg.seed || 7, 17);
    const boot = S.bootstrapMoments(isCols, Bn, block, bootSeed, f => prog('Bootstrapping the whole search', 0.2 + 0.3 * f));
    const rcspa = S.realityCheckSPA(isCols, boot);
    const hc = S.bootstrapHaircut(isCols, boot, srIS, best);
    // Bootstrap-implied N: E[max_k (SR*_k - SR_k)] matched to the exact iid formula.
    let vb = 0;
    for (let j = 0; j < N; j++) {
      let m1 = 0, m2 = 0;
      for (let k = 0; k < Bn; k++) { const z = boot.srStar[k * N + j] - srIS[j]; m1 += z; m2 += z * z; }
      vb += m2 / Bn - (m1 / Bn) ** 2;
    }
    vb /= N;
    const impliedN = Math.min(N, Math.max(1, S.impliedTrials(hc.nullMeanMax, vb)));

    // Deflated Sharpe under each N estimate (exact E[max]); paper formula for reference.
    const dsrAt = n => { const d = S.dsrExact(b.sr, nIS, b.skew, b.kurt, Math.max(1, n), varSR); return { n, dsr: d.dsr, sr0Ann: d.sr0 * ann }; };
    const sessionN = Math.max(N, (cfg.history && cfg.history.variantsOnDataset) || 0);
    const nEst = {
      aggressive: dsrAt(eff.aggressive), central: dsrAt(eff.central), conservative: dsrAt(eff.conservative),
      bootstrap: dsrAt(impliedN), raw: dsrAt(N), session: dsrAt(sessionN),
    };
    const paper = S.dsr(b.sr, nIS, b.skew, b.kurt, Math.max(1, eff.central), varSR);
    const psr0 = S.psr(b.sr, 0, nIS, b.skew, b.kurt);
    const minTRL = S.minTRL(b.sr, 0, b.skew, b.kurt) / ppy;
    const minTRLdefl = S.minTRL(b.sr, nEst.central.sr0Ann / ann, b.skew, b.kurt) / ppy;
    const hcInd = S.haircutSharpe(b.sr, nIS, Math.max(1, Math.round(eff.central)));
    const lo = S.loAnnualisation(isCols[best], ppy, 10);

    prog('Cross-validating every split', 0.55);
    const Sb = chooseS(nIS, N, cfg.S, metric);
    const cv = S.cscvMetric(isCols, Sb, metric, ppy, { onProgress: f => prog('Cross-validating every split', 0.55 + 0.2 * f) });

    prog('Checking other selection metrics', 0.78);
    const Sr = chooseS(nIS, N, 10, 'calmar');
    const robustness = Object.keys(S.METRICS).map(mk => {
      const w = argmaxBy(isM, mk);
      const m = isM[w];
      const d = S.dsrExact(m.sr, nIS, m.skew, m.kurt, Math.max(1, eff.central), varSR);
      let c = 0; for (let k = 0; k < Bn; k++) if (hc.maxDist[k] >= srIS[w]) c++;
      const cvm = mk === metric ? cv : S.cscvMetric(isCols, Sr, mk, ppy);
      const oos = nOOS ? S.perfMetrics(trials[w].ret.subarray(nIS, nIS + nOOS), ppy) : null;
      const pB = (c + 1) / (Bn + 1);
      const adjSR = pB >= 0.5 ? 0 : S.normInv(1 - pB) / Math.sqrt(nIS) * ann;
      const reading = d.dsr >= 0.95 && pB <= 0.05 ? 'evidence' : d.dsr < 0.5 && pB > 0.1 ? 'likely luck' : 'inconclusive';
      return { metric: mk, name: S.METRICS[mk].name, winner: w, label: trials[w].label, score: scoreOf(m, mk), srAnn: m.srAnn, adjSR,
        dsr: d.dsr, pBoot: pB, pbo: cvm.pbo, oosSR: oos ? oos.srAnn : null, reading };
    });

    prog('Scoring out of sample', 0.9);
    const oosM = nOOS ? trials.map(t => sliceMetrics(t, nIS, nIS + nOOS, ppy, cfg.costBps)) : null;
    let oos = null;
    if (oosM) {
      const sorted = oosM.map(m => m.srAnn).sort((x, y) => x - y);
      const w = oosM[best];
      const mo = S.moments(trials[best].ret.subarray(nIS, nIS + nOOS));
      oos = { srAnn: w.srAnn, cagr: w.cagr, mdd: w.mdd, rankPct: (sorted.filter(v => v < w.srAnn).length + 1) / N,
        medianSR: sorted[Math.floor(N / 2)], psr0: S.psr(w.sr, 0, nOOS, mo.skew, mo.kurt), years: nOOS / ppy,
        degradation: b.srAnn !== 0 ? w.srAnn / b.srAnn : null };
    }
    let lockbox = { sealed: true, years: nLock / ppy };
    if (cfg.openLockbox && nLock) {
      const a = nIS + nOOS, e = a + nLock;
      const all = trials.map(t => S.perfMetrics(t.ret.subarray(a, e), ppy).srAnn).sort((x, y) => x - y);
      const w = sliceMetrics(trials[best], a, e, ppy, cfg.costBps);
      const mo = S.moments(trials[best].ret.subarray(a, e));
      lockbox = { sealed: false, years: nLock / ppy, srAnn: w.srAnn, cagr: w.cagr, mdd: w.mdd, psr0: S.psr(w.sr, 0, nLock, mo.skew, mo.kurt),
        rankPct: (all.filter(v => v < w.srAnn).length + 1) / N, medianSR: all[Math.floor(N / 2)] };
    }

    // Lockbox preview: metadata and a hash of the lockbox rows, never performance.
    if (nLock) {
      const a = nIS + nOOS;
      const src = Bt.mkt ? Array.from(Bt.mkt.subarray(a, a + nLock)) : trials.slice(0, 5).map(t => Array.from(t.ret.subarray(a, a + Math.min(nLock, 50))));
      lockbox.preview = { periods: nLock, startPeriod: a + 1, endPeriod: a + nLock, dataHash: S.sha256(JSON.stringify(src)).slice(0, 16) };
    }

    prog('Robustness analytics', 0.93);
    // Unseen evidence: out-of-sample plus the lockbox once opened, pooled.
    const unseenEnd = nIS + nOOS + (lockbox.sealed ? 0 : nLock);
    let unseen = null;
    if (unseenEnd > nIS) {
      const u = trials[best].ret.subarray(nIS, unseenEnd), mo = S.moments(u);
      unseen = { periods: u.length, years: u.length / ppy, srAnn: (mo.std > 0 ? mo.mean / mo.std : 0) * ann, psr0: S.psr(mo.std > 0 ? mo.mean / mo.std : 0, 0, u.length, mo.skew, mo.kurt), includesLockbox: !lockbox.sealed };
    }
    // Gross (pre-cost) in-sample Sharpe of the winner.
    let grossSR = b.srAnn;
    if (trials[best].turn) {
      const c0 = (cfg.costBps || 0) / 1e4, g = new Float64Array(nIS);
      for (let i = 0; i < nIS; i++) g[i] = trials[best].ret[i] + c0 * trials[best].turn[i];
      grossSR = S.sharpe(g) * ann;
    }
    const costs = Bt.trials[0].turn ? RS.costCurve(trials, nIS, ppy, cfg.costBps || 0, best, eff.central) : null;
    const land = Bt.grid ? RS.landscape(trials.map((t, k) => ({ i: t.i, j: t.j, v: isM[k].srAnn })), Bt.grid.xs.length, Bt.grid.ys.length, trials[best].i, trials[best].j) : null;
    const metricAgreement = robustness.filter(r => r.dsr >= 0.95).length / robustness.length;
    const sens = RS.trialSensitivity(b.sr, nIS, b.skew, b.kurt, varSR, { raw: N, aggressive: eff.aggressive, central: eff.central, conservative: eff.conservative, implied: impliedN });
    const scoreFn = m => scoreOf(m, metric);
    const wf = nIS >= 3 * ppy ? RS.walkForward(trials, nIS, ppy, scoreFn, ppy) : null;
    const alpha = Bt.mkt ? RS.nwAlpha(trials[best].ret.subarray(0, nIS), Bt.mkt.subarray(0, nIS), 5, ppy) : null;
    const visN = nIS + nOOS + (lockbox.sealed ? 0 : nLock);
    const reg = Bt.mkt ? RS.regimes(trials[best].ret.subarray(0, visN), Bt.mkt.subarray(0, visN), ppy) : null;
    const inflation = hc.nullMeanMax * ann;
    const waterfall = [
      { key: 'gross', label: 'Gross in-sample Sharpe', value: grossSR, kind: 'estimate', cause: `The winner before transaction costs, over ${(nIS / ppy).toFixed(1)} in-sample years.` },
      { key: 'net', label: 'After transaction costs', value: b.srAnn, kind: 'estimate', cause: Bt.trials[0].turn ? `${cfg.costBps || 0} bps per unit of turnover at ${b.turnover.toFixed(1)}× a year costs ${(b.costDrag * 100).toFixed(2)}% a year.` : 'Uploaded returns are taken as already net of costs.' },
      { key: 'selection', label: 'After selection-bias correction', value: b.srAnn - inflation, kind: 'approximation', cause: `Subtracts ${inflation.toFixed(2)}, the average amount by which the best of these ${N} variants beats its own true Sharpe when no variant has skill (bootstrap). An approximate bias correction, not an unbiased estimator.` },
      { key: 'haircut', label: 'Multiple-testing haircut', value: hc.srAdj * ann, kind: 'evidence level', cause: `The Sharpe a single pre-registered test would need to match the family-wise p-value of ${hc.pAdj.toFixed(3)} (bootstrap max-Sharpe). A level of evidence, not an expected return.` },
    ];
    if (land && Number.isFinite(land.nbMedian)) waterfall.push({ key: 'robust', label: 'Neighbouring parameters', value: Math.min(hc.srAdj * ann, land.nbMedian - inflation), kind: 'approximation', cause: `What the adjacent parameter settings deliver (median ${land.nbMedian.toFixed(2)}) after the same bias correction; capped at the previous level.` });
    if (oos) waterfall.push({ key: 'oos', label: 'Out-of-sample', value: oos.srAnn, kind: 'realised', cause: `Realised by the in-sample winner over ${oos.years.toFixed(1)} unseen years. Standard error about ${(1 / Math.sqrt(oos.years)).toFixed(2)}.` });
    if (!lockbox.sealed) waterfall.push({ key: 'lockbox', label: 'Lockbox', value: lockbox.srAnn, kind: 'realised', cause: `Realised over the ${lockbox.years.toFixed(1)}-year lockbox, opened once.` });
    const series = {
      ret: Array.from(trials[best].ret.subarray(0, visN), v => Math.round(v * 1e9) / 1e9),
      mkt: Bt.mkt ? Array.from(Bt.mkt.subarray(0, visN), v => Math.round(v * 1e9) / 1e9) : null,
      turn: trials[best].turn ? Array.from(trials[best].turn.subarray(0, visN), v => Math.round(v * 1e6) / 1e6) : null,
      nIS, nOOS, nLockShown: lockbox.sealed ? 0 : nLock,
    };

    const checks = leakageChecks(cfg, Bt, best, isM, metric, cfg.history, !lockbox.sealed,
      S.minTRL(hc.srAdj, 0, b.skew, b.kurt) / ppy);
    if (Bt.report.errors.length) checks.push({ id: 'data', status: 'fail', title: 'Data errors', detail: Bt.report.errors.map(e => e.msg).join(' ') });
    else checks.push({ id: 'data', status: Bt.report.warnings.length ? 'warn' : 'pass', title: Bt.report.warnings.length ? `${Bt.report.warnings.length} data warning${Bt.report.warnings.length > 1 ? 's' : ''}` : 'Data checks passed',
      detail: Bt.report.warnings.length ? Bt.report.warnings.map(w => w.msg).join(' ') : 'No duplicate, missing, non-monotonic, future or impossible values found.' });

    const evidence = {
      dsrCentral: nEst.central.dsr, dsrConservative: nEst.conservative.dsr, dsrAggressive: nEst.aggressive.dsr,
      spaP: rcspa.spa.pConsistent, rcP: rcspa.rc.p, bootP: hc.pAdj, pbo: cv.pbo,
      metricAgreement, oosSR: oos ? oos.srAnn : null, unseen, lockbox, checks,
    };
    const verdict = V.decide(evidence);

    prog('Preparing charts', 0.97);
    const Tall = nIS + nOOS + nLock;
    const visible = lockbox.sealed ? nIS + nOOS : Tall;
    const curves = trials.map(t => downsample(Array.from(logEquity(t.ret.subarray(0, visible))), 420));
    const variants = trials.map((t, k) => ({ k, label: t.label, x: t.x, y: t.y, i: t.i, j: t.j, is: compact(isM[k]), oosSR: oosM ? oosM[k].srAnn : null }));

    // Correlation preview: up to 40 evenly spaced variants, ordered by grid position.
    const pv = []; const stepP = Math.max(1, Math.ceil(N / 40));
    for (let k = 0; k < N && pv.length < 40; k += stepP) pv.push(k);
    const Rm = S.corrMatrix(pv.map(k => isCols[k]));
    const corrPreview = { idx: pv, labels: pv.map(k => trials[k].label), m: Array.from(Rm, v => Math.round(v * 1000) / 1000) };

    prog('Done', 1);
    return {
      corrPreview,
      ok: true, version: VERSION, report: Bt.report, cfg: { ...cfg, csv: undefined, history: undefined, trials: undefined }, dataset: Bt.dataset,
      family: Bt.family, ppy, N, T: nIS, split: { ...split, warm: Bt.warm, visible, total: Tall }, years: nIS / ppy,
      grid: Bt.grid, best, winner: { label: trials[best].label, k: best, x: trials[best].x, y: trials[best].y, is: compact(b), lo: { eta: lo.eta, srAnnLo: b.sr * lo.eta, rho1: lo.rho[0] } },
      selection: { metric, name: S.METRICS[metric].name },
      variance: { cross: varCross * ppy, null: varNull * ppy, used: varSR * ppy },
      eff: { ...eff, implied: impliedN, eigen: eff.eigen },
      dsr: nEst, dsrPaper: { dsr: paper.dsr, sr0Ann: paper.sr0 * ann }, psr0, minTRL, minTRLdefl,
      haircut: { bootstrap: { pAdj: hc.pAdj, pSingle: hc.pSingle, srAnn: hc.srAdj * ann, haircut: hc.haircut },
        bhy: { srAnn: hcInd.bhy.sr * ann, haircut: hcInd.bhy.haircut, pAdj: hcInd.bhy.pAdj }, bonferroni: { srAnn: hcInd.bonferroni.sr * ann, haircut: hcInd.bonferroni.haircut } },
      rc: rcspa.rc, spa: rcspa.spa, bootstrap: { B: Bn, block, seed: bootSeed, nullMax: downsample(Array.from(hc.maxDist).map(v => v * ann), 2000), nullMeanMaxAnn: hc.nullMeanMax * ann },
      cscv: { pbo: cv.pbo, pLoss: cv.pLoss, reg: cv.reg, splits: cv.splits, S: cv.S, blockLen: cv.blockLen,
        logits: downsample(cv.logits, 4000), pairs: downsample(cv.isBest.map((v, k) => [v * ann, cv.oosBest[k] * ann]), 1500) },
      robustness, metricAgreement, oos, unseen, lockbox, checks, verdict, curves, variants, market: Bt.market, names: Bt.names,
      grossSR, waterfall, costs, landscape: land ? { ...land, local: undefined } : null, landscapeLocal: land ? land.local : null, sensitivity: sens,
      walkForward: wf, alpha, regimes: reg ? { table: reg.table, rules: reg.rules, labels: { trend: downsampleLabels(reg.labels.trend), vol: downsampleLabels(reg.labels.vol), stress: downsampleLabels(reg.labels.stress) } } : null,
      series, methodology: METHODOLOGY, inflationAnn: inflation,
      ms: Date.now() - t0,
    };
  }
  function downsampleLabels(a) { const step = Math.max(1, Math.ceil(a.length / 600)); const out = []; for (let i = 0; i < a.length; i += step) out.push(a[i]); return out; }
  function compact(m) {
    const o = {};
    for (const k of ['srAnn', 'sortinoAnn', 'calmar', 'cagr', 'vol', 'mdd', 'hitRate', 'turnover', 'costDrag', 'gross', 'net', 'effPositions', 'skew', 'kurt', 'sr']) o[k] = m[k];
    return o;
  }

  // ------------------------------------------------- null research process --

  /**
   * "Could I have found this by chance?" Re-runs the whole research process M
   * times on markets with no edge and records the winner each time.
   *  synthetic: same simulator, trend 0, drift 0, same volatility and regimes;
   *  prices:    stationary bootstrap (mean block 20) of each asset's demeaned
   *             log returns, resampled jointly so cross-asset correlation stays;
   *  variants:  not possible (generating process unknown) — use the bootstrap null.
   * Winners are selected by cfg.metric on the in-sample length only.
   */
  function nullProcess(cfg, M, seed, onProgress) {
    cfg = { metric: 'sharpe', assets: 1, assetCorr: 0.3, weighting: 'equal', oosYears: 1, lockYears: 2, ...cfg };
    if (cfg.source === 'variants') throw new Error('A research-process null needs the generating data; for uploaded variants use the bootstrap null.');
    const metric = cfg.metric;
    let base = null, ppy = 252, nIS, warm = warmUp(cfg.family, cfg.gridN);
    if (cfg.source === 'prices') {
      const L = D.loadPrices(cfg.csv, { ppy: cfg.ppy || 0, todayMs: cfg.todayMs });
      if (L.report.errors.length) throw new Error(L.report.errors[0].msg);
      ppy = L.ppy;
      const avail = L.assets[0].logRet.length - warm;
      nIS = avail - Math.round(avail * (cfg.lockFrac ?? 0.15)) - Math.round(avail * (cfg.oosFrac ?? 0.2));
      base = L.assets.map(a => { const r = a.logRet.slice(0, warm + nIS); const m = mean(r); return r.map(v => v - m); });
    } else nIS = Math.round(cfg.years * ppy);
    const winners = [], winnersSR = [], labels = [];
    const R = rng(seed);
    for (let k = 0; k < M; k++) {
      let uni;
      if (base) {
        const T = base[0].length;
        const segs = S.stationarySegments(T, 20, R);
        uni = base.map(r => {
          const out = new Float64Array(T); let p = 0;
          for (let i = 0; i < segs.length; i += 2) for (let l = 0; l < segs[i + 1]; l++) out[p++] = r[(segs[i] + l) % T];
          return out;
        });
      } else {
        uni = simulateUniverse({ days: warm + nIS, seed: subSeed(seed, k + 1), vol: cfg.vol, drift: 0, trend: 0,
          regimeDays: cfg.regimeDays, assets: cfg.assets, corr: cfg.assetCorr }).logRets;
      }
      const sw = sweep(uni, cfg);
      const ms = sw.trials.map(t => S.perfMetrics(t.ret.subarray(0, nIS), ppy));
      const w = argmaxBy(ms, metric);
      winners.push(scoreOf(ms[w], metric)); winnersSR.push(ms[w].srAnn); labels.push(sw.trials[w].label);
      if (onProgress) onProgress(k + 1, M);
    }
    return { winners, winnersSR, labels, M, seed, metric, nIS, ppy };
  }

  /** Compare an observed winner with a null distribution. */
  function compareToNull(observed, dist) {
    const n = dist.length;
    let ge = 0; for (const v of dist) if (v >= observed) ge++;
    return { p: (ge + 1) / (n + 1), percentile: 1 - ge / n, n, median: S.quantile(dist, 0.5), q95: S.quantile(dist, 0.95), q99: S.quantile(dist, 0.99) };
  }


  // ------------------------------------------------------------ red team --

  /**
   * "Attack this research": a battery of stress tests on the selected winner.
   * Every test has a documented pass / warn / fail rule (`rule`); 'n/a' when the
   * data cannot support it. Deterministic given cfg (shuffles are seeded).
   */
  function redTeam(cfg, opts = {}, onProgress, isCancelled) {
    const prog = (s, f) => onProgress && onProgress(s, f);
    const K = opts.shuffles || 40;
    prog('Re-running the analysis', 0.02);
    const r = analyze({ ...cfg, openLockbox: false });
    if (!r.ok) throw new Error('The analysis did not run: ' + (r.report.errors[0] || {}).msg);
    const Bt = buildTrials({ ...cfg, metric: cfg.metric || 'sharpe' });
    const { trials, ppy } = Bt, nIS = Bt.split.nIS, ann = Math.sqrt(ppy), best = r.best, metric = r.selection.metric;
    const tests = [];
    const T = (id, attack, status, value, detail, rule) => tests.push({ id, attack, status, value, detail, rule });
    const f2 = v => Number.isFinite(v) ? v.toFixed(2) : '—';

    // 1. Parameter perturbation
    if (r.landscape) {
      const L = r.landscape, ratio = L.ratio;
      T('perturb', 'Parameter perturbation', !(ratio > 0) ? 'fail' : ratio >= 0.7 ? 'pass' : ratio >= 0.4 ? 'warn' : 'fail', Number.isFinite(ratio) ? `${Math.round(ratio * 100)}% kept` : 'no edge',
        `Adjacent parameter settings deliver a median Sharpe of ${f2(L.nbMedian)} against the winner's ${f2(L.winner)} (${L.cls}).`, 'pass ≥ 70% of the winner kept by the neighbourhood median; warn 40–70%; fail below');
    } else T('perturb', 'Parameter perturbation', 'n/a', '—', 'Uploaded variants have no parameter grid.', '—');

    // 2. Alternate selection metrics
    const baseSig = r.dsr.central.dsr >= 0.95;
    const agree = r.robustness.filter(x => (x.dsr >= 0.95) === baseSig).length;
    T('metrics', 'Alternate selection metrics', agree === 4 ? 'pass' : agree === 3 ? 'warn' : 'fail', `${agree} of 4 agree`,
      'Winners by ' + r.robustness.map(x => `${x.name} (${x.label}, DSR ${(x.dsr * 100).toFixed(0)}%)`).join(', ') + '.', 'pass if all four metrics reach the same significance conclusion; warn if one differs; fail otherwise');

    // 3. Alternate periods: first vs second half of the in-sample period
    const half = Math.floor(nIS / 2), w = trials[best].ret;
    const s1 = S.sharpe(w.subarray(0, half)) * ann, s2 = S.sharpe(w.subarray(half, nIS)) * ann;
    T('periods', 'Alternate periods', s1 > 0 && s2 > 0 && Math.min(s1, s2) / Math.max(s1, s2) >= 1 / 3 ? 'pass' : s1 > 0 && s2 > 0 ? 'warn' : 'fail', `${f2(s1)} / ${f2(s2)}`,
      `The winner's Sharpe in the first and second half of the in-sample period.`, 'pass if both halves are positive and the weaker is at least a third of the stronger; warn if both positive; fail otherwise');

    // 4. Transaction-cost stress
    if (trials[best].turn) {
      const c0 = (cfg.costBps || 0) / 1e4;
      const at = c => { const x = new Float64Array(nIS); for (let i = 0; i < nIS; i++) x[i] = w[i] + (c0 - c) * trials[best].turn[i]; return S.sharpe(x) * ann; };
      const d2 = at(Math.max(2 * c0, c0 + 2e-4)), p10 = at(c0 + 1e-3);
      T('costs', 'Transaction-cost stress', d2 > 0.5 * r.winner.is.srAnn && p10 > 0 ? 'pass' : d2 > 0 ? 'warn' : 'fail', `${f2(d2)} at 2×, ${f2(p10)} at +10 bps`,
        `Sharpe ${f2(r.winner.is.srAnn)} at ${cfg.costBps || 0} bps. Break-even near ${r.costs && Number.isFinite(r.costs.breakEvenSharpe.at) ? r.costs.breakEvenSharpe.at.toFixed(0) + ' bps' : 'beyond 100 bps'} (interpolated).`, 'pass if doubling costs keeps half the Sharpe and +10 bps keeps it positive; warn if doubling keeps it positive; fail otherwise');
    } else T('costs', 'Transaction-cost stress', 'n/a', '—', 'Uploaded returns carry no turnover, so costs cannot be re-priced.', '—');

    // 5. Shuffled time: the whole search on time-permuted data
    if (Bt.universe) {
      const obs = scoreOf(S.perfMetrics(w.subarray(0, nIS), ppy), metric);
      const R = rng(subSeed(cfg.seed || 7, 4049));
      const L = Bt.universe[0].length;
      let ge = 0;
      for (let k = 0; k < K; k++) {
        const perm = Array.from({ length: L }, (_, i) => i);
        for (let i = L - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp; }
        const uni = Bt.universe.map(u => Float64Array.from(perm, i => u[i]));
        const sw = sweep(uni, cfg);
        const bestK = Math.max(...sw.trials.map(t => scoreOf(S.perfMetrics(t.ret.subarray(0, nIS), ppy), metric)));
        if (bestK >= obs) ge++;
        prog(`Shuffled-time search ${k + 1} of ${K}`, 0.1 + 0.6 * (k + 1) / K);
        if (isCancelled && isCancelled()) throw new Error('cancelled');
      }
      const p = (ge + 1) / (K + 1);
      T('shuffle', 'Shuffled time order', p <= 0.05 ? 'pass' : p <= 0.2 ? 'warn' : 'fail', `p = ${p.toFixed(3)}`,
        `The whole search was re-run ${K} times on the same returns in random time order (destroying trends and autocorrelation, keeping the distribution). In ${ge} of ${K} the best shuffled variant matched or beat yours.`, 'pass p ≤ 0.05; warn ≤ 0.20; fail above. Minimum attainable p is 1/(K+1)');
    } else T('shuffle', 'Shuffled time order', 'n/a', '—', 'Shuffling uploaded strategy returns leaves their Sharpe ratios unchanged, so this attack needs the underlying prices.', '—');

    // 6. Bootstrap variations
    prog('Bootstrap variations', 0.75);
    const isCols = trials.map(t => t.ret.subarray(0, nIS));
    const srIS = isCols.map(c => S.sharpe(c));
    const B = Math.min(r.bootstrap.B, 400), blk = r.bootstrap.block;
    const ps = [[Math.max(2, Math.round(blk / 2)), r.bootstrap.seed], [blk * 2, r.bootstrap.seed], [blk, r.bootstrap.seed + 1]].map(([bl, sd]) =>
      ({ block: bl, seed: sd, p: S.bootstrapHaircut(isCols, S.bootstrapMoments(isCols, B, bl, sd), srIS, best).pAdj }));
    const allSig = ps.every(x => x.p <= 0.05), noneSig = ps.every(x => x.p > 0.05);
    T('bootstrap', 'Bootstrap variations', allSig ? 'pass' : noneSig ? 'fail' : 'warn', `p ${Math.min(...ps.map(x => x.p)).toFixed(3)}–${Math.max(...ps.map(x => x.p)).toFixed(3)}`,
      'Max-Sharpe bootstrap p-value with ' + ps.map(x => `block ${x.block}, seed ${x.seed}: ${x.p.toFixed(3)}`).join('; ') + '.', 'pass if significant under every setting; fail if under none; warn if it depends on the setting');

    // 7. Recent-sample sensitivity
    const q = Math.floor(nIS * 0.75), sLast = S.sharpe(w.subarray(q, nIS)) * ann, sHalf = S.sharpe(w.subarray(half, nIS)) * ann;
    T('recent', 'Recent-sample sensitivity', sLast >= 0.5 * r.winner.is.srAnn && sLast > 0 ? 'pass' : sLast > 0 ? 'warn' : 'fail', `${f2(sLast)} last quarter`,
      `In-sample Sharpe ${f2(r.winner.is.srAnn)}; last half ${f2(sHalf)}; last quarter ${f2(sLast)}.`, 'pass if the last quarter keeps half the Sharpe; warn if positive; fail otherwise');

    // 8. Regime sensitivity
    if (r.regimes) {
      const rows = r.regimes.table.filter(x => x.years >= 1);
      const neg = rows.filter(x => x.srAnn < 0);
      T('regimes', 'Regime sensitivity', neg.length === 0 ? 'pass' : neg.length < rows.length / 2 ? 'warn' : 'fail', neg.length ? `negative in ${neg.map(x => x.regime).join(', ')}` : 'positive in all',
        rows.map(x => `${x.regime} ${f2(x.srAnn)} (${x.years.toFixed(1)} yrs)`).join('; ') + '.', 'regimes with at least a year of data: pass if positive in all; warn if negative in fewer than half; fail otherwise');
    } else T('regimes', 'Regime sensitivity', 'n/a', '—', 'Needs the underlying prices to define market regimes.', '—');

    // 9. Larger search
    const m = r.winner.is, V = r.variance.used / ppy;
    const dsrN = n => S.dsrExact(m.sr, nIS, m.skew, m.kurt, Math.max(1, n), V).dsr;
    const d2 = dsrN(r.eff.central * 2), d10 = dsrN(r.eff.central * 10), be = r.sensitivity.breakEven;
    T('search', 'Larger search', r.dsr.central.dsr < 0.95 ? 'fail' : d10 >= 0.95 ? 'pass' : d2 >= 0.95 ? 'warn' : 'fail', be.never ? 'never significant' : `holds to N ≈ ${Number.isFinite(be.n) ? Math.round(be.n).toLocaleString() : '>10⁹'}`,
      `DSR ${(r.dsr.central.dsr * 100).toFixed(1)}% at the central count; ${(d2 * 100).toFixed(1)}% if the search were twice as large; ${(d10 * 100).toFixed(1)}% at ten times.`, 'pass if still significant with 10× the effective trials; warn if only at 2×; fail if not significant now');

    // 10. Trial-count assumption
    const est = ['aggressive', 'central', 'conservative', 'bootstrap'].map(k => r.dsr[k].dsr >= 0.95);
    T('trials', 'Effective-trial assumption', est.every(Boolean) ? 'pass' : est.some(Boolean) ? 'warn' : 'fail', `${est.filter(Boolean).length} of 4 significant`,
      ['aggressive', 'central', 'conservative', 'bootstrap'].map(k => `${k} N ${r.dsr[k].n.toFixed(1)}: ${(r.dsr[k].dsr * 100).toFixed(1)}%`).join('; ') + '.', 'pass if significant under every estimator; warn if it depends on the estimator; fail if under none');

    // 11. Market exposure
    if (r.alpha) {
      const t = r.alpha.tAlpha;
      T('beta', 'Market exposure', t >= 2 ? 'pass' : t >= 1 ? 'warn' : 'fail', `alpha t ${f2(t)}, beta ${f2(r.alpha.beta)}`,
        `Regressing the winner on the equal-weight market: beta ${f2(r.alpha.beta)}, alpha ${(r.alpha.alphaAnn * 100).toFixed(1)}% a year, Newey-West t ${f2(t)} (5 lags). Not adjusted for the search.`, 'pass t ≥ 2; warn 1–2; fail below 1');
    } else T('beta', 'Market exposure', 'n/a', '—', 'Needs the underlying prices.', '—');

    // 12. Re-optimisation
    if (r.walkForward) {
      const wf = r.walkForward;
      T('reopt', 'Periodic re-optimisation', wf.srAnn > 0 && wf.srAnn >= 0.5 * r.winner.is.srAnn ? 'pass' : wf.srAnn > 0 ? 'warn' : 'fail', `${f2(wf.srAnn)} walk-forward`,
        `Re-selecting the best variant every year on an expanding in-sample window and holding it for the next year gave ${f2(wf.srAnn)} over ${(wf.n / ppy).toFixed(1)} years (${wf.reselections} selections, ${wf.switches} changes of winner).`, 'pass if walk-forward Sharpe is positive and at least half the in-sample Sharpe; warn if positive; fail otherwise');
    } else T('reopt', 'Periodic re-optimisation', 'n/a', '—', 'Needs at least three in-sample years.', '—');

    prog('Done', 1);
    const counts = { pass: 0, warn: 0, fail: 0, 'n/a': 0 };
    for (const t of tests) counts[t.status]++;
    return { tests, counts, shuffles: K, seed: subSeed(cfg.seed || 7, 4049), experimentDigestInput: { N: r.N, best: r.best } };
  }

  return { VERSION, METHODOLOGY, normalizeConfig, redTeam, syntheticKey, rng, subSeed, simulateMarket, simulateUniverse, FAMILIES, prepAsset, variantReturns, sweep, warmUp,
    parseCSV, inferPeriodsPerYear, pricesFromCSV, matrixFromCSV, buildTrials, leakageChecks, analyze, nullProcess, compareToNull };
});
