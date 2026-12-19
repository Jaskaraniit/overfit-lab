/* worker.js — runs the heavy computations off the main thread. */
importScripts('stats.js', 'data.js', 'verdict.js', 'research.js', 'protocol.js', 'engine.js', 'fool.js');

self.onmessage = (e) => {
  const { id, task, cfg } = e.data;
  const progress = (stage, f) => self.postMessage({ id, type: 'progress', stage, f });
  try {
    let result;
    if (task === 'analyze') result = self.OFEngine.analyze(cfg, progress);
    else if (task === 'null') result = self.OFEngine.nullProcess(cfg, cfg.M, cfg.nullSeed, (k, M) => progress(`Research process ${k} of ${M}`, k / M));
    else if (task === 'fool') result = self.OFFool.simulate(cfg, f => progress('Simulating researchers', f));
    else if (task === 'universes') result = self.OFResearch.parametricNull(cfg, f => progress('Simulating universes', f));
    else if (task === 'redteam') result = self.OFEngine.redTeam(cfg, {}, progress);
    else throw new Error('Unknown task ' + task);
    self.postMessage({ id, type: 'done', result });
  } catch (err) {
    self.postMessage({ id, type: 'error', message: err && err.message ? err.message : String(err) });
  }
};
