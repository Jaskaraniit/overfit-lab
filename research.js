/*
 * research.js — robustness analytics around a selected winner.
 *
 *   costCurve        Sharpe and deflated Sharpe as transaction costs rise
 *   landscape        parameter-surface diagnostics: neighbourhood ratio, Moran's I,
 *                    prominence, stability score and a documented classification
 *   regimes          causal market-regime labels and per-regime performance
 *   rolling          rolling Sharpe / volatility / drawdown / return / beta / turnover
 *   walkForward      periodic re-selection inside the in-sample period
 *   nwAlpha          market beta and Newey-West alpha t-statistic
 *   trialSensitivity DSR as a function of the assumed number of trials; break-even N
 *   parametricNull   "alternate universes": the maximum Sharpe of N correlated
 *                    skill-less variants, simulated many times
 *
 * Pure functions. Depends on stats.js.
 */
(function (root, factory) {
  const S = (typeof module === 'object' && module.exports) ? require('./stats.js') : root.OFStats;
  const api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFResearch = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  const median = a => S.quantile(a, 0.5);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ------------------------------------------------------------ costs ----

  /** Default cost grid in basis points per unit of turnover. */
  const COST_LEVELS = [0, 1, 2, 5, 10, 15, 20, 30, 40, 50, 60, 75, 80, 100];

  /**
   * Re-price every variant at each cost level from its gross returns.
   * gross_t = net_t + c0 * turnover_t; net(c) = gross - c * turnover.
   * Returns, per level: the fixed winner's annual Sharpe, the re-selected
   * best variant and its Sharpe, and the deflated Sharpe of the fixed winner
   * (N fixed at nTrials). Break-even levels are linear interpolations between
   * grid points: approximate by construction.
   */

  /**
   * Execution-cost model, all in basis points per unit of turnover (one unit =
   * 100% of capital traded once). Explicit: commission + exchange fees + half
   * the quoted spread. Implicit: slippage + market impact, with impact from the
   * square-root law: impact = k × σ_daily(bps) × sqrt(participation), where
   * participation = position size / average daily traded value (liquidity).
   * Without a model, the single costBps figure is treated as explicit cost.
   */
  const COST_DEFAULTS = { commission: 1, fees: 0.3, spread: 1.4, slippage: 0.5, impactK: 0.1, dailyVolBps: 113, positionSize: 1e6, adv: 1e9 };
  function costBreakdown(model, totalBps) {
    if (!model) return { commission: totalBps, fees: 0, spread: 0, slippage: 0, impact: 0, participation: 0, explicit: totalBps, implicit: 0, total: totalBps, modelled: false, carryPctYr: 0, effectiveBps: totalBps };
    const m = { ...COST_DEFAULTS, ...model };
    const participation = m.adv > 0 ? Math.min(1, m.positionSize / m.adv) : 0;
    const impact = m.impactK * m.dailyVolBps * Math.sqrt(participation);
    const explicit = m.commission + m.fees + m.spread / 2;
    const implicit = m.slippage + impact;
    const r = v => Math.round(v * 100) / 100;
    return { commission: m.commission, fees: m.fees, spread: m.spread, slippage: +m.slippage, impactK: m.impactK, dailyVolBps: m.dailyVolBps,
      positionSize: m.positionSize, adv: m.adv, participation, impact: r(impact), explicit: r(explicit), implicit: r(implicit), total: r(explicit + implicit), modelled: true };
  }

  /** Evidence level at a cost level, from the deflated Sharpe (presentation of DSR, not a new statistic). */
  const EVIDENCE_LEVELS = [['STRONG', 'DSR ≥ 95%'], ['CONDITIONAL', 'DSR 80–95%'], ['WEAK', 'DSR 50–80%, Sharpe > 0'], ['FAILS', 'DSR < 50% or Sharpe ≤ 0']];
  function evidenceLevel(dsr, sr) { return !(sr > 0) || dsr < 0.5 ? 'FAILS' : dsr >= 0.95 ? 'STRONG' : dsr >= 0.8 ? 'CONDITIONAL' : 'WEAK'; }

  function costCurve(trials, nIS, ppy, c0bps, winner, nTrials, levels = COST_LEVELS) {
    if (!trials[0].turn) return null;
    const c0 = c0bps / 1e4, ann = Math.sqrt(ppy);
    const lv = [...new Set([...levels, c0bps])].sort((a, b) => a - b);
    const rows = lv.map(bps => {
      const c = bps / 1e4;
      const srs = trials.map(t => {
        let s = 0, q = 0;
        for (let i = 0; i < nIS; i++) { const v = t.ret[i] + (t.costs ? t.costs[i] : c0 * t.turn[i]) - c * t.turn[i]; s += v; q += v * v; }
        const m = s / nIS, v = (q - s * s / nIS) / (nIS - 1);
        return v > 0 ? m / Math.sqrt(v) : 0;
      });
      let best = 0; srs.forEach((v, k) => { if (v > srs[best]) best = k; });
      const w = trials[winner];
      const x = new Float64Array(nIS);
      for (let i = 0; i < nIS; i++) x[i] = w.ret[i] + (w.costs ? w.costs[i] : c0 * w.turn[i]) - c * w.turn[i];
      const m = S.moments(x);
      const mu = srs.reduce((a, b) => a + b, 0) / srs.length;
      const vc = srs.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, srs.length - 1);
      const V = Math.max(vc, 1 / (nIS - 1));
      const sr = m.std > 0 ? m.mean / m.std : 0;
      const dsr = S.dsrExact(sr, nIS, m.skew, m.kurt, Math.max(1, nTrials), V).dsr;
      return { bps, winnerSR: sr * ann, bestSR: srs[best] * ann, bestIdx: best, dsr, evidence: evidenceLevel(dsr, sr),
        annCost: (() => { let to = 0; for (let i = 0; i < nIS; i++) to += w.turn[i]; return to / nIS * ppy * c; })(), current: bps === c0bps };
    });
    const cross = (key, thr) => {
      if (rows[0][key] <= thr) return { at: 0, below: true };
      for (let k = 1; k < rows.length; k++) {
        if (rows[k][key] <= thr) {
          const a = rows[k - 1], b = rows[k];
          return { at: a.bps + (b.bps - a.bps) * (a[key] - thr) / (a[key] - b[key]), below: false };
        }
      }
      return { at: Infinity, below: false };
    };
    return { rows, breakEvenSharpe: cross('winnerSR', 0), breakEvenDSR: cross('dsr', 0.95), currentBps: c0bps };
  }

  // -------------------------------------------------------- landscape ----

  /** Documented thresholds of the landscape classification. */
  const LANDSCAPE = { moranRandom: 0.2, ratioPeak: 0.5, ratioPlateau: 0.8, radius: 1 };

  /**
   * Diagnostics of a parameter surface around the winner.
   * cells: [{i, j, v}] values on an nx x ny grid (missing cells allowed).
   * Neighbourhood: cells within Chebyshev distance `radius` of the winner.
   *  ratio      median(neighbours) / winner
   *  topShare   share of neighbours at or above the 75th percentile of all cells
   *  prominence (winner - median(neighbours)) / s.d.(all cells)
   *  moran      Moran's I with rook adjacency over all cells except the winner
   *  score      100 * (0.5 * clamp(ratio, 0, 1) + 0.5 * topShare)
   * Class: winner <= 0 -> 'no positive region'; moran < 0.2 -> 'unstable / random';
   * ratio < 0.5 -> 'narrow peak'; ratio < 0.8 -> 'moderate sensitivity'; else
   * 'stable plateau'. A smooth plateau is necessary for a robust edge, not
   * sufficient: neighbouring variants trade alike even on pure noise.
   */
  function landscape(cells, nx, ny, wi, wj, radius = LANDSCAPE.radius) {
    const M = Array.from({ length: ny }, () => new Array(nx).fill(NaN));
    for (const c of cells) M[c.j][c.i] = c.v;
    const vals = cells.map(c => c.v).filter(Number.isFinite);
    const w = M[wj][wi];
    const nb = [];
    for (let dj = -radius; dj <= radius; dj++) for (let di = -radius; di <= radius; di++) {
      if (!di && !dj) continue;
      const v = M[wj + dj] && M[wj + dj][wi + di];
      if (Number.isFinite(v)) nb.push(v);
    }
    const q75 = S.quantile(vals, 0.75), mu = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(1, vals.length - 1)) || 1e-12;
    const nbMed = nb.length ? median(nb) : NaN;
    const ratio = w > 0 && nb.length ? nbMed / w : NaN;
    const topShare = nb.length ? nb.filter(v => v >= q75).length / nb.length : 0;
    // Moran's I, rook adjacency
    // Moran's I of the surface around the winner (the winner cell itself excluded,
    // so a single spike does not masquerade as a rough landscape).
    const others = cells.filter(c => !(c.i === wi && c.j === wj) && Number.isFinite(c.v)).map(c => c.v);
    const muO = others.reduce((a, b) => a + b, 0) / Math.max(1, others.length);
    let num = 0, den = 0, W = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i === wi && j === wj) continue;
      const a = M[j][i]; if (!Number.isFinite(a)) continue;
      den += (a - muO) ** 2;
      for (const [dj, di] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        if (j + dj === wj && i + di === wi) continue;
        const b = M[j + dj] && M[j + dj][i + di];
        if (Number.isFinite(b)) { num += (a - muO) * (b - muO); W++; }
      }
    }
    const moran = W && den ? (others.length / W) * (num / den) : 0;
    // local variability: s.d. of each cell's 3x3 neighbourhood
    const local = [];
    for (const c of cells) {
      const v = [];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = M[c.j + dj] && M[c.j + dj][c.i + di]; if (Number.isFinite(x)) v.push(x); }
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      local.push({ i: c.i, j: c.j, v: v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) : 0 });
    }
    const score = Number.isFinite(ratio) ? Math.round(100 * (0.5 * clamp(ratio, 0, 1) + 0.5 * topShare)) : 0;
    const T = LANDSCAPE;
    let cls, why;
    if (!(w > 0)) { cls = 'no positive region'; why = 'The best variant does not have a positive value, so there is no edge to be robust.'; }
    else if (moran < T.moranRandom) { cls = 'unstable / random landscape'; why = `Moran's I of ${moran.toFixed(2)} (< ${T.moranRandom}): neighbouring parameters barely resemble each other, so the surface looks like noise and the winner's position on it is arbitrary.`; }
    else if (ratio < T.ratioPeak) { cls = 'narrow peak'; why = `Neighbours keep only ${(ratio * 100).toFixed(0)}% of the winner's value (< ${T.ratioPeak * 100}%): the winner is an isolated spike.`; }
    else if (ratio < T.ratioPlateau) { cls = 'moderate sensitivity'; why = `Neighbours keep ${(ratio * 100).toFixed(0)}% of the winner's value: small parameter changes cost a noticeable part of the result.`; }
    else { cls = 'stable plateau'; why = `Neighbours keep ${(ratio * 100).toFixed(0)}% of the winner's value and the surface is spatially smooth (Moran's I ${moran.toFixed(2)}). Necessary for a robust edge, not sufficient: neighbouring variants trade alike even on noise.`; }
    return { winner: w, nbMedian: nbMed, nbCount: nb.length, ratio, topShare, prominence: (w - nbMed) / sd, moran, score, cls, why, q75, median: median(vals), local, thresholds: T };
  }

  /** Values along the winner's row and column, with percentile bands of all cells. */
  function slices(cells, nx, ny, wi, wj) {
    const vals = cells.map(c => c.v).filter(Number.isFinite);
    const row = new Array(nx).fill(null), col = new Array(ny).fill(null);
    for (const c of cells) { if (c.j === wj) row[c.i] = c.v; if (c.i === wi) col[c.j] = c.v; }
    return { row, col, p10: S.quantile(vals, 0.1), p50: S.quantile(vals, 0.5), p90: S.quantile(vals, 0.9) };
  }

  // ---------------------------------------------------------- regimes ----

  /** Documented regime rules (all causal: decided with data up to t-1). */
  const REGIME_RULES = { trendLookback: 126, volLookback: 63, crisisDrawdown: 0.2, recoveryDrawdown: 0.1, recoveryLookback: 63 };

  /**
   * Label every period by market regime and measure the strategy in each.
   *   bull / bear       sign of the market's trailing 126-period log return
   *   high / low vol    trailing 63-period volatility above / below the median
   *                     of all its earlier values (expanding)
   *   crisis / normal   market drawdown from its running peak beyond 20%
   *   recovery          market at least 10% below its running peak but with a
   *                     positive trailing 63-period return (rebounding)
   * The first 126 periods are a warm-up and are not labelled.
   */
  function regimes(strat, mkt, ppy, rules = REGIME_RULES, turn = null) {
    rules = { ...REGIME_RULES, ...rules };
    const T = Math.min(strat.length, mkt.length);
    const L = rules.trendLookback, Vl = rules.volLookback;
    const lab = { trend: new Array(T).fill(null), vol: new Array(T).fill(null), stress: new Array(T).fill(null), phase: new Array(T).fill(null) };
    const lmk = mkt.map(r => Math.log1p(Math.max(r, -0.999999)));
    const cum = new Float64Array(T + 1); for (let t = 0; t < T; t++) cum[t + 1] = cum[t] + lmk[t];
    const vols = [];
    let peak = 0, eq = 0;
    const sortedVols = [];
    const insert = v => { let lo = 0, hi = sortedVols.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sortedVols[m] < v) lo = m + 1; else hi = m; } sortedVols.splice(lo, 0, v); };
    for (let t = 0; t < T; t++) {
      // decisions use data up to t-1
      if (t >= L) lab.trend[t] = cum[t] - cum[t - L] > 0 ? 'bull' : 'bear';
      if (t >= Vl) {
        let s = 0, q = 0; for (let k = t - Vl; k < t; k++) { s += lmk[k]; q += lmk[k] * lmk[k]; }
        const v = Math.sqrt(Math.max(q / Vl - (s / Vl) ** 2, 0));
        if (t >= L && sortedVols.length) lab.vol[t] = v > sortedVols[Math.floor(sortedVols.length / 2)] ? 'high vol' : 'low vol';
        vols.push(v); insert(v);
      }
      if (t >= L) lab.stress[t] = (peak - eq) > -Math.log(1 - rules.crisisDrawdown) ? 'crisis' : 'normal';
      if (t >= L && (peak - eq) > -Math.log(1 - rules.recoveryDrawdown) && cum[t] - cum[t - rules.recoveryLookback] > 0) lab.phase[t] = 'recovery';
      eq += lmk[t]; if (eq > peak) peak = eq;
    }
    const stats = {};
    const tv = {};
    for (const dim of ['trend', 'vol', 'stress', 'phase']) for (let t = 0; t < T; t++) {
      const k = lab[dim][t]; if (!k) continue;
      (stats[k] = stats[k] || []).push(strat[t]);
      if (turn) (tv[k] = tv[k] || []).push(turn[t]);
    }
    const order = ['bull', 'bear', 'high vol', 'low vol', 'crisis', 'recovery', 'normal'];
    const table = order.filter(k => stats[k]).map(k => {
      const m = S.perfMetrics(Float64Array.from(stats[k]), ppy);
      const to = tv[k] ? tv[k].reduce((a, b) => a + b, 0) / tv[k].length * ppy : null;
      return { regime: k, n: stats[k].length, years: stats[k].length / ppy, srAnn: m.srAnn, annRet: m.mean * ppy, cagr: m.cagr, vol: m.vol, mdd: m.mdd, hit: m.hitRate, turnover: to };
    });
    return { labels: lab, table, rules };
  }

  // ---------------------------------------------------------- rolling ----

  /** Rolling statistics over a window W (periods). Values before W are null. */
  function rolling(ret, mkt, turn, W, ppy) {
    const T = ret.length, ann = Math.sqrt(ppy);
    const out = { sharpe: [], vol: [], ret: [], beta: [], alpha: [], hit: [], turnover: [], dd: [] };
    let s = 0, q = 0, sm = 0, qm = 0, sxy = 0, st = 0, eq = 0, peak = 0, pos = 0;
    for (let t = 0; t < T; t++) {
      const x = ret[t], y = mkt ? mkt[t] : 0;
      s += x; q += x * x; sm += y; qm += y * y; sxy += x * y; if (turn) st += turn[t]; if (x > 0) pos++;
      if (t >= W) { const a = ret[t - W], b = mkt ? mkt[t - W] : 0; s -= a; q -= a * a; sm -= b; qm -= b * b; sxy -= a * b; if (turn) st -= turn[t - W]; if (a > 0) pos--; }
      eq += Math.log1p(Math.max(x, -0.999999)); if (eq > peak) peak = eq;
      out.dd.push(-Math.expm1(-(peak - eq)));
      if (t < W - 1) { for (const k of ['sharpe', 'vol', 'ret', 'beta', 'alpha', 'hit', 'turnover']) out[k].push(null); continue; }
      const m = s / W, v = Math.max((q - s * s / W) / (W - 1), 0);
      out.sharpe.push(v > 0 ? m / Math.sqrt(v) * ann : 0);
      out.vol.push(Math.sqrt(v) * ann);
      out.ret.push(m * ppy);
      const vm = (qm - sm * sm / W) / (W - 1);
      const beta = mkt && vm > 0 ? ((sxy - s * sm / W) / (W - 1)) / vm : null;
      out.beta.push(beta);
      out.alpha.push(beta === null ? null : (m - beta * sm / W) * ppy);
      out.hit.push(pos / W);
      out.turnover.push(turn ? st / W * ppy : null);
    }
    return out;
  }

  // ------------------------------------------------------ walk-forward ----

  /**
   * Walk-forward re-selection inside [0, nIS): after an initial training window
   * (40% of nIS, at least one year), re-select the best variant by `score` on the
   * expanding window every `step` periods and hold it for the next `step`.
   */
  function walkForward(trials, nIS, ppy, scoreFn, step) {
    const start = Math.max(ppy, Math.floor(nIS * 0.4));
    const out = [];
    const picks = [];
    for (let a = start; a < nIS; a += step) {
      let best = 0, bv = -Infinity;
      for (let k = 0; k < trials.length; k++) { const v = scoreFn(S.perfMetrics(trials[k].ret.subarray(0, a), ppy)); if (v > bv) { bv = v; best = k; } }
      picks.push(best);
      const e = Math.min(nIS, a + step);
      for (let t = a; t < e; t++) out.push(trials[best].ret[t]);
    }
    const m = S.perfMetrics(Float64Array.from(out), ppy);
    let switches = 0; for (let k = 1; k < picks.length; k++) if (picks[k] !== picks[k - 1]) switches++;
    return { srAnn: m.srAnn, n: out.length, reselections: picks.length, switches, picks };
  }

  // ------------------------------------------------------------ alpha ----

  /** OLS of strategy on market with a Newey-West (Bartlett, `lags`) alpha t-statistic. */
  function nwAlpha(y, x, lags = 5, ppy = 252) {
    const n = Math.min(y.length, x.length);
    let mx = 0, my = 0; for (let t = 0; t < n; t++) { mx += x[t]; my += y[t]; } mx /= n; my /= n;
    let sxx = 0, sxy = 0; for (let t = 0; t < n; t++) { sxx += (x[t] - mx) ** 2; sxy += (x[t] - mx) * (y[t] - my); }
    const beta = sxx > 0 ? sxy / sxx : 0, alpha = my - beta * mx;
    const e = new Float64Array(n); for (let t = 0; t < n; t++) e[t] = y[t] - alpha - beta * x[t];
    // (X'X)^-1 for X = [1, x]
    let s1 = 0, sx = 0, sx2 = 0; for (let t = 0; t < n; t++) { s1++; sx += x[t]; sx2 += x[t] * x[t]; }
    const det = s1 * sx2 - sx * sx;
    const inv = [[sx2 / det, -sx / det], [-sx / det, s1 / det]];
    // Newey-West meat
    const Sm = [[0, 0], [0, 0]];
    const add = (w, a, b) => { Sm[0][0] += w * a[0] * b[0]; Sm[0][1] += w * a[0] * b[1]; Sm[1][0] += w * a[1] * b[0]; Sm[1][1] += w * a[1] * b[1]; };
    for (let t = 0; t < n; t++) { const g = [e[t], e[t] * x[t]]; add(1, g, g); }
    for (let l = 1; l <= lags; l++) {
      const w = 1 - l / (lags + 1);
      for (let t = l; t < n; t++) { const g = [e[t], e[t] * x[t]], h = [e[t - l], e[t - l] * x[t - l]]; add(w, g, h); add(w, h, g); }
    }
    const V00 = inv[0][0] * (Sm[0][0] * inv[0][0] + Sm[0][1] * inv[1][0]) + inv[0][1] * (Sm[1][0] * inv[0][0] + Sm[1][1] * inv[1][0]);
    return { alpha, alphaAnn: alpha * ppy, beta, tAlpha: V00 > 0 ? alpha / Math.sqrt(V00) : 0 };
  }

  // ------------------------------------------- trial-count sensitivity ----

  /**
   * Deflated Sharpe as a function of the assumed number of independent trials,
   * on a log grid, and the break-even N at which it falls to `level`.
   */
  function trialSensitivity(sr, T, skew, kurt, varSR, nMarks, level = 0.95) {
    const f = n => S.dsrExact(sr, T, skew, kurt, n, varSR).dsr;
    const maxN = Math.max(1000, (nMarks.raw || 1) * 20);
    const grid = [];
    for (let k = 0; k <= 40; k++) { const n = Math.pow(maxN, k / 40); grid.push({ n, dsr: f(n) }); }
    let breakEven;
    if (f(1) < level) breakEven = { n: 1, never: true };
    else if (f(1e9) >= level) breakEven = { n: Infinity, never: false };
    else {
      let a = 0, b = Math.log(1e9);
      for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(Math.exp(m)) >= level) a = m; else b = m; }
      breakEven = { n: Math.exp(a), never: false };
    }
    return { grid, breakEven, level };
  }

  // ------------------------------------------- alternate universes (null) --

  function gauss(rand) { let u = 0; while (u === 0) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); }

  /**
   * Distribution of the best annualised Sharpe among N skill-less variants with
   * pairwise correlation rho (one common factor), T periods, repeated `sims` times.
   * dist 'normal': Sharpe estimates drawn from their large-T sampling distribution
   *   (fast; exact in the limit for i.i.d. Gaussian returns).
   * dist 't4' / 'skew': full return paths (Student-t(4) shocks, or a short-volatility
   *   mixture with skew < 0), so higher moments enter; slower, capped.
   * Returns maxima, quantiles, and the exact E[max] formula for comparison.
   */
  function parametricNull(p, onProgress, isCancelled) {
    const N = Math.max(1, Math.round(p.N)), T = Math.max(30, Math.round(p.T)), ppy = p.ppy || 252;
    const rho = clamp(p.rho ?? 0, 0, 0.999), rand = S.prng(p.seed || 1);
    const path = p.dist === 't4' || p.dist === 'skew';
    const sims = path ? Math.min(p.sims, 2000) : p.sims;
    const a = Math.sqrt(rho), b = Math.sqrt(1 - rho), ann = Math.sqrt(ppy);
    const maxima = new Float64Array(sims);
    const s = new Float64Array(N), q = new Float64Array(N);
    const shock = () => {
      if (p.dist === 't4') { let c = 0; for (let i = 0; i < 4; i++) { const z = gauss(rand); c += z * z; } return gauss(rand) / Math.sqrt(c / 4) / Math.SQRT2; }
      if (p.dist === 'skew') return rand() < 0.02 ? -6.86 : 0.14 + 0.6 * gauss(rand);
      return gauss(rand);
    };
    for (let k = 0; k < sims; k++) {
      let m = -Infinity;
      if (!path) {
        const F = gauss(rand);
        for (let i = 0; i < N; i++) { const v = (a * F + b * gauss(rand)) / Math.sqrt(T); if (v > m) m = v; }
      } else {
        s.fill(0); q.fill(0);
        for (let t = 0; t < T; t++) {
          const F = shock();
          for (let i = 0; i < N; i++) { const x = a * F + b * shock(); s[i] += x; q[i] += x * x; }
        }
        for (let i = 0; i < N; i++) { const mu = s[i] / T, v = (q[i] - s[i] * s[i] / T) / (T - 1); const sr = v > 0 ? mu / Math.sqrt(v) : 0; if (sr > m) m = sr; }
      }
      maxima[k] = m * ann;
      if (onProgress && (k & 63) === 0) onProgress(k / sims, (k & 1023) === 0 && k > 0 ? { kind: 'maxima', sample: Array.from(maxima.subarray(0, k).filter((_, i) => i % Math.max(1, Math.floor(k / 1500)) === 0)) } : null);
      if (isCancelled && (k & 255) === 0 && isCancelled()) throw new Error('cancelled');
    }
    const qs = { p50: S.quantile(maxima, 0.5), p90: S.quantile(maxima, 0.9), p95: S.quantile(maxima, 0.95), p99: S.quantile(maxima, 0.99) };
    let mean = 0; for (const v of maxima) mean += v; mean /= sims;
    return { maxima: Array.from(maxima), quantiles: qs, mean, expectedMaxIndependent: S.expectedMaxSRExact(N, 1 / T) * ann, sims, N, T, rho, dist: p.dist || 'normal', seed: p.seed || 1, path };
  }

  /** Wilson score interval for a proportion k/n. */
  function wilson(k, n, z = 1.959963984540054) {
    if (!n) return [0, 1];
    const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
    return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
  }

  /** Where an observed value falls in a simulated distribution. */
  function locate(observed, dist) {
    const n = dist.length; let ge = 0; for (const v of dist) if (v >= observed) ge++;
    return { p: (ge + 1) / (n + 1), pCI: wilson(ge, n), percentile: 1 - ge / n, n, exceed: ge };
  }

  return { COST_LEVELS, costCurve, LANDSCAPE, landscape, slices, REGIME_RULES, regimes, rolling, walkForward, nwAlpha, trialSensitivity, parametricNull, wilson, locate, COST_DEFAULTS, costBreakdown, EVIDENCE_LEVELS, evidenceLevel };
});
