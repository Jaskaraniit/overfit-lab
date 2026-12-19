/*
 * charts.js — a small canvas charting kit for Overfit Lab.
 * Every chart redraws from a spec stored on the canvas, so hover, crosshair,
 * brushing (drag to zoom, double-click to reset) and resizing share one code path.
 * Colours come from the page theme via OFCharts.theme.
 */
(function (root) {
  'use strict';
  const C = { theme: {} };
  let tip = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function tipEl() {
    if (!tip) { tip = document.createElement('div'); tip.className = 'cht-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    return tip;
  }
  function showTip(ev, html) {
    const t = tipEl(); t.innerHTML = html; t.style.display = 'block';
    const r = t.getBoundingClientRect(), pad = 14;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
    t.style.left = Math.max(4, x) + 'px'; t.style.top = Math.max(4, y) + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }
  C.hideTip = hideTip;

  const rgb = s => (String(s).match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
  C.alpha = (c, a) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };
  C.mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };

  function setup(cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return null;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textBaseline = 'middle';
    return { ctx, w, h };
  }
  function ticks(lo, hi, n = 5) {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || mag * 10;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }
  C.ticks = ticks;
  const fmt2 = v => String(+(+v).toFixed(2));
  function grid(ctx, box, xt, yt, fx, fy, xf, yf) {
    const T = C.theme;
    ctx.strokeStyle = T.rule; ctx.lineWidth = 1; ctx.fillStyle = T.mute; ctx.textAlign = 'right';
    for (const v of yt) { const y = Math.round(fy(v)) + .5; if (y < box.t - 1 || y > box.b + 1) continue; ctx.beginPath(); ctx.moveTo(box.l, y); ctx.lineTo(box.r, y); ctx.stroke(); ctx.fillText(yf(v), box.l - 6, y); }
    for (const v of xt) { const x = fx(v); if (x < box.l - 1 || x > box.r + 1) continue; const right = x > box.r - 18; ctx.textAlign = right ? 'right' : 'center'; ctx.fillText(xf(v), right ? box.r : x, box.b + 13); }
  }
  function bind(cv, onMove, onLeave, onDown, onUp, onDbl) {
    if (cv._ofb) { cv._ofb = { onMove, onLeave, onDown, onUp, onDbl }; return; }
    cv._ofb = { onMove, onLeave, onDown, onUp, onDbl };
    const pos = ev => { const r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
    cv.addEventListener('pointermove', ev => cv._ofb.onMove && cv._ofb.onMove(pos(ev), ev));
    cv.addEventListener('pointerleave', ev => { hideTip(); cv._ofb.onLeave && cv._ofb.onLeave(); });
    cv.addEventListener('pointerdown', ev => { if (ev.pointerType === 'mouse' && cv._ofb.onDown) { cv.setPointerCapture(ev.pointerId); cv._ofb.onDown(pos(ev), ev); } else cv._ofb.onMove && cv._ofb.onMove(pos(ev), ev); });
    cv.addEventListener('pointerup', ev => cv._ofb.onUp && cv._ofb.onUp(pos(ev), ev));
    cv.addEventListener('dblclick', ev => cv._ofb.onDbl && cv._ofb.onDbl(pos(ev), ev));
  }

  // ------------------------------------------------------------------ line
  /**
   * spec: { x:[numbers], series:[{name,y,color,width,dash,step}], bands:[{x0,x1,color,label}],
   *   hlines:[{y,color,label,dash}], marks:[{x,label,color}], xf, yf, yMin, yMax, brush, zero,
   *   tipX(i) -> extra html, legend:true }
   */
  C.line = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const X = spec.x, n = X.length;
    const range = cv._range || [X[0], X[n - 1]];
    const i0 = Math.max(0, lowerBound(X, range[0])), i1 = Math.min(n - 1, lowerBound(X, range[1]));
    let lo = spec.yMin ?? Infinity, hi = spec.yMax ?? -Infinity;
    if (spec.yMin === undefined || spec.yMax === undefined) {
      for (const s of spec.series) for (let i = i0; i <= i1; i++) { const v = s.y[i]; if (v === null || !Number.isFinite(v)) continue; if (spec.yMin === undefined && v < lo) lo = v; if (spec.yMax === undefined && v > hi) hi = v; }
      for (const l of spec.hlines || []) { if (spec.yMin === undefined) lo = Math.min(lo, l.y); if (spec.yMax === undefined) hi = Math.max(hi, l.y); }
      if (spec.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
      const pad = (hi - lo) * 0.06 || 0.1; if (spec.yMin === undefined) lo -= pad; if (spec.yMax === undefined) hi += pad;
    }
    const legendRows = spec.legend === false ? 0 : 1;
    const box = { l: spec.left || 48, r: w - 10, t: 8 + legendRows * 16, b: h - 22 };
    const fx = x => box.l + (x - range[0]) / ((range[1] - range[0]) || 1) * (box.r - box.l);
    const fy = v => box.b - (v - lo) / ((hi - lo) || 1) * (box.b - box.t);
    for (const b of spec.bands || []) {
      const a = Math.max(box.l, fx(b.x0)), c = Math.min(box.r, fx(b.x1));
      if (c <= a) continue;
      ctx.fillStyle = b.color; ctx.fillRect(a, box.t, c - a, box.b - box.t);
      if (b.label && c - a > 46) { ctx.fillStyle = T.mute; ctx.textAlign = 'left'; ctx.fillText(b.label, a + 5, box.t + 8); }
    }
    grid(ctx, box, ticks(range[0], range[1], Math.max(3, Math.floor((box.r - box.l) / 80))), ticks(lo, hi, 5), fx, fy, spec.xf || fmt2, spec.yf || fmt2);
    for (const l of spec.hlines || []) {
      ctx.strokeStyle = l.color || T.mute; ctx.setLineDash(l.dash ? [4, 3] : []); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(box.l, fy(l.y) + .5); ctx.lineTo(box.r, fy(l.y) + .5); ctx.stroke(); ctx.setLineDash([]);
      if (l.label) { ctx.fillStyle = l.color || T.mute; ctx.textAlign = 'right'; ctx.fillText(l.label, box.r - 4, fy(l.y) - 7); }
    }
    ctx.save(); ctx.beginPath(); ctx.rect(box.l, box.t - 2, box.r - box.l, box.b - box.t + 4); ctx.clip();
    for (const s of spec.series) {
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.6; ctx.setLineDash(s.dash ? [5, 4] : []);
      const stride = Math.max(1, Math.floor((i1 - i0) / ((box.r - box.l) * 1.5)));
      ctx.beginPath(); let pen = false;
      for (let i = i0; i <= i1; i += (i + stride > i1 && i !== i1 ? i1 - i : stride)) {
        const v = s.y[i]; if (v === null || !Number.isFinite(v)) { pen = false; continue; }
        const x = fx(X[i]), y = fy(v);
        if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
        if (i === i1) break;
      }
      ctx.stroke(); ctx.setLineDash([]);
      if (s.fill) { ctx.lineTo(fx(X[i1]), fy(s.fillTo ?? 0)); ctx.lineTo(fx(X[i0]), fy(s.fillTo ?? 0)); ctx.closePath(); ctx.fillStyle = s.fill; ctx.fill(); }
    }
    ctx.restore();
    (spec.marks || []).forEach((m, k) => { const x = fx(m.x); if (x < box.l || x > box.r) return; ctx.strokeStyle = m.color || T.mute; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x + .5, box.t); ctx.lineTo(x + .5, box.b); ctx.stroke(); ctx.setLineDash([]); if (m.label) { ctx.fillStyle = m.color || T.mute; ctx.textAlign = x > box.r - 80 ? 'right' : 'left'; ctx.fillText(m.label, x + (x > box.r - 80 ? -4 : 4), box.b - 8 - (k % 3) * 13); } });
    if (legendRows) {
      let x = box.l; ctx.textAlign = 'left';
      for (const s of spec.series) { if (!s.name) continue; ctx.fillStyle = s.color; ctx.fillRect(x, 6, 12, 2.5); ctx.fillStyle = T.mute; ctx.fillText(s.name, x + 16, 8); x += 26 + ctx.measureText(s.name).width; if (x > box.r - 60) break; }
    }
    if (cv._sel) { ctx.fillStyle = C.alpha(T.ink, 0.1); ctx.fillRect(Math.min(cv._sel[0], cv._sel[1]), box.t, Math.abs(cv._sel[1] - cv._sel[0]), box.b - box.t); }
    if (cv._hover !== undefined && cv._hover !== null) {
      const i = cv._hover, x = fx(X[i]);
      ctx.strokeStyle = C.alpha(T.ink, 0.5); ctx.beginPath(); ctx.moveTo(x + .5, box.t); ctx.lineTo(x + .5, box.b); ctx.stroke();
      for (const s of spec.series) { const v = s.y[i]; if (v === null || !Number.isFinite(v)) continue; ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, fy(v), 3, 0, 6.283); ctx.fill(); }
    }
    const inv = px => range[0] + (px - box.l) / (box.r - box.l) * (range[1] - range[0]);
    bind(cv,
      (p, ev) => {
        if (cv._drag !== undefined) { cv._sel = [cv._drag, Math.max(box.l, Math.min(box.r, p.x))]; C.line(cv, cv._spec); return; }
        if (p.x < box.l || p.x > box.r) { cv._hover = null; hideTip(); C.line(cv, cv._spec); return; }
        const xv = inv(p.x); let i = lowerBound(X, xv); if (i > 0 && Math.abs(X[i - 1] - xv) < Math.abs(X[i] - xv)) i--; i = Math.max(i0, Math.min(i1, i));
        cv._hover = i; C.line(cv, cv._spec);
        const rows = spec.series.filter(s => s.name && s.y[i] !== null && Number.isFinite(s.y[i])).map(s => `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${(s.tf || spec.yf || fmt2)(s.y[i])}</b></div>`).join('');
        showTip(ev, `<div class="h">${esc((spec.xf || fmt2)(X[i]))}</div>${rows}${spec.tipX ? spec.tipX(i) : ''}`);
      },
      () => { cv._hover = null; if (cv._drag === undefined) C.line(cv, cv._spec); },
      spec.brush ? p => { cv._drag = Math.max(box.l, Math.min(box.r, p.x)); cv._sel = null; } : null,
      spec.brush ? p => {
        const a = cv._drag; delete cv._drag;
        if (cv._sel && Math.abs(cv._sel[1] - cv._sel[0]) > 8) {
          const r = [inv(Math.min(...cv._sel)), inv(Math.max(...cv._sel))];
          cv._sel = null; C.setRange(cv, r);
        } else { cv._sel = null; C.line(cv, cv._spec); }
        void a;
      } : null,
      () => C.setRange(cv, null));
  };
  /** Zoom one line chart (and any charts linked to it) to an x range; null resets. */
  C.setRange = function (cv, r) {
    const group = cv._group ? cv._group() : [cv];
    for (const c of group) { c._range = r; if (c._spec) C.line(c, c._spec); }
    if (cv._onRange) cv._onRange(r);
  };
  function lowerBound(a, x) { let lo = 0, hi = a.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }

  // ------------------------------------------------------------------ hist
  /** spec: { values, bins, marks:[{x,label,color,dash}], color(xmid), xf, zero } */
  C.hist = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    let lo = Infinity, hi = -Infinity;
    for (const v of spec.values) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (const m of spec.marks || []) { lo = Math.min(lo, m.x); hi = Math.max(hi, m.x); }
    if (spec.zero) lo = Math.min(lo, 0);
    const pad = (hi - lo) * 0.07 || 0.1; lo -= pad; hi += pad;
    const bins = spec.bins || Math.min(48, Math.max(12, Math.round(Math.sqrt(spec.values.length) * 1.6)));
    const width = (hi - lo) / bins, counts = new Array(bins).fill(0);
    for (const v of spec.values) if (Number.isFinite(v)) counts[Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / width)))]++;
    const nMarks = (spec.marks || []).filter(m => m.label).length;
    const box = { l: 40, r: w - 10, t: 10 + nMarks * 15, b: h - 22 };
    const mx = Math.max(...counts) || 1;
    const fx = x => box.l + (x - lo) / (hi - lo) * (box.r - box.l), fy = c => box.b - c / mx * (box.b - box.t);
    grid(ctx, box, ticks(lo, hi, Math.max(3, Math.floor((box.r - box.l) / 70))), ticks(0, mx, 4), fx, fy, spec.xf || fmt2, c => c >= 1000 ? (c / 1000) + 'k' : String(c));
    counts.forEach((c, i) => {
      const a = lo + i * width;
      ctx.fillStyle = (cv._hover === i) ? T.ink : (spec.color ? spec.color(a + width / 2) : C.alpha(T.ink, 0.45));
      ctx.fillRect(fx(a) + 1, fy(c), Math.max(1, fx(a + width) - fx(a) - 2), box.b - fy(c));
    });
    let row = 0;
    for (const m of spec.marks || []) {
      const x = fx(m.x);
      ctx.strokeStyle = m.color; ctx.lineWidth = 1.5; ctx.setLineDash(m.dash ? [4, 3] : []);
      ctx.beginPath(); ctx.moveTo(x, box.t - 4); ctx.lineTo(x, box.b); ctx.stroke(); ctx.setLineDash([]);
      if (m.label) { ctx.fillStyle = m.color; const right = x > w * 0.6; ctx.textAlign = right ? 'right' : 'left'; ctx.fillText(m.label, x + (right ? -6 : 6), 8 + row * 15); row++; }
    }
    const total = spec.values.length;
    bind(cv, (p, ev) => {
      if (p.x < box.l || p.x > box.r) { hideTip(); return; }
      const i = Math.min(bins - 1, Math.max(0, Math.floor(((p.x - box.l) / (box.r - box.l)) * bins)));
      if (cv._hover !== i) { cv._hover = i; C.hist(cv, cv._spec); }
      const a = lo + i * width;
      let below = 0; for (let k = 0; k < i; k++) below += counts[k];
      showTip(ev, `<div class="h">${(spec.xf || fmt2)(a)} to ${(spec.xf || fmt2)(a + width)}</div><div>${counts[i].toLocaleString()} of ${total.toLocaleString()} (${(100 * counts[i] / total).toFixed(1)}%)</div><div>${(100 * below / total).toFixed(1)}% below this bin</div>`);
    }, () => { cv._hover = null; C.hist(cv, cv._spec); });
  };

  // ------------------------------------------------------------------ heat
  /**
   * spec: { nx, ny, cells:[{i,j,v}], xs, ys, xLabel, yLabel, diverging, winner:{i,j}, median,
   *   contours:[levels], fmt, tip(cell) }
   */
  C.heat = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const box = { l: spec.left || 46, r: w - 10, t: 6, b: h - (spec.bottom || 34) };
    // zoom / pan window in cell units: [i0, i1) × [j0, j1)
    const V = cv._view || { i0: 0, i1: spec.nx, j0: 0, j1: spec.ny };
    const cw = (box.r - box.l) / (V.i1 - V.i0), ch = (box.b - box.t) / (V.j1 - V.j0);
    ctx.save(); ctx.beginPath(); ctx.rect(box.l, box.t, box.r - box.l, box.b - box.t); ctx.clip();
    ctx.translate(-V.i0 * cw, (V.j0) * ch);
    const vals = spec.cells.map(c => c.v).filter(Number.isFinite);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
    const col = v => {
      if (!Number.isFinite(v)) return T.panel2;
      if (spec.diverging) { const t = Math.min(1, Math.abs(v) / m); return v >= 0 ? C.mix(T.panel2, spec.posColor || T.hot, t) : C.mix(T.panel2, T.cool, t); }
      const t = (v - lo) / ((hi - lo) || 1); return C.mix(T.panel2, spec.posColor || T.hot, t);
    };
    const M = Array.from({ length: spec.ny }, () => new Array(spec.nx).fill(NaN));
    for (const c of spec.cells) M[c.j][c.i] = c.v;
    for (const c of spec.cells) {
      const x = box.l + c.i * cw, y = box.b - (c.j + 1) * ch;
      ctx.fillStyle = col(c.v); ctx.fillRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      if (cw > 36 && ch > 16 && Number.isFinite(c.v)) { ctx.fillStyle = Math.abs(c.v) / m > 0.55 ? T.bg : T.ink; ctx.textAlign = 'center'; ctx.fillText((spec.fmt || fmt2)(c.v), x + cw / 2, y + ch / 2); }
    }
    // contours by marching squares on cell centres
    for (const lev of spec.contours || []) {
      ctx.strokeStyle = C.alpha(T.ink, 0.75); ctx.lineWidth = 1.2; ctx.beginPath();
      const P = (i, j) => [box.l + (i + 0.5) * cw, box.b - (j + 0.5) * ch];
      for (let j = 0; j < spec.ny - 1; j++) for (let i = 0; i < spec.nx - 1; i++) {
        const a = M[j][i], b = M[j][i + 1], c = M[j + 1][i + 1], d = M[j + 1][i];
        if (![a, b, c, d].every(Number.isFinite)) continue;
        const pts = [];
        const edge = (v1, v2, p1, p2) => { if ((v1 >= lev) !== (v2 >= lev)) { const t = (lev - v1) / (v2 - v1); pts.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]); } };
        edge(a, b, P(i, j), P(i + 1, j)); edge(b, c, P(i + 1, j), P(i + 1, j + 1)); edge(c, d, P(i + 1, j + 1), P(i, j + 1)); edge(d, a, P(i, j + 1), P(i, j));
        for (let k = 0; k + 1 < pts.length; k += 2) { ctx.moveTo(pts[k][0], pts[k][1]); ctx.lineTo(pts[k + 1][0], pts[k + 1][1]); }
      }
      ctx.stroke();
    }
    for (const m of spec.markCells || []) { ctx.strokeStyle = m.color || T.mute; ctx.lineWidth = 1.5; ctx.setLineDash([3, 2]); ctx.strokeRect(box.l + m.i * cw + 2.5, box.b - (m.j + 1) * ch + 2.5, cw - 5, ch - 5); ctx.setLineDash([]); }
    if (spec.winner) { ctx.strokeStyle = T.ink; ctx.lineWidth = 2.5; ctx.strokeRect(box.l + spec.winner.i * cw + 1.5, box.b - (spec.winner.j + 1) * ch + 1.5, cw - 3, ch - 3); }
    if (spec.hoverCell) { ctx.strokeStyle = C.alpha(T.ink, 0.6); ctx.lineWidth = 1; ctx.strokeRect(box.l + spec.hoverCell.i * cw + 0.5, box.b - (spec.hoverCell.j + 1) * ch + 0.5, cw - 1, ch - 1); }
    ctx.restore();
    ctx.fillStyle = T.mute; ctx.textAlign = 'center';
    const vx = V.i1 - V.i0, vy = V.j1 - V.j0;
    const sx = Math.ceil(vx / Math.max(2, Math.floor((box.r - box.l) / 34)));
    spec.xs.forEach((v, i) => { if (i < V.i0 || i >= V.i1 || (i - V.i0) % sx) return; ctx.fillText(String(v).slice(0, 8), box.l + (i - V.i0 + .5) * cw, box.b + 11); });
    if (spec.xLabel) ctx.fillText(spec.xLabel, (box.l + box.r) / 2, box.b + 26);
    ctx.textAlign = 'right';
    const sy = Math.ceil(vy / Math.max(2, Math.floor((box.b - box.t) / 16)));
    spec.ys.forEach((v, j) => { if (j < V.j0 || j >= V.j1 || (j - V.j0) % sy) return; ctx.fillText(String(v).slice(0, 10), box.l - 6, box.b - (j - V.j0 + .5) * ch); });
    if (cv._view) { ctx.textAlign = 'right'; ctx.fillStyle = T.mute; ctx.fillText('zoomed · double-click to reset', box.r, h - 6); }
    const cellAt = p => ({ i: V.i0 + Math.floor((p.x - box.l) / cw), j: V.j0 + Math.floor((box.b - p.y) / ch) });
    bind(cv, (p, ev) => {
      if (cv._pan) {
        const di = Math.round((cv._pan.x - p.x) / cw), dj = Math.round((p.y - cv._pan.y) / ch);
        if (di || dj) { const W = cv._pan.v; const ni0 = Math.max(0, Math.min(spec.nx - (W.i1 - W.i0), W.i0 + di)), nj0 = Math.max(0, Math.min(spec.ny - (W.j1 - W.j0), W.j0 + dj));
          cv._view = { i0: ni0, i1: ni0 + (W.i1 - W.i0), j0: nj0, j1: nj0 + (W.j1 - W.j0) }; C.heat(cv, spec); }
        return;
      }
      const { i, j } = cellAt(p);
      const c = spec.cells.find(z => z.i === i && z.j === j);
      if (!c) { hideTip(); return; }
      spec.hoverCell = { i, j }; C.heat(cv, spec); spec.hoverCell = null;
      showTip(ev, spec.tip ? spec.tip(c) : `${esc(c.label || '')} ${(spec.fmt || fmt2)(c.v)}`);
    }, () => { C.heat(cv, spec); },
    p => { if (cv._view) cv._pan = { x: p.x, y: p.y, v: { ...cv._view } }; },
    () => { delete cv._pan; },
    () => { cv._view = null; C.heat(cv, spec); });
    if (!cv._wheel) {
      cv._wheel = true;
      cv.addEventListener('wheel', ev => {
        const sp = cv._spec; if (!sp || sp.nx * sp.ny < 9) return;
        ev.preventDefault();
        const r = cv.getBoundingClientRect(), W = cv._view || { i0: 0, i1: sp.nx, j0: 0, j1: sp.ny };
        const fxr = (ev.clientX - r.left - (sp.left || 46)) / (r.width - (sp.left || 46) - 10), fyr = 1 - (ev.clientY - r.top - 6) / (r.height - 6 - (sp.bottom || 34));
        const f = ev.deltaY > 0 ? 1.25 : 0.8;
        const nw = Math.max(3, Math.min(sp.nx, Math.round((W.i1 - W.i0) * f))), nh = Math.max(3, Math.min(sp.ny, Math.round((W.j1 - W.j0) * f)));
        const ci = W.i0 + fxr * (W.i1 - W.i0), cj = W.j0 + fyr * (W.j1 - W.j0);
        const i0 = Math.max(0, Math.min(sp.nx - nw, Math.round(ci - fxr * nw))), j0 = Math.max(0, Math.min(sp.ny - nh, Math.round(cj - fyr * nh)));
        cv._view = nw === sp.nx && nh === sp.ny ? null : { i0, i1: i0 + nw, j0, j1: j0 + nh };
        C.heat(cv, sp);
      }, { passive: false });
    }
  };

  // --------------------------------------------------------------- surface
  /** Isometric 3-D view of a grid surface. spec: { nx, ny, cells, winner, fmt, xLabel, yLabel } */
  C.surface = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const M = Array.from({ length: spec.ny }, () => new Array(spec.nx).fill(NaN));
    for (const c of spec.cells) M[c.j][c.i] = c.v;
    const vals = spec.cells.map(c => c.v).filter(Number.isFinite);
    const lo = Math.min(...vals, 0), hi = Math.max(...vals, 0);
    const az = cv._az ?? 0.75, el = 0.55;
    const sc = Math.min(w, h * 1.6) / (spec.nx + spec.ny) * 0.95;
    const zs = (h * 0.42) / ((hi - lo) || 1);
    const proj = (i, j, v) => {
      const x = (i - spec.nx / 2), y = (j - spec.ny / 2);
      const xr = x * Math.cos(az) - y * Math.sin(az), yr = x * Math.sin(az) + y * Math.cos(az);
      return [w / 2 + xr * sc, h * 0.62 + yr * sc * el - (v - lo) * zs];
    };
    const depth = (i, j) => { const x = i - spec.nx / 2, y = j - spec.ny / 2; return x * Math.sin(az) + y * Math.cos(az); };
    const quads = [];
    for (let j = 0; j < spec.ny - 1; j++) for (let i = 0; i < spec.nx - 1; i++) {
      const v = [M[j][i], M[j][i + 1], M[j + 1][i + 1], M[j + 1][i]];
      if (!v.every(Number.isFinite)) continue;
      quads.push({ i, j, v, d: depth(i + .5, j + .5) });
    }
    quads.sort((a, b) => a.d - b.d);
    // zero plane outline
    ctx.strokeStyle = C.alpha(T.mute, 0.5); ctx.setLineDash([3, 3]); ctx.beginPath();
    [[0, 0], [spec.nx - 1, 0], [spec.nx - 1, spec.ny - 1], [0, spec.ny - 1], [0, 0]].forEach(([i, j], k) => { const p = proj(i, j, 0); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
    ctx.stroke(); ctx.setLineDash([]);
    const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
    for (const q of quads) {
      const avg = q.v.reduce((a, b) => a + b, 0) / 4;
      const t = Math.min(1, Math.abs(avg) / m);
      ctx.fillStyle = avg >= 0 ? C.mix(T.panel2, T.hot, t) : C.mix(T.panel2, T.cool, t);
      ctx.strokeStyle = C.alpha(T.bg, 0.6); ctx.lineWidth = 0.6;
      ctx.beginPath();
      [[q.i, q.j, q.v[0]], [q.i + 1, q.j, q.v[1]], [q.i + 1, q.j + 1, q.v[2]], [q.i, q.j + 1, q.v[3]]].forEach(([i, j, v], k) => { const p = proj(i, j, v); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (spec.winner) {
      const v = M[spec.winner.j][spec.winner.i], p = proj(spec.winner.i, spec.winner.j, v), b = proj(spec.winner.i, spec.winner.j, lo);
      ctx.strokeStyle = T.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
      ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, 6.283); ctx.fill();
      ctx.textAlign = 'left'; ctx.fillText('winner ' + (spec.fmt || fmt2)(v), p[0] + 7, p[1] - 6);
    }
    ctx.fillStyle = T.mute; ctx.textAlign = 'left'; ctx.fillText('drag sideways to rotate', 8, h - 8);
    bind(cv, p => { if (cv._rot !== undefined) { cv._az = cv._rot.az + (p.x - cv._rot.x) / 120; C.surface(cv, spec); } }, null,
      p => { cv._rot = { x: p.x, az: cv._az ?? 0.75 }; }, () => { delete cv._rot; }, null);
  };

  // ------------------------------------------------------------- waterfall
  /** Horizontal waterfall. spec: { steps:[{label,value,kind,cause}], fmt } */
  C.waterfall = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const S = spec.steps, n = S.length;
    ctx.font = '12px "IBM Plex Sans", system-ui, sans-serif';
    const labW = Math.min(w * 0.45, Math.max(90, ...S.map(s => ctx.measureText(s.label).width)) + 18);
    ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
    const box = { l: labW, r: w - 54, t: 6, b: h - 20 };
    const vals = S.map(s => s.value).concat([0]);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.05 || 0.1; lo -= pad; hi += pad;
    const fx = v => box.l + (v - lo) / (hi - lo) * (box.r - box.l);
    const rh = (box.b - box.t) / n;
    grid(ctx, box, ticks(lo, hi, Math.max(3, Math.floor((box.r - box.l) / 70))), [], fx, () => 0, spec.fmt || fmt2, () => '');
    ctx.strokeStyle = T.mute; ctx.beginPath(); ctx.moveTo(fx(0) + .5, box.t); ctx.lineTo(fx(0) + .5, box.b); ctx.stroke();
    S.forEach((s, k) => {
      const y = box.t + k * rh, prev = k ? S[k - 1].value : 0;
      const a = fx(Math.min(prev, s.value)), b = fx(Math.max(prev, s.value));
      const realised = s.kind === 'realised';
      ctx.fillStyle = cv._hover === k ? T.ink : k === 0 ? C.alpha(T.ink, 0.7) : realised ? (s.value >= 0 ? T.good : T.bad) : (s.value < prev ? C.alpha(T.bad, 0.75) : C.alpha(T.good, 0.75));
      ctx.fillRect(a, y + rh * 0.22, Math.max(1.5, b - a), rh * 0.56);
      if (k < n - 1) { ctx.strokeStyle = C.alpha(T.mute, 0.6); ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.moveTo(fx(s.value) + .5, y + rh * 0.78); ctx.lineTo(fx(s.value) + .5, y + rh * 1.22); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = T.ink; ctx.textAlign = 'right'; ctx.font = '12px "IBM Plex Sans", system-ui, sans-serif';
      ctx.fillText(s.label, box.l - 10, y + rh / 2);
      ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.fillStyle = s.value < 0 ? T.bad : T.ink;
      ctx.fillText((spec.fmt || fmt2)(s.value), Math.max(a, b) + 6 > box.r ? box.r + 4 : Math.max(a, b) + 6, y + rh / 2);
    });
    bind(cv, (p, ev) => {
      const k = Math.floor((p.y - box.t) / rh);
      if (k < 0 || k >= n) { hideTip(); return; }
      if (cv._hover !== k) { cv._hover = k; C.waterfall(cv, spec); }
      const s = S[k], prev = k ? S[k - 1].value : null;
      showTip(ev, `<div class="h">${esc(s.label)}</div><div><b>${(spec.fmt || fmt2)(s.value)}</b>${prev !== null ? ` (${s.value - prev >= 0 ? '+' : '−'}${Math.abs(s.value - prev).toFixed(2)})` : ''} · ${esc(s.kind)}</div><p>${esc(s.cause)}</p>`);
    }, () => { cv._hover = null; C.waterfall(cv, spec); });
  };

  // --------------------------------------------------------------- scatter
  /** spec: { points:[[x,y]], line:{a,b}, xLabel, yLabel, zeroY } */
  C.scatter = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    let xl = Infinity, xh = -Infinity, yl = 0, yh = 0;
    for (const [x, y] of spec.points) { xl = Math.min(xl, x); xh = Math.max(xh, x); yl = Math.min(yl, y); yh = Math.max(yh, y); }
    const px = (xh - xl) * 0.08 || 0.1, py = (yh - yl) * 0.08 || 0.1; xl -= px; xh += px; yl -= py; yh += py;
    const box = { l: 42, r: w - 10, t: 10, b: h - 34 };
    const fx = x => box.l + (x - xl) / (xh - xl) * (box.r - box.l), fy = y => box.b - (y - yl) / (yh - yl) * (box.b - box.t);
    grid(ctx, box, ticks(xl, xh, 5), ticks(yl, yh, 5), fx, fy, fmt2, fmt2);
    ctx.strokeStyle = T.mute; ctx.beginPath(); ctx.moveTo(box.l, fy(0)); ctx.lineTo(box.r, fy(0)); ctx.stroke();
    ctx.fillStyle = C.alpha(T.ink, Math.max(0.12, Math.min(0.5, 120 / spec.points.length)));
    for (const [x, y] of spec.points) { ctx.beginPath(); ctx.arc(fx(x), fy(y), 2.1, 0, 6.283); ctx.fill(); }
    if (spec.line) { ctx.strokeStyle = T.hot; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(fx(xl), fy(spec.line.a + spec.line.b * xl)); ctx.lineTo(fx(xh), fy(spec.line.a + spec.line.b * xh)); ctx.stroke(); }
    ctx.fillStyle = T.mute; ctx.textAlign = 'center'; ctx.fillText(spec.xLabel || '', (box.l + box.r) / 2, box.b + 26);
    bind(cv, (p, ev) => {
      if (p.x < box.l || p.x > box.r) { hideTip(); return; }
      const x = xl + (p.x - box.l) / (box.r - box.l) * (xh - xl), y = yl + (box.b - p.y) / (box.b - box.t) * (yh - yl);
      const nearby = spec.points.filter(q => Math.abs(q[0] - x) < (xh - xl) / 40);
      const neg = nearby.filter(q => q[1] < 0).length;
      showTip(ev, `<div class="h">in-sample ≈ ${x.toFixed(2)}</div><div>${nearby.length} splits nearby; ${neg} lost money out of sample</div><div>cursor at out-of-sample ${y.toFixed(2)}</div>`);
    }, null);
  };

  // ------------------------------------------------------------------ bars
  /** Horizontal bars. spec: { rows:[{label,value,sub,color}], fmt, zero:true } */
  C.bars = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const R = spec.rows, n = R.length;
    const labW = Math.min(150, w * 0.36);
    const box = { l: labW, r: w - 54, t: 4, b: h - 18 };
    const vals = R.map(r => r.value).concat([0]);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.06 || 0.1; lo -= pad; hi += pad;
    const fx = v => box.l + (v - lo) / (hi - lo) * (box.r - box.l), rh = (box.b - box.t) / n;
    grid(ctx, box, ticks(lo, hi, Math.max(3, Math.floor((box.r - box.l) / 70))), [], fx, () => 0, spec.fmt || fmt2, () => '');
    ctx.strokeStyle = T.mute; ctx.beginPath(); ctx.moveTo(fx(0) + .5, box.t); ctx.lineTo(fx(0) + .5, box.b); ctx.stroke();
    R.forEach((r, k) => {
      const y = box.t + k * rh, a = fx(Math.min(0, r.value)), b = fx(Math.max(0, r.value));
      ctx.fillStyle = cv._hover === k ? T.ink : (r.color || C.alpha(T.ink, 0.6));
      ctx.fillRect(a, y + rh * 0.25, Math.max(1.5, b - a), rh * 0.5);
      ctx.fillStyle = T.ink; ctx.textAlign = 'right'; ctx.font = '12px "IBM Plex Sans", system-ui, sans-serif'; ctx.fillText(r.label, box.l - 8, y + rh / 2);
      ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.fillStyle = r.value < 0 ? T.bad : T.mute;
      ctx.fillText((spec.fmt || fmt2)(r.value), b + 5 > box.r ? box.r + 4 : b + 5, y + rh / 2);
    });
    bind(cv, (p, ev) => {
      const k = Math.floor((p.y - box.t) / rh); if (k < 0 || k >= n) { hideTip(); return; }
      if (cv._hover !== k) { cv._hover = k; C.bars(cv, spec); }
      showTip(ev, `<div class="h">${esc(R[k].label)}</div><div><b>${(spec.fmt || fmt2)(R[k].value)}</b></div>${R[k].sub ? `<p>${esc(R[k].sub)}</p>` : ''}`);
    }, () => { cv._hover = null; C.bars(cv, spec); });
  };


  // ----------------------------------------------------------------- map
  /**
   * Research credibility map. spec: { points:[{x,y,size,outline,label,current,tip}], xLabel, yLabel,
   *   quadrants:{tr,tl,br,bl}, split:50 }. Axes run 0–100.
   */
  C.map = function (cv, spec) {
    cv._spec = spec;
    const g = setup(cv); if (!g) return;
    const { ctx, w, h } = g, T = C.theme;
    const box = { l: 40, r: w - 12, t: 12, b: h - 34 };
    const fx = v => box.l + v / 100 * (box.r - box.l), fy = v => box.b - v / 100 * (box.b - box.t);
    const sp = spec.split ?? 50;
    const q = spec.quadrants || {};
    const quad = (x0, y0, x1, y1, label, col) => {
      ctx.fillStyle = C.alpha(col, 0.07); ctx.fillRect(fx(x0), fy(y1), fx(x1) - fx(x0), fy(y0) - fy(y1));
      ctx.fillStyle = C.alpha(col, 0.9); ctx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = x0 === 0 ? 'left' : 'right';
      ctx.fillText(label.toUpperCase(), x0 === 0 ? fx(x0) + 8 : fx(x1) - 8, y1 === 100 ? fy(y1) + 12 : fy(y0) - 10);
    };
    quad(sp, sp, 100, 100, q.tr || 'Credible', T.good); quad(0, sp, sp, 100, q.tl || 'Fragile', T.warn);
    quad(sp, 0, 100, sp, q.br || 'Unproven', T.cool); quad(0, 0, sp, sp, q.bl || 'Overfit', T.bad);
    ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
    grid(ctx, box, [0, 25, 50, 75, 100], [0, 25, 50, 75, 100], fx, fy, v => String(v), v => String(v));
    ctx.strokeStyle = C.alpha(T.ink, 0.45); ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(fx(sp) + .5, box.t); ctx.lineTo(fx(sp) + .5, box.b); ctx.moveTo(box.l, fy(sp) + .5); ctx.lineTo(box.r, fy(sp) + .5); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = T.mute; ctx.textAlign = 'center'; ctx.fillText(spec.xLabel || '', (box.l + box.r) / 2, box.b + 26);
    ctx.save(); ctx.translate(11, (box.t + box.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(spec.yLabel || '', 0, 0); ctx.restore();
    const pts = spec.points.slice().sort((a, b) => (a.current ? 1 : 0) - (b.current ? 1 : 0));
    const rad = p => 5 + 13 * Math.sqrt(Math.max(0, Math.min(100, p.size ?? 30)) / 100);
    for (const p of pts) {
      const x = fx(p.x), y = fy(p.y), r = rad(p);
      const oc = p.outline === 'fail' ? T.bad : p.outline === 'warn' ? T.warn : T.good;
      ctx.globalAlpha = p.current ? 1 : 0.35;
      ctx.fillStyle = C.alpha(p.current ? T.accent || T.hot : T.mute, p.current ? 0.35 : 0.25); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
      ctx.strokeStyle = oc; ctx.lineWidth = p.current ? 2.5 : 1.2; ctx.stroke();
      if (p.current) { ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 6.283); ctx.fill(); ctx.textAlign = x > box.r - 120 ? 'right' : 'left'; ctx.fillText(p.label || 'this experiment', x + (x > box.r - 120 ? -r - 5 : r + 5), y - 2); }
      ctx.globalAlpha = 1;
    }
    bind(cv, (pp, ev) => {
      let best = null, bd = Infinity;
      for (const p of pts) { const d = Math.hypot(fx(p.x) - pp.x, fy(p.y) - pp.y); if (d < bd && d <= rad(p) + 4) { bd = d; best = p; } }
      if (!best) { hideTip(); return; }
      showTip(ev, best.tip || `<div class="h">${esc(best.label || '')}</div><div>x ${best.x}, y ${best.y}</div>`);
    }, null);
  };

  /** Export a canvas as a PNG data URL on the theme background, with an optional caption. */
  C.toPNG = function (cv, caption) {
    const k = cv.clientWidth ? cv.width / cv.clientWidth : Math.min(window.devicePixelRatio || 1, 2);
    const pad = caption ? Math.round(24 * k) : 0;
    const out = document.createElement('canvas');
    out.width = cv.width; out.height = cv.height + pad;
    const ctx = out.getContext('2d');
    ctx.fillStyle = C.theme.panel || '#fff'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(cv, 0, 0);
    if (caption) { ctx.fillStyle = C.theme.mute || '#666'; ctx.font = `${Math.round(11 * k)}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textBaseline = 'middle'; ctx.fillText(caption, 8 * k, cv.height + pad / 2); }
    return out.toDataURL('image/png');
  };

  root.OFCharts = C;
})(typeof self !== 'undefined' ? self : this);
