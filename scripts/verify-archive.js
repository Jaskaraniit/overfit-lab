#!/usr/bin/env node
// Verify an Overfit Lab research archive from the command line.
// Usage: node scripts/verify-archive.js <archive.zip | folder> [--rerun] [--data prices.csv]
//   --rerun   re-run the archived configuration and compare the result digest
//             (synthetic data needs nothing else; uploaded data needs --data with the original file)
// Exit code 0 = INTEGRITY: VERIFIED, 1 = INTEGRITY: FAILED, 2 = usage error.
const fs = require('fs');
const path = require('path');
const A = require('../archive.js');
const E = require('../engine.js');
const Rp = require('../report.js');

const args = process.argv.slice(2);
const target = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--data');
if (!target) { console.error('Usage: node scripts/verify-archive.js <archive.zip | folder> [--rerun] [--data file.csv]'); process.exit(2); }
let files;
if (fs.statSync(target).isDirectory()) files = Object.fromEntries(fs.readdirSync(target).filter(f => fs.statSync(path.join(target, f)).isFile()).map(f => [f, fs.readFileSync(path.join(target, f), 'utf8')]));
else files = A.unzip(fs.readFileSync(target));
const dataArg = args.indexOf('--data') >= 0 ? args[args.indexOf('--data') + 1] : null;
const opts = { version: E.VERSION, methodology: E.METHODOLOGY };
if (args.includes('--rerun')) opts.rerun = e => {
  const cfg = { ...e.config };
  if (cfg.source !== 'synthetic') { if (!dataArg) return { reason: 'Uploaded data: pass --data with the original file to re-run.' }; cfg.csv = fs.readFileSync(dataArg, 'utf8'); }
  if (e.validation && e.validation.lockbox && !e.validation.lockbox.sealed) cfg.openLockbox = true;
  return { digest: Rp.resultDigest(E.analyze(cfg)) };
};
const v = A.verify(files, opts);
console.log(`INTEGRITY: ${v.status}   ${v.experimentId || ''}   v${v.version || '?'} ${v.methodology || ''}`);
for (const c of v.checks) console.log(`  ${c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✗'} ${c.label.padEnd(28)} ${c.detail}`);
if (v.changed.length) console.log('\nWhat changed:\n  ' + v.changed.join('\n  '));
console.log('\n' + v.note);
process.exit(v.status === 'VERIFIED' ? 0 : 1);
