/*
 * data.js — CSV loading and data-safety validation.
 *
 * Principle: suspicious data is never fixed silently. Every finding is reported
 * as an error (analysis refused) or a warning (analysis runs, finding shown in
 * the report). The one transformation applied — reordering a strictly
 * descending file — is itself reported as a warning.
 */
(function (root, factory) {
  const S = (typeof module === 'object' && module.exports) ? require('./stats.js') : root.OFStats;
  const api = factory(S);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OFData = api;
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';

  const MAX_SHOWN = 6;
  const rowsText = rows => rows.slice(0, MAX_SHOWN).join(', ') + (rows.length > MAX_SHOWN ? ` and ${rows.length - MAX_SHOWN} more` : '');

  /** Normalise text so the hash ignores line-ending and trailing-space differences. */
  function normaliseText(text) {
    return String(text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  }
  function datasetHash(text) { return S.sha256(normaliseText(text)); }

  /**
   * Parse CSV text. Detects separator (, ; tab), quoted fields, header row,
   * numeric and date columns. Never throws on content; returns `problems`.
   */
  function parseCSV(text) {
    const lines = normaliseText(text).split('\n');
    const nonEmpty = [];
    lines.forEach((l, i) => { if (l.trim() !== '') nonEmpty.push([l, i + 1]); });
    if (nonEmpty.length === 0) return { empty: true, header: [], body: [], lineNo: [], numeric: [], dateCol: -1, sep: ',' };
    const first = nonEmpty[0][0];
    const sep = [',', ';', '\t'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
    const split = l => {
      const out = []; let cur = '', q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      out.push(cur.trim());
      return out;
    };
    let header = split(first);
    let bodyLines = nonEmpty.slice(1);
    const looksNumeric = header.every(h => h === '' || Number.isFinite(+h));
    if (looksNumeric) { bodyLines = nonEmpty; header = header.map((_, i) => 'col' + (i + 1)); }
    const body = bodyLines.map(([l]) => split(l));
    const lineNo = bodyLines.map(([, n]) => n);
    const ncol = header.length;
    const numeric = [];
    let dateCol = -1;
    for (let c = 0; c < ncol; c++) {
      let num = 0, dates = 0, filled = 0;
      for (const r of body) {
        const v = r[c];
        if (v === undefined || v === '') continue;
        filled++;
        if (Number.isFinite(+v)) num++;
        else if (!Number.isNaN(Date.parse(v))) dates++;
      }
      const isDateName = /^(date|time|timestamp|datetime|day)$/i.test(header[c]);
      if (dateCol < 0 && (dates >= Math.max(1, filled * 0.9) || (isDateName && dates + num > 0 && dates > 0))) dateCol = c;
      else if (num >= Math.max(1, filled * 0.9) && filled >= body.length * 0.5) numeric.push(c);
    }
    return { empty: false, header, body, lineNo, numeric, dateCol, sep };
  }

  /** Guess periods per year from timestamps (ms). */
  function inferPeriodsPerYear(ts) {
    if (ts.length < 3) return 252;
    const gaps = [];
    for (let i = 1; i < ts.length; i++) gaps.push(Math.abs(ts[i] - ts[i - 1]) / 864e5);
    gaps.sort((a, b) => a - b);
    const med = gaps[Math.floor(gaps.length / 2)];
    if (med <= 1.5) {
      const weekendGaps = gaps.filter(g => g >= 2.5 && g <= 3.5).length / gaps.length;
      return weekendGaps > 0.05 ? 252 : 365;
    }
    if (med <= 8) return 52;
    if (med <= 32) return 12;
    return 4;
  }
  const maxNormalGap = { 252: 5, 365: 2, 52: 10, 12: 35, 4: 100 };

  /** Timestamp checks shared by price and variant files. Mutates report. */
  function checkTimestamps(p, report, todayMs) {
    if (p.dateCol < 0) {
      report.warnings.push({ code: 'no_dates', msg: 'No date column found. Order, gaps, duplicates and future dates cannot be checked; rows are assumed to be in time order.' });
      return { ts: null, order: null };
    }
    const raw = p.body.map(r => r[p.dateCol]);
    const ts = raw.map(v => Date.parse(v));
    const bad = [];
    ts.forEach((t, i) => { if (!Number.isFinite(t)) bad.push(p.lineNo[i]); });
    if (bad.length) { report.errors.push({ code: 'bad_dates', msg: `Unreadable timestamps on line ${rowsText(bad)}.` }); return { ts: null, order: null }; }
    // Duplicates
    const seen = new Map(), dup = [];
    ts.forEach((t, i) => { if (seen.has(t)) dup.push(p.lineNo[i]); else seen.set(t, i); });
    if (dup.length) report.errors.push({ code: 'duplicate_timestamps', msg: `Duplicate timestamps on line ${rowsText(dup)}. Remove or aggregate them; Overfit Lab will not pick one for you.` });
    // Monotonicity
    let up = 0, down = 0;
    const breaks = [];
    for (let i = 1; i < ts.length; i++) {
      if (ts[i] > ts[i - 1]) up++; else if (ts[i] < ts[i - 1]) { down++; breaks.push(p.lineNo[i]); }
    }
    let order = Array.from(ts.keys());
    if (down > 0 && up > 0) {
      const minority = up >= down ? breaks : null;
      report.errors.push({ code: 'non_monotonic', msg: `Timestamps go backwards ${up >= down ? 'on line ' + rowsText(minority) : 'in a mostly descending file'}. Sort the file in time order first.` });
    } else if (down > 0 && up === 0) {
      order = order.reverse();
      report.warnings.push({ code: 'reversed', msg: 'Rows were in descending time order and have been reordered to ascending (no other change).' });
    }
    const sorted = order.map(i => ts[i]);
    // Future
    const fut = order.filter(i => ts[i] > todayMs).map(i => p.lineNo[i]);
    if (fut.length) report.errors.push({ code: 'future_timestamps', msg: `Timestamps in the future on line ${rowsText(fut)}: the file contains information that cannot exist yet.` });
    // Gaps
    const ppy = inferPeriodsPerYear(sorted);
    const lim = maxNormalGap[ppy] || 5;
    let gaps = 0, largest = 0;
    for (let i = 1; i < sorted.length; i++) {
      const g = (sorted[i] - sorted[i - 1]) / 864e5;
      if (g > lim) { gaps++; largest = Math.max(largest, g); }
    }
    if (gaps) report.warnings.push({ code: 'missing_timestamps', msg: `${gaps} gap${gaps > 1 ? 's' : ''} longer than ${lim} days for ${ppy}-a-year data (largest ${Math.round(largest)} days). Returns across a gap are treated as one period.` });
    report.info.push({ code: 'range', msg: `${sorted.length} rows from ${new Date(sorted[0]).toISOString().slice(0, 10)} to ${new Date(sorted[sorted.length - 1]).toISOString().slice(0, 10)}; frequency detected as ${ppy} periods a year.` });
    return { ts: sorted, order, ppy };
  }

  function emptyReport() { return { errors: [], warnings: [], info: [] }; }

  /**
   * Load a price file: one date column (optional) and one or more numeric
   * price columns (one per asset). Returns log returns per asset plus a
   * validation report. Analysis must not run if report.errors is non-empty.
   */
  function loadPrices(text, opts = {}) {
    const report = emptyReport();
    const hash = datasetHash(text);
    const today = opts.todayMs ?? Date.now();
    const p = parseCSV(text);
    if (p.empty) { report.errors.push({ code: 'empty', msg: 'The file is empty.' }); return { report, hash }; }
    if (p.body.length < 3) { report.errors.push({ code: 'too_short', msg: `Only ${p.body.length} data row${p.body.length === 1 ? '' : 's'}.` }); return { report, hash }; }
    if (!p.numeric.length) { report.errors.push({ code: 'no_numeric', msg: 'No numeric price column found.' }); return { report, hash }; }
    const cols = opts.columns ? p.numeric.filter(c => opts.columns.includes(p.header[c])) : p.numeric;
    const { ts, order, ppy } = checkTimestamps(p, report, today);
    const idx = order || Array.from(p.body.keys());
    const assets = [];
    for (const c of cols) {
      const name = p.header[c] || 'col' + (c + 1);
      const missing = [], nonPos = [];
      const px = idx.map(i => {
        const v = p.body[i][c];
        if (v === undefined || v === '' || !Number.isFinite(+v)) { missing.push(p.lineNo[i]); return NaN; }
        if (+v <= 0) nonPos.push(p.lineNo[i]);
        return +v;
      });
      if (missing.length) report.errors.push({ code: 'missing_values', msg: `${name}: missing or non-numeric prices on line ${rowsText(missing)}.` });
      if (nonPos.length) report.errors.push({ code: 'non_positive', msg: `${name}: zero or negative prices on line ${rowsText(nonPos)}. Prices must be positive (pass returns as a variant file instead).` });
      const lr = new Float64Array(Math.max(px.length - 1, 0));
      const jumps = [];
      let stale = 0, run = 0;
      for (let i = 1; i < px.length; i++) {
        lr[i - 1] = Math.log(px[i] / px[i - 1]);
        if (Math.abs(lr[i - 1]) > 0.5) jumps.push(p.lineNo[idx[i]]);
        if (px[i] === px[i - 1]) { run++; if (run === 10) stale++; } else run = 0;
      }
      if (!missing.length && !nonPos.length) {
        if (jumps.length) report.warnings.push({ code: 'extreme_moves', msg: `${name}: ${jumps.length} one-period move${jumps.length > 1 ? 's' : ''} beyond ±50% (log) on line ${rowsText(jumps)}. Check for unadjusted splits or bad ticks.` });
        if (stale) report.warnings.push({ code: 'stale_prices', msg: `${name}: ${stale} run${stale > 1 ? 's' : ''} of 10+ identical prices (stale or forward-filled data).` });
      }
      assets.push({ name, logRet: lr, n: px.length });
    }
    const n = assets[0] ? assets[0].n : 0;
    if (n < 250) report.errors.push({ code: 'insufficient', msg: `${n} observations. At least 250 are needed for a sweep with a lockbox; 750+ is advisable.` });
    else if (n < 750) report.warnings.push({ code: 'short_history', msg: `${n} observations is a short history; every test below has low power.` });
    return { report, hash, assets, ppy: opts.ppy || ppy || 252, dates: ts ? ts : null, header: p.header };
  }

  /**
   * Load a variant matrix: one column per strategy variant (returns, or equity
   * levels which are converted and reported), optional date column.
   */
  function loadVariants(text, opts = {}) {
    const report = emptyReport();
    const hash = datasetHash(text);
    const today = opts.todayMs ?? Date.now();
    const p = parseCSV(text);
    if (p.empty) { report.errors.push({ code: 'empty', msg: 'The file is empty.' }); return { report, hash }; }
    if (p.numeric.length < 2) { report.errors.push({ code: 'few_variants', msg: 'A variant file needs at least 2 numeric columns, one per strategy variant.' }); return { report, hash }; }
    const { order, ppy } = checkTimestamps(p, report, today);
    const idx = order || Array.from(p.body.keys());
    const all = [];
    const missing = [];
    for (const i of idx) for (const c of p.numeric) {
      const v = p.body[i][c];
      if (v === undefined || v === '' || !Number.isFinite(+v)) missing.push(p.lineNo[i]); else all.push(+v);
    }
    if (missing.length) report.errors.push({ code: 'missing_values', msg: `Missing or non-numeric values on line ${rowsText([...new Set(missing)])}. Fill them explicitly (for example 0 for a flat day) rather than letting the tool guess.` });
    const sorted = all.slice().sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    const isLevels = sorted[0] > 0 && med > 0.5;
    if (isLevels) report.warnings.push({ code: 'levels', msg: 'Values look like equity or price levels (all positive, median above 0.5); converted to simple returns.' });
    const trials = [];
    for (const c of p.numeric) {
      const v = idx.map(i => +p.body[i][c]);
      let ret;
      if (isLevels) { ret = new Float64Array(v.length - 1); for (let i = 1; i < v.length; i++) ret[i - 1] = v[i] / v[i - 1] - 1; }
      else ret = Float64Array.from(v);
      const impossible = [];
      if (!isLevels) ret.forEach((r, i) => { if (r <= -1) impossible.push(p.lineNo[idx[i]]); });
      if (impossible.length) report.errors.push({ code: 'impossible_returns', msg: `${p.header[c]}: returns of −100% or worse on line ${rowsText(impossible)}.` });
      trials.push({ label: p.header[c], ret });
    }
    // Exact duplicates are reported: they are one bet, not several.
    const sig = new Map(); let dups = 0;
    for (const t of trials) { const k = S.sha256(Array.from(t.ret.slice(0, 400)).join(',')); if (sig.has(k)) dups++; else sig.set(k, 1); }
    if (dups) report.warnings.push({ code: 'duplicate_variants', msg: `${dups} variant column${dups > 1 ? 's are' : ' is'} identical to another; the effective-trials estimators count them once.` });
    const T = trials[0] ? trials[0].ret.length : 0;
    if (T < 120) report.errors.push({ code: 'insufficient', msg: `${T} observations per variant; at least 120 are needed.` });
    else if (T < 500) report.warnings.push({ code: 'short_history', msg: `${T} observations per variant is short; every test below has low power.` });
    return { report, hash, trials, ppy: opts.ppy || ppy || 252, isLevels };
  }

  return { normaliseText, datasetHash, parseCSV, inferPeriodsPerYear, loadPrices, loadVariants };
});
