/*
 * diligence.js — research-process layer of Overfit Lab v4.
 *
 * Pure, rule-based functions (no state, no randomness) that turn an analysis
 * result plus the researcher's recorded context into:
 *   - six credibility scores, each 0–100 with its rule and components, and an
 *     explanation of why a score changed between two experiments;
 *   - the research degrees-of-freedom inventory (OBSERVED / DECLARED / UNKNOWN)
 *     and a complexity index reported as a range;
 *   - a data-provenance record;
 *   - "What would convince me?": concrete, computed requirements derived from
 *     the actual weaknesses;
 *   - the research-credibility map coordinates;
 *   - the auditor checklist (nine process checks, PASS / CONDITIONAL / FAIL).
 *
 * Nothing here is a statistical test. Scores are documented indices, not
 * probabilities. Depends on stats.js (for psr / minTRL / sha256).
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./stats.js') : root.OFStats;
  const api = factory(S);
  if (node) module.exports = api;
  else root.OFDiligence = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pct = v => (v * 100).toFixed(1) + '%';
  const f2 = v => Number.isFinite(v) ? v.toFixed(2) : '—';
  const logScore = pv => Math.round(100 * clamp(-Math.log10(Math.max(pv, 1e-12)) / 3, 0, 1));
  const median = a => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

  // ------------------------------------------------------------ scores ----

  const SCORES = [
    ['skill', 'Evidence of skill', 'Log-evidence scale 100 × min(1, −log₁₀ p / 3) applied to p = median of { 1 − DSR (central N), Reality Check p, SPA p, step-down bootstrap p }. 43 ≈ 5% significance, 67 ≈ 1%, 100 ≈ 0.1%. Not a probability of skill.'],
    ['robustness', 'Selection robustness', 'Mean of the available components: parameter-stability score; 100 × share of selection metrics whose winner stays significant; 100 × (1 − PBO with purging and embargo); red-team score 100 × (passes + ½ warnings) / applicable attacks once the red team has run.'],
    ['oos', 'OOS evidence', 'Log-evidence scale applied to p = 1 − PSR(0) of the winner on all unseen data evaluated so far (out-of-sample, plus the lockbox once opened). 0 without unseen data.'],
    ['integrity', 'Data integrity', '100 − 40 per failed data or leakage check − 10 per check warning − 5 per data-validation warning (floor 0).'],
    ['disclosure', 'Research disclosure', 'Starts at 100. −40 without a frozen protocol (−20 if frozen after research began); −15 per protocol deviation; −30 × share of degrees of freedom that are UNKNOWN; −5 per extra configuration on this dataset beyond the first (max −30). Floor 0.'],
    ['reproducibility', 'Reproducibility', '100 if an exact re-run in this session reproduced the result digest; 0 if it differed; 50 while unverified. −20 if the data source cannot be re-obtained from the record (uploaded file without a stored copy).'],
  ];
  const SCORE_RULES = Object.fromEntries(SCORES.map(([k, , rule]) => [k, rule]));
  const SCORE_LABELS = Object.fromEntries(SCORES.map(([k, l]) => [k, l]));

  /**
   * r: analysis result; ctx: { redTeam, protocol:{late, deviations}, dof, configs, reproduced, uploaded }.
   * Returns {skill, robustness, oos, integrity, disclosure, reproducibility, parts, rules, labels}.
   */
  function scores(r, ctx = {}) {
    const parts = {};
    const pSkill = median([1 - r.dsr.central.dsr, r.rc.p, r.spa.pConsistent, r.stepdown ? r.stepdown.pWinner : r.haircut.bootstrap.pAdj]);
    parts.skill = { p: pSkill, dsr: r.dsr.central.dsr, rc: r.rc.p, spa: r.spa.pConsistent, stepm: r.stepdown ? r.stepdown.pWinner : null };
    const skill = logScore(pSkill);

    const comp = {};
    if (r.landscape && Number.isFinite(r.landscape.score)) comp.stability = r.landscape.score;
    if (Number.isFinite(r.metricAgreement)) comp.metrics = Math.round(100 * r.metricAgreement);
    const both = r.pboCompare ? r.pboCompare.designs.find(d => d.key === 'both') : null;
    comp.pbo = Math.round(100 * (1 - (both ? both.pbo : r.cscv.pbo)));
    if (ctx.redTeam && ctx.redTeam.tests) {
      const app = ctx.redTeam.tests.filter(t => t.status !== 'n/a');
      if (app.length) comp.redTeam = Math.round(100 * app.reduce((a, t) => a + (t.status === 'pass' ? 1 : t.status === 'warn' ? 0.5 : 0), 0) / app.length);
    }
    const cv = Object.values(comp);
    const robustness = Math.round(cv.reduce((a, b) => a + b, 0) / cv.length);
    parts.robustness = comp;

    const oos = r.unseen ? logScore(1 - r.unseen.psr0) : 0;
    parts.oos = r.unseen ? { psr0: r.unseen.psr0, years: r.unseen.years, includesLockbox: r.unseen.includesLockbox } : { none: true };

    const fails = r.checks.filter(c => c.status === 'fail').length, warns = r.checks.filter(c => c.status === 'warn').length;
    const dataWarn = (r.report && r.report.warnings ? r.report.warnings.length : 0);
    const integrity = Math.max(0, 100 - 40 * fails - 10 * warns - 5 * dataWarn);
    parts.integrity = { fails, warns, dataWarnings: dataWarn };

    let disclosure = 100; const dp = {};
    if (!ctx.protocol) { disclosure -= 40; dp.protocol = -40; }
    else {
      if (ctx.protocol.late) { disclosure -= 20; dp.late = -20; }
      const dv = ctx.protocol.deviations || 0; if (dv) { disclosure -= 15 * dv; dp.deviations = -15 * dv; }
    }
    const unk = ctx.dof ? ctx.dof.unknownShare : 1;
    const du = Math.round(30 * unk); disclosure -= du; if (du) dp.unknown = -du;
    const ex = Math.min(30, 5 * Math.max(0, (ctx.configs || 1) - 1)); disclosure -= ex; if (ex) dp.configs = -ex;
    disclosure = Math.max(0, disclosure);
    parts.disclosure = dp;

    let reproducibility = ctx.reproduced === true ? 100 : ctx.reproduced === false ? 0 : 50;
    if (ctx.uploaded && !ctx.dataStored) reproducibility = Math.max(0, reproducibility - 20);
    parts.reproducibility = { reproduced: ctx.reproduced ?? null, uploaded: !!ctx.uploaded };

    return { skill, robustness, oos, integrity, disclosure, reproducibility, parts, rules: SCORE_RULES, labels: SCORE_LABELS };
  }

  /** Explain why scores changed between two score objects (previous → current). */
  function explainChange(prev, cur) {
    if (!prev) return [];
    const out = [];
    for (const [k, label] of SCORES) {
      const a = prev[k], b = cur[k];
      if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) continue;
      const pa = (prev.parts || {})[k] || {}, pb = (cur.parts || {})[k] || {};
      const reasons = [];
      for (const key of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
        const x = pa[key], y = pb[key];
        if (JSON.stringify(x) === JSON.stringify(y)) continue;
        const show = v => v === undefined || v === null ? 'none' : typeof v === 'number' ? (Math.abs(v) <= 1 && !Number.isInteger(v) ? v.toFixed(3) : String(v)) : String(v);
        reasons.push(`${key}: ${show(x)} → ${show(y)}`);
      }
      out.push({ key: k, label, from: a, to: b, delta: b - a, reasons });
    }
    return out;
  }

  // ------------------------------------------------ degrees of freedom ----

  /**
   * Inventory of researcher choices. For each item:
   *   observed: distinct alternatives this tool saw on this dataset (ledger), or null if it cannot see them;
   *   declared: alternatives the researcher declared (search budget form), or null;
   *   status:   DECLARED if declared, else OBSERVED if the tool can see the choice, else UNKNOWN.
   * choices = max(observed, declared, 1). Unknown items contribute 1 choice to
   * the lower bound and UNKNOWN_CHOICES to the upper bound (an assumption, shown).
   * bits = Σ log2(choices); complexity index = 100 × (1 − exp(−bits / 10)).
   * This is a bookkeeping device, NOT an exact statistical quantity: choices
   * are not independent and not equally consequential.
   */
  const UNKNOWN_CHOICES = 3;
  const DOF_ITEMS = [
    ['families', 'Strategy families', 'family'],
    ['ranges', 'Parameter ranges', 'gridN'],
    ['combinations', 'Parameter combinations', null],
    ['universes', 'Universes / datasets', 'dataset'],
    ['periods', 'Time periods (in-sample length)', 'period'],
    ['lookbacks', 'Lookbacks beyond the grid', null],
    ['rebalance', 'Rebalance frequency', 'rebalance'],
    ['costs', 'Transaction-cost assumptions', 'costBps'],
    ['metrics', 'Selection metrics', 'metric'],
    ['portfolio', 'Portfolio construction (long/short)', 'longShort'],
    ['weighting', 'Weighting scheme', 'weighting'],
    ['validation', 'Validation methodology', 'validation'],
    ['reopt', 'Re-optimisation schedule', null],
    ['oos', 'Out-of-sample choices', 'oosSplit'],
  ];

  function cfgValue(cfg, key) {
    switch (key) {
      case 'family': return cfg.family === 'all' ? ['macross', 'tsmom', 'meanrev', 'voltiming', 'breakout', 'volscale', ...((cfg.assets || 1) >= 3 ? ['xsmom'] : []), ...((cfg.assets || 1) >= 3 && (cfg.signalsCsv || cfg.signals) ? ['factor'] : [])] : [cfg.family || 'uploaded'];
      case 'gridN': return [cfg.gridN ?? 'uploaded'];
      case 'period': return [cfg.source === 'synthetic' ? cfg.years : 'share:' + (1 - (cfg.oosFrac ?? 0.2) - (cfg.lockFrac ?? 0.15)).toFixed(2)];
      case 'rebalance': return [cfg.rebalance || 1];
      case 'costBps': return [cfg.costBps ?? 0];
      case 'metric': return [cfg.metric || 'sharpe'];
      case 'longShort': return [cfg.longShort === false ? 'long/flat' : 'long/short'];
      case 'weighting': return [cfg.weighting || 'equal'];
      case 'validation': return [`S${cfg.S ?? 14}/B${cfg.B ?? 500}/p${cfg.purge ?? 'auto'}/e${cfg.embargo ?? 'auto'}`];
      case 'oosSplit': return [cfg.source === 'synthetic' ? `${cfg.oosYears ?? 1}+${cfg.lockYears ?? 2}y` : `${cfg.oosFrac ?? 0.2}+${cfg.lockFrac ?? 0.15}`];
      default: return [];
    }
  }

  /**
   * Turn declarations into extra alternatives per item, never double counting observed ones.
   * - v4.1 list entries {key, extra, note, at}: `extra` alternatives tried OUTSIDE this tool, taken as stated.
   * - v3/v4 object {key: total}: the total number of alternatives considered, so extra = max(0, total − observed).
   */
  const DECL_ALIAS = { thresholds: 'ranges', extraVariants: 'combinations' };
  function migrateDeclared(obj) {
    if (!obj || Array.isArray(obj)) return obj || [];
    return Object.keys(obj).sort().filter(k => Number.isFinite(+obj[k])).map(k => ({ key: DECL_ALIAS[k] || k, total: k === 'extraVariants' ? null : Math.max(1, Math.round(+obj[k])),
      extra: k === 'extraVariants' ? Math.max(0, Math.round(+obj[k])) : null, note: 'Migrated from the v4 search budget (total alternatives considered).', at: null, source: 'v4' }));
  }

  /**
   * ctx: { cfg (current), N (variants this run), experiments: [{cfg, id}] on this dataset (incl. current),
   *        allDatasets: number of distinct datasets in the ledger,
   *        declarations: [{key, extra, note, at}] (v4.1) and/or declared: {key: total} (v3/v4, migrated) }
   * Observed, declared and unknown choices are kept apart. `choices` = observed (or 1) + declared extra.
   */
  function degreesOfFreedom(ctx) {
    const seen = new Set();
    const exps = (ctx.experiments && ctx.experiments.length ? ctx.experiments : [{ cfg: ctx.cfg }]).filter(e => !e.id || (seen.has(e.id) ? false : (seen.add(e.id), true)));
    const decl = [...migrateDeclared(ctx.declared), ...(Array.isArray(ctx.declarations) ? ctx.declarations : [])];
    const items = DOF_ITEMS.map(([key, label, cfgKey]) => {
      let observed = null;
      if (key === 'combinations') observed = ctx.N || null;
      else if (key === 'universes') observed = Math.max(1, ctx.allDatasets || 1);
      else if (cfgKey) { const set = new Set(); for (const e of exps) for (const v of cfgValue(e.cfg || {}, cfgKey)) set.add(JSON.stringify(v)); observed = set.size; }
      const mine = decl.filter(d => d.key === key);
      let extra = 0;
      for (const d of mine) extra += d.extra != null ? Math.max(0, Math.round(+d.extra) || 0) : Math.max(0, (d.total || 1) - (key === 'combinations' ? (d.total || 1) : (observed || 1)));
      const hasDecl = mine.length > 0;
      const visible = observed !== null;
      const status = visible && hasDecl && extra > 0 ? 'OBSERVED + DECLARED' : visible ? 'OBSERVED' : hasDecl ? 'DECLARED' : 'UNKNOWN';
      const choices = key === 'combinations' ? Math.max(1, observed || 1) : Math.max(1, observed || 1) + extra;
      return { key, label, observed, declared: hasDecl ? extra : null, declarations: mine.length, status, choices,
        note: key === 'combinations' ? 'Counted directly as N in every correction; variants tested elsewhere are declared separately.'
          : key === 'universes' ? 'Distinct datasets in your ledger; data looked at outside this tool is unknown unless declared.'
          : visible ? 'Distinct settings recorded on this dataset in this browser.' : hasDecl ? 'User-declared, not independently verified.' : 'This tool cannot observe it; declare it in the search ledger.' };
    });
    const extraVariants = items.find(i => i.key === 'combinations').declared || 0;
    const sum = (f) => items.reduce((a, it) => a + (it.key === 'combinations' ? 0 : f(it)), 0);
    const obsBits = sum(it => Math.log2(Math.max(1, it.observed || 1)));
    const declBits = sum(it => it.status === 'UNKNOWN' ? 0 : Math.log2(it.choices) - Math.log2(Math.max(1, it.observed || 1)));
    const unkBits = sum(it => it.status === 'UNKNOWN' ? Math.log2(UNKNOWN_CHOICES) : 0);
    const lowBits = obsBits + declBits, highBits = lowBits + unkBits;
    const idx = b => Math.round(100 * (1 - Math.exp(-b / 10)));
    const unknown = items.filter(i => i.status === 'UNKNOWN').length;
    return { items, unknown, unknownShare: unknown / items.length, extraVariants,
      bits: { low: lowBits, high: highBits, observed: obsBits, declared: declBits, unknownMax: unkBits },
      complexity: { low: idx(lowBits), high: idx(highBits), observed: idx(obsBits) },
      implicitTrials: { low: Math.round((ctx.N || 1) * Math.pow(2, lowBits)), high: Math.round((ctx.N || 1) * Math.pow(2, highBits)) },
      statement: COMPLEXITY_STATEMENT,
      assumption: `Unknown items are counted as 1 choice for the lower bound and ${UNKNOWN_CHOICES} for the upper bound. Choices are treated as if crossed with one another, which overstates the search when they were not.`,
      formula: 'bits = Σ log₂(choices) over every item except the parameter combinations (already in N), split into observed, declared and unknown parts; complexity = 100 × (1 − e^(−bits/10)).' };
  }
  const COMPLEXITY_STATEMENT = 'This is a diagnostic bookkeeping measure, not a statistical quantity and not an estimate of the true number of independent trials.';

  // ------------------------------------------------------ search ledger ----

  const COVERAGE_WARNING = 'Multiple-testing corrections only account for search that can be reconstructed or credibly disclosed.';
  const DECLARED_LABEL = 'User-declared, not independently verified.';
  const stable = v => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';

  /**
   * The research search ledger. ctx as degreesOfFreedom plus experiments [{id, cfg, N, at, datasetKey}] and
   * r (the current analysis, for the declared-search DSR sensitivity). Experiments are de-duplicated by ID,
   * so re-running or re-importing the same experiment never inflates the observed search.
   * Declared search is reported only as a sensitivity: it never enters the main corrections.
   */
  function searchLedger(ctx) {
    const seen = new Map();
    for (const e of ctx.experiments || []) if (e && e.id && !seen.has(e.id)) seen.set(e.id, e);
    const exps = [...seen.values()].sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || String(a.id).localeCompare(String(b.id)));
    const dof = degreesOfFreedom({ ...ctx, experiments: exps.length ? exps : ctx.experiments });
    const observedVariants = Math.max(ctx.N || 0, exps.reduce((a, e) => a + (e.N || 0), 0));
    const decl = [...migrateDeclared(ctx.declared), ...(Array.isArray(ctx.declarations) ? ctx.declarations : [])];
    const mult = dof.items.reduce((a, it) => it.key === 'combinations' || it.status === 'UNKNOWN' ? a : a * it.choices / Math.max(1, it.observed || 1), 1);
    const declaredLower = observedVariants + dof.extraVariants, declaredUpper = Math.round(observedVariants * mult) + dof.extraVariants;
    let sensitivity = null;
    const r = ctx.r;
    if (r && r.winner && r.variance && decl.length) {
      const ratio = r.N > 0 ? r.eff.central / r.N : 1, w = r.winner.is, v = r.variance.used / r.ppy;
      const at = n => S.dsrExact(w.sr, r.T, w.skew, w.kurt, Math.max(1, n * ratio), v).dsr;
      sensitivity = { observed: { n: r.N, dsr: r.dsr.central.dsr }, lower: { n: declaredLower, dsr: at(declaredLower) }, upper: { n: declaredUpper, dsr: at(declaredUpper) },
        changes: (r.dsr.central.dsr >= 0.95) !== (at(declaredUpper) >= 0.95) };
    }
    const dims = k => dof.items.filter(i => i.status.includes(k)).map(i => i.key);
    const coverage = {
      observed: { label: 'Observed', variants: observedVariants, experiments: exps.length, dimensions: dims('OBSERVED') },
      declared: { label: 'Declared external', variants: dof.extraVariants, multiplier: mult, dimensions: dims('DECLARED'), entries: decl.length, note: DECLARED_LABEL },
      unknown: { label: 'Unknown', value: 'Possible', dimensions: dims('UNKNOWN'), note: 'Search that was neither recorded nor declared cannot be counted. No probability is assigned to it.' },
      warning: COVERAGE_WARNING,
    };
    const exportObj = { schema: 'overfit-lab/search-ledger@1', experiments: exps.map(e => ({ id: e.id, at: e.at || null, datasetKey: e.datasetKey || null, N: e.N || null, cfg: e.cfg })),
      declarations: decl.map(d => ({ key: d.key, extra: d.extra ?? null, total: d.total ?? null, note: d.note || '', at: d.at || null, source: d.source || 'user', verified: false })),
      dimensions: dof.items.map(i => ({ key: i.key, status: i.status, observed: i.observed, declared: i.declared })), observedVariants, declaredRange: [declaredLower, declaredUpper] };
    return { dof, coverage, experiments: exps, declarations: decl, observedVariants, declaredRange: { lower: declaredLower, upper: declaredUpper, multiplier: mult }, sensitivity,
      json: stable(exportObj), exportObj };
  }

  // --------------------------------------------------------- provenance ----

  function provenance(r, ctx = {}) {
    const d = r.dataset || {}, rep = r.report || {};
    const codes = c => (rep.warnings || []).concat(rep.errors || []).filter(w => c.includes(w.code)).length;
    const cfg = r.cfg || {};
    const transformations = [
      d.kind === 'variants' || d.kind === 'arrays' ? 'Columns used as period returns as uploaded' : 'Prices converted to log returns; strategies earn simple returns',
      d.kind === 'synthetic' ? `Simulated GARCH(1,1) Student-t market (seed ${cfg.seed}, ${cfg.assets || 1} asset${(cfg.assets || 1) > 1 ? 's' : ''}, trend ${(cfg.trend * 100).toFixed(0)}%/yr${(cfg.edgeFraction ?? 1) < 1 ? `, edge only in the first ${Math.round(cfg.edgeFraction * 100)}%` : ''})` : null,
      r.split && r.split.warm ? `First ${r.split.warm} periods dropped as indicator warm-up` : null,
      `Split: ${r.split.nIS} in-sample, ${r.split.nOOS} out-of-sample, ${r.split.nLock} lockbox periods`,
      cfg.costBps ? `Returns net of ${cfg.costBps} bps per unit of turnover` : null,
    ].filter(Boolean);
    const rows = [
      ['Dataset name', ctx.fileName || d.description || d.kind],
      ['Source', d.kind === 'synthetic' ? 'Simulated by Overfit Lab (fully reproducible from the seed)' : d.kind === 'arrays' ? 'Programmatic input' : 'User upload (CSV)'],
      ['Date range', d.start && d.end ? `${d.start} → ${d.end}` : `${d.rows} periods (no calendar dates)`],
      ['Observations', String(d.rows)],
      ['Assets / columns', d.assets ? d.assets.join(', ') : d.variants ? `${d.variants} variant columns` : '—'],
      ['Periods per year', String(r.ppy)],
      ['Dataset hash (SHA-256)', d.hash || r.datasetHash || '—'],
      ['Missing values', String(codes(['missing', 'gaps']))],
      ['Duplicates', String(codes(['duplicate', 'duplicate_variants']))],
      ['Invalid values', String(codes(['non_positive', 'impossible', 'future', 'non_monotonic', 'extreme']))],
      ['Loaded at', ctx.loadedAt || '—'],
      ['Software version', `Overfit Lab ${r.version}, methodology ${r.methodology}`],
      ['Experiment ID', ctx.experimentId || '—'],
    ];
    const reproducible = d.kind === 'synthetic' ? 'Yes: the generator, seed and settings in this record recreate the data bit for bit.'
      : d.kind === 'arrays' ? 'Only with the same arrays.'
      : 'Yes, if the same file is supplied: its SHA-256 must equal the dataset hash above. The file itself is not stored in the record.';
    return { rows, transformations, reproducible, warnings: rep.warnings || [], errors: rep.errors || [] };
  }

  // --------------------------------------------- what would convince me ----

  /**
   * Requirements derived from the weaknesses actually present. Each item:
   * {key, need, current, why}. Targets are computed (MinTRL, break-even costs,
   * PBO threshold), not fixed text.
   */
  function convince(r, ctx = {}) {
    const out = [];
    const add = (key, need, current, why) => out.push({ key, need, current, why });
    const ann = Math.sqrt(r.ppy), w = r.winner.is;
    if (r.dsr.central.dsr < 0.95) {
      const need = r.dsr.central.sr0Ann + 1.645 * Math.sqrt((1 - w.skew * (w.sr) + (w.kurt - 1) / 4 * w.sr * w.sr) / (r.T - 1)) * ann;
      add('dsr', `In-sample Sharpe of about ${f2(need)} or more with the same search (central N ${r.eff.central.toFixed(1)})`, `${f2(w.srAnn)} (DSR ${pct(r.dsr.central.dsr)})`,
        'The winner must beat the expected best of this many variants under no skill by a significant margin.');
    }
    if (r.agreement && r.agreement.disagree) add('methods', 'Deflated Sharpe, Reality Check, SPA and step-down bootstrap all significant', r.agreement.rows.map(x => `${x.label.split(' (')[0]} ${x.sig ? '✓' : '✗'}`).join(', '),
      'When the multiple-testing methods disagree, the conclusion depends on the method; the verdict stays cautious.');
    const both = r.pboCompare ? r.pboCompare.designs.find(d => d.key === 'both') : null;
    if (both && (both.pbo >= 0.4 || r.pboCompare.disagree)) add('pbo', 'Purged + embargoed PBO below 40%', pct(both.pbo), 'Above this the in-sample ranking carries little information out of sample.');
    const sr = r.haircut.bootstrap.srAnn / ann;
    const unseenYears = r.unseen ? r.unseen.years : 0;
    if (!r.unseen || r.unseen.psr0 < 0.95) {
      const yrs = sr > 0 ? S.minTRL(sr, 0, w.skew, w.kurt) / r.ppy : Infinity;
      add('oos', Number.isFinite(yrs) ? `About ${yrs.toFixed(1)} years of unseen data at the haircut Sharpe ${f2(r.haircut.bootstrap.srAnn)} for PSR ≥ 95% (you have ${unseenYears.toFixed(1)})` : 'A positive selection-adjusted Sharpe first: at the haircut Sharpe of 0 no amount of unseen data can confirm it',
        r.unseen ? `PSR(0) ${pct(r.unseen.psr0)} over ${unseenYears.toFixed(1)} years` : 'no unseen data', 'Minimum track record length (Bailey & López de Prado) at the selection-adjusted Sharpe.');
    }
    if (r.oos && r.oos.srAnn < 0.5 * Math.max(0, r.haircut.bootstrap.srAnn)) add('oos_level', `Out-of-sample Sharpe above ${f2(0.5 * r.haircut.bootstrap.srAnn)} (half the haircut Sharpe)`, f2(r.oos.srAnn), 'A large drop from in-sample to out-of-sample is the signature of overfitting.');
    if (r.costs && r.costs.breakEvenDSR) {
      const be = r.costs.breakEvenDSR, c = r.cfg.costBps || 0;
      if (be.below || (Number.isFinite(be.at) && be.at < Math.max(2 * c, c + 10))) add('costs', `Survives ${Math.max(2 * c, c + 10)} bps (twice the assumption or +10 bps) with DSR ≥ 95%`, be.below ? 'not significant even at zero cost' : `significance lost near ${be.at.toFixed(0)} bps`, 'Real execution costs are uncertain; the edge needs room for error.');
    }
    if (r.landscape && r.landscape.cls !== 'stable plateau') add('stability', 'A stable plateau: neighbouring parameters keep ≥ 80% of the winner\'s Sharpe', `${r.landscape.cls}, score ${r.landscape.score}`, 'An isolated peak is a classic sign of fitting noise.');
    if (ctx.redTeam && ctx.redTeam.counts && ctx.redTeam.counts.fail) add('redteam', 'No failed red-team attack', `${ctx.redTeam.counts.fail} failed: ${ctx.redTeam.tests.filter(t => t.status === 'fail').map(t => t.attack.toLowerCase()).join(', ')}`, 'Each failure names a concrete way the result breaks.');
    else if (!ctx.redTeam) add('redteam', 'Run the red team (ATTACK THIS RESEARCH) and pass it', 'not run', 'In-sample statistics cannot reveal fragility to perturbation, costs, regimes or time order.');
    if (r.lockbox && r.lockbox.sealed) add('lockbox', 'Open the lockbox once, after the research is final, and see a positive Sharpe', 'sealed', 'The only test the research process has never seen.');
    else if (r.lockbox && !r.lockbox.sealed && !(r.lockbox.srAnn > 0)) add('lockbox', 'A new, independent lockbox period (this one is spent)', `lockbox Sharpe ${f2(r.lockbox.srAnn)}`, 'A lockbox can be used once; a failed one cannot be re-tested.');
    if (!ctx.protocol) add('protocol', 'Freeze a research protocol before the next search', 'no protocol', 'Without pre-registration, undisclosed choices cannot be ruled out.');
    if (ctx.dof && ctx.dof.unknown) add('disclosure', `Declare the ${ctx.dof.unknown} unknown degrees of freedom in the search budget`, `${ctx.dof.unknown} of ${ctx.dof.items.length} unknown`, 'Corrections only cover disclosed search.');
    if (ctx.reproduced !== true) add('repro', 'Reproduce the experiment exactly (digest match)', ctx.reproduced === false ? 'mismatch' : 'not yet verified', 'An unreproducible result is not evidence.');
    const failed = r.checks.filter(c => c.status === 'fail');
    if (failed.length) add('checks', 'Fix the failed data / leakage checks', failed.map(c => c.title).join('; '), 'No statistical claim is valid until these pass.');
    // v4.1 additions: execution realism, capacity, declared search, portable archive.
    if (r.costModel && r.costModel.regime === 'linear' && r.costs) add('cost_model', 'Specify a full execution model (spread, slippage, impact, financing, borrow) instead of one linear cost', `${(r.cfg.costBps || 0)} bps per unit of turnover`, 'A single number hides how costs scale with size and volatility.');
    const cap = r.capacity;
    if (cap && cap.zeroSharpeCapital && cap.zeroSharpeCapital <= 10 * cap.baseCapital) add('capacity', `Show that the edge survives at the intended capital: modelled net Sharpe reaches zero near ${money(cap.zeroSharpeCapital)}`, `capital ${money(cap.baseCapital)}`, 'Within an order of magnitude of the intended size, market impact can erase the edge (model-based estimate).');
    if (ctx.ledger && ctx.ledger.sensitivity && ctx.ledger.sensitivity.changes) add('declared', 'A result that stays significant when the declared external search is counted', `DSR ${pct(ctx.ledger.sensitivity.upper.dsr)} at N = ${ctx.ledger.sensitivity.upper.n.toLocaleString()}`, 'The search you disclosed is large enough to change the conclusion.');
    if (ctx.archive !== 'VERIFIED') add('archive', 'Export the portable research archive and have an independent reviewer verify it', ctx.archive === 'FAILED' ? 'archive verification FAILED' : 'not verified', 'Integrity that only the author can check is not independent evidence.');
    const PRI = ['checks', 'methods', 'dsr', 'declared', 'oos', 'pbo', 'costs', 'capacity', 'lockbox', 'redteam', 'stability', 'oos_level', 'protocol', 'disclosure', 'cost_model', 'repro', 'archive'];
    out.sort((a, b) => PRI.indexOf(a.key) - PRI.indexOf(b.key));
    out.forEach((x, i) => { x.n = i + 1; x.priority = i < 3 ? 'high' : i < 7 ? 'medium' : 'low'; });
    return out;
  }

  // ------------------------------------------------- credibility map ----

  /**
   * X = selection robustness score, Y = OOS evidence score (both 0–100).
   * Quadrants (50 / 50): Credible (robust, confirmed), Fragile (confirmed out
   * of sample but its selection is not robust), Unproven (robust in sample,
   * not confirmed), Overfit (neither). Bubble size = complexity (upper bound),
   * outline = data integrity (≥ 80 pass, ≥ 50 warn, else fail).
   */
  function credibility(sc, dof) {
    const x = sc.robustness, y = sc.oos;
    const quadrant = x >= 50 && y >= 50 ? 'Credible' : x < 50 && y >= 50 ? 'Fragile' : x >= 50 ? 'Unproven' : 'Overfit';
    return { x, y, quadrant, size: dof ? dof.complexity.high : 50, integrity: sc.integrity >= 80 ? 'pass' : sc.integrity >= 50 ? 'warn' : 'fail' };
  }

  // ------------------------------------------------------------ auditor ----

  /**
   * Nine process checks. a: { r, redTeam, protocol:{late, deviations[]}|null, dof, reproduced, recordIntegrity }.
   */
  function auditChecklist(a) {
    const r = a.r, ck = id => r.checks.find(c => c.id === id) || { status: 'warn', detail: 'not run' };
    const rows = [];
    const row = (key, label, status, why) => rows.push({ key, label, status, why });
    const dataCk = ck('data');
    row('data', 'Data integrity', dataCk.status === 'fail' ? 'FAIL' : dataCk.status === 'warn' ? 'WARN' : 'PASS', dataCk.detail);
    const la = ck('lookahead');
    row('lookahead', 'Look-ahead', la.status === 'fail' ? 'FAIL' : la.status === 'warn' ? 'WARN' : 'PASS', la.detail);
    const se = ck('selection'), ov = ck('overlap');
    row('leakage', 'Selection leakage', se.status === 'fail' || ov.status === 'fail' ? 'FAIL' : 'PASS', se.detail + ' ' + ov.detail);
    const lb = ck('lockbox_state');
    row('lockbox', 'Lockbox discipline', lb.status === 'fail' ? 'FAIL' : r.lockbox.sealed ? 'WARN' : 'PASS', r.lockbox.sealed ? 'Lockbox untouched; the final test has not been run.' : lb.detail);
    const unk = a.dof ? a.dof.unknown : null;
    const devs = a.protocol && a.protocol.deviations ? a.protocol.deviations.length : 0;
    row('disclosure', 'Search disclosure', devs ? 'FAIL' : !a.protocol || (unk && unk > 0) || (a.protocol && a.protocol.late) ? 'WARN' : 'PASS',
      devs ? `${devs} deviation${devs > 1 ? 's' : ''} from the frozen protocol.` : `${a.protocol ? (a.protocol.late ? 'Protocol frozen after research began. ' : 'Protocol frozen before research. ') : 'No frozen protocol. '}${unk === null ? '' : `${unk} degree${unk === 1 ? '' : 's'} of freedom unknown.`}`);
    const u = r.unseen;
    row('oos', 'OOS evidence', !u ? 'FAIL' : u.psr0 >= 0.95 ? 'PASS' : u.psr0 >= 0.5 ? 'WARN' : 'FAIL',
      u ? `PSR(0) ${pct(u.psr0)} over ${u.years.toFixed(1)} unseen years (Sharpe ${f2(u.srAnn)}).` : 'No unseen data.');
    const ag = r.agreement;
    row('multiple', 'Multiple testing', r.dsr.central.dsr >= 0.95 && ag && !ag.disagree ? 'PASS' : ag && ag.disagree ? 'WARN' : r.dsr.central.dsr >= 0.5 ? 'WARN' : 'FAIL',
      `DSR ${pct(r.dsr.central.dsr)} (central N ${r.eff.central.toFixed(1)}); ${ag ? ag.state : ''}.`);
    const L = r.landscape;
    row('stability', 'Parameter stability', !L ? 'WARN' : L.cls === 'stable plateau' ? 'PASS' : L.cls.startsWith('moderate') ? 'WARN' : 'FAIL',
      L ? `${L.cls}, stability score ${L.score}.` : 'No parameter grid (uploaded variants).');
    row('repro', 'Reproducibility', a.reproduced === true && a.recordIntegrity !== false ? 'PASS' : a.reproduced === false || a.recordIntegrity === false ? 'FAIL' : 'WARN',
      a.reproduced === true ? 'An exact re-run reproduced the result digest.' : a.reproduced === false ? 'A re-run produced a different digest.' : 'Not yet verified in this session.');
    const fails = rows.filter(x => x.status === 'FAIL'), warns = rows.filter(x => x.status === 'WARN');
    const verdict = fails.length ? 'FAIL' : warns.length ? 'CONDITIONAL' : 'PASS';
    const why = fails.length ? 'Failed: ' + fails.map(x => x.label.toLowerCase()).join(', ') + '.' : warns.length ? 'Conditional on: ' + warns.map(x => x.label.toLowerCase()).join(', ') + '.' : 'Every process check passed.';
    return { rows, verdict, why };
  }

  // ------------------------------------------------------ pipeline ----

  /** The ten research stages with status, key statistic, warnings and failure conditions. */
  function pipeline(r, ctx = {}) {
    const st = (ok, warn) => ok ? 'pass' : warn ? 'warn' : 'fail';
    const data = r.checks.find(c => c.id === 'data');
    const audit = ctx.audit;
    const L = r.landscape;
    const rt = ctx.redTeam;
    return [
      { key: 'data', label: 'Data', status: data.status, stat: `${r.split.total} periods`, warnings: (r.report.warnings || []).map(w => w.msg), evidence: data.detail, failIf: 'Duplicate, missing, non-monotonic, future or impossible values.' },
      { key: 'design', label: 'Research design', status: ctx.protocol ? (ctx.protocol.deviations && ctx.protocol.deviations.length ? 'fail' : ctx.protocol.late ? 'warn' : 'pass') : 'warn', stat: ctx.protocol ? ctx.protocol.id || 'frozen' : 'no protocol',
        warnings: ctx.protocol ? [] : ['No pre-registered protocol.'], evidence: 'Protocol, degrees of freedom and declared search.', failIf: 'The research deviates from its frozen protocol.' },
      { key: 'search', label: 'Search', status: 'info', stat: `${r.N} variants · N_eff ${r.eff.central.toFixed(1)}`, warnings: ctx.dof && ctx.dof.unknown ? [`${ctx.dof.unknown} degrees of freedom unknown`] : [], evidence: `${r.family}; effective trials ${r.eff.aggressive.toFixed(1)}–${r.eff.conservative.toFixed(1)}.`, failIf: 'Undisclosed search (cannot be detected, only declared).' },
      { key: 'winner', label: 'Winner', status: 'info', stat: `${r.winner.label} · SR ${f2(r.winner.is.srAnn)}`, warnings: [], evidence: `Naive PSR(0) ${pct(r.psr0)}: what an uncorrected test would claim.`, failIf: '—' },
      { key: 'adjust', label: 'Selection adjustment', status: st(r.dsr.central.dsr >= 0.95 && !(r.agreement && r.agreement.disagree), r.dsr.central.dsr >= 0.5), stat: `DSR ${pct(r.dsr.central.dsr)}`, warnings: r.agreement && r.agreement.disagree ? ['Methods disagree'] : [], evidence: `RC p ${r.rc.p.toFixed(3)}, SPA p ${r.spa.pConsistent.toFixed(3)}, step-down p ${r.stepdown.pWinner.toFixed(3)}.`, failIf: 'DSR below 95% or bootstrap tests above p = 0.05.' },
      { key: 'robust', label: 'Robustness', status: L ? st(L.cls === 'stable plateau', L.cls.startsWith('moderate')) : 'warn', stat: L ? `${L.cls} · ${L.score}` : 'no grid', warnings: r.pboCompare && r.pboCompare.disagree ? ['PBO conclusion depends on purging'] : [], evidence: `PBO ${pct(r.cscv.pbo)} standard, ${pct(r.pboCompare.designs[3].pbo)} purged + embargoed; ${Math.round(r.metricAgreement * 100)}% of metrics agree.`, failIf: 'Narrow peak, PBO ≥ 50%, or metrics disagree.' },
      { key: 'redteam', label: 'Red team', status: rt ? (rt.counts.fail ? 'fail' : rt.counts.warn ? 'warn' : 'pass') : 'pending', stat: rt ? `${rt.counts.pass}✓ ${rt.counts.warn}⚠ ${rt.counts.fail}✗` : 'not run', warnings: rt ? rt.tests.filter(t => t.status === 'fail').map(t => t.attack) : ['Not run yet'], evidence: rt ? `${rt.tests.length} attacks.` : 'Run ATTACK THIS RESEARCH.', failIf: 'Any attack fails its rule.' },
      { key: 'lockbox', label: 'Lockbox', status: r.lockbox.sealed ? 'pending' : st(r.lockbox.srAnn > 0 && !r.checks.some(c => c.id === 'lockbox_state' && c.status === 'fail'), false), stat: r.lockbox.sealed ? 'sealed' : `SR ${f2(r.lockbox.srAnn)}`, warnings: [], evidence: r.lockbox.preview ? `${r.lockbox.preview.periods} periods, data hash ${r.lockbox.preview.dataHash}` : 'No lockbox.', failIf: 'Opened more than once, research after opening, or negative Sharpe.' },
      { key: 'oos', label: 'Out-of-sample', status: r.oos ? st(r.oos.srAnn > 0 && r.unseen && r.unseen.psr0 >= 0.95, r.oos.srAnn > 0) : 'fail', stat: r.oos ? `SR ${f2(r.oos.srAnn)}` : 'none', warnings: r.oos && r.oos.years < 1 ? ['Less than a year'] : [], evidence: r.unseen ? `PSR(0) ${pct(r.unseen.psr0)} on ${r.unseen.years.toFixed(1)} unseen years.` : '—', failIf: 'Non-positive out-of-sample Sharpe.' },
      { key: 'audit', label: 'Final audit', status: audit ? (audit.verdict === 'PASS' ? 'pass' : audit.verdict === 'FAIL' ? 'fail' : 'warn') : 'pending', stat: audit ? audit.verdict : '—', warnings: [], evidence: audit ? audit.why : '', failIf: 'Any process check fails.' },
    ];
  }

  // ----------------------------------------------------- evidence matrix ----

  const MATRIX_LEVELS = ['STRONG', 'MODERATE', 'WEAK', 'UNKNOWN'];
  const SCORE_NOTE = 'Diagnostic score — not a probability and not a statistical quantity.';
  /** Nine evidence categories, each STRONG / MODERATE / WEAK / UNKNOWN with the rule that produced it. */
  function evidenceMatrix(r, ctx = {}) {
    const sc = ctx.scores || scores(r, ctx), out = [];
    const add = (key, label, level, why, rule) => out.push({ key, label, level, why, rule });
    const band = (v, s, m) => v >= s ? 'STRONG' : v >= m ? 'MODERATE' : 'WEAK';
    add('data', 'Data integrity', band(sc.integrity, 90, 60), `Data-integrity score ${sc.integrity}/100.`, 'STRONG ≥ 90, MODERATE ≥ 60, else WEAK.');
    add('selection', 'Selection robustness', band(sc.robustness, 70, 50), `Selection-robustness score ${sc.robustness}/100.`, 'STRONG ≥ 70, MODERATE ≥ 50, else WEAK.');
    const u = r.unseen;
    add('oos', 'Out-of-sample evidence', !u ? 'UNKNOWN' : u.psr0 >= 0.95 ? 'STRONG' : u.psr0 >= 0.8 ? 'MODERATE' : 'WEAK', u ? `PSR(0) ${pct(u.psr0)} over ${u.years.toFixed(1)} unseen years.` : 'No unseen data evaluated.', 'PSR(0) of the winner on unseen data: STRONG ≥ 95%, MODERATE ≥ 80%.');
    const L = r.landscape;
    add('stability', 'Parameter stability', !L ? 'UNKNOWN' : L.cls === 'stable plateau' ? 'STRONG' : L.cls.startsWith('moderate') ? 'MODERATE' : 'WEAK', L ? `${L.cls} (score ${L.score}).` : 'No parameter grid (uploaded variants).', 'Landscape class of the winner\'s neighbourhood.');
    let cost = 'UNKNOWN', cwhy = 'Uploaded returns are taken as net of costs; cost robustness cannot be tested.';
    if (r.costs && r.costs.rows) {
      const c0 = r.costs.currentBps || 0, lvl = bps => { const row = r.costs.rows.reduce((a, x) => x.bps <= bps ? x : a, r.costs.rows[0]); return row.evidence; };
      const at1 = lvl(c0), at2 = lvl(Math.max(2 * c0, c0 + 10));
      cost = at2 === 'STRONG' ? 'STRONG' : at1 === 'STRONG' || at1 === 'CONDITIONAL' ? 'MODERATE' : 'WEAK';
      cwhy = `Evidence ${at1} at the assumed ${c0.toFixed(1)} bps and ${at2} at ${Math.max(2 * c0, c0 + 10).toFixed(1)} bps.`;
    }
    add('costs', 'Cost robustness', cost, cwhy, 'STRONG if still STRONG at twice the cost (or +10 bps); MODERATE if at least CONDITIONAL at the assumed cost.');
    const dof = ctx.dof, prot = ctx.protocol, devs = prot && prot.deviations ? prot.deviations.length : 0;
    add('disclosure', 'Research disclosure', devs ? 'WEAK' : prot && !prot.late && dof && !dof.unknown ? 'STRONG' : prot || (dof && dof.unknown <= 3) ? 'MODERATE' : 'WEAK',
      `${prot ? (prot.late ? 'Protocol frozen late' : 'Protocol frozen first') : 'No protocol'}${devs ? `, ${devs} deviation(s)` : ''}; ${dof ? dof.unknown : '?'} degrees of freedom unknown.`, 'STRONG: frozen protocol, no deviations, nothing unknown.');
    add('repro', 'Reproducibility', ctx.reproduced === true ? (ctx.archive === 'FAILED' ? 'WEAK' : 'STRONG') : ctx.reproduced === false ? 'WEAK' : 'UNKNOWN',
      ctx.reproduced === true ? 'An exact re-run reproduced the digest.' : ctx.reproduced === false ? 'A re-run produced a different digest.' : 'Not yet verified.', 'Exact digest match on re-run (and archive verification, when imported).');
    const lb = r.lockbox, lck = r.checks.find(c => c.id === 'lockbox_state');
    add('lockbox', 'Lockbox integrity', !lb || lb.periods === 0 ? 'UNKNOWN' : lck && lck.status === 'fail' ? 'WEAK' : lb.sealed ? 'UNKNOWN' : 'STRONG',
      !lb ? 'No lockbox.' : lb.sealed ? 'Sealed: discipline intact, final test not yet run.' : lck && lck.status === 'fail' ? lck.detail : 'Opened once after the research, with no research afterwards.', 'Opened exactly once, after the research was final.');
    const ag = r.agreement;
    add('agreement', 'Statistical agreement', !ag ? 'UNKNOWN' : ag.disagree ? 'MODERATE' : ag.rows.every(x => x.sig) ? 'STRONG' : 'WEAK',
      ag ? `${ag.rows.filter(x => x.sig).length} of ${ag.rows.length} methods significant (${ag.state}).` : '—', 'STRONG: every multiple-testing method significant; MODERATE: they disagree; WEAK: none significant.');
    const n = k => out.filter(x => x.level === k).length;
    return { rows: out, counts: { STRONG: n('STRONG'), MODERATE: n('MODERATE'), WEAK: n('WEAK'), UNKNOWN: n('UNKNOWN') }, scoreNote: SCORE_NOTE };
  }

  // ----------------------------------------------------------- lineage ----

  /**
   * Research lineage: DATASET → … → FINAL VERDICT. Each node records its inputs, outputs, configuration,
   * the responsible calculation and a hash chained to its parent: hash = SHA-256(parent hash + canonical node).
   * Timestamps are recorded but excluded from hashes, so replaying the same experiment reproduces every hash.
   */
  function lineage(r, ctx = {}) {
    const f = v => Number.isFinite(v) ? +v.toFixed(6) : v ?? null;
    const prot = ctx.protocol, rt = ctx.redTeam, vd = ctx.verdict, cfg = r.cfg || {};
    const both = r.pboCompare ? r.pboCompare.designs.find(d => d.key === 'both') : null;
    const nodes = [
      { key: 'dataset', label: 'Dataset', calc: 'engine.buildTrials → data.validate', status: r.checks.find(c => c.id === 'data').status,
        inputs: { source: r.dataset.kind, rows: r.dataset.rows }, outputs: { datasetHash: r.datasetHash || r.dataset.hash, warnings: (r.report.warnings || []).length, errors: (r.report.errors || []).length },
        config: { seed: cfg.seed ?? null, signalsHash: r.dataset.signalsHash || null }, at: ctx.loadedAt || null },
      { key: 'protocol', label: 'Protocol', calc: 'protocol.freeze / protocol.compare', status: prot ? (prot.deviations && prot.deviations.length ? 'fail' : prot.late ? 'warn' : 'pass') : 'warn',
        inputs: { frozen: !!prot }, outputs: { id: prot ? prot.id || null : null, hash: prot ? prot.hash || null : null, deviations: prot && prot.deviations ? prot.deviations.length : 0, late: prot ? !!prot.late : null }, config: {}, at: prot ? prot.frozenAt || null : null },
      { key: 'search', label: 'Search space', calc: 'engine.sweep / diligence.searchLedger', status: ctx.dof && ctx.dof.unknown ? 'warn' : 'pass',
        inputs: { family: r.family, gridN: cfg.gridN ?? null }, outputs: { variants: r.N, unknownDimensions: ctx.dof ? ctx.dof.unknown : null, declaredEntries: ctx.ledger ? ctx.ledger.declarations.length : 0 },
        config: { metric: r.metric, rebalance: cfg.rebalance ?? 1, costBps: cfg.costBps ?? 0, longShort: cfg.longShort !== false }, at: ctx.at || null },
      { key: 'variants', label: 'Variants', calc: 'stats.effectiveTrialsV2', status: 'info',
        inputs: { N: r.N }, outputs: { effAggressive: f(r.eff.aggressive), effCentral: f(r.eff.central), effConservative: f(r.eff.conservative) }, config: {}, at: ctx.at || null },
      { key: 'winner', label: 'Winner', calc: 'engine.analyze (in-sample ranking)', status: 'info',
        inputs: { metric: r.metric, nIS: r.split.nIS }, outputs: { label: r.winner.label, srAnn: f(r.winner.is.srAnn), naivePSR: f(r.psr0) }, config: {}, at: ctx.at || null },
      { key: 'correction', label: 'Selection correction', calc: 'stats.dsrExact, realityCheckSPA, stepdownBootstrap, bootstrapHaircut', status: r.dsr.central.dsr >= 0.95 && !(r.agreement && r.agreement.disagree) ? 'pass' : r.dsr.central.dsr >= 0.5 ? 'warn' : 'fail',
        inputs: { effCentral: f(r.eff.central), B: r.bootstrap.B, block: r.bootstrap.block, seed: r.bootstrap.seed }, outputs: { dsr: f(r.dsr.central.dsr), rc: f(r.rc.p), spa: f(r.spa.pConsistent), stepdown: f(r.stepdown ? r.stepdown.pWinner : null), agreement: r.agreement ? r.agreement.state : null }, config: {}, at: ctx.at || null },
      { key: 'robustness', label: 'Robustness', calc: 'stats.cscv, pboComparison, research.landscape', status: both ? (both.pbo < 0.4 && !r.pboCompare.disagree ? 'pass' : both.pbo < 0.5 ? 'warn' : 'fail') : 'warn',
        inputs: { S: r.cscv.S, purge: r.pboCompare ? r.pboCompare.purge : null, embargo: r.pboCompare ? r.pboCompare.embargo : null }, outputs: { pbo: f(r.cscv.pbo), pboPurgedEmbargoed: both ? f(both.pbo) : null, landscape: r.landscape ? r.landscape.cls : null, metricAgreement: f(r.metricAgreement) }, config: {}, at: ctx.at || null },
      { key: 'redteam', label: 'Red team', calc: 'engine.redTeam', status: rt ? (rt.counts.fail ? 'fail' : rt.counts.warn ? 'warn' : 'pass') : 'pending',
        inputs: { attacks: rt ? rt.tests.length : 0 }, outputs: rt ? { pass: rt.counts.pass, warn: rt.counts.warn, fail: rt.counts.fail } : { run: false }, config: {}, at: rt ? rt.at || null : null },
      { key: 'lockbox', label: 'Lockbox', calc: 'engine.analyze (lockbox slice) / lockbox confirmation', status: r.lockbox.sealed ? 'pending' : r.lockbox.srAnn > 0 ? 'pass' : 'fail',
        inputs: { periods: r.split.nLock }, outputs: { sealed: r.lockbox.sealed, dataHash: r.lockbox.preview ? r.lockbox.preview.dataHash : null, srAnn: r.lockbox.sealed ? null : f(r.lockbox.srAnn) }, config: {}, at: ctx.lockboxAt || null },
      { key: 'oos', label: 'Out-of-sample', calc: 'stats.psr on unseen data', status: r.oos ? (r.unseen && r.unseen.psr0 >= 0.95 ? 'pass' : r.oos.srAnn > 0 ? 'warn' : 'fail') : 'fail',
        inputs: { nOOS: r.split.nOOS }, outputs: { srAnn: r.oos ? f(r.oos.srAnn) : null, unseenPSR: r.unseen ? f(r.unseen.psr0) : null, years: r.unseen ? f(r.unseen.years) : null }, config: {}, at: ctx.at || null },
      { key: 'verdict', label: 'Final verdict', calc: 'verdict.evaluate', status: vd ? (vd.epistemic.key === 'skill' ? 'pass' : vd.epistemic.key === 'against' ? 'fail' : 'warn') : 'pending',
        inputs: { rules: vd && vd.rules ? vd.rules.length : null }, outputs: { state: vd ? vd.epistemic.key : null, epistemic: vd ? vd.epistemic.label : null, label: vd ? vd.label : null, confidence: vd ? (vd.confidence && vd.confidence.level) || vd.confidence || null : null }, config: { methodology: r.methodology, version: r.version }, at: ctx.at || null },
    ];
    let prev = '';
    for (const n of nodes) {
      const { at, ...hashed } = n;
      n.parentHash = prev || null;
      n.hash = S.sha256(prev + stable(hashed));
      prev = n.hash;
    }
    return { nodes, rootHash: nodes[0].hash, finalHash: prev, note: 'Each node hash = SHA-256(parent hash + canonical node content, timestamps excluded). Changing any upstream input changes every hash below it.' };
  }

  // -------------------------------------------------------- model risk ----

  const money = v => !v ? 'no tested capital' : v >= 1e9 ? '$' + +(v / 1e9).toFixed(1) + 'bn' : v >= 1e6 ? '$' + +(v / 1e6).toFixed(1) + 'm' : '$' + Math.round(v / 1e3) + 'k';
  const MODEL_RISK_STATEMENT = 'The framework evaluates research credibility. It cannot guarantee future profitability or eliminate model risk.';
  /** Eight model-risk items with the assumption, what is computed here, and how badly the result depends on it. */
  function modelRisk(r, ctx = {}) {
    const out = [], add = (key, label, severity, assumption, here, depends) => out.push({ key, label, severity, assumption, here, depends });
    const e = r.eff, lo = r.dsr.aggressive.dsr, hi = r.dsr.conservative.dsr;
    add('dependence', 'Return dependence', r.bootstrap.block > 5 ? 'medium' : 'low', 'Returns are weakly dependent; the stationary bootstrap with mean block length ⌈T^⅓⌉ captures it.', `Block length ${r.bootstrap.block}, B = ${r.bootstrap.B}.`, 'Long memory or regime persistence beyond the block length makes bootstrap p-values too small.');
    add('trials', 'Effective number of trials', (lo >= 0.95) !== (hi >= 0.95) ? 'high' : 'low', 'Correlated variants are equivalent to fewer independent trials; three estimators bracket it.', `N_eff ${e.aggressive.toFixed(1)}–${e.conservative.toFixed(1)}; DSR ${pct(hi)}–${pct(lo)}.`, (lo >= 0.95) !== (hi >= 0.95) ? 'The significance conclusion changes within the bracket.' : 'The conclusion is the same across the bracket.');
    const cm = r.costModel || {};
    add('costs', 'Transaction costs', !r.costs ? 'medium' : r.costs.breakEvenDSR && (r.costs.breakEvenDSR.below || r.costs.breakEvenDSR.at < 2 * (r.costs.currentBps || 0) + 5) ? 'high' : 'low', cm.regime === 'dynamic' ? 'Dynamic model: commission, fees, half-spread, slippage, square-root impact, financing and borrow.' : cm.regime === 'static' ? 'Static per-unit-turnover model with a fixed participation rate.' : 'A single linear cost per unit of turnover.',
      r.costs ? `Effective ${(r.costs.currentBps || 0).toFixed(1)} bps; DSR significance lost ${r.costs.breakEvenDSR.below ? 'even at zero cost' : Number.isFinite(r.costs.breakEvenDSR.at) ? `near ${r.costs.breakEvenDSR.at.toFixed(0)} bps` : 'at no tested level'}.` : 'Uploaded returns assumed net.', 'Real costs vary with volatility, size and venue; they are inputs, not measurements.');
    const cap = r.capacity;
    add('impact', 'Market impact & capacity', !cap ? 'medium' : cap.zeroSharpeCapital && cap.zeroSharpeCapital <= 10 * cap.baseCapital ? 'high' : 'low', 'Square-root impact law k·σ·√(participation) with the stated ADV; constant liquidity.',
      cap ? `Modelled Sharpe halves near ${money(cap.halfSharpeCapital)}; reaches zero near ${money(cap.zeroSharpeCapital)}.` : 'Not modelled for uploaded returns.', 'Liquidity dries up in stress, exactly when large trades are needed.');
    const pc = r.pboCompare;
    add('validation', 'Validation structure', pc && pc.disagree ? 'high' : 'low', 'Contiguous CSCV blocks; purge and embargo remove serial leakage across block edges.', pc ? `PBO ${pct(pc.range[0])}–${pct(pc.range[1])} across four designs (purge ${pc.purge}, embargo ${pc.embargo}).` : '—', pc && pc.disagree ? 'Validation methodology changes the conclusion.' : 'The conclusion is the same across designs.');
    const w = (r.report.warnings || []).length, er = (r.report.errors || []).length;
    add('data', 'Data quality', er ? 'high' : w ? 'medium' : 'low', 'Prices are correct, adjusted, survivorship-free and point-in-time.', `${er} errors, ${w} warnings from validation.`, 'Validation cannot detect survivorship bias or restated data.');
    add('regimes', 'Regime definition', r.regimes ? 'medium' : 'low', 'Causal regimes from trailing trend, volatility and drawdown of the market proxy.', r.regimes ? `${r.regimes.table.length} regime rows evaluated.` : 'No market proxy (uploaded variants).', 'Other regime definitions can give different answers; regimes are descriptive.');
    add('bootstrap', 'Bootstrap assumptions', r.bootstrap.B < 500 ? 'medium' : 'low', 'Resampling the observed history represents the null distribution of the best variant.', `B = ${r.bootstrap.B}, seed ${r.bootstrap.seed}.`, 'Resampling cannot create market states that never happened.');
    return { rows: out, statement: MODEL_RISK_STATEMENT, high: out.filter(x => x.severity === 'high').length };
  }

  return { SCORES, SCORE_RULES, SCORE_LABELS, scores, explainChange, UNKNOWN_CHOICES, DOF_ITEMS, degreesOfFreedom, provenance, convince, credibility, auditChecklist, pipeline,
    migrateDeclared, searchLedger, COVERAGE_WARNING, DECLARED_LABEL, COMPLEXITY_STATEMENT, evidenceMatrix, MATRIX_LEVELS, SCORE_NOTE, lineage, modelRisk, MODEL_RISK_STATEMENT, stable };
});
