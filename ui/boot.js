/* ui/boot.js — start the application: shell, navigation, mode, first run. */
'use strict';
(() => {
  OL.readTheme();
  OL.buildRail();
  OL.wireShell();
  OL.syncSegs();
  document.body.dataset.mode = OL.st.mode;
  document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === OL.st.mode)));
  const hot = window.claude && window.claude.hot;
  const start = data => {
    if (data && data.cfg) OL.cfg = { ...OL.DEFAULTS, ...data.cfg };
    OL.route();
    OL.status('READY', 'starting the first experiment');
    OL.runResearch();
  };
  if (hot && hot.snapshot) { hot.snapshot(() => ({ cfg: OL.cfg })); hot.ready ? hot.ready(start) : start(hot.data || {}); }
  else start({});
})();
