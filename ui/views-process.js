/* ui/views-process.js — Integrity and Lab sections: lockbox, degrees of
 * freedom & search budget, pre-registration, provenance, auditor, setup,
 * "fool yourself", experiments ledger, report, methodology. */
'use strict';
(() => {
  const { esc, f2, pct, p3, nf, C, ui, st } = OL;
  const $ = id => document.getElementById(id);

  // ================================================================== lockbox
  OL.view('lockbox', {
    title: 'Lockbox', group: 'Integrity',
    badge: () => { const lb = st.R.lockbox; const bad = st.R.checks.some(c => c.id === 'lockbox_state' && c.status === 'fail'); return { t: bad ? 'reused' : lb.sealed ? 'sealed' : 'opened', c: bad ? 'bad' : lb.sealed ? '' : lb.srAnn > 0 ? 'good' : 'bad' }; },
    render() {
      const R = st.R; if (!R) return ui.head('13', 'Integrity', 'Strict lockbox') + ui.needRun();
      const lb = R.lockbox, pv = lb.preview, h = R.history, ev = OL.ledger.lockboxEvents.filter(e => e.datasetKey === R.datasetKey);
      const ck = R.checks.filter(c => ['lockbox_state', 'lockbox_length', 'selection', 'overlap', 'oos_length'].includes(c.id));
      return ui.head('13', 'Integrity', 'Strict lockbox', 'A final stretch of data that no part of the research has seen. Its preview never shows performance. It can be opened once; every opening is hashed and logged, and any search after it is flagged.') +
        ui.guide({ look: 'The lockbox period, its integrity log and, once opened, the winner\'s performance on it.', why: 'Every look at held-out data turns it into in-sample data. One untouched test is the strongest evidence a backtest can offer.',
          conclude: !pv ? 'No lockbox in this design.' : lb.sealed ? 'Sealed: the final test has not been run. The verdict is provisional.' : `Opened: Sharpe ${f2(lb.srAnn)}, PSR ${pct(lb.psr0, 1)}${h.lockboxOpens > 1 || h.lockboxOpenedByOther ? ' — but the lockbox was reused, so treat this as in-sample.' : '.'}`,
          assume: 'The lockbox rows are never read by selection, effective trials, the bootstrap or CSCV (verified by a scramble test).', invalidate: 'Opening it twice, opening it and then changing the research, or looking at the same period elsewhere.' }) +
        `<div class="g g2">${ui.panel('Preview (no performance information)', pv ? `<dl class="kv"><dt>Periods</dt><dd>${pv.periods} (${lb.years.toFixed(1)} years)</dd><dt>Position</dt><dd>periods ${pv.startPeriod}–${pv.endPeriod} after the warm-up</dd><dt>Data hash</dt><dd>${esc(pv.dataHash)}</dd><dt>Openings recorded</dt><dd>${h.lockboxOpens}${h.lockboxOpenedByOther ? ' (including by another configuration)' : ''}</dd><dt>State</dt><dd>${lb.sealed ? 'SEALED' : 'OPENED'}</dd></dl>
            ${lb.sealed ? `<p class="note">The preview is computed from the market rows only and contains no return, Sharpe or rank of any variant.</p><button class="btn pri" data-act="lockbox">Open the lockbox once…</button>` : ''}` : '<p class="mute">No lockbox in this design.</p>')}
          ${ui.panel('Result', lb.sealed ? '<p class="mute">Hidden until opened.</p>' : `<dl class="kv"><dt>Lockbox Sharpe</dt><dd><b>${f2(lb.srAnn)}</b></dd><dt>CAGR / max DD</dt><dd>${pct(lb.cagr, 1)} / ${pct(lb.mdd, 1)}</dd><dt>PSR(0)</dt><dd>${pct(lb.psr0, 1)}</dd><dt>Rank among variants</dt><dd>${(lb.rankPct * 100).toFixed(0)}th percentile (median ${f2(lb.medianSR)})</dd><dt>Out-of-sample (before)</dt><dd>${R.oos ? f2(R.oos.srAnn) : '—'}</dd></dl>`)}</div>
        <div class="g g2">${ui.panel('Integrity log', ev.length ? ui.table(['When', 'Experiment', 'Data hash'], ev.map(e => `<tr><td class="mono small">${esc(e.at)}</td><td class="mono small">${esc(e.id)}</td><td class="mono small">${esc(e.dataHash || '—')}</td></tr>`)) : '<p class="mute">No openings recorded for this dataset.</p>')}
          ${ui.panel('Checks', `<ul class="list">${ck.map(c => `<li>${ui.pill(c.status)} <b>${esc(c.title)}</b> — <span class="small">${esc(c.detail)}</span></li>`).join('')}</ul>`)}</div>`;
    },
  });

  // ================================================================== search ledger & degrees of freedom (v4.1)
  let ledgerFilter = '';
  OL.view('dof', {
    title: 'Search ledger', group: 'Integrity',
    badge: () => { const d = OL.ctx().dof; return { t: d.unknown ? d.unknown + ' unknown' : 'all known', c: d.unknown ? 'warn' : 'good' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('14', 'Integrity', 'Research search ledger') + ui.needRun();
      const L = c.ledger, D = L.dof, Cv = L.coverage, decl = (OL.declarations[R.datasetKey] || []), legacy = OL.declared[R.datasetKey] || null, sens = L.sensitivity;
      const q = ledgerFilter.toLowerCase();
      const rows = L.experiments.filter(e => !q || JSON.stringify(e).toLowerCase().includes(q));
      const card = (k, title, big, sub, extra) => `<div class="cov ${k}"><div class="ct">${title}</div><div class="cb">${big}</div><div class="cs">${sub}</div>${extra || ''}</div>`;
      return ui.head('14', 'Integrity', 'Research search ledger', 'Every research choice is a hidden test. The ledger records what this tool observed, what you declare you tried elsewhere, and what remains unknown, and keeps the three apart.') +
        `<div class="callout bad"><b>${esc(Cv.warning)}</b> Statistical correction only accounts for research choices that have been disclosed. Undeclared search makes every adjusted number in Overfit Lab too optimistic.</div>` +
        `<div class="covs" role="group" aria-label="Search coverage">
          ${card('obs', 'OBSERVED', L.observedVariants.toLocaleString() + ' variants', `${Cv.observed.experiments} experiment(s) on this dataset · ${Cv.observed.dimensions.length} dimensions recorded`)}
          ${card('decl', 'DECLARED EXTERNAL', Cv.declared.entries ? `+${Cv.declared.variants.toLocaleString()} variants · ×${nf(Cv.declared.multiplier)}` : 'none', `${Cv.declared.entries} declaration(s) · ${esc(OFDiligence.DECLARED_LABEL)}`)}
          ${card('unk', 'UNKNOWN', 'Possible', `${Cv.unknown.dimensions.length} dimension(s) neither recorded nor declared. ${esc(Cv.unknown.note)}`)}
        </div>` +
        ui.guide({ look: 'Fourteen kinds of research choice, split into observed, declared and unknown, and the declared search as a sensitivity on the deflated Sharpe.', why: 'The deflated Sharpe and the bootstrap only correct for the search they can count.',
          conclude: `${D.unknown} of ${D.items.length} kinds of choice are unknown. Research complexity ${D.complexity.low}–${D.complexity.high}/100.${sens ? ` Counting the declared search in full moves the deflated Sharpe from ${pct(sens.observed.dsr, 1)} to ${pct(sens.upper.dsr, 1)}${sens.changes ? ' — <b>the significance conclusion changes</b>' : ''}.` : ''}`,
          assume: esc(D.assumption), invalidate: `${esc(D.statement)} Declarations are the researcher's own statement and are not independently verified.` }) +
        `<div class="g g64">${ui.panel('Degrees of freedom', ui.table(['Choice', 'Status', { t: 'Observed', n: 1 }, { t: 'Declared extra', n: 1 }, { t: 'Alternatives', n: 1 }, 'Note'], D.items.map(i => `<tr><td>${esc(i.label)}</td><td>${ui.pill(i.status)}</td><td class="n">${i.observed ?? '—'}</td><td class="n">${i.declared ?? '—'}</td><td class="n">${i.status === 'UNKNOWN' ? `1–${OFDiligence.UNKNOWN_CHOICES}?` : i.choices}</td><td class="small mute dof-note">${esc(i.note)}</td></tr>`)) + `<p class="note">${esc(D.formula)}</p>`)}
          ${ui.panel('Research complexity score', `<p style="font:600 34px var(--mono);margin:0">${D.complexity.low}–${D.complexity.high}<span class="mute" style="font-size:14px">/100</span></p><div class="ruler" data-band="${D.complexity.high >= 70 ? 'lo' : D.complexity.high >= 40 ? 'mid' : 'hi'}" style="margin:8px 0"><i style="width:${D.complexity.high}%"></i></div>
            <dl class="kv"><dt>Observed bits</dt><dd>${D.bits.observed.toFixed(1)} (complexity ${D.complexity.observed})</dd><dt>Declared bits</dt><dd>${D.bits.declared.toFixed(1)}</dd><dt>Unknown bits</dt><dd>0–${D.bits.unknownMax.toFixed(1)}</dd>
            <dt>Declared search range</dt><dd>${L.declaredRange.lower.toLocaleString()}–${L.declaredRange.upper.toLocaleString()} variants</dd>
            ${sens ? `<dt>DSR sensitivity</dt><dd>observed ${pct(sens.observed.dsr, 1)} → ${pct(sens.lower.dsr, 1)}–${pct(sens.upper.dsr, 1)} with declared search</dd>` : '<dt>DSR sensitivity</dt><dd>no declarations</dd>'}
            <dt>Main corrections use</dt><dd>observed search only</dd></dl>
            <p class="note"><b>${esc(D.statement)}</b></p>`)}</div>` +
        `<div class="g g2">${ui.panel('Declare search done outside this tool', `<p class="small mute">Each declaration adds alternatives you tried elsewhere (other software, notebooks, earlier ideas). Declarations are stored per dataset in this browser, timestamped and logged. They are labelled <b>${esc(OFDiligence.DECLARED_LABEL)}</b></p>
            <div class="g g2"><label class="f"><span>Dimension</span><select id="dlKey">${OFDiligence.DOF_ITEMS.map(([k, l]) => `<option value="${k}">${esc(k === 'combinations' ? 'Extra variants / parameter combinations' : l)}</option>`).join('')}</select></label>
            <label class="f"><span>Additional alternatives tried</span><input type="number" id="dlExtra" min="1" step="1" value="1"></label></div>
            <label class="f"><span>Note (what was tried, where)</span><input type="text" id="dlNote" maxlength="300" placeholder="e.g. 12 lookbacks tested in a notebook in March"></label>
            <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn pri" id="dlAdd">Add declaration</button></div>
            <details class="more"${legacy ? ' open' : ''}><summary>Totals per decision (v4 form)</summary><p class="tiny mute">Total alternatives considered for each decision, including what this tool saw (1 = only what you see here). Converted to declarations without double counting what was observed.</p>
            <div class="g g4">${OFProtocol.DECISIONS.map(([k, l, help]) => `<label class="f" title="${esc(help)}"><span>${esc(l)}</span><input type="number" min="1" step="1" id="dc-${k}" value="${legacy && legacy[k] != null ? legacy[k] : ''}" placeholder="1"></label>`).join('')}
            <label class="f"><span>Extra variants tested elsewhere</span><input type="number" min="0" step="1" id="dc-extraVariants" value="${legacy && legacy.extraVariants != null ? legacy.extraVariants : ''}" placeholder="0"></label></div>
            <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" id="dcSave">Save totals</button>${legacy ? '<button class="btn" id="dcClear">Remove totals</button>' : ''}</div></details>`)}
          ${ui.panel('Declarations', L.declarations.length ? ui.table(['When', 'Dimension', { t: 'Extra', n: 1 }, 'Note', 'Status', ''], L.declarations.map(d => {
            const i = decl.indexOf(decl.find(x => x.at === d.at && x.key === d.key && x.note === d.note));
            return `<tr><td class="mono small">${esc(d.at ? d.at.replace('T', ' ').slice(0, 16) : 'v4 totals')}</td><td>${esc(d.key)}</td><td class="n">${d.extra != null ? d.extra : 'total ' + d.total}</td><td class="small">${esc(d.note || '')}</td><td class="tiny">${ui.pill('DECLARED')}<br>not verified</td><td>${i >= 0 ? `<button class="ex" data-dl="${i}">remove</button>` : ''}</td></tr>`; })) : ui.empty('Nothing declared. Unknown search is still possible.'))}</div>` +
        ui.panel('Observed search (experiments on this dataset)', `<label class="f" style="max-width:340px"><span>Filter</span><input type="search" id="lgFilter" value="${esc(ledgerFilter)}" placeholder="ID, family, metric…"></label>` +
          ui.table(['Experiment', 'When', 'Family', { t: 'Variants', n: 1 }, 'Metric', { t: 'Cost bps', n: 1 }, 'Rebalance', 'Validation'], rows.map(e => `<tr${R.record && e.id === R.record.id ? ' class="hl"' : ''}><td class="mono small">${esc(e.id)}</td><td class="mono small">${esc((e.at || '').replace('T', ' ').slice(0, 16))}</td><td>${esc(e.cfg.family || 'uploaded')}</td><td class="n">${(e.N || 0).toLocaleString()}</td><td>${esc(e.cfg.metric || 'sharpe')}</td><td class="n">${e.cfg.costBps ?? '—'}</td><td>${e.cfg.rebalance || 1}</td><td class="small">S${e.cfg.S ?? 14}${e.cfg.purge != null ? ` p${e.cfg.purge}` : ''}${e.cfg.embargo != null ? ` e${e.cfg.embargo}` : ''}</td></tr>`)) +
          `<p class="note">Experiments are de-duplicated by ID: re-running or re-importing one never inflates the observed search. <button class="btn sm" id="lgExport">Export search-ledger.json</button></p>`);
    },
    bind() {
      const R = st.R; if (!R) return;
      const dk = R.datasetKey;
      $('dlAdd') && $('dlAdd').addEventListener('click', () => {
        const extra = Math.max(1, Math.round(+$('dlExtra').value || 1)), key = $('dlKey').value, note = $('dlNote').value.trim();
        const d = { key, extra, note, at: OFReport.localISO(), source: 'user' };
        OL.declarations = { ...OL.declarations, [dk]: [...(OL.declarations[dk] || []), d] };
        OL.logEvent('declared', { datasetKey: dk, config: d }); OL.invalidate(); OL.toast('Declaration added (user-declared, not independently verified).');
      });
      document.querySelectorAll('#v-dof [data-dl]').forEach(b => b.addEventListener('click', () => {
        const list = [...(OL.declarations[dk] || [])]; const [gone] = list.splice(+b.dataset.dl, 1);
        OL.declarations = { ...OL.declarations, [dk]: list }; OL.logEvent('declared', { datasetKey: dk, config: { removed: gone } }); OL.invalidate();
      }));
      $('dcSave') && $('dcSave').addEventListener('click', () => {
        const d = {}; for (const [k] of OFProtocol.DECISIONS) { const v = $('dc-' + k).value; if (v !== '') d[k] = Math.max(1, Math.round(+v)); }
        const ev = $('dc-extraVariants').value; if (ev !== '') d.extraVariants = Math.max(0, Math.round(+ev));
        OL.declared = { ...OL.declared, [dk]: d };
        OL.logEvent('declared', { datasetKey: dk, config: d });
        OL.invalidate(); OL.toast('Search declaration saved.');
      });
      $('dcClear') && $('dcClear').addEventListener('click', () => { const x = { ...OL.declared }; delete x[dk]; OL.declared = x; OL.invalidate(); });
      $('lgFilter') && $('lgFilter').addEventListener('input', e => { ledgerFilter = e.target.value; const pos = e.target.selectionStart; OL.renderView('dof'); const f = $('lgFilter'); if (f) { f.focus(); f.setSelectionRange(pos, pos); } });
      $('lgExport') && $('lgExport').addEventListener('click', () => OL.save('search-ledger.json', JSON.stringify(OL.ctx().ledger.exportObj, null, 2), 'application/json'));
    },
  });

  // ================================================================== pre-registration
  OL.view('protocol', {
    title: 'Pre-registration', group: 'Integrity',
    badge: () => { const p = OL.ctx().protocolFull; return p ? { t: p.deviations.length ? p.deviations.length + ' dev.' : p.late ? 'late' : 'frozen', c: p.deviations.length ? 'bad' : p.late ? 'warn' : 'good' } : { t: 'none', c: '' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('15', 'Integrity', 'Pre-registration') + ui.needRun();
      const P = c.protocolFull, spec = OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid, R.dataset);
      const fmtv = v => v === undefined ? '—' : v === null ? 'n/a' : typeof v === 'object' ? JSON.stringify(v).replace(/[{}"]/g, '').replace(/,/g, ', ') : String(v);
      const statusPill = s => s === 'unchanged' || s === 'untouched' || s === 'opened once' ? ui.pill('pass', s.toUpperCase()) : s === 'late' || s === 'not frozen' ? ui.pill('warn', s.toUpperCase()) : ui.pill('fail', s.toUpperCase());
      return ui.head('15', 'Integrity', 'Pre-registration', 'Freeze the research protocol before searching: dataset, dates, family, ranges, metric, costs, rebalancing, universe, validation, lockbox and evaluation criteria. The frozen protocol gets an ID and a SHA-256 hash; later research is compared against it and every deviation is highlighted.') +
        ui.guide({ look: P ? `Protocol ${esc(P.id)}, frozen ${esc(P.frozenAt)}, compared with the current research.` : 'The protocol the current research would freeze.', why: 'Pre-registration is the only defence against choices made after seeing results.',
          conclude: !P ? 'No protocol frozen for this dataset: nothing constrains which analyses were run before this one.' : P.deviations.length ? `<b class="bad">${P.deviations.length} deviation(s)</b> from the frozen protocol.` : P.late ? 'No deviations, but the protocol was frozen after research on this dataset had begun.' : 'The research matches its protocol.',
          assume: 'The researcher freezes honestly before searching; the hash proves the protocol was not edited later.', invalidate: 'Freezing after peeking; research done outside this browser.' }) +
        (P ? ui.panel(`Protocol ${esc(P.id)}`, `<dl class="kv"><dt>Protocol ID</dt><dd>${esc(P.id)}</dd><dt>SHA-256</dt><dd>${esc(P.hash)}</dd><dt>Frozen at</dt><dd>${esc(P.frozenAt)}</dd><dt>Timing</dt><dd>${P.late ? 'after research on this dataset had begun' : 'before the first search'}</dd></dl>` +
          ui.table(['Item', 'Status', 'Frozen', 'Actual'], P.comparison.rows.map(r => `<tr${r.status === 'changed' || r.status === 'reused' ? ' class="hl"' : ''}><td>${esc(r.label)}</td><td>${statusPill(r.status)}</td><td class="small mono">${esc(fmtv(r.protocol))}</td><td class="small mono">${esc(fmtv(r.actual))}</td></tr>`)), '<button class="btn sm" id="prNew">Freeze a new protocol</button>') : '') +
        `<div id="prForm"${P ? ' hidden' : ''}>${ui.panel('Freeze research protocol', ui.table(['Item', 'Value to freeze'], Object.entries(spec).map(([k, v]) => `<tr><td>${esc({ dataset: 'Dataset hash', source: 'Data source', period: 'Sample periods', dateRange: 'Date range', universe: 'Universe', family: 'Strategy family', parameterRanges: 'Parameter ranges', selectionMetric: 'Selection metric', costBps: 'Transaction costs (bps)', positions: 'Positions', portfolio: 'Portfolio construction', rebalance: 'Rebalance frequency', validation: 'Validation method', lockbox: 'Lockbox period', evaluation: 'Evaluation rule' }[k] || k)}</td><td class="small mono">${esc(fmtv(v))}</td></tr>`)) +
          `<div class="g g2" style="margin-top:10px"><label class="f"><span>Hypothesis (what edge do you expect, and why?)</span><textarea id="prHyp" placeholder="e.g. Medium-term trend persists in this market because …"></textarea></label><label class="f"><span>Evaluation criteria (what result will you accept?)</span><textarea id="prCrit" placeholder="e.g. Accept only if DSR ≥ 95% at the conservative N, PBO < 40% and the lockbox Sharpe > 0.5."></textarea></label></div>
          <div style="margin-top:10px"><button class="btn pri" id="prFreeze">Freeze research protocol</button> <span class="note">${R.history.configsOnDataset > 1 ? `${R.history.configsOnDataset - 1} earlier search(es) on this dataset are recorded: a protocol frozen now will be marked late.` : 'No earlier searches on this dataset are recorded.'}</span></div>`)}</div>`;
    },
    bind() {
      const R = st.R; if (!R) return;
      $('prNew') && $('prNew').addEventListener('click', () => { $('prForm').hidden = false; $('prForm').scrollIntoView({ behavior: 'smooth' }); });
      $('prFreeze') && $('prFreeze').addEventListener('click', () => {
        const spec = OFProtocol.protocolSpec(R.engineCfg || R.cfg, R.dataset.hash, R.grid, R.dataset);
        const prior = OL.ledger.experiments.filter(e => e.datasetKey === R.datasetKey && e.id !== R.record.id).length + (R.record.runs > 1 ? 1 : 0);
        const p = OFProtocol.freezeProtocol(spec, $('prHyp').value, OFReport.localISO(), $('prCrit').value);
        p.datasetKey = R.datasetKey; p.priorExperiments = prior;
        OL.protocols = [...OL.protocols, p];
        OL.logEvent('protocol', { datasetKey: R.datasetKey, hash: p.hash, label: p.id, config: { late: prior > 0 } });
        OL.invalidate(); OL.toast(`Protocol ${p.id} frozen.`);
      });
    },
  });

  // ================================================================== provenance
  OL.view('provenance', {
    title: 'Data provenance', group: 'Integrity',
    badge: () => ({ t: st.R.dataset.kind === 'synthetic' ? 'sim' : 'csv' }),
    render(c) {
      const R = st.R; if (!R) return ui.head('16', 'Integrity', 'Data provenance') + ui.needRun();
      const P = c.provenance, rep = R.report;
      return ui.head('16', 'Integrity', 'Data provenance', 'Where the data came from, what was done to it and whether someone else could reproduce exactly the same dataset.') +
        ui.guide({ look: 'The identity, shape, validation results and transformations of the dataset behind this experiment.', why: 'An unreproducible dataset makes every statistic unverifiable.',
          conclude: `<b>Can another researcher reproduce this exact dataset?</b> ${esc(P.reproducible)}`, assume: 'The SHA-256 hash identifies the data; the software and methodology versions identify the procedure.', invalidate: 'A vendor revising history, survivorship in the universe, or an undocumented cleaning step before upload.' }) +
        `<div class="g g2">${ui.panel('Dataset record', `<dl class="kv">${P.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`)}
          ${ui.panel('Transformations and validation', `<ol class="list">${P.transformations.map(t => `<li>${esc(t)}</li>`).join('')}</ol>
            <h4 style="margin:12px 0 6px">Validation</h4>${rep.errors.length + rep.warnings.length ? `<ul class="list">${rep.errors.map(e => `<li class="bad">${esc(e.msg)}</li>`).join('')}${rep.warnings.map(w => `<li class="warn">${esc(w.msg)}</li>`).join('')}</ul>` : '<p class="good">No errors or warnings: no duplicate, missing, non-monotonic, future, non-positive or impossible values.</p>'}
            ${rep.info && rep.info.length ? `<p class="note">${rep.info.map(i => esc(i.msg)).join(' ')}</p>` : ''}`)}</div>`;
    },
  });

  // ================================================================== auditor
  OL.view('audit', {
    title: 'Auditor', group: 'Integrity',
    badge: () => { const a = OL.ctx().audit; return { t: a.verdict, c: a.verdict === 'PASS' ? 'good' : a.verdict === 'FAIL' ? 'bad' : 'warn' }; },
    render(c) {
      const R = st.R; if (!R) return ui.head('17', 'Integrity', 'Auditor') + ui.needRun();
      const A = c.audit, rc = OL.recordCheck;
      return ui.head('17', 'Integrity', 'Auditor', 'A separate, process-only view for whoever has to sign off on the research. It does not ask whether the strategy is good; it asks whether the evidence was produced in a way that can be trusted.') +
        ui.guide({ look: 'Nine process checks, each with its status and the reason.', why: 'A strong result from a leaky or undisclosed process is not evidence.',
          conclude: `<b>${A.verdict}</b>: ${esc(A.why)}`, assume: 'Checks see this browser\'s ledger and the recomputed experiment.', invalidate: 'Work done elsewhere, cleared storage, or an edited record (detected by the integrity hash).' }) +
        `<div class="g g64">${ui.panel('Audit checklist', `<div class="tw"><table class="t"><tbody>${A.rows.map(x => `<tr><th style="white-space:nowrap">${esc(x.label.toUpperCase())}</th><td>${ui.pill(x.status)}</td><td class="small">${esc(x.why)}</td></tr>`).join('')}</tbody></table></div>
            <p style="margin-top:12px;font:600 20px var(--mono)">FINAL: <span class="${A.verdict === 'PASS' ? 'good' : A.verdict === 'FAIL' ? 'bad' : 'warn'}">${A.verdict}</span></p>`)}
          ${ui.panel('Verify', `<p class="small">Re-run this exact configuration and compare the result digest.</p><button class="btn pri" id="auRepro">Verify reproducibility</button>
            <p class="note mono" id="auReproOut">${c.reproduced === true ? '✓ reproduced in this session' : c.reproduced === false ? '✗ digest mismatch' : 'not yet verified'} · digest ${esc(R.record.digest.slice(0, 16))}…</p>
            <hr style="border:0;border-top:1px solid var(--rule);margin:14px 0">
            <p class="small">Check an exported record (JSON or HTML report) against its integrity hash.</p>
            <input type="file" id="auFile" accept=".json,.html,application/json,text/html" aria-label="Exported record to verify">
            ${rc ? `<p class="note mono ${rc.ok ? 'good' : 'bad'}">${rc.ok ? '✓' : '✗'} ${esc(rc.msg)}</p>` : ''}`)}</div>`;
    },
    bind() {
      const R = st.R; if (!R) return;
      $('auRepro') && $('auRepro').addEventListener('click', async () => {
        const c = { ...R.engineCfg, csv: R.engineCfg.source === 'synthetic' ? undefined : OL.data.csvText, history: R.history, openLockbox: !R.lockbox.sealed };
        OL.runner.start(['analyze'], 'REPRODUCTION RUNNING'); OL.runner.enterGroup('analyze');
        try {
          const res = await OL.runTask('analyze', c, (s, f, d) => { OL.status('RUNNING', 'reproducing: ' + s); OL.hair(f); OL.runner.progress(s, f, d); });
          OL.runner.finishGroup('analyze'); OL.runner.end('COMPLETED');
          const dg = OFReport.resultDigest(res), ok = dg === R.record.digest;
          OL.verified[R.record.id] = ok;
          OL.logEvent('reproduced', { experimentId: R.record.id, datasetKey: R.datasetKey, hash: dg, result: { match: ok } });
          OL.status('COMPLETED', ok ? 'reproduced exactly' : 'digest mismatch'); OL.invalidate();
        } catch (err) { if (!err.cancelled) { OL.status('FAILED', err.message); OL.runner.end('FAILED'); } }
        document.body.dataset.runs = String((+document.body.dataset.runs || 0) + 1);
      });
      $('auFile') && $('auFile').addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          let rec = null, msg;
          try {
            const t = String(rd.result);
            if (/^\s*</.test(t)) { const doc = new DOMParser().parseFromString(t, 'text/html'); const s = doc.getElementById('experiment'); rec = s ? JSON.parse(s.textContent) : null; }
            else rec = JSON.parse(t);
          } catch (err) { rec = null; }
          if (!rec || !rec.integrity) { OL.recordCheck = { ok: false, msg: 'No Overfit Lab record found in that file.' }; }
          else { const ok = OFProtocol.recordIntegrity(rec); msg = ok ? `Record ${rec.id} matches its integrity hash ${rec.integrity.slice(0, 16)}…` : `Record ${rec.id} does NOT match its integrity hash: it was altered after export.`; OL.recordCheck = { ok, msg, id: rec.id }; }
          OL.invalidate();
        };
        rd.readAsText(f);
      });
    },
  });

  // ================================================================== setup
  function sampleCSV() {
    const u = OFEngine.simulateUniverse({ days: 3300, seed: 77, vol: 0.18, drift: 0.03, trend: 0.08, regimeDays: 160, assets: 3, corr: 0.35 });
    const lines = ['date,Index A,Index B,Index C']; const P = [100, 100, 100]; let d = Date.UTC(2011, 0, 3);
    for (let t = 0; t < 3300; t++) { const wd = new Date(d).getUTCDay(); if (wd === 6) d += 2 * 864e5; else if (wd === 0) d += 864e5; for (let a = 0; a < 3; a++) P[a] *= Math.exp(u.logRets[a][t]); lines.push(new Date(d).toISOString().slice(0, 10) + ',' + P.map(v => v.toFixed(4)).join(',')); d += 864e5; }
    return lines.join('\n');
  }
  const RANGES = [
    ['gridN', 'Grid size per parameter', 3, 20, 1, v => v], ['costBps', 'Cost per unit turnover (bps)', 0, 50, 0.5, v => (+v).toFixed(1)], ['rebalance', 'Rebalance every (periods)', 1, 21, 1, v => v],
    ['trend', 'Hidden trend (edge) %/yr', 0, 60, 1, v => v + '%'], ['edgeFraction', 'Edge present in first share of time', 0.1, 1, 0.05, v => pct(+v)], ['years', 'In-sample years', 2, 30, 1, v => v],
    ['oosYears', 'Out-of-sample years', 0, 5, 0.5, v => v], ['lockYears', 'Lockbox years', 0, 5, 0.5, v => v], ['vol', 'Volatility %/yr', 5, 60, 1, v => v + '%'],
    ['regimeDays', 'Mean regime length (days)', 20, 500, 10, v => v], ['assets', 'Assets', 1, 10, 1, v => v], ['assetCorr', 'Asset correlation', 0, 0.9, 0.05, v => (+v).toFixed(2)],
    ['oosFrac', 'Out-of-sample share (CSV)', 0, 0.4, 0.01, v => pct(+v)], ['lockFrac', 'Lockbox share (CSV)', 0, 0.4, 0.01, v => pct(+v)],
  ];
  const SYN_ONLY = ['trend', 'edgeFraction', 'years', 'oosYears', 'lockYears', 'vol', 'regimeDays', 'assets', 'assetCorr'], CSV_ONLY = ['oosFrac', 'lockFrac'];
  OL.view('setup', {
    title: 'Setup', group: 'Lab', research: true,
    render() {
      const c = OL.cfg, rep = st.dataReport;
      const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${String(v) === String(k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const rng = ([k, l, a, b, s, f]) => `<label class="f" data-k="${k}"${(c.source === 'synthetic' ? CSV_ONLY : SYN_ONLY).includes(k) ? ' hidden' : ''}><span>${esc(l)} <output id="${k}o">${f(c[k])}</output></span><input type="range" id="${k}" min="${a}" max="${b}" step="${s}" value="${c[k]}"></label>`;
      return ui.head('19', 'Lab', 'Research setup', 'Choose the data and the search. Simulated markets have a known truth (a hidden trend you control), so you can see whether the tool finds a real edge and rejects a fake one. Or upload your own prices or strategy returns.') +
        ui.panel('Presets', `<div class="presets">${OL.PRESETS.map((p, i) => `<button data-p="${i}">${esc(p.name)}<small>${esc(p.note)}</small></button>`).join('')}</div>`) +
        `<div class="g g2">${ui.panel('Data', `<div class="seg" id="srcSeg" role="group" aria-label="Data source" style="margin-bottom:10px">${[['synthetic', 'Simulated market'], ['prices', 'Upload prices'], ['variants', 'Upload strategy returns']].map(([k, l]) => `<button data-src="${k}" aria-pressed="${c.source === k}">${l}</button>`).join('')}</div>
            ${c.source === 'synthetic' ? `<label class="f"><span>Seed</span><span style="display:flex;gap:6px"><input type="number" id="seed" value="${c.seed}" min="1"><button class="btn sm" id="dice" aria-label="Random seed">⚄</button></span></label>` : `
            <div class="drop" id="drop">Drop a CSV here, <label style="color:var(--accent);cursor:pointer;text-decoration:underline">choose a file<input type="file" id="file" accept=".csv,text/csv" hidden></label>, paste below, or <button class="btn sm" id="sample">use a sample</button>.<br><span class="tiny">${c.source === 'prices' ? 'First column dates, one price column per asset.' : 'First column dates (optional), one return column per strategy variant.'}</span></div>
            ${OL.data.fileName ? `<p class="note">Loaded <b>${esc(OL.data.fileName)}</b> at ${esc(OL.data.loadedAt)}.</p>` : ''}
            <textarea id="paste" aria-label="CSV data" placeholder="date,asset_1,asset_2…">${esc(OL.data.csvText.slice(0, 200000))}</textarea>
            <label class="f"><span>Periods per year (0 = infer from dates)</span><input type="number" id="ppy" value="${c.ppy}" min="0" max="10000"></label>
            ${c.source === 'prices' ? `<details class="more" id="sigBox"${OL.data.signalsText ? ' open' : ''}><summary>External signals (fundamental or other factor data)</summary>
              <p class="tiny mute">Fundamental strategies require external fundamental data. Overfit Lab never generates or imputes fundamentals. Paste a wide CSV: first column dates, one column per asset with the same names as the price file (e.g. earnings yield). Each close uses the latest signal dated on or before it, shifted by the publication lag; dates before the first signal stay empty.</p>
              <textarea id="sigPaste" aria-label="Signal CSV" placeholder="date,asset_1,asset_2…">${esc((OL.data.signalsText || '').slice(0, 200000))}</textarea>
              <label class="f"><span>Publication lag (periods)</span><input type="number" id="signalLag" value="${c.signalLag ?? 1}" min="0" max="250"></label></details>` : ''}`}
            ${rep && (rep.errors.length || rep.warnings.length) ? `<div class="callout ${rep.errors.length ? 'bad' : ''}" style="margin-top:10px"><b>Data validation</b><ul class="list">${rep.errors.map(e => `<li class="bad">${esc(e.msg)}</li>`).join('')}${rep.warnings.map(w => `<li>${esc(w.msg)}</li>`).join('')}</ul></div>` : ''}`)}
          ${ui.panel('Search', `<div class="g g2">
            <label class="f"><span>Strategy family</span>${sel('family', [['macross', 'Moving-average crossover (trend)'], ['tsmom', 'Time-series momentum'], ['meanrev', 'Bollinger mean reversion'], ['breakout', 'Donchian breakout'], ['voltiming', 'Volatility timing'], ['volscale', 'Volatility-scaled momentum'], ['xsmom', 'Cross-sectional momentum / relative strength (3+ assets)'], ['factor', 'External signal / fundamental factor (needs signal CSV)'], ['all', 'All available families (pooled search)']], c.family)}</label>
            <label class="f"><span>Selection metric</span>${sel('metric', [['sharpe', 'Sharpe'], ['sortino', 'Sortino'], ['calmar', 'Calmar'], ['cagr', 'CAGR']], c.metric)}</label>
            <label class="f"><span>Positions</span>${sel('longShort', [['true', 'Long / short'], ['false', 'Long / flat']], c.longShort)}</label>
            <label class="f"><span>Weighting (multi-asset)</span>${sel('weighting', [['equal', 'Equal'], ['invvol', 'Inverse volatility']], c.weighting)}</label>
            <label class="f"><span>CSCV blocks S</span>${sel('S', [[8, '8'], [10, '10'], [12, '12'], [14, '14'], [16, '16']], c.S)}</label></div>
            <div class="g g2" style="margin-top:8px">${RANGES.map(rng).join('')}</div>`)}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn pri" data-act="run">Run research</button><button class="btn" data-act="full">Run full due diligence</button><span class="note">Bootstrap B = ${OL.settings.B} (change in Settings). Each run is recorded in the ledger and counts as a configuration on its dataset.</span></div>`;
    },
    bind(sec) {
      const save = () => OL.store.set('overfitlab.cfg.v4', OL.cfg);
      const set = (k, v) => { OL.cfg = { ...OL.cfg, [k]: v }; save(); };
      sec.querySelectorAll('.presets button').forEach(b => b.addEventListener('click', () => { const p = OL.PRESETS[+b.dataset.p]; OL.cfg = { ...OL.DEFAULTS, ...p.cfg }; save(); OL.renderView('setup'); OL.runResearch(); OL.go('dashboard'); }));
      sec.querySelectorAll('#srcSeg button').forEach(b => b.addEventListener('click', () => { set('source', b.dataset.src); OL.renderView('setup'); }));
      for (const [k, , , , , f] of RANGES) { const e = $(k); if (e) e.addEventListener('input', () => { set(k, +e.value); $(k + 'o').textContent = f(e.value); }); }
      for (const k of ['family', 'metric', 'weighting']) { const e = $(k); e && e.addEventListener('change', () => set(k, e.value)); }
      $('longShort') && $('longShort').addEventListener('change', () => set('longShort', $('longShort').value === 'true'));
      $('S') && $('S').addEventListener('change', () => set('S', +$('S').value));
      $('seed') && $('seed').addEventListener('input', () => { const v = parseInt($('seed').value, 10); if (v > 0) set('seed', v); });
      $('dice') && $('dice').addEventListener('click', () => { set('seed', 1 + Math.floor(Math.random() * 99999)); $('seed').value = OL.cfg.seed; });
      $('ppy') && $('ppy').addEventListener('change', () => set('ppy', +$('ppy').value || 0));
      $('sigPaste') && $('sigPaste').addEventListener('input', () => { OL.data.signalsText = $('sigPaste').value; });
      $('signalLag') && $('signalLag').addEventListener('change', () => set('signalLag', Math.max(0, +$('signalLag').value || 0)));
      const load = (text, name) => { OL.data.csvText = text; OL.data.fileName = name; OL.data.loadedAt = OFReport.localISO(); if ($('paste')) $('paste').value = text.slice(0, 200000); };
      $('paste') && $('paste').addEventListener('input', () => { OL.data.csvText = $('paste').value; OL.data.fileName = 'pasted CSV'; OL.data.loadedAt = OFReport.localISO(); });
      $('sample') && $('sample').addEventListener('click', () => { load(sampleCSV(), 'sample-prices.csv (simulated)'); if (OL.cfg.source === 'variants') set('source', 'prices'); OL.renderView('setup'); });
      const file = $('file'); file && file.addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { load(String(r.result), f.name); OL.renderView('setup'); }; r.readAsText(f); });
      const drop = $('drop');
      if (drop) {
        drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('over'));
        drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { load(String(r.result), f.name); OL.renderView('setup'); }; r.readAsText(f); });
      }
    },
  });

  // ================================================================== fool yourself
  const FD = { N: 100, years: 10, rho: 0.3, edge: 0, noise: 15, assets: 1, reopt: 0, metric: 'sharpe', costBps: 0, edgeFrac: 0.1 };
  let fp = { ...FD, ...OL.store.get('overfitlab.fool.v4', {}) }, fres = null, fTimer = null, fBusy = false;
  const FR = [['N', 'Variants tried', 2, 1000, 1, v => v], ['years', 'Years of data', 1, 30, 1, v => v], ['rho', 'Variant correlation', 0, 0.95, 0.05, v => (+v).toFixed(2)], ['edge', 'True edge (excess return %/yr)', 0, 15, 0.5, v => v + '%'],
    ['noise', 'Noise (volatility %/yr)', 5, 40, 1, v => v + '%'], ['edgeFrac', 'Share of variants with the edge', 0, 1, 0.05, v => pct(+v)], ['assets', 'Assets per variant', 1, 10, 1, v => v], ['reopt', 'Re-optimisations', 0, 10, 1, v => v], ['costBps', 'Transaction costs (bps)', 0, 30, 1, v => v]];
  async function runFool() {
    if (fBusy) return; fBusy = true;
    const p = { N: fp.N, years: fp.years, oosYears: 2, rho: fp.rho, structure: 'factor', edge: fp.edge / 100, noise: fp.noise / 100, edgeFrac: fp.edge > 0 ? fp.edgeFrac : 0, assets: fp.assets, assetCorr: 0.3, reopt: fp.reopt, metric: fp.metric, costBps: fp.costBps, turnover: 12, seed: 11, reps: fp.metric === 'sharpe' ? 400 : 24 };
    try { fres = await OL.runTask('fool', p, () => {}); if (st.view === 'fool') { const sec = $('v-fool'); updateFool(); void sec; } } catch (err) { /* cancelled by a newer slider move */ }
    fBusy = false;
  }
  function updateFool() {
    if (!fres || !$('foolOut')) return;
    const L = fres.last, noEdge = !(fp.edge > 0 && fp.edgeFrac > 0);
    $('foolOut').innerHTML = [['Expected winner Sharpe', f2(L.apparent), `true Sharpe of the winner on average ${f2(L.truth)}`], ['False-positive probability', pct(noEdge ? L.naive : L.falseShare, 1), noEdge ? 'no variant has an edge: every naive pass is false' : 'share of naive discoveries that are false'],
      ['Pass naive significance', pct(L.naive, 1), 'PSR ≥ 95% as if one test'], ['Pass corrected significance', pct(L.dsr, 1), 'DSR ≥ 95% with N = variants'], ['Out-of-sample Sharpe of the winner', f2(L.oos), 'realised on 2 unseen years'], ['PBO (two-sample)', L.pbo === null ? '—' : pct(L.pbo, 1), 'share of winners below the median out of sample']]
      .map(([a, b, d]) => `<div class="meter" style="cursor:default"><div class="mt"><span class="ml">${a}</span><span class="mv">${b}</span></div><div class="mw">${d}</div></div>`).join('');
    OL.redraw();
  }
  OL.view('fool', {
    title: 'Fool yourself', group: 'Lab', research: true, always: false,
    render() {
      return ui.head('20', 'Lab', 'How easy is it to fool yourself?', 'A Monte Carlo of researchers under a stylised model. Move the sliders: the charts update as soon as the simulation finishes in the background worker.') +
        ui.guide({ look: 'What the best of N variants looks like, and how often each test is fooled, as you change the search.', why: 'Intuition badly underestimates how good the best of many noisy variants looks.',
          conclude: 'With no edge, the naive test is fooled more and more often as N grows; the corrected test stays near its nominal rate.', assume: 'Variant returns are standardised with a one-factor correlation; costs scale with turnover; Sortino and Calmar use simulated paths.', invalidate: 'Real searches are structured (neighbouring parameters), not equicorrelated.' }) +
        `<div class="g g46">${ui.panel('Research design', `<div class="g g2">${FR.map(([k, l, a, b, s, f]) => `<label class="f"><span>${l} <output id="f-${k}o">${f(fp[k])}</output></span><input type="range" id="f-${k}" min="${a}" max="${b}" step="${s}" value="${fp[k]}"></label>`).join('')}
            <label class="f"><span>Selection metric</span><select id="f-metric">${[['sharpe', 'Sharpe'], ['return', 'Return'], ['sortino', 'Sortino (paths)'], ['calmar', 'Calmar (paths)']].map(([k, l]) => `<option value="${k}"${fp.metric === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`)}
          ${ui.panel('Outcome', `<div class="meters two" id="foolOut"></div>`)}</div>
        <div class="g g2">${ui.panel('Winner Sharpe as the search grows', ui.chart('fA', 'Apparent, true and out-of-sample Sharpe of the winner against the number of variants'), ui.exp('fA'))}${ui.panel('How often each test is fooled', ui.chart('fB', 'Naive and corrected pass rates against the number of variants'), ui.exp('fB'))}</div>`;
    },
    bind() {
      for (const [k, , , , , f] of FR) { const e = $('f-' + k); e.addEventListener('input', () => { fp[k] = +e.value; $('f-' + k + 'o').textContent = f(e.value); OL.store.set('overfitlab.fool.v4', fp); clearTimeout(fTimer); fTimer = setTimeout(runFool, 220); }); }
      $('f-metric').addEventListener('change', () => { fp.metric = $('f-metric').value; OL.store.set('overfitlab.fool.v4', fp); runFool(); });
      if (fres) updateFool(); else runFool();
    },
    draw() {
      if (!fres || !$('fA')) return; const T = C.theme, cv = fres.curve, x = cv.map(z => Math.log10(z.n));
      C.line($('fA'), { x, series: [{ name: 'apparent (in sample)', y: cv.map(z => z.apparent), color: T.hot, width: 2 }, { name: 'true', y: cv.map(z => z.truth), color: T.good, width: 2 }, { name: 'out of sample', y: cv.map(z => z.oos), color: T.cool, width: 2, dash: true }], hlines: [{ y: 0, color: T.mute }], xf: v => 'N ' + Math.round(Math.pow(10, v)), yf: v => v.toFixed(2) });
      C.line($('fB'), { x, series: [{ name: 'naive pass', y: cv.map(z => z.naive), color: T.bad, width: 2 }, { name: 'corrected pass (DSR)', y: cv.map(z => z.dsr), color: T.good, width: 2 }, { name: 'false share of naive passes', y: cv.map(z => z.falseShare), color: T.warn, dash: true }], hlines: [{ y: 0.05, color: T.mute, dash: true, label: '5%' }], xf: v => 'N ' + Math.round(Math.pow(10, v)), yf: v => (v * 100).toFixed(0) + '%', yMin: 0, yMax: 1 });
    },
  });

  // ================================================================== experiments
  OL.view('experiments', {
    title: 'Experiments', group: 'Lab',
    badge: () => ({ t: String(OL.ledger.experiments.length) }),
    render() {
      const L = OL.ledger.experiments;
      return ui.head('21', 'Lab', 'Experiment ledger', 'Every experiment run in this browser, with its configuration, verdict and scores. Re-running one reproduces it exactly; the digest proves it.') +
        `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="exExport">Export ledger</button><label class="btn">Import ledger<input type="file" id="exImport" accept=".json,application/json" hidden></label></div>` +
        (L.length ? ui.panel(`${L.length} experiments`, ui.table(['ID', 'When', 'Data', 'Family', { t: 'Variants', n: 1 }, 'Metric', 'Winner', 'Verdict', { t: 'Skill', n: 1 }, { t: 'Robust', n: 1 }, { t: 'OOS', n: 1 }, { t: 'Runs', n: 1 }, ''], L.map(e => `<tr${st.R && st.R.record && e.id === st.R.record.id ? ' class="hl"' : ''}><td class="mono small">${esc(e.id)}</td><td class="mono small">${esc((e.created || '').replace('T', ' ').slice(0, 16))}</td><td class="small">${esc(e.dataset?.description || '')}</td><td class="small">${esc(e.searchSpace?.family || '')}</td><td class="n">${(e.searchSpace?.variants || 0).toLocaleString()}</td><td>${esc(e.selectionMetric || '')}</td><td class="small">${esc(e.winner?.label || '')}</td><td class="small">${esc(e.verdict?.label || '')}</td><td class="n">${e.scores?.skill ?? '—'}</td><td class="n">${e.scores?.robustness ?? '—'}</td><td class="n">${e.scores?.oos ?? '—'}</td><td class="n">${e.runs || 1}${e.reproduced ? ' ✓' : ''}</td><td style="white-space:nowrap"><button class="ex" data-rep="${esc(e.id)}"${e.dataset?.kind === 'synthetic' ? '' : ' disabled title="Needs the original file"'}>re-run</button> <button class="ex" data-del="${esc(e.id)}">delete</button></td></tr>`)), '<span class="tiny mute">stored in this browser</span>') : ui.empty('No experiments recorded yet.'));
    },
    bind(sec) {
      $('exExport').addEventListener('click', () => OL.save('overfit-lab-ledger.json', JSON.stringify({ ...OL.ledger, protocols: OL.protocols, declared: OL.declared, events: OL.events }, null, 2), 'application/json'));
      $('exImport').addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return; const r = new FileReader();
        r.onload = () => { try { const j = JSON.parse(String(r.result)); if (!Array.isArray(j.experiments)) throw new Error('not a ledger');
          const have = new Set(OL.ledger.experiments.map(x => x.id)); const add = j.experiments.filter(x => !have.has(x.id));
          OL.ledger.experiments.push(...add); OL.ledger.lockboxEvents.push(...(j.lockboxEvents || [])); OL.saveLedger();
          if (Array.isArray(j.protocols)) OL.protocols = [...OL.protocols, ...j.protocols.filter(p => !OL.protocols.some(q => q.hash === p.hash))];
          if (j.declared) OL.declared = { ...j.declared, ...OL.declared };
          if (Array.isArray(j.events)) OL.events = [...OL.events, ...j.events];
          OL.invalidate(); OL.toast(`Imported ${add.length} experiment(s).`); } catch (err) { OL.toast('That file is not an Overfit Lab ledger.'); } };
        r.readAsText(f);
      });
      sec.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => OL.confirmBox('DELETE EXPERIMENT', `<p>Remove ${esc(b.dataset.del)} from the ledger? The disclosure score counts configurations from the ledger, so deleting entries makes the record less complete.</p>`, 'Delete', () => { OL.ledger.experiments = OL.ledger.experiments.filter(x => x.id !== b.dataset.del); OL.saveLedger(); OL.invalidate(); })));
      sec.querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => {
        const e = OL.ledger.experiments.find(x => x.id === b.dataset.rep); if (!e) return; const k = e.config;
        OL.cfg = { ...OL.DEFAULTS, source: 'synthetic', family: k.family, gridN: k.gridN, costBps: k.costBps, longShort: k.longShort, metric: k.metric, seed: k.seed, years: k.years, oosYears: k.oosYears, lockYears: k.lockYears,
          vol: Math.round(k.vol * 100), trend: Math.round(k.trend * 100), regimeDays: k.regimeDays, assets: k.assets || 1, assetCorr: k.assetCorr ?? 0.3, weighting: k.weighting || 'equal', S: k.S, rebalance: k.rebalance || 1, edgeFraction: k.edgeFraction ?? 1, costModel: k.costModel || null };
        if (k.B) OL.settings.B = k.B;
        OL.runResearch(); OL.go('dashboard');
      }));
    },
  });

  // ================================================================== report
  OL.view('report', {
    title: 'Report & export', group: 'Lab',
    render() {
      const R = st.R; if (!R) return ui.head('22', 'Lab', 'Research report') + ui.needRun();
      return ui.head('22', 'Lab', 'Research report', 'A self-contained audit document: every section, the verdict rules applied, embedded SVG charts and the machine-readable experiment record with its integrity hash.') +
        `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" data-act="export-html">Export HTML report</button><button class="btn" data-act="export-json">Export JSON record</button><button class="btn" data-act="export-csv">Export variants CSV</button><button class="btn" onclick="window.print()">Print</button></div>` +
        `<div class="report-frame"><style>${OFReport.REPORT_CSS}</style>${OFReport.reportBody(R, OL.reportExtra())}</div>`;
    },
  });

  // ================================================================== methodology
  OL.view('method', {
    title: 'Methodology', group: 'Lab',
    render() {
      const M = window.OFContent;
      const cal = M.calibration;
      return ui.head('23', 'Lab', 'Methodology', 'Every method, what it assumes and how it can mislead; the verdict and score rules; and the measured calibration of the whole pipeline, including where it performs poorly.') +
        `<div class="g g2 method">${M.methods.map(m => ui.panel(esc(m.name), `<dl class="kv"><dt>What</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.what)}</dd><dt>Why</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.why)}</dd><dt>Assumes</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.assume)}</dd><dt>Can go wrong</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.wrong)}</dd><dt>Read it</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.read)}</dd><dt>Reference</dt><dd style="font-family:var(--sans);font-size:13.5px">${esc(m.ref)}</dd></dl>${m.math ? `<details class="more"><summary>mathematics</summary><p class="small">${esc(m.math)}</p></details>` : ''}`)).join('')}</div>` +
        `<div class="g g2">${ui.panel('Verdict rules', ui.table(['Rule', 'Definition'], M.verdictRules(OFVerdict.THRESHOLDS).map(([a, b]) => `<tr><th>${esc(a)}</th><td class="small">${esc(b)}</td></tr>`)))}
          ${ui.panel('Credibility score rules', ui.table(['Score', 'Rule'], OFDiligence.SCORES.map(([k, l, r]) => `<tr><th>${esc(l)}</th><td class="small">${esc(r)}</td></tr>`)))}</div>` +
        ui.panel('Other rules', ui.table(['Item', 'Rule'], M.otherRules().map(([a, b]) => `<tr><th>${esc(a)}</th><td class="small">${esc(b)}</td></tr>`))) +
        ui.panel('Calibration', `<p class="small">${esc(cal.caption)}</p>` + ui.table(cal.head.map(h => h.n ? { t: esc(h.t), n: 1 } : esc(h.t)), cal.rows.map(r => '<tr>' + r.map((c, i) => i ? `<td class="n">${esc(c)}</td>` : `<th style="font-weight:500">${esc(c)}</th>`).join('') + '</tr>')) + `<p class="note">${esc(cal.note)}</p>`) +
        ui.panel('References', `<ol class="list small">${M.refs.map(r => `<li>${esc(r)}</li>`).join('')}</ol>`);
    },
  });
})();
