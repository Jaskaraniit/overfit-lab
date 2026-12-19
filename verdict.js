/*
 * verdict.js — the transparent verdict engine.
 *
 * Every threshold is a named constant below, shown in the app and the report.
 * decide() returns the verdict, the rule that fired, and every condition with
 * its value, threshold and pass/fail so the reasoning can be audited.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFVerdict = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const THRESHOLDS = {
    dsr: 0.95,          // deflated Sharpe probability needed to call the Sharpe significant
    dsrLuck: 0.5,       // below this (central N_eff) the winner is no better than the luck benchmark
    pTest: 0.05,        // family-wise p-value needed (SPA consistent, bootstrap max-statistic)
    pLuck: 0.10,        // above this, the bootstrap tests see nothing beyond selection
    pbo: 0.5,           // PBO at or above this: selection among variants adds no value out of sample
    metricAgreement: 0.75, // share of the 4 selection metrics whose winner keeps DSR >= 95% (3 of 4).
                           // Not 100%: CAGR rewards leverage and can disagree for reasons unrelated
                           // to skill; requiring unanimity let one metric veto (v2 rule).
    against: 0.05,      // unseen-data PSR(0) below this counts as evidence against the claim
  };

  const LABELS = {
    survives: 'Survives',
    fragile: 'Some evidence, but fragile',
    unproven: 'Not proven',
    luck: 'Most likely luck',
  };

  const pct = v => (v * 100).toFixed(1) + '%';
  const p3 = v => v < 0.001 ? '<0.001' : v.toFixed(3);

  function decide(e) {
    const T = THRESHOLDS;
    const lb = e.lockbox || { sealed: true };
    const failedChecks = (e.checks || []).filter(c => c.status === 'fail');
    const rules = [
      { id: 'dsr_central', label: 'Deflated Sharpe, central trial count', value: pct(e.dsrCentral), need: '≥ ' + pct(T.dsr), pass: e.dsrCentral >= T.dsr },
      { id: 'dsr_conservative', label: 'Deflated Sharpe, conservative trial count', value: pct(e.dsrConservative), need: '≥ ' + pct(T.dsr), pass: e.dsrConservative >= T.dsr },
      { id: 'spa', label: 'Hansen SPA (consistent) p-value', value: p3(e.spaP), need: '≤ ' + T.pTest, pass: e.spaP <= T.pTest },
      { id: 'boot', label: 'Bootstrap max-Sharpe p-value', value: p3(e.bootP), need: '≤ ' + T.pTest, pass: e.bootP <= T.pTest },
      { id: 'pbo', label: 'Probability of backtest overfitting', value: pct(e.pbo), need: '< ' + pct(T.pbo), pass: e.pbo < T.pbo },
      { id: 'metrics', label: 'Selection metrics whose winner stays significant', value: pct(e.metricAgreement), need: '≥ ' + pct(T.metricAgreement), pass: e.metricAgreement >= T.metricAgreement },
      { id: 'oos', label: 'Out-of-sample Sharpe of the winner', value: e.oosSR === null ? 'none' : e.oosSR.toFixed(2), need: '> 0', pass: e.oosSR !== null && e.oosSR > 0 },
      { id: 'lockbox', label: 'Lockbox Sharpe of the winner', value: lb.sealed ? 'sealed' : lb.srAnn.toFixed(2), need: '> 0, opened once', pass: lb.sealed ? null : lb.srAnn > 0 },
      { id: 'methods', label: 'Multiple-testing methods agree', value: e.methodsDisagree === undefined ? 'n/a' : e.methodsDisagree ? 'disagree' : 'agree', need: 'no material disagreement', pass: e.methodsDisagree === undefined ? null : !e.methodsDisagree },
      { id: 'pbo_purged', label: 'PBO conclusion survives purging and embargo', value: e.pboPurged === undefined ? 'n/a' : pct(e.pboPurged) + (e.pboDisagree ? ' (conclusion changes)' : ''), need: '< ' + pct(T.pbo) + ' under every design', pass: e.pboPurged === undefined ? null : (e.pboPurged < T.pbo && !e.pboDisagree) },
      { id: 'checks', label: 'Data and leakage checks', value: failedChecks.length ? failedChecks.length + ' failed' : 'none failed', need: 'none failed', pass: failedChecks.length === 0 },
    ];
    const r = Object.fromEntries(rules.map(x => [x.id, x.pass]));
    let key, fired, provisional = false;
    if (!r.checks) {
      key = 'unproven';
      fired = 'A data or leakage check failed, so no claim about skill can be made until it is fixed: ' + failedChecks.map(c => c.title).join('; ') + '.';
    } else if (e.dsrCentral < T.dsrLuck && e.spaP > T.pLuck && e.bootP > T.pLuck) {
      key = 'luck';
      fired = `Deflated Sharpe below ${pct(T.dsrLuck)} and both bootstrap tests above p = ${T.pLuck}: the best of this many variants would look this good with no skill at all.`;
    } else if (r.dsr_central && r.dsr_conservative && r.spa && r.boot && r.pbo && r.metrics && r.oos && r.lockbox !== false && r.methods !== false && r.pbo_purged !== false) {
      key = 'survives';
      provisional = lb.sealed;
      fired = lb.sealed
        ? 'Every in-sample and out-of-sample condition passed. The lockbox is still sealed, so this verdict is provisional until it is opened once.'
        : 'Every condition passed, including the single opening of the lockbox.';
    } else if (r.dsr_central || r.spa || r.boot) {
      key = 'fragile';
      const failed = rules.filter(x => x.pass === false).map(x => x.label.toLowerCase());
      fired = 'There is evidence beyond selection luck, but it does not survive: ' + failed.join('; ') + '.';
    } else {
      key = 'unproven';
      fired = `Neither the deflated Sharpe (central) nor the bootstrap tests reach significance, but the result is not clearly explained by luck either.`;
    }
    // Epistemic status: exactly three fundamental states. A fragile edge is
    // INSUFFICIENT evidence (some evidence beyond luck, not enough to trust).
    const u = e.unseen;
    let epistemic;
    const disagreeNote = e.methodsDisagree ? ' The multiple-testing methods disagree, which lowers confidence.' : '';
    if (key === 'survives') epistemic = { key: 'skill', label: 'Evidence of skill', text: 'The evidence survives selection, robustness and unseen-data checks, and the multiple-testing methods agree.' };
    else if (key === 'luck' || (u && u.psr0 < T.against)) epistemic = { key: 'against', label: 'Evidence against',
      text: (key === 'luck' ? 'Selection alone explains the result' : 'Unseen data contradicts the result') + (u && u.psr0 < T.against ? ` and unseen data is significantly negative (PSR ${pct(u.psr0)})` : '') + '. This is evidence against the claimed skill, not proof that no edge exists.' };
    else if (key === 'fragile') epistemic = { key: 'insufficient', label: 'Insufficient evidence', partial: true,
      text: 'Some evidence beyond selection luck, but it does not survive every check, so it is not enough to trust.' + disagreeNote };
    else epistemic = { key: 'insufficient', label: 'Insufficient evidence', partial: false, text: 'I don\'t know: the data cannot separate skill from luck at this sample size and search size.' + disagreeNote };
    // v4.1: confidence in the verdict itself. Starts HIGH for a definite outcome and drops one level for each
    // reason the conclusion depends on a modelling choice. Confidence is a qualitative label, not a probability.
    const reasons = [];
    if (e.methodsDisagree) reasons.push('The multiple-testing methods (DSR, Reality Check, SPA, step-down) disagree.');
    if (e.pboDisagree) reasons.push('Validation methodology changes the conclusion (PBO with and without purging/embargo).');
    if (e.dsrCentral !== undefined && e.dsrConservative !== undefined && (e.dsrCentral >= T.dsr) !== (e.dsrConservative >= T.dsr)) reasons.push('The deflated Sharpe crosses 95% within the effective-trials bracket.');
    if (e.declaredChanges) reasons.push('Counting the user-declared search would change the significance conclusion.');
    if (e.costFragile) reasons.push('Significance is lost within twice the assumed transaction cost.');
    if (provisional) reasons.push('The lockbox is still sealed.');
    if (epistemic.key === 'insufficient' && !epistemic.partial) reasons.push('Neither significance nor evidence against.');
    if (epistemic.key === 'against' && key !== 'luck') reasons.push('The in-sample rules do not point to luck; only the unseen data is against the claim.');
    const LEVELS = ['HIGH', 'MODERATE', 'LOW'];
    const confidence = { level: LEVELS[Math.min(2, reasons.length)], reasons, note: 'Confidence in this verdict, not a probability that the strategy works.' };
    epistemic.confidence = confidence.level;
    return { key, label: LABELS[key], provisional, fired, rules, thresholds: T, epistemic, confidence };
  }

  /** Add a reason to a verdict's confidence (e.g. declared search that changes the conclusion) and recompute the level. */
  function addConfidenceReason(conf, reason) {
    if (!conf || conf.reasons.includes(reason)) return conf;
    const reasons = [...conf.reasons, reason];
    return { ...conf, reasons, level: ['HIGH', 'MODERATE', 'LOW'][Math.min(2, reasons.length)] };
  }

  return { THRESHOLDS, LABELS, decide, addConfidenceReason };
});
