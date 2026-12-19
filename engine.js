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

  const VERSION = '4.1.0';
  /** Methodology version: bumps whenever a statistical rule or threshold changes. */
  const METHODOLOGY = 'M4.1';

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
    // edgeFraction < 1: the hidden trend exists only in the first share of the sample (a decaying / regime-specific edge).
    const edgeEnd = Math.round(n * Math.min(1, Math.max(0, o.edgeFraction ?? 1)));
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
        logRets[i][t] = mu + (t < edgeEnd ? s[i] * (o.trend || 0) / ppy : 0) + eps[i];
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
    voltiming: {
      name: 'Volatility timing',
      short: 'Volatility',
      grid(n) {
        const xs = uniqInts(geomspace(5, 120, n));
        const ys = linspace(0.6, 1.4, n).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'volatility window (days)', yLabel: 'calm threshold (× 126-day vol)', valid: () => true };
      },
      maxLookback: g => Math.max(Math.max(...g.xs), 126) + 1,
      // Long when short-window volatility is below y × the trailing 126-day volatility; with long/short,
      // short when it is above 1/y × that level (a volatility-regime rule). Uses data up to t only.
      signal(lp, P, x, y, longShort) {
        const T = lp.length, pos = new Float64Array(T);
        const r = new Float64Array(T); for (let t = 1; t < T; t++) r[t] = lp[t] - lp[t - 1];
        const C = new Float64Array(T + 1), C2 = new Float64Array(T + 1);
        for (let t = 0; t < T; t++) { C[t + 1] = C[t] + r[t]; C2[t + 1] = C2[t] + r[t] * r[t]; }
        const sd = (a, b) => { const n = b - a, m = (C[b] - C[a]) / n; return Math.sqrt(Math.max((C2[b] - C2[a]) / n - m * m, 1e-14)); };
        const start = Math.max(x, 126) + 1;
        for (let t = start; t < T; t++) {
          const v = sd(t + 1 - x, t + 1), L = sd(t + 1 - 126, t + 1);
          pos[t] = v < y * L ? 1 : (longShort && v > L / y ? -1 : 0);
        }
        return pos;
      },
      label: (x, y) => `Vol ${x}d, ${y}×`,
    },
    breakout: {
      name: 'Donchian breakout',
      short: 'Breakout',
      grid(n) {
        const xs = uniqInts(geomspace(10, 250, n));
        const ys = linspace(0.25, 1, n).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'channel lookback (days)', yLabel: 'exit channel (× lookback)', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs) + 1,
      // Enter long when the close makes a new x-period high (short: new low, if long/short); exit when it
      // crosses the opposite channel of round(y·x) periods. Highs and lows use closes up to t−1 and the close at t.
      signal(lp, P, x, y) {
        const T = lp.length, pos = new Float64Array(T), ex = Math.max(2, Math.round(y * x));
        const longShort = arguments[4];
        const mx = (a, b) => { let m = -Infinity; for (let k = a; k < b; k++) if (lp[k] > m) m = lp[k]; return m; };
        const mn = (a, b) => { let m = Infinity; for (let k = a; k < b; k++) if (lp[k] < m) m = lp[k]; return m; };
        let p = 0;
        for (let t = x; t < T; t++) {
          if (p <= 0 && lp[t] >= mx(t - x, t)) p = 1;
          else if (p >= 0 && longShort && lp[t] <= mn(t - x, t)) p = -1;
          else if (p === 1 && lp[t] <= mn(t - ex, t)) p = 0;
          else if (p === -1 && lp[t] >= mx(t - ex, t)) p = 0;
          pos[t] = p;
        }
        return pos;
      },
      label: (x, y) => `Brk ${x}d, exit ${y}×`,
    },
    volscale: {
      name: 'Volatility-scaled momentum',
      short: 'Vol-scaled mom.',
      grid(n) {
        const xs = uniqInts(geomspace(10, 250, n));
        const ys = linspace(0.05, 0.3, n).map(v => +v.toFixed(3));
        return { xs, ys, xLabel: 'momentum lookback (days)', yLabel: 'target volatility (annual)', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs) + 60,
      // Direction from the sign of the x-period return; size = target vol / trailing 60-day vol, capped at 1
      // (volatility scaling never adds leverage, so gross exposure stays ≤ 1).
      signal(lp, P, x, y, longShort, sig) {
        const T = lp.length, pos = new Float64Array(T), tgt = y / Math.sqrt(252);
        for (let t = x; t < T; t++) {
          const m = lp[t] - lp[t - x], size = Math.min(1, tgt / Math.max(sig[t], 1e-6));
          pos[t] = m > 0 ? size : (longShort ? -size : 0);
        }
        return pos;
      },
      label: (x, y) => `VolMom ${x}d, ${(y * 100).toFixed(0)}%`,
    },
    xsmom: {
      name: 'Cross-sectional momentum (relative strength)',
      short: 'X-sec momentum',
      requires: (o, A) => A >= 3 ? null : 'needs at least three assets (it ranks assets against each other)',
      grid(n) {
        const xs = uniqInts(geomspace(20, 250, n));
        const ys = linspace(0.2, 0.5, n).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'ranking lookback (days)', yLabel: 'fraction long / short', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs) + 1,
      // Rank assets by their trailing x-period return (data to t); long the top fraction y, short the bottom
      // fraction (long/flat: top fraction only).
      cross(prep, x, y, o) {
        const A = prep.length, T = prep[0].T, out = prep.map(() => new Float64Array(T)), k = Math.max(1, Math.floor(y * A));
        for (let t = x; t < T; t++) {
          const sc = prep.map((p, i) => [p.lp[t] - p.lp[t - x], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
          for (let r = 0; r < k; r++) out[sc[r][1]][t] = 1;
          if (o.longShort !== false) for (let r = A - k; r < A; r++) if (out[sc[r][1]][t] === 0) out[sc[r][1]][t] = -1;
        }
        return out;
      },
      label: (x, y) => `XS ${x}d, ${Math.round(y * 100)}%`,
    },
    factor: {
      name: 'External signal (fundamental / factor data)',
      short: 'External signal',
      requires: (o, A) => !o.signals ? 'requires an external signal file (fundamental strategies require external fundamental data)' : A < 3 ? 'needs at least three assets' : null,
      grid(n) {
        const xs = [1, 5, 21, 63].slice(0, Math.max(2, Math.min(4, Math.ceil(n / 3))));
        const ys = linspace(0.2, 0.5, Math.max(2, Math.min(n, 6))).map(v => +v.toFixed(2));
        return { xs, ys, xLabel: 'signal smoothing (periods)', yLabel: 'fraction long / short', valid: () => true };
      },
      maxLookback: g => Math.max(...g.xs) + 1,
      // Rank assets by the user-supplied signal (already lagged by signalLag periods when it was aligned),
      // averaged over x periods; missing values are excluded from the ranking that day.
      cross(prep, x, y, o) {
        const A = prep.length, T = prep[0].T, out = prep.map(() => new Float64Array(T)), sg = o.signals;
        for (let t = x; t < T; t++) {
          const sc = [];
          for (let i = 0; i < A; i++) { let s = 0, c = 0; for (let k = t - x + 1; k <= t; k++) { const v = sg[i][k]; if (Number.isFinite(v)) { s += v; c++; } } if (c) sc.push([s / c, i]); }
          if (sc.length < 3) continue;
          sc.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
          const k = Math.max(1, Math.floor(y * sc.length));
          for (let r = 0; r < k; r++) out[sc[r][1]][t] = 1;
          if (o.longShort !== false) for (let r = sc.length - k; r < sc.length; r++) if (out[sc[r][1]][t] === 0) out[sc[r][1]][t] = -1;
        }
        return out;
      },
      label: (x, y) => `Sig ${x}p, ${Math.round(y * 100)}%`,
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

  /** Positions of a family on a prepared universe (per-asset signals, or a cross-sectional rule). */
  function positionsOf(fam, prep, x, y, o) {
    return fam.cross ? fam.cross(prep, x, y, o) : prep.map(p => fam.signal(p.lp, p.P, x, y, o.longShort, p.sig, p.Q));
  }

  /** Default execution assumptions used by the capacity analysis when no model is set (documented). */
  const EXEC_DEFAULTS = { commission: 1, fees: 0.3, spread: 1.4, slippage: 0.5, impactK: 0.1, capital: 1e7, adv: 1e9, participationLimit: 0.1,
    positionLimit: 0.05, financingBps: 0, borrowBps: 0, cashRate: 0, borrowAvailability: 1 };
  /** True for an execution model that is priced dynamically (v4.1): it carries a capital figure. */
  const isDynamic = m => !!(m && Number.isFinite(+m.capital) && +m.capital > 0);

  /**
   * Returns of one variant on a universe of assets, net of costs.
   * Weights at the close of t: equal (pos/A) or inverse-volatility; gross exposure never exceeds 1.
   * Return at t+1: Σ_i w_i(t) r_i(t+1) − costs. Two cost regimes:
   *  - linear (no model, or a v4 model without capital): costBps × Σ|Δw|  (unchanged from v4);
   *  - dynamic execution model (o.costModel with capital, v4.1):
   *      per asset traded fraction Δ_i = |w_i(t) − w_i(t−1)|
   *      linear  = (commission + fees + spread/2 + slippage)/1e4 × Δ_i
   *      impact  = impactK × σ_i(t) × √(capital × Δ_i / ADV) × Δ_i       (square-root law, σ = trailing daily vol)
   *      financing = financingBps/1e4/ppy × long exposure; borrow = borrowBps/1e4/ppy × short exposure
   *      cash      = − cashRate/ppy × (1 − gross exposure)               (a credit for idle capital)
   *    and two liquidity constraints: shorts are scaled by borrowAvailability; trades are capped at
   *    participationLimit × ADV per period (the rest is carried to later periods: partial fills).
   * Returns ret, turnover, exposures, per-period total cost, and summed cost components.
   */
  function variantReturns(prep, fam, x, y, o, warm) {
    const A = prep.length, T = prep[0].T;
    const pos = positionsOf(fam, prep, x, y, o);
    const n = T - warm;
    const ret = new Float64Array(n), turn = new Float32Array(n), gross = new Float32Array(n), net = new Float32Array(n), herf = new Float32Array(n), costs = new Float32Array(n);
    const M = isDynamic(o.costModel) ? { ...EXEC_DEFAULTS, ...o.costModel } : null;
    const lin = M ? (+M.commission + +M.fees + M.spread / 2 + +M.slippage) / 1e4 : (o.costBps || 0) / 1e4;
    const ppy = o.ppy || 252;
    const avail = M ? Math.min(1, Math.max(0, M.borrowAvailability ?? 1)) : 1;
    const maxStep = M && M.participationLimit > 0 ? M.participationLimit * M.adv / M.capital : Infinity;
    const parts = { linear: 0, impact: 0, financing: 0, borrow: 0, cash: 0, capped: 0, trades: 0, partMax: [], posMax: 0 };
    const det = o.detail ? { explicit: new Float64Array(n), slippage: new Float64Array(n), impact: new Float64Array(n), carry: new Float64Array(n) } : null;
    const explicitRate = M ? (+M.commission + +M.fees + M.spread / 2) / 1e4 : 0;
    const reb = Math.max(1, (o.rebalance | 0) || 1);
    const wPrev = new Float64Array(A), wPrev2 = new Float64Array(A), w = new Float64Array(A);
    const weights = t => {
      if (o.weighting === 'invvol' && A > 1) {
        let den = 0;
        for (let i = 0; i < A; i++) den += 1 / prep[i].sig[t];
        for (let i = 0; i < A; i++) w[i] = pos[i][t] / prep[i].sig[t] / den;
      } else for (let i = 0; i < A; i++) w[i] = pos[i][t] / A;
      if (avail < 1) for (let i = 0; i < A; i++) if (w[i] < 0) w[i] *= avail;
    };
    // execute toward the target weights, at most maxStep of capital per asset per period
    const execute = () => { if (maxStep === Infinity) return; for (let i = 0; i < A; i++) { const d = w[i] - wPrev[i]; if (Math.abs(d) > maxStep) { w[i] = wPrev[i] + Math.sign(d) * maxStep; parts.capped++; } } };
    weights(warm - 2); wPrev2.set(w);
    weights(warm - 1); wPrev.set(w);
    for (let t = warm; t < T; t++) {
      let r = 0, tc = 0, g = 0, nt = 0, h2 = 0, cost = 0, lng = 0, sht = 0;
      for (let i = 0; i < A; i++) {
        r += wPrev[i] * prep[i].simple[t];
        const d = Math.abs(wPrev[i] - wPrev2[i]);
        tc += d; g += Math.abs(wPrev[i]); nt += wPrev[i]; h2 += wPrev[i] * wPrev[i];
        if (wPrev[i] > 0) lng += wPrev[i]; else sht -= wPrev[i];
        if (M && Math.abs(wPrev[i]) > parts.posMax) parts.posMax = Math.abs(wPrev[i]);
        if (M && d > 0) {
          const part = M.capital * d / M.adv, imp = M.impactK * prep[i].sig[t - 1] * Math.sqrt(part) * d;
          cost += lin * d + imp; parts.linear += lin * d; parts.impact += imp; parts.trades++;
          if (parts.partMax.length < 20000) parts.partMax.push(part);
          if (det) { const k0 = t - warm; det.explicit[k0] += explicitRate * d; det.slippage[k0] += (lin - explicitRate) * d; det.impact[k0] += imp; }
        }
      }
      if (M) {
        const fin = (M.financingBps || 0) / 1e4 / ppy * lng, bor = (M.borrowBps || 0) / 1e4 / ppy * sht, cash = (M.cashRate || 0) / ppy * Math.max(0, 1 - g);
        cost += fin + bor - cash; parts.financing += fin; parts.borrow += bor; parts.cash += cash;
        if (det) det.carry[t - warm] = fin + bor - cash;
      } else cost = lin * tc;
      const k = t - warm;
      ret[k] = r - cost; turn[k] = tc; gross[k] = g; net[k] = nt; herf[k] = h2 > 0 ? (g * g) / h2 : 0; costs[k] = cost;
      // Rebalance every `o.rebalance` periods (default 1): between rebalances the weights are held.
      if (reb <= 1 || (k + 1) % reb === 0) { weights(t); execute(); } else w.set(wPrev);
      wPrev2.set(wPrev); wPrev.set(w);
    }
    return { ret, turn, gross, net, herf, costs, parts: M ? parts : null, detail: det };
  }

  /**
   * Parameter sweep of one family over a universe (array of log-return series
   * of equal length). Backward compatible: sweep(logRet, o) for one asset.
   */
  function sweep(universe, o) {
    if (universe instanceof Float64Array || (Array.isArray(universe) && typeof universe[0] === 'number')) universe = [universe];
    if (o.family === 'all') return sweepAll(universe, o);
    const fam = FAMILIES[o.family];
    if (!fam) throw new Error('Unknown strategy family: ' + o.family);
    const why = fam.requires ? fam.requires(o, universe.length) : null;
    if (why) throw new Error(`${fam.name} ${why}.`);
    const T = universe[0].length;
    const g = fam.grid(o.gridN);
    const warm = o.warm || fam.maxLookback(g) + 2;
    if (T - warm < 250) throw new Error(`Series too short: ${T} observations, the sweep needs at least ${warm + 250}.`);
    const prep = universe.map(prepAsset);
    const trials = [];
    g.ys.forEach((y, j) => g.xs.forEach((x, i) => {
      if (!g.valid(x, y)) return;
      const r = variantReturns(prep, fam, x, y, o, warm);
      trials.push({ x, y, i, j, fam: o.family, label: fam.label(x, y), ...r });
    }));
    return { grid: { xs: g.xs, ys: g.ys, xLabel: g.xLabel, yLabel: g.yLabel }, trials, warm, family: fam.name, familyKey: o.family };
  }

  /**
   * Search across every strategy family (family-level multiple testing): all
   * variants of all families on one common warm-up, so every column covers the
   * same periods. There is no common parameter grid, so no landscape.
   */
  function sweepAll(universe, o) {
    const warm = Math.max(...availableFamilies(o, universe.length).map(k => warmUp(k, o.gridN)));
    const trials = [];
    for (const k of availableFamilies(o, universe.length)) {
      const sw = sweep(universe, { ...o, family: k, warm });
      sw.trials.forEach(t => trials.push({ ...t, k: trials.length }));
    }
    return { grid: null, trials, warm, family: 'All families', familyKey: 'all' };
  }

  /**
   * Identity of a simulated dataset: the generator's parameters (not the
   * search settings), so different searches of one market share a key.
   */
  function syntheticKey(cfg) {
    return S.sha256(JSON.stringify(['synthetic', VERSION, cfg.seed, cfg.years, cfg.oosYears ?? 1, cfg.lockYears ?? 2, cfg.vol, cfg.drift || 0, cfg.trend,
      cfg.regimeDays, cfg.assets || 1, (cfg.assets || 1) > 1 ? (cfg.assetCorr ?? 0.3) : 0, cfg.edgeFraction ?? 1]));
  }

  /** Warm-up length a family needs (so splits can be sized before simulating). */
  /** Families whose data requirements are met (e.g. ≥ 3 assets, an external signal file). */
  function availableFamilies(o, A) { return Object.keys(FAMILIES).filter(k => !FAMILIES[k].requires || !FAMILIES[k].requires(o, A)); }

  function warmUp(family, gridN, o, A) {
    if (family === 'all') return Math.max(...(o ? availableFamilies(o, A || 1) : Object.keys(FAMILIES).filter(k => !FAMILIES[k].requires)).map(k => warmUp(k, gridN)));
    const f = FAMILIES[family]; return f.maxLookback(f.grid(gridN)) + 2;
  }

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
    let cd = to / n * ppy * (costBps || 0) / 1e4;
    if (tr.costs) { let c = 0; for (let t = a; t < b; t++) c += tr.costs[t]; cd = c / n * ppy; }
    return { ...m, skew: mo.skew, kurt: mo.kurt, turnover: to / n * ppy, costDrag: cd,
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

  /**
   * Align an external signal file (wide CSV: date column + one column per asset, named like the price
   * columns) to the price periods. The value used at the close of period k is the latest signal dated on or
   * before that close, shifted back by `lag` periods (a reporting lag, default 1), so a signal can only act
   * after it was published. Signals are never generated or imputed: missing values stay missing.
   */
  function alignSignals(text, L, names, lag) {
    const out = { errors: [], warnings: [], info: [], signals: null, hash: S.sha256('signals:' + text) };
    const p = D.parseCSV(text);
    if (p.empty || p.dateCol < 0) { out.errors.push({ code: 'signals_format', msg: 'The signal file needs a date column and one column per asset.' }); return out; }
    if (!L.dates) { out.errors.push({ code: 'signals_dates', msg: 'Signals can only be aligned to prices that have dates.' }); return out; }
    const cols = names.map(nm => p.header.indexOf(nm));
    const missing = names.filter((_, i) => cols[i] < 0);
    if (missing.length) { out.errors.push({ code: 'signals_assets', msg: `No signal column for: ${missing.join(', ')}.` }); return out; }
    const rows = p.body.map(r => [Date.parse(r[p.dateCol]), r]).filter(([d]) => Number.isFinite(d)).sort((a, b) => a[0] - b[0]);
    if (rows.length < 2) { out.errors.push({ code: 'signals_short', msg: 'The signal file has fewer than two dated rows.' }); return out; }
    const n = L.assets[0].logRet.length, raw = names.map(() => new Float64Array(n).fill(NaN));
    let ptr = -1;
    for (let k = 0; k < n; k++) {
      const d = L.dates[k + 1];
      while (ptr + 1 < rows.length && rows[ptr + 1][0] <= d) ptr++;
      if (ptr < 0) continue;
      cols.forEach((c, i) => { const v = parseFloat(rows[ptr][1][c]); raw[i][k] = Number.isFinite(v) ? v : NaN; });
    }
    const lg = Math.max(0, lag | 0);
    out.signals = raw.map(a => { const b = new Float64Array(n).fill(NaN); for (let k = lg; k < n; k++) b[k] = a[k - lg]; return b; });
    const cover = out.signals[0].filter(Number.isFinite).length / n;
    if (cover < 0.5) out.warnings.push({ code: 'signals_coverage', msg: `Signals cover only ${(cover * 100).toFixed(0)}% of the price periods.` });
    out.info.push({ code: 'signals', msg: `External signal aligned to ${names.length} assets with a ${lg}-period reporting lag. Signal values are user-supplied and not verified.` });
    return out;
  }

  function buildTrials(cfg) {
    const report = { errors: [], warnings: [], info: [] };
    let trials, grid = null, family = null, ppy = 252, market = null, hash, dataset, universe = null, warm = 0, names = null, split, signals = null, signalsHash = null;
    if (cfg.source === 'synthetic') {
      const fk = FAMILIES[cfg.family], why = fk && fk.requires ? fk.requires(cfg, cfg.assets || 1) : null;
      if (why) { report.errors.push({ code: 'family_requirements', msg: `${fk.name} ${why}.` }); return { ok: false, report, hash: syntheticKey(cfg) }; }
      ppy = 252;
      warm = warmUp(cfg.family, cfg.gridN, cfg, cfg.assets || 1);
      const nIS = Math.round(cfg.years * ppy), nOOS = Math.round((cfg.oosYears ?? 1) * ppy), nLock = Math.round((cfg.lockYears ?? 2) * ppy);
      const u = simulateUniverse({ days: warm + nIS + nOOS + nLock, seed: cfg.seed, vol: cfg.vol, drift: cfg.drift || 0,
        trend: cfg.trend, regimeDays: cfg.regimeDays, assets: cfg.assets || 1, corr: cfg.assetCorr, edgeFraction: cfg.edgeFraction });
      universe = u.logRets; names = u.names;
      const sw = sweep(universe, { ...cfg, ppy });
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
      if (cfg.signalsCsv) {
        const SG = alignSignals(cfg.signalsCsv, L, names, cfg.signalLag ?? 1);
        report.warnings.push(...SG.warnings); report.errors.push(...SG.errors); report.info.push(...SG.info);
        if (SG.errors.length) return { ok: false, report, hash };
        signals = SG.signals; signalsHash = SG.hash;
      }
      warm = warmUp(cfg.family, cfg.gridN, { ...cfg, signals }, universe.length);
      const avail = universe[0].length - warm;
      if (avail < 300) { report.errors.push({ code: 'insufficient', msg: `After the ${warm}-period warm-up only ${Math.max(avail, 0)} periods remain; at least 300 are needed for IS, OOS and lockbox.` }); return { ok: false, report, hash }; }
      const fk = FAMILIES[cfg.family], why = fk && fk.requires ? fk.requires({ ...cfg, signals }, universe.length) : null;
      if (why) { report.errors.push({ code: 'family_requirements', msg: `${fk.name} ${why}.` }); return { ok: false, report, hash }; }
      const sw = sweep(universe, { ...cfg, ppy, signals });
      trials = sw.trials; grid = sw.grid; family = sw.family;
      const nLock = Math.round(avail * (cfg.lockFrac ?? 0.15)), nOOS = Math.round(avail * (cfg.oosFrac ?? 0.2));
      split = { nIS: avail - nLock - nOOS, nOOS, nLock };
      if (signalsHash) hash = S.sha256(hash + ':signals:' + signalsHash + ':lag' + (cfg.signalLag ?? 1));
      dataset = { kind: 'prices', hash, signalsHash, rows: L.assets[0].n, assets: names, start: L.dates ? new Date(L.dates[0]).toISOString().slice(0, 10) : null, end: L.dates ? new Date(L.dates[L.dates.length - 1]).toISOString().slice(0, 10) : null, description: `Uploaded prices: ${names.join(', ')}` };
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
    return { ok: true, report, trials, grid, family, ppy, market, hash, dataset, universe, warm, names, split, mkt, signals };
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
          const t = B.trials[k], fam = FAMILIES[t.fam || cfg.family];
          const o1 = { ...cfg, signals: B.signals }, o2 = { ...cfg, signals: B.signals ? B.signals.map(sg => { const a = Float64Array.from(sg); for (let q = c; q < a.length; q++) a[q] = R() - 0.5; return a; }) : null };
          const P1 = positionsOf(fam, base, t.x, t.y, o1), P2 = positionsOf(fam, alt, t.x, t.y, o2);
          for (let i = 0; i < base.length; i++) {
            for (let s = 0; s < c; s++) { compared++; if (P1[i][s] !== P2[i][s]) { changed++; break; } }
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


  /**
   * Cost components of one trial, per period: explicit (commission, fees, half-spread), slippage, impact and
   * carry (financing + borrow − cash). Under the dynamic model they are recomputed exactly; under a linear
   * cost (or a v4 static model) they are split pro rata from the per-unit-turnover rates.
   */
  function executionDetail(Bt, cfg, W, nIS, ppy) {
    if (!W.turn) return null;
    const n = W.ret.length, z = () => new Float64Array(n);
    let per, regime, params = null;
    if (isDynamic(cfg.costModel) && Bt.universe) {
      const M = { ...EXEC_DEFAULTS, ...cfg.costModel };
      per = variantReturns(Bt.universe.map(prepAsset), FAMILIES[W.fam || cfg.family], W.x, W.y, { ...cfg, ppy, signals: Bt.signals, detail: true }, Bt.warm).detail;
      regime = 'dynamic'; params = M;
    } else {
      const st = cfg.costModel ? RS.costBreakdown(cfg.costModel, cfg.costBps || 0) : null;
      const eB = st ? st.explicit : (cfg.costBps || 0), sB = st ? st.slippage : 0, iB = st ? st.impact : 0;
      per = { explicit: z(), slippage: z(), impact: z(), carry: z() };
      for (let i = 0; i < n; i++) { const t = W.turn[i]; per.explicit[i] = eB / 1e4 * t; per.slippage[i] = sB / 1e4 * t; per.impact[i] = iB / 1e4 * t; }
      regime = st ? 'static' : 'linear'; params = st;
    }
    let to = 0; const sum = { explicit: 0, slippage: 0, impact: 0, carry: 0 };
    for (let i = 0; i < nIS; i++) { to += W.turn[i]; for (const k in sum) sum[k] += per[k][i]; }
    const bps = v => to > 0 ? v / to * 1e4 : 0, yr = v => v / nIS * ppy;
    const r2 = v => Math.round(v * 100) / 100;
    const summary = { regime, modelled: regime !== 'linear', explicit: r2(bps(sum.explicit)), slippage: r2(bps(sum.slippage)), impact: r2(bps(sum.impact)),
      effectiveBps: r2(bps(sum.explicit + sum.slippage + sum.impact)), carryPctYr: yr(sum.carry), tradingPctYr: yr(sum.explicit + sum.slippage + sum.impact),
      total: r2(bps(sum.explicit + sum.slippage + sum.impact)), implicit: r2(bps(sum.slippage + sum.impact)), params,
      commission: params ? params.commission : (cfg.costBps || 0), fees: params ? params.fees : 0, spread: params ? params.spread : 0,
      participation: regime === 'dynamic' ? null : (params && params.participation) || 0, turnover: to / nIS * ppy };
    return { perPeriod: per, summary };
  }

  /**
   * Capacity analysis (model-based, not observed): re-run the selected winner at increasing capital under the
   * execution model (the user's dynamic model, or documented defaults) and report net Sharpe, costs, impact,
   * turnover, drawdown and how often the participation and position limits bind. In-sample period only.
   */
  const CAPITALS = [1e5, 3e5, 1e6, 3e6, 1e7, 3e7, 1e8, 3e8, 1e9, 3e9, 1e10];
  function capacityAnalysis(Bt, cfg, W, nIS, ppy) {
    if (!Bt.universe || !W.turn) return null;
    const base = isDynamic(cfg.costModel) ? { ...EXEC_DEFAULTS, ...cfg.costModel } : { ...EXEC_DEFAULTS, ...(cfg.costModel ? { commission: cfg.costModel.commission, fees: cfg.costModel.fees, spread: cfg.costModel.spread, slippage: cfg.costModel.slippage, impactK: cfg.costModel.impactK, adv: cfg.costModel.adv } : { commission: cfg.costBps || 0, fees: 0, spread: 0, slippage: 0 }) };
    const prep = Bt.universe.map(prepAsset), fam = FAMILIES[W.fam || cfg.family];
    const caps = [...new Set([...CAPITALS, base.capital])].sort((a, b) => a - b);
    const rows = caps.map(C => {
      const r = variantReturns(prep, fam, W.x, W.y, { ...cfg, ppy, signals: Bt.signals, costModel: { ...base, capital: C } }, Bt.warm);
      const x = r.ret.subarray(0, nIS), m = S.perfMetrics(x, ppy);
      let cost = 0, to = 0; for (let i = 0; i < nIS; i++) { cost += r.costs[i]; to += r.turn[i]; }
      const p = r.parts;
      return { capital: C, sharpe: m.srAnn, netReturn: m.mean * ppy, mdd: m.mdd, costPctYr: cost / nIS * ppy, turnover: to / nIS * ppy,
        impactPctYr: p.impact / r.ret.length * ppy, participationP95: S.quantile(p.partMax.length ? p.partMax : [0], 0.95),
        cappedShare: p.trades ? p.capped / Math.max(1, p.trades) : 0, positionShareOfADV: p.posMax * C / base.adv, current: C === base.capital };
    });
    const s0 = rows[0].sharpe;
    const firstBelow = f => { const r = rows.find(q => q.sharpe <= f); return r ? r.capital : null; };
    return { rows, assumptions: { ...base, capital: undefined }, baseCapital: base.capital, fromModel: isDynamic(cfg.costModel),
      halfSharpeCapital: s0 > 0 ? firstBelow(s0 / 2) : null, zeroSharpeCapital: firstBelow(0),
      participationBindsAt: (rows.find(q => q.cappedShare > 0.05) || {}).capital || null,
      positionLimitAt: (rows.find(q => q.positionShareOfADV > base.positionLimit) || {}).capital || null,
      note: 'Model-based estimate from the square-root impact law and the stated liquidity assumptions; not an observed live-market fact.' };
  }

  function analyze(cfg, onProgress) {
    const prog = (stage, f, data) => onProgress && onProgress(stage, f, data);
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
    prog('Measuring each variant in sample', 0.1, { kind: 'variants', sr: isM.map(m => m.srAnn), cells: trials.map(t => [t.i, t.j]), nx: Bt.grid ? Bt.grid.xs.length : 0, ny: Bt.grid ? Bt.grid.ys.length : 0, best, N, family: Bt.family });

    prog('Estimating independent trials', 0.12);
    const eff = S.effectiveTrialsV2(isCols, { maxN: 500 });

    prog('Bootstrapping the whole search', 0.2);
    const block = cfg.block || Math.max(5, Math.round(Math.pow(nIS, 1 / 3)));
    const Bn = N * nIS > 4e6 ? Math.min(cfg.B, 200) : cfg.B;
    const bootSeed = cfg.bootSeed || subSeed(cfg.seed || 7, 17);
    const boot = S.bootstrapMoments(isCols, Bn, block, bootSeed, f => prog('Bootstrapping the whole search', 0.2 + 0.3 * f));
    const rcspa = S.realityCheckSPA(isCols, boot);
    const hc = S.bootstrapHaircut(isCols, boot, srIS, best);
    prog('Bootstrapping the whole search', 0.52, { kind: 'nullmax', values: downsample(Array.from(hc.maxDist).map(v => v * ann), 800), observed: srIS[best] * ann });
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

    prog('Purged and embargoed cross-validation', 0.7, { kind: 'pbo', logits: downsample(cv.logits, 800), pbo: cv.pbo });
    const pboCmp = S.pboComparison(isCols, Sb, metric, ppy, { purge: cfg.purge, embargo: cfg.embargo, threshold: V.THRESHOLDS.pbo });
    const stepm = S.stepdownBootstrap(boot, srIS, 0.05);
    const agreement = S.methodsAgreement({ dsr: nEst.central.dsr, rcP: rcspa.rc.p, spaP: rcspa.spa.pConsistent, stepP: stepm.pAdj[best] });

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
    // Costs of the winner by component (v4.1): linear, v4 static model, or dynamic execution model.
    const ex = executionDetail(Bt, cfg, trials[best], nIS, ppy);
    const addBack = keys => { const g = new Float64Array(nIS); for (let i = 0; i < nIS; i++) { let v = trials[best].ret[i]; for (const k of keys) v += ex.perPeriod[k][i]; g[i] = v; } return S.sharpe(g) * ann; };
    const grossSR = ex ? addBack(['explicit', 'slippage', 'impact', 'carry']) : b.srAnn;
    const explicitSR = ex ? addBack(['slippage', 'impact', 'carry']) : b.srAnn;
    const impactSR = ex ? addBack(['carry']) : b.srAnn;
    const cm = ex ? ex.summary : RS.costBreakdown(null, 0);
    const capacity = capacityAnalysis(Bt, cfg, trials[best], nIS, ppy);
    const costs = Bt.trials[0].turn ? RS.costCurve(trials, nIS, ppy, ex ? ex.summary.effectiveBps : (cfg.costBps || 0), best, eff.central) : null;
    const land = Bt.grid ? RS.landscape(trials.map((t, k) => ({ i: t.i, j: t.j, v: isM[k].srAnn })), Bt.grid.xs.length, Bt.grid.ys.length, trials[best].i, trials[best].j) : null;
    const metricAgreement = robustness.filter(r => r.dsr >= 0.95).length / robustness.length;
    const sens = RS.trialSensitivity(b.sr, nIS, b.skew, b.kurt, varSR, { raw: N, aggressive: eff.aggressive, central: eff.central, conservative: eff.conservative, implied: impliedN });
    const scoreFn = m => scoreOf(m, metric);
    const wf = nIS >= 3 * ppy ? RS.walkForward(trials, nIS, ppy, scoreFn, ppy) : null;
    const alpha = Bt.mkt ? RS.nwAlpha(trials[best].ret.subarray(0, nIS), Bt.mkt.subarray(0, nIS), 5, ppy) : null;
    const visN = nIS + nOOS + (lockbox.sealed ? 0 : nLock);
    const reg = Bt.mkt ? RS.regimes(trials[best].ret.subarray(0, visN), Bt.mkt.subarray(0, visN), ppy, undefined, trials[best].turn ? trials[best].turn.subarray(0, visN) : null) : null;
    const inflation = hc.nullMeanMax * ann;
    const waterfall = [
      { key: 'gross', label: 'Gross Sharpe (in sample)', value: grossSR, kind: 'estimate', cause: `The winner before transaction costs, over ${(nIS / ppy).toFixed(1)} in-sample years.` },
      { key: 'explicit', label: 'After explicit costs', value: explicitSR, kind: 'estimate', cause: ex ? `Commission, exchange fees and half the spread: ${cm.explicit.toFixed(2)} bps per unit of turnover at ${b.turnover.toFixed(1)}× turnover a year.` : 'Uploaded returns are taken as already net of costs.' },
      ...(ex && cm.carryPctYr !== 0 ? [{ key: 'impact', label: 'After slippage & impact', value: impactSR, kind: 'estimate', cause: `Slippage ${cm.slippage.toFixed(2)} bps and market impact ${cm.impact.toFixed(2)} bps per unit of turnover (average over the in-sample trades).` }] : []),
      { key: 'net', label: ex && cm.carryPctYr !== 0 ? 'After financing & borrow' : 'After slippage & impact', value: b.srAnn, kind: 'estimate', cause: !ex ? 'Uploaded returns are taken as already net of costs.' : cm.carryPctYr !== 0 ? `Financing, borrow and cash carry: ${(cm.carryPctYr * 100).toFixed(2)}% a year. All costs together: ${(b.costDrag * 100).toFixed(2)}% a year.` : `Slippage ${cm.slippage.toFixed(2)} bps and market impact ${cm.impact.toFixed(2)} bps per unit of turnover. All costs together: ${(b.costDrag * 100).toFixed(2)}% a year.` },
      { key: 'selection', label: 'Selection adjustment', value: b.srAnn - inflation, kind: 'approximation', cause: `Subtracts ${inflation.toFixed(2)}, the average amount by which the best of these ${N} variants beats its own true Sharpe when no variant has skill (bootstrap). An approximate bias correction, not an unbiased estimator.` },
      { key: 'haircut', label: 'Multiple-testing haircut', value: hc.srAdj * ann, kind: 'evidence level', cause: `The Sharpe a single pre-registered test would need to match the family-wise p-value of ${hc.pAdj.toFixed(3)} (bootstrap max-Sharpe). A level of evidence, not an expected return.` },
    ];
    if (land && Number.isFinite(land.nbMedian)) waterfall.push({ key: 'robust', label: 'Robustness haircut', value: Math.min(hc.srAdj * ann, land.nbMedian - inflation), kind: 'approximation', cause: `What the adjacent parameter settings deliver (median ${land.nbMedian.toFixed(2)}) after the same bias correction; capped at the previous level.` });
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
      pboPurged: pboCmp.designs.find(d => d.key === 'both').pbo, pboDisagree: pboCmp.disagree,
      methodsDisagree: agreement.disagree, stepP: stepm.pAdj[best],
      costFragile: !!(costs && costs.breakEvenDSR && nEst.central.dsr >= 0.95 && (costs.breakEvenDSR.below || costs.breakEvenDSR.at < Math.max(2 * costs.currentBps, costs.currentBps + 10))),
      declaredChanges: !!cfg.declaredChanges,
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
      walkForward: wf, alpha, regimes: reg ? { table: reg.table, rules: reg.rules, labels: { trend: downsampleLabels(reg.labels.trend), vol: downsampleLabels(reg.labels.vol), stress: downsampleLabels(reg.labels.stress), phase: downsampleLabels(reg.labels.phase) } } : null,
      series, methodology: METHODOLOGY, inflationAnn: inflation,
      pboCompare: { ...pboCmp, designs: pboCmp.designs.map(d => ({ ...d, logits: downsample(d.logits, 1500) })) },
      stepdown: { pWinner: stepm.pAdj[best], nSignificant: stepm.nSignificant, alpha: 0.05, top: stepm.order.slice(0, 10).map(j => ({ k: j, label: trials[j].label, srAnn: srIS[j] * ann, pAdj: stepm.pAdj[j] })) },
      agreement, costModel: cm, capacity,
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
    if (cfg.family === 'factor' || cfg.signalsCsv) throw new Error('A research-process null cannot regenerate an external signal; use the alternate universes or the bootstrap null.');
    const metric = cfg.metric;
    let base = null, ppy = 252, nIS, warm = warmUp(cfg.family, cfg.gridN, cfg, cfg.assets || 1);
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
      if (onProgress) onProgress(k + 1, M, winnersSR);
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


  // ------------------------------------------- v4: families & portfolios ----

  /** Per-variant in-sample/out-of-sample metrics for a subset of columns. */
  function familyStats(cols, nIS, nOOS, ppy, metric, costBps) {
    const isM = cols.map(t => sliceMetrics(t, 0, nIS, ppy, costBps));
    const w = argmaxBy(isM, metric);
    return { isM, w };
  }

  /**
   * Strategy-family comparison with family-level multiple testing. Every
   * family is swept on the same data and warm-up. Each family's winner is
   * deflated twice: by its own family's effective trials (what a researcher
   * who reports only the chosen family would do) and by the effective trials
   * of all families pooled (the honest count, since the family was itself
   * selected). A bootstrap max-Sharpe test over the pooled set gives a
   * family-wise p-value for the overall winner.
   */
  function familyComparison(cfg, onProgress, isCancelled) {
    const prog = (s, f) => onProgress && onProgress(s, f);
    cfg = normalizeConfig(cfg);
    if (cfg.source === 'variants' || cfg.source === 'arrays') throw new Error('Family comparison needs prices or simulated data.');
    prog('Sweeping every strategy family', 0.05);
    const Bt = buildTrials({ ...cfg, family: 'all' });
    if (!Bt.ok) throw new Error((Bt.report.errors[0] || {}).msg || 'Data could not be loaded.');
    const { trials, ppy } = Bt, { nIS, nOOS } = Bt.split, ann = Math.sqrt(ppy), metric = cfg.metric;
    const isCols = trials.map(t => t.ret.subarray(0, nIS));
    const srIS = isCols.map(c => S.sharpe(c));
    prog('Estimating pooled effective trials', 0.2);
    const pooledEff = S.effectiveTrialsV2(isCols, { maxN: 500 });
    const mu = srIS.reduce((a, b) => a + b, 0) / srIS.length;
    const vPool = Math.max(srIS.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, srIS.length - 1), 1 / (nIS - 1));
    const keys = availableFamilies({ ...cfg, signals: Bt.signals }, Bt.universe.length);
    const fams = [];
    keys.forEach((key, fi) => {
      if (isCancelled && isCancelled()) throw new Error('cancelled');
      prog(`Evaluating ${FAMILIES[key].short}`, 0.25 + 0.45 * fi / keys.length);
      const idx = trials.map((t, k) => t.fam === key ? k : -1).filter(k => k >= 0);
      const cols = idx.map(k => isCols[k]);
      const sub = idx.map(k => trials[k]);
      const { isM, w } = familyStats(sub, nIS, nOOS, ppy, metric, cfg.costBps);
      const m = isM[w], k = idx[w];
      const eff = S.effectiveTrialsV2(cols, { maxN: 500 });
      const srs = cols.map(c => S.sharpe(c)); const mf = srs.reduce((a, b) => a + b, 0) / srs.length;
      const vF = Math.max(srs.reduce((a, b) => a + (b - mf) ** 2, 0) / Math.max(1, srs.length - 1), 1 / (nIS - 1));
      const dOwn = S.dsrExact(m.sr, nIS, m.skew, m.kurt, Math.max(1, eff.central), vF).dsr;
      const dPool = S.dsrExact(m.sr, nIS, m.skew, m.kurt, Math.max(1, pooledEff.central), vPool).dsr;
      const dPoolNull = S.dsrExact(m.sr, nIS, m.skew, m.kurt, Math.max(1, pooledEff.central), 1 / (nIS - 1)).dsr;
      const g = FAMILIES[key].grid(cfg.gridN);
      const land = RS.landscape(sub.map((t, q) => ({ i: t.i, j: t.j, v: isM[q].srAnn })), g.xs.length, g.ys.length, sub[w].i, sub[w].j);
      let pbo = null; try { pbo = S.cscvMetric(cols, chooseS(nIS, cols.length, 10, metric), metric, ppy).pbo; } catch (e) { pbo = null; }
      const oos = nOOS ? sliceMetrics(trials[k], nIS, nIS + nOOS, ppy, cfg.costBps) : null;
      fams.push({ key, name: FAMILIES[key].name, short: FAMILIES[key].short, N: idx.length, nEff: eff.central, winner: { k, label: trials[k].label },
        sharpe: m.srAnn, sortino: m.sortino, calmar: m.calmar, cagr: m.cagr, mdd: m.mdd, turnover: m.turnover,
        oosSR: oos ? oos.srAnn : null, dsrOwn: dOwn, dsrPooled: dPool, dsrPooledNull: dPoolNull, pbo, stability: land ? land.score : null, landscapeClass: land ? land.cls : null });
    });
    prog('Bootstrapping the pooled search', 0.75);
    const best = argmaxBy(trials.map(t => sliceMetrics(t, 0, nIS, ppy, cfg.costBps)), metric);
    const block = Math.max(5, Math.round(Math.pow(nIS, 1 / 3)));
    const Bn = Math.min(cfg.B || 300, 300);
    const boot = S.bootstrapMoments(isCols, Bn, block, subSeed(cfg.seed || 7, 2027), f => prog('Bootstrapping the pooled search', 0.75 + 0.2 * f));
    const hc = S.bootstrapHaircut(isCols, boot, srIS, best);
    const fb = fams.find(f => f.winner.k === best) || fams.reduce((a, b) => (b.sharpe > a.sharpe ? b : a));
    prog('Done', 1);
    return {
      families: fams, pooled: { N: trials.length, nEff: pooledEff.central, aggressive: pooledEff.aggressive, conservative: pooledEff.conservative },
      overall: { family: fb.key, label: trials[best].label, sharpe: srIS[best] * ann, dsrOwn: fb.dsrOwn, dsrPooled: fb.dsrPooled, dsrPooledNull: fb.dsrPooledNull, bootP: hc.pAdj, B: Bn, block },
      varianceNote: 'Pooled DSR uses the same variance rule as the main analysis: max(cross-sectional variance of variant Sharpe ratios, 1/(T−1)). When families differ genuinely in true Sharpe, the cross-sectional variance mixes true dispersion with noise and makes the deflation very strict; the null-variance column (1/(T−1)) is the pure selection-luck benchmark. The pooled bootstrap p-value does not depend on this choice.',
      metric, years: nIS / ppy, note: 'Selecting the best family after trying several is itself a multiple test: the pooled deflation and the pooled bootstrap count every variant of every family.',
    };
  }

  /** Average-linkage clustering of a correlation matrix at threshold rho. */
  function corrClusters(R, n, rho = 0.5) {
    let cl = Array.from({ length: n }, (_, i) => [i]);
    const link = (a, b) => { let s = 0; for (const i of a) for (const j of b) s += R[i * n + j]; return s / (a.length * b.length); };
    for (;;) {
      let bi = -1, bj = -1, bv = -Infinity;
      for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) { const v = link(cl[i], cl[j]); if (v > bv) { bv = v; bi = i; bj = j; } }
      if (bi < 0 || bv < rho) break;
      cl[bi] = cl[bi].concat(cl[bj]); cl.splice(bj, 1);
    }
    const label = new Array(n); cl.forEach((c, q) => c.forEach(i => { label[i] = q; }));
    return { clusters: cl, label, order: cl.flat() };
  }

  /**
   * Portfolio-level overfitting. Candidate strategies: the in-sample winner of
   * each family plus the best variants of distinct correlation clusters of
   * the configured family (up to 8). Reports the correlation matrix and
   * clusters, the equal-weight combination, the diversification effect, and
   * the multiple-testing cost of choosing the best of all 2^K − 1 equal-weight
   * combinations in sample.
   */
  function portfolioAnalysis(cfg, onProgress, isCancelled) {
    const prog = (s, f) => onProgress && onProgress(s, f);
    cfg = normalizeConfig(cfg);
    if (cfg.source === 'variants' || cfg.source === 'arrays') throw new Error('Portfolio analysis needs prices or simulated data.');
    prog('Building candidate strategies', 0.05);
    const Bt = buildTrials({ ...cfg, family: 'all' });
    if (!Bt.ok) throw new Error((Bt.report.errors[0] || {}).msg || 'Data could not be loaded.');
    const { trials, ppy } = Bt, { nIS, nOOS } = Bt.split, ann = Math.sqrt(ppy), metric = cfg.metric;
    const isM = trials.map(t => sliceMetrics(t, 0, nIS, ppy, cfg.costBps));
    const picks = [];
    for (const key of availableFamilies({ ...cfg, signals: Bt.signals }, Bt.universe.length)) {
      const idx = trials.map((t, k) => t.fam === key ? k : -1).filter(k => k >= 0);
      let b = idx[0]; for (const k of idx) if (scoreOf(isM[k], metric) > scoreOf(isM[b], metric)) b = k;
      picks.push(b);
    }
    const isC = k => trials[k].ret.subarray(0, nIS);
    const corr = (a, b) => { const M = S.corrMatrix([isC(a), isC(b)]); return M[1]; };
    const own = trials.map((t, k) => t.fam === (cfg.family === 'all' ? 'macross' : cfg.family) ? k : -1).filter(k => k >= 0).sort((a, b) => scoreOf(isM[b], metric) - scoreOf(isM[a], metric));
    for (const k of own) { if (picks.length >= 8) break; if (picks.includes(k)) continue; if (picks.every(p => Math.abs(corr(p, k)) < 0.5)) picks.push(k); }
    const K = picks.length;
    const cols = picks.map(isC);
    const R = S.corrMatrix(cols);
    const cl = corrClusters(R, K, 0.5);
    prog('Evaluating every combination', 0.3);
    const port = (set, a, b) => { const n = b - a, x = new Float64Array(n); for (const k of set) { const r = trials[k].ret; for (let i = 0; i < n; i++) x[i] += r[a + i] / set.length; } return x; };
    const all = picks;
    const eqIS = port(all, 0, nIS), eqOOS = nOOS ? port(all, nIS, nIS + nOOS) : null;
    const sds = picks.map(k => S.moments(isC(k)).std), sdP = S.moments(eqIS).std;
    const divRatio = sdP > 0 ? sds.reduce((a, b) => a + b, 0) / K / sdP : 1;
    const avgSR = picks.reduce((a, k) => a + isM[k].srAnn, 0) / K;
    const subsets = [], subCols = [];
    for (let mask = 1; mask < (1 << K); mask++) {
      const set = picks.filter((_, q) => mask & (1 << q));
      const x = port(set, 0, nIS);
      subsets.push({ mask, set, sr: S.sharpe(x) });
      subCols.push(x);
      if ((mask & 31) === 0) { prog('Evaluating every combination', 0.3 + 0.4 * mask / (1 << K)); if (isCancelled && isCancelled()) throw new Error('cancelled'); }
    }
    let bi = 0; subsets.forEach((s, q) => { if (s.sr > subsets[bi].sr) bi = q; });
    const bs = subsets[bi];
    prog('Deflating the best combination', 0.75);
    const effSub = S.effectiveTrialsV2(subCols, { maxN: 300 });
    const srs = subsets.map(s => s.sr); const mu = srs.reduce((a, b) => a + b, 0) / srs.length;
    const V = Math.max(srs.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, srs.length - 1), 1 / (nIS - 1));
    const mo = S.moments(subCols[bi]);
    const effStrat = S.effectiveTrialsV2(trials.map(t => t.ret.subarray(0, nIS)), { maxN: 500 }).central;
    const dsrSub = S.dsrExact(bs.sr, nIS, mo.skew, mo.kurt, Math.max(1, effSub.central), V).dsr;
    const dsrAll = S.dsrExact(bs.sr, nIS, mo.skew, mo.kurt, Math.max(1, effSub.central * effStrat), V).dsr;
    const psrNaive = S.psr(bs.sr, 0, nIS, mo.skew, mo.kurt);
    const bestOOS = nOOS ? S.sharpe(port(bs.set, nIS, nIS + nOOS)) * ann : null;
    const curve = x => downsample(Array.from(logEquity(x)), 400);
    const dd = x => S.maxDrawdown ? S.maxDrawdown(Array.from(logEquity(x)).map(Math.exp)) : null;
    prog('Done', 1);
    return {
      strategies: picks.map((k, q) => ({ k, label: trials[k].label, family: FAMILIES[trials[k].fam].short, srAnn: isM[k].srAnn, oosSR: nOOS ? sliceMetrics(trials[k], nIS, nIS + nOOS, ppy, cfg.costBps).srAnn : null, cluster: cl.label[q] })),
      corr: Array.from(R, v => Math.round(v * 1000) / 1000), clusters: cl.clusters, order: cl.order,
      equalWeight: { srIS: S.sharpe(eqIS) * ann, srOOS: eqOOS ? S.sharpe(eqOOS) * ann : null, mdd: S.perfMetrics(eqIS, ppy).mdd, divRatio, avgSR, effect: S.sharpe(eqIS) * ann - avgSR, curve: curve(eqIS) },
      search: { combinations: subsets.length, nEff: effSub.central, strategyNEff: effStrat, best: { labels: bs.set.map(k => trials[k].label), srIS: bs.sr * ann, srOOS: bestOOS, psrNaive, dsrCombos: dsrSub, dsrAll },
        distribution: srs.map(v => v * ann) },
      years: nIS / ppy,
    };
  }

  /** How each red-team attack works (shown with its result). */
  const ATTACK_METHODS = {
    perturb: 'Compares the winner with the median of its immediate neighbours on the parameter grid (radius 1).',
    metrics: 'Re-selects the winner by Sharpe, Sortino, Calmar and CAGR and recomputes the deflated Sharpe of each.',
    periods: 'Splits the in-sample period into two halves and scores the winner on each.',
    costs: 'Re-prices the winner at twice the assumed cost and at +10 bps per unit of turnover.',
    shuffle: 'Randomly permutes the time order of the market returns and re-runs the entire search K times (seeded).',
    bootstrap: 'Recomputes the max-Sharpe bootstrap p-value with half and double the block length and a second seed.',
    recent: 'Scores the winner on the last half and the last quarter of the in-sample period only.',
    regimes: 'Scores the winner in each causal market regime with at least a year of data.',
    search: 'Recomputes the deflated Sharpe as if the effective search had been 2× and 10× larger.',
    trials: 'Recomputes the deflated Sharpe under each effective-trial estimator.',
    beta: 'Regresses the winner on the equal-weight market with Newey–West standard errors.',
    reopt: 'Re-selects the best variant every year on an expanding window and holds it for the next year.',
    slippage: 'Adds twice the modelled slippage and impact (at least 5 bps) per unit of turnover.',
    bestyear: "Removes the winner's single best in-sample year and recomputes Sharpe and deflated Sharpe.",
    worstyear: "Removes the market's worst in-sample year (crash) and recomputes the winner's Sharpe.",
    universe: "Applies the winner's parameters, without re-selection, to an independent universe (a new draw from the generator, or leave-one-asset-out).",
    rebalance: 'Holds positions between weekly (5) and monthly (21) rebalances instead of trading every period.',
    longer: 'Re-runs the selection on in-sample plus out-of-sample data (never the lockbox).',
    purged: 'Recomputes PBO with purging and an embargo around every test block.',
    weighting: 'Changes the portfolio weighting (equal ↔ inverse volatility) or, for one asset, applies volatility-targeted sizing.',
  };

  function redTeam(cfg, opts = {}, onProgress, isCancelled) {
    const prog = (s, f) => onProgress && onProgress(s, f);
    const K = opts.shuffles || cfg.shuffles || 40;
    prog('Re-running the analysis', 0.02);
    const r = analyze({ ...cfg, openLockbox: false });
    if (!r.ok) throw new Error('The analysis did not run: ' + (r.report.errors[0] || {}).msg);
    const Bt = buildTrials({ ...cfg, metric: cfg.metric || 'sharpe' });
    const { trials, ppy } = Bt, nIS = Bt.split.nIS, ann = Math.sqrt(ppy), best = r.best, metric = r.selection.metric;
    const tests = [];
    const T = (id, attack, status, value, detail, rule) => tests.push({ id, attack, status, value, detail, rule, method: ATTACK_METHODS[id] || '' });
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
    T('recent', 'Shorter history (recent sample)', sLast >= 0.5 * r.winner.is.srAnn && sLast > 0 ? 'pass' : sLast > 0 ? 'warn' : 'fail', `${f2(sLast)} last quarter`,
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


    // ---------------------------------------------------- v4 attacks ----
    const c0 = (cfg.costBps || 0) / 1e4;
    const baseSR = r.winner.is.srAnn;
    const keep = (v, ref) => v > 0 && v >= 0.5 * ref ? 'pass' : v > 0 ? 'warn' : 'fail';
    const KEEP_RULE = 'pass if the Sharpe stays positive and keeps at least half its value; warn if it stays positive; fail otherwise';
    const Vc = r.variance.used / ppy, nC = Math.max(1, r.eff.central);
    const dsrOf = x => { const mo = S.moments(x); const sr = mo.std > 0 ? mo.mean / mo.std : 0; return S.dsrExact(sr, x.length, mo.skew, mo.kurt, nC, Vc).dsr; };

    // 13. Increased slippage
    if (trials[best].turn) {
      const extra = Math.max(2 * (r.costModel ? r.costModel.implicit : 0), 5) / 1e4;
      const x = new Float64Array(nIS); for (let i = 0; i < nIS; i++) x[i] = w[i] - extra * trials[best].turn[i];
      const v = S.sharpe(x) * ann;
      T('slippage', 'Increased slippage', keep(v, baseSR), `${f2(v)} at +${(extra * 1e4).toFixed(1)} bps`,
        `Adding ${(extra * 1e4).toFixed(1)} bps of slippage per unit of turnover (twice the modelled slippage and impact, at least 5 bps) moves the in-sample Sharpe from ${f2(baseSR)} to ${f2(v)}; DSR ${(dsrOf(x) * 100).toFixed(1)}%.`, KEEP_RULE);
    } else T('slippage', 'Increased slippage', 'n/a', '—', 'Uploaded returns carry no turnover, so slippage cannot be re-priced.', '—');

    // 14–15. Remove the strategy's best year / the market's worst year
    const yrs = Math.floor(nIS / ppy);
    if (yrs >= 3) {
      const chunk = k => [k * ppy, Math.min(nIS, (k + 1) * ppy)];
      const without = (k) => { const [a, e] = chunk(k); const x = new Float64Array(nIS - (e - a)); let p = 0; for (let i = 0; i < nIS; i++) if (i < a || i >= e) x[p++] = w[i]; return x; };
      let bk = 0, bv = -Infinity;
      for (let k = 0; k < yrs; k++) { const [a, e] = chunk(k); const v = S.sharpe(w.subarray(a, e)); if (v > bv) { bv = v; bk = k; } }
      const xb = without(bk), vb = S.sharpe(xb) * ann;
      T('bestyear', 'Remove best year', keep(vb, baseSR), `${f2(vb)} without year ${bk + 1}`,
        `The winner's best in-sample year (year ${bk + 1}, Sharpe ${f2(bv * ann)}) was removed: Sharpe ${f2(baseSR)} → ${f2(vb)}, DSR ${(dsrOf(xb) * 100).toFixed(1)}%. A result that needs one exceptional year is fragile.`, KEEP_RULE);
      const ref = Bt.mkt ? Bt.mkt : (() => { const m = new Float64Array(nIS); for (const t of trials) for (let i = 0; i < nIS; i++) m[i] += t.ret[i] / trials.length; return m; })();
      let wk = 0, wv = Infinity;
      for (let k = 0; k < yrs; k++) { const [a, e] = chunk(k); let c = 0; for (let i = a; i < e; i++) c += Math.log1p(Math.max(ref[i], -0.99)); if (c < wv) { wv = c; wk = k; } }
      const xw = without(wk), vw = S.sharpe(xw) * ann;
      T('worstyear', 'Remove worst market year', keep(vw, baseSR), `${f2(vw)} without year ${wk + 1}`,
        `The ${Bt.mkt ? 'market' : 'average variant'}'s worst in-sample year (year ${wk + 1}, ${(Math.expm1(wv) * 100).toFixed(1)}%) was removed: Sharpe ${f2(baseSR)} → ${f2(vw)}. Strategies that earn mainly by avoiding or shorting one crash fail here.`, KEEP_RULE);
    } else {
      T('bestyear', 'Remove best year', 'n/a', '—', 'Needs at least three in-sample years.', '—');
      T('worstyear', 'Remove worst market year', 'n/a', '—', 'Needs at least three in-sample years.', '—');
    }

    // 16. Alternate universe
    const tb = trials[best];
    if (cfg.source === 'synthetic') {
      const famKey = tb.fam || cfg.family;
      const fam = FAMILIES[famKey];
      const days = Bt.warm + nIS;
      const u = simulateUniverse({ days, seed: subSeed(cfg.seed || 7, 7717), vol: cfg.vol, drift: cfg.drift || 0, trend: cfg.trend, regimeDays: cfg.regimeDays, assets: cfg.assets || 1, corr: cfg.assetCorr, edgeFraction: cfg.edgeFraction });
      const rr = variantReturns(u.logRets.map(prepAsset), fam, tb.x, tb.y, cfg, Bt.warm).ret;
      const mo = S.moments(rr), v = (mo.std > 0 ? mo.mean / mo.std : 0) * ann, ps = S.psr(mo.std > 0 ? mo.mean / mo.std : 0, 0, rr.length, mo.skew, mo.kurt);
      T('universe', 'Alternate universe', ps >= 0.95 ? 'pass' : v > 0 ? 'warn' : 'fail', `${f2(v)}, PSR ${(ps * 100).toFixed(0)}%`,
        `The winner's exact parameters (${tb.label}) were applied, without re-selection, to an independent market drawn from the same generator (seed ${subSeed(cfg.seed || 7, 7717)}) over ${(nIS / ppy).toFixed(1)} years: Sharpe ${f2(v)}, PSR(0) ${(ps * 100).toFixed(1)}%.`, 'pass if PSR(0) ≥ 95% on the new universe; warn if the Sharpe is positive; fail otherwise');
    } else if (Bt.universe && Bt.universe.length >= 2) {
      const fam = FAMILIES[tb.fam || cfg.family];
      const res = Bt.universe.map((_, drop) => {
        const sub = Bt.universe.filter((__, i) => i !== drop).map(prepAsset);
        return S.sharpe(variantReturns(sub, fam, tb.x, tb.y, cfg, Bt.warm).ret.subarray(0, nIS)) * ann;
      });
      const pos = res.filter(v => v > 0).length;
      T('universe', 'Alternate universe (leave one asset out)', pos === res.length && Math.min(...res) >= 0.5 * baseSR ? 'pass' : pos === res.length ? 'warn' : 'fail', `${pos} of ${res.length} positive`,
        'Dropping one asset at a time: ' + res.map((v, i) => `without ${Bt.names[i]} ${f2(v)}`).join('; ') + '.', 'pass if every subset keeps half the Sharpe; warn if every subset stays positive; fail otherwise');
    } else T('universe', 'Alternate universe', 'n/a', '—', 'Needs simulated data or at least two uploaded assets.', '—');

    // 17. Alternate rebalance frequency
    if (Bt.universe) {
      const fam = FAMILIES[tb.fam || cfg.family], prep = Bt.universe.map(prepAsset);
      const at = k => S.sharpe(variantReturns(prep, fam, tb.x, tb.y, { ...cfg, rebalance: k }, Bt.warm).ret.subarray(0, nIS)) * ann;
      const wk = at(5), mo = at(21);
      T('rebalance', 'Alternate rebalance frequency', keep(Math.min(wk, mo), baseSR), `${f2(wk)} weekly, ${f2(mo)} monthly`,
        `Holding the winner's positions between rebalances every 5 and every 21 periods instead of every period: Sharpe ${f2(baseSR)} → ${f2(wk)} (weekly), ${f2(mo)} (monthly).`, 'applied to the worse of the two: ' + KEEP_RULE);
    } else T('rebalance', 'Alternate rebalance frequency', 'n/a', '—', 'Needs the underlying prices to re-run the signals.', '—');

    // 18. Longer history: re-select on in-sample + out-of-sample
    const nO = Bt.split.nOOS;
    if (nO > 0) {
      const nL = nIS + nO;
      const w2 = selectWinner(trials, nL, ppy, metric);
      const near = Math.abs((trials[w2].i ?? w2) - (tb.i ?? best)) <= 1 && Math.abs((trials[w2].j ?? 0) - (tb.j ?? 0)) <= 1;
      const cols = trials.map(t => t.ret.subarray(0, nL));
      const srs = cols.map(c => S.sharpe(c)); const mu = srs.reduce((a, b) => a + b, 0) / srs.length;
      const vc = Math.max(srs.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, srs.length - 1), 1 / (nL - 1));
      const mo = S.moments(cols[w2]); const d = S.dsrExact(srs[w2], nL, mo.skew, mo.kurt, nC, vc).dsr;
      T('longer', 'Longer history', near && d >= 0.95 ? 'pass' : near || d >= 0.95 ? 'warn' : 'fail', `${trials[w2].label}, DSR ${(d * 100).toFixed(0)}%`,
        `Selecting on in-sample plus out-of-sample data (${(nL / ppy).toFixed(1)} years) picks ${trials[w2].label}${w2 === best ? ' (the same winner)' : near ? ' (an adjacent setting)' : ` instead of ${tb.label}`}, with DSR ${(d * 100).toFixed(1)}% at the central trial count. The lockbox is not used.`, 'pass if the same or an adjacent winner is chosen and stays significant; warn if only one holds; fail if neither');
    } else T('longer', 'Longer history', 'n/a', '—', 'Needs an out-of-sample period to extend the selection window.', '—');

    // 19. Purged validation
    if (r.pboCompare) {
      const pc = r.pboCompare, both = pc.designs.find(d => d.key === 'both');
      T('purged', 'Purged and embargoed validation', both.pbo >= 0.5 ? 'fail' : pc.disagree ? 'warn' : 'pass', `PBO ${(pc.range[0] * 100).toFixed(0)}–${(pc.range[1] * 100).toFixed(0)}%`,
        pc.designs.map(d => `${d.label} ${(d.pbo * 100).toFixed(1)}%`).join('; ') + ` (purge ${pc.purge}, embargo ${pc.embargo} periods).`, 'pass if PBO < 50% under every design; warn if the conclusion depends on the design; fail if PBO ≥ 50% with purging and embargo');
    }

    // 20. Different portfolio weighting / position sizing
    if (Bt.universe && Bt.universe.length > 1) {
      const fam = FAMILIES[tb.fam || cfg.family], prep = Bt.universe.map(prepAsset);
      const alt = (cfg.weighting || 'equal') === 'equal' ? 'invvol' : 'equal';
      const v = S.sharpe(variantReturns(prep, fam, tb.x, tb.y, { ...cfg, weighting: alt }, Bt.warm).ret.subarray(0, nIS)) * ann;
      T('weighting', 'Different portfolio weighting', keep(v, baseSR), `${f2(v)} ${alt === 'invvol' ? 'inverse-vol' : 'equal'}`,
        `Switching the portfolio from ${cfg.weighting === 'invvol' ? 'inverse-volatility' : 'equal'} to ${alt === 'invvol' ? 'inverse-volatility' : 'equal'} weights: Sharpe ${f2(baseSR)} → ${f2(v)}.`, KEEP_RULE);
    } else {
      // single series: volatility-targeted sizing using the strategy's own trailing 63-period volatility (causal)
      const x = new Float64Array(nIS); let s1 = 0, s2 = 0, n = 0; const target = S.moments(w.subarray(0, nIS)).std;
      for (let i = 0; i < nIS; i++) {
        const sd = n >= 20 ? Math.sqrt(Math.max(s2 / n - (s1 / n) ** 2, 1e-14)) : target;
        x[i] = w[i] * Math.min(2, target / sd);
        s1 += w[i]; s2 += w[i] * w[i]; n++;
        if (n > 63) { s1 -= w[i - 63]; s2 -= w[i - 63] * w[i - 63]; n--; }
      }
      const v = S.sharpe(x) * ann;
      T('weighting', 'Different position sizing', keep(v, baseSR), `${f2(v)} vol-targeted`,
        `Scaling the winner's positions by target volatility over its own trailing 63-period volatility (capped at 2×, using past data only): Sharpe ${f2(baseSR)} → ${f2(v)}.`, KEEP_RULE);
    }
    prog('Done', 1);
    const counts = { pass: 0, warn: 0, fail: 0, 'n/a': 0 };
    for (const t of tests) counts[t.status]++;
    return { tests, counts, shuffles: K, seed: subSeed(cfg.seed || 7, 4049), experimentDigestInput: { N: r.N, best: r.best } };
  }

  return { VERSION, METHODOLOGY, ATTACK_METHODS, EXEC_DEFAULTS, CAPITALS, isDynamic, positionsOf, availableFamilies, alignSignals, executionDetail, capacityAnalysis, normalizeConfig, redTeam, familyComparison, portfolioAnalysis, corrClusters, syntheticKey, rng, subSeed, simulateMarket, simulateUniverse, FAMILIES, prepAsset, variantReturns, sweep, warmUp,
    parseCSV, inferPeriodsPerYear, pricesFromCSV, matrixFromCSV, buildTrials, leakageChecks, analyze, nullProcess, compareToNull };
});
