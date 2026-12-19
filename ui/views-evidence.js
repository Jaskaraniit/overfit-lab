/* ui/views-evidence.js — Overview and Evidence sections:
 * dashboard, research replay, multiple testing, PBO, chance, parameter landscape. */
'use strict';
(() => {
  const { esc, f2, pct, p3, nf, C, ui, st } = OL;
  const $ = id => document.getElementById(id);
  const yrs = v => !Number.isFinite(v) ? 'unbounded' : v > 99 ? '99+ yrs' : v.toFixed(1) + ' yrs';
  const band = v => v >= 70 ? 'hi' : v >= 45 ? 'mid' : 'lo';

  // ================================================================== dashboard
  let stageOpen = null;
  OL.view('dashboard', {
    title: 'Dashboard', group: 'Overview',
    badge: () => ({ t: st.R.verdict.epistemic.key === 'skill' ? 'skill' : st.R.verdict.epistemic.key === 'against' ? 'against' : '?', c: st.R.verdict.epistemic.key === 'skill' ? 'good' : st.R.verdict.epistemic.key === 'against' ? 'bad' : 'warn' }),
    render(c) {
      const R = st.R;
      if (!R) return ui.head('01', 'Overview', 'Did I discover an edge, or did my research process manufacture one?', 'Overfit Lab audits the whole research process behind a backtest: the search, the selection, the robustness, the held-out data and the discipline around them.') + ui.needRun();
      const V = R.verdict, E = V.epistemic, d = R.dsr, sc = c.scores, w = R.winner.is;
      const changes = Object.fromEntries((c.changes || []).map(x => [x.key, x]));
      const meters = OFDiligence.SCORES.map(([k, label]) => {
        const v = sc[k], ch = changes[k];
        const parts = sc.parts[k] || {};
        const why = k === 'skill' ? `median p ${p3(parts.p)} of DSR, RC, SPA, step-down` : k === 'robustness' ? Object.entries(parts).map(([a, b]) => `${a} ${b}`).join(' · ')
          : k === 'oos' ? (parts.none ? 'no unseen data' : `PSR ${pct(parts.psr0, 1)} over ${parts.years.toFixed(1)} yrs`) : k === 'integrity' ? `${parts.fails} failed, ${parts.warns} warned checks`
          : k === 'disclosure' ? (Object.entries(parts).map(([a, b]) => `${a} ${b}`).join(' · ') || 'nothing deducted') : (parts.reproduced === true ? 'digest reproduced' : parts.reproduced === false ? 'digest mismatch' : 'not yet verified');
        return `<button class="meter" data-act="go" data-to="${{ skill: 'selection', robustness: 'redteam', oos: 'lockbox', integrity: 'audit', disclosure: 'dof', reproducibility: 'audit' }[k]}" aria-label="${esc(label)} ${v} of 100">
          <div class="mt"><span class="ml">${esc(label)}</span><span class="mv">${v}<small>/100</small></span></div>
          <div class="ruler" data-band="${band(v)}"><i style="width:${v}%"></i></div>
          <div class="mw">${esc(why)}</div>
          ${ch ? `<div class="md ${ch.delta > 0 ? 'good' : 'bad'}">${ch.delta > 0 ? '▲' : '▼'} ${Math.abs(ch.delta)} vs previous · ${esc(ch.reasons.join('; ') || 'inputs changed')}</div>` : ''}</button>`;
      }).join('');
      const pipe = c.pipeline;
      const det = stageOpen ? pipe.find(p => p.key === stageOpen) : null;
      const flags = [
        V.provisional ? '<span class="pill warn">PROVISIONAL · LOCKBOX SEALED</span>' : '',
        R.agreement && R.agreement.disagree ? '<span class="pill fail">METHODS DISAGREE</span>' : '',
        R.pboCompare && R.pboCompare.disagree ? '<span class="pill warn">PBO DEPENDS ON PURGING</span>' : '',
        R.checks.some(x => x.status === 'fail') ? '<span class="pill fail">CHECK FAILED</span>' : '',
      ].join('');
      return ui.head('01', 'Overview', 'Did I discover an edge, or did my research process manufacture one?', `Experiment <code>${esc(R.record.id)}</code> · ${esc(R.dataset.description)} · ${esc(R.family)} · selected by ${esc(R.selection.name)}.`) +
      `<div class="hero">
        <div class="verdict" data-k="${E.key}">
          <div class="state">FINAL VERDICT${V.key === 'unproven' && E.key === 'against' ? ' · RULES: NOT PROVEN · UNSEEN DATA: AGAINST' : ' · ' + esc(V.label.toUpperCase())}</div>
          <div class="big">${esc(E.label)}</div>
          <p class="sub">${esc(E.text)}</p>
          <p class="small mute">Verdict rule: ${esc(V.fired)}</p>
          <div class="flags">${flags}<span class="pill ${c.audit.verdict}">AUDIT ${c.audit.verdict}</span>${c.confidence ? `<span class="pill conf-pill" title="${esc(c.confidence.note)}">CONFIDENCE ${c.confidence.level}</span>` : ''}</div>
          ${c.confidence && c.confidence.reasons.length ? `<p class="tiny mute conf">Confidence lowered: ${c.confidence.reasons.map(esc).join(' ')}</p>` : ''}
        </div>
        <div class="qs">
          <div class="q"><span class="ql">What did I find?</span><span class="qa"><b>${esc(R.winner.label)}</b> · in-sample Sharpe <b>${f2(w.srAnn)}</b> · naive confidence ${pct(R.psr0, 1)}</span></div>
          <div class="q"><span class="ql">How much did I search?</span><span class="qa"><b>${R.N.toLocaleString()}</b> variants ≈ <b>${nf(R.eff.central)}</b> independent (${nf(R.eff.aggressive)}–${nf(R.eff.conservative)}) · complexity ${c.dof.complexity.low}–${c.dof.complexity.high} · ${c.dof.unknown} unknown choice${c.dof.unknown === 1 ? '' : 's'}</span></div>
          <div class="q"><span class="ql">How much should I trust it?</span><span class="qa">deflated Sharpe <b>${pct(d.central.dsr, 1)}</b> · haircut Sharpe <b>${f2(R.haircut.bootstrap.srAnn)}</b> · out of sample <b>${R.oos ? f2(R.oos.srAnn) : '—'}</b>${R.lockbox.sealed ? '' : ` · lockbox <b>${f2(R.lockbox.srAnn)}</b>`}</span></div>
        </div>
      </div>
      <div class="meters" role="group" aria-label="Credibility scores">${meters}</div>
      <p class="note scorenote">${esc(OFDiligence.SCORE_NOTE)}</p>
      ${ui.panel('Evidence matrix', `<div class="matrix" role="list">${c.matrix.rows.map(x => `<div class="mx" role="listitem" data-l="${x.level}" title="${esc(x.rule)}"><span class="mxl">${esc(x.label)}</span><span class="mxv">${x.level}</span><span class="mxw">${esc(x.why)}</span></div>`).join('')}</div><p class="note">Each category is rated from the computed results by the rule shown on hover. UNKNOWN means the evidence does not exist yet, not that it is bad.</p>`)}
      <div class="g g64">
        ${ui.panel('Research credibility map', ui.chart('dCred', 'Research credibility map: selection robustness against out-of-sample evidence', 'tall') + `<p class="note">X: selection robustness · Y: OOS evidence · bubble size: research complexity (upper bound) · outline: data integrity. Faded bubbles are earlier experiments in this browser. Quadrant: <b>${esc(c.credibility.quadrant)}</b>.</p>`, ui.exp('dCred'))}
        ${ui.panel('Sharpe decay', ui.chart('dWf', 'Sharpe decay waterfall from gross to out-of-sample', 'tall') + '<p class="note">Hover a step for its cause. Estimates, approximations, evidence levels and realised values are different kinds of number; each step is labelled.</p>', ui.exp('dWf'))}
      </div>
      ${ui.panel('Research pipeline', `<div class="pipe" role="list">${pipe.map(p => `<button role="listitem" data-k="${p.key}" data-s="${p.status}" aria-expanded="${stageOpen === p.key}"><span class="pl">${esc(p.label)}</span><span class="ps">${esc(p.stat)}</span></button>`).join('')}</div>
        ${det ? `<div class="pdet"><div><b>Status</b>${ui.pill(det.status)} ${esc(det.stat)}</div><div><b>Evidence</b>${esc(det.evidence)}</div><div><b>Warnings</b>${det.warnings.length ? det.warnings.map(esc).join('<br>') : '<span class="mute">none</span>'}</div><div><b>Fails if</b>${esc(det.failIf)}</div></div>` : '<p class="note">Select a stage for its status, key statistic, warnings, evidence and failure conditions.</p>'}`, '<span class="tiny mute">click a stage</span>')}
      <div class="g g46">
        ${ui.panel('What would strengthen this research?', c.convince.length ? `<ol class="convince">${c.convince.map(x => `<li data-p="${x.priority}"><span><b class="cn">${x.n}.</b> ${esc(x.need)}<br><span class="tiny mute">${esc(x.why)}</span></span><span class="now">now: ${esc(x.current)}</span></li>`).join('')}</ol>` : '<p class="good">Nothing is missing by the rules applied here. That is not proof of an edge.</p>', `<span class="tiny mute">${c.convince.length} requirement${c.convince.length === 1 ? '' : 's'}</span>`)}
        ${ui.panel('Every variant, and the winner', ui.chart('dEq', 'Cumulative log return of every variant with the winner highlighted', 'tall') + '<p class="note">Grey: every variant of the search. Highlighted: the in-sample winner. Shaded: out-of-sample (and lockbox, once opened). Drag to zoom, double-click to reset.</p>', ui.exp('dEq'))}
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn pri" data-act="full">Run full due diligence</button>
        <button class="btn attack" data-act="redteam">ATTACK THIS RESEARCH</button>
        <button class="btn" data-act="export-html">Export report</button>
      </div>`;
    },
    bind(sec) {
      sec.querySelectorAll('.pipe button').forEach(b => b.addEventListener('click', () => { stageOpen = stageOpen === b.dataset.k ? null : b.dataset.k; OL.renderView('dashboard'); requestAnimationFrame(() => document.querySelector(`.pipe button[data-k="${b.dataset.k}"]`)?.focus()); }));
    },
    draw(c) {
      const R = st.R; if (!R) return;
      const T = C.theme;
      const pts = OL.ledger.experiments.filter(e => e.credibility && e.id !== R.record.id).slice(0, 40).map(e => ({ x: e.credibility.x, y: e.credibility.y, size: e.credibility.size, outline: e.credibility.integrity, label: e.id,
        tip: `<div class="h">${esc(e.id)}</div><div>${esc(e.winner?.label || '')} · ${esc(e.verdict?.label || '')}</div><div>robustness ${e.credibility.x}, OOS ${e.credibility.y}</div>` }));
      const cr = c.credibility;
      pts.push({ x: cr.x, y: cr.y, size: cr.size, outline: cr.integrity, current: true, label: R.record.id,
        tip: `<div class="h">${esc(R.record.id)} · ${esc(cr.quadrant)}</div><div>selection robustness ${cr.x}/100</div><div>OOS evidence ${cr.y}/100</div><div>complexity ≤ ${cr.size}, data integrity ${cr.integrity}</div>` });
      C.map($('dCred'), { points: pts, xLabel: 'Selection robustness →', yLabel: 'OOS evidence →' });
      C.waterfall($('dWf'), { steps: R.waterfall });
      const n = R.curves[0].length, vis = R.split.visible, ppy = R.ppy;
      const x = Array.from({ length: n }, (_, i) => i * (vis / Math.max(1, n - 1)) / ppy);
      const series = R.curves.filter((_, k) => k !== R.best).slice(0, 160).map(y => ({ y, color: C.alpha(T.mute, 0.18), width: 1 }));
      series.push({ name: 'winner ' + R.winner.label, y: R.curves[R.best], color: T.accent, width: 2.2 });
      const isEnd = R.split.nIS / ppy, oosEnd = (R.split.nIS + R.split.nOOS) / ppy;
      const bands = [{ x0: isEnd, x1: oosEnd, color: C.alpha(T.cool, 0.08), label: 'out of sample' }];
      if (!R.lockbox.sealed) bands.push({ x0: oosEnd, x1: vis / ppy, color: C.alpha(T.bad, 0.08), label: 'lockbox' });
      C.line($('dEq'), { x, series, bands, xf: v => v.toFixed(1) + 'y', yf: v => v.toFixed(2), brush: true, legend: true });
    },
  });

  // ================================================================== research replay
  let rpi = -1, rpTimer = null;
  const EVT = {
    dataset: ['Dataset loaded', 'dataset'], protocol: ['Protocol frozen', 'protocol'], search: ['Variants evaluated · winner selected · DSR calculated', 'search'],
    redteam: ['Red team executed', 'redteam'], universes: ['Alternate universes simulated', 'null'], null: ['Null research process replayed', 'null'],
    families: ['Strategy families compared', 'search'], portfolio: ['Portfolio combinations evaluated', 'search'], lockbox: ['Lockbox opened · OOS evaluated', 'lockbox'],
    reproduced: ['Reproduction checked', 'audit'], declared: ['Search declared', 'protocol'], export: ['Record exported', 'audit'], verdict: ['Final verdict', 'audit'],
  };
  function replayEvents() {
    const R = st.R, dk = R ? R.datasetKey : null;
    const evs = OL.events.filter(e => !dk || !e.datasetKey || e.datasetKey === dk);
    if (R) evs.push({ t: '(now)', type: 'verdict', experimentId: R.record.id, datasetKey: dk, result: { verdict: R.verdict.label, epistemic: R.verdict.epistemic.label, audit: OL.ctx().audit.verdict } });
    return evs;
  }
  OL.view('replay', {
    title: 'Research replay', group: 'Overview',
    badge: () => ({ t: String(replayEvents().length - 1) }),
    render() {
      const R = st.R;
      const evs = replayEvents();
      return ui.head('02', 'Overview', 'Research replay', 'A chronological, hash-stamped record of everything done to this dataset in this browser: what was loaded, frozen, searched, attacked, opened and concluded. Replay it step by step to audit the order of decisions.') +
        ui.guide({ look: 'Every recorded operation on the current dataset, in order, with its timestamp, experiment ID, hash, configuration and result.',
          why: 'The order matters: a protocol frozen after the search, or a search run after the lockbox was opened, changes what the evidence means.',
          conclude: R ? `${evs.length - 1} recorded operation(s) on this dataset. ${OL.ledger.lockboxEvents.filter(e => e.datasetKey === R.datasetKey).length ? 'The lockbox has been opened; check that nothing was searched after it.' : 'The lockbox has not been opened.'}` : 'Run an experiment first.',
          assume: 'The log covers this browser only; work done elsewhere is invisible unless declared.', invalidate: 'Clearing browser storage, or researching in another browser, removes history.' }) +
        (evs.length ? ui.panel('Timeline', `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn sm" id="rpPrev">◂ Previous</button><button class="btn sm pri" id="rpPlay">▶ Replay</button><button class="btn sm" id="rpNext">Next ▸</button><span class="mono tiny mute" id="rpPos" style="align-self:center"></span></div>
          <ol class="timeline" id="rpList">${evs.map((e, i) => {
            const [title, kind] = EVT[e.type] || [e.type, 'search'];
            const res = e.result ? Object.entries(e.result).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : '';
            return `<li data-i="${i}" data-k="${kind}" tabindex="-1"><span class="tt">${esc(e.t.replace('T', ' ').slice(0, 19))}</span><span class="dot" aria-hidden="true"></span><div><h4>${esc(title)}</h4>
              <div class="meta">${e.experimentId ? 'EXP ' + esc(e.experimentId) + ' · ' : ''}${e.hash ? 'hash ' + esc(String(e.hash).slice(0, 16)) + ' · ' : ''}${e.label ? esc(e.label) + ' · ' : ''}${esc(res)}</div>
              ${e.config ? `<details class="more"><summary>configuration</summary><code>${esc(JSON.stringify(e.config))}</code></details>` : ''}</div></li>`;
          }).join('')}</ol>`, `<span class="tiny mute">${evs.length} events</span>`) : ui.empty('No events recorded yet.'));
    },
    bind() {
      const list = $('rpList'); if (!list) return;
      const items = [...list.children];
      const show = i => { rpi = Math.max(0, Math.min(items.length - 1, i)); items.forEach((li, k) => li.classList.toggle('cur', k === rpi)); items[rpi].scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $('rpPos').textContent = `step ${rpi + 1} of ${items.length}`; };
      $('rpPrev').onclick = () => show(rpi - 1); $('rpNext').onclick = () => show(rpi + 1);
      $('rpPlay').onclick = () => {
        clearInterval(rpTimer);
        if ($('rpPlay').dataset.on === '1') { $('rpPlay').dataset.on = ''; $('rpPlay').textContent = '▶ Replay'; return; }
        $('rpPlay').dataset.on = '1'; $('rpPlay').textContent = '❚❚ Pause'; show(0);
        rpTimer = setInterval(() => { if (rpi >= items.length - 1 || !document.body.contains(list)) { clearInterval(rpTimer); $('rpPlay').dataset.on = ''; $('rpPlay').textContent = '▶ Replay'; return; } show(rpi + 1); }, 1100);
      };
      list.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); show(rpi + 1); } if (e.key === 'ArrowUp') { e.preventDefault(); show(rpi - 1); } });
      show(items.length - 1);
    },
  });

  // ================================================================== multiple testing
  OL.view('selection', {
    title: 'Multiple testing', group: 'Evidence',
    badge: () => ({ t: pct(st.R.dsr.central.dsr), c: st.R.dsr.central.dsr >= 0.95 ? 'good' : st.R.dsr.central.dsr >= 0.5 ? 'warn' : 'bad' }),
    render(c) {
      const R = st.R; if (!R) return ui.head('03', 'Evidence', 'Multiple testing') + ui.needRun();
      const d = R.dsr, A = R.agreement, w = R.winner.is, ppy = R.ppy, ann = Math.sqrt(ppy), V = R.variance.used / ppy;
      const sig = b => b ? '<span class="good">significant</span>' : '<span class="bad">not significant</span>';
      const rows = [
        ['Deflated Sharpe, exact E[max] (central N)', pct(d.central.dsr, 1), sig(d.central.dsr >= 0.95), `N_eff ${nf(d.central.n)}; luck benchmark ${f2(d.central.sr0Ann)}`],
        ['Deflated Sharpe, paper approximation', pct(R.dsrPaper.dsr, 1), sig(R.dsrPaper.dsr >= 0.95), `reference only; benchmark ${f2(R.dsrPaper.sr0Ann)}`],
        ["White's Reality Check", p3(R.rc.p), sig(R.rc.p <= 0.05), 'no variant beats cash'],
        ['Hansen SPA (consistent)', p3(R.spa.pConsistent), sig(R.spa.pConsistent <= 0.05), `liberal ${p3(R.spa.pLower)}, conservative ${p3(R.spa.pUpper)}`],
        ['Bootstrap max-Sharpe (single-step)', p3(R.haircut.bootstrap.pAdj), sig(R.haircut.bootstrap.pAdj <= 0.05), `haircut Sharpe ${f2(R.haircut.bootstrap.srAnn)}`],
        ['Step-down bootstrap (Romano–Wolf)', p3(R.stepdown.pWinner), sig(R.stepdown.pWinner <= 0.05), `${R.stepdown.nSignificant} variant(s) significant at 5%`],
        ['BHY (independent tests)', p3(R.haircut.bhy.pAdj), sig(R.haircut.bhy.pAdj <= 0.05), `assumes ${nf(d.central.n)} independent tests`],
        ['Bonferroni (independent tests)', '—', '', `haircut Sharpe ${f2(R.haircut.bonferroni.srAnn)}`],
      ].map(r => `<tr><td>${r[0]}</td><td class="n">${r[1]}</td><td>${r[2]}</td><td class="small mute">${r[3]}</td></tr>`);
      const Ns = [5, 10, 25, 50, 100, 500, 1000];
      const audit = Ns.map(n => {
        const ex = OFStats.expectedMaxSRExact(n, V) * ann, pa = OFStats.expectedMaxSR(n, V) * ann;
        const de = OFStats.dsrExact(w.sr, R.T, w.skew, w.kurt, n, V).dsr, dp = OFStats.dsr(w.sr, R.T, w.skew, w.kurt, n, V).dsr;
        return `<tr><td class="n">${n}</td><td class="n">${f2(ex)}</td><td class="n">${f2(pa)}</td><td class="n">${(pa - ex >= 0 ? '+' : '') + (pa - ex).toFixed(3)}</td><td class="n">${pct(de, 1)}</td><td class="n">${pct(dp, 1)}</td></tr>`;
      });
      const est = [['Aggressive', d.aggressive, 'min(participation ratio, effective rank)'], ['Central', d.central, 'effective rank'], ['Conservative', d.conservative, 'max(90%-variance components, clusters at ρ 0.5, effective rank)'],
        ['Bootstrap-implied', d.bootstrap, 'N whose exact E[max] matches the bootstrap'], ['All variants independent', d.raw, 'raw count'], ['Every search on this dataset', d.session, 'ledger']].map(([n, x, how]) =>
        `<tr${n === 'Central' ? ' class="hl"' : ''}><td>${n}</td><td class="n">${nf(x.n)}</td><td class="n">${f2(x.sr0Ann)}</td><td class="n">${pct(x.dsr, 1)}</td><td class="small mute">${how}</td></tr>`);
      const be = R.sensitivity.breakEven;
      return ui.head('03', 'Evidence', 'Multiple testing', 'Every correction for having picked the best of many variants, side by side. When they disagree the disagreement is shown, not averaged, and the verdict becomes more cautious.') +
        ui.guide({ look: 'Selection-adjusted significance of the winner under six methods, the effective number of independent trials, and an audit of the deflated Sharpe formula.',
          why: `The naive test says ${pct(R.psr0, 1)} confidence. It ignores the ${R.N.toLocaleString()} variants you looked at.`,
          conclude: A.disagree ? `<b class="bad">Methods disagree</b>: ${A.significant} of ${A.total} significant. Treat the evidence as inconclusive.` : A.significant === A.total ? 'All selection-aware methods agree the winner beats luck.' : 'No selection-aware method finds the winner significant.',
          assume: 'Stationary, weakly dependent returns; DSR treats effective trials as independent normal bets.', invalidate: 'Undisclosed search (N too small), regime changes, autocorrelated returns.' }) +
        (A.disagree ? '<div class="banner">METHODS DISAGREE</div>' : '') +
        `<div class="g g64">${ui.panel('Selection-adjusted tests', ui.table(['Method', { t: 'Value', n: 1 }, 'At 5%', 'Notes'], rows) + `<p class="note">Agreement uses DSR (central), Reality Check, SPA and step-down: <b>${esc(A.state)}</b>. BHY and Bonferroni assume independent tests and are shown for comparison only.</p>`)}
          ${ui.panel('Bootstrap null of the best-of-N', ui.chart('sNull', 'Bootstrap distribution of the best variant Sharpe under no skill') + `<p class="note">${R.bootstrap.B} stationary-bootstrap resamples (mean block ${R.bootstrap.block}, seed ${R.bootstrap.seed}). Mean inflation of the best variant with no skill: ${f2(R.inflationAnn)}.</p>`, ui.exp('sNull'))}</div>
        <div class="g g2">${ui.panel('Effective trials sensitivity', ui.chart('sSens', 'Deflated Sharpe as a function of the effective number of trials') + `<p class="note"><b>Effective trials is an estimate, not an observable fact.</b> ${be.never ? 'The winner is not significant even as a single test.' : `DSR stays above 95% while N_eff is below <b>${Number.isFinite(be.n) ? nf(be.n) : '10⁹'}</b>.`}</p>`, ui.exp('sSens'))}
          ${ui.panel('Effective-trial estimates', ui.table(['Estimate', { t: 'N', n: 1 }, { t: 'Benchmark', n: 1 }, { t: 'DSR', n: 1 }, 'How'], est) + `<p class="note">V = ${f2(R.variance.used)} (cross-sectional ${f2(R.variance.cross)}, null ${f2(R.variance.null)}), annualised. Minimum track record: ${yrs(R.minTRL)} to beat zero, ${yrs(R.minTRLdefl)} to beat the luck benchmark.</p>`)}</div>
        <div class="g g2">${ui.panel('DSR audit · exact integral vs paper approximation', ui.table([{ t: 'N', n: 1 }, { t: 'E[max] exact', n: 1 }, { t: 'E[max] paper', n: 1 }, { t: 'Diff.', n: 1 }, { t: 'DSR exact', n: 1 }, { t: 'DSR paper', n: 1 }], audit) + '<p class="note">Production method: E[max of N i.i.d. N(0,V)] by numerical integration (Simpson, 4,000 intervals). The Bailey–López de Prado closed form is an asymptotic approximation; it overstates the benchmark for small N. Every decision uses the exact value; the formula is never switched silently. Both are unit-tested (DSR worked example 0.9004; exact N = 2, 3 closed forms).</p>')}
          ${ui.panel('Step-down bootstrap · top variants', ui.table(['Variant', { t: 'Sharpe', n: 1 }, { t: 'Adjusted p', n: 1 }], R.stepdown.top.map(t => `<tr${t.k === R.best ? ' class="hl"' : ''}><td>${esc(t.label)}</td><td class="n">${f2(t.srAnn)}</td><td class="n">${p3(t.pAdj)}</td></tr>`)) + '<p class="note">Romano–Wolf StepM on the same bootstrap draws: controls the family-wise error rate and can declare several variants significant; for the top-ranked variant it equals the single-step p-value.</p>')}</div>`;
    },
    draw() {
      const R = st.R; if (!R) return; const T = C.theme;
      const q95 = OFStats.quantile(R.bootstrap.nullMax, 0.95);
      C.hist($('sNull'), { values: R.bootstrap.nullMax, marks: [{ x: R.winner.is.srAnn, label: 'winner ' + f2(R.winner.is.srAnn), color: T.hot }, { x: q95, label: '95th pct ' + f2(q95), color: T.mute, dash: true }], xf: v => v.toFixed(2) });
      const g = R.sensitivity.grid, x = g.map(z => Math.log10(z.n));
      const marks = [['aggr.', R.eff.aggressive], ['central', R.eff.central], ['cons.', R.eff.conservative], ['implied', R.eff.implied]].map(([l, n], k) => ({ x: Math.log10(Math.max(1, n)), label: l, color: [T.mute, T.accent, T.mute, T.cool][k] }));
      if (Number.isFinite(R.sensitivity.breakEven.n) && !R.sensitivity.breakEven.never) marks.push({ x: Math.log10(R.sensitivity.breakEven.n), label: 'break-even', color: T.bad });
      C.line($('sSens'), { x, series: [{ name: 'DSR', y: g.map(z => z.dsr), color: T.ink, width: 2 }], hlines: [{ y: 0.95, color: T.good, label: '95%', dash: true }, { y: 0.5, color: T.mute, label: '50%', dash: true }], marks, xf: v => 'N ' + nf(Math.pow(10, v)), yf: v => (v * 100).toFixed(0) + '%', yMin: 0, yMax: 1, legend: false });
    },
  });

  // ================================================================== PBO
  const PBO_WARN = 'PBO measures selection instability under the chosen validation procedure. It does not directly prove whether an economic edge exists.';
  OL.view('pbo', {
    title: 'PBO & cross-validation', group: 'Evidence',
    badge: () => ({ t: pct(st.R.pboCompare.designs[3].pbo), c: st.R.pboCompare.disagree ? 'warn' : st.R.pboCompare.designs[3].pbo >= 0.5 ? 'bad' : 'good' }),
    render() {
      const R = st.R; if (!R) return ui.head('04', 'Evidence', 'Probability of backtest overfitting') + ui.needRun();
      const P = R.pboCompare;
      return ui.head('04', 'Evidence', 'Probability of backtest overfitting', 'Combinatorially symmetric cross-validation (CSCV) under four designs. PBO measures instability caused by selecting among variants. <b>PBO is not an independent test for the existence of an economic edge.</b>') +
        ui.guide({ look: `How often the in-sample winner falls below the median variant out of sample, over ${P.designs[0].splits.toLocaleString()} splits of ${P.S} blocks of ${P.blockLen} periods.`,
          why: 'If selection picks variants that do not stay good, the search is fitting noise regardless of the headline Sharpe.',
          conclude: P.disagree ? '<b class="warn">The conclusion changes with the design</b>: treat PBO as unreliable here and say so.' : P.designs[3].pbo >= 0.5 ? 'Selection does not survive cross-validation under any design.' : 'Selection is stable under every design, which is necessary but not proof of an edge.',
          assume: 'Contiguous blocks; returns weakly dependent across blocks; all variants scored on the same periods.', invalidate: 'A strong common edge keeps PBO near 50% (every variant earns); very short blocks; long-memory returns.' }) +
        (P.disagree ? '<div class="banner warn">Validation methodology changes the conclusion.</div>' : '') +
        `<div class="callout">${esc(PBO_WARN)}</div>` +
        ui.panel('Purge & embargo', `<div class="g g4"><label class="f"><span>Purge (periods)</span><input type="number" id="pbPurge" min="0" step="1" value="${OL.cfg.purge ?? ''}" placeholder="auto: ${P.purge}"></label>
          <label class="f"><span>Embargo (periods)</span><input type="number" id="pbEmb" min="0" step="1" value="${OL.cfg.embargo ?? ''}" placeholder="auto: ${P.embargo}"></label></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn pri" id="pbApply">Apply and re-run</button><button class="btn" id="pbAuto"${OL.cfg.purge == null && OL.cfg.embargo == null ? ' disabled' : ''}>Use defaults</button></div>
          <p class="note">Current: purge ${P.purge}, embargo ${P.embargo} of ${P.blockLen}-period blocks. Changing them changes the experiment configuration (a new experiment ID) and is recorded as another configuration.</p>`) +
        `<div class="g g2">${ui.panel('PBO by design', ui.chart('pBars', 'PBO under standard, purged, embargoed and purged-plus-embargoed CSCV', 'short') + ui.table(['Design', { t: 'Purge', n: 1 }, { t: 'Embargo', n: 1 }, { t: 'PBO', n: 1 }, { t: 'IS removed', n: 1 }, 'Conclusion'],
            P.designs.map(d => `<tr><td>${esc(d.label)}</td><td class="n">${d.purge}</td><td class="n">${d.embargo}</td><td class="n">${pct(d.pbo, 1)}</td><td class="n">${pct(d.trimmedShare, 1)}</td><td>${d.overfit ? '<span class="bad">overfit (≥ 50%)</span>' : '<span class="good">below 50%</span>'}</td></tr>`)), ui.exp('pBars'))}
          ${ui.panel('Logit distributions', ui.chart('pLog', 'Distribution of CSCV logits, standard design', 'short') + ui.chart('pLog2', 'Distribution of CSCV logits, purged and embargoed design', 'short') + '<p class="note">Each split gives the logit of the in-sample winner\'s out-of-sample rank; PBO is the share at or below zero. Top: standard CSCV. Bottom: purged + embargoed.</p>', ui.exp('pLog') + ui.exp('pLog2'))}</div>
        <div class="g g2">${ui.panel('In-sample vs out-of-sample of the selected variant', ui.chart('pSc', 'In-sample versus out-of-sample Sharpe of the selected variant across splits') + `<p class="note">Slope ${f2(R.cscv.reg.slope)}; out-of-sample loss in ${pct(R.cscv.pLoss)} of splits. A negative slope is the signature of overfitting.</p>`, ui.exp('pSc'))}
          ${ui.panel('Design and assumptions', `<dl class="kv"><dt>Blocks</dt><dd>${P.S} contiguous blocks of ${P.blockLen} in-sample periods; every half/half split (${P.designs[0].splits.toLocaleString()}) is evaluated.</dd>
            <dt>Purge</dt><dd>${P.purge} periods removed from the in-sample side next to each test block (default ⌈T^⅓⌉, the bootstrap block length: the horizon treated as dependent).</dd>
            <dt>Embargo</dt><dd>${P.embargo} further periods removed after each test block (default 1% of T, López de Prado's rule of thumb).</dd>
            <dt>Test side</dt><dd>Never trimmed, so out-of-sample scores are identical across designs.</dd>
            <dt>Equivalence</dt><dd>With purge = embargo = 0 the purged implementation reproduces standard CSCV exactly (unit-tested).</dd>
            <dt>Selection metric</dt><dd>${esc(R.selection.name)}.</dd></dl>`)}</div>`;
    },
    bind() {
      $('pbApply') && $('pbApply').addEventListener('click', () => {
        const v = id => $(id).value === '' ? null : Math.max(0, Math.round(+$(id).value));
        OL.cfg = { ...OL.cfg, purge: v('pbPurge'), embargo: v('pbEmb') }; OL.runResearch();
      });
      $('pbAuto') && $('pbAuto').addEventListener('click', () => { OL.cfg = { ...OL.cfg, purge: null, embargo: null }; OL.runResearch(); });
    },
    draw() {
      const R = st.R; if (!R) return; const T = C.theme, P = R.pboCompare;
      C.bars($('pBars'), { rows: P.designs.map(d => ({ label: d.label, value: d.pbo, color: d.pbo >= 0.5 ? C.alpha(T.bad, 0.8) : C.alpha(T.good, 0.7), sub: `${d.splits} splits; ${pct(d.trimmedShare, 1)} of in-sample data removed` })), fmt: v => (v * 100).toFixed(0) + '%' });
      C.hist($('pLog'), { values: P.designs[0].logits, marks: [{ x: 0, label: `standard · PBO ${pct(P.designs[0].pbo, 1)}`, color: T.bad, dash: true }], xf: v => v.toFixed(1) });
      C.hist($('pLog2'), { values: P.designs[3].logits, marks: [{ x: 0, label: `purged + embargoed · PBO ${pct(P.designs[3].pbo, 1)}`, color: T.bad, dash: true }], xf: v => v.toFixed(1), color: () => C.alpha(T.accent, 0.55) });
      C.scatter($('pSc'), { points: R.cscv.pairs, line: { a: (R.cscv.reg.intercept || 0) * Math.sqrt(R.ppy), b: R.cscv.reg.slope }, xLabel: 'in-sample Sharpe of the selected variant (annualised)' });
    },
  });

  // ================================================================== chance
  OL.view('chance', {
    title: 'Could it be chance?', group: 'Evidence',
    badge: () => { const u = OL.ctx().universes; if (!u) return null; const l = OFResearch.locate(st.R.winner.is.srAnn, u.maxima); return { t: 'p ' + p3(l.p), c: l.p <= 0.05 ? 'good' : 'bad' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('05', 'Evidence', 'Could I have found this by chance?') + ui.needRun();
      const U = c.universes, N = c.nullRes, obs = R.winner.is.srAnn, so = OL.scoreObs();
      const uLoc = U ? OFResearch.locate(obs, U.maxima) : null, nLoc = N ? OFResearch.locate(so, N.winners) : null;
      const q = a => ({ p50: OFStats.quantile(a, 0.5), p90: OFStats.quantile(a, 0.9), p95: OFStats.quantile(a, 0.95), p99: OFStats.quantile(a, 0.99) });
      const ci = l => { const k = Math.round(l.p * (l.n + 1) - 1), w = OFResearch.wilson(Math.max(0, k), l.n); return `${p3(w[0])}–${p3(w[1])}`; };
      const qt = (Q, loc, n, seed, extra = '') => `<table class="t"><tbody>${[['P50', f2(Q.p50)], ['P90', f2(Q.p90)], ['P95', f2(Q.p95)], ['P99', f2(Q.p99)], ['Your result', `<b>${f2(obs)}</b>`], ['Your percentile', `<b>${(loc.percentile * 100).toFixed(1)}th</b>`], ['Empirical p-value', `<b>${p3(loc.p)}</b> <span class="mute small">(95% CI ${ci(loc)})</span>`], ['Simulations', n.toLocaleString()], ['Random seed', String(seed)]].map(([a, b]) => `<tr><th>${a}</th><td class="n">${b}</td></tr>`).join('')}${extra}</tbody></table>`;
      const isSyn = R.dataset.kind === 'synthetic' || R.dataset.kind === 'prices';
      return ui.head('05', 'Evidence', 'Could I have found this by chance?', 'Two null experiments. The first replays your entire research process (same data generator or a block bootstrap of your prices, same grid, same selection rule) on markets with no edge. The second runs a fast parametric null over many alternate universes.') +
        ui.guide({ look: 'Where your winner falls in the distribution of winners that a skill-less search produces.', why: 'The best of many variants is always good. The question is whether yours beats what luck delivers with the same search.',
          conclude: uLoc || nLoc ? `Your winner sits at the ${((nLoc || uLoc).percentile * 100).toFixed(1)}th percentile of null winners (p ${p3((nLoc || uLoc).p)}). ${(nLoc || uLoc).p <= 0.05 ? 'Luck rarely produces this.' : 'Luck produces this routinely.'}` : 'Run a null experiment to find out.',
          assume: 'The null markets reproduce volatility, fat tails and (for the replay) the exact research process. The parametric null assumes equicorrelated normal or chosen-tail Sharpe estimates.', invalidate: 'A null that is too calm or too noisy; undisclosed search beyond the grid.' }) +
        `<div class="g g2">${ui.panel('Research-process null (exact replay)', (N ? ui.chart('cNull', 'Distribution of null research-process winners with your result') + qt(q(N.winners), nLoc, N.M, N.seed) : '<p class="mute">Not run yet.</p>') +
          (isSyn ? `<div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:10px"><label class="f" style="width:150px"><span>Processes</span><input type="number" id="cM" value="${N ? N.M : 200}" min="20" max="5000" step="20"></label><label class="f" style="width:150px"><span>Seed</span><input type="number" id="cSeed" value="${N ? N.seed : 4242}"></label><button class="btn pri" id="cRun">Run null research</button></div>` : '<p class="note">Uploaded variants have no generating process to replay; use the alternate universes or the bootstrap null in Multiple testing.</p>'), N ? ui.exp('cNull') : '')}
          ${ui.panel('Run 10,000 alternate universes', (U ? ui.chart('cUni', 'Distribution of best-of-N Sharpe over alternate universes with your result') + qt(U.quantiles, uLoc, U.sims, U.seed, `<tr><th>Expected maximum</th><td class="n">${f2(U.mean)} simulated · ${f2(U.expectedMaxIndependent)} exact (independent)</td></tr>`) : '<p class="mute">Not run yet.</p>') +
          `<div class="g g3" style="margin-top:10px">
            <label class="f"><span>Simulations <output id="uSo">${(U ? U.sims : OL.settings.universes).toLocaleString()}</output></span><input type="range" id="uS" min="1000" max="50000" step="1000" value="${U ? U.sims : OL.settings.universes}"></label>
            <label class="f"><span>Variants N <output id="uNo">${U ? U.N : Math.round(R.eff.central)}</output></span><input type="range" id="uN" min="2" max="${Math.max(500, R.N)}" step="1" value="${U ? U.N : Math.max(2, Math.round(R.eff.central))}"></label>
            <label class="f"><span>Length T (periods) <output id="uTo">${U ? U.T : R.T}</output></span><input type="range" id="uT" min="120" max="${Math.max(10000, R.T)}" step="10" value="${U ? U.T : R.T}"></label>
            <label class="f"><span>Correlation ρ <output id="uRo">${(U ? U.rho : 0).toFixed(2)}</output></span><input type="range" id="uR" min="0" max="0.95" step="0.05" value="${U ? U.rho : 0}"></label>
            <label class="f"><span>Distribution</span><select id="uD"><option value="normal">Normal (fast)</option><option value="t4">Student-t(4) paths</option><option value="skew">Negative-skew paths</option></select></label>
            <label class="f"><span>Seed</span><input type="number" id="uSeed" value="${U ? U.seed : 20261219}"></label></div>
          <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap"><button class="btn pri" id="uRun">Run alternate universes</button><span class="note">Default N = central effective trials (${nf(R.eff.central)}); path modes cap at 2,000 simulations.</span></div>`, U ? ui.exp('cUni') : '')}</div>`;
    },
    bind() {
      const R = st.R; if (!R) return;
      const sync = (id, f) => { const e = $(id); if (e) e.addEventListener('input', () => { $(id + 'o').textContent = f(e.value); }); };
      sync('uS', v => (+v).toLocaleString()); sync('uN', v => v); sync('uT', v => v); sync('uR', v => (+v).toFixed(2));
      const U = OL.ctx().universes; if (U && $('uD')) $('uD').value = U.dist;
      $('uRun') && $('uRun').addEventListener('click', () => OL.runUniverses({ params: { sims: +$('uS').value, N: +$('uN').value, T: +$('uT').value, rho: +$('uR').value, dist: $('uD').value, seed: +$('uSeed').value || 1, ppy: R.ppy } }).catch(() => {}));
      $('cRun') && $('cRun').addEventListener('click', () => OL.runNull(Math.max(20, +$('cM').value || 200), +$('cSeed').value || 4242));
    },
    draw(c) {
      const R = st.R; if (!R) return; const T = C.theme;
      if (c.nullRes && $('cNull')) C.hist($('cNull'), { values: c.nullRes.winners, marks: [{ x: OL.scoreObs(), label: 'your winner', color: T.hot }, { x: OFStats.quantile(c.nullRes.winners, 0.95), label: 'P95', color: T.mute, dash: true }], xf: v => v.toFixed(2) });
      if (c.universes && $('cUni')) { const U = c.universes; C.hist($('cUni'), { values: U.maxima, marks: [{ x: R.winner.is.srAnn, label: 'your winner ' + f2(R.winner.is.srAnn), color: T.hot }, { x: U.quantiles.p95, label: 'P95', color: T.mute, dash: true }, { x: U.quantiles.p99, label: 'P99', color: T.faint, dash: true }], xf: v => v.toFixed(2) }); }
    },
  });

  // ================================================================== parameter landscape
  let lsView = 'heat', lsMetric = 'srAnn';
  function lsCells(R, metric) {
    return R.variants.map(v => ({ i: v.i, j: v.j, label: v.label, v: metric === 'oos' ? v.oosSR : v.is[metric] }));
  }
  function regions(R, cells) {
    const nx = R.grid.xs.length, ny = R.grid.ys.length, M = Array.from({ length: ny }, () => new Array(nx).fill(NaN));
    for (const c of cells) if (Number.isFinite(c.v)) M[c.j][c.i] = c.v;
    const wi = R.variants[R.best].i, wj = R.variants[R.best].j, wv = M[wj][wi];
    // plateau: 4-connected component around the winner with value ≥ 80% of the winner's
    const plateau = []; const seen = new Set(), q = [[wi, wj]];
    if (wv > 0) while (q.length) { const [i, j] = q.pop(); const k = i + ',' + j; if (seen.has(k)) continue; seen.add(k); if (!(M[j] && M[j][i] >= 0.8 * wv)) continue; plateau.push({ i, j }); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (i + a >= 0 && i + a < nx && j + b >= 0 && j + b < ny) q.push([i + a, j + b]); }
    // unstable: cells differing from the median of their neighbours by more than 2.5 × the grid's median absolute neighbour difference
    const diffs = [], cand = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!Number.isFinite(M[j][i])) continue;
      const nb = []; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = M[j + b] && M[j + b][i + a]; if (Number.isFinite(v)) nb.push(v); }
      if (nb.length < 2) continue; nb.sort((x, y) => x - y); const md = nb[nb.length >> 1], d = Math.abs(M[j][i] - md); diffs.push(d); cand.push({ i, j, d });
    }
    const mad = OFStats.quantile(diffs, 0.5) || 0;
    const unstable = mad > 0 ? cand.filter(x => x.d > 2.5 * mad).map(({ i, j }) => ({ i, j })) : [];
    return { plateau, unstable, M };
  }
  OL.view('landscape', {
    title: 'Parameter landscape', group: 'Evidence',
    badge: () => st.R.landscape ? { t: String(st.R.landscape.score), c: st.R.landscape.cls === 'stable plateau' ? 'good' : st.R.landscape.cls.startsWith('moderate') ? 'warn' : 'bad' } : null,
    render() {
      const R = st.R; if (!R) return ui.head('06', 'Evidence', 'Parameter landscape') + ui.needRun();
      if (!R.grid) return ui.head('06', 'Evidence', 'Parameter landscape') + ui.empty(R.family === 'All families' ? 'A search across all families has no common parameter grid. Open Strategy families for each family\'s landscape, or run a single family.' : 'Uploaded variants have no parameter grid.');
      const L = R.landscape, rg = regions(R, lsCells(R, lsMetric));
      return ui.head('06', 'Evidence', 'Parameter landscape', `${esc(R.family)}: ${esc(R.grid.xLabel)} × ${esc(R.grid.yLabel)}. A real edge lives on a plateau; noise produces isolated peaks on a rough surface.`) +
        ui.guide({ look: 'The selection metric for every parameter pair, with the winner outlined, the plateau around it dashed and unstable cells marked.', why: 'If neighbouring parameters do much worse, the winner was picked for its noise, not its idea.',
          conclude: `${esc(L.cls[0].toUpperCase() + L.cls.slice(1))} (stability score ${L.score}/100). ${esc(L.why)}`, assume: 'Adjacent grid points describe similar strategies; the grid is fine enough to see the shape.', invalidate: 'A coarse grid, a grid that ends at the winner, or calibration showing plateaus on noise (2–7% of no-edge searches).' }) +
        ui.panel('Landscape', `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div class="seg" id="lsV" role="group" aria-label="View">${[['heat', 'Heatmap'], ['contour', 'Contour'], ['surface', '3D surface'], ['slices', '2D slices']].map(([k, l]) => `<button data-v="${k}" aria-pressed="${lsView === k}">${l}</button>`).join('')}</div>
            <select id="lsM" aria-label="Metric" style="width:auto">${[['srAnn', 'Sharpe (IS)'], ['sortinoAnn', 'Sortino (IS)'], ['calmar', 'Calmar (IS)'], ['cagr', 'CAGR (IS)'], ['oos', 'Sharpe (OOS)']].map(([k, l]) => `<option value="${k}"${lsMetric === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
            <span class="legend"><span><i style="background:var(--ink);height:3px"></i>winner</span><span><i style="background:var(--good)"></i>plateau (${rg.plateau.length} cells)</span><span><i style="background:var(--warn)"></i>unstable (${rg.unstable.length})</span></span></div>
          ${ui.chart('lsC', 'Parameter landscape of the selection metric', 'tall')}
          <p class="note">${lsView === 'surface' ? 'Drag sideways to rotate.' : lsView === 'slices' ? 'Each line holds one parameter at the winner\'s value; dashed lines are the 10th, 50th and 90th percentiles of the grid.' : 'Hover for values. Scroll to zoom, drag to pan when zoomed, double-click to reset.'}</p>`, ui.exp('lsC')) +
        `<div class="g g2">${ui.panel('Parameter Stability Score', `<p style="font:600 34px var(--mono);margin:0">${L.score}<span class="mute" style="font-size:14px">/100 · ${esc(L.cls)}</span></p>
          <dl class="kv"><dt>Score</dt><dd>100 × (½ · clamp(ratio, 0, 1) + ½ · top share)</dd>
          <dt>Ratio</dt><dd>${f2(L.ratio)} = median of the winner's neighbours (radius 1, ${L.nbCount} cells) ÷ winner = ${f2(L.nbMedian)} ÷ ${f2(L.winner)}</dd>
          <dt>Top share</dt><dd>${pct(L.topShare)} of the neighbours are in the top quartile of the whole grid (≥ ${f2(L.q75)})</dd>
          <dt>Prominence</dt><dd>${f2(L.prominence)} grid standard deviations above the neighbourhood</dd>
          <dt>Moran's I</dt><dd>${f2(L.moran)} spatial autocorrelation (winner excluded); below ${L.thresholds.moranRandom} the surface is treated as random</dd>
          <dt>Classes</dt><dd>no positive region · unstable/random (Moran &lt; ${L.thresholds.moranRandom}) · narrow peak (ratio &lt; ${L.thresholds.ratioPeak}) · moderate (&lt; ${L.thresholds.ratioPlateau}) · stable plateau</dd></dl>`)}
          ${ui.panel('Regions', `<p><b>Plateau</b>: the connected region around the winner where the metric stays at or above 80% of the winner's (${rg.plateau.length} of ${R.N} cells).</p><p><b>Unstable cells</b>: cells that differ from the median of their neighbours by more than 2.5 × the grid's median neighbour difference (${rg.unstable.length} cells). Many unstable cells mean a rough, noise-dominated surface.</p><p class="note">These region rules are descriptive aids with judgemental thresholds; the verdict uses the stability score class only.</p>`)}</div>`;
    },
    bind(sec) {
      sec.querySelectorAll('#lsV button').forEach(b => b.addEventListener('click', () => { lsView = b.dataset.v; OL.renderView('landscape'); }));
      const m = $('lsM'); if (m) m.addEventListener('change', () => { lsMetric = m.value; OL.renderView('landscape'); });
    },
    draw() {
      const R = st.R; if (!R || !R.grid) return; const T = C.theme;
      const cells = lsCells(R, lsMetric), rg = regions(R, cells), cv = $('lsC');
      const W = { i: R.variants[R.best].i, j: R.variants[R.best].j };
      const fmt = lsMetric === 'cagr' ? v => (v * 100).toFixed(0) + '%' : v => v.toFixed(2);
      const tip = c => `<div class="h">${esc(c.label)}</div><div>${esc(R.grid.xLabel)} ${R.grid.xs[c.i]}, ${esc(R.grid.yLabel)} ${R.grid.ys[c.j]}</div><div><b>${Number.isFinite(c.v) ? fmt(c.v) : '—'}</b></div>`;
      if (lsView === 'surface') { C.surface(cv, { nx: R.grid.xs.length, ny: R.grid.ys.length, cells, winner: W, fmt }); return; }
      if (lsView === 'slices') {
        const row = R.variants.filter(v => v.j === W.j).sort((a, b) => a.i - b.i), col = R.variants.filter(v => v.i === W.i).sort((a, b) => a.j - b.j);
        const get = v => lsMetric === 'oos' ? v.oosSR : v.is[lsMetric];
        const all = cells.map(c => c.v).filter(Number.isFinite);
        const n = Math.max(row.length, col.length), x = Array.from({ length: n }, (_, k) => k);
        const pad = a => Array.from({ length: n }, (_, k) => k < a.length ? get(a[k]) : null);
        C.line(cv, { x, series: [{ name: `${R.grid.xLabel} (at ${R.grid.yLabel} ${R.grid.ys[W.j]})`, y: pad(row), color: T.accent, width: 2 }, { name: `${R.grid.yLabel} (at ${R.grid.xLabel} ${R.grid.xs[W.i]})`, y: pad(col), color: T.cool, width: 2 }],
          hlines: [0.1, 0.5, 0.9].map(p => ({ y: OFStats.quantile(all, p), color: T.mute, dash: true, label: 'p' + p * 100 })), xf: v => 'step ' + v, yf: fmt, legend: true });
        return;
      }
      const vals = cells.map(c => c.v).filter(Number.isFinite), lo = Math.min(...vals), hi = Math.max(...vals);
      C.heat(cv, { nx: R.grid.xs.length, ny: R.grid.ys.length, cells, xs: R.grid.xs, ys: R.grid.ys, xLabel: R.grid.xLabel, yLabel: R.grid.yLabel, diverging: lsMetric !== 'cagr' || lo < 0, winner: W, fmt, tip,
        contours: lsView === 'contour' ? [0.25, 0.5, 0.75].map(p => lo + (hi - lo) * p) : [], markCells: [...rg.plateau.map(c => ({ ...c, color: T.good })), ...rg.unstable.map(c => ({ ...c, color: T.warn }))] });
    },
  });
})();
