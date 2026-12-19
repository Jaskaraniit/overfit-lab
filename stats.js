/*
 * stats.js — statistical core of the Backtest Overfitting Lab.
 *
 * Pure functions, no DOM. Works in the browser (window.OFStats), in a Web
 * Worker (self.OFStats) and in Node (module.exports).
 *
 * Conventions
 *   - Every Sharpe ratio passed between functions is PER PERIOD (not annualized)
 *     unless a name says `Ann`.
 *   - Kurtosis is the raw (Pearson) kurtosis: 3 for a normal distribution.
 *
 * References
 *   [BLP12] Bailey & López de Prado (2012), "The Sharpe Ratio Efficient Frontier",
 *           J. of Risk 15(2). -> PSR, MinTRL
 *   [BLP14] Bailey & López de Prado (2014), "The Deflated Sharpe Ratio",
 *           J. of Portfolio Management 40(5). -> DSR, expected max Sharpe
 *   [BBLZ17] Bailey, Borwein, López de Prado & Zhu (2017), "The Probability of
 *           Backtest Overfitting", J. of Computational Finance 20(4). -> CSCV, PBO
 *   [HL15]  Harvey & Liu (2015), "Backtesting", J. of Portfolio Management 42(1).
 *           -> haircut Sharpe ratio
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFStats = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EULER_GAMMA = 0.5772156649015329;
  const SQRT2 = Math.SQRT2;
  const SQRT2PI = Math.sqrt(2 * Math.PI);

  // ---------------------------------------------------------------- normal --

  /**
   * Standard normal CDF, double precision (Hart 1968 / West 2005; |err| < 1e-14).
   */
  function normCdf(x) {
    if (Number.isNaN(x)) return NaN;
    const ax = Math.abs(x);
    let c;
    if (ax > 37) c = 0;
    else {
      const e = Math.exp(-ax * ax / 2);
      if (ax < 7.07106781186547) {
        let b = 3.52624965998911e-02 * ax + 0.700383064443688;
        b = b * ax + 6.37396220353165; b = b * ax + 33.912866078383;
        b = b * ax + 112.079291497871; b = b * ax + 221.213596169931;
        b = b * ax + 220.206867912376;
        c = e * b;
        b = 8.83883476483184e-02 * ax + 1.75566716318264;
        b = b * ax + 16.064177579207; b = b * ax + 86.7807322029461;
        b = b * ax + 296.564248779674; b = b * ax + 637.333633378831;
        b = b * ax + 793.826512519948; b = b * ax + 440.413735824752;
        c = c / b;
      } else {
        let b = ax + 0.65; b = ax + 4 / b; b = ax + 3 / b; b = ax + 2 / b; b = ax + 1 / b;
        c = e / b / 2.506628274631;
      }
    }
    return x > 0 ? 1 - c : c;
  }

  /** Complementary error function via the normal CDF. */
  function erfc(x) {
    return 2 * normCdf(-x * SQRT2);
  }

  /** Standard normal PDF. */
  function normPdf(x) {
    return Math.exp(-0.5 * x * x) / SQRT2PI;
  }

  const A = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
    1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const B = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
    6.680131188771972e+01, -1.328068155288572e+01];
  const C = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
    -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const D = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
    3.754408661907416e+00];

  /** Inverse standard normal CDF (Acklam's algorithm + one Halley step). */
  function normInv(p) {
    if (!(p > 0 && p < 1)) {
      if (p === 0) return -Infinity;
      if (p === 1) return Infinity;
      return NaN;
    }
    const plow = 0.02425;
    let x;
    if (p < plow) {
      const q = Math.sqrt(-2 * Math.log(p));
      x = (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) /
        ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
    } else if (p <= 1 - plow) {
      const q = p - 0.5, r = q * q;
      x = (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q /
        (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1);
    } else {
      const q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) /
        ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
    }
    // One step of Halley's method against our own CDF.
    const e = normCdf(x) - p;
    const u = e * SQRT2PI * Math.exp(x * x / 2);
    x = x - u / (1 + x * u / 2);
    return x;
  }

  // --------------------------------------------------------------- moments --

  /**
   * Sample moments of a numeric array (or typed array slice).
   * Returns mean, sample std (ddof=1), skewness and raw kurtosis (population form).
   */
  function moments(x, start = 0, end = x.length) {
    const n = end - start;
    if (n < 2) return { n, mean: NaN, std: NaN, skew: NaN, kurt: NaN };
    let s = 0;
    for (let i = start; i < end; i++) s += x[i];
    const mean = s / n;
    let m2 = 0, m3 = 0, m4 = 0;
    for (let i = start; i < end; i++) {
      const d = x[i] - mean, d2 = d * d;
      m2 += d2; m3 += d2 * d; m4 += d2 * d2;
    }
    const varPop = m2 / n;
    const std = Math.sqrt(m2 / (n - 1));
    const skew = varPop > 0 ? (m3 / n) / Math.pow(varPop, 1.5) : 0;
    const kurt = varPop > 0 ? (m4 / n) / (varPop * varPop) : 3;
    return { n, mean, std, skew, kurt };
  }

  /** Per-period Sharpe ratio (zero risk-free rate; pass excess returns otherwise). */
  function sharpe(x, start = 0, end = x.length) {
    const m = moments(x, start, end);
    return m.std > 0 ? m.mean / m.std : 0;
  }

  // --------------------------------------------------------- PSR / DSR -----

  /** sqrt(1 - g3*SR + (g4-1)/4*SR^2), the non-normal SR standard-error factor. */
  function srSeFactor(sr, skew, kurt) {
    const v = 1 - skew * sr + ((kurt - 1) / 4) * sr * sr;
    return Math.sqrt(Math.max(v, 1e-12));
  }

  /**
   * Probabilistic Sharpe Ratio [BLP12]: P(true SR > srStar | observed sr).
   * All Sharpe ratios per period; T = number of return observations.
   */
  function psr(sr, srStar, T, skew = 0, kurt = 3) {
    if (T < 2) return NaN;
    const z = (sr - srStar) * Math.sqrt(T - 1) / srSeFactor(sr, skew, kurt);
    return normCdf(z);
  }

  /**
   * Minimum Track Record Length [BLP12]: observations needed for
   * PSR(srStar) >= 1 - alpha. Infinity if sr <= srStar.
   */
  function minTRL(sr, srStar, skew = 0, kurt = 3, alpha = 0.05) {
    if (sr <= srStar) return Infinity;
    const z = normInv(1 - alpha);
    const f = srSeFactor(sr, skew, kurt);
    return 1 + f * f * Math.pow(z / (sr - srStar), 2);
  }

  /**
   * Expected maximum Sharpe ratio among N independent trials whose true SR is
   * zero and whose estimated Sharpe ratios have variance varSR [BLP14, eq. (2)].
   * (False Strategy Theorem.)
   */
  function expectedMaxSR(N, varSR) {
    if (N <= 1) return 0;
    const g = EULER_GAMMA;
    return Math.sqrt(Math.max(varSR, 0)) *
      ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E)));
  }

  /** Deflated Sharpe Ratio [BLP14]: PSR against the expected max SR of N trials. */
  function dsr(sr, T, skew, kurt, N, varSR) {
    const sr0 = expectedMaxSR(N, varSR);
    return { dsr: psr(sr, sr0, T, skew, kurt), sr0 };
  }

  // ------------------------------------------------- effective # of trials --

  /** Correlation matrix (row-major Float64Array N*N) of equal-length series. */
  function corrMatrix(cols) {
    const N = cols.length, T = cols[0].length;
    const z = cols.map(c => {
      const m = moments(c);
      const out = new Float64Array(T);
      const s = m.std > 0 ? m.std * Math.sqrt(T - 1) : 0;
      if (s > 0) for (let t = 0; t < T; t++) out[t] = (c[t] - m.mean) / s;
      return out;
    });
    const R = new Float64Array(N * N);
    for (let i = 0; i < N; i++) {
      R[i * N + i] = 1;
      const a = z[i];
      for (let j = i + 1; j < N; j++) {
        const b = z[j];
        let r = 0;
        for (let t = 0; t < T; t++) r += a[t] * b[t];
        R[i * N + j] = R[j * N + i] = r;
      }
    }
    return R;
  }

  /** Eigenvalues of a symmetric matrix (cyclic Jacobi). A is copied. */
  function symEigenvalues(Ain, n) {
    const A = Float64Array.from(Ain);
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q] * A[p * n + q];
      if (off < 1e-20) break;
      for (let p = 0; p < n - 1; p++) {
        for (let q = p + 1; q < n; q++) {
          const apq = A[p * n + q];
          if (Math.abs(apq) < 1e-15) continue;
          const app = A[p * n + p], aqq = A[q * n + q];
          const theta = (aqq - app) / (2 * apq);
          const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          const c = 1 / Math.sqrt(t * t + 1), s = t * c;
          for (let k = 0; k < n; k++) {
            const akp = A[k * n + p], akq = A[k * n + q];
            A[k * n + p] = c * akp - s * akq;
            A[k * n + q] = s * akp + c * akq;
          }
          for (let k = 0; k < n; k++) {
            const apk = A[p * n + k], aqk = A[q * n + k];
            A[p * n + k] = c * apk - s * aqk;
            A[q * n + k] = s * apk + c * aqk;
          }
        }
      }
    }
    const ev = [];
    for (let i = 0; i < n; i++) ev.push(A[i * n + i]);
    return ev.sort((a, b) => b - a);
  }

  /**
   * Effective number of independent trials, from the eigenvalues of the trial
   * correlation matrix.
   *   nEff  — effective rank (Roy & Vetterli 2007): exp(entropy of lambda / sum lambda)
   *   nPR   — participation ratio (sum lambda)^2 / sum lambda^2 (more conservative)
   *   n90   — components needed to explain 90% of the variance
   * cols: array of Float64Array return series of equal length.
   */
  function effectiveTrials(cols) {
    const N = cols.length;
    if (N <= 1) return { nEff: N, nPR: N, n90: N, avgAbsCorr: 0, eigen: [N] };
    const R = corrMatrix(cols);
    let absSum = 0, frob = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const r = R[i * N + j]; frob += r * r;
      if (j > i) absSum += Math.abs(r);
    }
    const ev = symEigenvalues(R, N).map(v => Math.max(v, 0));
    const tot = ev.reduce((a, b) => a + b, 0);
    let H = 0, cum = 0, n90 = N;
    ev.forEach((v, k) => {
      const p = v / tot;
      if (p > 0) H -= p * Math.log(p);
      cum += p;
      if (cum >= 0.9 && n90 === N) n90 = k + 1;
    });
    return { nEff: Math.exp(H), nPR: (N * N) / frob, n90, avgAbsCorr: absSum / (N * (N - 1) / 2),
      eigen: ev.slice(0, 40).map(v => v / tot) };
  }

  // ----------------------------------------------------------- CSCV / PBO --

  /** Number of k-subsets of n. */
  function binom(n, k) {
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }

  /**
   * Combinatorially Symmetric Cross-Validation [BBLZ17].
   *
   * cols: Float64Array[] — N trial return series of length T.
   * S:    even number of contiguous blocks.
   * Performance statistic: Sharpe ratio.
   *
   * Returns PBO, the logit sample, the (IS SR, OOS SR) pairs of the selected
   * trial in each split, the regression of OOS on IS, and P(OOS SR < 0).
   */
  function cscv(cols, S = 16, opts = {}) {
    const N = cols.length;
    if (N < 2) throw new Error('CSCV needs at least 2 trials.');
    if (S % 2 !== 0 || S < 2) throw new Error('S must be an even number >= 2.');
    const T = cols[0].length;
    const blockLen = Math.floor(T / S);
    if (blockLen < 2) throw new Error('Too few observations for ' + S + ' blocks.');

    // Per-block sufficient statistics: sum, sum of squares; layout [b*N + j].
    const bs = new Float64Array(S * N), bq = new Float64Array(S * N);
    for (let j = 0; j < N; j++) {
      const c = cols[j];
      for (let b = 0; b < S; b++) {
        let s = 0, q = 0;
        const t0 = b * blockLen, t1 = t0 + blockLen;
        for (let t = t0; t < t1; t++) { const v = c[t]; s += v; q += v * v; }
        bs[b * N + j] = s; bq[b * N + j] = q;
      }
    }
    // Totals, so the OOS half is total minus IS half.
    const ts = new Float64Array(N), tq = new Float64Array(N);
    for (let b = 0; b < S; b++) for (let j = 0; j < N; j++) {
      ts[j] += bs[b * N + j]; tq[j] += bq[b * N + j];
    }

    const half = S / 2;
    const nHalf = half * blockLen;
    const sr = (s, q, n) => {
      const m = s / n;
      const v = (q - s * s / n) / (n - 1);
      return v > 0 ? m / Math.sqrt(v) : 0;
    };

    const isS = new Float64Array(N), isQ = new Float64Array(N);
    const oos = new Float64Array(N);
    const logits = [], isBest = [], oosBest = [];
    let onProgress = opts.onProgress || null;
    const total = binom(S, half);
    let done = 0;

    const full = (1 << S);
    for (let mask = 0; mask < full; mask++) {
      // popcount
      let x = mask, c = 0;
      while (x) { x &= x - 1; c++; }
      if (c !== half) continue;
      // Symmetric: each split and its complement both appear — that's intended.
      isS.fill(0); isQ.fill(0);
      for (let b = 0; b < S; b++) {
        if (!(mask & (1 << b))) continue;
        const off = b * N;
        for (let j = 0; j < N; j++) { isS[j] += bs[off + j]; isQ[j] += bq[off + j]; }
      }
      let best = 0, bestSR = -Infinity;
      for (let j = 0; j < N; j++) {
        const v = sr(isS[j], isQ[j], nHalf);
        if (v > bestSR) { bestSR = v; best = j; }
        oos[j] = sr(ts[j] - isS[j], tq[j] - isQ[j], nHalf);
      }
      const o = oos[best];
      let below = 0, ties = 0;
      for (let j = 0; j < N; j++) {
        if (oos[j] < o) below++;
        else if (oos[j] === o) ties++;
      }
      const rank = below + (ties + 1) / 2; // 1 = worst, N = best (mid-rank on ties)
      const w = rank / (N + 1);
      logits.push(Math.log(w / (1 - w)));
      isBest.push(bestSR);
      oosBest.push(o);
      done++;
      if (onProgress && (done & 511) === 0) onProgress(done / total);
    }

    const pbo = logits.filter(l => l <= 0).length / logits.length;
    const pLoss = oosBest.filter(v => v < 0).length / oosBest.length;
    const reg = linreg(isBest, oosBest);
    return { pbo, logits, isBest, oosBest, pLoss, reg, splits: logits.length, S, blockLen };
  }

  /** Ordinary least squares y = a + b x. */
  function linreg(x, y) {
    const n = x.length;
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
    const mx = sx / n, my = sy / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - mx, dy = y[i] - my;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
    }
    const slope = sxx > 0 ? sxy / sxx : 0;
    const intercept = my - slope * mx;
    const r2 = sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
    return { slope, intercept, r2 };
  }

  // ------------------------------------------------------ haircut Sharpe --

  /**
   * Haircut Sharpe ratio [HL15], independent-tests version, for the best of N
   * strategies. sr per period, T observations.
   * Returns adjusted per-period SR and haircut fraction for each method.
   */
  function haircutSharpe(sr, T, N) {
    const t = sr * Math.sqrt(T);
    const p = 2 * (1 - normCdf(Math.abs(t)));
    let cN = 0;
    for (let i = 1; i <= N; i++) cN += 1 / i;
    const methods = {
      single: p,
      bonferroni: Math.min(1, p * N),
      holm: Math.min(1, p * N), // rank-1 Holm equals Bonferroni
      bhy: Math.min(1, p * N * cN), // rank-1 BHY
    };
    const out = { t, p };
    for (const k of Object.keys(methods)) {
      const pa = methods[k];
      const tAdj = pa >= 1 ? 0 : normInv(1 - pa / 2);
      const srAdj = Math.sign(sr) * tAdj / Math.sqrt(T);
      out[k] = { pAdj: pa, sr: srAdj, haircut: sr !== 0 ? 1 - srAdj / sr : 0 };
    }
    return out;
  }

  // ---------------------------------------------------------- utilities ----

  function maxDrawdown(r) {
    let eq = 0, peak = 0, mdd = 0;
    for (let i = 0; i < r.length; i++) {
      eq += Math.log1p(Math.max(r[i], -0.999999));
      if (eq > peak) peak = eq;
      const dd = 1 - Math.exp(eq - peak);
      if (dd > mdd) mdd = dd;
    }
    return mdd;
  }

  function histogram(values, bins, lo, hi) {
    const v = values.filter(Number.isFinite);
    if (lo === undefined || hi === undefined) {
      let a = Infinity, b = -Infinity;
      for (const x of v) { if (x < a) a = x; if (x > b) b = x; }
      if (lo === undefined) lo = a; if (hi === undefined) hi = b;
    }
    if (hi === lo) { hi = lo + 1; }
    const counts = new Array(bins).fill(0);
    const w = (hi - lo) / bins;
    for (const x of v) {
      let i = Math.floor((x - lo) / w);
      if (i < 0) i = 0; if (i >= bins) i = bins - 1;
      counts[i]++;
    }
    return { counts, lo, hi, width: w };
  }


  // ======================================================================
  // v2 additions
  // ======================================================================

  /**
   * Exact expected maximum of N i.i.d. N(0, varSR) draws, for real N >= 1:
   * E[max] = sqrt(V) * integral x * N * phi(x) * Phi(x)^(N-1) dx  (Simpson rule).
   * The BLP14 closed form (expectedMaxSR) is an extreme-value approximation of
   * this integral; it overstates E[max] slightly for small N and can turn
   * negative for N < 2. Both are reported.
   */
  function expectedMaxSRExact(N, varSR) {
    if (!(N > 1)) return 0;
    const lo = -9, hi = 9 + Math.sqrt(2 * Math.log(Math.max(N, 2))), n = 4000;
    const h = (hi - lo) / n;
    let acc = 0;
    for (let i = 0; i <= n; i++) {
      const x = lo + i * h;
      const P = normCdf(x);
      const f = P > 0 ? x * N * normPdf(x) * Math.exp((N - 1) * Math.log(P)) : 0;
      acc += f * (i === 0 || i === n ? 1 : (i % 2 ? 4 : 2));
    }
    return Math.sqrt(Math.max(varSR, 0)) * acc * h / 3;
  }

  /** Deflated Sharpe with the exact expected maximum (used by the platform). */
  function dsrExact(sr, T, skew, kurt, N, varSR) {
    const sr0 = expectedMaxSRExact(N, varSR);
    return { dsr: psr(sr, sr0, T, skew, kurt), sr0 };
  }

  /**
   * Smallest N whose exact expected maximum equals `target` (in units of
   * sqrt(varSR)); used to express a bootstrap null as an implied number of
   * independent trials. Bisection on log N.
   */
  function impliedTrials(targetMax, varSR, nMax = 1e7) {
    const sd = Math.sqrt(varSR);
    if (!(sd > 0) || !(targetMax > 0)) return 1;
    const f = n => expectedMaxSRExact(n, varSR) - targetMax;
    if (f(nMax) < 0) return nMax;
    let a = 0, b = Math.log(nMax);
    for (let i = 0; i < 60; i++) {
      const m = (a + b) / 2;
      if (f(Math.exp(m)) < 0) a = m; else b = m;
    }
    return Math.exp((a + b) / 2);
  }

  /**
   * Lo (2002) annualisation factor for a Sharpe ratio when returns are
   * autocorrelated: eta(q) = q / sqrt(q + 2 * sum_{k=1}^{q-1} (q-k) rho_k).
   * Returns the factor and the autocorrelations used (q capped at 252 lags... uses up to `lags`).
   */
  function loAnnualisation(x, q, lags = 10) {
    const m = moments(x);
    const n = x.length;
    const rho = [];
    for (let k = 1; k <= Math.min(lags, q - 1); k++) {
      let c = 0;
      for (let t = k; t < n; t++) c += (x[t] - m.mean) * (x[t - k] - m.mean);
      rho.push(m.std > 0 ? c / ((n - 1) * m.std * m.std) : 0);
    }
    let s = q;
    rho.forEach((r, i) => { const k = i + 1; s += 2 * (q - k) * r; });
    return { eta: q / Math.sqrt(Math.max(s, 1e-9)), rho };
  }

  // ------------------------------------------------------------ metrics --

  /**
   * Performance metrics of a simple-return series.
   * ppy: periods per year. Sharpe/Sortino annualised by sqrt(ppy) (i.i.d.
   * assumption; see loAnnualisation). CAGR from log growth; Calmar = CAGR/MDD.
   */
  function perfMetrics(r, ppy) {
    const n = r.length;
    let s = 0, q = 0, dq = 0, lg = 0, wins = 0, active = 0;
    let eq = 0, peak = 0, mddLog = 0;
    for (let i = 0; i < n; i++) {
      const v = r[i];
      s += v; q += v * v;
      if (v < 0) dq += v * v;
      if (v !== 0) { active++; if (v > 0) wins++; }
      const l = Math.log1p(Math.max(v, -0.999999));
      lg += l; eq += l;
      if (eq > peak) peak = eq;
      if (peak - eq > mddLog) mddLog = peak - eq;
    }
    const mean = s / n;
    const varS = n > 1 ? Math.max((q - s * s / n) / (n - 1), 0) : 0;
    const sd = Math.sqrt(varS);
    const dd = Math.sqrt(dq / n);
    const sr = sd > 0 ? mean / sd : 0;
    const so = dd > 0 ? mean / dd : (mean > 0 ? Infinity : 0);
    const cagr = Math.expm1(lg / n * ppy);
    const mdd = -Math.expm1(-mddLog);
    const calmar = mdd > 0 ? cagr / mdd : (cagr > 0 ? Infinity : 0);
    return { mean, sd, sr, srAnn: sr * Math.sqrt(ppy), sortino: so, sortinoAnn: so * Math.sqrt(ppy),
      cagr, vol: sd * Math.sqrt(ppy), mdd, calmar, hitRate: active ? wins / active : 0, activeShare: active / n };
  }

  /** Selection metrics the platform supports, keyed by id. */
  const METRICS = {
    sharpe: { name: 'Sharpe ratio', get: m => m.srAnn },
    sortino: { name: 'Sortino ratio', get: m => m.sortinoAnn },
    calmar: { name: 'Calmar ratio', get: m => m.calmar },
    cagr: { name: 'CAGR', get: m => m.cagr },
  };
  const capScore = v => Number.isFinite(v) ? v : (v > 0 ? 1e6 : -1e6);

  /**
   * Sufficient statistics of one contiguous block, composable across blocks
   * (in chronological order) for Sharpe, Sortino, CAGR and drawdown.
   */
  function blockStats(r, t0, t1) {
    let s = 0, q = 0, dq = 0, lg = 0, eq = 0, maxP = 0, minP = 0, mdd = 0, peak = 0;
    for (let t = t0; t < t1; t++) {
      const v = r[t];
      s += v; q += v * v; if (v < 0) dq += v * v;
      const l = Math.log1p(Math.max(v, -0.999999));
      lg += l; eq += l;
      if (eq > maxP) maxP = eq;
      if (eq < minP) minP = eq;
      if (eq > peak) peak = eq;
      if (peak - eq > mdd) mdd = peak - eq;
    }
    return [s, q, dq, lg, maxP, minP, mdd];
  }

  /** Score of the concatenation of blocks (stats arrays) under a metric. */
  function scoreBlocks(list, n, metric, ppy) {
    let s = 0, q = 0, dq = 0, C = 0, P = 0, mdd = 0;
    for (const b of list) {
      s += b[0]; q += b[1]; dq += b[2];
      if (metric === 'calmar' || metric === 'cagr') {
        mdd = Math.max(mdd, b[6], P - (C + b[5]));
        P = Math.max(P, C + b[4]);
        C += b[3];
      }
    }
    const mean = s / n;
    if (metric === 'sharpe') { const v = (q - s * s / n) / (n - 1); return v > 0 ? mean / Math.sqrt(v) : 0; }
    if (metric === 'sortino') { const d = Math.sqrt(dq / n); return d > 0 ? mean / d : capScore(mean > 0 ? Infinity : 0); }
    const cagr = Math.expm1(C / n * ppy);
    if (metric === 'cagr') return cagr;
    const dd = -Math.expm1(-mdd);
    return dd > 0 ? cagr / dd : capScore(cagr > 0 ? Infinity : 0);
  }

  /**
   * CSCV for any supported selection metric (Sharpe has the fast path in cscv).
   * Each half is the chronological concatenation of its blocks.
   */
  function cscvMetric(cols, S, metric, ppy, opts = {}) {
    if (metric === 'sharpe') return cscv(cols, S, opts);
    const N = cols.length, T = cols[0].length, L = Math.floor(T / S), half = S / 2;
    if (L < 2) throw new Error('Too few observations for ' + S + ' blocks.');
    const B = cols.map(c => Array.from({ length: S }, (_, b) => blockStats(c, b * L, (b + 1) * L)));
    const n = half * L, logits = [], isBest = [], oosBest = [], isSR = [], oosSR = [];
    const total = binom(S, half); let done = 0;
    const oos = new Float64Array(N);
    for (let mask = 0; mask < (1 << S); mask++) {
      let x = mask, c = 0; while (x) { x &= x - 1; c++; }
      if (c !== half) continue;
      let best = 0, bestV = -Infinity;
      for (let j = 0; j < N; j++) {
        const inn = [], out = [];
        for (let b = 0; b < S; b++) (mask & (1 << b) ? inn : out).push(B[j][b]);
        const v = scoreBlocks(inn, n, metric, ppy);
        if (v > bestV) { bestV = v; best = j; }
        oos[j] = scoreBlocks(out, n, metric, ppy);
      }
      const o = oos[best];
      let below = 0, ties = 0;
      for (let j = 0; j < N; j++) { if (oos[j] < o) below++; else if (oos[j] === o) ties++; }
      const w = (below + (ties + 1) / 2) / (N + 1);
      logits.push(Math.log(w / (1 - w)));
      isBest.push(bestV); oosBest.push(o);
      const inn = [], out = [];
      for (let b = 0; b < S; b++) (mask & (1 << b) ? inn : out).push(B[best][b]);
      isSR.push(scoreBlocks(inn, n, 'sharpe', ppy)); oosSR.push(scoreBlocks(out, n, 'sharpe', ppy));
      done++;
      if (opts.onProgress && (done & 255) === 0) opts.onProgress(done / total);
    }
    const pbo = logits.filter(l => l <= 0).length / logits.length;
    const pLoss = oosSR.filter(v => v < 0).length / oosSR.length;
    return { pbo, logits, isBest: isSR, oosBest: oosSR, pLoss, reg: linreg(isSR, oosSR), splits: logits.length, S, blockLen: L, metric };
  }

  // ---------------------------------------------------- linear algebra ----

  /**
   * Eigenvalues of a real symmetric matrix (row-major, n x n): Householder
   * tridiagonalisation followed by the implicit QL algorithm (Numerical
   * Recipes tred2/tqli, eigenvalues only). O(n^3), far faster than Jacobi.
   */
  function symEigenvaluesQL(Ain, n) {
    const a = Float64Array.from(Ain), d = new Float64Array(n), e = new Float64Array(n);
    const A = (i, j) => a[i * n + j];
    for (let i = n - 1; i > 0; i--) {
      const l = i - 1;
      let h = 0, scale = 0;
      if (l > 0) {
        for (let k = 0; k <= l; k++) scale += Math.abs(A(i, k));
        if (scale === 0) e[i] = A(i, l);
        else {
          for (let k = 0; k <= l; k++) { a[i * n + k] /= scale; h += A(i, k) * A(i, k); }
          let f = A(i, l);
          let g = f >= 0 ? -Math.sqrt(h) : Math.sqrt(h);
          e[i] = scale * g; h -= f * g; a[i * n + l] = f - g; f = 0;
          for (let j = 0; j <= l; j++) {
            g = 0;
            for (let k = 0; k <= j; k++) g += A(j, k) * A(i, k);
            for (let k = j + 1; k <= l; k++) g += A(k, j) * A(i, k);
            e[j] = g / h;
            f += e[j] * A(i, j);
          }
          const hh = f / (h + h);
          for (let j = 0; j <= l; j++) {
            f = A(i, j); g = e[j] - hh * f; e[j] = g;
            for (let k = 0; k <= j; k++) a[j * n + k] -= (f * e[k] + g * A(i, k));
          }
        }
      } else e[i] = A(i, l);
      d[i] = h;
    }
    for (let i = 0; i < n; i++) d[i] = A(i, i);
    // tqli
    for (let i = 1; i < n; i++) e[i - 1] = e[i];
    if (n) e[n - 1] = 0;
    for (let l = 0; l < n; l++) {
      let iter = 0, m;
      do {
        for (m = l; m < n - 1; m++) {
          const dd = Math.abs(d[m]) + Math.abs(d[m + 1]);
          if (Math.abs(e[m]) <= 1e-15 * dd) break;
        }
        if (m !== l) {
          if (iter++ === 200) throw new Error('Eigenvalue iteration did not converge.');
          let g = (d[l + 1] - d[l]) / (2 * e[l]);
          let r = Math.hypot(g, 1);
          g = d[m] - d[l] + e[l] / (g + (g >= 0 ? Math.abs(r) : -Math.abs(r)));
          let s = 1, c = 1, p = 0, i;
          let early = false;
          for (i = m - 1; i >= l; i--) {
            let f = s * e[i]; const b = c * e[i];
            r = Math.hypot(f, g); e[i + 1] = r;
            if (r === 0) { d[i + 1] -= p; e[m] = 0; early = true; break; }
            s = f / r; c = g / r; g = d[i + 1] - p;
            r = (d[i] - g) * s + 2 * c * b;
            p = s * r; d[i + 1] = g + p; g = c * r - b;
          }
          if (early) continue;
          d[l] -= p; e[l] = g; e[m] = 0;
        }
      } while (m !== l);
    }
    return Array.from(d).sort((x, y) => y - x);
  }

  // ------------------------------------------- effective number of trials --

  /**
   * Agglomerative average-linkage clustering on correlation; merges while the
   * average between-cluster correlation exceeds `threshold`. Returns the number
   * of clusters (an estimate of distinct bets).
   */
  function clusterCount(R, n, threshold = 0.5) {
    const sim = Float64Array.from(R);
    const size = new Float64Array(n).fill(1);
    const alive = new Uint8Array(n).fill(1);
    let k = n;
    while (k > 1) {
      let bi = -1, bj = -1, bv = -Infinity;
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        for (let j = i + 1; j < n; j++) {
          if (!alive[j]) continue;
          const v = sim[i * n + j];
          if (v > bv) { bv = v; bi = i; bj = j; }
        }
      }
      if (bv <= threshold) break;
      const ni = size[bi], nj = size[bj];
      for (let t = 0; t < n; t++) {
        if (!alive[t] || t === bi || t === bj) continue;
        const v = (ni * sim[bi * n + t] + nj * sim[bj * n + t]) / (ni + nj);
        sim[bi * n + t] = sim[t * n + bi] = v;
      }
      size[bi] = ni + nj; alive[bj] = 0; k--;
    }
    return k;
  }

  /**
   * Effective-number-of-trials estimators (v2). Variants with zero variance
   * (never trade) are excluded from the correlation analysis and counted
   * separately. For N > maxN a deterministic, evenly spaced subsample is used
   * and the estimates are scaled by N / n_sub (flagged as `subsampled`).
   *
   * Returned estimators (all on the non-degenerate variants):
   *   pr       participation ratio (sum l)^2 / sum l^2           — aggressive
   *   erank    effective rank exp(entropy)                      — central
   *   n90      components explaining 90% of variance
   *   clusters average-linkage clusters at correlation 0.5
   *   aggressive = min(pr, erank); conservative = max(n90, clusters, erank); raw = N
   */
  function effectiveTrialsV2(cols, opts = {}) {
    const maxN = opts.maxN || 500;
    const N = cols.length;
    const live = [];
    for (let j = 0; j < N; j++) { const m = moments(cols[j]); if (m.std > 0) live.push(j); }
    const degenerate = N - live.length;
    let idx = live, subsampled = false;
    if (live.length > maxN) {
      subsampled = true;
      idx = Array.from({ length: maxN }, (_, i) => live[Math.floor(i * live.length / maxN)]);
    }
    const n = idx.length;
    if (n <= 1) return { N, live: live.length, degenerate, pr: Math.max(n, 1), erank: Math.max(n, 1), n90: Math.max(n, 1), clusters: Math.max(n, 1),
      aggressive: Math.max(n, 1), central: Math.max(n, 1), conservative: Math.max(n, 1), avgAbsCorr: 0, eigen: [1], subsampled, scale: 1 };
    const R = corrMatrix(idx.map(j => cols[j]));
    let absSum = 0, frob = 0, maxOff = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const r = R[i * n + j]; frob += r * r;
      if (j > i) { absSum += Math.abs(r); if (r > maxOff) maxOff = r; }
    }
    const ev = symEigenvaluesQL(R, n).map(v => Math.max(v, 0));
    const tot = ev.reduce((a, b) => a + b, 0);
    let H = 0, cum = 0, n90 = n;
    ev.forEach((v, k) => { const p = v / tot; if (p > 0) H -= p * Math.log(p); cum += p; if (cum >= 0.9 && n90 === n) n90 = k + 1; });
    const clusters = clusterCount(R, n, opts.clusterThreshold ?? 0.5);
    const scale = subsampled ? live.length / n : 1;
    const est = { pr: n * n / frob, erank: Math.exp(H), n90, clusters };
    for (const k of Object.keys(est)) est[k] = Math.min(live.length, est[k] * scale);
    return { N, live: live.length, degenerate, ...est,
      aggressive: Math.max(1, Math.min(est.pr, est.erank)), central: Math.max(1, est.erank), conservative: Math.max(1, est.n90, est.clusters, est.erank),
      avgAbsCorr: absSum / (n * (n - 1) / 2), maxCorr: maxOff, eigen: ev.slice(0, 40).map(v => v / tot), subsampled, scale, nUsed: n };
  }

  // ------------------------------------------------------------ hashing --

  /** SHA-256 of a UTF-8 string, hex. Deterministic in browser, worker and Node. */
  function sha256(str) {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str) : Buffer.from(str, 'utf8');
    const l = bytes.length, withPad = ((l + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(withPad); m.set(bytes); m[l] = 0x80;
    const bits = l * 8;
    const dv = new DataView(m.buffer);
    dv.setUint32(withPad - 4, bits >>> 0); dv.setUint32(withPad - 8, Math.floor(bits / 4294967296));
    let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < withPad; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rot(e, 6) ^ rot(e, 11) ^ rot(e, 25);
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const S0 = rot(a, 2) ^ rot(a, 13) ^ rot(a, 22);
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H = [a, b, c, d, e, f, g, h].map((v, i) => (H[i] + v) >>> 0);
    }
    return H.map(v => v.toString(16).padStart(8, '0')).join('');
  }

  // ----------------------------------------------------------- bootstrap --

  /** Seeded PRNG (mulberry32) — duplicated from engine so stats.js stays standalone. */
  function prng(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Politis-Romano stationary bootstrap: one resample of indices 0..T-1 as a
   * list of circular segments [start, length]; lengths ~ Geometric(1/meanBlock).
   */
  function stationarySegments(T, meanBlock, rand) {
    const segs = [];
    let left = T;
    const p = 1 / Math.max(meanBlock, 1);
    while (left > 0) {
      const start = Math.floor(rand() * T);
      let len = 1 + Math.floor(Math.log(1 - rand()) / Math.log(1 - p || 1e-12));
      if (!Number.isFinite(len) || len < 1) len = 1;
      if (len > left) len = left;
      segs.push(start, len);
      left -= len;
    }
    return segs;
  }

  /**
   * Bootstrap engine on a T x N matrix of returns (columns = variants).
   * For each of B stationary-bootstrap resamples computes, per variant, the
   * resampled mean and Sharpe, using circular prefix sums (cost per resample
   * ~ (#segments) x N, not T x N).
   * Returns Float64Arrays meanStar[b*N+j], srStar[b*N+j] and the index segments.
   */
  function bootstrapMoments(cols, B, meanBlock, seed, onProgress) {
    const N = cols.length, T = cols[0].length;
    const P = new Float64Array((T + 1) * N), Q = new Float64Array((T + 1) * N);
    for (let j = 0; j < N; j++) {
      const c = cols[j];
      let s = 0, q = 0;
      for (let t = 0; t < T; t++) { s += c[t]; q += c[t] * c[t]; P[(t + 1) * N + j] = s; Q[(t + 1) * N + j] = q; }
    }
    const rand = prng(seed);
    const meanStar = new Float64Array(B * N), srStar = new Float64Array(B * N);
    const S = new Float64Array(N), SQ = new Float64Array(N);
    for (let b = 0; b < B; b++) {
      const segs = stationarySegments(T, meanBlock, rand);
      S.fill(0); SQ.fill(0);
      for (let k = 0; k < segs.length; k += 2) {
        const s0 = segs[k], L = segs[k + 1], e = s0 + L;
        if (e <= T) {
          const o1 = e * N, o0 = s0 * N;
          for (let j = 0; j < N; j++) { S[j] += P[o1 + j] - P[o0 + j]; SQ[j] += Q[o1 + j] - Q[o0 + j]; }
        } else {
          const oT = T * N, o0 = s0 * N, oe = (e - T) * N;
          for (let j = 0; j < N; j++) { S[j] += P[oT + j] - P[o0 + j] + P[oe + j]; SQ[j] += Q[oT + j] - Q[o0 + j] + Q[oe + j]; }
        }
      }
      for (let j = 0; j < N; j++) {
        const m = S[j] / T, v = (SQ[j] - S[j] * S[j] / T) / (T - 1);
        meanStar[b * N + j] = m;
        srStar[b * N + j] = v > 0 ? m / Math.sqrt(v) : 0;
      }
      if (onProgress && (b & 31) === 0) onProgress(b / B);
    }
    return { meanStar, srStar, B, N, T };
  }

  /**
   * White's (2000) Reality Check and Hansen's (2005) Superior Predictive
   * Ability test of H0: no variant has positive expected excess return over
   * the benchmark (here: zero, i.e. cash; pass excess returns otherwise).
   * Uses a shared stationary bootstrap (`boot` from bootstrapMoments).
   * Returns statistics and p-values (RC; SPA lower / consistent / upper).
   */
  function realityCheckSPA(cols, boot) {
    const N = cols.length, T = cols[0].length, B = boot.B, rt = Math.sqrt(T);
    const dbar = cols.map(c => { let s = 0; for (let t = 0; t < T; t++) s += c[t]; return s / T; });
    // omega_k: bootstrap s.d. of sqrt(T) * mean
    const omega = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      let acc = 0;
      for (let b = 0; b < B; b++) { const z = rt * (boot.meanStar[b * N + j] - dbar[j]); acc += z * z; }
      omega[j] = Math.sqrt(acc / B) || 1e-12;
    }
    let V = -Infinity, Tspa = 0, argmax = 0;
    for (let j = 0; j < N; j++) {
      if (rt * dbar[j] > V) { V = rt * dbar[j]; argmax = j; }
      Tspa = Math.max(Tspa, rt * dbar[j] / omega[j]);
    }
    const thr = Math.sqrt(2 * Math.log(Math.log(T)));
    const gl = dbar.map(d => Math.max(d, 0));
    const gc = dbar.map((d, j) => (rt * d / omega[j] >= -thr ? d : 0));
    const gu = dbar;
    let cRC = 0, cL = 0, cC = 0, cU = 0;
    const rcDist = new Float64Array(B), spaDist = new Float64Array(B);
    for (let b = 0; b < B; b++) {
      let vr = -Infinity, tl = 0, tc = 0, tu = 0;
      for (let j = 0; j < N; j++) {
        const ms = boot.meanStar[b * N + j];
        const zr = rt * (ms - dbar[j]);
        if (zr > vr) vr = zr;
        // Hansen (2005): Zbar*_k = dbar*_k - g(dbar_k); g_u recentres every
        // model (RC-like, conservative), g_l only those with dbar > 0 (liberal),
        // g_c all but the clearly inferior ones (consistent).
        const zl = rt * (ms - gl[j]) / omega[j];
        const zc = rt * (ms - gc[j]) / omega[j];
        const zu = rt * (ms - gu[j]) / omega[j];
        if (zl > tl) tl = zl; if (zc > tc) tc = zc; if (zu > tu) tu = zu;
      }
      rcDist[b] = vr; spaDist[b] = tc;
      if (vr >= V) cRC++;
      if (tl >= Tspa) cL++; if (tc >= Tspa) cC++; if (tu >= Tspa) cU++;
    }
    return { rc: { stat: V, p: cRC / B, best: argmax }, spa: { stat: Tspa, pLower: cL / B, pConsistent: cC / B, pUpper: cU / B },
      rcDist, spaDist, omega, threshold: thr };
  }

  /**
   * Correlation-aware haircut of the winner's Sharpe ratio (single-step
   * max-statistic bootstrap, Romano-Wolf style; the resampling analogue of the
   * Harvey-Liu multiple-testing haircut). Null: every variant's Sharpe is
   * recentred to zero. p_adj = P*(max_k (SR*_k - SR_k) >= SR_win).
   * Haircut Sharpe: the single-test Sharpe with the same one-sided p-value.
   */
  function bootstrapHaircut(cols, boot, srHat, winner) {
    const N = cols.length, B = boot.B, T = boot.T;
    const dist = new Float64Array(B);
    let c = 0;
    for (let b = 0; b < B; b++) {
      let m = -Infinity;
      for (let j = 0; j < N; j++) { const z = boot.srStar[b * N + j] - srHat[j]; if (z > m) m = z; }
      dist[b] = m;
      if (m >= srHat[winner]) c++;
    }
    const pAdj = (c + 1) / (B + 1);
    const pSingle = 1 - normCdf(srHat[winner] * Math.sqrt(T));
    const srAdj = pAdj >= 0.5 ? 0 : normInv(1 - pAdj) / Math.sqrt(T);
    let mean = 0; for (const v of dist) mean += v; mean /= B;
    return { pAdj, pSingle, srAdj, haircut: srHat[winner] > 0 ? 1 - srAdj / srHat[winner] : 1, maxDist: dist, nullMeanMax: mean };
  }


  // ------------------------------------------------- v4: purged CSCV ----

  /**
   * CSCV / PBO with purging and an embargo (López de Prado 2018, ch. 7,
   * applied to Bailey et al.'s CSCV). The sample is cut into S contiguous
   * blocks; every split into S/2 in-sample and S/2 out-of-sample blocks is
   * evaluated. Only the IN-SAMPLE (selection) side is trimmed:
   *   - purge:   the last `purge` observations of an in-sample block that is
   *              immediately followed by an out-of-sample block, and the first
   *              `purge` observations of one immediately preceded by it, are
   *              removed (serially dependent or overlapping information);
   *   - embargo: a further `embargo` observations are removed from the start
   *              of an in-sample block that immediately follows an
   *              out-of-sample block (information leaking forward from the test).
   * The out-of-sample side is never trimmed, so out-of-sample scores are
   * identical across variants of the method. With purge = embargo = 0 this is
   * exactly cscvMetric (tested).
   */
  function cscvPurged(cols, S, metric, ppy, opts = {}) {
    const purge = Math.max(0, opts.purge | 0), embargo = Math.max(0, opts.embargo | 0);
    const N = cols.length, T = cols[0].length, L = Math.floor(T / S), half = S / 2;
    if (N < 2) throw new Error('CSCV needs at least 2 trials.');
    if (S % 2 !== 0 || S < 2) throw new Error('S must be an even number >= 2.');
    if (L < 2) throw new Error('Too few observations for ' + S + ' blocks.');
    const head = purge + embargo, tail = purge;
    if (head + tail >= L) throw new Error(`Purge (${purge}) and embargo (${embargo}) leave nothing of a ${L}-period block.`);
    // Per block and variant: stats of [full, trimmed head, trimmed tail, both].
    const V = cols.map(c => Array.from({ length: S }, (_, b) => {
      const a = b * L, e = (b + 1) * L;
      return [blockStats(c, a, e), blockStats(c, a + head, e), blockStats(c, a, e - tail), blockStats(c, a + head, e - tail)];
    }));
    const lens = [L, L - head, L - tail, L - head - tail];
    const logits = [], isBest = [], oosBest = [];
    const oos = new Float64Array(N);
    const total = binom(S, half); let done = 0, trimmed = 0;
    for (let mask = 0; mask < (1 << S); mask++) {
      let x = mask, c = 0; while (x) { x &= x - 1; c++; }
      if (c !== half) continue;
      const kind = new Int8Array(S); let nIn = 0;
      for (let b = 0; b < S; b++) {
        if (!(mask & (1 << b))) continue;
        const prevOut = b > 0 && !(mask & (1 << (b - 1))), nextOut = b < S - 1 && !(mask & (1 << (b + 1)));
        kind[b] = (prevOut ? 1 : 0) + (nextOut ? 2 : 0);
        nIn += lens[kind[b]];
      }
      trimmed += half * L - nIn;
      const nOut = half * L;
      let best = 0, bestV = -Infinity;
      for (let j = 0; j < N; j++) {
        const inn = [], out = [];
        for (let b = 0; b < S; b++) (mask & (1 << b) ? inn.push(V[j][b][kind[b]]) : out.push(V[j][b][0]));
        const v = scoreBlocks(inn, nIn, metric, ppy);
        if (v > bestV) { bestV = v; best = j; }
        oos[j] = scoreBlocks(out, nOut, metric, ppy);
      }
      const o = oos[best];
      let below = 0, ties = 0;
      for (let j = 0; j < N; j++) { if (oos[j] < o) below++; else if (oos[j] === o) ties++; }
      const w = (below + (ties + 1) / 2) / (N + 1);
      logits.push(Math.log(w / (1 - w)));
      isBest.push(bestV); oosBest.push(o);
      done++;
      if (opts.onProgress && (done & 255) === 0) opts.onProgress(done / total);
    }
    const pbo = logits.filter(l => l <= 0).length / logits.length;
    return { pbo, logits, isBest, oosBest, splits: logits.length, S, blockLen: L, metric, purge, embargo,
      meanTrimmed: trimmed / logits.length, trimmedShare: trimmed / logits.length / (half * L) };
  }

  /**
   * PBO under the four CSCV designs. Default purge = max(1, round(T^(1/3)))
   * (the stationary-bootstrap block length: the horizon over which returns are
   * treated as dependent) and embargo = max(1, round(1% of T)), López de
   * Prado's rule of thumb. Returns each PBO and whether the conclusion
   * (PBO >= threshold) differs between designs.
   */
  /**
   * The observation ranges one CSCV split actually uses (v4.1, for audit and tests). For a split given by
   * `mask` (bit b set = block b in sample) returns the in-sample and out-of-sample [start, end) ranges after
   * purging and embargo, exactly as cscvPurged trims them. Used to prove that no in-sample observation lies
   * within `purge` of an out-of-sample block, and none within `purge + embargo` after one.
   */
  function cscvLayout(T, S, mask, purge = 0, embargo = 0) {
    const L = Math.floor(T / S), head = purge + embargo, tail = purge, IS = [], OOS = [];
    for (let b = 0; b < S; b++) {
      const a = b * L, e = (b + 1) * L;
      if (!(mask & (1 << b))) { OOS.push([a, e]); continue; }
      const prevOut = b > 0 && !(mask & (1 << (b - 1))), nextOut = b < S - 1 && !(mask & (1 << (b + 1)));
      IS.push([a + (prevOut ? head : 0), e - (nextOut ? tail : 0)]);
    }
    return { IS, OOS, blockLen: L };
  }

  function pboComparison(cols, S, metric, ppy, opts = {}) {
    const T = cols[0].length;
    const purge = opts.purge ?? Math.max(1, Math.round(Math.pow(T, 1 / 3)));
    const embargo = opts.embargo ?? Math.max(1, Math.round(0.01 * T));
    const thr = opts.threshold ?? 0.5;
    const designs = [
      { key: 'standard', label: 'Standard CSCV', purge: 0, embargo: 0 },
      { key: 'purged', label: 'Purged', purge, embargo: 0 },
      { key: 'embargoed', label: 'Embargoed', purge: 0, embargo },
      { key: 'both', label: 'Purged + embargoed', purge, embargo },
    ].map(d => {
      const r = cscvPurged(cols, S, metric, ppy, d);
      return { ...d, pbo: r.pbo, splits: r.splits, trimmedShare: r.trimmedShare, logits: r.logits, overfit: r.pbo >= thr };
    });
    const conclusions = new Set(designs.map(d => d.overfit));
    const range = [Math.min(...designs.map(d => d.pbo)), Math.max(...designs.map(d => d.pbo))];
    return { designs, purge, embargo, S, blockLen: Math.floor(T / S), threshold: thr, disagree: conclusions.size > 1, range };
  }

  // --------------------------------------- v4: step-down bootstrap ----

  /**
   * Romano–Wolf step-down max-statistic test on bootstrap Sharpe ratios
   * (Romano & Wolf 2005, StepM), using the same centred stationary-bootstrap
   * draws as the single-step haircut. Hypotheses are ordered by observed
   * Sharpe; the adjusted p-value of the k-th largest uses the maximum of the
   * centred bootstrap statistics over the k-th and all smaller hypotheses, made
   * monotone. Controls the family-wise error rate and is uniformly more
   * powerful than the single-step test; for the top-ranked variant the two
   * coincide. Returns adjusted p-values (in original order) and how many
   * variants are significant at `alpha`.
   */
  function stepdownBootstrap(boot, srHat, alpha = 0.05) {
    const N = srHat.length, B = boot.B;
    const order = Array.from({ length: N }, (_, j) => j).sort((a, b) => srHat[b] - srHat[a]);
    // suffix maxima over the ordered set, per bootstrap draw
    const cnt = new Float64Array(N);
    const suf = new Float64Array(N);
    for (let b = 0; b < B; b++) {
      let m = -Infinity;
      for (let r = N - 1; r >= 0; r--) {
        const j = order[r];
        const z = boot.srStar[b * N + j] - srHat[j];
        if (z > m) m = z;
        suf[r] = m;
      }
      for (let r = 0; r < N; r++) if (suf[r] >= srHat[order[r]]) cnt[r]++;
    }
    const pAdj = new Float64Array(N);
    let run = 0;
    for (let r = 0; r < N; r++) {
      run = Math.max(run, (cnt[r] + 1) / (B + 1));
      pAdj[order[r]] = run;
    }
    let nSig = 0; for (let j = 0; j < N; j++) if (pAdj[j] <= alpha) nSig++;
    return { pAdj, nSignificant: nSig, alpha, order };
  }

  /**
   * Do the multiple-testing methods agree? Each method gives a binary
   * decision at 5% for the selected winner. "Material" disagreement: at least
   * one says significant and at least one says not, where the methods are the
   * deflated Sharpe (central), White's Reality Check, Hansen's SPA and the
   * step-down bootstrap. BHY and Bonferroni (which assume independent tests)
   * are shown but not used here.
   */
  function methodsAgreement(m, level = 0.05) {
    const rows = [
      { key: 'dsr', label: 'Deflated Sharpe (central N)', value: m.dsr, sig: m.dsr >= 1 - level, show: 'prob' },
      { key: 'rc', label: "White's Reality Check", value: m.rcP, sig: m.rcP <= level, show: 'p' },
      { key: 'spa', label: 'Hansen SPA (consistent)', value: m.spaP, sig: m.spaP <= level, show: 'p' },
      { key: 'stepm', label: 'Step-down bootstrap (Romano–Wolf)', value: m.stepP, sig: m.stepP <= level, show: 'p' },
    ];
    const k = rows.filter(r => r.sig).length;
    return { rows, significant: k, total: rows.length, disagree: k > 0 && k < rows.length, unanimous: k === 0 || k === rows.length,
      state: k === rows.length ? 'all significant' : k === 0 ? 'none significant' : 'methods disagree' };
  }

  /** Empirical quantile of a numeric array (linear interpolation). */
  function quantile(arr, p) {
    const a = Array.from(arr).filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const h = (a.length - 1) * p, i = Math.floor(h);
    return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (h - i);
  }

  /** min / max without spreading (safe for large arrays). */
  function extent(arr) {
    let lo = Infinity, hi = -Infinity;
    for (const v of arr) { if (!Number.isFinite(v)) continue; if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo, hi];
  }

  return {
    EULER_GAMMA, erfc, normCdf, normPdf, normInv, moments, sharpe, srSeFactor,
    psr, minTRL, expectedMaxSR, dsr, corrMatrix, symEigenvalues, effectiveTrials, binom, cscv, linreg,
    haircutSharpe, maxDrawdown, histogram,
    expectedMaxSRExact, dsrExact, impliedTrials, loAnnualisation, perfMetrics, METRICS, blockStats, scoreBlocks,
    cscvMetric, symEigenvaluesQL, clusterCount, effectiveTrialsV2, sha256, prng, stationarySegments,
    bootstrapMoments, realityCheckSPA, bootstrapHaircut, quantile, extent,
    cscvPurged, cscvLayout, pboComparison, stepdownBootstrap, methodsAgreement,
  };
});
