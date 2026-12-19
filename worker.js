/* worker.js — runs the heavy computations off the main thread. Progress
 * messages carry the current stage, the fraction done and, where the engine
 * provides it, a partial result (real intermediate data, never simulated). */
importScripts(...['stats.js', 'data.js', 'verdict.js', 'research.js', 'protocol.js', 'diligence.js', 'engine.js', 'fool.js'].map(f => f + '?v=4.1.1'));

self.onmessage = (e) => {
  const { id, task, cfg } = e.data;
  const progress = (stage, f, data) => self.postMessage({ id, type: 'progress', stage, f, data: data || null });
  try {
    let result;
    if (task === 'analyze') result = self.OFEngine.analyze(cfg, progress);
    else if (task === 'null') result = self.OFEngine.nullProcess(cfg, cfg.M, cfg.nullSeed, (k, M, w) => progress(`Research process ${k} of ${M}`, k / M, (k % Math.max(1, Math.floor(M / 20)) === 0) ? { kind: 'winners', values: w.slice() } : null));
    else if (task === 'fool') result = self.OFFool.simulate(cfg, f => progress('Simulating researchers', f));
    else if (task === 'universes') result = self.OFResearch.parametricNull(cfg, (f, d) => progress('Simulating universes', f, d));
    else if (task === 'redteam') result = self.OFEngine.redTeam(cfg, {}, progress);
    else if (task === 'families') result = self.OFEngine.familyComparison(cfg, progress);
    else if (task === 'portfolio') result = self.OFEngine.portfolioAnalysis(cfg, progress);
    else if (task === 'fail-test') throw new Error('Deliberate failure (used by the browser tests to exercise the FAILED state).');
    else throw new Error('Unknown task ' + task);
    self.postMessage({ id, type: 'done', result });
  } catch (err) {
    self.postMessage({ id, type: 'error', message: err && err.message ? err.message : String(err) });
  }
};
