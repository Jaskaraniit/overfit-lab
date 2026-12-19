/* app.js — Overfit Lab v3 interface. */
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = v => Number.isFinite(v) ? (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) : '—';
  const pct = (v, d = 0) => Number.isFinite(v) ? (v * 100).toFixed(d) + '%' : '—';
  const p3 = v => !Number.isFinite(v) ? '—' : v < 0.001 ? '<0.001' : v.toFixed(3);
  const nfmt = v => !Number.isFinite(v) ? '∞' : v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1);
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const C = OFCharts;
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } } };

  // ================================================================ config
  const DEFAULTS = { source: 'synthetic', family: 'macross', gridN: 12, costBps: 2, longShort: true, trend: 0, years: 10, oosYears: 1, lockYears: 2,
    vol: 18, regimeDays: 150, seed: 39, assets: 1, assetCorr: 0.3, weighting: 'equal', metric: 'sharpe', S: 14, B: 500, ppy: 0, oosFrac: 0.2, lockFrac: 0.15 };
  const PRESETS = [
    { name: 'Pure noise, wide search', cfg: { family: 'macross', gridN: 12, trend: 0, years: 10, seed: 39, assets: 1 } },
    { name: 'Real trend, small search', cfg: { family: 'macross', gridN: 6, trend: 30, years: 10, seed: 34, assets: 1 } },
    { name: 'Real trend, tortured search', cfg: { family: 'tsmom', gridN: 18, trend: 30, years: 10, seed: 34, assets: 1 } },
    { name: 'Mean reversion on noise', cfg: { family: 'meanrev', gridN: 14, trend: 0, years: 8, seed: 29, assets: 1 } },
    { name: 'Three years, 300 variants', cfg: { family: 'tsmom', gridN: 17, trend: 0, years: 3, seed: 14, assets: 1 } },
    { name: 'Six assets, weak edge', cfg: { family: 'tsmom', gridN: 10, trend: 12, years: 10, seed: 5, assets: 6, assetCorr: 0.4, weighting: 'invvol' } },
  ];
  let cfg = { ...DEFAULTS, ...store.get('overfitlab.cfg.v2', {}) };
  let csvText = '', openLockbox = false, mode = store.get('overfitlab.mode', 'researcher');
  const RANGES = { gridN: v => v, costBps: v => (+v).toFixed(1), trend: v => v + '%', years: v => v, oosYears: v => v, lockYears: v => v, vol: v => v + '%',
    regimeDays: v => v, assets: v => v, assetCorr: v => (+v).toFixed(2), oosFrac: v => pct(+v), lockFrac: v => pct(+v) };

  // ledger, protocols, declarations, verifications
  let ledger = store.get('overfitlab.ledger.v2', { experiments: [], lockboxEvents: [] });
  if (!ledger || !Array.isArray(ledger.experiments)) ledger = { experiments: [], lockboxEvents: [] };
  ledger.lockboxEvents = ledger.lockboxEvents || [];
  const saveLedger = () => store.set('overfitlab.ledger.v2', ledger);
  let protocols = store.get('overfitlab.protocols.v3', []);
  let declared = store.get('overfitlab.declared.v3', {});
  const verified = {};       // experiment id -> true/false (this session)
  const redTeams = {};       // experiment id -> red-team result
  let recordCheck = null;    // last verified exported record

  // ================================================================ status & tasks
  const statusEl = $('status');
  function status(state, text) { statusEl.dataset.s = state; $('statusText').textContent = state + (text ? ' · ' + text : ''); }
  function prog(f) { $('prog').style.width = (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + '%'; if (f >= 1) setTimeout(() => { $('prog').style.width = '0'; }, 350); }
  const jobs = {};
  function cancelJob(task) { const j = jobs[task]; if (!j) return; j.w && j.w.terminate(); delete jobs[task]; j.reject(new Error('cancelled')); }
  function runTask(task, c, label, cancellable) {
    return new Promise((resolve, reject) => {
      if (jobs[task]) cancelJob(task);
      let w = null; try { w = new Worker('worker.js'); } catch (e) { w = null; }
      const job = { w, reject, label }; jobs[task] = job;
      const onP = (s, f) => { if (jobs[task] !== job) return; status('RUNNING', `${label}: ${s}`); prog(f); };
      $('cancel').hidden = !cancellable; $('cancel').dataset.task = task;
      status('RUNNING', label);
      const finish = (ok, val) => { if (jobs[task] !== job) return; delete jobs[task]; if (!Object.keys(jobs).length) $('cancel').hidden = true; ok ? resolve(val) : reject(val); };
      const inline = () => setTimeout(() => {
        try {
          const p = onP, res = task === 'analyze' ? OFEngine.analyze(c, p) : task === 'null' ? OFEngine.nullProcess(c, c.M, c.nullSeed, (k, M) => p(`process ${k} of ${M}`, k / M))
            : task === 'fool' ? OFFool.simulate(c, f => p('simulating', f)) : task === 'universes' ? OFResearch.parametricNull(c, f => p('universes', f)) : OFEngine.redTeam(c, {}, p);
          finish(true, res);
        } catch (err) { finish(false, err); }
      }, 15);
      if (!w) { inline(); return; }
      w.onmessage = e => { const m = e.data; if (m.type === 'progress') onP(m.stage, m.f); else { w.terminate(); m.type === 'done' ? finish(true, m.result) : finish(false, new Error(m.message)); } };
      w.onerror = ev => { ev.preventDefault && ev.preventDefault(); w.terminate(); job.w = null; inline(); };
      w.postMessage({ id: 1, task, cfg: c });
    });
  }
  $('cancel').addEventListener('click', () => { const t = $('cancel').dataset.task; cancelJob(t); $('cancel').hidden = true; status('CANCELLED', 'by you'); prog(0); });

  // ================================================================ dataset identity & history
  function engineCfg() {
    const c = { source: cfg.source, family: cfg.family, gridN: +cfg.gridN, costBps: +cfg.costBps, longShort: !!cfg.longShort, metric: cfg.metric,
      S: +cfg.S, B: +cfg.B, assets: cfg.source === 'synthetic' ? +cfg.assets : 1, assetCorr: +cfg.assetCorr, weighting: cfg.weighting };
    if (cfg.source === 'synthetic') Object.assign(c, { seed: +cfg.seed, years: +cfg.years, oosYears: +cfg.oosYears, lockYears: +cfg.lockYears, vol: cfg.vol / 100, trend: cfg.trend / 100, drift: 0, regimeDays: +cfg.regimeDays });
    else Object.assign(c, { csv: csvText, ppy: +cfg.ppy || 0, oosFrac: +cfg.oosFrac, lockFrac: +cfg.lockFrac, seed: 7, todayMs: Date.now() });
    return c;
  }
  const datasetKey = () => cfg.source === 'synthetic' ? OFEngine.syntheticKey(engineCfg()) : OFData.datasetHash(csvText);
  function historyFor(hash, id) {
    const exps = ledger.experiments.filter(e => e.datasetKey === hash && e.id !== id);
    const ev = ledger.lockboxEvents.filter(e => e.datasetKey === hash);
    return { configsOnDataset: exps.length + 1, variantsOnDataset: exps.reduce((a, e) => a + (e.searchSpace?.variants || 0), 0) + 0,
      lockboxOpens: ev.length, lockboxOpenedByOther: ev.some(e => e.id && e.id !== id), events: ev };
  }
  const currentProtocol = () => { const k = R ? R.datasetKey : datasetKey(); return protocols.filter(p => p.datasetKey === k).slice(-1)[0] || null; };

  // ================================================================ analysis
  let R = null, nullRes = null, uniRes = null, timer = null;
  const bump = () => { document.body.dataset.runs = String((+document.body.dataset.runs || 0) + 1); };
  function schedule(d = 450) { clearTimeout(timer); timer = setTimeout(run, d); }
  async function run() { store.set('overfitlab.cfg.v2', cfg); try { await runInner(); } finally { bump(); } }
  async function runInner() {
    if (cfg.source !== 'synthetic' && !csvText.trim()) { status('CANCELLED', 'add a CSV in Setup to analyse your own data'); renderDQ(null); return; }
    const c = engineCfg(), dk = datasetKey();
    const id = OFReport.experimentId(OFEngine.VERSION, dk, OFEngine.normalizeConfig(c), OFEngine.METHODOLOGY);
    c.history = historyFor(dk, id); c.openLockbox = openLockbox;
    try {
      const res = await runTask('analyze', c, 'analysis', true);
      prog(1);
      if (!res.ok) { R = null; renderDQ(res.report); status('FAILED', 'data refused: see Setup'); $('vpill').textContent = 'DATA REFUSED'; $('vpill').dataset.k = 'luck'; return; }
      R = res; R.history = c.history; R.datasetKey = dk; R.engineCfg = { ...c, csv: undefined, history: undefined };
      nullRes = null; uniRes = null;
      record(res, dk);
      renderDQ(res.report);
      status('COMPLETED', `${res.N.toLocaleString()} variants · ${res.cscv.splits.toLocaleString()} CSCV splits · ${res.bootstrap.B} resamples · ${(res.ms / 1000).toFixed(1)} s`);
      renderAll();
    } catch (err) {
      if (err.message === 'cancelled') return;
      prog(0); status('FAILED', err.message);
    }
  }
  function record(res, dk) {
    const rec = OFReport.experimentRecord(res, ctx());
    rec.datasetKey = dk;
    const i = ledger.experiments.findIndex(e => e.id === rec.id);
    if (i >= 0) {
      const old = ledger.experiments[i];
      rec.runs = (old.runs || 1) + 1; rec.firstSeen = old.firstSeen || old.created; rec.reproduced = old.digest === rec.digest;
      if (old.validation?.lockbox && !old.validation.lockbox.sealed && rec.validation.lockbox.sealed) rec.validation.lockbox = old.validation.lockbox;
      if (rec.reproduced) verified[rec.id] = true; else if (old.digest && old.methodologyVersion === rec.methodologyVersion) verified[rec.id] = false;
      ledger.experiments[i] = rec;
    } else { rec.runs = 1; rec.firstSeen = rec.created; ledger.experiments.unshift(rec); }
    if (ledger.experiments.length > 300) ledger.experiments.length = 300;
    saveLedger();
    $('expid').textContent = rec.id;
    R.record = rec;
  }
  /** Context for scores, the audit and the report. */
  function ctx() {
    const id = R && R.record ? R.record.id : null, dk = R ? R.datasetKey : datasetKey();
    const p = currentProtocol();
    let pc = null;
    if (p && R) pc = OFProtocol.compareProtocol(p, OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid), lockInfo(), p.priorExperiments);
    return { redTeam: id ? redTeams[id] : null, reproduced: id ? verified[id] : undefined, declared: declared[dk] || null,
      protocol: p ? { id: p.id, hash: p.hash, late: (p.priorExperiments || 0) > 0, deviations: pc ? pc.deviations.length : 0, comparison: pc } : null,
      configs: R ? R.history.configsOnDataset : 1, history: R ? R.history : null, nullResult: nullRes, universes: uniRes, recordCheck };
  }
  function lockInfo() { const h = R ? R.history : { lockboxOpens: 0, lockboxOpenedByOther: false }; return { opens: h.lockboxOpens, openedByOther: h.lockboxOpenedByOther }; }

  // ================================================================ routing
  const VIEWS = ['dashboard', 'replay', 'selection', 'chance', 'landscape', 'redteam', 'regimes', 'costs', 'metrics', 'lockbox', 'budget', 'protocol', 'audit', 'setup', 'fool', 'experiments', 'report', 'method'];
  let view = 'dashboard';
  function route() {
    const h = location.hash.replace('#', '');
    view = VIEWS.includes(h) ? h : 'dashboard';
    document.querySelectorAll('section.view').forEach(s => { s.hidden = s.dataset.view !== view; });
    document.querySelectorAll('#nav a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + view ? 'page' : 'false'));
    const act = document.querySelector('#nav a[aria-current=page]'); act && act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    C.hideTip();
    if (view === 'fool' && !foolRes) runFool();
    if (view === 'experiments') renderLedger();
    if (view === 'method') renderMethod();
    if (R) renderView(view);
    requestAnimationFrame(drawView);
  }
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

  // ================================================================ theme for charts
  const probe = document.createElement('span'); probe.style.display = 'none'; document.body.appendChild(probe);
  function readTheme() { for (const k of ['ink', 'mute', 'rule', 'faint', 'panel', 'panel2', 'bg', 'hot', 'cool', 'good', 'bad', 'warn']) { probe.style.color = `var(--${k})`; C.theme[k] = getComputedStyle(probe).color; } }

  // ================================================================ rendering
  function renderAll() {
    if (!R) return;
    $('vpill').textContent = R.verdict.label.toUpperCase() + (R.verdict.provisional ? ' · PROVISIONAL' : ''); $('vpill').dataset.k = R.verdict.key;
    renderNavBadges();
    for (const v of ['dashboard', 'selection', 'chance', 'landscape', 'redteam', 'regimes', 'costs', 'metrics', 'lockbox', 'budget', 'protocol', 'audit', 'report', 'replay']) renderView(v);
    if (view === 'experiments') renderLedger();
    drawView();
  }
  function renderView(v) {
    if (!R) return;
    ({ dashboard: renderDashboard, selection: renderSelection, chance: renderChance, landscape: renderLandscapeText, redteam: renderRedTeam, regimes: renderRegimes,
      costs: renderCosts, metrics: renderMetrics, lockbox: renderLockbox, budget: renderBudget, protocol: renderProtocol, audit: renderAudit, report: renderReport, replay: renderReplay }[v] || (() => {}))();
  }
  function badge(id, text, cls) { const e = $(id); if (e) { e.textContent = text; e.className = cls || ''; } }
  function renderNavBadges() {
    const x = ctx();
    badge('n-sel', pct(R.dsr.central.dsr), R.dsr.central.dsr >= 0.95 ? 'good' : R.dsr.central.dsr >= 0.5 ? 'warn' : 'bad');
    badge('n-ch', uniRes ? ordinal(Math.round(OFResearch.locate(R.winner.is.srAnn, uniRes.maxima).percentile * 100)) : '');
    const rt = x.redTeam; badge('n-rt', rt ? `${rt.counts.fail}✗ ${rt.counts.warn}⚠` : '', rt ? (rt.counts.fail ? 'bad' : rt.counts.warn ? 'warn' : 'good') : '');
    badge('n-ls', R.landscape ? String(R.landscape.score) : '', R.landscape ? (R.landscape.score >= 70 ? 'good' : R.landscape.score >= 50 ? 'warn' : 'bad') : '');
    badge('n-co', R.costs ? (Number.isFinite(R.costs.breakEvenSharpe.at) ? Math.round(R.costs.breakEvenSharpe.at) + 'bp' : '>100bp') : '');
    badge('n-me', `${Math.round(R.metricAgreement * 4)}/4`, R.metricAgreement >= 0.75 ? 'good' : 'warn');
    badge('n-lb', R.lockbox.sealed ? 'sealed' : 'open', R.checks.find(c => c.id === 'lockbox_state').status === 'fail' ? 'bad' : '');
    badge('n-pr', x.protocol ? (x.protocol.deviations ? x.protocol.deviations + '✗' : '✓') : 'none', x.protocol ? (x.protocol.deviations ? 'bad' : 'good') : 'warn');
    const a = audit(); badge('n-au', a.verdict, a.verdict === 'PASS' ? 'good' : a.verdict === 'FAIL' ? 'bad' : 'warn');
  }
  function scores() { return OFProtocol.evidenceScores(R, ctx()); }

  // ---------------------------------------------------------------- dashboard
  function renderDashboard() {
    const w = R.winner, v = R.verdict, d = R.dsr, x = ctx();
    $('qa').innerHTML = `
      <div><small>WHAT DID I FIND?</small><b>${esc(w.label)} · Sharpe ${f2(w.is.srAnn)}</b><p>Best of ${R.N.toLocaleString()} by ${esc(R.selection.name)}, ${(R.split.nIS / R.ppy).toFixed(1)} in-sample years. ${R.oos ? `Out of sample: ${f2(R.oos.srAnn)}.` : ''}</p></div>
      <div><small>HOW MUCH DID I SEARCH?</small><b>${R.N.toLocaleString()} variants ≈ ${nfmt(d.central.n)} independent bets</b><p>Range ${nfmt(d.aggressive.n)}–${nfmt(d.conservative.n)}. ${R.history.configsOnDataset} configuration${R.history.configsOnDataset > 1 ? 's' : ''} recorded on this dataset${x.declared ? '; extra search declared' : '; search outside this tool not declared'}.</p></div>
      <div><small>HOW MUCH SHOULD I TRUST IT?</small><b data-k="${v.key}">${esc(v.label)}${v.provisional ? ' (provisional)' : ''}</b><p>${esc(v.epistemic.label)}: ${esc(v.epistemic.text)}</p></div>`;
    const k = [['RAW SHARPE', f2(w.is.srAnn), 'in-sample, after costs'], ['ADJUSTED SHARPE', f2(R.haircut.bootstrap.srAnn), 'bootstrap multiple-testing'], ['OOS SHARPE', R.oos ? f2(R.oos.srAnn) : '—', R.oos ? `${R.oos.years.toFixed(1)} unseen yrs` : 'no OOS period'],
      ['DSR', pct(d.central.dsr), 'P(true SR > 0 | search)'], ['PBO', pct(R.cscv.pbo), 'selection instability'], ['VARIANTS', R.N.toLocaleString(), `${R.split.nIS.toLocaleString()} periods each`], ['EFFECTIVE TRIALS', nfmt(d.central.n), `${nfmt(d.aggressive.n)}–${nfmt(d.conservative.n)}`]];
    $('kpi').innerHTML = k.map(([a, b, c]) => `<div><small>${a}</small><b>${esc(b)}</b><span>${esc(c)}</span></div>`).join('');
    const s = scores();
    const H = [['Evidence of skill', s.selection, s.rules.selection], ['Selection robustness', s.robustness, s.rules.robustness], ['Out-of-sample evidence', s.oos, s.rules.oos],
      ['Data integrity', s.integrity, s.rules.integrity], ['Reproducibility', s.reproducibility, s.rules.reproducibility], ['Search disclosure', s.disclosure, s.rules.disclosure]];
    $('health').innerHTML = H.map(([l, v2, rule]) => `<div title="${esc(rule)}"><span>${esc(l)}</span><span class="tr"><i class="${v2 < 40 ? 'lo' : v2 < 70 ? 'mid' : 'hi'}" style="width:${v2}%"></i></span><b>${v2}</b></div>`).join('');
    renderPipeline();
    $('wfcap').textContent = `Annualised Sharpe of ${w.label}, from raw to realised. Bars show the change at each step; red means it fell.`;
    $('eqcap').textContent = `Growth of 1 and drawdown of ${w.label}. In-sample, out-of-sample${R.lockbox.sealed ? ' (lockbox not shown: sealed)' : ' and lockbox'}.`;
  }
  let stageOpen = null;
  function stages() {
    const d = R.dsr, x = ctx(), dataCheck = R.checks.find(c => c.id === 'data'), lb = R.checks.find(c => c.id === 'lockbox_state');
    const st = v => v >= 0.95 ? 'pass' : v >= 0.5 ? 'warn' : 'fail';
    const rt = x.redTeam;
    const sc = scores();
    return [
      { key: 'data', name: 'DATA', val: `${(R.split.total / R.ppy).toFixed(1)} yrs`, stat: R.dataset.description, status: dataCheck.status, warn: R.report.warnings.map(w => w.msg), why: 'Everything later depends on clean, time-ordered data. Suspicious values are reported, never silently fixed.', link: 'setup' },
      { key: 'search', name: 'SEARCH', val: R.N.toLocaleString(), stat: `≈ ${nfmt(d.central.n)} independent (${nfmt(d.aggressive.n)}–${nfmt(d.conservative.n)})`, status: R.history.configsOnDataset > 3 || !x.declared ? 'warn' : 'pass',
        warn: [R.history.configsOnDataset > 1 ? `${R.history.configsOnDataset} configurations tried on this dataset` : null, !x.declared ? 'Search outside this tool not declared' : null].filter(Boolean), why: 'Every variant is a lottery ticket. Correlated variants are fewer tickets than they look, but not one.', link: 'budget' },
      { key: 'winner', name: 'WINNER', val: f2(R.winner.is.srAnn), stat: `${R.winner.label} by ${R.selection.name}`, status: 'na', warn: R.landscape && /peak|random/.test(R.landscape.cls) ? [`Landscape: ${R.landscape.cls}`] : [], why: 'The best in-sample variant. Its Sharpe is biased upwards by construction.', link: 'landscape' },
      { key: 'adjust', name: 'SELECTION ADJ.', val: pct(d.central.dsr), stat: `DSR; haircut Sharpe ${f2(R.haircut.bootstrap.srAnn)}`, status: st(d.central.dsr),
        warn: [d.aggressive.dsr >= 0.95 !== d.conservative.dsr >= 0.95 ? 'Conclusion depends on the trial-count estimator' : null, R.spa.pConsistent <= 0.05 !== d.central.dsr >= 0.95 ? 'SPA and DSR disagree' : null].filter(Boolean), why: 'Charges the winner for the search: the luck benchmark for N trials, and family-wise bootstrap tests.', link: 'selection' },
      { key: 'robust', name: 'ROBUSTNESS', val: rt ? `${rt.counts.pass}✓ ${rt.counts.warn}⚠ ${rt.counts.fail}✗` : sc.robustness + '/100', stat: rt ? 'red-team attack' : `${R.landscape ? R.landscape.cls + '; ' : ''}${Math.round(R.metricAgreement * 4)}/4 metrics significant`,
        status: sc.robustness >= 70 ? 'pass' : sc.robustness >= 50 ? 'warn' : 'fail', warn: rt ? rt.tests.filter(t => t.status === 'fail').map(t => 'Fails: ' + t.attack) : ['Red-team attack not run yet'], why: 'Does the result survive perturbation, other metrics, costs, regimes and re-timing?', link: rt ? 'redteam' : 'landscape' },
      { key: 'lockbox', name: 'LOCKBOX', val: R.lockbox.sealed ? 'sealed' : f2(R.lockbox.srAnn), stat: R.oos ? `OOS ${f2(R.oos.srAnn)} · ${R.lockbox.years.toFixed(1)}-yr lockbox` : 'no OOS', status: lb.status === 'fail' ? 'fail' : R.lockbox.sealed ? 'warn' : R.lockbox.srAnn > 0 ? 'pass' : 'fail',
        warn: [lb.status === 'fail' ? lb.title : null, R.lockbox.sealed ? 'Final test not run' : null].filter(Boolean), why: 'Unseen data, read once. A second reading or a search after reading it turns it into in-sample data.', link: 'lockbox' },
      { key: 'verdict', name: 'FINAL VERDICT', val: R.verdict.label, stat: R.verdict.epistemic.label, status: { survives: 'pass', fragile: 'warn', unproven: 'warn', luck: 'fail' }[R.verdict.key], warn: R.verdict.provisional ? ['Provisional until the lockbox is opened'] : [], why: R.verdict.fired, link: 'method' },
    ];
  }
  function renderPipeline() {
    const S = stages();
    $('pipe').innerHTML = S.map(s => `<button type="button" data-k="${s.key}" aria-expanded="${stageOpen === s.key}"><i class="${s.status}"></i><small>${s.name}</small><b>${esc(s.val)}</b><span>${esc(s.stat)}</span></button>`).join('');
    const s = S.find(z => z.key === stageOpen) || S.find(z => z.key === 'verdict');
    $('stage').innerHTML = `<h3>${esc(s.name)} — ${esc(s.val)}</h3><dl><dt>Result</dt><dd>${esc(s.stat)}</dd><dt>Status</dt><dd><span class="tag ${s.status === 'na' ? 'na' : s.status}">${s.status === 'na' ? 'measurement' : s.status}</span></dd><dt>Warnings</dt><dd>${s.warn.length ? s.warn.map(esc).join('<br>') : 'none'}</dd><dt>Why it matters</dt><dd>${esc(s.why)}</dd></dl><p style="margin:10px 0 0"><a href="#${s.link}" style="color:var(--cool)">Inspect this stage →</a></p>`;
  }
  $('pipe').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; stageOpen = b.dataset.k; renderPipeline(); });

  function drawDashboard() {
    C.waterfall($('wf'), { steps: R.waterfall });
    const S = R.series, n = S.ret.length, x = Array.from({ length: n }, (_, i) => i / R.ppy);
    let e = 0, pk = 0; const eq = [], dd = [];
    for (const r of S.ret) { e += Math.log1p(Math.max(r, -0.999999)); if (e > pk) pk = e; eq.push(Math.expm1(e)); dd.push(-(-Math.expm1(-(pk - e)))); }
    const bands = segBands();
    const eqC = $('eq'), ddC = $('dd');
    eqC._group = ddC._group = () => [eqC, ddC];
    C.line(eqC, { x, series: [{ name: R.winner.label, y: eq, color: C.theme.ink, width: 1.8 }], bands, xf: v => 'yr ' + (+v).toFixed(1), yf: v => (v > 0 ? '+' : '') + Math.round(v * 100) + '%', brush: true, zero: true });
    C.line(ddC, { x, series: [{ name: 'drawdown', y: dd, color: C.theme.bad, width: 1.2, fill: C.alpha(C.theme.bad, 0.15) }], bands, xf: v => 'yr ' + (+v).toFixed(1), yf: v => Math.round(v * 100) + '%', brush: true, yMax: 0, legend: false });
  }
  function segBands() {
    const S = R.series, y = n => n / R.ppy, T = C.theme;
    const b = [{ x0: 0, x1: y(S.nIS), color: 'transparent', label: 'IN-SAMPLE' }];
    if (S.nOOS) b.push({ x0: y(S.nIS), x1: y(S.nIS + S.nOOS), color: C.alpha(T.cool, 0.12), label: 'OOS' });
    if (S.nLockShown) b.push({ x0: y(S.nIS + S.nOOS), x1: y(S.nIS + S.nOOS + S.nLockShown), color: C.alpha(T.warn, 0.12), label: 'LOCKBOX' });
    return b;
  }

  // ---------------------------------------------------------------- selection
  function renderSelection() {
    const d = R.dsr;
    const cards = [['AGGRESSIVE', d.aggressive, 'min(participation ratio, effective rank)'], ['CENTRAL', d.central, 'effective rank of the correlation matrix'], ['CONSERVATIVE', d.conservative, 'max(90% variance, clusters, effective rank)'], ['BOOTSTRAP-IMPLIED', d.bootstrap, 'N matching the bootstrap null']];
    $('est').innerHTML = cards.map(([a, x, h]) => `<div><small>${a}</small><b>${nfmt(x.n)}</b><span>DSR <b class="n" style="display:inline;font-size:13px" title="probability">${pct(x.dsr, 1)}</b> · luck ${f2(x.sr0Ann)}</span><span>${esc(h)}</span></div>`).join('');
    const rows = [['Aggressive', 'participation ratio / effective rank', d.aggressive], ['Central', 'effective rank', d.central], ['Conservative', '90% variance, clusters at ρ 0.5', d.conservative], ['Bootstrap-implied', 'matches the bootstrap null', d.bootstrap], ['All variants independent', 'raw count', d.raw], ['Every search on this dataset', `${R.history.configsOnDataset} configuration(s) in the ledger`, d.session]];
    const tag = x => x.dsr >= 0.95 ? '<span class="tag pass">significant</span>' : x.dsr >= 0.5 ? '<span class="tag warn">not significant</span>' : '<span class="tag fail">below luck</span>';
    $('efft').tBodies[0].innerHTML = rows.map(([n, h, x]) => `<tr${n === 'Central' ? ' class="hl"' : ''}><th scope="row" style="font-weight:500">${esc(n)}<br><span class="hint">${esc(h)}</span></th><td class="n">${nfmt(x.n)}</td><td class="n">${f2(x.sr0Ann)}</td><td class="n">${pct(x.dsr, 1)}</td><td>${tag(x)}</td></tr>`).join('');
    const flips = [d.aggressive, d.central, d.conservative, d.bootstrap].map(x => x.dsr >= 0.95);
    $('effnote').textContent = (flips.every(Boolean) ? 'Every estimator agrees the winner is significant. ' : flips.some(Boolean) ? 'The conclusion depends on the trial-count estimator, so it is fragile. ' : 'No estimator makes the winner significant. ')
      + `Average |ρ| ${f2(R.eff.avgAbsCorr)}${R.eff.degenerate ? `; ${R.eff.degenerate} variants never traded` : ''}${R.eff.subsampled ? `; spectral estimators used ${R.eff.nUsed} variants and were scaled` : ''}. Exact expected maximum in production; the paper's closed form gives ${pct(R.dsrPaper.dsr, 1)} at the central N.`;
    const be = R.sensitivity.breakEven;
    $('senscap').textContent = be.never ? 'The winner is not significant even as a single pre-registered test.' : `The deflated Sharpe stays above 95% only while the search counts as fewer than ${Number.isFinite(be.n) ? '≈ ' + nfmt(be.n) : '10⁹'} independent trials. Markers show each estimator.`;
    const sig = [['DSR (central N)', pct(d.central.dsr, 1), d.central.dsr >= 0.95, 'Assumes N independent, normally distributed Sharpe estimates.'], ["White's Reality Check", 'p ' + p3(R.rc.p), R.rc.p <= 0.05, 'Max mean return vs cash, stationary bootstrap; not studentised.'],
      ["Hansen's SPA", 'p ' + p3(R.spa.pConsistent), R.spa.pConsistent <= 0.05, `Studentised; bounds ${p3(R.spa.pLower)}–${p3(R.spa.pUpper)}. Over-rejects on short-vol-like skew (calibration).`], ['Bootstrap max-Sharpe', 'p ' + p3(R.haircut.bootstrap.pAdj), R.haircut.bootstrap.pAdj <= 0.05, 'Keeps correlation between variants; single-step family-wise.']];
    const nsig = sig.filter(s => s[2]).length;
    $('discap').textContent = nsig === 4 ? 'All four tests call the winner significant.' : nsig === 0 ? 'None of the four tests calls the winner significant.' : `The tests disagree: ${sig.filter(s => s[2]).map(s => s[0]).join(', ')} say significant; ${sig.filter(s => !s[2]).map(s => s[0]).join(', ')} do not. Treat the evidence as fragile.`;
    $('dis').innerHTML = sig.map(([n, v, ok, a]) => `<div><small>${esc(n.toUpperCase())}</small><b>${esc(v)}</b><span class="tag ${ok ? 'pass' : 'fail'}">${ok ? 'significant' : 'not significant'}</span><p>${esc(a)}</p></div>`).join('');
    $('bootcap').textContent = `${R.bootstrap.B} stationary-bootstrap resamples (mean block ${R.bootstrap.block}, seed ${R.bootstrap.seed}): with no skill, the best variant beats its own true Sharpe by ${f2(R.bootstrap.nullMeanMaxAnn)} on average.`;
    $('corrcap').textContent = `${R.corrPreview.idx.length} of ${R.N} variants in grid order. Average |ρ| ${f2(R.eff.avgAbsCorr)}.`;
    $('logitcap').textContent = `CSCV: ${R.cscv.S} blocks of ${R.cscv.blockLen}, ${R.cscv.splits.toLocaleString()} splits, ranked by ${R.selection.name}. Red: below the median variant out of sample (PBO ${pct(R.cscv.pbo)}).`;
    $('degcap').textContent = `One dot per split for the variant chosen in sample. Slope ${f2(R.cscv.reg.slope)}; lost money out of sample in ${pct(R.cscv.pLoss)} of splits.`;
  }
  function drawSelection() {
    const T = C.theme, d = R.dsr, sv = R.sensitivity;
    const xs = sv.grid.map(g => Math.log10(g.n));
    const marks = [['aggr', d.aggressive.n], ['central', d.central.n], ['cons', d.conservative.n], ['boot', d.bootstrap.n], ['raw', d.raw.n]].map(([l, n]) => ({ x: Math.log10(Math.max(1, n)), label: l, color: l === 'central' ? T.ink : T.mute }));
    C.line($('sens'), { x: xs, series: [{ name: 'deflated Sharpe', y: sv.grid.map(g => g.dsr), color: T.ink, width: 2 }], hlines: [{ y: 0.95, color: T.good, dash: true, label: '95%' }, { y: 0.5, color: T.bad, dash: true, label: '50%' }], marks,
      xf: v => 'N=' + nfmt(Math.pow(10, v)), yf: v => Math.round(v * 100) + '%', yMin: 0, yMax: 1.02, legend: false });
    const v = R.variants.map(x => x.is.srAnn);
    C.hist($('hist'), { values: v, zero: true, color: x => x >= R.winner.is.srAnn - 0.02 ? T.ink : C.alpha(T.mute, 0.55), marks: [
      { x: d.aggressive.sr0Ann, color: T.mute, dash: true, label: `luck, aggressive ${f2(d.aggressive.sr0Ann)}` }, { x: d.central.sr0Ann, color: T.warn, dash: true, label: `luck, central ${f2(d.central.sr0Ann)}` },
      { x: d.conservative.sr0Ann, color: T.bad, dash: true, label: `luck, conservative ${f2(d.conservative.sr0Ann)}` }, { x: R.winner.is.srAnn, color: T.ink, label: `winner ${f2(R.winner.is.srAnn)}` }] });
    C.hist($('bootnull'), { values: R.bootstrap.nullMax, zero: true, color: x => x >= R.winner.is.srAnn ? T.bad : C.alpha(T.mute, 0.55), marks: [{ x: R.winner.is.srAnn, color: T.ink, label: `your winner ${f2(R.winner.is.srAnn)} · p ${p3(R.haircut.bootstrap.pAdj)}` }] });
    const n = R.corrPreview.idx.length, cells = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cells.push({ i, j: n - 1 - j, v: R.corrPreview.m[j * n + i], a: R.corrPreview.labels[i], b: R.corrPreview.labels[j] });
    C.heat($('corr'), { nx: n, ny: n, cells, xs: new Array(n).fill(''), ys: new Array(n).fill(''), xLabel: 'variants in grid order', diverging: true, fmt: v => v.toFixed(2), tip: c => `<div class="h">${esc(c.a)} × ${esc(c.b)}</div><div>ρ = <b>${c.v.toFixed(3)}</b></div>` });
    const vis = R.split.visible, x = Array.from({ length: R.curves[0].length }, (_, i) => i / (R.curves[0].length - 1) * vis / R.ppy);
    const faint = C.alpha(T.mute, Math.max(0.06, Math.min(0.3, 8 / R.N)));
    C.line($('fan'), { x, series: [...R.curves.map((c, k) => k === R.best ? null : { y: c, color: faint, width: 1 }).filter(Boolean), { name: R.winner.label, y: R.curves[R.best], color: T.ink, width: 2 }],
      bands: segBands(), xf: v => 'yr ' + (+v).toFixed(1), yf: v => (v > 0 ? '+' : '') + Math.round(Math.expm1(v) * 100) + '%', brush: true });
    C.hist($('logit'), { values: R.cscv.logits, bins: 36, zero: true, color: x => x <= 0 ? T.bad : C.alpha(T.mute, 0.55), marks: [{ x: 0, color: T.ink, label: `PBO ${pct(R.cscv.pbo)}` }] });
    C.scatter($('scatter'), { points: R.cscv.pairs, line: { a: R.cscv.reg.intercept * Math.sqrt(R.ppy), b: R.cscv.reg.slope }, xLabel: 'in-sample Sharpe of the chosen variant' });
  }

  // ---------------------------------------------------------------- chance
  function renderChance() {
    if (!$('uN').dataset.touched) { $('uN').value = R.N; $('uT').value = R.T; $('uRho').value = Math.min(0.98, Math.max(0, +R.eff.avgAbsCorr.toFixed(2))); }
    $('uRhoo').textContent = (+$('uRho').value).toFixed(2);
    $('unihint').textContent = `Your winner: Sharpe ${f2(R.winner.is.srAnn)} from ${R.N} variants over ${R.T.toLocaleString()} periods.`;
    const src = R.cfg.source;
    $('nullhow').textContent = src === 'synthetic' ? 'Same simulator, trend and drift set to zero, new seeds; same grid, costs and selection rule.' : src === 'prices' ? 'Your demeaned returns, block-bootstrapped jointly across assets.' : 'Not available for uploaded variants: the generating data is unknown.';
    $('runNull').disabled = src === 'variants';
    $('uOut').hidden = !uniRes; if (uniRes) renderUniverses();
    $('nullout').hidden = !nullRes; if (nullRes) renderNull();
  }
  async function runUniverses() {
    if (!R) return;
    const p = { sims: +$('uSims').value, N: Math.max(1, +$('uN').value | 0), T: Math.max(30, +$('uT').value | 0), rho: +$('uRho').value, dist: $('uDist').value, seed: Math.max(1, +$('uSeed').value | 0), ppy: R.ppy };
    $('uRun').disabled = true;
    try { uniRes = await runTask('universes', p, 'alternate universes', true); prog(1); status('COMPLETED', `${uniRes.sims.toLocaleString()} universes`); renderChance(); renderNavBadges(); drawView(); }
    catch (err) { if (err.message !== 'cancelled') status('FAILED', err.message); }
    $('uRun').disabled = false;
  }
  function renderUniverses() {
    const u = uniRes, obs = R.winner.is.srAnn, L = OFResearch.locate(obs, u.maxima);
    $('uY').textContent = f2(obs); $('uYp').textContent = `${R.winner.label}: best of ${R.N} on your data`;
    $('uR').textContent = f2(u.quantiles.p50); $('uRp').textContent = `median best-of-${u.N.toLocaleString()} across ${u.sims.toLocaleString()} universes with no edge`;
    $('uQ').innerHTML = [['P50', u.quantiles.p50], ['P90', u.quantiles.p90], ['P95', u.quantiles.p95], ['P99', u.quantiles.p99]].map(([a, b]) => `<div><small>${a}</small><b>${f2(b)}</b></div>`).join('');
    $('uAns').innerHTML = `If there were no edge, a search like yours would produce a winner at least this good in <b>${pct(1 - L.percentile, 1)}</b> of universes: your result is at the <b>${ordinal(Math.max(1, Math.round(L.percentile * 100)))} percentile</b>, p = ${p3(L.p)} (95% CI ${p3(L.pCI[0])}–${p3(L.pCI[1])}).`;
    $('uCap').textContent = `${u.sims.toLocaleString()} universes · N ${u.N.toLocaleString()} · T ${u.T.toLocaleString()} · ρ ${u.rho.toFixed(2)} · ${u.dist === 'normal' ? 'normal, large-T sampling distribution' : u.dist === 't4' ? 'Student-t(4) paths' : 'negative-skew paths'} · seed ${u.seed}. Expected maximum if the variants were independent: ${f2(u.expectedMaxIndependent)}; simulated mean with ρ: ${f2(u.mean)}.`;
  }
  async function runNull() {
    if (!R) return;
    const c = { ...engineCfg(), M: +$('nullM').value, nullSeed: Math.max(1, +$('nullSeed').value | 0) };
    $('runNull').disabled = true;
    try { nullRes = await runTask('null', c, 'null research', true); prog(1); status('COMPLETED', `${nullRes.M} null research processes`); renderChance(); renderReport(); drawView(); }
    catch (err) { if (err.message !== 'cancelled') status('FAILED', err.message); }
    $('runNull').disabled = R.cfg.source === 'variants';
  }
  const scoreObs = () => { const m = R.selection.metric, w = R.winner.is; return m === 'sharpe' ? w.srAnn : m === 'sortino' ? w.sortinoAnn : m === 'calmar' ? w.calmar : w.cagr; };
  function renderNull() {
    const L = OFResearch.locate(scoreObs(), nullRes.winners);
    $('nullAns').innerHTML = `${L.exceed} of ${nullRes.M} replays of your research process on markets with no edge found a winner at least as good as yours: <b>${ordinal(Math.max(1, Math.round(L.percentile * 100)))} percentile</b>, p = ${p3(L.p)} (95% CI ${p3(L.pCI[0])}–${p3(L.pCI[1])}).`;
    const q = p => OFStats.quantile(nullRes.winners, p);
    $('nullstats').innerHTML = [['MEDIAN WINNER', f2(q(0.5))], ['P95', f2(q(0.95))], ['PROCESSES', nullRes.M], ['SEED', nullRes.seed]].map(([a, b]) => `<div><small>${a}</small><b>${esc(String(b))}</b></div>`).join('');
  }
  function drawChance() {
    const T = C.theme;
    if (uniRes) { const u = uniRes; C.hist($('uHist'), { values: u.maxima, color: x => x >= R.winner.is.srAnn ? T.bad : C.alpha(T.mute, 0.55), marks: [{ x: u.quantiles.p95, color: T.warn, dash: true, label: 'P95 ' + f2(u.quantiles.p95) }, { x: u.quantiles.p99, color: T.bad, dash: true, label: 'P99 ' + f2(u.quantiles.p99) }, { x: R.winner.is.srAnn, color: T.ink, label: 'YOUR RESULT ' + f2(R.winner.is.srAnn) }] }); }
    if (nullRes) C.hist($('nullHist'), { values: nullRes.winners, color: x => x >= scoreObs() ? T.bad : C.alpha(T.mute, 0.55), marks: [{ x: scoreObs(), color: T.ink, label: 'YOUR RESULT ' + f2(scoreObs()) }] });
  }

  // ---------------------------------------------------------------- landscape
  let lsView = 'heat';
  function lsCells() {
    const m = $('lsMetric').value;
    if (m === 'stab') return { cells: R.landscapeLocal.map(c => ({ ...c, label: R.variants.find(v => v.i === c.i && v.j === c.j)?.label })), name: 'Local instability (s.d. of the 3×3 neighbourhood)', diverging: false };
    const get = { is: v => v.is.srAnn, adj: v => v.is.srAnn - R.inflationAnn, oos: v => v.oosSR, mdd: v => -v.is.mdd }[m];
    const name = { is: 'In-sample Sharpe', adj: `Bias-corrected Sharpe (IS − ${f2(R.inflationAnn)})`, oos: 'Out-of-sample Sharpe', mdd: 'Max drawdown (shown negative)' }[m];
    return { cells: R.variants.map(v => ({ i: v.i, j: v.j, v: get(v), label: v.label })), name, diverging: m !== 'stab' };
  }
  function renderLandscapeText() {
    $('lsNone').hidden = !!R.grid;
    document.querySelectorAll('#v-landscape .ls-top, #v-landscape .sec').forEach(e => { e.hidden = !R.grid; });
    if (!R.grid) return;
    const L = R.landscape;
    $('lsScore').textContent = L.score; $('lsClass').textContent = L.cls; $('lsClass').className = /plateau/.test(L.cls) ? 'good' : /moderate/.test(L.cls) ? 'warn' : 'bad';
    $('lsWhy').textContent = L.why;
    const oosCorr = (() => { const a = R.variants.filter(v => v.oosSR !== null); if (a.length < 3) return null; return spearman(a.map(v => v.is.srAnn), a.map(v => v.oosSR)); })();
    const kv = [['Neighbourhood median / winner', Number.isFinite(L.ratio) ? pct(L.ratio) : '—'], ['Neighbours in the top quartile', pct(L.topShare)], ["Moran's I (smoothness)", L.moran.toFixed(2)], ['Prominence (s.d. above neighbours)', f2(L.prominence)], ['Stability score', L.score + ' / 100'],
      ['IS→OOS rank correlation of the surface', oosCorr === null ? '—' : oosCorr.toFixed(2)]];
    $('lsKv').innerHTML = kv.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('');
    const wv = R.variants[R.best], grid = [];
    for (let dj = 1; dj >= -1; dj--) for (let di = -1; di <= 1; di++) { const v = R.variants.find(z => z.i === wv.i + di && z.j === wv.j + dj); grid.push(`<div class="${!di && !dj ? 'w' : ''}">${v ? f2(v.is.srAnn) : '·'}</div>`); }
    $('lsMini').style.gridTemplateColumns = 'repeat(3,minmax(0,1fr))'; $('lsMini').innerHTML = grid.join('');
    $('slx').textContent = `Slice: ${R.grid.xLabel} at ${R.grid.yLabel} = ${wv.y}`; $('sly').textContent = `Slice: ${R.grid.yLabel} at ${R.grid.xLabel} = ${wv.x}`;
  }
  function spearman(a, b) {
    const rk = x => { const o = x.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]); const r = new Array(x.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
    const ra = rk(a), rb = rk(b), n = a.length, ma = (n - 1) / 2;
    let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (ra[i] - ma) * (rb[i] - ma); sa += (ra[i] - ma) ** 2; sb += (rb[i] - ma) ** 2; }
    return s / Math.sqrt(sa * sb);
  }
  function drawLandscape() {
    if (!R.grid) return;
    const T = C.theme, g = R.grid, { cells, name, diverging } = lsCells(), wv = R.variants[R.best];
    $('lsTitle').textContent = name; $('lsCap').textContent = `${g.xLabel} across, ${g.yLabel} up. Outlined: the winner. ${lsView === 'surface' ? 'Drag to rotate.' : 'Hover a cell for details.'}`;
    const vals = cells.map(c => c.v).filter(Number.isFinite);
    const tip = c => { const v = R.variants.find(z => z.i === c.i && z.j === c.j); return `<div class="h">${esc(v ? v.label : '')}</div><div>${esc(name)}: <b>${f2(c.v)}</b></div>${v ? `<div>IS ${f2(v.is.srAnn)} · OOS ${f2(v.oosSR)} · MDD ${pct(v.is.mdd)}</div>` : ''}`; };
    if (lsView === 'surface') C.surface($('ls'), { nx: g.xs.length, ny: g.ys.length, cells, winner: { i: wv.i, j: wv.j } });
    else C.heat($('ls'), { nx: g.xs.length, ny: g.ys.length, cells, xs: g.xs, ys: g.ys, xLabel: g.xLabel, diverging, winner: { i: wv.i, j: wv.j }, contours: lsView === 'contour' ? [0.5, 0.75, 0.9].map(p => OFStats.quantile(vals, p)) : null, tip });
    const sl = OFResearch.slices(cells, g.xs.length, g.ys.length, wv.i, wv.j);
    const sline = (cv, xsArr, ys, xl) => C.line(cv, { x: xsArr.map((_, k) => k), series: [{ name, y: ys, color: T.ink, width: 2 }], hlines: [{ y: sl.p90, color: T.mute, dash: true, label: 'P90' }, { y: sl.p50, color: T.mute, dash: true, label: 'median' }, { y: sl.p10, color: T.mute, dash: true, label: 'P10' }],
      marks: [{ x: xl, color: T.warn, label: 'winner' }], xf: k => String(xsArr[Math.round(k)] ?? ''), legend: false });
    sline($('sliceX'), g.xs, sl.row, wv.i); sline($('sliceY'), g.ys, sl.col, wv.j);
  }

  // ---------------------------------------------------------------- red team
  function renderRedTeam() {
    const rt = R.record && redTeams[R.record.id];
    if (!rt) { $('rtSum').innerHTML = ''; $('rtList').innerHTML = '<p class="mute">Not run for this experiment yet. The attack re-runs the analysis, 40 shuffled-time searches and three bootstrap variants in a background worker.</p>'; return; }
    $('rtSum').innerHTML = `<span class="tag pass">${rt.counts.pass} survive</span><span class="tag warn">${rt.counts.warn} sensitive</span><span class="tag fail">${rt.counts.fail} fail</span>${rt.counts['n/a'] ? `<span class="tag na">${rt.counts['n/a']} not applicable</span>` : ''}`;
    const mk = { pass: '✓', warn: '⚠', fail: '✗', 'n/a': '·' }, verb = { pass: 'Survives', warn: 'Sensitive to', fail: 'Fails', 'n/a': 'Not applicable:' };
    $('rtList').innerHTML = rt.tests.map(t => `<div class="${t.status === 'n/a' ? 'na' : t.status}"><i>${mk[t.status]}</i><div><b>${verb[t.status]} ${esc(t.attack.toLowerCase())}</b><span class="d">${esc(t.detail)}</span><span class="d" style="opacity:.75">Rule: ${esc(t.rule)}</span></div><span class="v">${esc(t.value)}</span></div>`).join('');
  }
  async function runRedTeam() {
    if (!R) return;
    $('rtRun').disabled = true;
    try {
      const res = await runTask('redteam', { ...engineCfg(), history: R.history }, 'red team', true);
      prog(1); redTeams[R.record.id] = res; status('COMPLETED', `red team: ${res.counts.fail} fail, ${res.counts.warn} sensitive`);
      if (R.record) { R.record.redTeam = { counts: res.counts, tests: res.tests.map(t => ({ id: t.id, status: t.status, value: t.value })) }; saveLedger(); }
      renderAll();
    } catch (err) { if (err.message !== 'cancelled') status('FAILED', err.message); }
    $('rtRun').disabled = false;
  }

  // ---------------------------------------------------------------- regimes & rolling
  function renderRegimes() {
    $('rgNone').hidden = !!R.regimes; $('rgBody').hidden = !R.regimes;
    if (!R.regimes) return;
    $('rgT').tBodies[0].innerHTML = R.regimes.table.map(r => `<tr><th scope="row" style="font-weight:500">${esc(r.regime)}</th><td class="n">${r.years.toFixed(1)}</td><td class="n ${r.srAnn < 0 ? 'bad' : ''}">${f2(r.srAnn)}</td><td class="n">${pct(r.annRet, 1)}</td><td class="n">${pct(r.vol, 1)}</td><td class="n">${pct(r.mdd, 1)}</td></tr>`).join('');
    const ru = R.regimes.rules;
    $('rgCap').textContent = `Bull/bear: sign of the market's trailing ${ru.trendLookback}-period return. High/low vol: trailing ${ru.volLookback}-period volatility vs the median of its past values. Crisis: market more than ${ru.crisisDrawdown * 100}% below its running peak. All decided with data up to the previous period; first ${ru.trendLookback} periods unlabelled.`;
  }
  function drawRegimes() {
    const T = C.theme, S = R.series, n = S.ret.length, x = Array.from({ length: n }, (_, i) => i / R.ppy), xf = v => 'yr ' + (+v).toFixed(1);
    const W = +$('rollW').value;
    $('rollCap').textContent = `Window ${W} periods (${(W / R.ppy).toFixed(1)} years). Beta is to the equal-weight market. Dashed lines: full-sample values. Drag on any chart to zoom all of them.`;
    const ro = OFResearch.rolling(S.ret, S.mkt, S.turn, W, R.ppy);
    const bands = segBands();
    const charts = ['rgEq', 'rSh', 'rVol', 'rBeta', 'rTo'].map($).filter(c => c && !(c.id === 'rgEq' && !R.regimes));
    const group = () => charts;
    charts.forEach(c => { c._group = group; c._onRange = r => drawTimeline(r); });
    if (R.regimes) {
      let e = 0; const eq = S.ret.map(r => (e += Math.log1p(Math.max(r, -0.999999)), Math.expm1(e)));
      C.line($('rgEq'), { x, series: [{ name: R.winner.label, y: eq, color: T.ink, width: 1.6 }], bands, xf, yf: v => Math.round(v * 100) + '%', brush: true });
      C.bars($('rgBars'), { rows: R.regimes.table.map(r => ({ label: r.regime, value: r.srAnn, color: r.srAnn >= 0 ? C.alpha(T.ink, 0.65) : T.bad, sub: `${r.years.toFixed(1)} yrs · return ${pct(r.annRet, 1)} · vol ${pct(r.vol, 1)} · MDD ${pct(r.mdd, 1)}` })) });
      drawTimeline($('rgEq')._range || null);
    }
    const full = OFStats.perfMetrics(Float64Array.from(S.ret), R.ppy);
    C.line($('rSh'), { x, series: [{ name: `rolling Sharpe (${W})`, y: ro.sharpe, color: T.ink }], hlines: [{ y: 0, color: T.mute }, { y: full.srAnn, color: T.warn, dash: true, label: 'full ' + f2(full.srAnn) }], bands, xf, brush: true });
    C.line($('rVol'), { x, series: [{ name: 'rolling volatility', y: ro.vol, color: T.cool }, { name: 'drawdown', y: ro.dd.map(v => -v), color: T.bad, width: 1 }], bands, xf, yf: v => Math.round(v * 100) + '%', brush: true });
    if (S.mkt) C.line($('rBeta'), { x, series: [{ name: 'rolling beta to market', y: ro.beta, color: T.ink }], hlines: [{ y: 0, color: T.mute }], bands, xf, brush: true }); else $('rBeta').hidden = true;
    if (S.turn) C.line($('rTo'), { x, series: [{ name: 'rolling turnover (× a year)', y: ro.turnover, color: T.mute }], bands, xf, brush: true, zero: true }); else $('rTo').hidden = true;
  }
  function drawTimeline(range) {
    const cv = $('rgTl'); if (!R || !R.regimes || !cv.clientWidth) return;
    const g = (() => { const dpr = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w, h }; })();
    const { ctx, w } = g, T = C.theme, L = R.regimes.labels, n = R.series.ret.length / R.ppy;
    const r = range || [0, n], box = { l: 48, r: w - 10 };
    const rows = [['trend', { bull: T.good, bear: T.bad }], ['vol', { 'high vol': T.warn, 'low vol': C.alpha(T.cool, 0.6) }], ['stress', { crisis: T.bad, normal: C.alpha(T.mute, 0.25) }]];
    ctx.font = '10px "IBM Plex Mono", monospace'; ctx.textBaseline = 'middle';
    rows.forEach(([k, cols], ri) => {
      const lab = L[k], m = lab.length, y = 4 + ri * 20;
      ctx.fillStyle = T.mute; ctx.textAlign = 'right'; ctx.fillText(k, box.l - 6, y + 7);
      for (let i = 0; i < m; i++) {
        const t0 = i / m * n, t1 = (i + 1) / m * n; if (t1 < r[0] || t0 > r[1]) continue;
        const a = box.l + (Math.max(t0, r[0]) - r[0]) / (r[1] - r[0]) * (box.r - box.l), b = box.l + (Math.min(t1, r[1]) - r[0]) / (r[1] - r[0]) * (box.r - box.l);
        ctx.fillStyle = lab[i] ? cols[lab[i]] : C.alpha(T.mute, 0.08); ctx.fillRect(a, y, Math.max(0.6, b - a + 0.4), 14);
      }
    });
  }
  $('rollW').addEventListener('change', () => { if (R) drawRegimes(); });

  // ---------------------------------------------------------------- costs
  function renderCosts() {
    $('coNone').hidden = !!R.costs; $('coBody').hidden = !R.costs;
    if (!R.costs) return;
    const cc = R.costs, be = cc.breakEvenSharpe, bd = cc.breakEvenDSR, cur = cc.rows.find(r => r.current);
    const fmtBe = b => b.below ? 'already ≤ at 0 bps' : Number.isFinite(b.at) ? '≈ ' + b.at.toFixed(0) + ' bps' : '> 100 bps';
    $('coQ').innerHTML = [['SHARPE AT ' + cc.currentBps + ' BPS', f2(cur.winnerSR)], ['EDGE GONE (SHARPE ≤ 0)', fmtBe(be)], ['EVIDENCE GONE (DSR < 95%)', fmtBe(bd)], ['COST DRAG / YR NOW', pct(cur.annCost, 2)]].map(([a, b]) => `<div><small>${a}</small><b>${esc(b)}</b></div>`).join('');
    $('coT').tBodies[0].innerHTML = cc.rows.map(r => `<tr${r.current ? ' class="hl"' : ''}><td class="n" style="text-align:left">${r.bps}${r.current ? ' (current)' : ''}</td><td class="n ${r.winnerSR < 0 ? 'bad' : ''}">${f2(r.winnerSR)}</td><td class="n">${pct(r.annCost, 2)}</td><td class="n">${pct(r.dsr, 1)}</td><td class="small">${esc(R.variants[r.bestIdx].label)} · ${f2(r.bestSR)}</td></tr>`).join('');
  }
  function drawCosts() {
    if (!R.costs) return;
    const T = C.theme, rows = R.costs.rows, x = rows.map(r => r.bps);
    C.line($('coSh'), { x, series: [{ name: 'fixed winner', y: rows.map(r => r.winnerSR), color: T.ink, width: 2 }, { name: 'best variant at each cost', y: rows.map(r => r.bestSR), color: T.mute, dash: true }], hlines: [{ y: 0, color: T.bad }], marks: [{ x: R.costs.currentBps, label: 'current', color: T.warn }], xf: v => Math.round(v) + ' bps', zero: true });
    C.line($('coDsr'), { x, series: [{ name: 'deflated Sharpe, fixed winner', y: rows.map(r => r.dsr), color: T.ink, width: 2 }], hlines: [{ y: 0.95, color: T.good, dash: true, label: '95%' }], marks: [{ x: R.costs.currentBps, label: 'current', color: T.warn }], xf: v => Math.round(v) + ' bps', yf: v => Math.round(v * 100) + '%', yMin: 0, yMax: 1.02 });
  }

  // ---------------------------------------------------------------- metrics
  function renderMetrics() {
    const vt = { evidence: 'pass', inconclusive: 'warn', 'likely luck': 'fail' };
    $('metT').tBodies[0].innerHTML = R.robustness.map(x => `<tr${x.metric === R.selection.metric ? ' class="hl"' : ''}><th scope="row" style="font-weight:500">${esc(x.name)}</th><td>${esc(x.label)}</td><td class="n">${f2(x.srAnn)}</td><td class="n">${f2(x.adjSR)}</td><td class="n">${x.oosSR === null ? '—' : f2(x.oosSR)}</td><td class="n">${pct(x.dsr, 1)}</td><td class="n">${pct(x.pbo)}</td><td><span class="tag ${vt[x.reading]}">${x.reading}</span></td></tr>`).join('');
    $('maScore').textContent = `${Math.round(R.metricAgreement * 4)} / 4`;
    $('maLab').textContent = R.metricAgreement >= 0.75 ? 'metrics agree' : R.metricAgreement > 0 ? 'metrics disagree' : 'no metric finds evidence';
    $('maLab').className = R.metricAgreement >= 0.75 ? 'good' : 'warn';
    $('maRule').textContent = `Agreement = share of the four selection metrics whose winner keeps a deflated Sharpe ≥ 95%. The verdict needs ${OFVerdict.THRESHOLDS.metricAgreement * 100}% (3 of 4), not unanimity: CAGR rewards leverage and can disagree for reasons unrelated to skill.`;
  }
  function drawMetrics() {
    const T = C.theme, rows = [];
    for (const x of R.robustness) { rows.push({ label: `${x.name} · IS`, value: x.srAnn, color: C.alpha(T.ink, 0.65) }, { label: `${x.name} · adjusted`, value: x.adjSR, color: C.alpha(T.warn, 0.8) }); if (x.oosSR !== null) rows.push({ label: `${x.name} · OOS`, value: x.oosSR, color: x.oosSR >= 0 ? C.alpha(T.cool, 0.8) : T.bad }); }
    C.bars($('metBars'), { rows });
  }

  // ---------------------------------------------------------------- lockbox
  function renderLockbox() {
    const s = R.split, y = n => (n / R.ppy).toFixed(1), tot = s.nIS + s.nOOS + s.nLock;
    const seg = (cls, n, t) => n ? `<div class="${cls}" style="flex:${n}" title="${t}: ${y(n)} yrs">${n / tot > 0.14 ? t : ''}</div>` : '';
    $('timeline').innerHTML = seg('is', s.nIS, 'IN-SAMPLE') + seg('oos', s.nOOS, 'OOS') + seg('lb' + (R.lockbox.sealed ? '' : ' open'), s.nLock, R.lockbox.sealed ? 'LOCKBOX' : 'LOCKBOX · OPEN');
    $('tlkey').innerHTML = `<span><i style="background:var(--panel2)"></i>In-sample ${y(s.nIS)} yrs</span>${s.nOOS ? `<span><i style="background:color-mix(in srgb,var(--cool) 28%,var(--panel))"></i>Out-of-sample ${y(s.nOOS)} yrs</span>` : ''}${s.nLock ? `<span><i style="background:repeating-linear-gradient(135deg,var(--panel),var(--panel) 3px,var(--panel2) 3px,var(--panel2) 6px)"></i>Lockbox ${y(s.nLock)} yrs · ${R.lockbox.sealed ? 'sealed' : 'opened'}</span>` : ''}<span class="mute">${s.warm}-period warm-up before</span>`;
    const lbc = R.checks.find(c => c.id === 'lockbox_state'), pv = R.lockbox.preview;
    $('lockstate').innerHTML = `<div><small>STATE</small><b class="${lbc.status === 'fail' ? 'bad' : ''}">${R.lockbox.sealed ? (lbc.status === 'fail' ? 'SEALED · CONTAMINATED' : 'SEALED') : (lbc.status === 'fail' ? 'OPENED · REUSED' : 'OPENED ONCE')}</b></div><div><small>LOCKBOX DATA HASH</small><b>${pv ? pv.dataHash : '—'}</b></div><div><small>OPENINGS ON THIS DATASET</small><b>${R.history.lockboxOpens}</b></div>`;
    const mk = { pass: '✓', warn: '⚠', fail: '✗' };
    $('checks').innerHTML = R.checks.map(c => `<div class="${c.status}"><i>${mk[c.status]}</i><div><b>${esc(c.title)}</b><span class="d">${esc(c.detail)}</span></div></div>`).join('');
    const o = R.oos;
    $('oosres').innerHTML = o ? `<div class="row" style="gap:22px;margin:6px 0"><div><span class="hint">WINNER</span><br><b class="num" style="font-size:26px">${f2(o.srAnn)}</b></div><div><span class="hint">IN SAMPLE</span><br><b class="num" style="font-size:26px">${f2(R.winner.is.srAnn)}</b></div><div><span class="hint">RANK</span><br><b class="num" style="font-size:26px">${ordinal(Math.round(o.rankPct * 100))}</b></div></div><p class="small mute" style="margin:6px 0 0">${o.years.toFixed(1)} years; median variant ${f2(o.medianSR)}; PSR(0) ${pct(o.psr0, 1)}. Standard error of a ${o.years.toFixed(1)}-year Sharpe ≈ ${f2(1 / Math.sqrt(o.years))}: it can expose a collapse but rarely confirms an edge alone.</p>` : '<p class="mute">No out-of-sample period in this design.</p>';
    if (!s.nLock) $('lockres').innerHTML = '<p class="mute">No lockbox in this design.</p>';
    else if (R.lockbox.sealed) $('lockres').innerHTML = `<p style="margin:0 0 6px"><b>Preview</b> (metadata only, no performance): periods ${pv.startPeriod.toLocaleString()}–${pv.endPeriod.toLocaleString()} after warm-up, ${y(s.nLock)} years, data hash <code>${pv.dataHash}</code>.</p>${lbc.status === 'fail' ? `<p class="bad small">${esc(lbc.detail)}</p>` : ''}<div class="row"><button class="btn primary" id="openLock" type="button">Evaluate: open the lockbox</button><span class="hint">Recorded in the ledger with the experiment ID and the data hash.</span></div>`;
    else { const L = R.lockbox; $('lockres').innerHTML = `<div class="row" style="gap:22px"><div><span class="hint">LOCKBOX SHARPE</span><br><b class="num" style="font-size:26px">${f2(L.srAnn)}</b></div><div><span class="hint">RANK</span><br><b class="num" style="font-size:26px">${ordinal(Math.round(L.rankPct * 100))}</b></div><div><span class="hint">PSR(0)</span><br><b class="num" style="font-size:26px">${pct(L.psr0)}</b></div></div><p class="small mute" style="margin:6px 0 0">CAGR ${pct(L.cagr, 1)}, max drawdown ${pct(L.mdd, 1)}. Changing any setting re-seals the view; the opening stays on record and any later search on this dataset is flagged.</p>`; }
    const ev = R.history.events;
    $('lockLog').innerHTML = ev.length ? '<ul style="margin:0;padding-left:18px">' + ev.map(e => `<li><span class="mono">${esc(e.at)}</span> · ${esc(e.id || 'unknown experiment')}${e.dataHash ? ` · data ${esc(e.dataHash)}` : ''}</li>`).join('') + '</ul>' : '<span class="mute">No openings recorded.</span>';
    const b = $('openLock'); if (b) b.addEventListener('click', confirmOpen);
  }
  function confirmOpen() {
    const d = document.createElement('div'); d.className = 'dialog';
    d.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="dlgT"><h3 id="dlgT">Open the lockbox?</h3><p>Do this once, when you will not change the strategy again. The opening is recorded against this dataset with the experiment ID and the lockbox data hash. Any later search on this dataset will be flagged as having seen the lockbox.</p><div class="row"><button class="btn primary" id="dlgOk" type="button">Open it</button><button class="btn" id="dlgNo" type="button">Not yet</button></div></div>`;
    document.body.appendChild(d);
    const close = () => d.remove();
    d.querySelector('#dlgNo').onclick = close; d.addEventListener('click', e => { if (e.target === d) close(); });
    d.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    d.querySelector('#dlgOk').onclick = () => { close(); doOpenLockbox(); };
    d.querySelector('#dlgOk').focus();
  }
  function doOpenLockbox() {
    if (!R || !R.split.nLock) return;
    ledger.lockboxEvents.push({ datasetKey: R.datasetKey, id: R.record ? R.record.id : null, at: OFReport.localISO(), dataHash: R.lockbox.preview ? R.lockbox.preview.dataHash : null });
    saveLedger(); openLockbox = true; location.hash = '#lockbox'; run();
  }

  // ---------------------------------------------------------------- budget
  function knownSearch() {
    const exps = ledger.experiments.filter(e => e.datasetKey === R.datasetKey);
    const set = k => new Set(exps.map(k)).size;
    return { configs: exps.length || 1, variants: exps.reduce((a, e) => a + (e.searchSpace?.variants || 0), 0), families: set(e => e.searchSpace?.family), metrics: set(e => e.selectionMetric), costs: set(e => e.config?.costBps), grids: set(e => e.config?.gridN) };
  }
  function renderBudget() {
    const K = knownSearch(), dec = declared[R.datasetKey] || null;
    const B = OFProtocol.searchBudget(K, dec, { N: R.N, nEff: R.eff.central });
    const be = R.sensitivity.breakEven;
    $('bud').innerHTML = `<div><small>KNOWN SEARCH</small><b>${B.known.variants.toLocaleString()}</b><p>variants in ${K.configs} recorded configuration${K.configs > 1 ? 's' : ''} on this dataset: ${K.families} famil${K.families > 1 ? 'ies' : 'y'}, ${K.metrics} selection metric${K.metrics > 1 ? 's' : ''}, ${K.costs} cost level${K.costs > 1 ? 's' : ''}, ${K.grids} grid size${K.grids > 1 ? 's' : ''}.</p></div>
      <div><small>DECLARED SEARCH</small><b>${dec ? '×' + B.declared.multiplier.toLocaleString() + (B.declared.extraVariants ? ' + ' + B.declared.extraVariants.toLocaleString() : '') : 'not declared'}</b><p>${dec ? `Declared alternatives multiply the search by up to ${B.declared.multiplier.toLocaleString()}: between ${B.declared.lower.toLocaleString()} and ${B.declared.upper.toLocaleString()} variants in total.` : 'Declare below what you tried outside this tool.'}</p></div>
      <div class="u"><small>UNKNOWN SEARCH</small><b>unverifiable</b><p>${be.never ? 'Not significant even with N = 1.' : `The result stays significant only if the whole search, disclosed or not, amounts to fewer than ${Number.isFinite(be.n) ? '≈ ' + nfmt(be.n) : '10⁹'} independent trials.`}</p></div>`;
    $('decl').innerHTML = OFProtocol.DECISIONS.map(([k, l, h]) => `<div class="f"><label for="d-${k}" title="${esc(h)}">${esc(l)}</label><input id="d-${k}" type="number" min="1" step="1" value="${dec ? (dec[k] || 1) : 1}" inputmode="numeric"></div>`).join('') + `<div class="f"><label for="d-extraVariants" title="Variants tested elsewhere, e.g. in a notebook">Extra variants tested elsewhere</label><input id="d-extraVariants" type="number" min="0" step="1" value="${dec ? (dec.extraVariants || 0) : 0}" inputmode="numeric"></div>`;
    const m = R.winner.is, V = R.variance.used / R.ppy, dsrN = n => OFStats.dsrExact(m.sr, R.T, m.skew, m.kurt, Math.max(1, n), V).dsr;
    const rows = [['This run only', R.N, R.eff.central], ['Every recorded configuration on this dataset', B.known.variants, B.known.nEff]];
    if (B.declared) rows.push(['Known + declared (additive, lower bound)', B.declared.lower, B.declared.nEffLower], ['Known × declared (multiplicative, upper bound)', B.declared.upper, B.declared.nEffUpper]);
    $('budT').tBodies[0].innerHTML = rows.map(([l, n, ne]) => { const d = dsrN(ne); return `<tr><th scope="row" style="font-weight:500">${esc(l)}</th><td class="n">${Math.round(n).toLocaleString()}</td><td class="n">${nfmt(ne)}</td><td class="n ${d < 0.95 ? (d < 0.5 ? 'bad' : 'warn') : 'good'}">${pct(d, 1)}</td></tr>`; }).join('');
    $('budNote').textContent = `Scaling assumes undisclosed search was as redundant as this run (N_eff/N = ${B.ratio.toFixed(3)}). Unknown search is not in any row.`;
  }
  $('declSave').addEventListener('click', () => {
    if (!R) return;
    const d = { savedAt: OFReport.localISO() };
    for (const [k] of OFProtocol.DECISIONS) d[k] = Math.max(1, +$('d-' + k).value | 0);
    d.extraVariants = Math.max(0, +$('d-extraVariants').value | 0);
    declared[R.datasetKey] = d; store.set('overfitlab.declared.v3', declared);
    $('declMsg').textContent = 'Saved for this dataset.'; renderAll();
  });

  // ---------------------------------------------------------------- protocol
  function renderProtocol() {
    const p = currentProtocol();
    $('prNone').hidden = !!p; $('prHas').hidden = !p;
    const spec = OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid);
    const show = v => typeof v === 'object' && v !== null ? JSON.stringify(v).replace(/[{}"]/g, '').replace(/,/g, ', ').replace(/:/g, ': ') : String(v ?? '—');
    if (!p) { $('prSpec').tBodies[0].innerHTML = Object.entries(spec).map(([k, v]) => `<tr><th scope="row" style="font-weight:500">${esc(k)}</th><td class="small mono">${esc(show(v).slice(0, 240))}</td></tr>`).join(''); return; }
    const cmp = OFProtocol.compareProtocol(p, spec, lockInfo(), p.priorExperiments);
    $('prHead').innerHTML = `<div><small>PROTOCOL ID</small><b>${esc(p.id)}</b></div><div><small>SHA-256</small><b style="font-size:13px">${esc(p.hash)}</b></div><div><small>FROZEN</small><b style="font-size:14px">${esc(p.frozenAt)}</b></div>`;
    const icon = s => s === 'unchanged' || s === 'untouched' || s === 'opened once' ? '<span class="tag pass">✓ ' + s + '</span>' : s === 'late' ? '<span class="tag warn">⚠ frozen late</span>' : '<span class="tag fail">✗ ' + s + '</span>';
    $('prCmp').tBodies[0].innerHTML = cmp.rows.map(r => `<tr><th scope="row" style="font-weight:500">${esc(r.label)}</th><td>${icon(r.status)}</td><td class="small mono">${esc(show(r.protocol).slice(0, 160))}</td><td class="small mono">${esc(show(r.actual).slice(0, 160))}</td></tr>`).join('');
    const late = cmp.rows.find(r => r.field === 'timing').status === 'late';
    $('prNote').textContent = cmp.ok ? 'The research run matches the frozen protocol.' + (late ? ' But the protocol was frozen after earlier searches on this dataset, so it cannot prove those searches did not shape it (audit: conditional).' : '') : `${cmp.deviations.length} deviation${cmp.deviations.length > 1 ? 's' : ''} from the protocol. They are recorded in the audit and the report and cannot be removed; freeze a new protocol to start a new, separately recorded line of research.`;
  }
  function freeze() {
    if (!R) return;
    const spec = OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid);
    const prior = ledger.experiments.filter(e => e.datasetKey === R.datasetKey).length - 1; // the current run is in the ledger already
    const p = OFProtocol.freezeProtocol(spec, $('prHyp').value, OFReport.localISO());
    protocols.push({ ...p, datasetKey: R.datasetKey, priorExperiments: Math.max(0, prior) });
    store.set('overfitlab.protocols.v3', protocols); renderAll(); status('COMPLETED', 'protocol ' + p.id + ' frozen');
  }
  $('prFreeze').addEventListener('click', freeze);
  $('prNew').addEventListener('click', () => { $('prHas').hidden = true; $('prNone').hidden = false; renderProtocolForm(); });
  function renderProtocolForm() { const spec = OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid); $('prSpec').tBodies[0].innerHTML = Object.entries(spec).map(([k, v]) => `<tr><th scope="row" style="font-weight:500">${esc(k)}</th><td class="small mono">${esc(typeof v === 'object' && v ? JSON.stringify(v).slice(0, 240) : String(v ?? '—'))}</td></tr>`).join(''); }

  // ---------------------------------------------------------------- audit
  function audit() {
    const x = ctx();
    return OFProtocol.auditVerdict({ checks: R.checks, reproduced: x.reproduced, recordIntegrity: recordCheck && recordCheck.id === (R.record && R.record.id) ? recordCheck.ok : undefined,
      protocol: x.protocol ? { deviations: x.protocol.comparison ? x.protocol.comparison.deviations : [], late: x.protocol.late } : null, declared: !!x.declared, lockboxSealed: R.lockbox.sealed && R.split.nLock > 0 });
  }
  function renderAudit() {
    const a = audit(), x = ctx(), rec = R.record;
    $('avV').textContent = a.verdict; $('avV').dataset.v = a.verdict;
    $('avWhy').innerHTML = [...a.fail.map(f => `<li class="bad">${esc(f)}</li>`), ...a.conditions.map(c => `<li class="warn">${esc(c)}</li>`)].join('') || '<li class="good">Every check passed, the protocol was followed, the search is declared, the lockbox was opened once and the result reproduces.</li>';
    const integrity = OFProtocol.recordHash(OFReport.experimentRecord(R, x));
    $('hashes').innerHTML = [['Experiment ID', rec.id], ['Dataset hash', R.dataset.hash], ['Result digest', rec.digest], ['Record integrity', integrity], ['Protocol', x.protocol ? `${x.protocol.id} · ${x.protocol.hash}` : 'none'], ['Software / methodology', `v${R.version} / ${R.methodology}`],
      ['Reproducibility', x.reproduced === true ? 'verified in this session' : x.reproduced === false ? 'MISMATCH' : 'not yet verified'], ['Exported record', recordCheck ? `${recordCheck.id}: ${recordCheck.ok ? 'integrity hash matches' : 'TAMPERED or corrupted'}` : 'none checked']]
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const dec = x.declared;
    $('auSearch').innerHTML = [['Search space', R.grid ? `${R.family}: ${R.grid.xs.length} × ${R.grid.ys.length} grid` : R.family], ['Variants', R.N.toLocaleString()], ['Effective trials', `${nfmt(R.dsr.aggressive.n)} / ${nfmt(R.dsr.central.n)} / ${nfmt(R.dsr.conservative.n)}`],
      ['Configurations on dataset', R.history.configsOnDataset], ['Declared search', dec ? `declared ${esc(dec.savedAt)}` : 'not declared'], ['Lockbox', `${R.lockbox.sealed ? 'sealed' : 'opened'}; ${R.history.lockboxOpens} opening(s) recorded`], ['Selection metric', R.selection.name], ['Seeds', `market ${R.cfg.source === 'synthetic' ? R.cfg.seed : '—'}, bootstrap ${R.bootstrap.seed}`]]
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join('');
    const mk = { pass: '✓', warn: '⚠', fail: '✗' };
    $('auChecks').innerHTML = R.checks.map(c => `<div class="${c.status}"><i>${mk[c.status]}</i><div><b>${esc(c.title)}</b></div></div>`).join('');
    const T = (n, v, ok) => `<tr><th scope="row" style="font-weight:500">${esc(n)}</th><td class="n">${esc(v)}</td><td>${ok === null ? '<span class="tag na">info</span>' : `<span class="tag ${ok ? 'pass' : 'fail'}">${ok ? 'significant' : 'not significant'}</span>`}</td></tr>`;
    $('auCorr').tBodies[0].innerHTML = [T('Deflated Sharpe, central N', pct(R.dsr.central.dsr, 1), R.dsr.central.dsr >= 0.95), T('Deflated Sharpe, conservative N', pct(R.dsr.conservative.dsr, 1), R.dsr.conservative.dsr >= 0.95), T('Bootstrap max-Sharpe', 'p ' + p3(R.haircut.bootstrap.pAdj), R.haircut.bootstrap.pAdj <= 0.05),
      T("Hansen's SPA", 'p ' + p3(R.spa.pConsistent), R.spa.pConsistent <= 0.05), T("White's Reality Check", 'p ' + p3(R.rc.p), R.rc.p <= 0.05), T('PBO (selection instability)', pct(R.cscv.pbo), null), T('Haircut Sharpe', f2(R.haircut.bootstrap.srAnn), null)].join('');
  }
  $('auRepro').addEventListener('click', async () => {
    if (!R) return;
    const want = R.record.digest, id = R.record.id;
    $('auMsg').textContent = 'Re-running the experiment from its configuration…';
    try {
      const c = { ...engineCfg(), history: R.history, openLockbox: !R.lockbox.sealed };
      const r2 = await runTask('analyze', c, 'reproducibility check', true);
      const ok = r2.ok && OFReport.resultDigest(r2) === want; verified[id] = ok; prog(1);
      $('auMsg').textContent = ok ? `✓ Reproduced exactly: digest ${want.slice(0, 16)}.` : '✗ The re-run produced a different digest.';
      status(ok ? 'COMPLETED' : 'FAILED', ok ? 'reproduced exactly' : 'reproduction mismatch'); renderAll();
    } catch (err) { if (err.message !== 'cancelled') status('FAILED', err.message); }
  });
  $('auFile').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        let txt = String(fr.result);
        if (/^\s*</.test(txt)) { const doc = new DOMParser().parseFromString(txt, 'text/html'); const s = doc.getElementById('experiment'); if (!s) throw new Error('no embedded experiment record'); txt = s.textContent; }
        const rec = JSON.parse(txt); const ok = OFProtocol.recordIntegrity(rec);
        recordCheck = { id: rec.id, ok, digest: rec.digest };
        const same = R && R.record && rec.id === R.record.id;
        $('auMsg').textContent = `${rec.id}: integrity hash ${ok ? 'matches the content' : 'does NOT match — the record was altered'}.${same ? (rec.digest === R.record.digest ? ' Its result digest matches the current run.' : ' Its result digest differs from the current run.') : ' Load its configuration from the ledger to compare results.'}`;
        renderAll();
      } catch (err) { $('auMsg').textContent = 'Could not read that file: ' + err.message + '.'; }
    };
    fr.readAsText(f);
  });

  // ---------------------------------------------------------------- replay
  let rpStep = 0, rpTimer = null;
  const RP = ['DATA LOADED', 'SEARCH PERFORMED', 'WINNER SELECTED', 'SEARCH PENALTY', 'ROBUSTNESS', 'LOCKBOX', 'FINAL VERDICT'];
  function renderReplay() {
    $('rpSteps').innerHTML = RP.map((s, i) => `<button type="button" role="tab" data-i="${i}" ${i === rpStep ? 'aria-current="step"' : ''} class="${i < rpStep ? 'done' : ''}">${i + 1}. ${s}</button>`).join('');
    const d = R.dsr, w = R.winner;
    const T = [
      [`${(R.split.total / R.ppy).toFixed(1)} years`, `${R.dataset.description}. ${R.report.warnings.length ? R.report.warnings.length + ' data warning(s).' : 'Data checks passed.'} Split: ${(R.split.nIS / R.ppy).toFixed(1)} in-sample, ${(R.split.nOOS / R.ppy).toFixed(1)} out-of-sample, ${(R.split.nLock / R.ppy).toFixed(1)} lockbox years.`, 'Cumulative return of the equal-weight market over the visible period.'],
      [`${R.N.toLocaleString()} variants`, `${R.family}${R.grid ? `: ${R.grid.xs.length} × ${R.grid.ys.length} parameter grid` : ''}. Their in-sample Sharpe ratios spread from ${f2(Math.min(...R.variants.map(v => v.is.srAnn)))} to ${f2(Math.max(...R.variants.map(v => v.is.srAnn)))}.`, 'Distribution of in-sample Sharpe ratios across the search.'],
      [f2(w.is.srAnn), `${w.label} has the best in-sample ${R.selection.name}. A naive test would give it a ${pct(R.psr0, 1)} probability of a positive true Sharpe, as if it were the only thing tried.`, 'The winner sits at the right edge of the distribution by construction.'],
      [pct(d.central.dsr, 1), `Charging for ≈ ${nfmt(d.central.n)} independent tries (range ${nfmt(d.aggressive.n)}–${nfmt(d.conservative.n)}) raises the bar to ${f2(d.central.sr0Ann)}. Deflated Sharpe ${pct(d.central.dsr, 1)}; bootstrap p ${p3(R.haircut.bootstrap.pAdj)}; SPA p ${p3(R.spa.pConsistent)}.`, 'Deflated Sharpe as the assumed number of trials grows.'],
      [R.landscape ? `${R.landscape.score}/100` : pct(R.metricAgreement), R.landscape ? `${R.landscape.cls}. ${R.landscape.why}` : `Metric agreement ${pct(R.metricAgreement)}.`, R.grid ? 'In-sample Sharpe across the parameter grid; the winner outlined.' : 'In-sample Sharpe by selection metric.'],
      [R.lockbox.sealed ? 'sealed' : f2(R.lockbox.srAnn), `Out-of-sample Sharpe ${R.oos ? f2(R.oos.srAnn) : '—'}. Lockbox ${R.lockbox.sealed ? 'still sealed' : `opened: Sharpe ${f2(R.lockbox.srAnn)}`}.`, 'The winner through in-sample, out-of-sample and (if opened) lockbox periods.'],
      [R.verdict.label, `${R.verdict.fired} ${R.verdict.epistemic.label}.`, 'Evidence scores (0–100) behind the verdict.'],
    ][rpStep];
    $('rpText').innerHTML = `<p class="hint">STEP ${rpStep + 1} OF 7</p><h2>${RP[rpStep].toLowerCase().replace(/^./, c => c.toUpperCase())}</h2><div class="big">${esc(T[0])}</div><p>${esc(T[1])}</p>`;
    $('rpChartCap').textContent = T[2];
    $('rpPrev').disabled = rpStep === 0; $('rpNext').disabled = rpStep === RP.length - 1;
  }
  function drawReplay() {
    const cv = $('rpChart'), T = C.theme, d = R.dsr;
    cv._spec = null; cv._range = null; cv._group = null;
    if (rpStep === 0) {
      const S = R.series, src = S.mkt || S.ret; let e = 0;
      C.line(cv, { x: src.map((_, i) => i / R.ppy), series: [{ name: S.mkt ? 'equal-weight market' : 'winner', y: src.map(r => (e += Math.log1p(Math.max(r, -0.999999)), Math.expm1(e))), color: T.ink }], bands: segBands(), xf: v => 'yr ' + (+v).toFixed(1), yf: v => Math.round(v * 100) + '%' });
    } else if (rpStep === 1 || rpStep === 2) {
      C.hist(cv, { values: R.variants.map(v => v.is.srAnn), color: x => rpStep === 2 && x >= R.winner.is.srAnn - 0.02 ? T.ink : C.alpha(T.mute, 0.55), marks: rpStep === 2 ? [{ x: R.winner.is.srAnn, color: T.ink, label: 'winner ' + f2(R.winner.is.srAnn) }] : [] });
    } else if (rpStep === 3) {
      const g = R.sensitivity.grid;
      C.line(cv, { x: g.map(z => Math.log10(z.n)), series: [{ name: 'deflated Sharpe', y: g.map(z => z.dsr), color: T.ink, width: 2 }], hlines: [{ y: 0.95, color: T.good, dash: true, label: '95%' }], marks: [{ x: Math.log10(d.central.n), label: 'central N', color: T.warn }], xf: v => 'N=' + nfmt(Math.pow(10, v)), yf: v => Math.round(v * 100) + '%', yMin: 0, yMax: 1.02, legend: false });
    } else if (rpStep === 4) {
      if (R.grid) C.heat(cv, { nx: R.grid.xs.length, ny: R.grid.ys.length, cells: R.variants.map(v => ({ i: v.i, j: v.j, v: v.is.srAnn })), xs: R.grid.xs, ys: R.grid.ys, xLabel: R.grid.xLabel, diverging: true, winner: { i: R.variants[R.best].i, j: R.variants[R.best].j } });
      else C.bars(cv, { rows: R.robustness.map(x => ({ label: x.name, value: x.srAnn })) });
    } else if (rpStep === 5) {
      let e = 0; C.line(cv, { x: R.series.ret.map((_, i) => i / R.ppy), series: [{ name: R.winner.label, y: R.series.ret.map(r => (e += Math.log1p(Math.max(r, -0.999999)), Math.expm1(e))), color: T.ink }], bands: segBands(), xf: v => 'yr ' + (+v).toFixed(1), yf: v => Math.round(v * 100) + '%' });
    } else {
      const s = scores(); C.bars(cv, { rows: [['Evidence of skill', s.selection], ['Selection robustness', s.robustness], ['Out-of-sample', s.oos], ['Data integrity', s.integrity], ['Reproducibility', s.reproducibility], ['Search disclosure', s.disclosure]].map(([l, v]) => ({ label: l, value: v, color: v < 40 ? T.bad : v < 70 ? T.warn : T.good })), fmt: v => String(Math.round(v)) });
    }
  }
  const rpGo = i => { rpStep = Math.max(0, Math.min(RP.length - 1, i)); renderReplay(); drawReplay(); };
  $('rpSteps').addEventListener('click', e => { const b = e.target.closest('button'); if (b) rpGo(+b.dataset.i); });
  $('rpPrev').addEventListener('click', () => rpGo(rpStep - 1)); $('rpNext').addEventListener('click', () => rpGo(rpStep + 1));
  $('rpPlay').addEventListener('click', () => {
    if (rpTimer) { clearInterval(rpTimer); rpTimer = null; $('rpPlay').textContent = 'Play'; return; }
    if (rpStep === RP.length - 1) rpGo(0);
    $('rpPlay').textContent = 'Pause';
    rpTimer = setInterval(() => { if (rpStep >= RP.length - 1 || view !== 'replay') { clearInterval(rpTimer); rpTimer = null; $('rpPlay').textContent = 'Play'; return; } rpGo(rpStep + 1); }, 2600);
  });
  addEventListener('keydown', e => { if (view !== 'replay' || e.target.closest('input,textarea,select') || !$('pal').hidden) return; if (e.key === 'ArrowRight') rpGo(rpStep + 1); if (e.key === 'ArrowLeft') rpGo(rpStep - 1); });

  // ---------------------------------------------------------------- fool yourself
  let foolRes = null, foolTimer = null;
  const FKEYS = ['fN', 'fYears', 'fRho', 'fEdge', 'fNoise', 'fFrac', 'fAssets', 'fReopt', 'fCost'];
  const FFMT = { fN: v => Math.round(Math.pow(10, v)).toLocaleString(), fYears: v => v, fRho: v => (+v).toFixed(2), fEdge: v => v + '%', fNoise: v => v + '%', fFrac: v => pct(+v), fAssets: v => v, fReopt: v => v, fCost: v => v };
  async function runFool() {
    for (const k of FKEYS) $(k + 'o').textContent = FFMT[k]($(k).value);
    const p = { N: Math.round(Math.pow(10, +$('fN').value)), years: +$('fYears').value, rho: +$('fRho').value, structure: $('fStruct').value, edge: $('fEdge').value / 100, noise: $('fNoise').value / 100,
      edgeFrac: +$('fFrac').value, assets: +$('fAssets').value, assetCorr: 0.3, reopt: +$('fReopt').value, metric: $('fMetric').value, seed: Math.max(1, +$('fSeed').value | 0), oosYears: 2, costBps: +$('fCost').value, turnover: 12 };
    if (p.metric === 'sortino' || p.metric === 'calmar') p.N = Math.min(p.N, 1000);
    try { foolRes = await runTask('fool', p, 'fool-yourself lab', false); prog(1); status('COMPLETED', 'simulated researchers'); renderFool(); if (view === 'fool') drawFool(); }
    catch (err) { if (err.message !== 'cancelled') status('FAILED', err.message); }
  }
  function renderFool() {
    const r = foolRes, L = r.last;
    const k = [['VARIANTS', L.n.toLocaleString(), ''], ['WINNER SHARPE (EXPECTED)', f2(L.apparent), 'r'], ['TRUE SHARPE OF PICK', f2(L.truth), ''], ['NAIVE FALSE-POSITIVE', pct(L.naive), 'r'], ['DSR SAYS SIGNIFICANT', pct(L.dsr), ''], ['PBO', L.pbo === null ? '—' : pct(L.pbo), '']];
    $('fk').innerHTML = k.map(([a, b, c]) => `<div class="${c}"><small>${a}</small><b>${esc(b)}</b></div>`).join('');
    const wf = r.walkForward ? ` Walk-forward with ${r.walkForward.k} re-optimisations: window winners averaged ${f2(r.walkForward.isSR)} where they were picked and ${f2(r.walkForward.oosSR)} in the next window.` : '';
    const fd = r.srTrueAnn > 0 ? ` ${r.nEdge} of ${L.n.toLocaleString()} variants have a true Sharpe of ${f2(r.srTrueAnn)} before costs; of the winners a naive test calls significant, ${pct(L.falseShare)} are false discoveries.` : ' No variant has an edge, so every “significant” winner is a false discovery.';
    $('foolnote').textContent = `${r.reps} simulated researchers${r.pathMode ? ' (full return paths; variants capped at 1,000)' : ''}. Out of sample, the pick earned ${f2(L.oos)} on average.${fd}${wf} Costs reduce each variant's true Sharpe by cost × turnover / volatility (turnover ≈ 12×/yr, varying by variant). PBO here is the two-sample (S = 2) version. Stylised model: Gaussian Sharpe estimates with one common factor or a parameter-line correlation.`;
  }
  function drawFool() {
    if (!foolRes) return;
    const T = C.theme, c = foolRes.curve, x = c.map(p => Math.log10(p.n)), xf = v => 'N=' + nfmt(Math.pow(10, v));
    C.line($('fool1'), { x, series: [{ name: 'winner, in sample (what you see)', y: c.map(p => p.apparent), color: T.bad, width: 2.2 }, { name: 'winner, out of sample', y: c.map(p => p.oos), color: T.ink }, { name: 'its true Sharpe', y: c.map(p => p.truth), color: T.mute, dash: true }], xf, zero: true });
    C.line($('fool2'), { x, series: [{ name: 'naive test significant', y: c.map(p => p.naive), color: T.bad, width: 2.2 }, { name: 'DSR significant', y: c.map(p => p.dsr), color: T.ink }, { name: 'PBO', y: c.map(p => p.pbo), color: T.warn, dash: true }], xf, yf: v => Math.round(v * 100) + '%', yMin: 0, yMax: 1.02 });
  }
  for (const k of [...FKEYS, 'fStruct', 'fMetric', 'fSeed']) $(k).addEventListener('input', () => { if (FFMT[k]) $(k + 'o').textContent = FFMT[k]($(k).value); clearTimeout(foolTimer); foolTimer = setTimeout(runFool, 220); });

  // ---------------------------------------------------------------- experiments
  function renderLedger() {
    const cur = R && R.record ? R.record.id : null;
    const vt = k => `<span class="tag ${k === 'survives' ? 'pass' : k === 'luck' ? 'fail' : 'warn'}">${esc({ survives: 'Survives', fragile: 'Fragile', unproven: 'Not proven', luck: 'Luck' }[k] || k)}</span>`;
    $('ledger').tBodies[0].innerHTML = ledger.experiments.map((e, i) => `<tr${e.id === cur ? ' class="hl"' : ''}><th scope="row" class="mono" style="font-weight:600">${esc(e.id)}${e.runs > 1 ? `<br><span class="hint">${e.runs} runs${e.reproduced ? ', reproduced' : ''}</span>` : ''}</th><td class="small">${esc((e.created || '').replace('T', ' ').slice(0, 16))}</td><td class="small">${esc(e.dataset?.description || '')}<br><span class="hint mono">${esc((e.dataset?.hash || '').slice(0, 10))}</span></td><td class="small">${esc(e.searchSpace?.family || '')}<br><span class="hint">${(e.searchSpace?.variants || 0).toLocaleString()} · by ${esc(e.selectionMetric)}</span></td><td class="small">${esc(e.winner?.label || '')}<br><span class="hint">Sharpe ${f2(e.winner?.inSample?.srAnn)}</span></td><td>${vt(e.verdict?.key)}</td><td class="small">${e.validation?.lockbox && !e.validation.lockbox.sealed ? 'opened · ' + f2(e.validation.lockbox.srAnn) : 'sealed'}</td><td><div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn" data-load="${i}" type="button" style="padding:6px 10px;min-height:34px">Reproduce</button><button class="btn" data-del="${i}" type="button" style="padding:6px 10px;min-height:34px" aria-label="Delete ${esc(e.id)}">✕</button></div></td></tr>`).join('') || '<tr><td colspan="8" class="mute">No experiments yet.</td></tr>';
    $('ledgernote').textContent = `${ledger.experiments.length} experiment(s); ${ledger.lockboxEvents.length} lockbox opening(s); ${protocols.length} protocol(s). Reproduce reloads a configuration and re-runs it; for uploaded data load the same file first (its hash is checked).`;
  }
  $('ledger').addEventListener('click', e => {
    const lb = e.target.closest('[data-load]'), db = e.target.closest('[data-del]');
    if (db) { ledger.experiments.splice(+db.dataset.del, 1); saveLedger(); renderLedger(); return; }
    if (!lb) return;
    const exp = ledger.experiments[+lb.dataset.load], c = exp.config;
    if (c.source !== 'synthetic' && exp.dataset.hash !== OFData.datasetHash(csvText)) { $('expmsg').textContent = `To reproduce ${exp.id}, load the same file in Setup first (expected hash ${exp.dataset.hash.slice(0, 10)}…).`; return; }
    cfg = { ...DEFAULTS, ...c, vol: c.vol !== undefined ? Math.round(c.vol * 100) : DEFAULTS.vol, trend: c.trend !== undefined ? Math.round(c.trend * 100) : DEFAULTS.trend };
    openLockbox = false; syncUI();
    $('expmsg').textContent = `Re-running ${exp.id}…`;
    const want = exp.digest;
    run().then(() => {
      if (!R) return;
      const ok = OFReport.resultDigest(R) === want; verified[R.record.id] = ok;
      $('expmsg').textContent = ok ? `✓ ${exp.id} reproduced exactly (digest ${want.slice(0, 12)}).` : `✗ ${exp.id} did not reproduce${exp.methodologyVersion !== R.methodology ? ' (recorded under a different methodology version)' : ''}.`;
      renderLedger(); renderAll();
    });
  });
  $('expExport').addEventListener('click', () => save('overfit-lab-ledger.json', JSON.stringify({ ...ledger, protocols, declared }, null, 2), $('expmsg')));
  $('expImport').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const l = JSON.parse(String(fr.result)), exps = Array.isArray(l) ? l : l.experiments;
        if (!Array.isArray(exps) || !exps.every(x => x && typeof x.id === 'string' && /^overfit-lab\/experiment@/.test(x.schema || ''))) throw new Error('not an Overfit Lab ledger');
        let added = 0; for (const x of exps) if (!ledger.experiments.some(y => y.id === x.id)) { ledger.experiments.push(x); added++; }
        if (Array.isArray(l.lockboxEvents)) ledger.lockboxEvents.push(...l.lockboxEvents.filter(ev => ev && typeof ev.datasetKey === 'string'));
        if (Array.isArray(l.protocols)) for (const p of l.protocols) if (p && p.hash && !protocols.some(q => q.hash === p.hash)) protocols.push(p);
        saveLedger(); store.set('overfitlab.protocols.v3', protocols); renderLedger(); $('expmsg').textContent = `Imported ${added} new experiment(s).`;
      } catch (err) { $('expmsg').textContent = 'Import failed: ' + err.message + '.'; }
    };
    fr.readAsText(f);
  });
  $('expClear').addEventListener('click', () => {
    const b = $('expClear');
    if (b.dataset.arm) { ledger = { experiments: [], lockboxEvents: [] }; saveLedger(); renderLedger(); b.textContent = 'Clear ledger'; delete b.dataset.arm; $('expmsg').textContent = 'Ledger cleared.'; }
    else { b.dataset.arm = '1'; b.textContent = 'Click again to clear everything'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Clear ledger'; }, 4000); }
  });

  // ---------------------------------------------------------------- report & downloads
  let dl = null;
  if (window.claude && window.claude.use) window.claude.use('downloads').then(x => { dl = x; }).catch(() => { dl = null; });
  async function save(name, data, msg) {
    if (dl) { try { await dl.save({ filename: name, data }); msg.textContent = `Saved ${name}.`; return; } catch (err) { if (err && err.code === 'declined') { msg.textContent = 'Download declined.'; return; } } }
    try { await navigator.clipboard.writeText(data); msg.textContent = `Downloads are not available here, so ${name} was copied to the clipboard.`; }
    catch (err) { msg.textContent = 'Downloads and the clipboard are both blocked in this view.'; }
  }
  const extra = () => ({ ...ctx(), nullCompare: nullRes ? OFResearch.locate(scoreObs(), nullRes.winners) : null, nullSeed: nullRes ? nullRes.seed : null, created: R.record ? R.record.created : undefined, scores: scores(), audit: audit(),
    budget: OFProtocol.searchBudget(knownSearch(), declared[R.datasetKey] || null, { N: R.N, nEff: R.eff.central }), universesLocate: uniRes ? OFResearch.locate(R.winner.is.srAnn, uniRes.maxima) : null });
  function renderReport() { if (!R) return; $('rpcss').textContent = OFReport.REPORT_CSS; $('rpbody').innerHTML = OFReport.reportBody(R, extra()); }
  document.querySelectorAll('[data-dl]').forEach(b => b.addEventListener('click', () => exportAs(b.dataset.dl)));
  function exportAs(k) {
    if (!R) return;
    const id = R.record ? R.record.id : 'experiment';
    if (k === 'html') save(`overfit-lab-${id}.html`, OFReport.reportHTML(R, extra()), $('dlmsg'));
    else if (k === 'json') save(`overfit-lab-${id}.json`, JSON.stringify(OFReport.experimentRecord(R, extra()), null, 2), $('dlmsg'));
    else save(`overfit-lab-${id}-variants.csv`, OFReport.variantsCSV(R), $('dlmsg'));
  }
  $('copyJson').addEventListener('click', async () => { if (!R) return; try { await navigator.clipboard.writeText(JSON.stringify(OFReport.experimentRecord(R, extra()), null, 2)); $('dlmsg').textContent = 'Experiment JSON copied.'; } catch (err) { $('dlmsg').textContent = 'Clipboard blocked in this view.'; } });

  // ---------------------------------------------------------------- methodology
  let methodDone = false;
  function renderMethod() {
    if (methodDone) return; methodDone = true;
    const M = window.OFContent;
    $('mcards').innerHTML = M.methods.map(m => `<div class="pane"><h3>${esc(m.name)}</h3><dl>${[['WHAT IS IT?', m.what], ['WHY DO WE NEED IT?', m.why], ['WHAT DOES IT ASSUME?', m.assume], ['WHAT CAN GO WRONG?', m.wrong], ['HOW TO READ IT', m.read], ['REFERENCE', m.ref]].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>${m.math ? `<details><summary>The mathematics</summary><p style="font-size:13px">${esc(m.math)}</p></details>` : ''}</div>`).join('');
    $('vrules').tBodies[0].innerHTML = M.verdictRules(OFVerdict.THRESHOLDS).map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td></tr>`).join('');
    $('srules').tBodies[0].innerHTML = Object.entries(OFProtocol.SCORE_RULES).map(([a, b]) => `<tr><th scope="row">${esc({ selection: 'Evidence of skill', oos: 'Out-of-sample evidence', robustness: 'Selection robustness', integrity: 'Data integrity', reproducibility: 'Reproducibility', disclosure: 'Search disclosure' }[a])}</th><td>${esc(b)}</td></tr>`).join('');
    $('orules').tBodies[0].innerHTML = M.otherRules().map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td></tr>`).join('');
    $('calcap').textContent = M.calibration.caption;
    $('calt').tHead.innerHTML = '<tr>' + M.calibration.head.map(h => `<th${h.n ? ' class="n"' : ''}>${esc(h.t)}</th>`).join('') + '</tr>';
    $('calt').tBodies[0].innerHTML = M.calibration.rows.map(r => '<tr>' + r.map((c, i) => i ? `<td class="n">${esc(c)}</td>` : `<th scope="row" style="font-weight:500">${esc(c)}</th>`).join('') + '</tr>').join('');
    $('calnote').textContent = M.calibration.note;
    $('refs').innerHTML = M.refs.map(r => `<li>${esc(r)}</li>`).join('');
  }

  // ---------------------------------------------------------------- setup
  function syncUI() {
    for (const k of Object.keys(RANGES)) { $(k).value = cfg[k]; $(k + 'o').textContent = RANGES[k](cfg[k]); }
    for (const k of ['family', 'seed', 'S', 'ppy', 'metric', 'B']) $(k).value = cfg[k];
    for (const [id, key, map] of [['src', 'source', v => v], ['ls', 'longShort', v => v === '1'], ['wt', 'weighting', v => v]]) for (const b of $(id).children) b.setAttribute('aria-pressed', String(map(b.dataset.v) === cfg[key]));
    const up = cfg.source !== 'synthetic';
    document.querySelectorAll('[data-for]').forEach(el => { const f = el.dataset.for; el.hidden = f === 'synthetic' ? up : f === 'upload' ? !up : f === 'sweep' ? cfg.source === 'variants' : f === 'multi' ? !(cfg.source === 'synthetic' ? cfg.assets > 1 : cfg.source === 'prices') : false; });
    $('droptitle').textContent = cfg.source === 'variants' ? 'Drop a CSV of strategy variants' : 'Drop a CSV of prices';
    $('drophint').textContent = cfg.source === 'variants' ? 'One column per variant (returns or equity levels), optional date column. Missing values are refused, not filled.' : 'A date column and one price column per asset; several columns make a portfolio.';
    document.querySelectorAll('#presets .chip').forEach((b, i) => { const p = PRESETS[i].cfg; b.setAttribute('aria-pressed', String(cfg.source === 'synthetic' && Object.keys(p).every(k => cfg[k] === p[k]))); });
  }
  function renderDQ(rep) {
    if (!rep || cfg.source === 'synthetic') { $('dq').innerHTML = ''; return; }
    const item = (cls, x) => `<div class="${cls}">${cls === 'e' ? '✗' : cls === 'w' ? '⚠' : '✓'} ${esc(x.msg)}</div>`;
    $('dq').innerHTML = rep.errors.map(x => item('e', x)).join('') + rep.warnings.map(x => item('w', x)).join('') + rep.info.map(x => item('', x)).join('');
  }
  function sampleCSV() {
    const u = OFEngine.simulateUniverse({ days: 252 * 9, seed: 99, vol: 0.2, drift: 0.04, trend: 0.15, regimeDays: 120, assets: cfg.source === 'prices' ? 3 : 1, corr: 0.4 });
    if (cfg.source === 'prices') {
      const lines = ['date,Index A,Index B,Index C'], p = [100, 100, 100], d = new Date(Date.UTC(2015, 0, 5));
      for (let i = 0; i < u.logRets[0].length; i++) { while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1); for (let a = 0; a < 3; a++) p[a] *= Math.exp(u.logRets[a][i]); lines.push(d.toISOString().slice(0, 10) + ',' + p.map(x => x.toFixed(2)).join(',')); d.setUTCDate(d.getUTCDate() + 1); }
      return lines.join('\n');
    }
    const sw = OFEngine.sweep(u.logRets, { family: 'tsmom', gridN: 5, costBps: 2, longShort: true });
    const lines = [sw.trials.map(t => t.label.replace(/[ ,σ]/g, m => m === 'σ' ? 's' : '_')).join(',')];
    for (let t = 0; t < sw.trials[0].ret.length; t++) lines.push(sw.trials.map(x => x.ret[t].toFixed(6)).join(','));
    return lines.join('\n');
  }
  $('presets').innerHTML = PRESETS.map((p, i) => `<button type="button" class="chip" data-i="${i}">${esc(p.name)}</button>`).join('');
  $('presets').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; cfg = { ...DEFAULTS, metric: cfg.metric, B: cfg.B, S: cfg.S, ...PRESETS[+b.dataset.i].cfg }; openLockbox = false; syncUI(); schedule(0); });
  const changed = d => { openLockbox = false; syncUI(); schedule(d); };
  for (const k of Object.keys(RANGES)) $(k).addEventListener('input', () => { cfg[k] = +$(k).value; $(k + 'o').textContent = RANGES[k](cfg[k]); changed(); });
  for (const k of ['family', 'metric', 'S', 'B', 'ppy']) $(k).addEventListener('change', () => { cfg[k] = ['family', 'metric'].includes(k) ? $(k).value : +$(k).value; changed(0); });
  $('seed').addEventListener('input', () => { const v = parseInt($('seed').value, 10); if (v > 0) { cfg.seed = v; changed(); } });
  $('dice').addEventListener('click', () => { cfg.seed = 1 + Math.floor(Math.random() * 99999); changed(0); });
  const segH = (id, key, map) => $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cfg[key] = map(b.dataset.v); if (key === 'source') csvText = $('paste').value; changed(0); });
  segH('src', 'source', v => v); segH('ls', 'longShort', v => v === '1'); segH('wt', 'weighting', v => v);
  $('go').addEventListener('click', () => { schedule(0); location.hash = '#dashboard'; });
  $('paste').addEventListener('input', () => { csvText = $('paste').value; changed(700); });
  $('sample').addEventListener('click', () => { $('paste').value = csvText = sampleCSV(); changed(0); });
  const loadFile = file => {
    if (!file) return;
    if (file.size > 50e6) { status('FAILED', 'that file is over 50 MB'); return; }
    const fr = new FileReader();
    fr.onload = () => { csvText = String(fr.result); $('paste').value = csvText.length < 400000 ? csvText : csvText.slice(0, 3000) + '\n… (' + file.name + ' loaded in full)'; $('droptitle').textContent = file.name; changed(0); };
    fr.onerror = () => status('FAILED', 'could not read that file');
    fr.readAsText(file);
  };
  $('file').addEventListener('change', e => loadFile(e.target.files[0]));
  const drop = $('drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });
  $('runNull').addEventListener('click', runNull);
  $('uRun').addEventListener('click', runUniverses);
  for (const k of ['uN', 'uT', 'uRho']) $(k).addEventListener('input', () => { $(k).dataset.touched = '1'; $('uRhoo').textContent = (+$('uRho').value).toFixed(2); });
  $('rtRun').addEventListener('click', runRedTeam);
  $('lsMetric').addEventListener('change', drawLandscape);
  $('lsView').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; lsView = b.dataset.v; for (const x of $('lsView').children) x.setAttribute('aria-pressed', String(x === b)); drawLandscape(); });

  // ---------------------------------------------------------------- mode
  function setMode(m) {
    mode = m; store.set('overfitlab.mode', m); document.body.dataset.mode = m;
    document.querySelectorAll('.mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    $('auditRO').hidden = m !== 'auditor';
  }
  document.querySelectorAll('.mode button').forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); if (b.dataset.mode === 'auditor') location.hash = '#audit'; }));

  // ---------------------------------------------------------------- command palette
  const COMMANDS = [
    ['Run analysis', 'R', () => { location.hash = '#dashboard'; schedule(0); }],
    ['Open experiment ledger', 'E', () => { location.hash = '#experiments'; }],
    ['Run null simulation', 'N', () => { location.hash = '#chance'; runNull(); }],
    ['Run alternate universes', 'U', () => { location.hash = '#chance'; runUniverses(); }],
    ['Run red-team attack', 'A', () => { location.hash = '#redteam'; runRedTeam(); }],
    ['Open lockbox', 'L', () => { location.hash = '#lockbox'; if (R && R.lockbox.sealed && R.split.nLock) confirmOpen(); }],
    ['Compare selection metrics', 'M', () => { location.hash = '#metrics'; }],
    ['View parameter surface', 'P', () => { location.hash = '#landscape'; lsView = 'surface'; for (const x of $('lsView').children) x.setAttribute('aria-pressed', String(x.dataset.v === 'surface')); }],
    ['Freeze protocol', 'F', () => { location.hash = '#protocol'; }],
    ['Declare search budget', 'B', () => { location.hash = '#budget'; }],
    ['Replay experiment', 'Y', () => { location.hash = '#replay'; }],
    ['Verify reproducibility (audit)', 'V', () => { location.hash = '#audit'; $('auRepro').click(); }],
    ['Generate report', 'G', () => { location.hash = '#report'; }],
    ['Export JSON record', 'J', () => exportAs('json')],
    ['Export variants CSV', 'C', () => exportAs('csv')],
    ['Export HTML report', 'H', () => exportAs('html')],
    ['Open methodology', '?', () => { location.hash = '#method'; }],
    ['Switch to auditor mode', '', () => { setMode('auditor'); location.hash = '#audit'; }],
    ['Switch to researcher mode', '', () => setMode('researcher')],
    ['Cancel running job', '', () => { if (!$('cancel').hidden) $('cancel').click(); }],
    ...PRESETS.map((p, i) => [`Preset: ${p.name}`, '', () => { document.querySelector(`#presets .chip[data-i="${i}"]`).click(); location.hash = '#dashboard'; }]),
  ];
  let palSel = 0, palItems = [], palReturn = null;
  function openPal() { palReturn = document.activeElement; $('pal').hidden = false; $('palIn').value = ''; filterPal(); $('palIn').focus(); }
  function closePal() { $('pal').hidden = true; palReturn && palReturn.focus && palReturn.focus(); }
  function filterPal() {
    const q = $('palIn').value.toLowerCase().trim();
    palItems = COMMANDS.filter(c => !q || q.split(/\s+/).every(w => c[0].toLowerCase().includes(w)));
    palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
    $('palList').innerHTML = palItems.map((c, i) => `<li role="option" id="pal-${i}" aria-selected="${i === palSel}" data-i="${i}">${esc(c[0])}<span>${esc(c[1])}</span></li>`).join('') || '<li aria-disabled="true"><span>No matching command</span></li>';
    $('palIn').setAttribute('aria-activedescendant', palItems.length ? 'pal-' + palSel : '');
    const s = $('pal-' + palSel); s && s.scrollIntoView({ block: 'nearest' });
  }
  $('palIn').addEventListener('input', () => { palSel = 0; filterPal(); });
  $('palIn').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); filterPal(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); filterPal(); e.preventDefault(); }
    else if (e.key === 'Enter') { const c = palItems[palSel]; closePal(); c && c[2](); e.preventDefault(); }
    else if (e.key === 'Escape') closePal();
  });
  $('palList').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (!li) return; const c = palItems[+li.dataset.i]; closePal(); c && c[2](); });
  $('pal').addEventListener('click', e => { if (e.target === $('pal')) closePal(); });
  $('kbtn').addEventListener('click', openPal);
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('pal').hidden ? openPal() : closePal(); } });

  // ---------------------------------------------------------------- drawing dispatch
  function drawView() {
    readTheme();
    if (view === 'fool') { drawFool(); return; }
    if (!R) return;
    const fn = { dashboard: drawDashboard, selection: drawSelection, chance: drawChance, landscape: drawLandscape, regimes: drawRegimes, costs: drawCosts, metrics: drawMetrics, replay: drawReplay }[view];
    if (fn) try { fn(); } catch (err) { console.warn(err); }
  }
  let rsz = null;
  const ro = new ResizeObserver(() => { clearTimeout(rsz); rsz = setTimeout(drawView, 60); });
  ro.observe(document.querySelector('main'));
  new MutationObserver(drawView).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawView);
  addEventListener('claude:export', e => { e.detail.setRows('#ledger', ledger.experiments.map(x => ({ ID: x.id, When: x.created, Data: x.dataset?.description, Variants: String(x.searchSpace?.variants), Metric: x.selectionMetric, Winner: x.winner?.label, Verdict: x.verdict?.label }))); });

  // ---------------------------------------------------------------- start
  setMode(mode);
  const hot = window.claude && window.claude.hot;
  const start = data => { if (data && data.cfg) cfg = { ...DEFAULTS, ...data.cfg }; syncUI(); route(); schedule(0); };
  if (hot && hot.snapshot) { hot.snapshot(() => ({ cfg })); hot.ready ? hot.ready(start) : start(hot.data || {}); } else start({});
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawView);
}
