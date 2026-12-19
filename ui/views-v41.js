/* ui/views-v41.js — v4.1 additions: research lineage (the Auditor Mode landing
 * view), model risk, and the portable research archive (export on the report
 * view, import and verification on the auditor view). */
'use strict';
(() => {
  const { esc, f2, pct, ui, st } = OL;
  const $ = id => document.getElementById(id);
  const json = o => esc(JSON.stringify(o, null, 1));

  // ================================================================== research lineage
  let linOpen = 'verdict', replay = null;
  OL.view('lineage', {
    title: 'Research lineage', group: 'Integrity',
    badge: () => { const n = OL.ctx().lineage.nodes; const f = n.filter(x => x.status === 'fail').length; return { t: f ? f + ' ✗' : n.filter(x => x.status === 'pending').length + ' pending', c: f ? 'bad' : '' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('18', 'Integrity', 'Research lineage') + ui.needRun();
      const L = c.lineage, n = L.nodes.find(x => x.key === linOpen) || L.nodes[L.nodes.length - 1];
      const rp = replay && replay.id === R.record.id ? replay : null;
      return ui.head('18', 'Integrity', 'Research lineage', 'From the dataset to the final verdict: every stage, what went in, what came out, which calculation produced it, and a hash chained to the stage before. Change anything upstream and every hash below it changes.') +
        ui.guide({ look: 'Eleven stages in the order the research happened. Click one to see its inputs, outputs, configuration, timestamp and hash.', why: 'An auditor needs to trace a verdict back to the data and the decisions that produced it.',
          conclude: `Final lineage hash <code>${esc(L.finalHash.slice(0, 16))}…</code>. ${rp ? (rp.ok ? '<b class="good">Replay reproduced every stage hash.</b>' : `<b class="bad">Replay differs at ${esc(rp.first)}.</b>`) : 'Replay the experiment to check that every stage reproduces.'}`,
          assume: 'Hashes cover the recorded inputs and outputs of each stage, not the full intermediate arrays. Timestamps are recorded but not hashed, so a replay at another time reproduces the chain.', invalidate: 'Work outside this tool never appears in the lineage; declared search is shown, unknown search cannot be.' }) +
        `<div class="lineage" role="list" aria-label="Research lineage">${L.nodes.map((x, i) => `<span class="lw">${i ? '<span class="la" aria-hidden="true">→</span>' : ''}<button role="listitem" class="ln" data-k="${x.key}" data-s="${x.status}" aria-pressed="${x.key === n.key}"><span class="lt">${esc(x.label.toUpperCase())}</span><span class="lh">${esc(x.hash.slice(0, 8))}</span>${rp ? `<span class="lr">${rp.nodes[x.key] ? '✓' : '✗'}</span>` : ''}</button></span>`).join('')}</div>` +
        `<div class="g g64">${ui.panel(`${esc(n.label)} ${ui.pill(n.status)}`, `<dl class="kv"><dt>Calculation</dt><dd class="mono small">${esc(n.calc)}</dd><dt>Inputs</dt><dd><pre class="js">${json(n.inputs)}</pre></dd><dt>Outputs</dt><dd><pre class="js">${json(n.outputs)}</pre></dd>
            <dt>Configuration</dt><dd><pre class="js">${json(n.config)}</pre></dd><dt>Timestamp</dt><dd class="mono small">${esc(n.at || '—')}</dd><dt>Parent hash</dt><dd class="mono small">${esc(n.parentHash || '— (root)')}</dd><dt>Stage hash</dt><dd class="mono small">${esc(n.hash)}</dd></dl>`)}
          ${ui.panel('Replay', `<p class="small">Re-run the recorded configuration from the data and rebuild the lineage. Every stage hash must match.</p><button class="btn pri" id="linReplay"${R.dataset.kind === 'synthetic' || OL.data.csvText ? '' : ' disabled'}>Replay and compare</button>
            ${rp ? `<p class="note mono ${rp.ok ? 'good' : 'bad'}">${rp.ok ? '✓ all ' + Object.keys(rp.nodes).length + ' stage hashes reproduced' : '✗ first difference: ' + esc(rp.first)}</p>` : ''}
            <p class="note">${esc(L.note)}</p>`)}</div>`;
    },
    bind() {
      document.querySelectorAll('#v-lineage .ln').forEach(b => b.addEventListener('click', () => { linOpen = b.dataset.k; OL.renderView('lineage'); requestAnimationFrame(() => document.querySelector(`#v-lineage .ln[data-k="${linOpen}"]`)?.focus()); }));
      $('linReplay') && $('linReplay').addEventListener('click', async () => {
        const R = st.R, c0 = OL.ctx();
        const cfg = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : OL.data.csvText, history: R.history, openLockbox: !R.lockbox.sealed };
        OL.runner.start(['analyze'], 'LINEAGE REPLAY'); OL.runner.enterGroup('analyze');
        try {
          const res = await OL.runTask('analyze', cfg, (s, f, d) => { OL.hair(f); OL.runner.progress(s, f, d); });
          OL.runner.finishGroup('analyze'); OL.runner.end('COMPLETED');
          const ctxL = { protocol: c0.lineage.nodes[1].outputs.id ? { ...c0.protocolFull } : null, redTeam: c0.redTeam, verdict: { ...res.verdict, confidence: c0.confidence && c0.confidence.level }, dof: c0.dof, ledger: c0.ledger };
          const L2 = OFDiligence.lineage(res, ctxL), nodes = {};
          for (const x of c0.lineage.nodes) nodes[x.key] = (L2.nodes.find(y => y.key === x.key) || {}).hash === x.hash;
          const first = c0.lineage.nodes.find(x => !nodes[x.key]);
          replay = { id: R.record.id, nodes, ok: !first, first: first ? first.label : null };
          OL.logEvent('reproduced', { experimentId: R.record.id, datasetKey: R.datasetKey, hash: L2.finalHash, result: { lineage: !first } });
          OL.status('COMPLETED', first ? 'lineage differs' : 'lineage reproduced'); OL.invalidate();
        } catch (err) { if (!err.cancelled) { OL.status('FAILED', err.message); OL.runner.end('FAILED'); } }
        document.body.dataset.runs = String((+document.body.dataset.runs || 0) + 1);
      });
    },
  });

  // ================================================================== model risk
  OL.view('modelrisk', {
    title: 'Model risk', group: 'Integrity',
    badge: () => { const m = OL.ctx().modelRisk; return { t: m.high ? m.high + ' high' : 'low', c: m.high ? 'warn' : 'good' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('19', 'Integrity', 'Model risk') + ui.needRun();
      const M = c.modelRisk;
      return ui.head('19', 'Integrity', 'Model risk', 'Every number in this audit rests on modelling assumptions. This section lists them, shows what was assumed in this experiment, and flags where the conclusion depends on them.') +
        `<div class="callout"><b>${esc(M.statement)}</b></div>` +
        ui.guide({ look: 'Eight families of assumption, each with its severity for this experiment.', why: 'A conclusion that flips under a reasonable alternative assumption is weaker than its headline number.',
          conclude: M.high ? `${M.high} assumption(s) rated high: the conclusion depends on them.` : 'No assumption is rated high for this experiment.', assume: 'Severity rules are documented in docs/MODEL-RISK.md and are judgemental.', invalidate: 'Risks this list does not name (for example survivorship bias in uploaded data) are not detected.' }) +
        ui.panel('Assumptions and their effect', ui.table(['Item', 'Severity', 'Assumption', 'In this experiment', 'If it is wrong'], M.rows.map(x => `<tr><td><b>${esc(x.label)}</b></td><td>${ui.pill(x.severity === 'high' ? 'fail' : x.severity === 'medium' ? 'warn' : 'pass', x.severity.toUpperCase())}</td><td class="small">${esc(x.assumption)}</td><td class="small">${esc(x.here)}</td><td class="small">${esc(x.depends)}</td></tr>`)));
    },
  });

  // ================================================================== portable research archive
  function buildArchive() {
    const R = st.R, c = OL.ctx(), extra = OL.reportExtra();
    const p = OL.currentProtocol();
    const record = OFReport.experimentRecord(R, extra);
    return OFArchive.build({ r: R, record, protocol: p ? { id: p.id, hash: p.hash, spec: p.spec, hypotheses: p.hypotheses, criteria: p.criteria, frozenAt: p.frozenAt } : null,
      ledger: c.ledger, audit: c.audit, matrix: c.matrix, lineage: c.lineage, modelRisk: c.modelRisk, provenance: c.provenance,
      calibration: { caption: OFContent.calibration.caption, head: OFContent.calibration.head.map(h => h.t), rows: OFContent.calibration.rows, note: OFContent.calibration.note },
      reportHTML: OFReport.reportHTML(R, extra), createdAt: OFReport.localISO() });
  }
  OL.buildArchive = buildArchive;
  async function exportArchive() {
    if (!st.R) return;
    const a = buildArchive();
    if (await OL.save(a.name, new Blob([a.zip], { type: 'application/zip' }), 'application/zip')) OL.logEvent('export', { experimentId: st.R.record.id, datasetKey: st.R.datasetKey, hash: a.hashes.archiveHash, result: { archive: true } });
  }
  OL.exportArchive = exportArchive;
  let lastArchive = null;

  async function verifyFiles(files, label) {
    const opts = { version: OFEngine.VERSION, methodology: OFEngine.METHODOLOGY };
    let v = OFArchive.verify(files, opts);
    let E = null; try { E = JSON.parse(files['experiment.json']); } catch (e) { E = null; }
    lastArchive = { label, v, rerun: 'pending' }; OL.invalidate();
    const canRerun = E && v.status === 'VERIFIED' && E.config;
    if (canRerun) {
      const synth = E.config.source === 'synthetic';
      const dsOk = !synth && OL.data.csvText && OFData.datasetHash(OL.data.csvText) === (E.dataset && E.dataset.hash);
      if (synth || dsOk) {
        try {
          const cfg = { ...E.config, csv: synth ? undefined : OL.data.csvText, history: { configsOnDataset: 1, variantsOnDataset: 0, lockboxOpens: 0, lockboxOpenedByOther: false, events: [] }, openLockbox: !(E.validation && E.validation.lockbox && E.validation.lockbox.sealed) };
          OL.runner.start(['analyze'], 'ARCHIVE RE-RUN'); OL.runner.enterGroup('analyze');
          const res = await OL.runTask('analyze', cfg, (s, f, d) => { OL.hair(f); OL.runner.progress(s, f, d); });
          OL.runner.finishGroup('analyze'); OL.runner.end('COMPLETED');
          const dg = OFReport.resultDigest(res);
          v = OFArchive.verify(files, { ...opts, rerun: () => ({ digest: dg }) });
        } catch (err) { v = OFArchive.verify(files, { ...opts, rerun: () => { throw err; } }); }
      } else v = OFArchive.verify(files, { ...opts, rerun: () => ({ reason: 'Load the original data file (its SHA-256 must equal the archived dataset hash) to re-run the results.' }) });
    }
    lastArchive = { label, v };
    document.body.dataset.archives = String((+document.body.dataset.archives || 0) + 1);
    if (v.experimentId) OL.archiveStatus[v.experimentId] = v.status;
    OL.logEvent('archive', { experimentId: v.experimentId, result: { status: v.status, changed: v.changed } });
    OL.invalidate();
  }
  function readFiles(list) {
    const files = {}; let pending = list.length;
    if (!pending) return;
    const fail = msg => { lastArchive = { label: list.length === 1 ? list[0].name : 'import', error: msg }; document.body.dataset.archives = String((+document.body.dataset.archives || 0) + 1); OL.invalidate(); };
    const done = () => { if (--pending === 0) verifyFiles(files, list.length === 1 ? list[0].name : `${list.length} files`).catch(e => fail(e.message)); };
    for (const f of list) {
      const rd = new FileReader();
      if (/\.zip$/i.test(f.name)) rd.onload = () => { try { Object.assign(files, OFArchive.unzip(new Uint8Array(rd.result))); } catch (e) { pending = -1; fail(e.message); return; } done(); };
      else rd.onload = () => { files[f.name.replace(/^.*[\\/]/, '')] = String(rd.result); done(); };
      /\.zip$/i.test(f.name) ? rd.readAsArrayBuffer(f) : rd.readAsText(f);
    }
  }
  OL.verifyArchiveFiles = verifyFiles;

  const archivePanel = () => {
    const A = lastArchive;
    return ui.panel('Portable research archive', `<p class="small">Export this experiment as a ZIP (protocol, record, search ledger, dataset manifest, results, audit, calibration, report and SHA-256 hashes), or import one to verify it: every file hash, schema, experiment ID, the protocol hash and the record integrity are checked, and the results are re-run when the data is available.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn" id="arExport">Export research archive</button>
      <label class="btn">Import archive or files<input type="file" id="arFile" accept=".zip,.json,.html,application/zip,application/json,text/html" multiple hidden></label></div>
      ${A ? A.error ? `<p class="note bad">✗ ${esc(A.label)}: ${esc(A.error)}</p>` : `<div class="integrity ${A.v.status === 'VERIFIED' ? 'ok' : 'bad'}" id="arStatus">INTEGRITY: ${A.v.status}${A.rerun === 'pending' ? ' <span class="tiny">(re-running…)</span>' : ''}</div>
        <p class="tiny mute">${esc(A.label)} · experiment ${esc(A.v.experimentId || '—')} · v${esc(A.v.version || '?')} · ${esc(A.v.methodology || '?')}</p>
        ${ui.table(['Check', 'Status', 'Detail'], A.v.checks.map(x => `<tr><td>${esc(x.label)}</td><td>${ui.pill(x.status)}</td><td class="small">${esc(x.detail)}</td></tr>`))}
        ${A.v.changed.length ? `<p class="small bad"><b>What changed:</b> ${A.v.changed.map(esc).join(' ')}</p>` : ''}<p class="note">${esc(A.v.note)}</p>` : ''}`);
  };
  const au = OL.views.audit, auR = au.render, auB = au.bind;
  au.render = c => { const h = auR(c); return st.R ? h + archivePanel() : h; };
  au.bind = sec => { auB && auB(sec); $('arExport') && $('arExport').addEventListener('click', exportArchive); $('arFile') && $('arFile').addEventListener('change', e => { readFiles([...e.target.files]); e.target.value = ''; }); };
  const rp = OL.views.report, rpR = rp.render, rpB = rp.bind;
  rp.render = c => { const h = rpR(c); return st.R ? h.replace('<button class="btn" data-act="export-json">', '<button class="btn" id="rpArchive">Export research archive (ZIP)</button><button class="btn" data-act="export-json">') : h; };
  rp.bind = sec => { rpB && rpB(sec); $('rpArchive') && $('rpArchive').addEventListener('click', exportArchive); };
})();
