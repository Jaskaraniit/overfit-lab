/* ui/views-robust.js — Robustness sections: red team, strategy families,
 * portfolio-level overfitting, regimes and rolling analysis, execution costs,
 * selection metrics. */
'use strict';
(() => {
  const { esc, f2, pct, p3, nf, C, ui, st } = OL;
  const $ = id => document.getElementById(id);
  const ICON = { pass: '✓', warn: '⚠', fail: '✗', 'n/a': '·' };

  // ================================================================== red team
  OL.view('redteam', {
    title: 'Attack this research', group: 'Robustness', research: false,
    badge: () => { const r = OL.ctx().redTeam; return r ? { t: `${r.counts.fail}✗ ${r.counts.warn}⚠`, c: r.counts.fail ? 'bad' : r.counts.warn ? 'warn' : 'good' } : { t: 'not run', c: '' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('07', 'Robustness', 'Attack this research') + ui.needRun();
      const rt = c.redTeam;
      const list = rt ? rt.tests.map(t => `<article class="atk" data-s="${t.status === 'n/a' ? 'na' : t.status}"><span class="ic" aria-hidden="true">${ICON[t.status]}</span><h4>${esc(t.attack)} <span class="sr">${t.status}</span></h4><span class="val">${esc(t.value)}</span>
          <div class="body">${esc(t.detail)}<dl><dt>Method</dt><dd>${esc(t.method || '—')}</dd><dt>Rule</dt><dd>${esc(t.rule)}</dd></dl></div></article>`).join('') : '';
      return ui.head('07', 'Robustness', 'Attack this research', 'Twenty deliberate attempts to break the result: perturb it, re-price it, re-time it, remove its best year, move it to another universe, re-count the search. Each attack states its method and its pass, warning and fail conditions before the result.') +
        ui.guide({ look: 'The outcome of each attack on the selected winner, with the rule that decided it.', why: 'In-sample statistics cannot reveal fragility to perturbation, costs, regimes, time order or universe.',
          conclude: rt ? (rt.counts.fail ? `<b class="bad">${rt.counts.fail} attack${rt.counts.fail > 1 ? 's' : ''} broke the result</b>: ${rt.tests.filter(t => t.status === 'fail').map(t => esc(t.attack.toLowerCase())).join(', ')}.` : rt.counts.warn ? `No attack broke it; ${rt.counts.warn} raised warnings.` : 'The result survived every applicable attack. That is necessary, not sufficient.') : 'Not attacked yet.',
          assume: 'Rules have documented, judgemental thresholds; attacks re-use the same seeds, so they are reproducible.', invalidate: 'In-sample attacks cannot detect selection luck on their own: only the search-size, trial-count, shuffled-time and alternate-universe attacks confront the search itself.' }) +
        `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><button class="btn attack" data-act="redteam">ATTACK THIS RESEARCH</button>
          ${rt ? `<div class="tally" role="group" aria-label="Attack summary"><div><span>PASSED</span><b class="good">${rt.counts.pass}</b></div><div><span>WARNINGS</span><b class="warn">${rt.counts.warn}</b></div><div><span>FAILED</span><b class="bad">${rt.counts.fail}</b></div><div><span>N/A</span><b class="mute">${rt.counts['n/a']}</b></div></div>` : '<span class="mute">Runs in a background worker; about 2–6 seconds.</span>'}</div>` +
        (rt ? `<div class="g g46">${ui.panel('Attack results', ui.chart('rtC', 'Red-team attack results', 'tall'), ui.exp('rtC'))}${ui.panel('Attacks', list)}</div>` : '');
    },
    draw(c) {
      const rt = c.redTeam; if (!rt || !$('rtC')) return; const T = C.theme;
      const val = s => s === 'pass' ? 1 : s === 'warn' ? 0.5 : s === 'fail' ? 0.05 : 0;
      C.bars($('rtC'), { rows: rt.tests.map(t => ({ label: t.attack.replace(/ \(.*\)/, ''), value: val(t.status), color: t.status === 'pass' ? C.alpha(T.good, 0.75) : t.status === 'warn' ? C.alpha(T.warn, 0.8) : t.status === 'fail' ? T.bad : C.alpha(T.mute, 0.3), sub: `${t.status.toUpperCase()} · ${t.value}` })), fmt: v => v >= 1 ? 'pass' : v >= 0.5 ? 'warn' : v > 0 ? 'fail' : 'n/a' });
    },
  });

  // ================================================================== strategy families
  OL.view('families', {
    title: 'Strategy families', group: 'Robustness', research: false,
    badge: () => { const f = OL.ctx().families; return f ? { t: pct(f.overall.dsrPooled), c: f.overall.dsrPooled >= 0.95 ? 'good' : 'warn' } : null; },
    render(c) {
      const R = st.R; if (!R) return ui.head('08', 'Robustness', 'Strategy families') + ui.needRun();
      const F = c.families;
      const can = R.dataset.kind === 'synthetic' || R.dataset.kind === 'prices';
      const rows = F ? F.families.map(f => `<tr${f.key === F.overall.family ? ' class="hl"' : ''}><td>${esc(f.name)}</td><td class="n">${f.N}</td><td>${esc(f.winner.label)}</td><td class="n">${f2(f.sharpe)}</td><td class="n">${f2(f.sortino)}</td><td class="n">${f2(f.calmar)}</td><td class="n">${pct(f.cagr, 1)}</td><td class="n">${pct(f.mdd, 1)}</td><td class="n">${f2(f.turnover)}</td><td class="n">${f.oosSR === null ? '—' : f2(f.oosSR)}</td><td class="n">${pct(f.dsrOwn, 1)}</td><td class="n"><b>${pct(f.dsrPooled, 1)}</b></td><td class="n">${pct(f.dsrPooledNull, 1)}</td><td class="n">${f.pbo === null ? '—' : pct(f.pbo)}</td><td class="n">${f.stability ?? '—'}</td></tr>`) : [];
      return ui.head('08', 'Robustness', 'Strategy family comparison', 'Moving-average trend, time-series momentum, mean reversion and volatility timing, swept on the same data. <b>Selecting the best family after testing several is itself multiple testing</b>, so every family winner is deflated twice: by its own family\'s search and by all families pooled.') +
        ui.guide({ look: 'The winner of each family on the same in-sample period, its out-of-sample result and its significance with and without counting the other families.', why: 'Researchers rarely report the families that failed. Counting them is the difference between a discovery and a selection.',
          conclude: F ? `Best overall: <b>${esc(F.overall.label)}</b>. Deflated by its own family: ${pct(F.overall.dsrOwn, 1)}; by all ${F.pooled.N} variants: ${pct(F.overall.dsrPooled, 1)}; pooled bootstrap p ${p3(F.overall.bootP)}.` : 'Run the comparison.',
          assume: 'Four families implemented here; value and fundamental families need data this tool does not have.', invalidate: 'Families tried outside this tool; families that differ genuinely in true Sharpe make the cross-sectional variance (and so the pooled DSR) very strict.' }) +
        (can ? `<div><button class="btn pri" data-act="families">${F ? 'Re-run' : 'Run'} family comparison</button></div>` : ui.empty('Family comparison needs prices or simulated data (uploaded variant returns have no families).')) +
        (F ? ui.panel('Families', ui.table(['Family', { t: 'N', n: 1 }, 'Winner', { t: 'Sharpe', n: 1 }, { t: 'Sortino', n: 1 }, { t: 'Calmar', n: 1 }, { t: 'CAGR', n: 1 }, { t: 'Max DD', n: 1 }, { t: 'Turnover', n: 1 }, { t: 'OOS', n: 1 }, { t: 'DSR own', n: 1 }, { t: 'DSR pooled', n: 1 }, { t: 'DSR pooled, null V', n: 1 }, { t: 'PBO', n: 1 }, { t: 'Stability', n: 1 }], rows) + `<p class="note">${esc(F.varianceNote)}</p>`) +
          `<div class="g g2">${ui.panel('In-sample vs out-of-sample Sharpe by family', ui.chart('fBars', 'Family winners: in-sample and out-of-sample Sharpe'), ui.exp('fBars'))}
          ${ui.panel('Family-level multiple testing', `<dl class="kv"><dt>Variants pooled</dt><dd>${F.pooled.N} (N_eff ${nf(F.pooled.nEff)}, range ${nf(F.pooled.aggressive)}–${nf(F.pooled.conservative)})</dd><dt>Overall winner</dt><dd>${esc(F.overall.label)} (Sharpe ${f2(F.overall.sharpe)})</dd><dt>DSR, own family only</dt><dd>${pct(F.overall.dsrOwn, 1)}</dd><dt>DSR, all families</dt><dd>${pct(F.overall.dsrPooled, 1)} (null variance: ${pct(F.overall.dsrPooledNull, 1)})</dd><dt>Pooled bootstrap p</dt><dd>${p3(F.overall.bootP)} (B ${F.overall.B}, block ${F.overall.block})</dd></dl><p class="note">${esc(F.note)}</p>`)}</div>` : '');
    },
    draw(c) {
      const F = c.families; if (!F || !$('fBars')) return; const T = C.theme;
      const rows = []; for (const f of F.families) { rows.push({ label: f.short + ' IS', value: f.sharpe, color: C.alpha(T.ink, 0.6), sub: f.winner.label }); rows.push({ label: f.short + ' OOS', value: f.oosSR ?? 0, color: (f.oosSR ?? 0) >= 0 ? C.alpha(T.good, 0.8) : C.alpha(T.bad, 0.8), sub: 'out of sample' }); }
      C.bars($('fBars'), { rows });
    },
  });

  // ================================================================== portfolio
  OL.view('portfolio', {
    title: 'Portfolio overfitting', group: 'Robustness', research: false,
    badge: () => { const p = OL.ctx().portfolio; return p ? { t: pct(p.search.best.dsrAll), c: p.search.best.dsrAll >= 0.95 ? 'good' : 'warn' } : null; },
    render(c) {
      const R = st.R; if (!R) return ui.head('09', 'Robustness', 'Portfolio-level overfitting') + ui.needRun();
      const P = c.portfolio, can = R.dataset.kind === 'synthetic' || R.dataset.kind === 'prices';
      return ui.head('09', 'Robustness', 'Portfolio-level overfitting', 'Combining strategies is another place to overfit. This section builds a set of candidate strategies, shows how they co-move, and charges the best combination for every combination that could have been chosen.') +
        ui.guide({ look: 'Candidate strategies (each family\'s winner plus distinct clusters of the current search), their correlations and clusters, the equal-weight portfolio and the best of all equal-weight combinations.',
          why: 'Picking the best subset of strategies in sample is a search over 2^K − 1 portfolios on top of the search that produced the strategies.',
          conclude: P ? `Equal weight: Sharpe ${f2(P.equalWeight.srIS)} in sample${P.equalWeight.srOOS === null ? '' : `, ${f2(P.equalWeight.srOOS)} out of sample`}. Best of ${P.search.combinations} combinations: naive PSR ${pct(P.search.best.psrNaive, 1)} → DSR ${pct(P.search.best.dsrAll, 1)} once strategy and combination selection are counted.` : 'Run the analysis.',
          assume: 'Equal-weight combinations, rebalanced every period; correlations estimated in sample.', invalidate: 'Optimised weights (a far larger search), unstable correlations, combinations tried elsewhere.' }) +
        (can ? `<div><button class="btn pri" data-act="portfolio">${P ? 'Re-run' : 'Run'} portfolio analysis</button></div>` : ui.empty('Needs prices or simulated data.')) +
        (P ? `<div class="g g2">${ui.panel('Strategy correlation matrix (cluster order)', ui.chart('poCorr', 'Correlation matrix of candidate strategies ordered by cluster', 'tall'), ui.exp('poCorr'))}
          ${ui.panel('Candidates and clusters', ui.table(['Strategy', 'Family', { t: 'Cluster', n: 1 }, { t: 'IS Sharpe', n: 1 }, { t: 'OOS', n: 1 }], P.order.map(q => P.strategies[q]).map(s => `<tr><td>${esc(s.label)}</td><td>${esc(s.family)}</td><td class="n">${s.cluster + 1}</td><td class="n">${f2(s.srAnn)}</td><td class="n">${s.oosSR === null ? '—' : f2(s.oosSR)}</td></tr>`)) + `<p class="note">Average-linkage clusters at correlation 0.5: ${P.clusters.length} cluster(s) among ${P.strategies.length} strategies.</p>`)}</div>
          <div class="g g2">${ui.panel('Diversification', `<dl class="kv"><dt>Equal-weight Sharpe (IS)</dt><dd>${f2(P.equalWeight.srIS)}</dd><dt>Average single strategy</dt><dd>${f2(P.equalWeight.avgSR)}</dd><dt>Diversification effect</dt><dd>${(P.equalWeight.effect >= 0 ? '+' : '') + f2(P.equalWeight.effect)} Sharpe</dd><dt>Diversification ratio</dt><dd>${f2(P.equalWeight.divRatio)} (average volatility ÷ portfolio volatility)</dd><dt>Max drawdown (IS)</dt><dd>${pct(P.equalWeight.mdd, 1)}</dd><dt>Out of sample</dt><dd>${P.equalWeight.srOOS === null ? '—' : f2(P.equalWeight.srOOS)}</dd></dl>` + ui.chart('poEq', 'Equal-weight portfolio cumulative log return', 'short'), ui.exp('poEq'))}
          ${ui.panel('Choosing the best combination', ui.chart('poHist', 'In-sample Sharpe of every equal-weight combination') + `<dl class="kv"><dt>Combinations</dt><dd>${P.search.combinations} (N_eff ${nf(P.search.nEff)})</dd><dt>Best</dt><dd>${esc(P.search.best.labels.join(' + '))}</dd><dt>Sharpe IS / OOS</dt><dd>${f2(P.search.best.srIS)} / ${P.search.best.srOOS === null ? '—' : f2(P.search.best.srOOS)}</dd><dt>Naive PSR</dt><dd>${pct(P.search.best.psrNaive, 1)}</dd><dt>DSR (combinations)</dt><dd>${pct(P.search.best.dsrCombos, 1)}</dd><dt>DSR (combinations × strategy search)</dt><dd><b>${pct(P.search.best.dsrAll, 1)}</b> with N_eff ${nf(P.search.nEff)} × ${nf(P.search.strategyNEff)}</dd></dl>`, ui.exp('poHist'))}</div>` : '');
    },
    draw(c) {
      const P = c.portfolio; if (!P || !$('poCorr')) return; const T = C.theme;
      const K = P.strategies.length, o = P.order;
      const cells = []; for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) cells.push({ i: a, j: K - 1 - b, v: P.corr[o[a] * K + o[b]], label: `${P.strategies[o[a]].label} × ${P.strategies[o[b]].label}` });
      C.heat($('poCorr'), { nx: K, ny: K, cells, xs: o.map(q => q + 1), ys: o.slice().reverse().map(q => q + 1), xLabel: 'strategy (numbered as in the table order)', yLabel: '', diverging: true, fmt: v => v.toFixed(2), tip: cc => `<div class="h">${esc(cc.label)}</div><div>ρ <b>${cc.v.toFixed(2)}</b></div>` });
      const ppy = st.R.ppy, n = P.equalWeight.curve.length, x = Array.from({ length: n }, (_, i) => i * (P.years / Math.max(1, n - 1)));
      C.line($('poEq'), { x, series: [{ name: 'equal weight', y: P.equalWeight.curve, color: T.accent, width: 2 }], xf: v => v.toFixed(1) + 'y', yf: v => v.toFixed(2), legend: false });
      C.hist($('poHist'), { values: P.search.distribution, marks: [{ x: P.search.best.srIS, label: 'best ' + f2(P.search.best.srIS), color: T.hot }, { x: P.equalWeight.srIS, label: 'all equal', color: T.mute, dash: true }], xf: v => v.toFixed(2) });
      void ppy;
    },
  });

  // ================================================================== regimes & rolling
  let rollW = 126;
  OL.view('regimes', {
    title: 'Regimes & rolling', group: 'Robustness', research: false,
    badge: () => st.R.regimes ? (() => { const neg = st.R.regimes.table.filter(x => x.years >= 1 && x.srAnn < 0).length; return { t: neg ? neg + ' neg' : 'all +', c: neg ? 'warn' : 'good' }; })() : null,
    render() {
      const R = st.R; if (!R) return ui.head('10', 'Robustness', 'Regimes & rolling analysis') + ui.needRun();
      const G = R.regimes;
      return ui.head('10', 'Robustness', 'Regime and rolling analysis', 'How the winner behaves in bull, bear, high- and low-volatility, crisis and recovery markets, and how its statistics move through time. Every regime label uses only information available at that time.') +
        ui.guide({ look: 'Performance by causal market regime and rolling statistics over a chosen window.', why: 'An edge that exists only in one regime, or that decayed years ago, is not the edge the headline number implies.',
          conclude: G ? (() => { const neg = G.table.filter(x => x.years >= 1 && x.srAnn < 0); return neg.length ? `Negative in ${neg.map(x => esc(x.regime)).join(', ')}.` : 'Positive in every regime with at least a year of data.'; })() : 'Needs the underlying prices.',
          assume: `Labels from the equal-weight market: trend = sign of the trailing ${G ? G.rules.trendLookback : 126}-period return; volatility vs the median of all earlier values; crisis = drawdown beyond ${G ? G.rules.crisisDrawdown * 100 : 20}%; recovery = ≥ ${G ? G.rules.recoveryDrawdown * 100 : 10}% below peak with a positive trailing ${G ? G.rules.recoveryLookback : 63}-period return.`, invalidate: 'Few years per regime (wide error bars); regimes defined differently; out-of-sample periods with new regimes.' }) +
        (G ? `<div class="g g2">${ui.panel('Performance by regime', ui.table(['Regime', { t: 'Years', n: 1 }, { t: 'Sharpe', n: 1 }, { t: 'CAGR', n: 1 }, { t: 'Max DD', n: 1 }, { t: 'Hit rate', n: 1 }, { t: 'Turnover', n: 1 }], G.table.map(x => `<tr><td>${esc(x.regime)}</td><td class="n">${x.years.toFixed(1)}</td><td class="n ${x.srAnn < 0 ? 'bad' : ''}">${f2(x.srAnn)}</td><td class="n">${pct(x.cagr, 1)}</td><td class="n">${pct(x.mdd, 1)}</td><td class="n">${pct(x.hit, 1)}</td><td class="n">${x.turnover === null ? '—' : f2(x.turnover)}</td></tr>`)) + '<p class="note">Regimes overlap (a period can be bear, high-vol and crisis at once). Includes out-of-sample data, and the lockbox once opened.</p>')}
          ${ui.panel('Sharpe by regime', ui.chart('rgBars', 'Winner Sharpe in each market regime'), ui.exp('rgBars'))}</div>` : ui.empty('Regimes need the underlying prices.')) +
        ui.panel('Rolling statistics', `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><span class="small mute">Window</span><div class="seg" id="rwSeg">${[63, 126, 252, 504].map(w => `<button data-w="${w}" aria-pressed="${rollW === w}">${w}</button>`).join('')}</div><span class="note" style="margin:0">Shaded: rolling Sharpe below zero (deterioration). Charts are linked: drag to zoom one, double-click to reset.</span></div>
          <div class="g g2">${['rSharpe:Rolling Sharpe', 'rVol:Rolling volatility', 'rDD:Drawdown', 'rAlpha:Rolling alpha (annualised)', 'rBeta:Rolling beta', 'rHit:Rolling hit rate'].map(s => { const [id, l] = s.split(':'); return `<div><div class="tiny mute mono" style="margin-bottom:2px">${l.toUpperCase()} ${ui.exp(id)}</div>${ui.chart(id, l, 'short')}</div>`; }).join('')}</div>`) +
        (R.walkForward ? ui.panel('Walk-forward re-selection', `<p>Re-selecting the best variant every year on an expanding in-sample window and holding it for the next year: Sharpe <b>${f2(R.walkForward.srAnn)}</b> over ${(R.walkForward.n / R.ppy).toFixed(1)} years, ${R.walkForward.reselections} selections, ${R.walkForward.switches} changes of winner. ${R.alpha ? `Against the market: beta ${f2(R.alpha.beta)}, alpha ${pct(R.alpha.alphaAnn, 1)} a year, Newey–West t ${f2(R.alpha.tAlpha)}.` : ''}</p>`) : '');
    },
    bind(sec) { sec.querySelectorAll('#rwSeg button').forEach(b => b.addEventListener('click', () => { rollW = +b.dataset.w; OL.renderView('regimes'); })); },
    draw() {
      const R = st.R; if (!R) return; const T = C.theme;
      if (R.regimes && $('rgBars')) C.bars($('rgBars'), { rows: R.regimes.table.map(x => ({ label: `${x.regime} (${x.years.toFixed(1)}y)`, value: x.srAnn, color: x.srAnn >= 0 ? C.alpha(T.good, 0.75) : C.alpha(T.bad, 0.8) })) });
      const s = R.series, W = Math.min(rollW, Math.floor(s.ret.length / 3));
      const ro = OFResearch.rolling(s.ret, s.mkt, s.turn, W, R.ppy);
      const n = s.ret.length, x = Array.from({ length: n }, (_, i) => i / R.ppy);
      const bands = [];
      let a = null; for (let i = 0; i < n; i++) { const neg = ro.sharpe[i] !== null && ro.sharpe[i] < 0; if (neg && a === null) a = i; if ((!neg || i === n - 1) && a !== null) { bands.push({ x0: a / R.ppy, x1: i / R.ppy, color: C.alpha(T.bad, 0.07) }); a = null; } }
      bands.push({ x0: s.nIS / R.ppy, x1: (s.nIS + s.nOOS + s.nLockShown) / R.ppy, color: C.alpha(T.cool, 0.06), label: 'unseen' });
      const ids = ['rSharpe', 'rVol', 'rDD', 'rAlpha', 'rBeta', 'rHit'];
      const charts = ids.map(id => $(id)).filter(Boolean);
      const group = () => charts;
      const mk = (id, y, f, color, hl) => { const cv = $(id); if (!cv) return; cv._group = group; C.line(cv, { x, series: [{ name: id, y, color, width: 1.6 }], bands, hlines: hl, xf: v => v.toFixed(1) + 'y', yf: f, brush: true, legend: false }); };
      mk('rSharpe', ro.sharpe, v => v.toFixed(1), T.accent, [{ y: 0, color: T.mute }]);
      mk('rVol', ro.vol, v => (v * 100).toFixed(0) + '%', T.cool);
      mk('rDD', ro.dd.map(v => -v), v => (v * 100).toFixed(0) + '%', T.bad, [{ y: 0, color: T.mute }]);
      mk('rAlpha', ro.alpha, v => (v * 100).toFixed(0) + '%', T.good, [{ y: 0, color: T.mute }]);
      mk('rBeta', ro.beta, v => v.toFixed(2), T.ink, [{ y: 0, color: T.mute }]);
      mk('rHit', ro.hit, v => (v * 100).toFixed(0) + '%', T.hot, [{ y: 0.5, color: T.mute, dash: true }]);
    },
  });

  // ================================================================== costs
  const COSTF = [
    ['commission', 'Commission (bps of traded value)', 0, 20, 0.1], ['fees', 'Exchange & regulatory fees (bps)', 0, 5, 0.05], ['spread', 'Quoted spread (bps; half is paid)', 0, 50, 0.1],
    ['slippage', 'Slippage vs. decision price (bps)', 0, 20, 0.1], ['impactK', 'Impact coefficient k (√-law)', 0, 2, 0.01],
    ['capital', 'Capital ($)', 1e4, 1e11, 1e4], ['adv', 'Average daily traded value per asset ($)', 1e5, 1e12, 1e5],
    ['participationLimit', 'Max participation (share of ADV per period)', 0.001, 1, 0.001], ['positionLimit', 'Position limit (share of ADV)', 0.001, 10, 0.001],
    ['financingBps', 'Financing on long exposure (bps/yr)', 0, 2000, 1], ['borrowBps', 'Borrow fee on shorts (bps/yr)', 0, 5000, 1],
    ['cashRate', 'Interest on idle cash (bps/yr)', 0, 2000, 1], ['borrowAvailability', 'Borrow availability (share of shorts)', 0, 1, 0.05],
  ];
  const money = v => !Number.isFinite(v) || v === null ? '—' : v >= 1e9 ? '$' + (v / 1e9).toFixed(v >= 1e10 ? 0 : 1) + 'bn' : v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'm' : '$' + (v / 1e3).toFixed(0) + 'k';
  const EVC = { STRONG: 'good', CONDITIONAL: 'cool', WEAK: 'warn', FAILS: 'bad' };
  OL.view('costs', {
    title: 'Execution & capacity', group: 'Robustness', research: false,
    badge: () => { const K = st.R && st.R.costs; if (!K) return null; const cur = K.rows.reduce((a, x) => x.bps <= K.currentBps + 1e-9 ? x : a, K.rows[0]); return { t: cur.evidence.toLowerCase(), c: { STRONG: 'good', CONDITIONAL: '', WEAK: 'warn', FAILS: 'bad' }[cur.evidence] }; },
    render() {
      const R = st.R; if (!R) return ui.head('11', 'Robustness', 'Execution reality and capacity') + ui.needRun();
      const K = R.costs, M = R.costModel || {}, cm = { ...OFEngine.EXEC_DEFAULTS, ...(OL.cfg.costModel || {}) }, Cp = R.capacity;
      const be = K ? K.breakEvenSharpe : null, bd = K ? K.breakEvenDSR : null;
      const bt = b => b.below ? 'already at zero cost' : Number.isFinite(b.at) ? `≈ ${b.at.toFixed(0)} bps` : 'beyond 100 bps';
      const regime = M.regime === 'dynamic' ? 'the dynamic execution model' : M.regime === 'static' ? 'the v4 static cost model' : `a single linear cost of ${R.cfg.costBps} bps`;
      return ui.head('11', 'Robustness', 'Execution reality and capacity', 'Commission, fees, half the spread, slippage, square-root market impact, financing, borrow and liquidity limits. The stress curve re-prices the fixed winner from 0 to 100 bps; the capacity curve re-runs it at increasing capital.') +
        ui.guide({ look: 'Where the evidence weakens as costs rise, what each cost component takes, and how the winner behaves as capital grows.', why: 'High-turnover winners often exist only at zero cost and small size. Real costs are uncertain and grow with size.',
          conclude: K ? `This run uses ${regime}: ${f2(M.effectiveBps)} bps per unit of turnover on average. Break-even (Sharpe 0) ${bt(be)}; the 95% DSR threshold is lost ${bt(bd)}.${Cp ? ` Modelled net Sharpe halves near ${money(Cp.halfSharpeCapital)} and reaches zero near ${money(Cp.zeroSharpeCapital)}.` : ''}` : 'Uploaded returns are taken as net of costs and cannot be re-priced.',
          assume: 'Impact = k·σ·√(participation)·trade, with σ the asset\'s trailing volatility and participation = capital × trade / ADV. Trades above the participation limit are filled over several periods. Financing applies to long exposure, borrow to short exposure, cash interest to idle capital.', invalidate: 'Liquidity that disappears in stress, impact steeper than the square-root law, borrow recalls, or fees that change with venue and size.' }) +
        (K ? `<div class="evstrip" role="list" aria-label="Evidence level by cost">${K.rows.map(r => `<div role="listitem" class="ev ${EVC[r.evidence]}${r.current ? ' cur' : ''}" title="${r.bps} bps: ${r.evidence}, Sharpe ${f2(r.winnerSR)}, DSR ${pct(r.dsr, 1)}"><b>${r.bps}</b><span>${r.evidence === 'CONDITIONAL' ? 'COND.' : r.evidence}</span></div>`).join('')}</div>
          <p class="note">Break-even evidence levels, computed from the actual results at each cost: STRONG DSR ≥ 95% · CONDITIONAL (COND.) 80–95% · WEAK 50–80% with a positive Sharpe · FAILS otherwise. Effective current cost ${f2(K.currentBps)} bps.</p>
          <div class="g g64">${ui.panel('Cost stress curve', ui.chart('cs', 'Winner Sharpe from 0 to 100 bps', 'short') + ui.chart('csD', 'Winner deflated Sharpe from 0 to 100 bps', 'short') + ui.exp('cs'))}
          ${ui.panel('Cost components (winner, in sample)', `<dl class="kv"><dt>Regime</dt><dd>${esc(M.regime || 'linear')}</dd><dt>Explicit</dt><dd>${f2(M.explicit)} bps / unit turnover (commission + fees + ½ spread)</dd><dt>Slippage</dt><dd>${f2(M.slippage)} bps</dd><dt>Market impact</dt><dd>${f2(M.impact)} bps (average over trades)</dd><dt>Financing, borrow, cash</dt><dd>${pct(M.carryPctYr || 0, 2)} a year</dd><dt>Trading costs</dt><dd>${pct(M.tradingPctYr || 0, 2)} a year at ${f2(M.turnover)}× turnover</dd></dl>`)}</div>` : '') +
        (Cp ? `<div class="g g2">${ui.panel('Capacity: capital vs net Sharpe', ui.chart('capS', 'Modelled net Sharpe of the winner as capital grows', 'short') + `<p class="note">${esc(Cp.note)}${Cp.fromModel ? '' : ' This run has no execution model, so documented defaults are used: ADV $1bn per asset, k = 0.1, participation limit 10%.'}</p>` + ui.exp('capS'))}
          ${ui.panel('Capacity: capital vs costs', ui.chart('capC', 'Modelled total cost and impact per year as capital grows', 'short') + ui.exp('capC'))}</div>` +
          ui.panel('Capacity table (model-based estimate)', ui.table([{ t: 'Capital', n: 1 }, { t: 'Net Sharpe', n: 1 }, { t: 'Net return/yr', n: 1 }, { t: 'Costs/yr', n: 1 }, { t: 'Impact/yr', n: 1 }, { t: 'Turnover', n: 1 }, { t: 'Max DD', n: 1 }, { t: 'p95 participation', n: 1 }, { t: 'Capped trades', n: 1 }],
            Cp.rows.map(x => `<tr${x.current ? ' class="hl"' : ''}><td class="n">${money(x.capital)}</td><td class="n">${f2(x.sharpe)}</td><td class="n">${pct(x.netReturn, 1)}</td><td class="n">${pct(x.costPctYr, 2)}</td><td class="n">${pct(x.impactPctYr, 2)}</td><td class="n">${f2(x.turnover)}×</td><td class="n">${pct(x.mdd, 1)}</td><td class="n">${pct(x.participationP95, 2)}</td><td class="n">${pct(x.cappedShare, 0)}</td></tr>`))) : '') +
        ui.panel('Execution model', `<div class="g g4">${COSTF.map(([k, l, a, b, s]) => `<label class="f"><span>${l}</span><input type="number" id="cm-${k}" min="${a}" max="${b}" step="${s}" value="${cm[k] ?? ''}"></label>`).join('')}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn pri" id="cmApply">Apply model and re-run</button><button class="btn" id="cmClear"${OL.cfg.costModel ? '' : ' disabled'}>Use a single bps figure</button></div>
          <p class="note">Assumptions are documented in docs/EXECUTION-AND-CAPACITY.md. Every value is an input you choose, not a measurement. Applying a model changes the experiment configuration (a new experiment ID) and counts as another configuration on this dataset.</p>`);
    },
    bind() {
      const a = $('cmApply'); if (!a) return;
      a.addEventListener('click', () => {
        const m = {}; for (const [k] of COSTF) m[k] = +$('cm-' + k).value;
        OL.cfg = { ...OL.cfg, costModel: m, costBps: Math.round((m.commission + m.fees + m.spread / 2 + m.slippage) * 10) / 10 }; OL.runResearch();
      });
      $('cmClear').addEventListener('click', () => { OL.cfg = { ...OL.cfg, costModel: null }; OL.runResearch(); });
    },
    draw() {
      const R = st.R; if (!R) return; const T = C.theme;
      if (R.costs && $('cs')) {
        const K = R.costs, marks = [];
        if (Number.isFinite(K.breakEvenSharpe.at) && !K.breakEvenSharpe.below) marks.push({ x: K.breakEvenSharpe.at, label: 'Sharpe 0', color: T.bad });
        if (Number.isFinite(K.breakEvenDSR.at) && !K.breakEvenDSR.below) marks.push({ x: K.breakEvenDSR.at, label: 'DSR < 95%', color: T.warn });
        marks.push({ x: K.currentBps, label: 'now', color: T.accent });
        const x = K.rows.map(r => r.bps);
        const grp = () => [$('cs'), $('csD')].filter(Boolean);
        $('cs')._group = grp; $('csD')._group = grp;
        C.line($('cs'), { x, series: [{ name: 'winner Sharpe', y: K.rows.map(r => r.winnerSR), color: T.ink, width: 2 }, { name: 'best variant at each cost', y: K.rows.map(r => r.bestSR), color: T.mute, dash: true }],
          hlines: [{ y: 0, color: T.mute }], marks, xf: v => v.toFixed(0) + ' bps', yf: v => v.toFixed(1), brush: true });
        C.line($('csD'), { x, series: [{ name: 'deflated Sharpe (central N)', y: K.rows.map(r => r.dsr), color: T.good, width: 2 }], hlines: [{ y: 0.95, color: T.good, dash: true, label: '95% evidence threshold' }], marks, xf: v => v.toFixed(0) + ' bps', yf: v => (v * 100).toFixed(0) + '%', yMin: 0, yMax: 1, brush: true });
      }
      const Cp = R.capacity;
      if (Cp && $('capS')) {
        const x = Cp.rows.map(r => Math.log10(r.capital)), xf = v => money(Math.pow(10, v));
        const marks = [{ x: Math.log10(Cp.baseCapital), label: 'current', color: T.accent }];
        if (Cp.zeroSharpeCapital) marks.push({ x: Math.log10(Cp.zeroSharpeCapital), label: 'Sharpe ≤ 0', color: T.bad });
        C.line($('capS'), { x, series: [{ name: 'net Sharpe', y: Cp.rows.map(r => r.sharpe), color: T.ink, width: 2 }], hlines: [{ y: 0, color: T.mute }], marks, xf, yf: v => v.toFixed(2) });
        C.line($('capC'), { x, series: [{ name: 'total cost / yr', y: Cp.rows.map(r => r.costPctYr), color: T.bad, width: 2 }, { name: 'impact / yr', y: Cp.rows.map(r => r.impactPctYr), color: T.warn, dash: true }], marks, xf, yf: v => (v * 100).toFixed(2) + '%', legend: true });
      }
    },
  });

  // ================================================================== selection metrics
  OL.view('metrics', {
    title: 'Selection metrics', group: 'Robustness', research: false,
    badge: () => ({ t: pct(st.R.metricAgreement), c: st.R.metricAgreement >= 0.75 ? 'good' : 'warn' }),
    render() {
      const R = st.R; if (!R) return ui.head('12', 'Robustness', 'Metric robustness') + ui.needRun();
      return ui.head('12', 'Robustness', 'Metric robustness', 'The same search, with the winner chosen by Sharpe, Sortino, Calmar and CAGR in turn. A real edge should not depend on which reasonable metric picks it.') +
        ui.guide({ look: 'For each selection metric: the winner, its selection-adjusted evidence, PBO and out-of-sample Sharpe.', why: 'Switching metrics after seeing results is a hidden degree of freedom.',
          conclude: `${pct(R.metricAgreement)} of metrics give a winner that stays significant (Survives needs 75%).`, assume: 'All four metrics scored on the same in-sample data and the same effective-trial count.', invalidate: 'CAGR rewards leverage and can disagree for reasons unrelated to skill (the reason 75%, not 100%, is required).' }) +
        `<div class="g g2">${ui.panel('Winner by metric', ui.table(['Selected by', 'Winner', { t: 'IS Sharpe', n: 1 }, { t: 'Adjusted', n: 1 }, { t: 'DSR', n: 1 }, { t: 'Boot p', n: 1 }, { t: 'PBO', n: 1 }, { t: 'OOS', n: 1 }, 'Reading'],
          R.robustness.map(x => `<tr${x.metric === R.selection.metric ? ' class="hl"' : ''}><td>${esc(x.name)}</td><td>${esc(x.label)}</td><td class="n">${f2(x.srAnn)}</td><td class="n">${f2(x.adjSR)}</td><td class="n">${pct(x.dsr, 1)}</td><td class="n">${p3(x.pBoot)}</td><td class="n">${pct(x.pbo)}</td><td class="n">${x.oosSR === null ? '—' : f2(x.oosSR)}</td><td>${esc(x.reading)}</td></tr>`)))}
          ${ui.panel('Deflated Sharpe by metric', ui.chart('mBars', 'Deflated Sharpe of the winner chosen by each metric'), ui.exp('mBars'))}</div>`;
    },
    draw() {
      const R = st.R; if (!R || !$('mBars')) return; const T = C.theme;
      C.bars($('mBars'), { rows: R.robustness.map(x => ({ label: `${x.name} → ${x.label}`, value: x.dsr, color: x.dsr >= 0.95 ? C.alpha(T.good, 0.75) : C.alpha(T.warn, 0.75) })), fmt: v => (v * 100).toFixed(0) + '%' });
    },
  });
})();
