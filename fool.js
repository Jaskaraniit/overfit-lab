/*
 * fool.js — "How easy is it to fool yourself?" Monte Carlo of a research
 * process under a stylised model, fast enough to explore interactively.
 *
 * Model (per period, returns standardised by their volatility):
 *   variant k earns r_kt = mu_k + z_kt, z_kt = sqrt(rho) F_t + sqrt(1-rho) e_kt
 *   ('factor': one common factor), or with e_k following an AR(1) across the
 *   parameter index ('neighbour': corr(k, k+d) = rho^d, a parameter line).
 *   A share `edgeFrac` of variants has true annual Sharpe = (edge / noise) *
 *   sqrt(A / (1 + (A-1) rhoA)) for an equal-weight book of A assets with
 *   pairwise correlation rhoA; the rest have none.
 *
 * Costs: each variant has its own annual turnover (lognormal around `turnover`,
 * s.d. 0.5 in logs); cost drag in Sharpe units = costBps/1e4 * turnover / noise.
 * PBO here is the two-sample version (S = 2 CSCV): the share of researchers whose
 * in-sample winner falls below the median variant in the out-of-sample period.
 *
 * Fast mode (Sharpe, return): Sharpe estimates are simulated from their
 * sufficient statistics: SRhat = SR + zbar, zbar ~ N(0, 1/L) with the
 * correlation structure above. Path mode (Sortino, Calmar) simulates full
 * Student-t(5) return paths with fewer repetitions.
 */
(function (root, factory) {
  const S = (typeof module === 'object' && module.exports) ? require('./stats.js') : root.OFStats;
  const api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFFool = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  function gauss(rand) {
    let u = 0; while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  }

  /** Log-spaced search sizes from 1 to N. */
  function sizes(N) {
    const out = new Set([1]);
    for (let i = 0; i <= 24; i++) out.add(Math.max(1, Math.round(Math.pow(N, i / 24))));
    out.add(N);
    return [...out].sort((a, b) => a - b);
  }

  const expMaxCache = new Map();
  function expMaxUnit(n) {
    if (!expMaxCache.has(n)) expMaxCache.set(n, S.expectedMaxSRExact(n, 1));
    return expMaxCache.get(n);
  }

  /** Correlated standard normal shocks for N variants. */
  function shocks(N, rho, structure, rand, out) {
    if (structure === 'neighbour') {
      let prev = gauss(rand);
      out[0] = prev;
      const s = Math.sqrt(1 - rho * rho);
      for (let k = 1; k < N; k++) { prev = rho * prev + s * gauss(rand); out[k] = prev; }
    } else {
      const F = gauss(rand), a = Math.sqrt(rho), b = Math.sqrt(1 - rho);
      for (let k = 0; k < N; k++) out[k] = a * F + b * gauss(rand);
    }
    return out;
  }

  function simulate(p, onProgress) {
    const ppy = 252;
    const N = Math.max(1, Math.round(p.N));
    const Tis = Math.round(p.years * ppy), Toos = Math.round((p.oosYears ?? 2) * ppy);
    const A = Math.max(1, p.assets | 0 || 1), rhoA = p.assetCorr ?? 0.3;
    const boost = Math.sqrt(A / (1 + (A - 1) * rhoA));
    const srTrueAnn = (p.noise > 0 ? p.edge / p.noise : 0) * boost;
    const srTrue = srTrueAnn / Math.sqrt(ppy);
    const nEdge = Math.round(N * (p.edgeFrac ?? 0));
    const rand = S.prng(p.seed || 1);
    const pathMode = p.metric === 'sortino' || p.metric === 'calmar';
    const reps = pathMode ? Math.min(p.reps || 24, 40) : (p.reps || 300);
    const k = Math.max(0, p.reopt | 0);
    const grid = sizes(N);
    const acc = grid.map(() => ({ app: 0, oos: 0, tru: 0, naive: 0, dsr: 0, false: 0, pbo: 0 }));
    const winnersIS = [], winnersOOS = [];
    let wf = 0, wfIS = 0;
    // edge variants spread evenly over the parameter index
    const hasEdge = new Uint8Array(N);
    for (let i = 0; i < nEdge; i++) hasEdge[Math.floor((i + 0.5) * N / nEdge)] = 1;
    const vol = new Float64Array(N), drag = new Float64Array(N);
    const cAnn = (p.costBps || 0) / 1e4, tau = p.turnover ?? 12;
    for (let i = 0; i < N; i++) {
      vol[i] = Math.exp(0.35 * gauss(rand));
      drag[i] = p.noise > 0 ? cAnn * tau * Math.exp(0.5 * gauss(rand)) / p.noise / Math.sqrt(ppy) : 0;
    }
    const trueSR = i => (hasEdge[i] ? srTrue : 0) - drag[i];
    const z = new Float64Array(N);
    const nWin = k + 1, Lw = Math.floor(Tis / nWin);

    const statFast = (L) => {
      // per-window shocks -> SR estimates per window
      const out = [];
      for (let w = 0; w < nWin; w++) {
        shocks(N, p.rho, p.structure, rand, z);
        const a = new Float64Array(N);
        for (let i = 0; i < N; i++) a[i] = trueSR(i) + z[i] / Math.sqrt(L);
        out.push(a);
      }
      return out;
    };

    for (let r = 0; r < reps; r++) {
      let winIS, oosSR, wins;
      let score;
      if (!pathMode) {
        wins = statFast(Lw);
        winIS = new Float64Array(N);
        for (const a of wins) for (let i = 0; i < N; i++) winIS[i] += a[i] / nWin;
        shocks(N, p.rho, p.structure, rand, z);
        oosSR = new Float64Array(N);
        for (let i = 0; i < N; i++) oosSR[i] = trueSR(i) + z[i] / Math.sqrt(Toos);
        score = p.metric === 'return' ? winIS.map((v, i) => v * vol[i]) : winIS;
      } else {
        const T = nWin * Lw + Toos;
        const R = new Float64Array(N * T);
        for (let t = 0; t < T; t++) {
          shocks(N, p.rho, p.structure, rand, z);
          for (let i = 0; i < N; i++) {
            const tf = z[i] * 0.85 + 0.15 * z[i] * Math.abs(gauss(rand)); // mildly fat-tailed
            R[i * T + t] = 0.01 * (trueSR(i) + tf);
          }
        }
        winIS = new Float64Array(N); oosSR = new Float64Array(N); score = new Float64Array(N);
        wins = Array.from({ length: nWin }, () => new Float64Array(N));
        const wScore = Array.from({ length: nWin }, () => new Float64Array(N));
        for (let i = 0; i < N; i++) {
          const row = R.subarray(i * T, (i + 1) * T);
          const mi = S.perfMetrics(row.subarray(0, nWin * Lw), ppy);
          winIS[i] = mi.sr;
          score[i] = p.metric === 'sortino' ? mi.sortinoAnn : (Number.isFinite(mi.calmar) ? mi.calmar : 1e6);
          oosSR[i] = S.perfMetrics(row.subarray(nWin * Lw), ppy).sr;
          for (let w = 0; w < nWin; w++) {
            const mw = S.perfMetrics(row.subarray(w * Lw, (w + 1) * Lw), ppy);
            wins[w][i] = mw.sr;
            wScore[w][i] = p.metric === 'sortino' ? mw.sortinoAnn : (Number.isFinite(mw.calmar) ? mw.calmar : 1e6);
          }
        }
        wins.score = wScore;
      }
      // nested search sizes: best among the first n variants
      let bi = 0, gi = 0;
      const cross = { s: 0, q: 0 };
      for (let n = 1; n <= N; n++) {
        const i = n - 1;
        if (score[i] > score[bi]) bi = i;
        cross.s += winIS[i]; cross.q += winIS[i] * winIS[i];
        if (n === grid[gi]) {
          const a = acc[gi];
          const sr = winIS[bi];
          a.app += sr; a.oos += oosSR[bi]; a.tru += trueSR(bi);
          if (n > 1) { let below = 0; for (let j = 0; j < n; j++) if (oosSR[j] < oosSR[bi]) below++; if (below < (n - 1) / 2) a.pbo++; }
          const T = nWin * Lw;
          if (1 - S.normCdf(sr * Math.sqrt(T)) < 0.05) { a.naive++; if (!hasEdge[bi]) a.false++; }
          const v = n > 1 ? Math.max((cross.q - cross.s * cross.s / n) / (n - 1), 1 / (T - 1)) : 1 / (T - 1);
          const sr0 = Math.sqrt(v) * expMaxUnit(n);
          if (S.psr(sr, sr0, T, 0, 3) >= 0.95) a.dsr++;
          gi++;
        }
      }
      winnersIS.push(winIS[bi] * Math.sqrt(ppy)); winnersOOS.push(oosSR[bi] * Math.sqrt(ppy));
      // walk-forward: pick on window w-1, trade window w
      if (k > 0) {
        let s1 = 0, s2 = 0;
        for (let w = 1; w < nWin; w++) {
          const sc = wins.score ? wins.score[w - 1] : (p.metric === 'return' ? wins[w - 1].map((v, i) => v * vol[i]) : wins[w - 1]);
          let b = 0; for (let i = 1; i < N; i++) if (sc[i] > sc[b]) b = i;
          s1 += wins[w][b]; s2 += wins[w - 1][b];
        }
        wf += s1 / k; wfIS += s2 / k;
      }
      if (onProgress && (r % 10 === 0)) onProgress(r / reps);
    }
    const ann = Math.sqrt(ppy);
    const curve = grid.map((n, g) => ({ n, apparent: acc[g].app / reps * ann, oos: acc[g].oos / reps * ann, truth: acc[g].tru / reps * ann,
      naive: acc[g].naive / reps, dsr: acc[g].dsr / reps, falseShare: acc[g].naive ? acc[g].false / acc[g].naive : 0, pbo: n > 1 ? acc[g].pbo / reps : null }));
    const last = curve[curve.length - 1];
    return { curve, last, reps, pathMode, srTrueAnn, nEdge, winnersIS, winnersOOS,
      walkForward: k > 0 ? { k, oosSR: wf / reps * ann, isSR: wfIS / reps * ann } : null, params: { ...p, N } };
  }

  return { simulate, sizes };
});
