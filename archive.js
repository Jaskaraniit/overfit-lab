/*
 * archive.js — portable research archive (v4.1).
 *
 * A research archive is a plain ZIP (stored, uncompressed, so it can be read
 * with any unzip tool and by this file without dependencies) holding:
 *
 *   protocol.json          the frozen protocol, or {frozen:false}
 *   experiment.json        the experiment record (overfit-lab/experiment@4) with its own integrity hash
 *   search-ledger.json     observed experiments and user declarations (overfit-lab/search-ledger@1)
 *   dataset-manifest.json  dataset hash, provenance and how to re-obtain the data
 *   results.json           the result digest and headline numbers
 *   audit.json             audit checklist, evidence matrix, lineage hash chain, model risk
 *   calibration.json       the calibration study the methodology version was checked against
 *   report.html            the human-readable report
 *   hashes.json            SHA-256 of every file above, software and methodology version, experiment ID
 *
 * verify() re-hashes every file and checks schemas, experiment IDs, the
 * protocol hash, the record integrity hash, version compatibility and (when a
 * re-run function is supplied) that re-running the configuration reproduces
 * the result digest. It reports INTEGRITY: VERIFIED or FAILED and what changed.
 *
 * Integrity here means "these files are exactly what the tool produced for this
 * experiment". It does not and cannot show that the research behind them was
 * fully disclosed.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./stats.js') : root.OFStats;
  const P = node ? require('./protocol.js') : root.OFProtocol;
  const api = factory(S, P);
  if (node) module.exports = api;
  else root.OFArchive = api;
})(typeof self !== 'undefined' ? self : this, function (S, P) {
  'use strict';

  const ARCHIVE_SCHEMA = 'overfit-lab/archive@1';
  const FILES = ['protocol.json', 'experiment.json', 'search-ledger.json', 'dataset-manifest.json', 'results.json', 'audit.json', 'calibration.json', 'report.html'];
  const SCHEMAS = {
    'protocol.json': 'overfit-lab/protocol@1', 'experiment.json': 'overfit-lab/experiment@4', 'search-ledger.json': 'overfit-lab/search-ledger@1',
    'dataset-manifest.json': 'overfit-lab/dataset-manifest@1', 'results.json': 'overfit-lab/results@1', 'audit.json': 'overfit-lab/audit@1', 'calibration.json': 'overfit-lab/calibration@1',
  };
  const enc = s => new TextEncoder().encode(s);
  const dec = b => new TextDecoder('utf-8').decode(b);
  const pretty = o => JSON.stringify(o, null, 2) + '\n';

  // ----------------------------------------------------------- ZIP (stored) ----

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  /** files: [{name, data: string|Uint8Array}] → Uint8Array of a stored ZIP. Fixed timestamp (1980-01-01) so output is deterministic. */
  function zip(files) {
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc(f.name), data = typeof f.data === 'string' ? enc(f.data) : f.data, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  /** Read a ZIP written by zip() (or any stored ZIP). Returns {name: string}. Throws on compressed entries or a bad CRC. */
  function unzip(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = new DataView(u.buffer, u.byteOffset, u.byteLength);
    let eo = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) throw new Error('Not a ZIP archive (no end-of-central-directory record).');
    const n = v.getUint16(eo + 10, true); let p = v.getUint32(eo + 16, true);
    const out = {};
    for (let k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt ZIP central directory.');
      const method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true);
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = dec(u.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (name.endsWith('/')) continue;
      if (method !== 0) throw new Error(`"${name}" is compressed. Overfit Lab archives are stored uncompressed; re-create the ZIP with "zip -0" or import the files individually.`);
      const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), data = u.subarray(ds, ds + size);
      if (crc32(data) !== crc) throw new Error(`CRC mismatch in "${name}": the ZIP itself is damaged.`);
      out[name.replace(/^.*\//, '')] = dec(data);
    }
    return out;
  }

  // ------------------------------------------------------------ build ----

  /**
   * a: { r, record, protocol (frozen object or null), ledger (searchLedger result), audit, matrix, lineage, modelRisk,
   *      provenance, calibration, reportHTML, createdAt }
   * Returns { files: {name: text}, hashes, zip: Uint8Array, name }.
   */
  function build(a) {
    const r = a.r, rec = a.record, id = rec.id;
    const files = {};
    files['protocol.json'] = pretty(a.protocol ? { schema: SCHEMAS['protocol.json'], frozen: true, ...a.protocol } : { schema: SCHEMAS['protocol.json'], frozen: false });
    files['experiment.json'] = pretty(rec);
    files['search-ledger.json'] = pretty(a.ledger ? a.ledger.exportObj : { schema: SCHEMAS['search-ledger.json'], experiments: [], declarations: [] });
    files['dataset-manifest.json'] = pretty({ schema: SCHEMAS['dataset-manifest.json'], experimentId: id, datasetHash: r.datasetHash || r.dataset.hash, dataset: r.dataset,
      provenance: a.provenance ? Object.fromEntries(a.provenance.rows) : null, transformations: a.provenance ? a.provenance.transformations : null,
      reproducible: a.provenance ? a.provenance.reproducible : null, note: 'The raw data file is not included. A re-run needs data whose SHA-256 equals datasetHash.' });
    files['results.json'] = pretty({ schema: SCHEMAS['results.json'], experimentId: id, digest: rec.digest, verdict: rec.verdict, confidence: r.verdict.confidence || null,
      headline: { N: r.N, winner: r.winner.label, sharpeIS: r.winner.is.srAnn, dsrCentral: r.dsr.central.dsr, rc: r.rc.p, spa: r.spa.pConsistent, stepdown: r.stepdown ? r.stepdown.pWinner : null,
        pbo: r.cscv.pbo, pboDesigns: r.pboCompare ? r.pboCompare.designs.map(d => ({ design: d.key, pbo: d.pbo })) : null, oosSharpe: r.oos ? r.oos.srAnn : null, unseenPSR: r.unseen ? r.unseen.psr0 : null },
      costs: r.costs ? { currentBps: r.costs.currentBps, breakEvenSharpeBps: r.costs.breakEvenSharpe.at, breakEvenDSRBps: r.costs.breakEvenDSR.at, levels: r.costs.rows.map(x => ({ bps: x.bps, sharpe: x.winnerSR, dsr: x.dsr, evidence: x.evidence })) } : null,
      capacity: r.capacity ? { rows: r.capacity.rows, halfSharpeCapital: r.capacity.halfSharpeCapital, zeroSharpeCapital: r.capacity.zeroSharpeCapital, note: r.capacity.note } : null });
    files['audit.json'] = pretty({ schema: SCHEMAS['audit.json'], experimentId: id, checklist: a.audit || null, evidenceMatrix: a.matrix || null,
      lineage: a.lineage ? { finalHash: a.lineage.finalHash, nodes: a.lineage.nodes.map(n => ({ key: n.key, label: n.label, status: n.status, calc: n.calc, inputs: n.inputs, outputs: n.outputs, config: n.config, at: n.at, parentHash: n.parentHash, hash: n.hash })) } : null,
      modelRisk: a.modelRisk || null });
    files['calibration.json'] = pretty({ schema: SCHEMAS['calibration.json'], methodology: r.methodology, ...(a.calibration || { note: 'No calibration study embedded.' }) });
    files['report.html'] = a.reportHTML || '<!doctype html><title>Overfit Lab report</title><p>No report.</p>';
    const fileHashes = Object.fromEntries(FILES.map(f => [f, S.sha256(files[f])]));
    const hashes = { schema: ARCHIVE_SCHEMA, experimentId: id, software: { name: 'Overfit Lab', version: r.version }, methodology: r.methodology, createdAt: a.createdAt || null,
      algorithm: 'SHA-256 of each file\'s UTF-8 text', files: fileHashes, archiveHash: S.sha256(FILES.map(f => f + ':' + fileHashes[f]).join('\n')) };
    files['hashes.json'] = pretty(hashes);
    const order = [...FILES, 'hashes.json'];
    return { files, hashes, zip: zip(order.map(name => ({ name, data: files[name] }))), name: `overfit-lab-archive-${id}.zip` };
  }

  // ----------------------------------------------------------- verify ----

  const minor = v => String(v || '').split('.').slice(0, 2).join('.');

  /**
   * files: {name: text} (from unzip or loose files). opts: { version, methodology, rerun?: (experiment) => {digest} }.
   * Returns { status: 'VERIFIED'|'FAILED', checks: [{key, label, status: pass|warn|fail, detail}], missing, modified, changed: [text] }.
   */
  function verify(files, opts = {}) {
    const checks = [], changed = [];
    const add = (key, label, status, detail) => { checks.push({ key, label, status, detail }); if (status === 'fail') changed.push(detail); };
    const all = [...FILES, 'hashes.json'];
    const missing = all.filter(f => typeof files[f] !== 'string');
    const extra = Object.keys(files).filter(f => !all.includes(f));
    add('files', 'All files present', missing.length ? 'fail' : 'pass', missing.length ? `Missing: ${missing.join(', ')}.` : `${all.length} files present${extra.length ? `; ignored extra file(s): ${extra.join(', ')}` : ''}.`);
    let H = null;
    try { H = JSON.parse(files['hashes.json']); } catch (e) { H = null; }
    if (!H || H.schema !== ARCHIVE_SCHEMA || !H.files) {
      add('hashes', 'Hash manifest', 'fail', 'hashes.json is missing or not an Overfit Lab archive manifest.');
      return { status: 'FAILED', checks, missing, modified: [], changed };
    }
    const modified = FILES.filter(f => typeof files[f] === 'string' && S.sha256(files[f]) !== H.files[f]);
    add('hashes', 'File hashes', modified.length ? 'fail' : missing.some(f => f !== 'hashes.json') ? 'fail' : 'pass',
      modified.length ? `Modified since export: ${modified.join(', ')}.` : 'Every file matches its SHA-256 in hashes.json.');
    const manifestHash = S.sha256(FILES.map(f => f + ':' + H.files[f]).join('\n'));
    add('manifest', 'Manifest self-consistency', manifestHash === H.archiveHash ? 'pass' : 'fail', manifestHash === H.archiveHash ? `Archive hash ${H.archiveHash.slice(0, 16)}…` : 'hashes.json was edited: its archive hash does not match its own file list.');
    const J = {}, bad = [];
    for (const f of Object.keys(SCHEMAS)) {
      if (typeof files[f] !== 'string') continue;
      try { J[f] = JSON.parse(files[f]); } catch (e) { bad.push(`${f} is not valid JSON`); continue; }
      if (J[f].schema !== SCHEMAS[f]) bad.push(`${f} has schema "${J[f].schema}", expected "${SCHEMAS[f]}"`);
    }
    add('schema', 'Schemas', bad.length ? 'fail' : 'pass', bad.length ? bad.join('; ') + '.' : 'Every JSON file has the expected schema.');
    const E = J['experiment.json'];
    const ids = [['hashes.json', H.experimentId], ['experiment.json', E && E.id], ['results.json', J['results.json'] && J['results.json'].experimentId], ['audit.json', J['audit.json'] && J['audit.json'].experimentId], ['dataset-manifest.json', J['dataset-manifest.json'] && J['dataset-manifest.json'].experimentId]].filter(x => x[1] !== undefined);
    const idSet = new Set(ids.map(x => x[1]));
    add('id', 'Experiment ID', idSet.size === 1 ? 'pass' : 'fail', idSet.size === 1 ? `All files refer to ${[...idSet][0]}.` : 'Experiment IDs differ: ' + ids.map(x => `${x[0]} → ${x[1]}`).join(', ') + '.');
    if (E) {
      const ok = P.recordHash(E) === E.integrity;
      add('record', 'Experiment record integrity', ok ? 'pass' : 'fail', ok ? `Record hash ${String(E.integrity).slice(0, 16)}…` : 'experiment.json content does not match its own integrity hash.');
      if (J['results.json']) add('digest', 'Result digest', J['results.json'].digest === E.digest ? 'pass' : 'fail', J['results.json'].digest === E.digest ? `Digest ${String(E.digest).slice(0, 16)}…` : 'results.json and experiment.json report different result digests.');
    }
    const Pr = J['protocol.json'];
    if (Pr) {
      if (!Pr.frozen) add('protocol', 'Protocol', E && E.protocol ? 'fail' : 'warn', E && E.protocol ? 'The record names a protocol but protocol.json says none was frozen.' : 'No protocol was frozen for this experiment.');
      else {
        const okHash = P.verifyProtocol(Pr), okRef = !E || !E.protocol || (E.protocol.hash === Pr.hash && E.protocol.id === Pr.id);
        add('protocol', 'Protocol hash', okHash && okRef ? 'pass' : 'fail', !okHash ? 'protocol.json content does not match its frozen hash.' : !okRef ? 'experiment.json refers to a different protocol.' : `Protocol ${Pr.id} verified.`);
      }
    }
    const sw = H.software && H.software.version;
    if (opts.version) {
      const sameMethod = !opts.methodology || H.methodology === opts.methodology;
      const st = !sameMethod ? 'fail' : minor(sw) !== minor(opts.version) ? 'warn' : 'pass';
      add('version', 'Version compatibility', st, !sameMethod ? `Archive methodology ${H.methodology} (v${sw}) differs from this verifier's ${opts.methodology} (v${opts.version}); results cannot be compared.`
        : st === 'warn' ? `Archive written by v${sw}, verified with v${opts.version} (same methodology).` : `v${sw}, methodology ${H.methodology}.`);
    }
    if (typeof opts.rerun === 'function' && E && !checks.some(c => c.status === 'fail' && (c.key === 'version' || c.key === 'record'))) {
      try {
        const rr = opts.rerun(E);
        if (rr && rr.digest) add('rerun', 'Re-run reproduces results', rr.digest === E.digest ? 'pass' : 'fail', rr.digest === E.digest ? 'Re-running the recorded configuration reproduced the digest exactly.' : `Re-run digest ${rr.digest.slice(0, 16)}… differs from the archived ${String(E.digest).slice(0, 16)}….`);
        else add('rerun', 'Re-run reproduces results', 'warn', (rr && rr.reason) || 'The data needed for a re-run is not available.');
      } catch (e) { add('rerun', 'Re-run reproduces results', 'warn', 'Re-run not possible: ' + e.message); }
    }
    const status = checks.some(c => c.status === 'fail') ? 'FAILED' : 'VERIFIED';
    return { status, checks, missing, modified, changed, experimentId: E ? E.id : H.experimentId, version: sw, methodology: H.methodology,
      note: 'VERIFIED means the files are exactly what Overfit Lab produced for this experiment. It does not show that all research was disclosed.' };
  }

  return { ARCHIVE_SCHEMA, FILES, SCHEMAS, crc32, zip, unzip, build, verify };
});
