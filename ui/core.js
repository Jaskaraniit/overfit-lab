/* ui/core.js — Overfit Lab v4 application core.
 * State and persistence, the worker runner with real progress, the research
 * execution screen, themes and settings, routing, shared UI components and the
 * command palette. Views register themselves through OL.view(). */
'use strict';
window.OL = (() => {
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const C = window.OFCharts;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = v => Number.isFinite(v) ? (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) : '—';
  const pct = (v, d = 0) => Number.isFinite(v) ? (v * 100).toFixed(d) + '%' : '—';
  const p3 = v => !Number.isFinite(v) ? '—' : v < 0.001 ? '<0.001' : v.toFixed(3);
  const nf = v => !Number.isFinite(v) ? '∞' : v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable or full */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  const localISO = () => OFReport.localISO();

  // ================================================================ settings & theme
  const SKEY = 'overfitlab.settings.v4';
  const settings = Object.assign({ theme: root.dataset.theme || 'dark', motion: '', density: '', B: 500, universes: 10000, shuffles: 40 }, store.get(SKEY, {}));
  const saveSettings = () => store.set(SKEY, settings);
  const probe = document.createElement('span'); probe.style.display = 'none'; document.body.appendChild(probe);
  function readTheme() {
    for (const k of ['ink', 'mute', 'rule', 'faint', 'panel', 'panel2', 'bg', 'hot', 'cool', 'good', 'bad', 'warn', 'accent']) { probe.style.color = `var(--${k})`; C.theme[k] = getComputedStyle(probe).color; }
  }
  function syncSegs() {
    document.querySelectorAll('[data-theme]').forEach(b => { if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme)); });
    document.querySelectorAll('#motionSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.motion === (settings.motion || ''))));
    document.querySelectorAll('#densSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.density === (settings.density || ''))));
  }
  function setTheme(t) {
    if (!['light', 'dark', 'graphite'].includes(t)) return;
    settings.theme = t; root.dataset.theme = t; saveSettings(); syncSegs(); readTheme(); redraw();
    toast(`Theme: ${{ light: 'Research Light', dark: 'Research Dark', graphite: 'Graphite' }[t]}`);
  }
  function setMotion(m) { settings.motion = m; if (m) root.dataset.motion = m; else delete root.dataset.motion; saveSettings(); syncSegs(); }
  function setDensity(d) { settings.density = d; if (d) root.dataset.density = d; else delete root.dataset.density; saveSettings(); syncSegs(); redraw(); }

  // ================================================================ research configuration
  const DEFAULTS = { source: 'synthetic', family: 'macross', gridN: 12, costBps: 2, costModel: null, longShort: true, trend: 0, edgeFraction: 1, years: 10, oosYears: 1, lockYears: 2,
    vol: 18, regimeDays: 150, seed: 39, assets: 1, assetCorr: 0.3, weighting: 'equal', rebalance: 1, metric: 'sharpe', S: 14, ppy: 0, oosFrac: 0.2, lockFrac: 0.15 };
  const PRESETS = [
    { name: 'Pure noise, wide search', note: 'No edge, 129 MA crossovers', cfg: { family: 'macross', gridN: 12, trend: 0, years: 10, seed: 39 } },
    { name: 'Real trend edge', note: 'Hidden 35%/yr trend, 71 variants', cfg: { family: 'macross', gridN: 12, trend: 35, years: 10, seed: 34 } },
    { name: 'Real trend, tortured search', note: '324 momentum variants', cfg: { family: 'tsmom', gridN: 18, trend: 30, years: 10, seed: 34 } },
    { name: 'Decaying edge', note: 'Edge only in the first 60% of time', cfg: { family: 'macross', gridN: 12, trend: 35, edgeFraction: 0.6, years: 10, seed: 34 } },
    { name: 'All families on noise', note: '590 variants, 6 families', cfg: { family: 'all', gridN: 10, trend: 0, years: 10, seed: 21 } },
    { name: 'Mean reversion on noise', note: '196 Bollinger variants', cfg: { family: 'meanrev', gridN: 14, trend: 0, years: 8, seed: 29 } },
    { name: 'Three years, 300 variants', note: 'Short sample, wide search', cfg: { family: 'tsmom', gridN: 17, trend: 0, years: 3, seed: 14 } },
    { name: 'Six assets, weak edge', note: 'Inverse-volatility portfolio', cfg: { family: 'tsmom', gridN: 10, trend: 12, years: 10, seed: 5, assets: 6, assetCorr: 0.4, weighting: 'invvol' } },
  ];
  let cfg = { ...DEFAULTS, ...store.get('overfitlab.cfg.v4', {}) };
  const data = { csvText: '', fileName: '', loadedAt: null, signalsText: '' };

  // ================================================================ ledger, protocols, declarations, events
  let ledger = store.get('overfitlab.ledger.v2', { experiments: [], lockboxEvents: [] });
  if (!ledger || !Array.isArray(ledger.experiments)) ledger = { experiments: [], lockboxEvents: [] };
  ledger.lockboxEvents = ledger.lockboxEvents || [];
  const saveLedger = () => store.set('overfitlab.ledger.v2', ledger);
  let protocols = store.get('overfitlab.protocols.v3', []);
  let declared = store.get('overfitlab.declared.v3', {});
  let declarations = store.get('overfitlab.declarations.v41', {});   // datasetKey -> [{key, extra, note, at}]
  const archiveStatus = {};  // experiment id -> 'VERIFIED' | 'FAILED' (archives imported this session)
  let events = store.get('overfitlab.events.v4', []);
  function logEvent(type, o = {}) {
    events.push({ t: localISO(), type, ...o });
    if (events.length > 2000) events = events.slice(-2000);
    store.set('overfitlab.events.v4', events);
  }
  const verified = {};      // experiment id -> true / false (this session)
  const extras = {};        // experiment id -> { redTeam, families, portfolio, nullRes, universes }
  const ex = id => (extras[id] = extras[id] || {});
  let recordCheck = null;   // last verified exported record

  // ================================================================ engine config & dataset identity
  function engineCfg() {
    const c = { source: cfg.source, family: cfg.family, gridN: +cfg.gridN, costBps: +cfg.costBps, longShort: !!cfg.longShort, metric: cfg.metric,
      S: +cfg.S, B: +settings.B, assets: cfg.source === 'synthetic' ? +cfg.assets : 1, assetCorr: +cfg.assetCorr, weighting: cfg.weighting, rebalance: +cfg.rebalance || 1, shuffles: +settings.shuffles };
    if (cfg.costModel) c.costModel = { ...cfg.costModel };
    for (const k of ['purge', 'embargo']) if (cfg[k] !== undefined && cfg[k] !== null && cfg[k] !== '') c[k] = Math.max(0, Math.round(+cfg[k]));
    if (cfg.source === 'synthetic') Object.assign(c, { seed: +cfg.seed, years: +cfg.years, oosYears: +cfg.oosYears, lockYears: +cfg.lockYears, vol: cfg.vol / 100, trend: cfg.trend / 100, drift: 0, regimeDays: +cfg.regimeDays, edgeFraction: +cfg.edgeFraction });
    else Object.assign(c, { csv: data.csvText, ppy: +cfg.ppy || 0, oosFrac: +cfg.oosFrac, lockFrac: +cfg.lockFrac, seed: 7, todayMs: Date.now() });
    if (cfg.source === 'prices' && data.signalsText) Object.assign(c, { signalsCsv: data.signalsText, signalLag: +cfg.signalLag || 1 });
    return c;
  }
  const datasetKey = () => cfg.source === 'synthetic' ? OFEngine.syntheticKey(engineCfg()) : OFData.datasetHash(data.csvText);
  function historyFor(hash, id) {
    const exps = ledger.experiments.filter(e => e.datasetKey === hash && e.id !== id);
    const ev = ledger.lockboxEvents.filter(e => e.datasetKey === hash);
    return { configsOnDataset: exps.length + 1, variantsOnDataset: exps.reduce((a, e) => a + (e.searchSpace?.variants || 0), 0),
      lockboxOpens: ev.length, lockboxOpenedByOther: ev.some(e => e.id && e.id !== id), events: ev };
  }
  const st = { R: null, view: 'dashboard', mode: store.get('overfitlab.mode', 'researcher'), prevScores: null, version: 0 };
  const currentProtocol = () => { const k = st.R ? st.R.datasetKey : datasetKey(); return protocols.filter(p => p.datasetKey === k).slice(-1)[0] || null; };
  function lockInfo() { const h = st.R ? st.R.history : { lockboxOpens: 0, lockboxOpenedByOther: false }; return { opens: h.lockboxOpens, openedByOther: h.lockboxOpenedByOther }; }

  // ================================================================ derived research context (memoised per result version)
  let memo = { v: -1 };
  function ctx() {
    const R = st.R;
    if (!R) return {};
    if (memo.v === st.version) return memo.c;
    const id = R.record ? R.record.id : null, dk = R.datasetKey, E = id ? ex(id) : {};
    const p = currentProtocol();
    let pc = null;
    if (p) pc = OFProtocol.compareProtocol(p, OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid, R.dataset), lockInfo(), p.priorExperiments);
    const protocol = p ? { id: p.id, hash: p.hash, late: (p.priorExperiments || 0) > 0, deviations: pc ? pc.deviations : [], comparison: pc, frozenAt: p.frozenAt } : null;
    const onData = ledger.experiments.filter(e => e.datasetKey === dk);
    const exps = onData.map(e => ({ id: e.id, cfg: { ...e.config }, N: e.searchSpace ? e.searchSpace.variants : null, at: e.created, datasetKey: dk }))
      .concat([{ id: id || 'current', cfg: R.engineCfg || R.cfg, N: R.N, at: R.record ? R.record.created : null, datasetKey: dk }]);
    const sledger = OFDiligence.searchLedger({ cfg: R.engineCfg || R.cfg, N: R.N, experiments: exps, allDatasets: new Set(ledger.experiments.map(e => e.datasetKey)).size || 1,
      declared: declared[dk] || null, declarations: declarations[dk] || [], r: R });
    const dof = sledger.dof;
    let confidence = R.verdict.confidence;
    if (confidence && sledger.sensitivity && sledger.sensitivity.changes) confidence = OFVerdict.addConfidenceReason(confidence, 'Counting the user-declared search would change the significance conclusion.');
    const base = { redTeam: E.redTeam || null, reproduced: id ? verified[id] : undefined, declared: declared[dk] || null, dof,
      protocol: protocol ? { ...protocol, deviations: protocol.deviations.length } : null, configs: R.history.configsOnDataset,
      uploaded: R.dataset.kind === 'prices' || R.dataset.kind === 'variants' };
    const scores = OFDiligence.scores(R, base);
    const auditObj = OFDiligence.auditChecklist({ r: R, protocol, dof, reproduced: base.reproduced, recordIntegrity: recordCheck ? recordCheck.ok : undefined });
    const archive = id ? archiveStatus[id] : undefined;
    const matrix = OFDiligence.evidenceMatrix(R, { ...base, scores, protocol, archive });
    const lin = OFDiligence.lineage(R, { protocol: p ? { ...protocol, frozenAt: p.frozenAt } : null, redTeam: E.redTeam, verdict: { ...R.verdict, confidence: confidence && confidence.level }, dof, ledger: sledger,
      loadedAt: data.loadedAt, at: R.record ? R.record.created : null, lockboxAt: (R.history.events.slice(-1)[0] || {}).at || null });
    const c = { ...base, protocolFull: protocol, scores, audit: auditObj, ledger: sledger, confidence, archive, matrix, lineage: lin, modelRisk: OFDiligence.modelRisk(R),
      convince: OFDiligence.convince(R, { ...base, protocol, ledger: sledger, archive }),
      credibility: OFDiligence.credibility(scores, dof),
      provenance: OFDiligence.provenance(R, { fileName: data.fileName, loadedAt: data.loadedAt, experimentId: id }),
      pipeline: OFDiligence.pipeline(R, { protocol, dof, redTeam: E.redTeam, audit: auditObj }),
      families: E.families || null, portfolio: E.portfolio || null, nullRes: E.nullRes || null, universes: E.universes || null,
      budget: OFProtocol.searchBudget(knownSearch(), declared[dk] || null, { N: R.N, nEff: R.eff.central }),
      changes: OFDiligence.explainChange(st.prevScores, scores) };
    memo = { v: st.version, c };
    return c;
  }
  function knownSearch() {
    const R = st.R; if (!R) return { configs: 1, variants: 0 };
    const exps = ledger.experiments.filter(e => e.datasetKey === R.datasetKey);
    return { configs: Math.max(1, exps.length), variants: exps.reduce((a, e) => a + (e.searchSpace?.variants || 0), 0) };
  }
  /** Everything the report and the JSON record need. */
  function reportExtra() {
    const R = st.R, c = ctx();
    const nullCompare = c.nullRes ? OFResearch.locate(scoreObs(), c.nullRes.winners) : null;
    return { redTeam: c.redTeam, reproduced: c.reproduced, declared: c.declared, protocol: c.protocolFull ? { ...c.protocolFull } : null, scores: c.scores, audit: c.audit,
      budget: c.budget, dof: c.dof, provenance: c.provenance, convince: c.convince, families: c.families, portfolio: c.portfolio,
      ledger: c.ledger, matrix: c.matrix, lineage: c.lineage, modelRisk: c.modelRisk,
      nullResult: c.nullRes, nullCompare, nullSeed: c.nullRes ? c.nullRes.seed : null, universes: c.universes,
      universesLocate: c.universes ? OFResearch.locate(R.winner.is.srAnn, c.universes.maxima) : null, created: R.record ? R.record.created : undefined };
  }
  function scoreObs() { const R = st.R; const m = R.winner.is; return R.selection.metric === 'sharpe' ? m.srAnn : R.selection.metric === 'sortino' ? m.sortinoAnn : R.selection.metric === 'calmar' ? m.calmar : m.cagr; }

  // ================================================================ status, toast
  function status(state, text) { const s = $('status'); s.dataset.s = state; $('statusText').textContent = state + (text ? ' · ' + text : ''); }
  function hair(f) { $('hair').style.width = (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + '%'; if (f >= 1) setTimeout(() => { $('hair').style.width = '0'; }, 400); }
  let toastT = null;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

  // ================================================================ worker runner
  let job = null;
  const INLINE = {
    analyze: (c, p) => OFEngine.analyze(c, p),
    null: (c, p) => OFEngine.nullProcess(c, c.M, c.nullSeed, (k, M) => p(`Research process ${k} of ${M}`, k / M)),
    fool: (c, p) => OFFool.simulate(c, f => p('Simulating researchers', f)),
    universes: (c, p) => OFResearch.parametricNull(c, (f, d) => p('Simulating universes', f, d)),
    redteam: (c, p) => OFEngine.redTeam(c, {}, p),
    families: (c, p) => OFEngine.familyComparison(c, p),
    portfolio: (c, p) => OFEngine.portfolioAnalysis(c, p),
    'fail-test': () => { throw new Error('Deliberate failure (used by the browser tests to exercise the FAILED state).'); },
  };
  /** Run a task in a Web Worker (inline fallback when workers are unavailable, e.g. file://). */
  function runTask(task, c, onProgress) {
    return new Promise((resolve, reject) => {
      if (job) cancel(true);
      let w = null; try { w = new Worker('worker.js?v=4.1.1'); } catch (e) { w = null; }
      const me = { w, reject, task }; job = me;
      const finish = (ok, val) => { if (job !== me) return; job = null; $('cancelBtn').hidden = true; ok ? resolve(val) : reject(val); };
      const prog = (s, f, d) => { if (job === me && onProgress) onProgress(s, f, d); };
      $('cancelBtn').hidden = false;
      const inline = () => setTimeout(() => { try { finish(true, INLINE[task](c, prog)); } catch (err) { finish(false, err); } }, 20);
      if (!w) { inline(); return; }
      w.onmessage = e => { const m = e.data; if (m.type === 'progress') prog(m.stage, m.f, m.data); else { w.terminate(); m.type === 'done' ? finish(true, m.result) : finish(false, new Error(m.message)); } };
      w.onerror = ev => { ev.preventDefault && ev.preventDefault(); w.terminate(); me.w = null; inline(); };
      w.postMessage({ id: 1, task, cfg: c });
    });
  }
  function cancel(silent) {
    if (!job) return;
    const j = job; job = null; j.w && j.w.terminate(); $('cancelBtn').hidden = true;
    j.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    if (!silent) { status('CANCELLED', 'by you'); hair(0); runner.end('CANCELLED'); toast('Run cancelled. Partial results were discarded.'); }
  }

  // ================================================================ research execution screen
  /** Stage plans. Each stage matches engine progress messages; `measured` stages show a real progress bar. */
  const PLAN = {
    analyze: [
      { key: 'data', label: 'Dataset validation', m: /Loading data/ },
      { key: 'design', label: 'Research design & protocol', m: null },
      { key: 'variants', label: 'Evaluating variants', m: /Measuring each variant/ },
      { key: 'eff', label: 'Estimating effective trials', m: /independent trials/ },
      { key: 'boot', label: 'Bootstrap: Reality Check, SPA, step-down', m: /Bootstrapping the whole search/, measured: [0.2, 0.52] },
      { key: 'cscv', label: 'Calculating DSR and CSCV / PBO', m: /Cross-validating every split/, measured: [0.55, 0.75] },
      { key: 'purged', label: 'Purged + embargoed PBO', m: /Purged and embargoed/ },
      { key: 'robust', label: 'Metric robustness & out of sample', m: /other selection metrics|Scoring out of sample/ },
      { key: 'lockbox', label: 'Landscape, costs, capacity, regimes, lockbox checks', m: /Robustness analytics|Preparing charts|Done/ },
    ],
    redteam: [{ key: 'rt', label: 'Running red-team attacks', m: /./, measured: [0, 1], group: 'redteam' }],
    universes: [{ key: 'uni', label: 'Running null simulation (alternate universes)', m: /./, measured: [0, 1], group: 'universes' }],
    null: [{ key: 'null', label: 'Replaying the research process under no edge', m: /./, measured: [0, 1], group: 'null' }],
    families: [{ key: 'fam', label: 'Sweeping and deflating every strategy family', m: /./, measured: [0, 1], group: 'families' }],
    portfolio: [{ key: 'port', label: 'Evaluating every portfolio combination', m: /./, measured: [0, 1], group: 'portfolio' }],
  };
  const runner = (() => {
    let plan = [], cur = -1, t0 = 0, tick = null, lastF = 0, group = null, pinned = false;
    const el = $('runner');
    function fmtT(ms) { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
    function draw() {
      $('runStages').innerHTML = plan.map((s, i) => `<li data-s="${s.state}" data-k="${s.key}"><span class="si" aria-hidden="true"></span><span>${esc(s.label)}${s.detail ? ` <span class="faint">${esc(s.detail)}</span>` : ''}</span>
        <span class="bar${s.state === 'run' && !s.measured ? ' ind' : ''}" aria-hidden="true"><i style="width:${s.state === 'done' ? 100 : s.state === 'run' && s.measured ? Math.round(s.f * 100) : 0}%"></i></span>
        <span class="pc">${s.state === 'done' ? '✓' : s.state === 'run' && s.measured ? Math.round(s.f * 100) + '%' : s.state === 'run' ? '…' : ''}</span></li>`).join('');
    }
    function start(planKeys, title, meta) {
      plan = planKeys.flatMap(k => PLAN[k].map(s => ({ ...s, state: 'wait', f: 0, group: s.group || k })));
      cur = -1; lastF = 0; group = null; t0 = performance.now();
      $('runTitle').textContent = title || 'RESEARCH RUNNING';
      $('runMeta').innerHTML = meta || '';
      $('runLive').innerHTML = '';
      $('runCancel').hidden = false; $('runClose').hidden = true;
      el.hidden = false; el.classList.remove('min'); $('runMin').textContent = 'minimise'; $('runMin').setAttribute('aria-expanded', 'true');
      clearInterval(tick); tick = setInterval(() => { $('runElapsed').textContent = fmtT(performance.now() - t0); }, 250);
      $('runElapsed').textContent = '00:00';
      draw();
    }
    function enterGroup(g) { group = g; }
    function progress(stage, f, d) {
      const idxs = plan.map((s, i) => i).filter(i => plan[i].group === group);
      let k = idxs.findIndex(i => plan[i].m && plan[i].m.test(stage));
      if (k < 0) k = Math.max(0, idxs.indexOf(cur));
      const i = idxs[k];
      if (i !== cur) { for (let j = 0; j < i; j++) if (plan[j].state !== 'skip') plan[j].state = 'done'; cur = i; }
      const s = plan[i]; s.state = 'run';
      if (s.measured) { const [a, b] = s.measured; s.f = Math.max(s.f, Math.min(1, Math.max(0, (f - a) / (b - a)))); }
      if (s.group !== 'analyze') s.detail = stage;
      lastF = f; draw();
      if (d) live(d);
    }
    function finishGroup(g) { for (const s of plan) if (s.group === g && s.state !== 'skip') { s.state = 'done'; s.f = 1; } draw(); }
    function skipGroup(g, why) { for (const s of plan) if (s.group === g) { s.state = 'skip'; s.detail = why; } draw(); }
    function failCurrent(msg) { const s = plan[cur] || plan.find(x => x.state === 'run') || plan[0]; if (s) { s.state = 'fail'; s.detail = msg; } draw(); }
    function end(state) {
      clearInterval(tick);
      $('runTitle').textContent = state === 'COMPLETED' ? 'RESEARCH COMPLETED' : state === 'CANCELLED' ? 'RUN CANCELLED' : 'RUN FAILED';
      if (state === 'CANCELLED') for (const s of plan) if (s.state === 'run' || s.state === 'wait') { s.state = 'skip'; s.detail = 'cancelled'; }
      draw();
      $('runCancel').hidden = true; $('runClose').hidden = false;
      pinned = false;
      if (state === 'COMPLETED') setTimeout(() => { if ($('runClose').hidden === false && !pinned) el.hidden = true; }, 1600);
    }
    // live charts from real intermediate data
    const liveCanvas = (key, cap) => {
      let fig = document.getElementById('lv-' + key);
      if (!fig) { fig = document.createElement('figure'); fig.id = 'lv-' + key; fig.innerHTML = `<figcaption>${esc(cap)}</figcaption><canvas role="img" aria-label="${esc(cap)}"></canvas>`; $('runLive').appendChild(fig); }
      return fig.querySelector('canvas');
    };
    function live(d) {
      readTheme();
      const T = C.theme;
      try {
        if (d.kind === 'variants') {
          C.hist(liveCanvas('vsr', `Variant Sharpe distribution · ${d.N} variants`), { values: d.sr, marks: [{ x: d.sr[d.best], color: T.hot }], xf: v => v.toFixed(1) });
          if (d.nx > 1 && d.ny > 1) C.heat(liveCanvas('vland', 'Parameter landscape (in-sample Sharpe)'), { nx: d.nx, ny: d.ny, cells: d.cells.map(([i, j], k) => ({ i, j, v: d.sr[k] })), xs: Array.from({ length: d.nx }, (_, i) => i + 1), ys: Array.from({ length: d.ny }, (_, i) => i + 1), xLabel: '', yLabel: '', diverging: true, winner: { i: d.cells[d.best][0], j: d.cells[d.best][1] }, bottom: 18, left: 26 });
        } else if (d.kind === 'nullmax') C.hist(liveCanvas('vnull', 'Bootstrap null: best-of-N Sharpe with no skill'), { values: d.values, marks: [{ x: d.observed, color: T.hot }], xf: v => v.toFixed(1) });
        else if (d.kind === 'pbo') C.hist(liveCanvas('vpbo', `CSCV logits · PBO ${pct(d.pbo)}`), { values: d.logits, marks: [{ x: 0, color: T.mute, dash: true }], xf: v => v.toFixed(1) });
        else if (d.kind === 'maxima' && d.sample.length > 20) C.hist(liveCanvas('vuni', `Alternate universes so far · ${d.sample.length.toLocaleString()} shown`), { values: d.sample, marks: st.R ? [{ x: st.R.winner.is.srAnn, color: T.hot }] : [], xf: v => v.toFixed(1) });
        else if (d.kind === 'winners' && d.values.length > 3) C.hist(liveCanvas('vnp', `Null research processes so far · ${d.values.length}`), { values: d.values, marks: st.R ? [{ x: st.R.winner.is.srAnn, color: T.hot }] : [], xf: v => v.toFixed(1) });
      } catch (err) { /* a live chart must never break the run */ }
    }
    el.addEventListener('pointerdown', () => { pinned = true; });
    $('runMin').addEventListener('click', () => { el.classList.toggle('min'); const m = el.classList.contains('min'); $('runMin').textContent = m ? 'expand' : 'minimise'; $('runMin').setAttribute('aria-expanded', String(!m)); });
    $('runClose').addEventListener('click', () => { el.hidden = true; });
    $('runCancel').addEventListener('click', () => cancel());
    return { start, enterGroup, progress, finishGroup, skipGroup, failCurrent, end, get lastF() { return lastF; } };
  })();

  // ================================================================ research operations
  const bump = () => { document.body.dataset.runs = String((+document.body.dataset.runs || 0) + 1); };
  function expMeta(c) {
    const dk = datasetKey(), id = OFReport.experimentId(OFEngine.VERSION, dk, OFEngine.normalizeConfig(c), OFEngine.METHODOLOGY);
    return { dk, id };
  }
  async function runResearch(opts = {}) {
    store.set('overfitlab.cfg.v4', cfg);
    if (cfg.source !== 'synthetic' && !data.csvText.trim()) { status('READY', 'add a CSV in Setup to analyse your own data'); toast('Add a CSV in Setup first.'); bump(); return; }
    const c = engineCfg(), { dk, id } = expMeta(c);
    c.history = historyFor(dk, id); c.openLockbox = !!opts.openLockbox;
    const keys = ['analyze', ...(opts.full ? ['redteam', 'universes'] : [])];
    runner.start(keys, opts.full ? 'FULL DUE DILIGENCE RUNNING' : 'RESEARCH RUNNING',
      `<span>EXP <b>${esc(id)}</b></span><span>data <b>${esc(cfg.source === 'synthetic' ? 'simulated, seed ' + cfg.seed : (data.fileName || 'uploaded CSV'))}</b></span><span>family <b>${esc(cfg.family)}</b></span><span>B <b>${settings.B}</b></span>`);
    status('RUNNING', 'dataset validation');
    runner.enterGroup('analyze');
    let res;
    try {
      res = await runTask('analyze', c, (s, f, d) => { status('RUNNING', s); hair(f); runner.progress(s, f, d); });
    } catch (err) {
      bump();
      if (err.cancelled) return;
      status('FAILED', err.message); hair(0); runner.failCurrent(err.message); runner.end('FAILED'); return;
    }
    runner.finishGroup('analyze'); hair(1);
    if (!res.ok) {
      st.R = null; st.dataReport = res.report; st.version++; renderAll();
      status('FAILED', 'data refused — see Setup'); runner.failCurrent((res.report.errors[0] || {}).msg || 'data refused'); runner.end('FAILED');
      setVerdictPill(null); bump(); go('setup'); return;
    }
    if (!ledger.experiments.some(e => e.datasetKey === dk)) logEvent('dataset', { datasetKey: dk, hash: res.dataset.hash, label: res.dataset.description, rows: res.dataset.rows });
    st.prevScores = st.R && st.R.datasetKey === dk ? ctx().scores : st.prevScores;
    st.R = res; res.history = c.history; res.datasetKey = dk; res.engineCfg = { ...c, csv: undefined, history: undefined };
    st.dataReport = res.report;
    record(res, dk);
    logEvent('search', { experimentId: res.record.id, datasetKey: dk, hash: res.record.digest, config: OFReport.canonicalConfig(res.cfg),
      result: { variants: res.N, nEff: +res.eff.central.toFixed(1), winner: res.winner.label, sharpe: +res.winner.is.srAnn.toFixed(3), dsr: +res.dsr.central.dsr.toFixed(4), pbo: +res.cscv.pbo.toFixed(3), oos: res.oos ? +res.oos.srAnn.toFixed(3) : null, verdict: res.verdict.label } });
    if (opts.openLockbox) logEvent('lockbox', { experimentId: res.record.id, datasetKey: dk, hash: res.lockbox.preview ? res.lockbox.preview.dataHash : null, result: { sharpe: +res.lockbox.srAnn.toFixed(3) } });
    st.version++;
    status('COMPLETED', `${res.N.toLocaleString()} variants · ${res.cscv.splits.toLocaleString()} splits · ${res.bootstrap.B} resamples · ${(res.ms / 1000).toFixed(1)} s`);
    renderAll();
    if (opts.full) {
      try { await runRedTeam({ chained: true }); } catch (err) { bump(); return; }
      try { await runUniverses({ chained: true }); } catch (err) { bump(); return; }
    }
    runner.end('COMPLETED');
    bump();
  }
  function record(res, dk) {
    const rec = OFReport.experimentRecord(res, {});
    rec.datasetKey = dk;
    const i = ledger.experiments.findIndex(e => e.id === rec.id);
    if (i >= 0) {
      const old = ledger.experiments[i];
      rec.runs = (old.runs || 1) + 1; rec.firstSeen = old.firstSeen || old.created; rec.reproduced = old.digest === rec.digest;
      if (old.validation?.lockbox && !old.validation.lockbox.sealed && rec.validation.lockbox.sealed) rec.validation.lockbox = old.validation.lockbox;
      if (rec.reproduced) verified[rec.id] = true; else if (old.digest && old.methodologyVersion === rec.methodologyVersion) verified[rec.id] = false;
      if (old.scores) rec.scores = old.scores;
      ledger.experiments[i] = rec;
    } else { rec.runs = 1; rec.firstSeen = rec.created; ledger.experiments.unshift(rec); }
    if (ledger.experiments.length > 300) ledger.experiments.length = 300;
    saveLedger();
    $('expid').textContent = rec.id;
    res.record = rec;
  }
  function persistScores() {
    const R = st.R; if (!R || !R.record) return;
    const e = ledger.experiments.find(x => x.id === R.record.id); if (!e) return;
    const s = ctx().scores; e.scores = { skill: s.skill, robustness: s.robustness, oos: s.oos, integrity: s.integrity, disclosure: s.disclosure, reproducibility: s.reproducibility };
    e.credibility = ctx().credibility; saveLedger();
  }
  async function sub(task, label, c, opts = {}) {
    if (!st.R) { toast('Run the research first.'); return null; }
    if (!opts.chained) runner.start([task], label);
    runner.enterGroup(task);
    status('RUNNING', label.toLowerCase());
    try {
      const res = await runTask(task, c, (s, f, d) => { status('RUNNING', s); hair(f); runner.progress(s, f, d); });
      runner.finishGroup(task); hair(1);
      if (!opts.chained) runner.end('COMPLETED');
      return res;
    } catch (err) {
      if (err.cancelled) throw err;
      status('FAILED', err.message); hair(0); runner.failCurrent(err.message); runner.end('FAILED');
      throw err;
    } finally { if (!opts.chained) bump(); }
  }
  async function runRedTeam(opts = {}) {
    const R = st.R; if (!R) return;
    const c = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : data.csvText, history: R.history };
    const res = await sub('redteam', 'RED TEAM RUNNING', c, opts);
    if (!res) return;
    ex(R.record.id).redTeam = res; st.version++;
    logEvent('redteam', { experimentId: R.record.id, datasetKey: R.datasetKey, result: res.counts });
    status('COMPLETED', `red team: ${res.counts.pass} passed, ${res.counts.warn} warnings, ${res.counts.fail} failed`);
    persistScores(); renderAll();
    return res;
  }
  async function runUniverses(opts = {}) {
    const R = st.R; if (!R) return;
    const p = opts.params || { sims: settings.universes, N: Math.round(R.eff.central), T: R.T, rho: 0, dist: 'normal', seed: 20261219, ppy: R.ppy };
    const res = await sub('universes', 'NULL SIMULATION RUNNING', p, opts);
    if (!res) return;
    ex(R.record.id).universes = res; st.version++;
    const loc = OFResearch.locate(R.winner.is.srAnn, res.maxima);
    logEvent('universes', { experimentId: R.record.id, datasetKey: R.datasetKey, config: { sims: res.sims, N: res.N, T: res.T, rho: res.rho, dist: res.dist, seed: res.seed }, result: { p: +loc.p.toFixed(4), percentile: +loc.percentile.toFixed(4) } });
    status('COMPLETED', `${res.sims.toLocaleString()} universes · your winner at the ${(loc.percentile * 100).toFixed(1)}th percentile`);
    renderAll();
    return res;
  }
  async function runNull(M, seed) {
    const R = st.R; if (!R) return;
    const c = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : data.csvText, M, nullSeed: seed };
    try {
      const res = await sub('null', 'NULL RESEARCH PROCESS RUNNING', c);
      if (!res) return;
      ex(R.record.id).nullRes = res; st.version++;
      const loc = OFResearch.locate(scoreObs(), res.winners);
      logEvent('null', { experimentId: R.record.id, datasetKey: R.datasetKey, config: { M, seed }, result: { p: +loc.p.toFixed(4) } });
      status('COMPLETED', `${M} null research processes · p ${p3(loc.p)}`);
      renderAll();
    } catch (err) { /* reported by sub */ }
  }
  async function runFamilies() {
    const R = st.R; if (!R) return;
    const c = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : data.csvText };
    try {
      const res = await sub('families', 'FAMILY COMPARISON RUNNING', c);
      if (!res) return;
      ex(R.record.id).families = res; st.version++;
      logEvent('families', { experimentId: R.record.id, datasetKey: R.datasetKey, result: { best: res.overall.label, dsrPooled: +res.overall.dsrPooled.toFixed(4), bootP: +res.overall.bootP.toFixed(4) } });
      status('COMPLETED', `${res.pooled.N} variants across ${res.families.length} families`);
      renderAll();
    } catch (err) { /* reported by sub */ }
  }
  async function runPortfolio() {
    const R = st.R; if (!R) return;
    const c = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : data.csvText };
    try {
      const res = await sub('portfolio', 'PORTFOLIO ANALYSIS RUNNING', c);
      if (!res) return;
      ex(R.record.id).portfolio = res; st.version++;
      logEvent('portfolio', { experimentId: R.record.id, datasetKey: R.datasetKey, result: { combinations: res.search.combinations, dsrAll: +res.search.best.dsrAll.toFixed(4) } });
      status('COMPLETED', `${res.strategies.length} strategies · ${res.search.combinations} combinations`);
      renderAll();
    } catch (err) { /* reported by sub */ }
  }
  async function failTest() {
    runner.start(['analyze'], 'RESEARCH RUNNING'); runner.enterGroup('analyze');
    try { await runTask('fail-test', {}, () => {}); } catch (err) { status('FAILED', err.message); runner.failCurrent(err.message); runner.end('FAILED'); }
    bump();
  }
  function openLockboxConfirmed() {
    const R = st.R; if (!R) return;
    const h = R.history;
    confirmBox('OPEN THE LOCKBOX', `<p>The lockbox holds <b>${R.lockbox.preview ? R.lockbox.preview.periods : 0}</b> periods (data hash <code>${esc(R.lockbox.preview ? R.lockbox.preview.dataHash : '')}</code>) that no part of this research has seen.</p>
      <p>Opening it is <b>a one-time act</b>: it is logged with a timestamp and hash. Opening it again, or running any further search on this dataset afterwards, will be flagged as contamination and turns the lockbox into in-sample data.</p>
      ${h.lockboxOpens ? `<p class="callout bad">This dataset's lockbox has already been opened ${h.lockboxOpens} time(s). Another opening will fail the lockbox check.</p>` : ''}
      <p>Open it only when the research is final.</p>`, 'Open the lockbox once', async () => {
      const id = R.record.id;
      ledger.lockboxEvents.push({ datasetKey: R.datasetKey, id, at: localISO(), dataHash: R.lockbox.preview ? R.lockbox.preview.dataHash : null });
      saveLedger();
      await runResearch({ openLockbox: true });
      go('lockbox');
    });
  }

  // ================================================================ dialogs, downloads
  function confirmBox(title, html, yes, onYes) {
    const d = $('confirm'); $('cfTitle').textContent = title; $('cfBody').innerHTML = html; $('cfYes').textContent = yes;
    const close = () => { d.close(); };
    $('cfNo').onclick = close;
    $('cfYes').onclick = () => { close(); onYes(); };
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    $('cfNo').focus();
  }
  let dl = null;
  if (window.claude && window.claude.use) window.claude.use('downloads').then(x => { dl = x; }).catch(() => { dl = null; });
  async function save(name, payload, mime = 'text/plain') {
    if (dl) { try { await dl.save({ filename: name, data: payload }); toast(`Saved ${name}`); return true; } catch (err) { if (err && err.code === 'declined') { toast('Download declined.'); return false; } } }
    try {
      const blob = payload instanceof Blob ? payload : new Blob([payload], { type: mime });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast(`Downloaded ${name}`); return true;
    } catch (err) { /* fall through */ }
    try { if (typeof payload === 'string') { await navigator.clipboard.writeText(payload); toast(`Downloads unavailable: ${name} copied to the clipboard.`); return true; } } catch (err) { /* ignore */ }
    toast('Downloads and the clipboard are blocked here.'); return false;
  }
  function exportAs(k) {
    const R = st.R; if (!R) { toast('Run the research first.'); return; }
    const id = R.record ? R.record.id : 'experiment', X = reportExtra();
    if (k === 'html') save(`overfit-lab-${id}.html`, OFReport.reportHTML(R, X), 'text/html');
    else if (k === 'json') save(`overfit-lab-${id}.json`, JSON.stringify(OFReport.experimentRecord(R, X), null, 2), 'application/json');
    else save(`overfit-lab-${id}-variants.csv`, OFReport.variantsCSV(R), 'text/csv');
    logEvent('export', { experimentId: id, datasetKey: R.datasetKey, config: { format: k } });
  }
  async function exportChart(canvasId) {
    const cv = document.getElementById(canvasId); if (!cv) return;
    const url = C.toPNG(cv, `Overfit Lab ${OFEngine.VERSION} · ${st.R && st.R.record ? st.R.record.id : ''} · ${cv.getAttribute('aria-label') || canvasId}`);
    const bin = atob(url.split(',')[1]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    await save(`overfit-lab-${canvasId}.png`, new Blob([u8], { type: 'image/png' }), 'image/png');
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-export]'); if (b) exportChart(b.dataset.export); });

  // ================================================================ shared UI components
  const ui = {
    guide: o => `<div class="guide" role="note" aria-label="How to read this section">
      <button class="gtog" type="button" aria-expanded="false" onclick="const g=this.parentNode;const o=g.classList.toggle('open');this.setAttribute('aria-expanded',String(o));this.textContent=o?'hide the reading guide':'how to read this section'">how to read this section</button>
      <div><b>What am I looking at?</b>${o.look}</div><div><b>Why does it matter?</b>${o.why}</div>
      <div class="concl"><b>What should I conclude?</b>${o.conclude}</div><div><b>Assumptions</b>${o.assume}</div><div><b>What can invalidate it?</b>${o.invalidate}</div></div>`,
    head: (n, group, title, lede) => `<header class="vhead"><div class="eyebrow">${esc((rendering && views[rendering] && views[rendering].n) || n)} · ${esc(group)}</div><h1>${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ''}</header>`,
    panel: (title, body, tools = '', cls = '') => `<section class="panel ${cls}"><header><h3>${title}</h3><div class="tools">${tools}</div></header>${body}</section>`,
    chart: (id, label, cls = '') => `<canvas class="ch ${cls}" id="${id}" role="img" aria-label="${esc(label)}"></canvas>`,
    exp: id => `<button class="ex" data-export="${id}" title="Export chart as PNG">⤓ PNG</button>`,
    pill: (s, t) => `<span class="pill ${esc(s)}">${esc(t ?? String(s).toUpperCase())}</span>`,
    table: (head, rows, cls = '') => `<div class="tw"><table class="t ${cls}"><thead><tr>${head.map(h => typeof h === 'string' ? `<th>${h}</th>` : `<th class="${h.n ? 'n' : ''}">${h.t}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`,
    empty: msg => `<div class="empty">${msg}</div>`,
    needRun: () => `<div class="empty">No experiment yet. <button class="btn pri sm" data-act="run">Run research</button></div>`,
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'run') runResearch();
    else if (a === 'full') runResearch({ full: true });
    else if (a === 'redteam') runRedTeam().catch(() => {});
    else if (a === 'families') runFamilies();
    else if (a === 'portfolio') runPortfolio();
    else if (a === 'lockbox') openLockboxConfirmed();
    else if (a === 'go') go(b.dataset.to);
    else if (a.startsWith('export-')) exportAs(a.slice(7));
  });

  // ================================================================ views & routing
  const views = {};
  const order = [];
  let rendering = null;
  function view(name, def) { views[name] = { dirty: true, ...def }; order.push(name); }
  const GROUPS = ['Overview', 'Evidence', 'Robustness', 'Integrity', 'Lab'];
  function buildRail() {
    let n = 0;
    $('rail').innerHTML = GROUPS.map(g => `<h6>${g}</h6>` + order.filter(k => views[k].group === g).map(k => {
      n++; views[k].n = String(n).padStart(2, '0');
      return `<a href="#${k}" data-v="${k}"${views[k].research ? ' data-res' : ''}><span class="n">${views[k].n}</span><span>${esc(views[k].title)}</span><span class="b" id="nb-${k}"></span></a>`;
    }).join('')).join('');
  }
  function badges() {
    for (const k of order) {
      const el = document.getElementById('nb-' + k); if (!el) continue;
      let b = null; try { b = st.R && views[k].badge ? views[k].badge() : null; } catch (e) { b = null; }
      el.textContent = b ? b.t : ''; el.className = 'b' + (b && b.c ? ' ' + b.c : '');
    }
  }
  function go(name) { if (location.hash !== '#' + name) location.hash = '#' + name; else route(); }
  function route() {
    let name = (location.hash || '#dashboard').slice(1);
    if (!views[name]) name = 'dashboard';
    if (st.mode === 'auditor' && views[name].research) { name = 'lineage'; try { history.replaceState(null, '', '#lineage'); } catch (e) { /* sandboxed frame */ } }
    st.view = name;
    document.querySelectorAll('#rail a').forEach(a => { if (a.dataset.v === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    let sec = document.getElementById('v-' + name);
    if (!sec) { sec = document.createElement('section'); sec.className = 'view'; sec.id = 'v-' + name; sec.dataset.view = name; $('main').appendChild(sec); }
    for (const s of $('main').children) s.hidden = s !== sec;
    if (views[name].dirty || views[name].always) renderView(name);
    else requestAnimationFrame(() => drawView(name));
    document.title = `${views[name].title} · Overfit Lab`;
    document.body.classList.remove('nav-open'); $('menuBtn').setAttribute('aria-expanded', 'false');
  }
  function renderView(name) {
    const v = views[name], sec = document.getElementById('v-' + name); if (!sec) return;
    rendering = name;
    try { sec.innerHTML = v.render(ctx()); } catch (err) { console.error(err); sec.innerHTML = ui.empty('This section could not be drawn: ' + esc(err.message)); }
    v.dirty = false;
    try { v.bind && v.bind(sec); } catch (err) { console.error(err); }
    requestAnimationFrame(() => drawView(name));
  }
  function drawView(name) {
    const v = views[name]; if (!v || !v.draw) return;
    readTheme();
    try { v.draw(ctx()); } catch (err) { console.error(err); }
  }
  function renderAll() {
    for (const k of order) views[k].dirty = true;
    const R = st.R;
    setVerdictPill(R);
    if (R) persistScores();
    badges();
    if (views[st.view]) renderView(st.view);
  }
  function redraw() { if (views[st.view]) drawView(st.view); }
  function setVerdictPill(R) {
    const p = $('vpill');
    if (!R) { p.textContent = '—'; p.dataset.k = ''; return; }
    const e = R.verdict.epistemic;
    p.textContent = e.label.toUpperCase(); p.dataset.k = e.key; p.title = R.verdict.label + ': ' + R.verdict.fired;
  }
  function setMode(m) {
    st.mode = m; store.set('overfitlab.mode', m); document.body.dataset.mode = m;
    document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    if (m === 'auditor' && views[st.view] && (views[st.view].research || st.view === 'dashboard')) go('lineage'); else route();
  }

  // ================================================================ command palette
  const pal = { items: [], sel: 0, ret: null };
  function commands() {
    const cmd = (label, hint, fn) => ({ label, hint, fn });
    return [
      cmd('Run research', 'analysis', () => runResearch()),
      cmd('Run full due diligence', 'analysis + red team + 10k universes', () => runResearch({ full: true })),
      cmd('Run red team — attack this research', 'robustness', () => { go('redteam'); runRedTeam().catch(() => {}); }),
      cmd('Run null simulation (alternate universes)', 'evidence', () => { go('chance'); runUniverses().catch(() => {}); }),
      cmd('Compare strategy families', 'robustness', () => { go('families'); runFamilies(); }),
      cmd('Analyse portfolio-level overfitting', 'robustness', () => { go('portfolio'); runPortfolio(); }),
      ...order.map(k => cmd('Open ' + views[k].title, views[k].group.toLowerCase(), () => go(k))),
      cmd('Open PBO', 'evidence', () => go('pbo')),
      cmd('Open Auditor Mode', 'mode', () => setMode('auditor')),
      cmd('Open Researcher Mode', 'mode', () => setMode('researcher')),
      cmd('Open lockbox', 'integrity', () => go('lockbox')),
      cmd('Export report (HTML)', 'export', () => exportAs('html')),
      cmd('Export JSON record', 'export', () => exportAs('json')),
      cmd('Export variants (CSV)', 'export', () => exportAs('csv')),
      cmd('Change theme: Research Light', 'theme', () => setTheme('light')),
      cmd('Change theme: Research Dark', 'theme', () => setTheme('dark')),
      cmd('Change theme: Graphite', 'theme', () => setTheme('graphite')),
      cmd('Toggle reduced motion', 'accessibility', () => setMotion(settings.motion === 'reduce' ? '' : 'reduce')),
      cmd('Settings', 'app', () => openSettings()),
    ];
  }
  function openPal() { pal.ret = document.activeElement; $('pal').hidden = false; $('palIn').value = ''; pal.sel = 0; filterPal(); $('palIn').focus(); }
  function closePal() { $('pal').hidden = true; if (pal.ret && pal.ret.focus) pal.ret.focus(); }
  function filterPal() {
    const q = $('palIn').value.trim().toLowerCase();
    pal.items = commands().filter(c => !q || q.split(/\s+/).every(w => (c.label + ' ' + c.hint).toLowerCase().includes(w)));
    pal.sel = Math.min(pal.sel, Math.max(0, pal.items.length - 1));
    $('palList').innerHTML = pal.items.map((c, i) => `<li role="option" id="po-${i}" data-i="${i}" aria-selected="${i === pal.sel}">${esc(c.label)}<small>${esc(c.hint)}</small></li>`).join('') || '<li aria-disabled="true">No matching command</li>';
    $('palIn').setAttribute('aria-activedescendant', pal.items.length ? 'po-' + pal.sel : '');
  }
  function runPal(i) { const c = pal.items[i]; if (!c) return; closePal(); c.fn(); }

  function openSettings() {
    const d = $('settings');
    $('setB').value = settings.B; $('setBo').textContent = settings.B;
    $('setU').value = settings.universes; $('setUo').textContent = settings.universes.toLocaleString();
    $('setK').value = settings.shuffles; $('setKo').textContent = settings.shuffles;
    syncSegs();
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }

  function wireShell() {
    $('menuBtn').addEventListener('click', () => { const o = document.body.classList.toggle('nav-open'); $('menuBtn').setAttribute('aria-expanded', String(o)); if (o) { const a = $('rail').querySelector('a'); a && a.focus(); } });
    document.addEventListener('click', e => { if (document.body.classList.contains('nav-open') && !e.target.closest('#rail') && !e.target.closest('#menuBtn')) { document.body.classList.remove('nav-open'); $('menuBtn').setAttribute('aria-expanded', 'false'); } });
    document.querySelectorAll('#themeSeg button, #themeSeg2 button').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.theme)));
    document.querySelectorAll('#motionSeg button').forEach(b => b.addEventListener('click', () => setMotion(b.dataset.motion)));
    document.querySelectorAll('#densSeg button').forEach(b => b.addEventListener('click', () => setDensity(b.dataset.density)));
    document.querySelectorAll('#modeSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    $('setBtn').addEventListener('click', openSettings);
    document.querySelectorAll('#settings [data-close]').forEach(b => b.addEventListener('click', () => $('settings').close()));
    $('setB').addEventListener('input', () => { settings.B = +$('setB').value; $('setBo').textContent = settings.B; saveSettings(); });
    $('setU').addEventListener('input', () => { settings.universes = +$('setU').value; $('setUo').textContent = settings.universes.toLocaleString(); saveSettings(); });
    $('setK').addEventListener('input', () => { settings.shuffles = +$('setK').value; $('setKo').textContent = settings.shuffles; saveSettings(); });
    $('setClear').addEventListener('click', () => { $('settings').close(); confirmBox('CLEAR LOCAL RESEARCH DATA', '<p>Delete the experiment ledger, lockbox log, protocols, declarations and event log stored in this browser? This cannot be undone, and it erases the history the disclosure score and lockbox checks rely on. Export the ledger first if you need it.</p>', 'Delete everything', () => {
      ['overfitlab.ledger.v2', 'overfitlab.protocols.v3', 'overfitlab.declared.v3', 'overfitlab.declarations.v41', 'overfitlab.events.v4'].forEach(store.del);
      ledger = { experiments: [], lockboxEvents: [] }; protocols = []; declared = {}; declarations = {}; events = []; st.version++; renderAll(); toast('Local research data cleared.');
    }); });
    $('cancelBtn').addEventListener('click', () => cancel());
    $('palBtn').addEventListener('click', openPal);
    $('palIn').addEventListener('input', () => { pal.sel = 0; filterPal(); });
    $('palIn').addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); pal.sel = Math.min(pal.items.length - 1, pal.sel + 1); filterPal(); document.getElementById('po-' + pal.sel)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); pal.sel = Math.max(0, pal.sel - 1); filterPal(); document.getElementById('po-' + pal.sel)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); runPal(pal.sel); }
      else if (e.key === 'Escape') { e.preventDefault(); closePal(); }
    });
    $('palList').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) runPal(+li.dataset.i); });
    $('pal').addEventListener('click', e => { if (e.target === $('pal')) closePal(); });
    addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('pal').hidden ? openPal() : closePal(); }
      else if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { document.body.classList.remove('nav-open'); $('menuBtn').focus(); }
    });
    addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
    let rsz = null;
    new ResizeObserver(() => { clearTimeout(rsz); rsz = setTimeout(redraw, 80); }).observe($('main'));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
  }

  return {
    $, esc, f2, pct, p3, nf, C, store, ui, st, settings, DEFAULTS, PRESETS, data,
    get cfg() { return cfg; }, set cfg(v) { cfg = v; },
    get ledger() { return ledger; }, set ledger(v) { ledger = v; }, saveLedger,
    get protocols() { return protocols; }, set protocols(v) { protocols = v; store.set('overfitlab.protocols.v3', v); },
    get declared() { return declared; }, set declared(v) { declared = v; store.set('overfitlab.declared.v3', v); },
    get declarations() { return declarations; }, set declarations(v) { declarations = v; store.set('overfitlab.declarations.v41', v); },
    archiveStatus,
    get events() { return events; }, set events(v) { events = v; store.set('overfitlab.events.v4', v); }, logEvent,
    verified, extras, ex, get recordCheck() { return recordCheck; }, set recordCheck(v) { recordCheck = v; },
    engineCfg, datasetKey, historyFor, currentProtocol, lockInfo, ctx, reportExtra, scoreObs, knownSearch,
    status, hair, toast, runTask, cancel, runner, runResearch, runRedTeam, runUniverses, runNull, runFamilies, runPortfolio, failTest, openLockboxConfirmed,
    confirmBox, save, exportAs, exportChart, view, views, order, buildRail, badges, go, route, renderView, renderAll, redraw, readTheme, setTheme, setMode, setMotion,
    openPal, closePal, openSettings, wireShell, syncSegs, invalidate() { st.version++; renderAll(); },
  };
})();
