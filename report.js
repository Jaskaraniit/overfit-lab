/*
 * report.js — experiment records (JSON), variant tables (CSV) and the
 * self-contained HTML research audit report with embedded SVG charts.
 * Pure functions of an analysis result plus optional context.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./stats.js') : root.OFStats;
  const V = node ? require('./verdict.js') : root.OFVerdict;
  const P = node ? require('./protocol.js') : root.OFProtocol;
  const RS = node ? require('./research.js') : root.OFResearch;
  const api = factory(S, V, P, RS);
  if (node) module.exports = api;
  else root.OFReport = api;
})(typeof self !== 'undefined' ? self : this, function (S, V, P, RS) {
  'use strict';

  const SCHEMA = 'overfit-lab/experiment@4';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = v => Number.isFinite(v) ? (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) : '—';
  const pct = (v, d = 1) => Number.isFinite(v) ? (v * 100).toFixed(d) + '%' : '—';
  const p3 = v => !Number.isFinite(v) ? '—' : v < 0.001 ? '< 0.001' : v.toFixed(3);
  const yrs = v => !Number.isFinite(v) ? 'unbounded' : v > 99 ? '99+ years' : v.toFixed(1) + ' years';
  const nf = v => !Number.isFinite(v) ? '∞' : v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1);

  /** Config fields that define an experiment (lockbox state, ledger history and UI state excluded). */
  function canonicalConfig(cfg) {
    const keys = ['source', 'family', 'gridN', 'costBps', 'longShort', 'metric', 'seed', 'years', 'oosYears', 'lockYears', 'vol', 'drift', 'trend',
      'regimeDays', 'assets', 'assetCorr', 'weighting', 'S', 'B', 'block', 'bootSeed', 'ppy', 'oosFrac', 'lockFrac',
      'rebalance', 'edgeFraction', 'purge', 'embargo', 'costModel', 'signalLag'];
    const o = {};
    for (const k of keys) if (cfg[k] !== undefined && cfg[k] !== null) o[k] = cfg[k];
    if (o.rebalance === 1) delete o.rebalance;
    if (o.edgeFraction === 1) delete o.edgeFraction;
    if (o.costModel) o.costModel = Object.fromEntries(Object.keys(o.costModel).sort().map(k => [k, o.costModel[k]]));
    if (o.source !== 'synthetic') { for (const k of ['seed', 'years', 'oosYears', 'lockYears', 'vol', 'drift', 'trend', 'regimeDays', 'assetCorr', 'edgeFraction']) delete o[k]; }
    else { delete o.oosFrac; delete o.lockFrac; delete o.ppy; }
    if (o.source === 'variants') for (const k of ['family', 'gridN', 'costBps', 'longShort', 'assets', 'weighting', 'rebalance', 'costModel']) delete o[k];
    return o;
  }

  function experimentId(version, datasetHash, cfg, methodology = 'M4.1') {
    return 'OL-' + S.sha256(JSON.stringify({ v: version, m: methodology, d: datasetHash, c: canonicalConfig(cfg) })).slice(0, 10).toUpperCase();
  }

  /** Digest of the numerical results (rounded to 1e-9) used to verify a reproduction. v4.1: the DSR at the
   *  'every search on this dataset' count is excluded, because it depends on this browser's ledger, not on the
   *  experiment; a re-run elsewhere (archive verification) must reproduce the digest. */
  function resultDigest(r) {
    const R = v => Number.isFinite(v) ? Math.round(v * 1e9) / 1e9 : String(v);
    const core = { N: r.N, best: r.best, sr: R(r.winner.is.srAnn), dsr: Object.fromEntries(Object.entries(r.dsr).filter(([k]) => k !== 'session').map(([k, v]) => [k, R(v.dsr)])),
      pbo: R(r.cscv.pbo), rc: R(r.rc.p), spa: R(r.spa.pConsistent), boot: R(r.haircut.bootstrap.pAdj), oos: r.oos ? R(r.oos.srAnn) : null,
      eff: [R(r.eff.pr), R(r.eff.erank), r.eff.n90, r.eff.clusters, R(r.eff.implied)],
      v4: r.pboCompare ? { pbo: r.pboCompare.designs.map(d => R(d.pbo)), step: R(r.stepdown.pWinner) } : null };
    return S.sha256(JSON.stringify(core));
  }

  function localISO(d = new Date()) {
    const off = -d.getTimezoneOffset(), sg = off >= 0 ? '+' : '-', a = Math.abs(off), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${sg}${p(Math.floor(a / 60))}:${p(a % 60)}`;
  }

  /** The JSON experiment record, with an integrity hash over its own content. */
  function experimentRecord(r, extra = {}) {
    const id = experimentId(r.version, r.dataset.hash, r.cfg, r.methodology);
    const rec = {
      schema: SCHEMA, id, created: extra.created || localISO(), software: { name: 'Overfit Lab', version: r.version }, methodologyVersion: r.methodology,
      dataset: r.dataset, config: canonicalConfig(r.cfg),
      searchSpace: { family: r.family, variants: r.N, grid: r.grid },
      selectionMetric: r.selection.metric,
      seeds: { market: r.cfg.source === 'synthetic' ? r.cfg.seed : null, bootstrap: r.bootstrap.seed, nullProcess: extra.nullSeed ?? null, universes: extra.universes ? extra.universes.seed : null },
      protocol: extra.protocol ? { id: extra.protocol.id, hash: extra.protocol.hash, lateFreeze: extra.protocol.late, deviations: extra.protocol.comparison ? extra.protocol.comparison.deviations.map(d => d.label) : [] } : null,
      declaredSearch: extra.declared || null,
      methodology: {
        sample: { inSample: r.split.nIS, outOfSample: r.split.nOOS, lockbox: r.split.nLock, warmUp: r.split.warm, periodsPerYear: r.ppy },
        deflatedSharpe: 'PSR against the exact expected maximum of N i.i.d. normal Sharpe estimates; V = max(cross-sectional variance, 1/(T-1)); paper closed form reported for reference',
        effectiveTrials: { aggressive: 'min(participation ratio, effective rank)', central: 'effective rank', conservative: 'max(90% variance components, clusters at rho 0.5, effective rank)', bootstrapImplied: 'N whose exact E[max] equals the bootstrap null mean of max(SR*-SR)' },
        bootstrap: { method: 'Politis-Romano stationary bootstrap', B: r.bootstrap.B, meanBlock: r.bootstrap.block, seed: r.bootstrap.seed },
        cscv: { blocks: r.cscv.S, blockLength: r.cscv.blockLen, splits: r.cscv.splits, metric: r.selection.metric },
        verdictThresholds: V.THRESHOLDS, landscapeThresholds: RS.LANDSCAPE, regimeRules: RS.REGIME_RULES,
      },
      winner: { label: r.winner.label, params: { x: r.winner.x, y: r.winner.y }, inSample: r.winner.is, grossSharpe: r.grossSR },
      validation: {
        psr0: r.psr0, dsr: r.dsr, dsrPaperFormula: r.dsrPaper, minTrackRecordYears: r.minTRL, minTrackRecordDeflatedYears: r.minTRLdefl,
        effectiveTrials: { N: r.eff.N, aggressive: r.eff.aggressive, central: r.eff.central, conservative: r.eff.conservative, implied: r.eff.implied, degenerate: r.eff.degenerate, subsampled: r.eff.subsampled },
        trialBreakEven: r.sensitivity.breakEven, haircut: r.haircut, realityCheck: { stat: r.rc.stat, p: r.rc.p }, spa: r.spa,
        pbo: r.cscv.pbo, pLossOOS: r.cscv.pLoss, degradation: r.cscv.reg, robustness: r.robustness, metricAgreement: r.metricAgreement,
        landscape: r.landscape ? { score: r.landscape.score, cls: r.landscape.cls, ratio: r.landscape.ratio, moran: r.landscape.moran } : null,
        costs: r.costs ? { breakEvenSharpeBps: r.costs.breakEvenSharpe.at, breakEvenDSRBps: r.costs.breakEvenDSR.at } : null,
        regimes: r.regimes ? r.regimes.table : null, alpha: r.alpha, walkForward: r.walkForward ? { srAnn: r.walkForward.srAnn, reselections: r.walkForward.reselections } : null,
        waterfall: r.waterfall.map(w => ({ step: w.key, value: w.value, kind: w.kind })),
        outOfSample: r.oos, unseen: r.unseen, lockbox: r.lockbox,
        pboDesigns: r.pboCompare ? { purge: r.pboCompare.purge, embargo: r.pboCompare.embargo, designs: r.pboCompare.designs.map(d => ({ design: d.key, pbo: d.pbo, splits: d.splits })), conclusionChanges: r.pboCompare.disagree } : null,
        stepdown: r.stepdown ? { pWinner: r.stepdown.pWinner, significantVariants: r.stepdown.nSignificant } : null,
        methodsAgreement: r.agreement ? { state: r.agreement.state, methods: r.agreement.rows.map(x => ({ method: x.key, value: x.value, significant: x.sig })) } : null,
        costModel: r.costModel || null,
        costEvidenceLevels: r.costs && r.costs.rows[0].evidence ? r.costs.rows.map(x => ({ bps: x.bps, evidence: x.evidence })) : null,
        capacity: r.capacity ? { baseCapital: r.capacity.baseCapital, halfSharpeCapital: r.capacity.halfSharpeCapital, zeroSharpeCapital: r.capacity.zeroSharpeCapital, rows: r.capacity.rows.map(x => ({ capital: x.capital, sharpe: x.sharpe, costPctYr: x.costPctYr })), note: r.capacity.note } : null,
      },
      searchLedger: extra.ledger ? { observedVariants: extra.ledger.observedVariants, experiments: extra.ledger.experiments.length, declarations: extra.ledger.declarations.length, declaredRange: extra.ledger.declaredRange, unknown: extra.ledger.coverage.unknown.dimensions } : null,
      evidenceMatrix: extra.matrix ? extra.matrix.rows.map(x => ({ category: x.key, level: x.level })) : null,
      modelRisk: extra.modelRisk ? extra.modelRisk.rows.map(x => ({ item: x.key, severity: x.severity })) : null,
      lineageHash: extra.lineage ? extra.lineage.finalHash : null,
      confidence: r.verdict.confidence ? r.verdict.confidence.level : null,
      provenance: extra.provenance ? Object.fromEntries(extra.provenance.rows) : null,
      degreesOfFreedom: extra.dof ? { items: extra.dof.items.map(i => ({ item: i.key, status: i.status, choices: i.choices })), complexity: extra.dof.complexity, bits: extra.dof.bits, assumption: extra.dof.assumption } : null,
      whatWouldConvince: extra.convince ? extra.convince.map(c => ({ need: c.need, current: c.current })) : null,
      families: extra.families ? { overall: extra.families.overall, pooled: extra.families.pooled, families: extra.families.families.map(f => ({ family: f.key, N: f.N, winner: f.winner.label, sharpe: f.sharpe, oos: f.oosSR, dsrOwn: f.dsrOwn, dsrPooled: f.dsrPooled, pbo: f.pbo })) } : null,
      portfolio: extra.portfolio ? { strategies: extra.portfolio.strategies.map(x => x.label), equalWeight: { srIS: extra.portfolio.equalWeight.srIS, srOOS: extra.portfolio.equalWeight.srOOS, divRatio: extra.portfolio.equalWeight.divRatio }, search: { ...extra.portfolio.search, distribution: undefined } } : null,
      nullProcess: extra.nullResult && extra.nullCompare ? { M: extra.nullResult.M, seed: extra.nullResult.seed, p: extra.nullCompare.p, percentile: extra.nullCompare.percentile } : null,
      universes: extra.universes ? { sims: extra.universes.sims, N: extra.universes.N, T: extra.universes.T, rho: extra.universes.rho, dist: extra.universes.dist, seed: extra.universes.seed, quantiles: extra.universes.quantiles } : null,
      redTeam: extra.redTeam ? { counts: extra.redTeam.counts, tests: extra.redTeam.tests.map(t => ({ id: t.id, status: t.status, value: t.value })) } : null,
      checks: r.checks.map(c => ({ id: c.id, status: c.status, title: c.title })),
      scores: extra.scores ? Object.fromEntries(['skill', 'robustness', 'oos', 'integrity', 'disclosure', 'reproducibility'].map(k => [k, extra.scores[k]])) : null,
      audit: extra.audit ? { verdict: extra.audit.verdict, why: extra.audit.why, checklist: (extra.audit.rows || []).map(x => ({ check: x.key, status: x.status })) } : null,
      verdict: { key: r.verdict.key, label: r.verdict.label, provisional: r.verdict.provisional, reason: r.verdict.fired, epistemic: r.verdict.epistemic.key },
      digest: resultDigest(r),
    };
    rec.integrity = P.recordHash(rec);
    return rec;
  }

  function variantsCSV(r) {
    const head = ['rank', 'variant', 'x', 'y', 'is_sharpe', 'is_sortino', 'is_calmar', 'is_cagr', 'is_vol', 'is_max_dd', 'is_hit_rate', 'is_turnover', 'is_cost_drag', 'oos_sharpe'];
    const rows = r.variants.slice().sort((a, b) => b.is.srAnn - a.is.srAnn).map((v, i) => [i + 1, v.label, v.x ?? '', v.y ?? '',
      v.is.srAnn, v.is.sortinoAnn, v.is.calmar, v.is.cagr, v.is.vol, v.is.mdd, v.is.hitRate, v.is.turnover, v.is.costDrag, v.oosSR ?? '']);
    const cell = x => typeof x === 'number' ? (Number.isFinite(x) ? x.toFixed(6) : '') : (/[,"\n]/.test(x) ? `"${String(x).replace(/"/g, '""')}"` : x);
    return [head.join(','), ...rows.map(row => row.map(cell).join(','))].join('\n');
  }

  // ------------------------------------------------------------- SVG charts --
  const INK = '#1a1a1a', MUTE = '#777', RED = '#c2331b', GRN = '#1f7a55', AMB = '#9a6400', BLU = '#3d5f80';

  function svgHist(values, marks, w = 640, h = 170) {
    if (!values || !values.length) return '';
    let [lo, hi] = S.extent(values); for (const m of marks) { lo = Math.min(lo, m.x); hi = Math.max(hi, m.x); }
    const pad = (hi - lo) * 0.06 || 0.1; lo -= pad; hi += pad;
    const H = S.histogram(values, 40, lo, hi), mx = Math.max(...H.counts) || 1;
    const fx = x => 30 + (x - lo) / (hi - lo) * (w - 40);
    const bars = H.counts.map((c, i) => `<rect x="${fx(lo + i * H.width).toFixed(1)}" y="${(h - 24 - c / mx * (h - 44)).toFixed(1)}" width="${Math.max(1, fx(lo + (i + 1) * H.width) - fx(lo + i * H.width) - 1).toFixed(1)}" height="${(c / mx * (h - 44)).toFixed(1)}" fill="#b9b5ad"/>`).join('');
    const mk = marks.map((m, k) => `<line x1="${fx(m.x).toFixed(1)}" x2="${fx(m.x).toFixed(1)}" y1="${14 + k * 12}" y2="${h - 24}" stroke="${m.color}" stroke-width="1.6" ${m.dash ? 'stroke-dasharray="4 3"' : ''}/><text x="${(fx(m.x) + 4).toFixed(1)}" y="${12 + k * 12}" font-size="10.5" fill="${m.color}">${esc(m.label)}</text>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${bars}<line x1="30" x2="${w - 10}" y1="${h - 24}" y2="${h - 24}" stroke="#bbb"/>${mk}<text x="30" y="${h - 8}" font-size="10.5" fill="${MUTE}">${f2(lo)}</text><text x="${w - 10}" y="${h - 8}" font-size="10.5" fill="${MUTE}" text-anchor="end">${f2(hi)}</text></svg>`;
  }
  function svgBars(rows, w = 640, rh = 22) {
    if (!rows.length) return '';
    const h = rows.length * rh + 10, vals = rows.map(r => r.value).concat([0]);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
    const L = 200, fx = v => L + (v - lo) / (hi - lo) * (w - L - 50);
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img"><line x1="${fx(0)}" x2="${fx(0)}" y1="0" y2="${h}" stroke="#999"/>` + rows.map((r, k) => {
      const y = 5 + k * rh, a = fx(Math.min(0, r.value)), b = fx(Math.max(0, r.value));
      return `<text x="${L - 8}" y="${y + rh / 2 + 4}" font-size="11.5" text-anchor="end" fill="${INK}">${esc(r.label)}</text><rect x="${a.toFixed(1)}" y="${y + 4}" width="${Math.max(1, b - a).toFixed(1)}" height="${rh - 8}" fill="${r.color || (r.value < 0 ? RED : '#8c8880')}"/><text x="${(b + 4).toFixed(1)}" y="${y + rh / 2 + 4}" font-size="11" fill="${MUTE}">${esc(r.text ?? f2(r.value))}</text>`;
    }).join('') + '</svg>';
  }
  function svgWaterfall(steps, w = 640) {
    const rows = steps.map((s, k) => ({ label: s.label, value: s.value, prev: k ? steps[k - 1].value : 0, kind: s.kind }));
    const rh = 24, h = rows.length * rh + 10, vals = rows.flatMap(r => [r.value, r.prev]);
    let lo = Math.min(...vals, 0), hi = Math.max(...vals, 0); const pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
    const L = 230, fx = v => L + (v - lo) / (hi - lo) * (w - L - 50);
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img"><line x1="${fx(0)}" x2="${fx(0)}" y1="0" y2="${h}" stroke="#999"/>` + rows.map((r, k) => {
      const y = 5 + k * rh, a = fx(Math.min(r.prev, r.value)), b = fx(Math.max(r.prev, r.value));
      const col = k === 0 ? '#555' : r.kind === 'realised' ? (r.value >= 0 ? GRN : RED) : (r.value < r.prev ? '#d98b7d' : '#8fc2a9');
      return `<text x="${L - 8}" y="${y + rh / 2 + 4}" font-size="11.5" text-anchor="end">${esc(r.label)}</text><rect x="${a.toFixed(1)}" y="${y + 4}" width="${Math.max(1.5, b - a).toFixed(1)}" height="${rh - 8}" fill="${col}"/><text x="${(Math.max(a, b) + 4).toFixed(1)}" y="${y + rh / 2 + 4}" font-size="11" fill="${r.value < 0 ? RED : INK}">${f2(r.value)}</text>`;
    }).join('') + '</svg>';
  }
  function svgHeat(r, w = 640, h = 300) {
    if (!r.grid) return '';
    const g = r.grid, nx = g.xs.length, ny = g.ys.length, L = 46, B = 28, cw = (w - L - 8) / nx, ch = (h - B - 6) / ny;
    const m = Math.max(...r.variants.map(v => Math.abs(v.is.srAnn)), 1e-9);
    const mix = (t, pos) => { const c = pos ? [194, 51, 27] : [61, 95, 128], base = [240, 238, 234]; return `rgb(${base.map((v, i) => Math.round(v + (c[i] - v) * t)).join(',')})`; };
    const cells = r.variants.map(v => `<rect x="${(L + v.i * cw).toFixed(1)}" y="${(h - B - (v.j + 1) * ch).toFixed(1)}" width="${(cw - 1).toFixed(1)}" height="${(ch - 1).toFixed(1)}" fill="${mix(Math.min(1, Math.abs(v.is.srAnn) / m), v.is.srAnn >= 0)}"/>`).join('');
    const wv = r.variants[r.best];
    const win = `<rect x="${(L + wv.i * cw + 1).toFixed(1)}" y="${(h - B - (wv.j + 1) * ch + 1).toFixed(1)}" width="${(cw - 3).toFixed(1)}" height="${(ch - 3).toFixed(1)}" fill="none" stroke="${INK}" stroke-width="2.5"/>`;
    const step = Math.ceil(nx / 12);
    const xl = g.xs.map((x, i) => i % step ? '' : `<text x="${(L + (i + .5) * cw).toFixed(1)}" y="${h - B + 12}" font-size="10" text-anchor="middle" fill="${MUTE}">${x}</text>`).join('');
    const yl = g.ys.map((y, j) => j % Math.ceil(ny / 10) ? '' : `<text x="${L - 4}" y="${(h - B - (j + .5) * ch + 3).toFixed(1)}" font-size="10" text-anchor="end" fill="${MUTE}">${y}</text>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${cells}${win}${xl}${yl}<text x="${(L + w) / 2}" y="${h - 3}" font-size="10.5" text-anchor="middle" fill="${MUTE}">${esc(g.xLabel)} → (${esc(g.yLabel)} ↑)</text></svg>`;
  }
  function svgLines(x, series, w = 640, h = 170, hl = []) {
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const v of s.y) if (v !== null && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (const y of hl) { lo = Math.min(lo, y.y); hi = Math.max(hi, y.y); }
    if (!Number.isFinite(lo)) return '';
    const pad = (hi - lo) * 0.06 || 0.1; lo -= pad; hi += pad;
    const x0 = x[0], x1 = x[x.length - 1], fx = v => 36 + (v - x0) / ((x1 - x0) || 1) * (w - 46), fy = v => h - 22 - (v - lo) / (hi - lo) * (h - 34);
    const paths = series.map(s => { let d = '', pen = false; s.y.forEach((v, i) => { if (v === null || !Number.isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + fx(x[i]).toFixed(1) + ' ' + fy(v).toFixed(1); pen = true; }); return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 1.4}" ${s.dash ? 'stroke-dasharray="4 3"' : ''}/>`; }).join('');
    const hls = hl.map(l => `<line x1="36" x2="${w - 10}" y1="${fy(l.y).toFixed(1)}" y2="${fy(l.y).toFixed(1)}" stroke="${l.color}" stroke-dasharray="3 3"/><text x="${w - 12}" y="${(fy(l.y) - 3).toFixed(1)}" font-size="10" text-anchor="end" fill="${l.color}">${esc(l.label || '')}</text>`).join('');
    const leg = series.filter(s => s.name).map((s, k) => `<text x="${40 + k * 170}" y="10" font-size="10.5" fill="${s.color}">— ${esc(s.name)}</text>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${hls}${paths}${leg}<text x="32" y="${fy(hi - pad) + 4}" font-size="10" text-anchor="end" fill="${MUTE}">${f2(hi - pad)}</text><text x="32" y="${fy(lo + pad) + 4}" font-size="10" text-anchor="end" fill="${MUTE}">${f2(lo + pad)}</text></svg>`;
  }

  /** Report body (scoped under .olr) — used in the page and in the exported file. */
  function reportBody(r, extra = {}) {
    const rec = experimentRecord(r, extra);
    const w = r.winner.is, d = r.dsr, lb = r.lockbox, mark = s => s === 'pass' ? '✓' : s === 'warn' ? '⚠' : s === 'fail' ? '✗' : '·';
    const sc = extra.scores, au = extra.audit, rt = extra.redTeam, pc = extra.protocol && extra.protocol.comparison, bud = extra.budget;
    const effRows = [['Aggressive', d.aggressive], ['Central', d.central], ['Conservative', d.conservative], ['Bootstrap-implied', d.bootstrap], ['All variants independent', d.raw], ['Every search on this dataset', d.session]]
      .map(([n, x]) => `<tr><td>${esc(n)}</td><td class="n">${nf(x.n)}</td><td class="n">${f2(x.sr0Ann)}</td><td class="n">${pct(x.dsr)}</td><td>${x.dsr >= 0.95 ? 'significant' : x.dsr >= 0.5 ? 'not significant' : 'below luck benchmark'}</td></tr>`).join('');
    const rolling = r.series ? RS.rolling(r.series.ret, r.series.mkt, r.series.turn, Math.min(126, Math.floor(r.series.ret.length / 4)), r.ppy) : null;
    const xr = r.series ? r.series.ret.map((_, i) => i / r.ppy) : [];
    const sens = r.sensitivity;
    let sec = 0;
    const body = `<div class="olr">
<header><p class="k">Overfit Lab research audit · ${esc(rec.id)} · ${esc(rec.created)} · software v${esc(r.version)} · methodology ${esc(r.methodology)}</p>
<h1>${esc(r.verdict.label)}${r.verdict.provisional ? ' (provisional: lockbox sealed)' : ''}</h1><p class="lead">${esc(r.verdict.epistemic.label)}. ${esc(r.verdict.fired)}</p></header>

<h2>Executive verdict</h2>
<table class="tri"><thead><tr><th></th><th>Raw result</th><th>Statistically adjusted</th><th>Out of sample</th></tr></thead><tbody>
<tr><th>Sharpe ratio (annualised)</th><td>${f2(w.srAnn)}</td><td>${f2(r.haircut.bootstrap.srAnn)} <small>bootstrap haircut</small></td><td>${r.oos ? f2(r.oos.srAnn) : '—'} <small>validation</small>${lb.sealed ? '' : ` · ${f2(lb.srAnn)} <small>lockbox</small>`}</td></tr>
<tr><th>P(true Sharpe &gt; 0)</th><td>${pct(r.psr0)} <small>as if one test</small></td><td>${pct(d.central.dsr)} <small>DSR, central N</small></td><td>${r.unseen ? pct(r.unseen.psr0) : '—'} <small>PSR, unseen data</small></td></tr>
<tr><th>Variants considered</th><td>${r.N.toLocaleString('en-US')}</td><td>${nf(d.central.n)} effective <small>(${nf(d.aggressive.n)}–${nf(d.conservative.n)})</small></td><td>1 (the winner)</td></tr></tbody></table>
${sc ? `<p><b>Credibility scores</b> (rule-based indices, 0–100; context for the verdict, not part of it): evidence of skill ${sc.skill}, selection robustness ${sc.robustness}, OOS evidence ${sc.oos}, data integrity ${sc.integrity}, research disclosure ${sc.disclosure}, reproducibility ${sc.reproducibility}.${au ? ` <b>Auditor: ${esc(au.verdict)}</b> — ${esc(au.why)}` : ''}</p>` : ''}
${r.agreement && r.agreement.disagree ? '<p><b>METHODS DISAGREE.</b> The deflated Sharpe, Reality Check, SPA and step-down bootstrap do not reach the same conclusion; the verdict is made more cautious rather than forced into agreement.</p>' : ''}
${r.verdict.confidence ? `<p><b>Confidence in this verdict: ${esc(r.verdict.confidence.level)}</b>${r.verdict.confidence.reasons.length ? ' — ' + r.verdict.confidence.reasons.map(esc).join(' ') : ''} <small>${esc(r.verdict.confidence.note)}</small></p>` : ''}
${svgWaterfall(r.waterfall)}

${extra.matrix ? `<h2>Evidence matrix</h2><table><thead><tr><th>Category</th><th>Level</th><th>Why</th></tr></thead><tbody>${extra.matrix.rows.map(x => `<tr><td>${esc(x.label)}</td><td><b>${esc(x.level)}</b></td><td>${esc(x.why)}</td></tr>`).join('')}</tbody></table><p><small>${esc(extra.matrix.scoreNote)}</small></p>` : ''}

<h2>What would strengthen this research?</h2>
${extra.convince && extra.convince.length ? `<table><thead><tr><th>#</th><th>What is missing</th><th>Now</th><th>Priority</th></tr></thead><tbody>${extra.convince.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.need)}</td><td>${esc(c.current)}</td><td>${esc(c.priority || '')}</td></tr>`).join('')}</tbody></table>` : '<p>Nothing is missing by the rules applied here.</p>'}

<h2>Research protocol</h2>
${extra.protocol ? `<p>Protocol <code>${esc(extra.protocol.id)}</code>, SHA-256 <code>${esc(extra.protocol.hash)}</code>${extra.protocol.late ? ' — <b>frozen after research on this dataset had begun</b>' : ''}.</p>${pc ? `<table><thead><tr><th>Item</th><th>Status</th></tr></thead><tbody>${pc.rows.map(x => `<tr><td>${esc(x.label)}</td><td>${['unchanged', 'untouched', 'opened once'].includes(x.status) ? '✓' : x.status === 'late' ? '⚠' : '✗'} ${esc(x.status)}</td></tr>`).join('')}</tbody></table>` : ''}` : '<p>No protocol was frozen before this research. Nothing constrains which analyses were run before this one.</p>'}

<h2>Dataset and provenance</h2>
${extra.provenance ? `<table><tbody>${extra.provenance.rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table><p>Transformations: ${extra.provenance.transformations.map(esc).join('; ')}. <b>Can another researcher reproduce this exact dataset?</b> ${esc(extra.provenance.reproducible)}</p>` : ''}
<p>${esc(r.dataset.description)}. SHA-256 <code>${esc(r.dataset.hash)}</code>. ${r.ppy} periods a year. In-sample ${r.split.nIS} periods (${(r.split.nIS / r.ppy).toFixed(1)} y), out-of-sample ${r.split.nOOS} (${(r.split.nOOS / r.ppy).toFixed(1)} y), lockbox ${r.split.nLock} (${(r.split.nLock / r.ppy).toFixed(1)} y), after a ${r.split.warm}-period warm-up.${r.report.warnings.length ? ' Warnings: ' + r.report.warnings.map(x => esc(x.msg)).join(' ') : ' No data warnings.'}</p>

<h2>Search space</h2>
<p>${esc(r.family)}${r.grid ? `: ${esc(r.grid.xLabel)} ∈ {${r.grid.xs.join(', ')}} × ${esc(r.grid.yLabel)} ∈ {${r.grid.ys.join(', ')}}` : ''}. ${r.cfg.longShort === false ? 'Long/flat' : 'Long/short'}; ${r.cfg.assets > 1 ? `${r.cfg.assets} assets, ${r.cfg.weighting === 'invvol' ? 'inverse-volatility' : 'equal'} weights` : 'single asset'}. Winner chosen by ${esc(r.selection.name)} on in-sample data only.</p>

<h2>Research degrees of freedom</h2>
${bud ? `<p>Known search (this browser's ledger): ${bud.known.variants.toLocaleString('en-US')} variants in ${bud.known.configs} configuration(s) on this dataset. ${bud.declared ? `Declared search multiplies this by up to ${bud.declared.multiplier.toLocaleString('en-US')} and adds ${bud.declared.extraVariants.toLocaleString('en-US')} variants (${bud.declared.lower.toLocaleString('en-US')}–${bud.declared.upper.toLocaleString('en-US')} in total).` : 'No search outside the tool was declared.'}</p>` : ''}
${extra.dof ? `<table><thead><tr><th>Choice</th><th>Status</th><th>Alternatives</th></tr></thead><tbody>${extra.dof.items.map(i => `<tr><td>${esc(i.label)}</td><td>${i.status}</td><td>${i.status === 'UNKNOWN' ? '?' : i.choices}</td></tr>`).join('')}</tbody></table><p>Research complexity index ${extra.dof.complexity.low}–${extra.dof.complexity.high} (${extra.dof.bits.low.toFixed(1)}–${extra.dof.bits.high.toFixed(1)} bits). ${esc(extra.dof.assumption)} Not an exact statistical quantity.</p>` : ''}
${extra.ledger ? `<p>Search coverage — observed: ${extra.ledger.observedVariants.toLocaleString('en-US')} variants in ${extra.ledger.experiments.length} experiment(s); declared external: ${extra.ledger.declarations.length} entr${extra.ledger.declarations.length === 1 ? 'y' : 'ies'} (user-declared, not independently verified)${extra.ledger.sensitivity ? `, DSR ${pct(extra.ledger.sensitivity.upper.dsr)} if counted in full` : ''}; unknown: possible (${extra.ledger.coverage.unknown.dimensions.length} dimension(s) neither recorded nor declared). ${esc(extra.ledger.coverage.warning)}</p>` : ''}
${extra.dof ? `<p>${esc(extra.dof.statement || '')}</p>` : ''}
<p><b>Statistical correction only accounts for research choices that have been disclosed.</b> ${sens.breakEven.never ? 'The winner is not significant even as a single test.' : `The deflated Sharpe stays above 95% only while the total search amounts to fewer than ${Number.isFinite(sens.breakEven.n) ? '≈ ' + nf(sens.breakEven.n) : '10⁹'} independent trials.`}</p>

<h2>Winner</h2><p><b>${esc(r.winner.label)}</b>${r.landscape ? `; parameter landscape: ${esc(r.landscape.cls)} (stability score ${r.landscape.score}/100).` : '.'}</p>${svgHeat(r)}

<h2>Raw performance (in sample)</h2>
<table><tbody><tr><th>Sharpe</th><td>${f2(w.srAnn)}</td><th>Sortino</th><td>${f2(w.sortinoAnn)}</td><th>Calmar</th><td>${f2(w.calmar)}</td></tr>
<tr><th>CAGR</th><td>${pct(w.cagr)}</td><th>Volatility</th><td>${pct(w.vol)}</td><th>Max drawdown</th><td>${pct(w.mdd)}</td></tr>
<tr><th>Hit rate</th><td>${pct(w.hitRate)}</td><th>Skew / kurtosis</th><td>${f2(w.skew)} / ${f2(w.kurt)}</td><th>Lo (2002) Sharpe</th><td>${f2(r.winner.lo.srAnnLo)}</td></tr></tbody></table>
${r.alpha ? `<p>Against the equal-weight market: beta ${f2(r.alpha.beta)}, alpha ${pct(r.alpha.alphaAnn)} a year, Newey-West t ${f2(r.alpha.tAlpha)} (not adjusted for the search).</p>` : ''}

<h2>Transaction costs</h2>
${r.costModel && r.costModel.modelled ? `<p>Cost model per unit of turnover: commission ${r.costModel.commission} bps, exchange fees ${r.costModel.fees} bps, half-spread ${(r.costModel.spread / 2).toFixed(2)} bps, slippage ${r.costModel.slippage} bps, market impact ${r.costModel.impact} bps (square-root law at ${(r.costModel.participation * 100).toFixed(3)}% participation). Total ${r.costModel.total} bps.</p>` : ''}
${r.costs ? `<p>Gross Sharpe ${f2(r.grossSR)}; after ${r.cfg.costBps} bps per unit turnover (${f2(w.turnover)}× a year): ${f2(w.srAnn)}, a drag of ${pct(w.costDrag, 2)} a year. Approximate break-even: the Sharpe reaches zero near ${Number.isFinite(r.costs.breakEvenSharpe.at) ? r.costs.breakEvenSharpe.at.toFixed(0) + ' bps' : 'beyond 100 bps'}; significance (DSR 95%) is lost ${r.costs.breakEvenDSR.below ? 'already at zero cost' : Number.isFinite(r.costs.breakEvenDSR.at) ? 'near ' + r.costs.breakEvenDSR.at.toFixed(0) + ' bps' : 'beyond 100 bps'}.</p>${svgLines(r.costs.rows.map(x => x.bps), [{ name: 'winner Sharpe', y: r.costs.rows.map(x => x.winnerSR), color: INK }, { name: 'best at each cost', y: r.costs.rows.map(x => x.bestSR), color: MUTE, dash: true }], 640, 160, [{ y: 0, color: RED, label: '0' }])}` : '<p>Uploaded returns are taken as net of costs; they cannot be re-priced.</p>'}

${r.costs && r.costs.rows[0].evidence ? `<h3>Evidence by cost level</h3><table><thead><tr><th>Cost (bps/turnover)</th><th>Sharpe</th><th>DSR</th><th>Evidence</th></tr></thead><tbody>${r.costs.rows.map(x => `<tr${x.current ? ' style="font-weight:600"' : ''}><td>${x.bps}${x.current ? ' (current)' : ''}</td><td>${f2(x.winnerSR)}</td><td>${pct(x.dsr)}</td><td>${x.evidence}</td></tr>`).join('')}</tbody></table><p><small>STRONG: DSR ≥ 95%; CONDITIONAL: 80–95%; WEAK: 50–80% with a positive Sharpe; FAILS otherwise. Computed from the actual results at each cost level.</small></p>` : ''}
${(() => { const money = v => !v ? 'no tested capital' : v >= 1e9 ? '$' + +(v / 1e9).toFixed(1) + 'bn' : v >= 1e6 ? '$' + +(v / 1e6).toFixed(1) + 'm' : '$' + Math.round(v / 1e3) + 'k'; return r.capacity ? `<h2>Capacity (model-based estimate)</h2><p>${esc(r.capacity.note)} Net Sharpe halves near ${money(r.capacity.halfSharpeCapital)} and reaches zero near ${money(r.capacity.zeroSharpeCapital)}.</p><table><thead><tr><th>Capital</th><th>Net Sharpe</th><th>Net return/yr</th><th>Costs/yr</th><th>Impact/yr</th><th>Turnover</th><th>Max DD</th><th>Capped trades</th></tr></thead><tbody>${r.capacity.rows.map(x => `<tr${x.current ? ' style="font-weight:600"' : ''}><td>${money(x.capital)}</td><td>${f2(x.sharpe)}</td><td>${pct(x.netReturn)}</td><td>${pct(x.costPctYr, 2)}</td><td>${pct(x.impactPctYr, 2)}</td><td>${f2(x.turnover)}×</td><td>${pct(x.mdd)}</td><td>${pct(x.cappedShare, 0)}</td></tr>`).join('')}</tbody></table>` : ''; })()}

<h2>Selection adjustment</h2>
<table><thead><tr><th>Method</th><th>Adjusted p</th><th>Haircut Sharpe</th><th>Assumes</th></tr></thead><tbody>
<tr><td>Bootstrap max-Sharpe (correlation-aware)</td><td>${p3(r.haircut.bootstrap.pAdj)}</td><td>${f2(r.haircut.bootstrap.srAnn)}</td><td>stationary, weakly dependent returns</td></tr>
<tr><td>BHY, independent tests</td><td>${p3(r.haircut.bhy.pAdj)}</td><td>${f2(r.haircut.bhy.srAnn)}</td><td>${nf(d.central.n)} independent tests</td></tr>
<tr><td>Bonferroni, independent tests</td><td>—</td><td>${f2(r.haircut.bonferroni.srAnn)}</td><td>${nf(d.central.n)} independent tests</td></tr>
${r.stepdown ? `<tr><td>Step-down bootstrap (Romano–Wolf)</td><td>${p3(r.stepdown.pWinner)}</td><td>—</td><td>stationary returns; ${r.stepdown.nSignificant} variant(s) significant at 5%</td></tr>` : ''}</tbody></table>
${r.agreement ? `<p>Multiple-testing agreement: <b>${esc(r.agreement.state)}</b> (${r.agreement.rows.map(x => `${esc(x.label)} ${x.sig ? 'significant' : 'not significant'}`).join('; ')}).</p>` : ''}
<p>Bias correction: with no skill, the best of these variants beats its own true Sharpe by ${f2(r.inflationAnn)} on average (bootstrap).</p>${svgHist(r.bootstrap.nullMax, [{ x: w.srAnn, color: RED, label: 'winner ' + f2(w.srAnn) }])}

<h2>Deflated Sharpe ratio</h2>
<p>Production method: PSR against the exact expected maximum of N i.i.d. normal Sharpe estimates, V = ${f2(r.variance.used)} annualised (cross-sectional ${f2(r.variance.cross)}, null ${f2(r.variance.null)}). Central DSR ${pct(d.central.dsr)} with luck benchmark ${f2(d.central.sr0Ann)}; the paper's closed-form approximation at the same N gives benchmark ${f2(r.dsrPaper.sr0Ann)} and DSR ${pct(r.dsrPaper.dsr)}. The exact integral is used for every decision; the approximation is shown so the difference is visible, never switched silently. Minimum track record: ${yrs(r.minTRL)} to beat zero, ${yrs(r.minTRLdefl)} to beat the luck benchmark.</p>
${svgLines(sens.grid.map(z => Math.log10(z.n)), [{ name: 'DSR against log10 N', y: sens.grid.map(z => z.dsr), color: INK }], 640, 150, [{ y: 0.95, color: GRN, label: '95%' }])}

<h2>PBO</h2>
<p>PBO measures instability caused by selecting among variants; it is not an independent test for an economic edge. CSCV, ${r.cscv.S} blocks of ${r.cscv.blockLen} (${r.cscv.splits.toLocaleString('en-US')} splits), by ${esc(r.selection.name)}: PBO ${pct(r.cscv.pbo)}; out-of-sample loss in ${pct(r.cscv.pLoss)} of splits; slope ${f2(r.cscv.reg.slope)}.</p>
${r.pboCompare ? `<table><thead><tr><th>Design</th><th>Purge</th><th>Embargo</th><th>PBO</th><th>In-sample data removed</th></tr></thead><tbody>${r.pboCompare.designs.map(x => `<tr><td>${esc(x.label)}</td><td>${x.purge}</td><td>${x.embargo}</td><td>${pct(x.pbo)}</td><td>${pct(x.trimmedShare)}</td></tr>`).join('')}</tbody></table><p>${r.pboCompare.disagree ? '<b>The PBO conclusion changes with the design.</b>' : 'The conclusion (PBO above or below 50%) is the same under every design.'} Purging removes in-sample observations next to each test block; the embargo removes a further stretch after each test block. Test blocks are never trimmed.</p>` : ''}

<h2>Reality Check</h2><p>White (2000): statistic ${f2(r.rc.stat)}, p ${p3(r.rc.p)}. Null: no variant has a positive mean return over cash. ${r.bootstrap.B} stationary-bootstrap resamples, mean block ${r.bootstrap.block}, seed ${r.bootstrap.seed}.</p>
<h2>SPA</h2><p>Hansen (2005): statistic ${f2(r.spa.stat)}, consistent p ${p3(r.spa.pConsistent)} (liberal ${p3(r.spa.pLower)}, conservative ${p3(r.spa.pUpper)}). Known weakness: over-rejects on short-volatility-like negative skew (calibration).</p>

<h2>Effective trials</h2><p>Effective trials is an estimate, not an observable fact.</p>
<table><thead><tr><th>Estimate</th><th>N</th><th>Luck benchmark</th><th>DSR</th><th>Reading</th></tr></thead><tbody>${effRows}</tbody></table>

<h2>Robustness</h2>
<table><thead><tr><th>Selected by</th><th>Winner</th><th>IS</th><th>Adjusted</th><th>OOS</th><th>DSR</th><th>Verdict</th></tr></thead><tbody>${r.robustness.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.label)}</td><td>${f2(x.srAnn)}</td><td>${f2(x.adjSR)}</td><td>${x.oosSR === null ? '—' : f2(x.oosSR)}</td><td>${pct(x.dsr)}</td><td>${esc(x.reading)}</td></tr>`).join('')}</tbody></table>
<p>Metric agreement ${pct(r.metricAgreement, 0)}.${r.walkForward ? ` Walk-forward with yearly re-selection: Sharpe ${f2(r.walkForward.srAnn)} over ${(r.walkForward.n / r.ppy).toFixed(1)} years.` : ''}</p>
${rolling ? svgLines(xr, [{ name: 'rolling Sharpe', y: rolling.sharpe, color: INK }], 640, 150, [{ y: 0, color: MUTE }]) : ''}

${extra.families ? `<h2>Strategy families</h2><p>${esc(extra.families.note)}</p><table><thead><tr><th>Family</th><th>N</th><th>Winner</th><th>Sharpe</th><th>OOS</th><th>DSR own family</th><th>DSR all families</th><th>PBO</th></tr></thead><tbody>${extra.families.families.map(f => `<tr><td>${esc(f.name)}</td><td>${f.N}</td><td>${esc(f.winner.label)}</td><td>${f2(f.sharpe)}</td><td>${f.oosSR === null ? '—' : f2(f.oosSR)}</td><td>${pct(f.dsrOwn)}</td><td>${pct(f.dsrPooled)}</td><td>${f.pbo === null ? '—' : pct(f.pbo)}</td></tr>`).join('')}</tbody></table><p>Best overall: ${esc(extra.families.overall.label)}; pooled bootstrap max-Sharpe p ${p3(extra.families.overall.bootP)} over ${extra.families.pooled.N} variants (N_eff ${nf(extra.families.pooled.nEff)}).</p>` : ''}
${extra.portfolio ? `<h2>Portfolio-level overfitting</h2><p>Candidates: ${extra.portfolio.strategies.map(x => esc(x.label)).join(', ')}. Equal-weight Sharpe ${f2(extra.portfolio.equalWeight.srIS)} in sample (average single strategy ${f2(extra.portfolio.equalWeight.avgSR)}; diversification ratio ${f2(extra.portfolio.equalWeight.divRatio)}), ${extra.portfolio.equalWeight.srOOS === null ? '' : f2(extra.portfolio.equalWeight.srOOS) + ' out of sample'}. Choosing the best of ${extra.portfolio.search.combinations} combinations: Sharpe ${f2(extra.portfolio.search.best.srIS)}, naive PSR ${pct(extra.portfolio.search.best.psrNaive)}, DSR over the combinations ${pct(extra.portfolio.search.best.dsrCombos)}, DSR counting strategy selection too ${pct(extra.portfolio.search.best.dsrAll)}.</p>` : ''}
<h2>Regime analysis</h2>
${r.regimes ? `<p>Causal labels from the equal-weight market (trend ${r.regimes.rules.trendLookback} periods, volatility ${r.regimes.rules.volLookback}, crisis drawdown ${r.regimes.rules.crisisDrawdown * 100}%).</p>${svgBars(r.regimes.table.map(x => ({ label: `${x.regime} (${x.years.toFixed(1)} y)`, value: x.srAnn })))}` : '<p>Not available: needs the underlying prices.</p>'}

<h2>Monte Carlo null</h2>
${extra.universes ? `<p>${extra.universes.sims.toLocaleString('en-US')} alternate universes (N ${extra.universes.N}, T ${extra.universes.T}, ρ ${extra.universes.rho.toFixed(2)}, ${esc(extra.universes.dist)}, seed ${extra.universes.seed}): best-of-N P50 ${f2(extra.universes.quantiles.p50)}, P95 ${f2(extra.universes.quantiles.p95)}, P99 ${f2(extra.universes.quantiles.p99)}.${extra.universesLocate ? ` Your winner: ${(extra.universesLocate.percentile * 100).toFixed(1)}th percentile, p ${p3(extra.universesLocate.p)}.` : ''}</p>${svgHist(extra.universes.maxima, [{ x: w.srAnn, color: RED, label: 'your winner' }, { x: extra.universes.quantiles.p95, color: AMB, label: 'P95', dash: true }])}` : '<p>Alternate universes not run.</p>'}
${extra.nullResult && extra.nullCompare ? `<p>Research process replayed ${extra.nullResult.M} times on null markets (seed ${extra.nullResult.seed}): your winner at the ${(extra.nullCompare.percentile * 100).toFixed(1)}th percentile, p ${p3(extra.nullCompare.p)}.</p>${svgHist(extra.nullResult.winners, [{ x: w.srAnn, color: RED, label: 'your winner' }])}` : '<p>Research-process replay not run.</p>'}

<h2>Red-team results</h2>
${rt ? `<p>${rt.counts.pass} passed, ${rt.counts.warn} warnings, ${rt.counts.fail} failed, ${rt.counts['n/a']} not applicable.</p><ul class="checks">${rt.tests.map(t => `<li class="${t.status === 'n/a' ? 'na' : t.status}"><b>${mark(t.status)} ${esc(t.attack)}</b> — ${esc(t.value)}. ${esc(t.detail)} <small>Method: ${esc(t.method || '')} Rule: ${esc(t.rule)}.</small></li>`).join('')}</ul>` : '<p>The red-team attack was not run for this experiment.</p>'}

<h2>Lockbox</h2>
<p>${r.split.nLock ? (lb.sealed ? `Sealed. Preview only: periods ${lb.preview.startPeriod}–${lb.preview.endPeriod}, data hash <code>${esc(lb.preview.dataHash)}</code>. The final test has not been run.` : `Opened: Sharpe ${f2(lb.srAnn)}, ${(lb.rankPct * 100).toFixed(0)}th percentile of variants, PSR ${pct(lb.psr0)}, data hash <code>${esc(lb.preview.dataHash)}</code>.`) : 'No lockbox in this design.'}</p>
<ul class="checks">${r.checks.map(c => `<li class="${c.status}"><b>${mark(c.status)} ${esc(c.title)}</b> — ${esc(c.detail)}</li>`).join('')}</ul>

<h2>Out-of-sample results</h2>
<p>${r.oos ? `${r.oos.years.toFixed(1)} years: Sharpe ${f2(r.oos.srAnn)}, ${(r.oos.rankPct * 100).toFixed(0)}th percentile among variants (median ${f2(r.oos.medianSR)}), PSR ${pct(r.oos.psr0)}. Standard error of a ${r.oos.years.toFixed(1)}-year Sharpe ≈ ${f2(1 / Math.sqrt(r.oos.years))}.` : 'No out-of-sample period.'}</p>

${au && au.rows ? `<h2>Auditor checklist</h2><table><tbody>${au.rows.map(x => `<tr><th>${esc(x.label)}</th><td><b>${esc(x.status)}</b></td><td>${esc(x.why)}</td></tr>`).join('')}</tbody></table><p><b>${esc(au.verdict)}</b>: ${esc(au.why)}</p>` : ''}
${extra.modelRisk ? `<h2>Model risk</h2><table><thead><tr><th>Item</th><th>Severity</th><th>Assumption</th><th>Here</th></tr></thead><tbody>${extra.modelRisk.rows.map(x => `<tr><td>${esc(x.label)}</td><td>${esc(x.severity)}</td><td>${esc(x.assumption)}</td><td>${esc(x.here)} ${esc(x.depends)}</td></tr>`).join('')}</tbody></table><p><b>${esc(extra.modelRisk.statement)}</b></p>` : ''}
<h2>Limitations</h2><ul>
<li>Only disclosed search is corrected for; undisclosed search makes every adjusted number optimistic.</li>
<li>Annualisation assumes i.i.d. returns; the Lo-adjusted Sharpe is reported for reference only.</li>
<li>DSR assumes N independent normal Sharpe estimates; which N to use is an estimate (section 14).</li>
<li>Reality Check and SPA test mean returns against cash, not the selection metric; SPA over-rejects under heavy negative skew.</li>
<li>CSCV blocks are contiguous; purged and embargoed designs are reported alongside, with purge and embargo lengths that are judgemental. PBO is not a test of edge.</li>
<li>The research degrees-of-freedom inventory and the credibility scores are bookkeeping indices, not statistical quantities.</li>
<li>Family-level and portfolio-level corrections cover the families and combinations this tool evaluated, not ideas tried elsewhere.</li>
<li>Regime labels, landscape classes and red-team rules use documented but judgemental thresholds.</li>
<li>The execution and capacity model is a model: square-root impact with stated ADV, constant liquidity, fixed financing and borrow rates. Capacity figures are model-based estimates, not observed market facts.</li>
<li>Fundamental strategies need external fundamental data; none is generated or imputed.</li>
${r.cfg.source === 'synthetic' ? '<li>Data is simulated: results describe the method, not a market.</li>' : ''}</ul>

<h2>Reproducibility</h2>
<p>Experiment <code>${esc(rec.id)}</code> · result digest <code>${esc(rec.digest)}</code> · record integrity <code>${esc(rec.integrity)}</code> · software v${esc(r.version)} · methodology ${esc(r.methodology)} · seeds: market ${esc(rec.seeds.market)}, bootstrap ${esc(rec.seeds.bootstrap)}. Re-running this configuration on the same data reproduces the digest exactly.${extra.reproduced === true ? ' <b>Verified in this session.</b>' : ''}</p>
${extra.lineage ? `<h3>Research lineage</h3><table><thead><tr><th>Stage</th><th>Status</th><th>Hash</th></tr></thead><tbody>${extra.lineage.nodes.map(n => `<tr><td>${esc(n.label)}</td><td>${esc(n.status)}</td><td><code>${esc(n.hash.slice(0, 16))}…</code></td></tr>`).join('')}</tbody></table><p><small>${esc(extra.lineage.note)}</small></p>` : ''}
<h3>Verdict rules applied</h3>
<table><thead><tr><th>Condition</th><th>Value</th><th>Needed</th><th>Result</th></tr></thead><tbody>${r.verdict.rules.map(x => `<tr><td>${esc(x.label)}</td><td>${esc(x.value)}</td><td>${esc(x.need)}</td><td>${x.pass === null ? 'pending' : x.pass ? 'pass' : 'fail'}</td></tr>`).join('')}</tbody></table>
<p class="lead"><b>${esc(r.verdict.label)}.</b> ${esc(r.verdict.epistemic.text)}</p>
</div>`;
    // Sections are numbered at render time, so optional sections (families, portfolio, auditor) never leave gaps.
    return body.replace(/<h2>/g, () => `<h2>${++sec}. `);
  }

  const REPORT_CSS = `.olr{font:15px/1.55 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:900px;margin:0 auto;padding:28px 20px;background:#fff}
.olr h1{font-size:28px;line-height:1.1;margin:6px 0 10px}.olr h2{font-size:18px;margin:28px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}.olr h3{font-size:15px;margin:16px 0 6px}
.olr .k{color:#666;font-size:12px;margin:0;font-family:ui-monospace,Menlo,monospace}.olr .lead{font-size:16px}.olr small{color:#666;font-size:12px}
.olr table{border-collapse:collapse;width:100%;margin:8px 0;font-variant-numeric:tabular-nums;font-size:14px}.olr th,.olr td{border-bottom:1px solid #e3e3e3;padding:5px 8px;text-align:left;vertical-align:top}
.olr thead th{border-bottom:2px solid #1a1a1a;font-weight:600;font-size:12px}.olr .tri td{font-size:16px;font-weight:600}.olr td.n{text-align:right}
.olr code{background:#f2f2f2;padding:1px 4px;font-size:12px;overflow-wrap:anywhere}.olr .checks{padding-left:18px}.olr .checks .fail b{color:#b3261e}.olr .checks .warn b{color:#8a5a00}.olr .checks .pass b{color:#1f7a55}
.olr svg{display:block;margin:8px 0;font-family:ui-monospace,Menlo,monospace}
@media(max-width:640px){.olr{padding:18px 12px;font-size:14px}.olr table{display:block;overflow-x:auto;font-size:12px}.olr .tri td{font-size:14px}.olr h1{font-size:22px}}`;

  function reportHTML(r, extra = {}) {
    const rec = experimentRecord(r, extra);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Overfit Lab audit ${esc(rec.id)}</title><meta name="overfit-lab-integrity" content="${esc(rec.integrity)}"><style>body{margin:0;background:#fff}${REPORT_CSS}</style></head><body>${reportBody(r, extra)}<script type="application/json" id="experiment">${JSON.stringify(rec).replace(/</g, '\\u003c')}</script></body></html>`;
  }

  return { SCHEMA, canonicalConfig, experimentId, resultDigest, experimentRecord, variantsCSV, reportBody, reportHTML, REPORT_CSS, localISO };
});
