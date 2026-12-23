// Pandich Lab on the phone: markdown for Panda's answers and the Pine renderer (plots, candles, markers, labels/lines/boxes, tables).
// The same drawing rules as public/app.js on the PC, for one chart, without the desktop panels around it. A rendering fix belongs in both files.
(() => {
'use strict';
const LWC = window.LightweightCharts;
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// Markdown for Panda's answers: fenced/inline code, headings, lists, tables (GFM), quotes, hr, **bold**, *italic*, ~~strike~~, https links.
// Everything is escaped first; only the tags below are produced.
function mdInline(t) {
  const ic = [];
  let h = esc(t).replace(/`([^`\n]+)`/g, (_, c) => { ic.push(`<code>${c}</code>`); return `\u0001${ic.length - 1}\u0001`; });
  h = h.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, a, u) => `<a href="${u}" target="_blank" rel="noopener">${a}</a>`)
    .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<i>$2</i>')
    .replace(/~~(?=\S)([^~\n]*?\S)~~/g, '<s>$1</s>');
  return h.replace(/\u0001(\d+)\u0001/g, (_, i) => ic[+i]);
}
function md(src) {
  const codes = [];
  const s = String(src == null ? '' : src).replace(/\r\n?/g, '\n')
    .replace(/```[\w+#-]*[^\S\n]*\n?([\s\S]*?)```/g, (_, c) => { codes.push(`<pre>${esc(c.replace(/\n$/, ''))}</pre>`); return `\n\u0000${codes.length - 1}\u0000\n`; });
  const L = s.split('\n'), out = []; let para = [];
  const flush = () => { if (para.length) { out.push(`<p>${para.map(mdInline).join('<br>')}</p>`); para = []; } };
  const cells = r => { let t = r.trim(); if (t.startsWith('|')) t = t.slice(1); if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1); const r2 = []; let cur = '', tick = false; for (let k = 0; k < t.length; k++) { const ch = t[k]; if (ch === '\\' && t[k + 1] === '|') { cur += '|'; k++; } else if (ch === '`') { tick = !tick; cur += ch; } else if (ch === '|' && !tick) { r2.push(cur.trim()); cur = ''; } else cur += ch; } r2.push(cur.trim()); return r2; };
  const isSep = l => /\|/.test(l) && cells(l).every(c => /^:?-+:?$/.test(c));
  const LI = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; let m;
    if ((m = l.match(/^\u0000(\d+)\u0000$/))) { flush(); out.push(codes[+m[1]]); continue; }
    if (!l.trim()) { flush(); continue; }
    if ((m = l.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/))) { flush(); out.push(`<div class="md-h md-h${Math.min(3, m[1].length)}">${mdInline(m[2])}</div>`); continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); continue; }
    if (l.includes('|') && i + 1 < L.length && isSep(L[i + 1])) {
      flush();
      const head = cells(l), al = cells(L[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : '');
      const st = j => al[j] ? ` style="text-align:${al[j]}"` : '';
      const rows = []; i += 2;
      while (i < L.length && L[i].includes('|') && L[i].trim()) rows.push(cells(L[i++]));
      i--;
      out.push(`<div class="md-tw"><table class="md-t"><thead><tr>${head.map((c, j) => `<th${st(j)}>${mdInline(c)}</th>`).join('')}</tr></thead><tbody>${
        rows.map(r => `<tr>${head.map((_, j) => `<td${st(j)}>${mdInline(r[j] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s{0,3}>/.test(l)) {
      flush(); const q = [];
      while (i < L.length && /^\s{0,3}>/.test(L[i])) q.push(L[i++].replace(/^\s{0,3}>\s?/, ''));
      i--; out.push(`<blockquote>${q.map(mdInline).join('<br>')}</blockquote>`); continue;
    }
    if ((m = l.match(LI))) {
      flush();
      const ordered = /\d/.test(m[2]), items = [];
      while (i < L.length) {
        const mm = L[i].match(LI);
        if (mm && (mm[1].length >= 2 || /\d/.test(mm[2]) === ordered)) { items.push({ lvl: Math.min(3, Math.floor(mm[1].length / 2)), t: mm[3] }); i++; }
        else if (items.length && L[i].trim() && /^\s{2,}/.test(L[i]) && !LI.test(L[i])) { items[items.length - 1].t += '\n' + L[i].trim(); i++; }
        else break;
      }
      i--;
      const tag = ordered ? 'ol' : 'ul', start = ordered ? parseInt(m[2], 10) : 1;
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${items.map(it => `<li${it.lvl ? ` class="md-l${it.lvl}"` : ''}>${it.t.split('\n').map(mdInline).join('<br>')}</li>`).join('')}</${tag}>`);
      continue;
    }
    para.push(l);
  }
  flush();
  return `<div class="md">${out.join('').replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i])}</div>`;
}
function fmt(n, d = 2) { return (n === null || n === undefined || !Number.isFinite(+n)) ? '—' : (+n).toFixed(d); }

/** S = { bars, scripts: [{ visible, result }] } (shared with the page), cv = overlay canvas, tablesEl = host of the Pine tables */
function createRenderer({ chart, candles, S, cv, tablesEl }) {
const g = cv.getContext('2d');
const markersApi = LWC.createSeriesMarkers(candles, []);
let indicatorSeries = [], priceLines = [];
function seriesFor(sp, paneIndex) {
  const st = String(sp.style || '');
  const clear = isClear(sp.color) && sp.data.every(d => !d.c || isClear(d.c)); // e.g. plot(x, color = color.new(black, 100)) used only for fill()
  const base = { title: clear || sp.noScale ? '' : sp.title, color: sp.color, priceLineVisible: false, lastValueVisible: !clear && !sp.noScale, crosshairMarkerVisible: !clear };
  let ser;
  if (st.includes('histogram') || st.includes('columns')) ser = chart.addSeries(LWC.HistogramSeries, { ...base, base: 0 }, paneIndex);
  else if (st.includes('area')) ser = chart.addSeries(LWC.AreaSeries, { ...base, lineColor: sp.color, topColor: sp.color + '55', bottomColor: 'rgba(0,0,0,0)', lineWidth: Math.min(4, sp.linewidth || 1) }, paneIndex);
  else {
    const opts = { ...base, lineWidth: Math.min(4, sp.linewidth || 1) };
    if (st.includes('step')) opts.lineType = LWC.LineType.WithSteps;
    if (st.includes('circles') || st.includes('cross')) { opts.lineVisible = false; opts.pointMarkersVisible = true; }
    ser = chart.addSeries(LWC.LineSeries, opts, paneIndex);
  }
  const isArea = st.includes('area');
  // plot.style_linebr: the line must break on na. Lightweight Charts joins points across whitespace, but a segment is drawn
  // with the style of its START point → make the last point before every gap transparent.
  const br = st.includes('linebr') && !isArea;
  let lastVal = -1; if (br) for (let i = sp.data.length - 1; i >= 0; i--) if (sp.data[i].v !== null) { lastVal = i; break; }
  ser.setData(sp.data.map((d, i, arr) => {
    if (d.v === null) return { time: d.t };
    const gapNext = br && i < lastVal && arr[i + 1].v === null; // the series' final point keeps its colour (price-scale label)
    return gapNext ? { time: d.t, value: d.v, color: 'rgba(0,0,0,0)' } : (d.c && !isArea ? { time: d.t, value: d.v, color: d.c } : { time: d.t, value: d.v });
  }));
  indicatorSeries.push(ser);
  return ser;
}

// plotcandle / plotbar → a candlestick or OHLC-bar series (per-bar colours from the script)
function candleSeriesFor(cs, paneIndex) {
  const up = cs.color || '#26a69a', dn = cs.color || '#ef5350', title = /#\d+$/.test(cs.title) ? '' : cs.title;
  const base = { title, priceLineVisible: false, lastValueVisible: true, upColor: up, downColor: dn };
  const ser = cs.bars ? chart.addSeries(LWC.BarSeries, base, paneIndex)
    : chart.addSeries(LWC.CandlestickSeries, { ...base, wickUpColor: up, wickDownColor: dn, borderUpColor: up, borderDownColor: dn }, paneIndex);
  ser.setData(cs.data.map(d => {
    if (d.o === null) return { time: d.t };
    const p = { time: d.t, open: d.o, high: d.h, low: d.l, close: d.c };
    if (d.col) p.color = d.col;
    if (!cs.bars) { if (d.wick) p.wickColor = d.wick; if (d.border || d.col) p.borderColor = d.border || d.col; }
    return p;
  }));
  indicatorSeries.push(ser);
  return ser;
}

function clearIndicators() {
  for (const p of priceLines) { try { p.series.removePriceLine(p.line); } catch { /* already gone */ } }
  priceLines = [];
  for (const s of indicatorSeries) { try { chart.removeSeries(s); } catch { /* already gone */ } }
  indicatorSeries = [];
  for (let i = chart.panes().length - 1; i >= 1; i--) if (!chart.panes()[i].getSeries().length) chart.removePane(i);
}
// colours, widths and hidden plots chosen on the PC (the «Стиль» tab)
function styledPlot(s, sp, i) {
  const o = s.style && s.style[sp.title || '#' + i]; if (!o) return sp; if (o.hide) return null;
  const r = { ...sp }; if (o.width) r.linewidth = o.width;
  if (o.color) { r.color = o.color; r.data = sp.data.map(d => (d.c && !isClear(d.c) ? { t: d.t, v: d.v, c: o.color } : d)); }
  return r;
}
function render() {
  clearIndicators();
  const markers = []; let nextPane = 1;
  for (const s of S.scripts) {
    if (!s.visible || !s.result) continue;
    const R = s.result, own = [];
    const sub = R.series.some(x => x.pane !== 0 && !x.hidden) || (R.candles || []).some(x => x.pane !== 0) || (!R.overlay && R.hlines.length) ? nextPane++ : null;
    for (const [i, sp0] of R.series.entries()) { const sp = sp0.hidden ? null : styledPlot(s, sp0, i); if (!sp) continue; const p = sp.pane === 0 ? 0 : sub; own.push({ api: seriesFor(sp, p), pane: p }); }
    for (const cs of R.candles || []) { const p = cs.pane === 0 ? 0 : sub; own.push({ api: candleSeriesFor(cs, p), pane: p }); }
    for (const h of R.hlines) {
      let host = R.overlay ? candles : (own.find(x => x.pane === sub) || {}).api;
      if (!host && sub !== null) host = seriesFor({ title: '', style: 'style_line', color: 'rgba(0,0,0,0)', data: S.bars.map(b => ({ t: b.time, v: null })) }, sub);
      if (host) priceLines.push({ series: host, line: host.createPriceLine({ price: h.price, color: h.color, lineWidth: 1, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: true, title: '' }) });
    }
    markers.push(...R.markers);
    if (R.strategy) for (const t of R.strategy.closedtrades.concat(R.strategy.opentrades)) {
      const long = (t.size || 0) >= 0;
      markers.push({ time: t.entry_time, position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: long ? '#2962ff' : '#ff6d00', text: t.entry_id || '' });
      if (t.exit_time) markers.push({ time: t.exit_time, position: long ? 'aboveBar' : 'belowBar', shape: 'circle', color: (t.profit || 0) >= 0 ? '#26a69a' : '#ef5350', text: fmt(t.profit, 2) });
    }
  }
  const valid = new Set(S.bars.map(b => b.time));
  markersApi.setMarkers(markers.filter(m => valid.has(m.time)).sort((a, b) => a.time - b.time));
  renderTables(); requestDraw();
}

// time (sec, may be fractional/future) → logical index on the chart's own bar array
function T2L(t) {
  const b = S.bars, n = b.length; if (!n || t === null || t === undefined) return null;
  const step = n > 1 ? b[n - 1].time - b[n - 2].time : 60;
  if (t <= b[0].time) return (t - b[0].time) / step;
  if (t >= b[n - 1].time) return n - 1 + (t - b[n - 1].time) / step;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].time <= t) lo = m; else hi = m; }
  return lo + (t - b[lo].time) / (b[hi].time - b[lo].time);
}

// ───────── overlay canvas: labels / lines / boxes / bgcolor / fills ─────────
let drawPending = false;
function requestDraw() { if (!drawPending) { drawPending = true; requestAnimationFrame(draw); } }
function dash(style, w) { const s = String(style || ''); return s.includes('dash') ? [6 * w, 4 * w] : s.includes('dot') ? [w, 3 * w] : []; }

function draw() {
  drawPending = false;
  const w = chart.timeScale().width();
  const h = chart.paneSize(0).height;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px';
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!S.bars.length) return;
  const ts = chart.timeScale();
  const X = li => ts.logicalToCoordinate(li);
  const Y = p => candles.priceToCoordinate(p);
  const idxByTime = new Map(S.bars.map((b, i) => [b.time, i]));
  const range = ts.getVisibleLogicalRange();
  const lo = range ? range.from - 2 : 0, hi = range ? range.to + 2 : S.bars.length;
  const barW = Math.max(1, (X(1) ?? 1) - (X(0) ?? 0));

  for (const s of S.scripts) {
    if (!s.visible || !s.result) continue;
    const R = s.result;
    // bgcolor (overlay scripts only — price pane)
    if (R.overlay) for (const b of R.bg) {
      const i = idxByTime.get(b.t); if (i === undefined || i < lo || i > hi) continue;
      const x = X(i); if (x === null) continue;
      g.fillStyle = b.c; g.fillRect(x - barW / 2, 0, barW, h);
    }
    // fill() between two price-pane plots
    for (const f of R.fills) {
      const p1 = R.series.find(x => x.title === f.plot1), p2 = R.series.find(x => x.title === f.plot2);
      if (!p1 || !p2 || p1.pane !== 0 || p2.pane !== 0) continue;
      const cmap = new Map(f.data.map(d => [d.t, d.c]));
      for (let k = 1; k < p1.data.length; k++) {
        const i = idxByTime.get(p1.data[k].t); if (i === undefined || i < lo || i > hi) continue;
        const a1 = p1.data[k - 1].v, b1 = p1.data[k].v, a2 = p2.data[k - 1] && p2.data[k - 1].v, b2 = p2.data[k] && p2.data[k].v;
        const c = cmap.get(p1.data[k].t) || f.color;
        if ([a1, b1, a2, b2].some(v => v === null || v === undefined) || !c) continue;
        const x0 = X(i - 1), x1 = X(i); if (x0 === null || x1 === null) continue;
        g.fillStyle = c; g.beginPath();
        g.moveTo(x0, Y(a1)); g.lineTo(x1, Y(b1)); g.lineTo(x1, Y(b2)); g.lineTo(x0, Y(a2)); g.closePath(); g.fill();
      }
    }
    if (!R.overlay && !R.labels.length && !R.lines.length && !R.boxes.length && !(R.polylines || []).length && !(R.linefills || []).length) continue;
    // a line's screen segment with extend.left/right/both applied (shared by lines and linefills)
    const seg = l => {
      const a = T2L(l.t1), b = T2L(l.t2); if (a === null || b === null) return null;
      let x1 = X(a), x2 = X(b), y1 = Y(l.y1), y2 = Y(l.y2);
      if ([x1, x2, y1, y2].some(v => v === null)) return null;
      const ext = String(l.extend || 'none');
      if (x2 !== x1 && (ext.includes('right') || ext.includes('both'))) { const k = (y2 - y1) / (x2 - x1); const nx = x2 > x1 ? w : 0; y2 = y2 + k * (nx - x2); x2 = nx; }
      if (x2 !== x1 && (ext.includes('left') || ext.includes('both'))) { const k = (y2 - y1) / (x2 - x1); const nx = x1 < x2 ? 0 : w; y1 = y1 + k * (nx - x1); x1 = nx; }
      return [x1, y1, x2, y2];
    };
    // linefill: the area between two lines (under the lines themselves)
    for (const f of R.linefills || []) {
      const A = seg(f.a), B = seg(f.b); if (!A || !B || isClear(f.color)) continue;
      g.fillStyle = f.color; g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(A[2], A[3]); g.lineTo(B[2], B[3]); g.lineTo(B[0], B[1]); g.closePath(); g.fill();
    }
    // polyline: a path through chart.point's (optionally closed, curved, filled)
    for (const pl of R.polylines || []) {
      const P = pl.points.map(q => { const li = T2L(q.t); const x = li === null ? null : X(li), y = Y(q.y); return x === null || y === null ? null : [x, y]; }).filter(Boolean);
      if (P.length < 2) continue;
      g.beginPath(); g.moveTo(P[0][0], P[0][1]);
      if (pl.curved && P.length > 2) { for (let k = 1; k < P.length - 1; k++) { const mx = (P[k][0] + P[k + 1][0]) / 2, my = (P[k][1] + P[k + 1][1]) / 2; g.quadraticCurveTo(P[k][0], P[k][1], mx, my); } g.lineTo(P[P.length - 1][0], P[P.length - 1][1]); }
      else for (let k = 1; k < P.length; k++) g.lineTo(P[k][0], P[k][1]);
      if (pl.closed) g.closePath();
      if (pl.fill && !isClear(pl.fill)) { g.fillStyle = pl.fill; g.fill(); }
      if (!isClear(pl.color)) { g.strokeStyle = pl.color; g.lineWidth = pl.width || 1; g.setLineDash(dash(pl.style, g.lineWidth)); g.stroke(); g.setLineDash([]); }
    }
    // boxes
    for (const b of R.boxes) {
      const bl1 = T2L(b.t1), bl2 = T2L(b.t2); if (bl1 === null || bl2 === null) continue;
      let x1 = X(bl1), x2 = X(bl2); const y1 = Y(b.top), y2 = Y(b.bottom);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
      const ext = String(b.extend || 'none');
      if (ext.includes('right') || ext.includes('both')) x2 = w;
      if (ext.includes('left') || ext.includes('both')) x1 = 0;
      if (b.bgcolor) { g.fillStyle = b.bgcolor; g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); }
      if (b.border_color && (b.border_width ?? 1) > 0) {
        g.strokeStyle = b.border_color; g.lineWidth = b.border_width || 1; g.setLineDash(dash(b.border_style, g.lineWidth));
        g.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); g.setLineDash([]);
      }
      if (b.text) { g.fillStyle = b.text_color || '#ddd'; g.font = '11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.text, (x1 + x2) / 2, (y1 + y2) / 2); }
    }
    // lines
    for (const l of R.lines) {
      const sg = seg(l); if (!sg) continue;
      const [x1, y1, x2, y2] = sg;
      g.strokeStyle = l.color || '#2962ff'; g.lineWidth = l.width || 1; g.setLineDash(dash(l.style, g.lineWidth));
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
    }
    // labels
    g.textBaseline = 'middle'; g.textAlign = 'center';
    for (const lb of R.labels) {
      const fpx = Math.max(9, Math.min(20, pinePx(lb.size) - 1)), lh = fpx + 2;
      g.font = `${lb.fromShape ? '600 ' : ''}${fpx}px sans-serif`;
      const lli = T2L(lb.t); if (lli === null || lli < lo || lli > hi) continue;
      const x = X(lli); if (x === null) continue;
      let price = lb.y;
      const bi = Math.round(lli);
      if (S.bars[bi] && (lb.yloc === 'ab' || lb.yloc === 'abovebar')) price = S.bars[bi].high;
      if (S.bars[bi] && (lb.yloc === 'bl' || lb.yloc === 'belowbar')) price = S.bars[bi].low;
      const y = Y(price); if (y === null) continue;
      const lines = String(lb.text || '').split('\n');
      const tw = Math.max(8, ...lines.map(t => g.measureText(t).width)) + 10, th = lines.length * lh + 6;
      const st = String(lb.style || '');
      let bx = x - tw / 2, by = y - th / 2;
      if (st.includes('label_down') || st.includes('arrowdown') || st.includes('triangledown')) by = y - th - 6;
      else if (st.includes('label_up') || st.includes('arrowup') || st.includes('triangleup')) by = y + 6;
      else if (st.includes('label_left')) bx = x + 6;
      else if (st.includes('label_right')) bx = x - tw - 6;
      const none = st.includes('none') || !lb.color || /#[0-9a-f]{6}00$/i.test(lb.color);
      if (!none) {
        g.fillStyle = lb.color; g.beginPath(); g.roundRect ? g.roundRect(bx, by, tw, th, 3) : g.rect(bx, by, tw, th); g.fill();
        g.beginPath();
        if (by < y - th / 2) { g.moveTo(x - 4, by + th); g.lineTo(x + 4, by + th); g.lineTo(x, y); }
        else if (by > y - th / 2) { g.moveTo(x - 4, by); g.lineTo(x + 4, by); g.lineTo(x, y); }
        g.fill();
      }
      g.fillStyle = lb.textcolor || (none ? lb.color || '#ddd' : '#fff');
      lines.forEach((t, k) => g.fillText(t, bx + tw / 2, by + 3 + lh / 2 + k * lh));
    }
  }
}

const PINE_PX = { auto: 11, tiny: 9, small: 11, normal: 13, large: 18, huge: 28 };
function pinePx(sz) { if (typeof sz === 'number' && sz > 0) return sz; const k = String(sz || 'auto').replace(/^size[._]/, '').toLowerCase(); return PINE_PX[k] || 11; }
const isClear = c => !c || c === 'transparent' || /^#[0-9a-f]{6}00$/i.test(c) || /^rgba\(.*,\s*0(\.0+)?\s*\)$/i.test(c);
const alignOf = (a, d) => { const k = String(a || '').toLowerCase(); return k.includes('left') ? 'left' : k.includes('right') ? 'right' : k.includes('top') ? 'top' : k.includes('bottom') ? 'bottom' : k.includes('center') ? (d === 'v' ? 'middle' : 'center') : (d === 'v' ? 'middle' : 'center'); };
function renderTables() {
  const host = tablesEl; host.innerHTML = '';
  const ph = chart.paneSize(0).height, pw = chart.timeScale().width();
  for (const s of S.scripts) {
    if (!s.visible || !s.result) continue;
    for (const t of s.result.tables) {
      const rows = t.cells || [];
      if (!rows.some(r => (r || []).some(c => c && c.text !== ''))) continue; // nothing to show yet
      const span = {}; // "r,c" → {cs, rs} for merge origins
      for (const m of t.merges || []) span[`${m.r0},${m.c0}`] = { cs: m.c1 - m.c0 + 1, rs: m.r1 - m.r0 + 1 };
      const covered = new Set();
      for (const m of t.merges || []) for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered.add(`${r},${c}`);
      const bw = Number(t.border_width) || 0, fw = Number(t.frame_width) || 0;
      const bc = !isClear(t.border_color) && bw ? `${bw}px solid ${t.border_color}` : 'none';
      const el = document.createElement('table'); el.className = 'pt';
      el.style.background = isClear(t.bgcolor) ? 'transparent' : t.bgcolor;
      el.style.border = fw && !isClear(t.frame_color) ? `${fw}px solid ${t.frame_color}` : 'none';
      el.innerHTML = rows.map((r, ri) => '<tr>' + (r || []).map((c, ci) => {
        if (covered.has(`${ri},${ci}`)) return '';
        const sp = span[`${ri},${ci}`]; const attr = sp ? `${sp.cs > 1 ? ` colspan="${sp.cs}"` : ''}${sp.rs > 1 ? ` rowspan="${sp.rs}"` : ''}` : '';
        if (!c) return `<td${attr} style="border:${bc}"></td>`;
        const st = [`color:${isClear(c.text_color) ? '#d1d4dc' : c.text_color}`, `background:${isClear(c.bgcolor) ? 'transparent' : c.bgcolor}`, `font-size:${pinePx(c.text_size)}px`,
          `text-align:${alignOf(c.text_halign, 'h')}`, `vertical-align:${alignOf(c.text_valign, 'v')}`, `border:${bc}`];
        if (Number(c.width) > 0) st.push(`width:${(c.width / 100 * pw).toFixed(0)}px`);
        if (Number(c.height) > 0) st.push(`height:${(c.height / 100 * ph).toFixed(0)}px`);
        return `<td${attr} style="${esc(st.join(';'))}">${esc(c.text).replace(/\n/g, '<br>')}</td>`;
      }).join('') + '</tr>').join('');
      const pos = String(t.position || 'top_right').replace(/^position[._]/, '');
      host.appendChild(el);
      const k = Math.max(0.6, Math.min(1, (pw - 16) / el.offsetWidth, ph * 0.6 / el.offsetHeight)); // a table made for a PC screen: smaller, inside the chart
      if (k < 1) { el.style.transformOrigin = '0 0'; el.style.transform = `scale(${k})`; }
      const W = el.offsetWidth * k, H = el.offsetHeight * k;
      el.style.left = (pos.endsWith('left') ? 8 : pos.endsWith('center') ? (pw - W) / 2 : pw - W - 8) + 'px';
      el.style.top = (pos.startsWith('top') ? Math.max(30, (document.getElementById('legend') || {}).offsetHeight + 14 || 0) : pos.startsWith('middle') ? (ph - H) / 2 : ph - H - 8) + 'px';
    }
  }
}

// ───────── the price itself: chart types and barcolor(), as on the PC ─────────
const UP = '#26a69a', DN = '#ef5350', STYLE = { upColor: UP, downColor: DN, borderVisible: true, wickVisible: true, lastValueVisible: true, priceLineVisible: true };
let view = null, viewType = null;
function heikin(bars) {
  let po = null, pc = null;
  return bars.map(b => { const c = (b.open + b.high + b.low + b.close) / 4, o = po === null ? (b.open + b.close) / 2 : (po + pc) / 2; po = o; pc = c; return { time: b.time, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c }; });
}
const ohlc = b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
const point = b => (viewType === 'bars' ? ohlc(b) : viewType === 'columns' ? { time: b.time, value: b.close, color: b.close >= b.open ? 'rgba(38,166,154,.75)' : 'rgba(239,83,80,.75)' } : { time: b.time, value: b.close });
const VIEWS = {
  bars: () => chart.addSeries(LWC.BarSeries, { upColor: UP, downColor: DN, thinBars: false }, 0),
  line: () => chart.addSeries(LWC.LineSeries, { color: '#2962ff', lineWidth: 2 }, 0),
  step: () => chart.addSeries(LWC.LineSeries, { color: '#2962ff', lineWidth: 2, lineType: LWC.LineType.WithSteps }, 0),
  area: () => chart.addSeries(LWC.AreaSeries, { lineColor: '#2962ff', topColor: 'rgba(41,98,255,.35)', bottomColor: 'rgba(41,98,255,.02)', lineWidth: 2 }, 0),
  columns: () => chart.addSeries(LWC.HistogramSeries, {}, 0),
};
function renderBars() {
  const t = S.chartType, own = VIEWS[t];
  if (view && viewType !== t) { try { chart.removeSeries(view); } catch { /* gone */ } view = null; viewType = null; }
  if (!own) {
    candles.applyOptions(t === 'hollow' ? { ...STYLE, upColor: 'rgba(0,0,0,0)' } : STYLE);
    const bc = new Map(); for (const s of S.scripts) if (s.visible && s.result) for (const b of s.result.barcolors || []) bc.set(b.t, b.c);
    candles.setData((t === 'ha' ? heikin(S.bars) : S.bars.map(ohlc)).map(b => { const c = bc.get(b.time); return c ? { ...b, color: c, borderColor: c, wickColor: c } : b; }));
    return;
  }
  candles.applyOptions({ upColor: 'rgba(0,0,0,0)', downColor: 'rgba(0,0,0,0)', borderVisible: false, wickVisible: false, lastValueVisible: false, priceLineVisible: false });
  candles.setData(S.bars.map(ohlc)); viewType = t; view ||= own();
  if (t === 'columns' && S.bars.length) view.applyOptions({ base: Math.min(...S.bars.map(b => b.low)) });
  view.setData(S.bars.map(point));
}
function updateBar(b) {
  candles.update(S.chartType === 'ha' ? heikin(S.bars.slice(-300)).at(-1) : ohlc(b));
  if (view) view.update(point(b));
}
return { render: () => { renderBars(); render(); }, renderBars, updateBar, requestDraw, renderTables };
}
window.QLRender = { esc, md, fmt, createRenderer };
})();
