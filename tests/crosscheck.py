"""Independent cross-check of the JavaScript statistics against NumPy/SciPy reimplementations.

Run: python3 tests/crosscheck.py      (needs node, numpy, scipy)

Every quantity is recomputed here from first principles, without calling the JavaScript code,
and compared with what the JavaScript returns for the same inputs. For the bootstrap tests the
JavaScript resampling indices are exported so both sides use identical resamples; the test then
verifies the Reality Check / SPA / haircut formulas, not the random numbers.
"""
import json, os, subprocess
from itertools import combinations
import numpy as np
from scipy import stats, integrate

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rng = np.random.default_rng(0)
T, N = 600, 12
X = rng.standard_t(5, size=(T, N)) * 0.01 + rng.normal(0, 0.0005, N)
X[:, 3] = np.where(rng.random(T) < 0.03, -0.05, 0.002) + 0.004 * rng.standard_normal(T)  # a skewed variant


def psr(sr, sr0, T, g3, g4):
    return stats.norm.cdf((sr - sr0) * np.sqrt(T - 1) / np.sqrt(1 - g3 * sr + (g4 - 1) / 4 * sr ** 2))


def emax_paper(N, V):
    g = np.euler_gamma
    return np.sqrt(V) * ((1 - g) * stats.norm.ppf(1 - 1 / N) + g * stats.norm.ppf(1 - 1 / (N * np.e)))


def emax_exact(N, V):
    f = lambda x: x * N * stats.norm.pdf(x) * stats.norm.cdf(x) ** (N - 1)
    return np.sqrt(V) * integrate.quad(f, -12, 12, limit=200)[0]


def perf(r, ppy=252):
    r = np.asarray(r); n = len(r)
    mean, sd = r.mean(), r.std(ddof=1)
    dd = np.sqrt(np.mean(np.minimum(r, 0) ** 2))
    eq = np.cumsum(np.log1p(np.maximum(r, -0.999999)))
    mdd = -np.expm1(-np.max(np.maximum.accumulate(np.concatenate([[0], eq]))[1:] - eq))
    cagr = np.expm1(eq[-1] / n * ppy)
    return dict(sr=mean / sd, sortino=mean / dd, cagr=cagr, mdd=mdd, calmar=cagr / mdd)


def pbo(X, S, metric):
    T, N = X.shape; L = T // S
    blocks = [X[b * L:(b + 1) * L] for b in range(S)]
    lam = []
    for c in combinations(range(S), S // 2):
        IS = np.vstack([blocks[i] for i in c]); OOS = np.vstack([blocks[i] for i in range(S) if i not in c])
        s_is = np.array([perf(IS[:, j])[metric] for j in range(N)])
        s_oos = np.array([perf(OOS[:, j])[metric] for j in range(N)])
        n = np.argmax(s_is); w = stats.rankdata(s_oos)[n] / (N + 1)
        lam.append(np.log(w / (1 - w)))
    return float(np.mean(np.array(lam) <= 0))


def spa_rc(X, idx):
    """Reality Check and Hansen SPA (consistent) from explicit bootstrap index arrays."""
    T, N = X.shape; rt = np.sqrt(T)
    d = X.mean(0)
    means = np.array([X[i].mean(0) for i in idx])            # B x N
    omega = np.sqrt(np.mean((rt * (means - d)) ** 2, 0))
    V = np.max(rt * d); Tspa = max(np.max(rt * d / omega), 0)
    thr = np.sqrt(2 * np.log(np.log(T)))
    gc = np.where(rt * d / omega >= -thr, d, 0.0)
    rc = np.mean(np.max(rt * (means - d), 1) >= V)
    spa = np.mean(np.maximum(np.max(rt * (means - gc) / omega, 1), 0) >= Tspa)
    sr = d / X.std(0, ddof=1)
    sr_star = np.array([X[i].mean(0) / X[i].std(0, ddof=1) for i in idx])
    best = int(np.argmax(sr))
    p_adj = (np.sum(np.max(sr_star - sr, 1) >= sr[best]) + 1) / (len(idx) + 1)
    return float(rc), float(spa), float(p_adj)


sr = X.mean(0) / X.std(0, ddof=1); b = int(np.argmax(sr)); x = X[:, b]
g3 = stats.skew(x); g4 = stats.kurtosis(x, fisher=False)
V = sr.var(ddof=1)
C = np.corrcoef(X.T); ev = np.clip(np.linalg.eigvalsh(C), 0, None); p = ev / ev.sum(); p = p[p > 0]
pm = perf(X[:, 3])

js_src = """
const S = require(%s);
const X = %s; const T = X.length, N = X[0].length;
const cols = [...Array(N)].map((_, j) => Float64Array.from(X.map(r => r[j])));
const sr = cols.map(c => S.sharpe(c)); let b = 0; sr.forEach((v, i) => { if (v > sr[b]) b = i; });
const m = S.moments(cols[b]); const mu = sr.reduce((a, c) => a + c, 0) / N; const V = sr.reduce((a, c) => a + (c - mu) ** 2, 0) / (N - 1);
const boot = S.bootstrapMoments(cols, 200, 6, 4242);
const rand = S.prng(4242); const idx = [];
for (let k = 0; k < 200; k++) { const segs = S.stationarySegments(T, 6, rand); const ii = []; for (let q = 0; q < segs.length; q += 2) for (let l = 0; l < segs[q + 1]; l++) ii.push((segs[q] + l) %% T); idx.push(ii); }
const t = S.realityCheckSPA(cols, boot); const h = S.bootstrapHaircut(cols, boot, sr, b);
const pm = S.perfMetrics(cols[3], 252);
const C = S.corrMatrix(cols); const ev = S.symEigenvaluesQL(C, N);
console.log(JSON.stringify({ psr0: S.psr(sr[b], 0, T, m.skew, m.kurt), skew: m.skew, kurt: m.kurt,
  emaxPaper: S.expectedMaxSR(N, V), emaxExact: S.expectedMaxSRExact(N, V), emaxExact7_3: S.expectedMaxSRExact(7.3, V),
  dsr: S.dsr(sr[b], T, m.skew, m.kurt, N, V).dsr, dsrExact: S.dsrExact(sr[b], T, m.skew, m.kurt, N, V).dsr,
  nEff: S.effectiveTrials(cols).nEff, eig: ev, pboSharpe: S.cscv(cols, 8).pbo, pboSortino: S.cscvMetric(cols, 8, 'sortino', 252).pbo,
  pboCalmar: S.cscvMetric(cols, 6, 'calmar', 252).pbo, rc: t.rc.p, spa: t.spa.pConsistent, hc: h.pAdj,
  sortino: pm.sortino, cagr: pm.cagr, mdd: pm.mdd, calmar: pm.calmar, minTRL: S.minTRL(sr[b], 0, m.skew, m.kurt, 0.05), idx }));
""" % (json.dumps(os.path.join(HERE, 'stats.js')), json.dumps(X.tolist()))
js = json.loads(subprocess.run(['node', '-'], input=js_src, capture_output=True, text=True, check=True).stdout)
idx = [np.array(i) for i in js['idx']]
rc, spa, hc = spa_rc(X, idx)
zq = stats.norm.ppf(0.95)
py = {
    'psr0': psr(sr[b], 0, T, g3, g4), 'skew': g3, 'kurt': g4,
    'emaxPaper': emax_paper(N, V), 'emaxExact': emax_exact(N, V), 'emaxExact7_3': emax_exact(7.3, V),
    'dsr': psr(sr[b], emax_paper(N, V), T, g3, g4), 'dsrExact': psr(sr[b], emax_exact(N, V), T, g3, g4),
    'nEff': float(np.exp(-(p * np.log(p)).sum())),
    'pboSharpe': pbo(X, 8, 'sr'), 'pboSortino': pbo(X, 8, 'sortino'), 'pboCalmar': pbo(X, 6, 'calmar'),
    'rc': rc, 'spa': spa, 'hc': hc,
    'sortino': pm['sortino'], 'cagr': pm['cagr'], 'mdd': pm['mdd'], 'calmar': pm['calmar'],
    'minTRL': 1 + (1 - g3 * sr[b] + (g4 - 1) / 4 * sr[b] ** 2) * (zq / sr[b]) ** 2,
}
tol = {'emaxExact': 1e-7, 'emaxExact7_3': 1e-7, 'dsrExact': 1e-6}
ok = True
for k in py:
    d = abs(py[k] - js[k]); t = tol.get(k, 1e-9) * max(1, abs(py[k])); good = d <= t
    ok &= good
    print(f"{k:13s} numpy/scipy={py[k]: .12f} js={js[k]: .12f} diff={d:.1e} {'OK' if good else 'MISMATCH'}")
evd = np.max(np.abs(np.sort(np.linalg.eigvalsh(C))[::-1] - np.array(js['eig'])))
print(f"{'eigenvalues':13s} max |numpy - js| = {evd:.1e} {'OK' if evd < 1e-10 else 'MISMATCH'}"); ok &= evd < 1e-10

# ------------------------------------------------------------------ v3 additions
import pandas as pd
import statsmodels.api as sm
from statsmodels.stats.proportion import proportion_confint
rng2 = np.random.default_rng(7)
n = 1500
mk = 0.01 * rng2.standard_normal(n)
y = 0.0006 + 1.3 * mk + 0.006 * rng2.standard_normal(n) + 0.002 * np.convolve(rng2.standard_normal(n), np.ones(3) / 3, 'same')
grid = rng2.standard_normal((7, 9)).cumsum(0).cumsum(1) * 0.1
wi, wj = 4, 3
js2_src = """
const RS = require(%s);
const y = %s, x = %s, G = %s;
const cells = []; G.forEach((row, j) => row.forEach((v, i) => cells.push({ i, j, v })));
const a = RS.nwAlpha(Float64Array.from(y), Float64Array.from(x), 5);
const ro = RS.rolling(Float64Array.from(y), Float64Array.from(x), null, 60, 252);
const L = RS.landscape(cells, G[0].length, G.length, %d, %d);
const reg = RS.regimes(Float64Array.from(y), Float64Array.from(x), 252);
console.log(JSON.stringify({ beta: a.beta, alpha: a.alpha, tAlpha: a.tAlpha, roll: ro.sharpe[900], rollBeta: ro.beta[900], moran: L.moran, wilson: RS.wilson(7, 120),
  trend: reg.labels.trend.map(v => v === 'bull' ? 1 : v === 'bear' ? 0 : -1) }));
""" % (json.dumps(os.path.join(HERE, 'research.js')), json.dumps(y.tolist()), json.dumps(mk.tolist()), json.dumps(grid.tolist()), wi, wj)
js2 = json.loads(subprocess.run(['node', '-'], input=js2_src, capture_output=True, text=True, check=True).stdout)
ols = sm.OLS(y, sm.add_constant(mk)).fit(cov_type='HAC', cov_kwds={'maxlags': 5, 'use_correction': False})
s = pd.Series(y); m = pd.Series(mk)
roll = (s.rolling(60).mean() / s.rolling(60).std() * np.sqrt(252)).iloc[900]
rollBeta = (s.rolling(60).cov(m) / m.rolling(60).var()).iloc[900]
mask = np.ones_like(grid, bool); mask[wj, wi] = False
others = grid[mask]; mu = others.mean(); num = 0.0; W = 0
for j in range(grid.shape[0]):
    for i in range(grid.shape[1]):
        if (i, j) == (wi, wj): continue
        for dj, di in [(0, 1), (1, 0), (0, -1), (-1, 0)]:
            jj, ii = j + dj, i + di
            if 0 <= jj < grid.shape[0] and 0 <= ii < grid.shape[1] and (ii, jj) != (wi, wj):
                num += (grid[j, i] - mu) * (grid[jj, ii] - mu); W += 1
moran = len(others) / W * num / ((others - mu) ** 2).sum()
lr = np.log1p(mk); trailing = pd.Series(lr).rolling(126).sum().shift(1)
trend = np.where(trailing.isna(), -1, (trailing > 0).astype(int))
py2 = {'beta': ols.params[1], 'alpha': ols.params[0], 'tAlpha': ols.tvalues[0], 'roll': roll, 'rollBeta': rollBeta, 'moran': moran,
       'wilsonLo': proportion_confint(7, 120, method='wilson')[0], 'wilsonHi': proportion_confint(7, 120, method='wilson')[1]}
js2['wilsonLo'], js2['wilsonHi'] = js2['wilson']
for k in py2:
    d = abs(py2[k] - js2[k]); tl = 1e-7 * max(1, abs(py2[k])); good = d <= tl; ok &= good
    print(f"{k:13s} statsmodels/pandas={py2[k]: .12f} js={js2[k]: .12f} diff={d:.1e} {'OK' if good else 'MISMATCH'}")
same = np.array_equal(np.array(js2['trend']), trend); ok &= same
print(f"{'regime labels':13s} trend labels identical to a pandas reimplementation: {'OK' if same else 'MISMATCH'}")
# ------------------------------------------------------------------ v4 additions
# Purged / embargoed CSCV and the Romano-Wolf step-down bootstrap, re-implemented
# independently in NumPy (straightforward loops, no shared code).
rng3 = np.random.default_rng(11)
N3, T3, S3 = 10, 600, 10
X3 = 0.01 * rng3.standard_normal((N3, T3)) + np.where(np.arange(N3)[:, None] < 2, 0.0008, 0.0)
js3_src = """
const S = require(%s);
const cols = %s.map(r => Float64Array.from(r));
const out = {};
for (const [k, o] of [['standard', {}], ['purged', { purge: 7 }], ['embargoed', { embargo: 9 }], ['both', { purge: 7, embargo: 9 }]]) out[k] = S.cscvPurged(cols, %d, 'sharpe', 252, o).pbo;
const boot = S.bootstrapMoments(cols, 250, 9, 4242);
const sr = cols.map(c => S.sharpe(c));
const st = S.stepdownBootstrap(boot, sr);
console.log(JSON.stringify({ pbo: out, srStar: Array.from(boot.srStar), sr, pAdj: Array.from(st.pAdj), nSig: st.nSignificant }));
""" % (json.dumps(os.path.join(HERE, 'stats.js')), json.dumps(X3.tolist()), S3)
js3 = json.loads(subprocess.run(['node', '-'], input=js3_src, capture_output=True, text=True, check=True).stdout)

def sharpe_np(x):
    sd = x.std(ddof=1)
    return x.mean() / sd if sd > 0 else 0.0

def pbo_purged(X, S, purge, embargo):
    N, T = X.shape; L = T // S; half = S // 2; logits = []
    for ins in combinations(range(S), half):
        ins = set(ins); idx_in, idx_out = [], []
        for b in range(S):
            a, e = b * L, (b + 1) * L
            if b in ins:
                if b > 0 and (b - 1) not in ins: a += purge + embargo
                if b < S - 1 and (b + 1) not in ins: e -= purge
                idx_in.extend(range(a, e))
            else:
                idx_out.extend(range(a, e))
        is_sr = np.array([sharpe_np(X[j, idx_in]) for j in range(N)])
        oos_sr = np.array([sharpe_np(X[j, idx_out]) for j in range(N)])
        best = int(np.argmax(is_sr)); o = oos_sr[best]
        below = np.sum(oos_sr < o); ties = np.sum(oos_sr == o)
        w = (below + ties / 2 + 0.5) / (N + 1)
        logits.append(np.log(w / (1 - w)))
    return float(np.mean(np.array(logits) <= 0))

for k, (pu, em) in {'standard': (0, 0), 'purged': (7, 0), 'embargoed': (0, 9), 'both': (7, 9)}.items():
    py = pbo_purged(X3, S3, pu, em); jv = js3['pbo'][k]; good = abs(py - jv) < 1e-12; ok &= good
    print(f"{'PBO ' + k:13s} numpy={py: .12f} js={jv: .12f} diff={abs(py - jv):.1e} {'OK' if good else 'MISMATCH'}")

srs = np.array(js3['sr']); B3 = len(js3['srStar']) // N3; star = np.array(js3['srStar']).reshape(B3, N3)
order = np.argsort(-srs, kind='stable'); cnt = np.zeros(N3)
for b in range(B3):
    z = star[b, order] - srs[order]
    suf = np.maximum.accumulate(z[::-1])[::-1]
    cnt += suf >= srs[order]
p_ord = np.maximum.accumulate((cnt + 1) / (B3 + 1)); p_np = np.empty(N3); p_np[order] = p_ord
d = float(np.max(np.abs(p_np - np.array(js3['pAdj'])))); good = d < 1e-12; ok &= good
print(f"{'step-down p':13s} numpy vs js: max diff {d:.1e} over {N3} variants, {int(np.sum(p_np <= 0.05))} significant {'OK' if good else 'MISMATCH'}")

# ------------------------------------------------------------------ v4.1 additions
# Dynamic execution model (participation cap, linear + square-root impact, financing, borrow, cash),
# the Donchian breakout channels (pandas rolling windows) and cross-sectional momentum ranks,
# re-implemented independently from the documented rules.
import pandas as pd
js4_src = r"""
const E = require('./engine.js');
const lr = E.simulateUniverse({ days: 1600, seed: 31, vol: 0.2, trend: 0.1, regimeDays: 100, assets: 3, corr: 0.3 }).logRets;
const prep = lr.map(E.prepAsset);
const M = { commission: 1, fees: 0.3, spread: 2, slippage: 0.5, impactK: 0.15, capital: 2e8, adv: 4e8, participationLimit: 0.05, positionLimit: 0.05, financingBps: 80, borrowBps: 120, cashRate: 150, borrowAvailability: 0.7 };
const fam = E.FAMILIES.macross, warm = 260;
const pos = E.positionsOf(fam, prep, 20, 100, { longShort: true });
const vr = E.variantReturns(prep, fam, 20, 100, { longShort: true, costModel: M, ppy: 252 }, warm);
const bk = E.positionsOf(E.FAMILIES.breakout, prep, 40, 0.5, { longShort: true });
const xs = E.positionsOf(E.FAMILIES.xsmom, prep, 63, 0.34, { longShort: true });
console.log(JSON.stringify({ M, warm, lp: prep.map(p => Array.from(p.lp)), simple: prep.map(p => Array.from(p.simple)), sig: prep.map(p => Array.from(p.sig)),
  pos: pos.map(p => Array.from(p)), ret: Array.from(vr.ret), capped: vr.parts.capped, bk: bk.map(p => Array.from(p)), xs: xs.map(p => Array.from(p)) }));
"""
j4 = json.loads(subprocess.run(['node', '-'], input=js4_src, capture_output=True, text=True, check=True, cwd=os.path.join(os.path.dirname(__file__), '..')).stdout)
M = j4['M']; warm = j4['warm']; pos = np.array(j4['pos']); simple = np.array(j4['simple']); sig = np.array(j4['sig'])
A4, T4 = pos.shape
lin = (M['commission'] + M['fees'] + M['spread'] / 2 + M['slippage']) / 1e4
max_step = M['participationLimit'] * M['adv'] / M['capital']
def target(t):
    w = pos[:, t] / A4
    return np.where(w < 0, w * M['borrowAvailability'], w)
w_prev2 = target(warm - 2); w_prev = target(warm - 1); out = []; capped = 0
for t in range(warm, T4):
    d = np.abs(w_prev - w_prev2)
    r = float(np.sum(w_prev * simple[:, t]))
    imp = M['impactK'] * sig[:, t - 1] * np.sqrt(M['capital'] * d / M['adv']) * d
    cost = float(np.sum(lin * d + imp))
    lng = float(np.sum(np.clip(w_prev, 0, None))); sht = float(np.sum(np.clip(-w_prev, 0, None))); g = float(np.sum(np.abs(w_prev)))
    cost += M['financingBps'] / 1e4 / 252 * lng + M['borrowBps'] / 1e4 / 252 * sht - M['cashRate'] / 252 * max(0.0, 1 - g)
    out.append(r - cost)
    w = target(t); step = w - w_prev; big = np.abs(step) > max_step; capped += int(np.sum(big))
    w = np.where(big, w_prev + np.sign(step) * max_step, w)
    w_prev2, w_prev = w_prev, w
d = float(np.max(np.abs(np.array(out) - np.array(j4['ret'])))); good = d < 1e-12 and capped == j4['capped']; ok &= good
print(f"{'exec model':13s} numpy vs js: max diff {d:.1e} over {len(out)} periods, {capped} capped fills {'OK' if good else 'MISMATCH'}")

lp = np.array(j4['lp']); bk = np.array(j4['bk']); x, ex = 40, max(2, round(0.5 * 40)); bad = 0
for i in range(A4):
    s = pd.Series(lp[i]); hi = s.shift(1).rolling(x).max().values; lo = s.shift(1).rolling(x).min().values; lo_ex = s.shift(1).rolling(ex).min().values; hi_ex = s.shift(1).rolling(ex).max().values
    p = 0; P = np.zeros(len(s))
    for t in range(x, len(s)):
        if p <= 0 and lp[i, t] >= hi[t]: p = 1
        elif p >= 0 and lp[i, t] <= lo[t]: p = -1
        elif p == 1 and lp[i, t] <= lo_ex[t]: p = 0
        elif p == -1 and lp[i, t] >= hi_ex[t]: p = 0
        P[t] = p
    bad += int(np.sum(P != bk[i]))
good = bad == 0; ok &= good
print(f"{'breakout':13s} pandas rolling channels vs js: {bad} differing positions {'OK' if good else 'MISMATCH'}")

xsj = np.array(j4['xs']); k = max(1, int(np.floor(0.34 * A4))); bad = 0
for t in range(63, T4):
    sc = lp[:, t] - lp[:, t - 63]; order = sorted(range(A4), key=lambda i: (-sc[i], i)); P = np.zeros(A4)
    for i in order[:k]: P[i] = 1
    for i in order[A4 - k:]:
        if P[i] == 0: P[i] = -1
    bad += int(np.sum(P != xsj[:, t]))
good = bad == 0; ok &= good
print(f"{'x-sec ranks':13s} numpy ranking vs js: {bad} differing positions {'OK' if good else 'MISMATCH'}")
raise SystemExit(0 if ok else 1)