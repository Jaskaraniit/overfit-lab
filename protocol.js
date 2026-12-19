/*
 * protocol.js — research-process accountability.
 *
 *   freezeProtocol / compareProtocol   pre-registration: hash a protocol before
 *                                      research, compare it with what was run
 *   searchBudget                       known (ledger) / declared (researcher) /
 *                                      unknown search, and what each does to N
 *   evidenceScores                     documented 0-100 component scores
 *   auditVerdict                       PASS / CONDITIONAL / FAIL for the process
 *   recordIntegrity                    hash check of an exported experiment record
 *
 * Pure functions; depends on stats.js.
 */
(function (root, factory) {
  const S = (typeof module === 'object' && module.exports) ? require('./stats.js') : root.OFStats;
  const api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFProtocol = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  const canon = v => {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    // keys whose value is undefined are skipped, exactly as JSON.stringify does, so a record hashes the same after a JSON round trip
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v);
  };

  /** Protocol fields that matter for comparison, derived from an engine config. */
  function protocolSpec(cfg, datasetHash, grid, dataset) {
    const syn = cfg.source === 'synthetic', up = cfg.source === 'variants';
    return {
      dataset: datasetHash,
      source: cfg.source,
      period: syn ? { inSampleYears: cfg.years, outOfSampleYears: cfg.oosYears, lockboxYears: cfg.lockYears }
        : { outOfSampleShare: cfg.oosFrac, lockboxShare: cfg.lockFrac },
      dateRange: dataset ? (dataset.start && dataset.end ? `${dataset.start} → ${dataset.end}` : `${dataset.rows} periods`) : undefined,
      universe: up ? 'uploaded variant columns' : syn ? { simulatedAssets: cfg.assets || 1, correlation: (cfg.assets || 1) > 1 ? cfg.assetCorr : null } : (dataset && dataset.assets ? dataset.assets : 'uploaded prices'),
      family: up ? 'uploaded' : cfg.family,
      parameterRanges: grid ? { x: grid.xs, y: grid.ys } : (cfg.family === 'all' ? 'every family, grid ' + cfg.gridN : 'uploaded columns'),
      selectionMetric: cfg.metric,
      costBps: up ? null : cfg.costBps,
      positions: up ? null : (cfg.longShort === false ? 'long/flat' : 'long/short'),
      portfolio: up ? null : { assets: cfg.assets || 1, weighting: cfg.weighting || 'equal' },
      rebalance: up ? null : (cfg.rebalance > 1 ? `every ${cfg.rebalance} periods` : 'every period: signal at the close, trade at the next close'),
      validation: `CSCV S=${cfg.S ?? 14} (standard, purged and embargoed); stationary bootstrap B=${cfg.B ?? 500}`,
      lockbox: syn ? `${cfg.lockYears} years, opened once` : `${Math.round((cfg.lockFrac ?? 0.15) * 100)}% of the sample, opened once`,
      evaluation: 'out-of-sample Sharpe of the in-sample winner, then one lockbox evaluation',
      // v4.1 fields (absent in older protocols, which then report them as 'not frozen', never as deviations).
      executionModel: up ? null : cfg.costModel ? Object.fromEntries(Object.keys(cfg.costModel).sort().map(k => [k, cfg.costModel[k]])) : 'linear',
      purgeEmbargo: cfg.purge != null || cfg.embargo != null ? { purge: cfg.purge ?? 'default', embargo: cfg.embargo ?? 'default' } : 'defaults (⌈T^⅓⌉, ⌈1% of T⌉)',
      signals: cfg.source === 'prices' && cfg.signalsCsv ? { lag: cfg.signalLag ?? 1 } : undefined,
    };
  }

  /** Freeze a protocol: returns {id, hash, spec, hypotheses, frozenAt}. */
  function protocolBody(spec, hypotheses, criteria) {
    const body = { spec, hypotheses: String(hypotheses || '').trim() };
    if (criteria !== undefined && String(criteria).trim()) body.criteria = String(criteria).trim();
    return body;
  }
  /** Freeze a protocol: returns {id, hash, spec, hypotheses, criteria, frozenAt}. criteria = the researcher's own evaluation criteria (hashed, not compared). */
  function freezeProtocol(spec, hypotheses, frozenAt, criteria) {
    const body = protocolBody(spec, hypotheses, criteria);
    const hash = S.sha256(canon(body));
    return { id: 'PR-' + hash.slice(0, 10).toUpperCase(), hash, spec, hypotheses: body.hypotheses, criteria: body.criteria, frozenAt };
  }

  function verifyProtocol(p) { return S.sha256(canon(protocolBody(p.spec, p.hypotheses, p.criteria))) === p.hash; }

  const FIELD_LABELS = { dataset: 'Dataset', source: 'Data source', period: 'Sample periods', dateRange: 'Date range', universe: 'Universe', family: 'Strategy family', parameterRanges: 'Parameter ranges',
    selectionMetric: 'Selection metric', costBps: 'Transaction costs', positions: 'Positions', portfolio: 'Portfolio construction', rebalance: 'Rebalancing', validation: 'Validation method', lockbox: 'Lockbox period', evaluation: 'Evaluation rule',
    executionModel: 'Execution model', purgeEmbargo: 'Purge & embargo', signals: 'External signals' };

  /**
   * Compare a frozen protocol with the actual research.
   * lockbox: {opens, openedByOther} from the ledger.
   * priorExperiments: experiments on the dataset recorded before the protocol was frozen.
   */
  function compareProtocol(protocol, actualSpec, lockbox, priorExperiments) {
    const rows = Object.keys(FIELD_LABELS).map(k => {
      if (protocol.spec[k] === undefined && actualSpec[k] === undefined) return null;
      if (protocol.spec[k] === undefined) return { field: k, label: FIELD_LABELS[k], status: 'not frozen', protocol: '(not part of this protocol)', actual: actualSpec[k] };
      const same = canon(protocol.spec[k]) === canon(actualSpec[k]);
      return { field: k, label: FIELD_LABELS[k], status: same ? 'unchanged' : 'changed', protocol: protocol.spec[k], actual: actualSpec[k] };
    }).filter(Boolean);
    const lb = lockbox || { opens: 0 };
    rows.push({ field: 'lockbox', label: 'Lockbox', status: lb.opens === 0 ? 'untouched' : lb.opens === 1 && !lb.openedByOther ? 'opened once' : 'reused',
      protocol: 'sealed until final evaluation', actual: lb.opens === 0 ? 'sealed' : `opened ${lb.opens} time${lb.opens > 1 ? 's' : ''}${lb.openedByOther ? ' (by a different configuration)' : ''}` });
    rows.push({ field: 'integrity', label: 'Protocol hash', status: verifyProtocol(protocol) ? 'unchanged' : 'changed', protocol: protocol.hash.slice(0, 16), actual: verifyProtocol(protocol) ? 'matches content' : 'content altered after freezing' });
    rows.push({ field: 'timing', label: 'Frozen before research', status: (priorExperiments || 0) === 0 ? 'unchanged' : 'late', protocol: 'before the first search',
      actual: priorExperiments ? `${priorExperiments} search${priorExperiments > 1 ? 'es' : ''} on this dataset predate the protocol` : 'no earlier searches recorded' });
    const deviations = rows.filter(r => r.status === 'changed' || r.status === 'reused');
    return { rows, deviations, ok: deviations.length === 0, late: (priorExperiments || 0) > 0 };
  }

  // -------------------------------------------------------- search budget --

  /** Researcher decisions that can be declared, with help text. */
  const DECISIONS = [
    ['families', 'Strategy families tried', 'Distinct strategy ideas (e.g. momentum, carry, mean reversion) tried before this one.'],
    ['lookbacks', 'Lookback choices', 'Alternative lookback windows considered beyond the grid recorded here.'],
    ['entryRules', 'Entry rules', 'Alternative entry conditions considered.'],
    ['exitRules', 'Exit rules', 'Alternative exit or stop rules considered.'],
    ['thresholds', 'Thresholds', 'Alternative signal thresholds considered beyond the grid.'],
    ['metrics', 'Selection metrics', 'Metrics you used to choose a winner at any point.'],
    ['costs', 'Cost assumptions', 'Cost levels you looked at before settling.'],
    ['universes', 'Universes', 'Asset universes or data sets tried.'],
    ['rebalance', 'Rebalance schedules', 'Rebalancing frequencies tried.'],
    ['reopt', 'Re-optimisation schedules', 'Walk-forward or re-fitting schedules tried.'],
    ['periods', 'Time periods', 'Alternative sample start / end dates or in-sample lengths tried.'],
    ['portfolio', 'Portfolio construction', 'Long/short, long-only or other position rules tried.'],
    ['weighting', 'Weighting schemes', 'Equal, volatility, optimised or other weightings tried.'],
    ['validation', 'Validation methods', 'Alternative validation set-ups (splits, folds, block lengths) looked at.'],
    ['oos', 'Out-of-sample choices', 'Alternative out-of-sample or holdout periods looked at.'],
  ];

  /**
   * Search budget.
   * known:    {configs, variants} from the ledger for this dataset (includes this run).
   * declared: {extraVariants, <decision>: alternatives (>= 1)} from the researcher, or null.
   * The multiplicative total assumes every declared alternative was crossed with every
   * other one (an upper bound); the additive total assumes the declared variants
   * were tested once each (a lower bound). Effective trials are scaled by the
   * current run's ratio N_eff/N, which assumes the undisclosed search was as
   * redundant as the recorded one.
   */
  function searchBudget(known, declared, current) {
    const ratio = current.N > 0 ? current.nEff / current.N : 1;
    const mult = declared ? DECISIONS.reduce((a, [k]) => a * Math.max(1, Math.round(+declared[k] || 1)), 1) : 1;
    const extra = declared ? Math.max(0, Math.round(+declared.extraVariants || 0)) : 0;
    const knownN = Math.max(current.N, known.variants || 0);
    const lower = knownN + extra;
    const upper = knownN * mult + extra;
    return {
      known: { configs: known.configs || 1, variants: knownN, nEff: Math.max(1, knownN * ratio) },
      declared: declared ? { multiplier: mult, extraVariants: extra, lower, upper, nEffLower: Math.max(1, lower * ratio), nEffUpper: Math.max(1, upper * ratio) } : null,
      ratio, decisions: DECISIONS,
    };
  }

  // ------------------------------------------------------ evidence scores --

  const SCORE_RULES = {
    selection: 'Evidence on a log scale: 100 × min(1, −log10(p) / 3) with p = median of { 1 − DSR (central N), SPA p, bootstrap max-Sharpe p }. 43 is the 5% significance level, 67 is 1%, 100 is 0.1% or better. Not a probability of skill.',
    oos: 'Same log scale applied to p = 1 − PSR(0) of the winner on all unseen data evaluated so far (out-of-sample, plus the lockbox once opened). 0 if there is no unseen period.',
    robustness: 'Red-team results when available: 100 × (passes + ½ warnings) / applicable attacks. Before the red team runs: mean of the parameter-stability score and 100 × metric agreement.',
    integrity: '100 − 40 per failed data or leakage check − 10 per warning (floor 0).',
    reproducibility: '100 if a re-run in this session reproduced the result digest exactly, 0 if it differed, 50 while unverified.',
    disclosure: 'Starts at 100. −40 without a frozen protocol (−20 if frozen after research began), −15 per protocol deviation, −20 without a search declaration, −5 per extra configuration on this dataset beyond the first (max −30). Floor 0.',
  };

  function evidenceScores(r, ctx = {}) {
    const med = a => S.quantile(a, 0.5);
    const logScore = pv => Math.round(100 * Math.min(1, Math.max(0, -Math.log10(Math.max(pv, 1e-12)) / 3)));
    const selection = logScore(med([1 - r.dsr.central.dsr, r.spa.pConsistent, r.haircut.bootstrap.pAdj]));
    const oos = r.unseen ? logScore(1 - r.unseen.psr0) : 0;
    let robustness;
    if (ctx.redTeam && ctx.redTeam.tests) {
      const app = ctx.redTeam.tests.filter(t => t.status !== 'n/a');
      robustness = app.length ? Math.round(100 * app.reduce((a, t) => a + (t.status === 'pass' ? 1 : t.status === 'warn' ? 0.5 : 0), 0) / app.length) : 0;
    } else {
      const parts = [r.landscape ? r.landscape.score : null, 100 * r.metricAgreement].filter(v => v !== null && Number.isFinite(v));
      robustness = parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
    }
    const fails = r.checks.filter(c => c.status === 'fail').length, warns = r.checks.filter(c => c.status === 'warn').length;
    const integrity = Math.max(0, 100 - 40 * fails - 10 * warns);
    const reproducibility = ctx.reproduced === true ? 100 : ctx.reproduced === false ? 0 : 50;
    let disclosure = 100;
    if (!ctx.protocol) disclosure -= 40;
    else { if (ctx.protocol.late) disclosure -= 20; disclosure -= 15 * (ctx.protocol.deviations || 0); }
    if (!ctx.declared) disclosure -= 20;
    disclosure -= Math.min(30, 5 * Math.max(0, (ctx.configs || 1) - 1));
    disclosure = Math.max(0, disclosure);
    return { selection, oos, robustness, integrity, reproducibility, disclosure, rules: SCORE_RULES };
  }

  // --------------------------------------------------------- audit verdict --

  /**
   * Audit of the research PROCESS (not of the edge).
   * FAIL: failed data/leakage/lockbox checks, reproduction mismatch, protocol
   *   deviations, altered protocol or record.
   * CONDITIONAL: anything unverifiable or incomplete (no protocol, protocol frozen
   *   late, no search declaration, lockbox still sealed, reproduction not yet
   *   verified, check warnings).
   * PASS: none of the above.
   */
  function auditVerdict(a) {
    const fail = [], cond = [];
    for (const c of a.checks || []) { if (c.status === 'fail') fail.push(c.title); else if (c.status === 'warn') cond.push(c.title); }
    if (a.reproduced === false) fail.push('Re-running the experiment did not reproduce its recorded digest');
    else if (a.reproduced !== true) cond.push('Reproducibility not yet verified in this session');
    if (a.recordIntegrity === false) fail.push('The exported record does not match its integrity hash');
    if (!a.protocol) cond.push('No pre-registered protocol');
    else {
      if (a.protocol.deviations && a.protocol.deviations.length) fail.push('Deviations from the protocol: ' + a.protocol.deviations.map(d => d.label.toLowerCase()).join(', '));
      if (a.protocol.late) cond.push('Protocol frozen after research on this dataset had begun');
    }
    if (!a.declared) cond.push('Search beyond this tool has not been declared');
    if (a.lockboxSealed) cond.push('Lockbox still sealed: the final test has not been run');
    const verdict = fail.length ? 'FAIL' : cond.length ? 'CONDITIONAL' : 'PASS';
    return { verdict, fail, conditions: cond };
  }

  /** Integrity of an exported record: hash of the record without its integrity field. */
  function recordHash(record) { const { integrity, ...rest } = record; return S.sha256(canon(rest)); }
  function recordIntegrity(record) { return !!record && typeof record.integrity === 'string' && recordHash(record) === record.integrity; }

  return { canon, protocolSpec, freezeProtocol, verifyProtocol, compareProtocol, DECISIONS, searchBudget, SCORE_RULES, evidenceScores, auditVerdict, recordHash, recordIntegrity };
});
