// Pandich Lab on the phone: chart, Panda, signals. Talks to the PC through the phone listener (mobile.mjs); all work runs on the PC.
(() => {
'use strict';
const LWC = window.LightweightCharts, { esc, md, fmt, createRenderer } = window.QLRender;
const $ = id => document.getElementById(id), T = x => (window.QLI18n ? window.QLI18n.t(x) : x);
const store = {
  get(k, d) { try { const v = localStorage.getItem('m.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('m.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
const newSession = () => 'phone-' + Math.random().toString(36).slice(2, 12);
const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const S = {
  symbol: store.get('symbol', ''), interval: store.get('interval', '15m'), bars: [], prev: null, digits: 2,
  scripts: store.get('scripts', []).map(s => ({ ...s, id: s.id || newId(), visible: s.visible !== false, result: null })), selectedId: null,
  session: store.get('session', '') || newSession(), busy: false, symbols: [], sig: null, tab: 'chart', in: false,
  chartType: store.get('ctype', 'candles'), scale: store.get('scale', 0), attach: [],
};
store.set('session', S.session);
const scriptsData = () => S.scripts.map(({ id, name, code, inputs, style, visible, file }) => ({ id, name, code, inputs, style, visible, file }));
let SYNC = null; // the chart shared with the PC (sync.js)
const saveScripts = () => { store.set('scripts', scriptsData()); $('indN').textContent = S.scripts.filter(s => s.visible).length || ''; if (SYNC) SYNC.touch('scripts'); paintLegend(); };

// ───────── requests: 401 → sign-in screen, no answer → «ПК не в сети» ─────────
class Offline extends Error {}
async function api(path, body, ms = 60000) {
  let r;
  try { r = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) }); }
  catch (e) { throw e.name === 'TimeoutError' && ms > 10000 ? new Error('ПК отвечает слишком долго') : new Offline('ПК не в сети'); }
  if (r.status === 401) { showLogin(); throw new Error('нужен вход по коду'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { refused: r.status === 400 });
  return j;
}
let misses = 0, pinging = false;
async function ping() {
  if (document.hidden || pinging || !$('login').classList.contains('hidden')) return;
  pinging = true;
  try {
    await api('/api/version', null, 4000);
    const back = !$('offline').classList.contains('hidden'); misses = 0; $('offline').classList.add('hidden');
    if (back || !S.in) await enter();
  } catch (e) { if (e instanceof Offline && ++misses >= 2) $('offline').classList.remove('hidden'); }
  finally { pinging = false; }
}
setInterval(ping, 5000);
$('retry').onclick = () => { misses = 1; ping(); };
function showLogin() { S.in = false; stopStream(); $('app').classList.add('hidden'); $('offline').classList.add('hidden'); $('login').classList.remove('hidden'); }
$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('loginErr').textContent = '';
  const code = $('code').value.replace(/\D/g, ''); if (code.length !== 6) { $('loginErr').textContent = 'В коде 6 цифр'; return; }
  try {
    const name = /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Телефон';
    const r = await fetch('/api/m/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name }), signal: AbortSignal.timeout(8000) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Не удалось войти');
    $('code').value = ''; $('code').blur(); $('login').classList.add('hidden'); await enter();
  } catch (err) { $('loginErr').textContent = err.name === 'TimeoutError' || err instanceof TypeError ? 'ПК не отвечает' : err.message; }
};

// ───────── chart ─────────
const chart = LWC.createChart($('chart'), {
  autoSize: true,
  layout: { background: { color: '#0D0F12' }, textColor: '#9AA1AC', attributionLogo: true, panes: { separatorColor: '#262B34' } },
  grid: { vertLines: { color: '#171A20' }, horzLines: { color: '#171A20' } },
  rightPriceScale: { borderColor: '#262B34' }, timeScale: { borderColor: '#262B34', timeVisible: true, rightOffset: 4, barSpacing: 7 },
  crosshair: { mode: LWC.CrosshairMode.Normal },
});
const candles = chart.addSeries(LWC.CandlestickSeries, { upColor: '#26a69a', downColor: '#ef5350', borderUpColor: '#26a69a', borderDownColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350' });
const DR = () => window.QLDraw;
const redrawTools = () => { if (DR()) DR().redraw(); };
window.QL = { chart, candles, getBars: () => S.bars, getSymbol: () => S.symbol, getInterval: () => S.interval }; // for drawings.js
const R = createRenderer({ chart, candles, S, cv: $('overlay'), tablesEl: $('tables') });
chart.timeScale().subscribeVisibleLogicalRangeChange(R.requestDraw);
new ResizeObserver(() => { R.requestDraw(); R.renderTables(); }).observe($('chart'));
for (const ev of ['touchmove', 'touchend', 'pointerup', 'wheel']) $('chart').addEventListener(ev, () => { R.requestDraw(); redrawTools(); }, { passive: true }); // the price scale moves without a time-range event

const chartMsg = (t = '') => { $('chartMsg').textContent = t; };
function paintPrice() {
  const last = S.bars.at(-1); $('symTxt').textContent = S.symbol; $('chatCtx').textContent = `${S.symbol} · ${S.interval}`;
  $('pxTxt').textContent = last ? fmt(last.close, S.digits) : '—';
  const c = last && S.prev ? (last.close / S.prev - 1) * 100 : null;
  $('chgTxt').textContent = c === null ? '' : `${c >= 0 ? '+' : ''}${c.toFixed(2)}%`; $('chgTxt').className = c >= 0 ? 'up' : 'dn';
}
let loadId = 0;
async function loadChart() {
  const id = ++loadId, { symbol, interval } = S; stopStream(); paintTfs();
  if (!S.bars.length) chartMsg('загрузка…');
  try {
    const [k, q] = await Promise.all([api(`/api/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=1000`), api(`/api/quotes?symbols=${encodeURIComponent(symbol)}`).catch(() => null)]);
    if (id !== loadId) return;
    const x = q && q.quotes && q.quotes[0];
    S.prev = x && !x.error ? x.prevClose : null; S.digits = x && Number.isFinite(x.digits) ? x.digits : 2;
    const key = `${symbol}|${interval}`, fresh = S.shown !== key; S.shown = key;
    S.bars = k.bars; candles.applyOptions({ priceFormat: { type: 'price', precision: S.digits, minMove: 1 / 10 ** S.digits } });
    R.renderBars();
    if (fresh) { chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().scrollToRealTime(); }
    window.dispatchEvent(new Event('ql:data')); chartMsg(); paintPrice(); startStream(); runAll();
  } catch (e) { if (id === loadId) { S.bars = []; candles.setData([]); for (const s of S.scripts) s.result = null; S.shown = null; R.render(); chartMsg(e.message); paintPrice(); } }
}
let runId = 0;
async function runAll() {
  const id = ++runId, { symbol, interval } = S;
  await Promise.all(S.scripts.filter(s => s.visible).map(async s => {
    try { const r = await api('/api/run', { code: s.code, symbol, interval, limit: 1000, inputs: s.inputs || {} }, 120000); if (id === runId) { s.result = r.ok ? r.result : null; s.error = r.ok ? null : r.error; } }
    catch (e) { if (id === runId) { s.result = null; s.error = e.message; } }
  }));
  if (id !== runId) return;
  R.render(); redrawTools(); paintLegend(); const bad = S.scripts.find(s => s.visible && s.error); chartMsg(bad ? `${bad.name}: ${bad.error}`.slice(0, 120) : '');
}
async function runOne(s) {
  try { const r = await api('/api/run', { code: s.code, symbol: S.symbol, interval: S.interval, limit: 1000, inputs: s.inputs || {} }, 120000); s.result = r.ok ? r.result : null; s.error = r.ok ? null : r.error; }
  catch (e) { s.result = null; s.error = e.message; }
  chartMsg(s.error ? `${s.name}: ${s.error}`.slice(0, 120) : '');
}

// ───────── indicators on the chart: a name opens everything one can do with it ─────────
const renderAll = () => { R.render(); redrawTools(); paintLegend(); };
function paintLegend() {
  const all = S.scripts, show = all.length > 3 ? all.slice(0, 2) : all;
  $('legend').innerHTML = show.map(s => `<button data-s="${esc(s.id)}" class="${s.visible ? '' : 'off'}${s.error ? ' bad' : ''}"><span data-noi18n>${esc(s.name)}</span></button>`).join('') + (all.length > show.length ? `<button data-all><span>${esc(T('ещё'))} ${all.length - show.length}</span></button>` : '');
}
$('legend').onclick = e => { const b = e.target.closest('[data-s]'); if (e.target.closest('[data-all]')) return $('indBtn').click(); const s = b && S.scripts.find(x => x.id === b.dataset.s); if (s) scriptMenu(s); };
const openInputs = (s, t) => window.QLInputs.open(s, t, { run: runOne, render: renderAll, save: saveScripts });
function scriptMenu(s) {
  const strat = window.QLValidate && window.QLValidate.isStrategy(s), item = (a, t) => `<button class="row act" data-a="${a}">${t}</button>`;
  const box = sheet(s.name, `${s.error ? `<p class="empty bad" data-noi18n>${esc(s.error)}</p>` : ''}${item('cfg', 'Настройки')}${item('code', 'Код')}${item('eye', s.visible ? 'Скрыть' : 'Показать на графике')}${item('ask', 'Изменить с Panda')}${strat ? item('val', 'Проверить стратегию') : ''}${item('rp', 'Проверить перерисовку')}${item('del', 'Убрать с графика')}`);
  box.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a; closeSheet(); box.onclick = null;
    if (a === 'cfg') { if (!s.result) { chartMsg('загрузка…'); await runOne(s); } if (s.result) openInputs(s); else ED.open(s.id); }
    if (a === 'code') ED.open(s.id);
    if (a === 'eye') { s.visible = !s.visible; saveScripts(); runAll(); }
    if (a === 'ask') { select(s.id); tab('panda'); $('prompt').focus(); }
    if (a === 'val') window.QLValidate.openSetup(s);
    if (a === 'rp') window.QLRepaint.open(s);
    if (a === 'del') { S.scripts = S.scripts.filter(x => x !== s); if (S.selectedId === s.id) select(null); saveScripts(); runAll(); }
  };
}

// ───────── what the chart shows: timeframes, type, scale ─────────
const TYPES = { candles: 'Свечи', hollow: 'Полые свечи', bars: 'Бары', ha: 'Heikin Ashi', line: 'Линия', step: 'Ступенчатая линия', area: 'Область', columns: 'Столбцы' };
const SCALES = [[0, 'Обычная'], [1, 'Логарифмическая'], [2, 'Проценты']];
function openView() {
  const seg = (list, cur, k) => `<div class="seg">${list.map(([v, t]) => `<button data-${k}="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`, tfs = l => seg(l.map(t => [t, t]), S.interval, 'vtf');
  const box = sheet('Вид графика', `<div class="h">Таймфрейм</div><div data-noi18n>${tfs(['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w', '1M'])}</div><div class="h">Тип графика</div>${seg(Object.entries(TYPES), S.chartType, 'vct')}<div class="h">Шкала цены</div>${seg(SCALES, S.scale, 'vsc')}<button class="btn wide" data-fit style="margin-top:14px">К последней свече</button>`);
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.vtf) { closeSheet(); if (d.vtf !== S.interval) setChart(null, d.vtf); }
    else if (d.vct) { S.chartType = d.vct; store.set('ctype', d.vct); R.renderBars(); redrawTools(); }
    else if (d.vsc) { S.scale = +d.vsc; store.set('scale', S.scale); applyScale(); }
    else if (d.fit !== undefined) { chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().scrollToRealTime(); closeSheet(); }
    if (d.vct || d.vsc) b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  };
}
function applyScale() { chart.priceScale('right').applyOptions({ mode: S.scale }); R.requestDraw(); redrawTools(); }

// ───────── crosshair (a long press): bar values above, «＋» at the price ─────────
let crossP = null;
chart.subscribeCrosshairMove(m => {
  const b = m.time && m.point ? S.bars.find(x => x.time === m.time) : null, f = v => fmt(v, S.digits);
  $('ohlc').textContent = b ? `O ${f(b.open)}  H ${f(b.high)}  L ${f(b.low)}  C ${f(b.close)}` : ''; $('ohlc').className = b && b.close < b.open ? 'dn' : 'up';
  const main = m.point && (m.paneIndex === undefined || m.paneIndex === 0), p = main ? candles.coordinateToPrice(m.point.y) : null; if (m.point || !m.sourceEvent) crossP = p;
  $('plusBtn').classList.toggle('hidden', !Number.isFinite(p) || !!(DR() && DR().busy()));
  if (Number.isFinite(p)) { $('plusBtn').style.top = m.point.y - 22 + 'px'; $('plusBtn').style.right = chart.priceScale('right').width() + 'px'; }
});
$('plusBtn').onclick = () => {
  const p = +Number(crossP).toFixed(S.digits); if (!Number.isFinite(p) || crossP === null) return;
  const box = sheet(`${S.symbol} ${fmt(p, S.digits)}`, '<button class="row act" data-a="al">Алерт на этой цене</button><button class="row act" data-a="ln">Горизонтальная линия</button><button class="row act" data-a="ask">Спросить Panda об этом уровне</button>');
  box.onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b) return; box.onclick = null; closeSheet(); chart.clearCrosshairPosition(); $('plusBtn').classList.add('hidden');
    if (b.dataset.a === 'al') alertForm(p); else if (b.dataset.a === 'ln') DR().add('hline', [{ t: S.bars.at(-1).time, p }], {}); else window.QLChat.prefill(`${T('Разбери уровень')} ${fmt(p, S.digits)} ${T('на графике')} ${S.symbol} ${S.interval}: `);
  };
};
let es = null, rerun = 0;
function stopStream() { if (es) es.close(); es = null; clearTimeout(rerun); }
function startStream() {
  stopStream(); const key = `${S.symbol}|${S.interval}`;
  es = new EventSource('/api/stream?subs=' + encodeURIComponent(key));
  es.onopen = () => pullShared();
  es.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.shared) return SYNC.receive(m.shared, m.items, m.rev); if (m.key !== key || !S.bars.length) return;
    let added = false;
    for (const b of m.bars) {
      const last = S.bars.at(-1); if (b.time < last.time) continue;
      if (b.time > last.time) { S.bars.push(b); added = true; } else S.bars[S.bars.length - 1] = b;
      R.updateBar(b);
    }
    paintPrice(); R.requestDraw(); redrawTools();
    if ((added || m.newBar) && S.scripts.length) { clearTimeout(rerun); rerun = setTimeout(runAll, 500); }
  };
}
// ───────── one chart with the PC: drawings, indicators, the watchlist ─────────
const DRAW = window.QLSync.DRAW, lsGet = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
let watch = [];
function applyShared(key, items) {
  if (key === 'watchlist') { watch = items.map(x => x.id); return; }
  if (key !== 'scripts') { const k = 'ql.draw.' + key.slice(5); lsSet(k, items); window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: JSON.stringify(items) })); return; } // drawings.js picks it up like an edit from another tab
  const old = new Map(S.scripts.map(s => [s.id, s]));
  S.scripts = items.map(it => { const s = old.get(it.id) || {}; if (s.code !== it.code || JSON.stringify(s.inputs || {}) !== JSON.stringify(it.inputs || {})) { s.result = null; s.error = null; } return Object.assign(s, { style: undefined, file: undefined }, it); });
  store.set('scripts', scriptsData()); $('indN').textContent = S.scripts.filter(s => s.visible).length || ''; paintLegend(); paintCtx();
  if (S.bars.length) { if (S.scripts.some(s => s.visible && !s.result && !s.error)) runAll(); else renderAll(); }
}
SYNC = window.QLSync.create({
  pull: since => api('/api/shared?since=' + since, null, 15000), push: b => api('/api/shared', b, 15000),
  keys: () => ['scripts', 'watchlist', ...Object.keys(localStorage).map(k => DRAW.exec(k)).filter(Boolean).map(m => 'draw|' + m[1])],
  read: key => (key === 'scripts' ? scriptsData() : key === 'watchlist' ? watch.map(id => ({ id })) : lsGet('ql.draw.' + key.slice(5))),
  write: applyShared, busy: key => key === 'draw|' + S.symbol && !!(DR() && DR().busy()), joined: store.get('synced', false),
});
async function pullShared() { try { await SYNC.sync(); store.set('synced', true); } catch { /* the next reconnect tries again */ } }
window.addEventListener('ql:drawings', () => SYNC.touch('draw|' + S.symbol));
function paintTools(on) { store.set('tools', on); $('dtools').classList.toggle('hidden', !on); $('drawBtn').setAttribute('aria-pressed', on); if (!on && DR()) DR().ui.setTool(null); }
$('drawBtn').onclick = () => paintTools($('dtools').classList.contains('hidden'));
// what the PC's report windows expect from the page around them
window.QLApp = { openInputs, S, esc, md, api, chart, candles, EMBED: false, saveScripts, selectScript: id => select(id), setChart: (s, t) => { tab('chart'); return setChart(s, t); }, renderAll,
  barSec: b => (b.length > 1 ? b.at(-1).time - b.at(-2).time : 60), log: () => {},
  runScript: runOne };
window.QLChat = { restore() {}, prefill(text) { tab('panda'); $('prompt').value = text; grow(); } };

const TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
function paintTfs() {
  const list = TFS.includes(S.interval) ? TFS : [...TFS, S.interval];
  $('tfs').innerHTML = list.map(t => `<button data-tf="${esc(t)}" class="${t === S.interval ? 'on' : ''}">${esc(t)}</button>`).join('') + '<button data-more aria-label="Вид графика">⋯</button>';
}
$('tfs').onclick = e => { if (e.target.closest('[data-more]')) return openView(); const t = e.target.closest('[data-tf]'); if (t && t.dataset.tf !== S.interval) setChart(null, t.dataset.tf); };
function setChart(sym, tf) {
  if (sym) S.symbol = sym.toUpperCase(); if (tf) S.interval = tf;
  store.set('symbol', S.symbol); store.set('interval', S.interval); S.bars = []; paintPrice(); return loadChart();
}

// ───────── bottom sheets ─────────
function sheet(title, html) {
  $('sheetBox').innerHTML = `<div class="sheet-h"><b>${esc(title)}</b><button class="ib" data-x aria-label="Закрыть">✕</button></div>${html}`;
  $('sheet').classList.remove('hidden'); $('sheetBox').scrollTop = 0; $('sheetBox').querySelector('[data-x]').onclick = closeSheet; return $('sheetBox');
}
function closeSheet() { $('sheet').classList.add('hidden'); $('sheetBox').innerHTML = ''; }
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };

$('symBtn').onclick = async () => {
  const box = sheet('Символ', '<input class="in" id="q" placeholder="Поиск: XAUUSD, BTCUSDT…" autocapitalize="characters" autocorrect="off" spellcheck="false"><div id="symList"></div>');
  const draw = () => {
    const q = ($('q') ? $('q').value : '').trim().toUpperCase();
    const hit = S.symbols.filter(s => !q || s.name.toUpperCase().includes(q) || String(s.desc).toUpperCase().includes(q)).slice(0, 60);
    if (q && !hit.some(s => s.name.toUpperCase() === q)) hit.push({ name: q, desc: '' });
    const row = s => { const on = watch.includes(s.name.toUpperCase()); return `<div class="row"><button class="go" data-s="${esc(s.name)}"><b data-noi18n>${esc(s.name)}</b><small data-noi18n>${esc(s.desc || '')}</small></button><button class="star" data-w="${esc(s.name)}" role="switch" aria-checked="${on}" aria-label="Мой список">${on ? '★' : '☆'}</button></div>`; };
    const mine = q ? [] : watch.map(name => S.symbols.find(s => s.name.toUpperCase() === name) || { name, desc: '' });
    if ($('symList')) $('symList').innerHTML = (mine.length ? `<div class="h">Мой список</div>${mine.map(row).join('')}<div class="h">Все символы</div>` : '') + hit.filter(s => !mine.includes(s)).map(row).join('');
  };
  draw(); $('q').oninput = draw;
  box.querySelector('#symList').onclick = e => {
    const b = e.target.closest('[data-s]'), w = e.target.closest('[data-w]');
    if (w) { const n = w.dataset.w.toUpperCase(); watch = watch.includes(n) ? watch.filter(x => x !== n) : [...watch, n]; SYNC.touch('watchlist'); return draw(); }
    if (b) { closeSheet(); setChart(b.dataset.s); }
  };
  await loadSymbols().catch(() => {}); draw();
};
async function loadSymbols() {
  const j = await api('/api/symbols');
  S.symbols = [...j.mt5.symbols, ...j.crypto.map(name => ({ name, desc: 'Binance' }))];
}

const onChart = (file, name) => S.scripts.find(s => (s.file && s.file === file) || s.name === name);
function addScript({ name, code, file }, id) { // the same script again updates the one on the chart, with its inputs
  let s = S.scripts.find(x => x.id === id) || onChart(file, name);
  if (!s) { s = { id: newId(), inputs: {} }; S.scripts.push(s); }
  Object.assign(s, { name, code, visible: true, result: null, error: null }); if (file) s.file = file;
  saveScripts(); return s;
}
// ───────── Pine editor ─────────
const ED = window.QLPine.create({
  api, sheet, closeSheet, script: id => S.scripts.find(s => s.id === id), scripts: () => S.scripts,
  run: (code, inputs) => api('/api/run', { code, symbol: S.symbol, interval: S.interval, limit: 1000, inputs }, 120000),
  apply({ id, name, code, file, result }) {
    let s = S.scripts.find(x => x.id === id); if (!s) { s = { id: newId(), inputs: {} }; S.scripts.push(s); }
    Object.assign(s, { name, code, visible: true, result, error: null, file: file || undefined }); saveScripts(); tab('chart'); chartMsg(); renderAll(); return s.id;
  },
  ask(text, id) { select(id); window.QLChat.prefill(text); },
  draft: { get: () => store.get('draft', null), set: d => store.set('draft', d) },
});
$('indBtn').onclick = async () => {
  const box = sheet('Индикаторы', '<div class="empty">загрузка…</div>');
  let lib, mine; try { [lib, mine] = await Promise.all([api('/api/library'), api('/api/scripts')]); } catch (e) { box.querySelector('.empty').textContent = e.message; return; }
  if (!box.querySelector('.empty')) return;
  const seen = new Set(); mine = mine.filter(x => !seen.has(x.name) && seen.add(x.name)).slice(0, 40);
  let find = '';
  const draw = () => {
    const row = (x, src) => { const c = onChart(src + x.file, x.name), on = !!(c && c.visible); return `<button class="row" role="switch" aria-checked="${on}" data-src="${src}" data-f="${esc(x.file)}" data-n="${esc(x.name)}"><div><b>${esc(x.name)}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</div><span class="sw" aria-checked="${on}"></span></button>`; };
    const hit = x => !find || (x.name + ' ' + (x.desc || '')).toLowerCase().includes(find), my = mine.filter(hit), li = lib.filter(hit);
    const h = `<button class="btn wide" data-new>＋ Написать свой в редакторе</button><div class="lb"><span>Таблицы скриптов на графике</span><button class="sw" id="tblSw" role="switch" aria-label="Таблицы скриптов на графике" aria-checked="${store.get('tables', true)}"></button></div>
      ${S.scripts.length ? `<div class="h">На графике</div>${S.scripts.map(s => `<div class="row"><div><b data-noi18n>${esc(s.name)}</b>${s.error ? `<small data-noi18n>${esc(s.error)}</small>` : ''}</div><button class="sw" role="switch" aria-label="Показать на графике" aria-checked="${s.visible}" data-eye="${esc(s.id)}"></button><button class="ib" data-menu="${esc(s.id)}" aria-label="Настройки, код и другое">⋯</button></div>`).join('')}` : ''}
      <input class="in" id="indQ" type="search" placeholder="Поиск индикатора" autocorrect="off" style="margin-top:14px">${my.length ? `<div class="h">Мои скрипты</div><div data-noi18n>${my.map(x => row(x, 'my:')).join('')}</div>` : ''}${li.length ? '<div class="h">Встроенные</div>' : ''}${li.map(x => row(x, 'lib:')).join('')}`;
    const top = box.scrollTop, head = box.querySelector('.sheet-h'); while (head.nextSibling) head.nextSibling.remove(); head.insertAdjacentHTML('afterend', h); box.scrollTop = top;
    $('indQ').value = find; $('indQ').oninput = () => { find = $('indQ').value.trim().toLowerCase(); draw(); $('indQ').focus({ preventScroll: true }); };
  };
  draw();
  box.onclick = async e => {
    if (e.target.closest('#tblSw')) { store.set('tables', !store.get('tables', true)); applyTables(); return draw(); }
    if (e.target.closest('[data-new]')) { closeSheet(); return ED.open(); }
    const menu = e.target.closest('[data-menu]'), b = e.target.closest('[data-f]');
    if (menu) { const s = S.scripts.find(x => x.id === menu.dataset.menu); return s && scriptMenu(s); }
    const eye = e.target.closest('[data-eye]');
    if (eye) { const s = S.scripts.find(x => x.id === eye.dataset.eye); if (s) s.visible = !s.visible; saveScripts(); draw(); return runAll(); }
    if (!b || b.disabled) return; b.disabled = true; const file = b.dataset.src + b.dataset.f;
    try {
      const was = onChart(file, b.dataset.n);
      if (was && !was.visible) { was.visible = true; saveScripts(); } // on the chart but hidden: the switch shows it
      else if (was) { S.scripts = S.scripts.filter(s => s !== was); saveScripts(); }
      else { const j = await api(`/api/${b.dataset.src === 'my:' ? 'scripts' : 'library'}/file?f=${encodeURIComponent(b.dataset.f)}`); addScript({ name: b.dataset.n, code: j.code, file }); }
      draw(); runAll();
    } catch (err) { chartMsg(err.message); b.disabled = false; }
  };
};
function applyTables() { $('tables').classList.toggle('off', !store.get('tables', true)); R.renderTables(); }

// ───────── Panda ─────────
const msgs = $('msgs');
const atEnd = () => msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120;
function put(el) { const end = atEnd(); const st = msgs.querySelector('.status'); if (st) st.before(el); else msgs.append(el); if (end) msgs.scrollTop = msgs.scrollHeight; return el; }
const add = (cls, html) => put(Object.assign(document.createElement('div'), { className: 'msg ' + cls, innerHTML: html }));
function card(title, sub, action) {
  const el = Object.assign(document.createElement('div'), { className: 'card', innerHTML: `<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}` });
  if (action) { const b = Object.assign(document.createElement('button'), { className: 'btn', textContent: action[0] }); b.onclick = action[1]; el.append(b); }
  return put(el);
}
const EXAMPLES = ['Разбери график: тренд, ключевые уровни, что видишь?', 'Собери индикатор: EMA 50 и 200 со стрелками на пересечении', 'Напиши стратегию по откату к EMA и честно её проверь'];
function hello() {
  msgs.innerHTML = `<div class="hello"><h2>Привет, я Panda</h2><p>Работаю на вашем ПК, поэтому телефон можно закрыть: ответ сохранится.</p>${EXAMPLES.map(x => `<button class="ex">${esc(x)}</button>`).join('')}</div>`;
  msgs.querySelectorAll('.ex').forEach(b => { b.onclick = () => send(b.textContent); });
}
const CHECK = { validation: 'Проверка стратегии', repaint: 'Проверка перерисовки', crosscheck: 'Переносимость', examples: 'Примеры автора', forward: 'Форвард-тест', research: 'Исследование', video: 'Видео' };
const verdict = v => (typeof v === 'string' ? v : v && (v.title || v.code)) || '';
function setBusy(b) { S.busy = b; $('sendBtn').disabled = b; if (!b) msgs.querySelector('.status')?.remove(); }
function status(t) { let el = msgs.querySelector('.status'); if (!el) el = add('status', ''); el.textContent = `${T(String(t).replace(/…$/, ''))}…`; }

function onEvent(ev, target) {
  if (ev.type === 'status') status(ev.text);
  else if (ev.type === 'text') add('ai', md(ev.text));
  else if (ev.type === 'chart') setChart(ev.symbol, ev.interval);
  else if (ev.type === 'preview' || ev.type === 'script') {
    const s = { name: ev.name || 'Script', code: ev.code, file: ev.file ? 'my:' + ev.file : '' };
    target.id = addScript(s, target.id).id; runAll();
    if (ev.type === 'script') scriptCard(s.name, ev.file);
  }
  else if (ev.type === 'watch' && ev.watch) card('Сигнал Watch включён', `${ev.watch.name} · ${ev.watch.symbol} ${ev.watch.interval}`, ['Открыть сигналы', () => tab('sig')]);
  else if (ev.type === 'draw') card('Рисунки на графике', '', ['Показать на графике', () => tab('chart')]);
  else if (ev.type === 'error') add('err', '⚠ ' + esc(ev.text));
  else if (CHECK[ev.type]) checkCard(ev.type, ev.report || ev.test || ev.research || ev.video || {});
}
// k = kind, x = the full result (live) or the stored summary (stored = an event of a past chat)
function checkCard(k, x, stored) {
  const V = window.QLValidate, J = window.QLJournal;
  if (k === 'research' && !stored) { const c = V.researchCard(x); if (!c.isConnected) put(c); return; } // comes again on every step
  const el = stored ? (k === 'validation' ? J.validationCard(x) : k === 'research' ? J.researchCard(x) : null)
    : k === 'validation' ? V.chatCard(x) : k === 'repaint' ? window.QLRepaint.chatCard(x) : k === 'forward' ? window.QLForward.chatCard(x) : null;
  if (el) return put(el);
  if (k === 'crosscheck' || k === 'examples') return put(window.QLCards[k](x));
  card(T(CHECK[k]), T(verdict(x.verdict) || x.goal || x.title || ''));
}
function scriptCard(name, file) {
  card(name, 'Скрипт сохранён на ПК', ['Показать на графике', async () => {
    try { if (file && !onChart('my:' + file, name)) { const j = await api('/api/scripts/file?f=' + encodeURIComponent(file)); addScript({ name, code: j.code, file: 'my:' + file }); runAll(); } tab('chart'); }
    catch (e) { add('err', '⚠ ' + esc(e.message)); }
  }]);
}
// the script Panda changes (picked in its menu) and pictures for the next message
function select(id) { S.selectedId = id && S.scripts.some(s => s.id === id) ? id : null; paintCtx(); }
function paintCtx() {
  const s = S.scripts.find(x => x.id === S.selectedId);
  $('ctxbar').innerHTML = (s ? `<span class="pick">${esc(T('Panda правит:'))} <b data-noi18n>${esc(s.name)}</b><button data-un aria-label="Снять выбор">✕</button></span>` : '') + S.attach.map((a, i) => `<span class="pic"><img src="${a.dataUrl}" alt=""><button data-pic="${i}" aria-label="Убрать картинку">✕</button></span>`).join('');
}
$('ctxbar').onclick = e => { const p = e.target.closest('[data-pic]'); if (e.target.closest('[data-un]')) select(null); else if (p) { S.attach.splice(+p.dataset.pic, 1); paintCtx(); } };
function shrink(src, w, h, max = 1500) { const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82); }
async function chartShot() { // the chart has no size while the chat is open: lay it out unseen for a moment
  const el0 = $('scChart'), away = el0.classList.contains('hidden');
  if (away) { el0.classList.replace('hidden', 'ghost'); await new Promise(r => setTimeout(r, 250)); R.requestDraw(); redrawTools(); await new Promise(r => setTimeout(r, 60)); }
  const base = chart.takeScreenshot(true, false), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = base.width; c.height = base.height; g.drawImage(base, 0, 0);
  for (const id of ['overlay', 'drawlayer']) { const el = $(id); if (el && el.width) g.drawImage(el, 0, 0); }
  if (away) el0.classList.replace('ghost', 'hidden');
  return shrink(c, c.width, c.height);
}
const filePic = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
filePic.onchange = async () => {
  for (const f of [...filePic.files].slice(0, 3 - S.attach.length)) {
    const url = URL.createObjectURL(f), img = new Image();
    try { await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; }); S.attach.push({ label: f.name || 'photo', dataUrl: shrink(img, img.naturalWidth, img.naturalHeight) }); } catch { add('err', '⚠ Не удалось открыть картинку'); }
    URL.revokeObjectURL(url);
  }
  filePic.value = ''; paintCtx();
};
$('attBtn').onclick = () => {
  if (S.attach.length >= 3) return;
  const box = sheet('Прикрепить', '<button class="row act" data-a="shot">Снимок графика</button><button class="row act" data-a="pic">Фото или скриншот</button>');
  box.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; box.onclick = null; closeSheet(); if (b.dataset.a === 'pic') filePic.click(); else { S.attach.push({ label: `snapshot of the user's chart ${S.symbol} ${S.interval}`, dataUrl: await chartShot() }); paintCtx(); } };
};
async function send(text) {
  text = String(text || '').trim(); if (!text && S.attach.length) text = T('Посмотри на вложение'); if (!text || S.busy) return;
  const pics = S.attach; S.attach = []; paintCtx();
  msgs.querySelector('.hello')?.remove(); $('prompt').value = ''; grow();
  add('user', pics.map(a => `<img class="mpic" src="${a.dataUrl}" alt="">`).join('') + esc(text)); setBusy(true); status('Думаю'); msgs.scrollTop = msgs.scrollHeight;
  const sid = S.session, picked = S.scripts.find(s => s.id === S.selectedId), active = picked || S.scripts.filter(s => s.visible).at(-1), target = { id: picked ? picked.id : null }, ctrl = S.turn = new AbortController(); let ended = false, got = false;
  try {
    const r = await fetch('/api/chat', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      sessionId: sid, text, lang: (window.QLI18n && window.QLI18n.lang) || 'ru', symbol: S.symbol, interval: S.interval, limit: 1000,
      activeScript: active ? { name: active.name, code: active.code } : null, images: pics, sharedDraw: true, chartState: { scripts: S.scripts.map(s => ({ name: s.name, visible: s.visible })), drawings: DR() ? DR().list().slice(0, 60) : [] } }) });
    if (r.status === 401) { setBusy(false); return showLogin(); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        got = true;
        if (ev.type === 'done' || ev.type === 'error') ended = true;
        if (sid === S.session) onEvent(ev, target);
      }
    }
  } catch { /* the phone was locked or lost the network: the turn goes on, on the PC */ }
  if (sid !== S.session || ctrl.signal.aborted) return; // another chat is open, or follow() has taken over
  S.turn = null;
  if (ended) { setBusy(false); unread(); return; }
  await follow(sid);
  if (!got && sid === S.session && ![...msgs.querySelectorAll('.user')].some(x => x.textContent === text)) { $('prompt').value = text; grow(); S.attach = pics; paintCtx(); add('err', 'Сообщение не отправлено, ПК не ответил.'); }
}
// after a lost connection: wait for the turn on the PC to finish, then show the stored chat
let followT = 0;
async function follow(sid) {
  clearTimeout(followT); if (sid !== S.session) return;
  if (S.turn) { S.turn.abort(); S.turn = null; } // the stored chat replaces the live stream
  try {
    const j = await api('/api/m/chat?id=' + encodeURIComponent(sid), null, 8000); if (sid !== S.session) return;
    restore(j.journal ? j.journal.events : []);
    if (!j.running) { setBusy(false); unread(); return; }
    setBusy(true); status('Panda работает на ПК');
  } catch { /* offline: try again */ }
  followT = setTimeout(() => follow(sid), 3000);
}
function restore(events) {
  if (!events.length) return hello();
  const top = msgs.scrollTop, end = atEnd() || !msgs.children.length; msgs.innerHTML = '';
  for (const e of events) {
    if (e.k === 'user') add('user', esc(e.text)); else if (e.k === 'ai') add('ai', md(e.text)); else if (e.k === 'error') add('err', '⚠ ' + esc(e.text));
    else if (e.k === 'script' && e.name) scriptCard(e.name, e.file); else if (CHECK[e.k]) checkCard(e.k, e, true);
  }
  msgs.scrollTop = end ? msgs.scrollHeight : top;
}
function unread() { if (S.tab !== 'panda' || document.hidden) $('pandaDot').classList.remove('hidden'); }
function openChat(id) { S.session = id; store.set('session', id); clearTimeout(followT); msgs.innerHTML = ''; setBusy(false); return follow(id); }
$('newBtn').onclick = () => { S.session = newSession(); store.set('session', S.session); clearTimeout(followT); setBusy(false); hello(); };
$('histBtn').onclick = async () => {
  const box = sheet('История чатов', '<div class="empty">загрузка…</div>'), el = box.querySelector('.empty');
  try {
    const { list } = await api('/api/journal'); if (!el.isConnected) return;
    if (!list.length) { el.textContent = 'Чатов ещё нет'; return; }
    el.outerHTML = `<div id="hist" data-noi18n>${list.slice(0, 80).map(c => `<button class="row" data-id="${esc(c.id)}"><div><b>${esc(c.title)}</b><small>${esc([c.symbol, c.interval].filter(Boolean).join(' · '))}</small></div><time>${when(c.updated)}</time></button>`).join('')}</div>`;
    $('hist').onclick = e => { const b = e.target.closest('[data-id]'); if (b) { closeSheet(); openChat(b.dataset.id); } };
  } catch (e) { el.textContent = e.message; }
};
function grow() { const p = $('prompt'); p.style.height = 'auto'; p.style.height = Math.min(130, p.scrollHeight) + 'px'; }
$('prompt').oninput = grow;
$('sendBtn').onpointerdown = e => e.preventDefault(); // keep the keyboard open
$('sendBtn').onclick = () => send($('prompt').value);

// ───────── signals ─────────
const COND = { cross: 'пересекает', cross_up: 'пересекает вверх', cross_down: 'пересекает вниз' };
const condTxt = c => COND[{ above: 'cross_up', below: 'cross_down' }[c] || c] || c;
function when(t) { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); }
async function loadSignals() {
  try { S.sig = await api('/api/m/signals', null, 8000); } catch (e) { if (!S.sig) $('sig').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const top = S.sig.events[0] ? S.sig.events[0].t : 0;
  if (S.tab === 'sig' && !document.hidden) store.set('seen', top); else if (store.get('seen', null) === null) store.set('seen', top);
  $('sigDot').classList.toggle('hidden', top <= store.get('seen', 0));
  if (S.tab === 'sig') paintSignals();
}
let sigHtml = '';
function paintSignals() {
  const { events, watches, alerts, telegram } = S.sig;
  $('tgState').textContent = telegram ? 'Telegram подключён' : 'Telegram не подключён';
  const sw = (kind, x, name) => `<button class="sw" role="switch" aria-label="${esc(name)}" aria-checked="${!!x.enabled}" data-k="${kind}" data-id="${esc(x.id)}"></button>`;
  const html = `<div class="h">Лента</div>${events.map(e => `<div class="row"><div><b>${esc(e.name)}</b><small>${esc(e.kind === 'price' ? '' : `${e.symbol} · ${e.interval} · `)}${e.hits.map(h => esc(h.text)).join('<br>')}</small></div><time>${when(e.t)}</time></div>`).join('') || '<div class="empty">Сигналов ещё не было.</div>'}
    <div class="h">Алерты цены</div>${alerts.map(a => `<div class="row"><div><b data-noi18n>${esc(a.symbol)} ${esc(a.price)}</b><small>${esc(condTxt(a.cond))}</small></div>${sw('alert', a, a.symbol)}<button class="del" data-del="${esc(a.id)}">Удалить</button></div>`).join('') || '<div class="empty">Нажмите ＋, чтобы поставить алерт на цену.</div>'}
    <div class="h">Сигналы Watch</div>${watches.map(w => `<div class="row"><div><b data-noi18n>${esc(w.name)}</b><small>${esc(`${w.symbol} · ${w.interval}`)}${w.error ? ` · ${esc(w.error)}` : ''}</small></div>${sw('watch', w, w.name)}</div>`).join('') || '<div class="empty">Попросите Panda: «сделай сигнал в Telegram по пересечению EMA».</div>'}`;
  if (html === sigHtml && $('sig').children.length) return; // unchanged: keep an armed «Удалить» and the scroll position
  sigHtml = html; $('sig').innerHTML = html;
}
$('sig').onclick = async e => {
  const s = e.target.closest('[data-k]'), d = e.target.closest('[data-del]'); if (!s && !d) return;
  if (d && !d.classList.contains('arm')) { d.classList.add('arm'); d.textContent = 'Точно?'; setTimeout(() => { d.classList.remove('arm'); d.textContent = 'Удалить'; }, 3000); return; }
  try {
    const r = d ? await api('/api/alerts/delete', { id: d.dataset.del }) : s.dataset.k === 'alert' ? await api('/api/alerts/toggle', { id: s.dataset.id })
      : await api('/api/watch/toggle', { id: s.dataset.id, enabled: s.getAttribute('aria-checked') !== 'true' });
    if (r.ok === false) throw new Error(r.error);
  } catch (err) { sheet('Не получилось', `<div class="empty">${esc(err.message)}</div>`); }
  sigHtml = ''; loadSignals();
};
$('addAlert').onclick = () => alertForm();
function alertForm(at) {
  const last = at === undefined ? S.bars.at(-1) : { close: at };
  sheet('Новый алерт цены', `<form id="alF"><input class="in" id="alS" aria-label="Символ" autocapitalize="characters" autocorrect="off" value="${esc(S.symbol)}">
    <input class="in" id="alP" aria-label="Цена" inputmode="decimal" placeholder="Цена" value="${last ? fmt(last.close, S.digits) : ''}">
    <select class="in" id="alC" aria-label="Условие">${Object.entries(COND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <div class="lb"><span>Сработать один раз</span><button type="button" class="sw" id="alO" role="switch" aria-label="Сработать один раз" aria-checked="true"></button></div>
    <button class="btn pri wide">Поставить алерт</button><p class="empty" id="alE"></p></form>`);
  $('alO').onclick = () => $('alO').setAttribute('aria-checked', String($('alO').getAttribute('aria-checked') !== 'true'));
  $('alF').onsubmit = async e => {
    e.preventDefault(); const price = Number($('alP').value.replace(/\s/g, '').replace(',', '.'));
    if (!(price > 0)) { $('alE').textContent = 'Укажите цену'; return; }
    try { const r = await api('/api/alerts/save', { symbol: $('alS').value, price, cond: $('alC').value, once: $('alO').getAttribute('aria-checked') === 'true' }); if (!r.ok) throw new Error(r.error); closeSheet(); loadSignals(); }
    catch (err) { if ($('alE')) $('alE').textContent = err.message; }
  };
}
setInterval(() => { if (S.in && !document.hidden) loadSignals(); }, 15000);

// ───────── tabs, keyboard, start ─────────
const SC = { chart: 'scChart', panda: 'scPanda', sig: 'scSig' };
function tab(t) {
  S.tab = t; store.set('tab', t);
  for (const [k, id] of Object.entries(SC)) $(id).classList.toggle('hidden', k !== t);
  document.querySelectorAll('.nav [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-current', b.dataset.tab === t ? 'page' : 'false'); });
  if (t === 'panda') { $('pandaDot').classList.add('hidden'); msgs.scrollTop = msgs.scrollHeight; }
  if (t === 'sig') loadSignals();
  if (t === 'chart') { $('scChart').classList.remove('ghost'); R.requestDraw(); redrawTools(); }
}
document.querySelector('.nav').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); };
const vv = window.visualViewport;
function fit() { // iOS keeps the page height when the keyboard opens: follow the visible part so the input stays above it
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''), kb = !!vv && typing && window.innerHeight - vv.height > 120;
  document.documentElement.style.setProperty('--vh', kb ? vv.height + 'px' : '100dvh'); document.body.classList.toggle('kb', kb);
  if (kb) { window.scrollTo(0, 0); if (S.tab === 'panda') msgs.scrollTop = msgs.scrollHeight; }
}
if (vv) vv.addEventListener('resize', fit);
document.addEventListener('focusout', () => setTimeout(fit, 100));

async function enter() { // signed in and the PC answers
  if (!S.symbol) {
    await loadSymbols(); const g = S.symbols.find(s => /^XAUUSD/i.test(s.name)); S.symbol = g ? g.name.toUpperCase() : 'BTCUSDT'; store.set('symbol', S.symbol);
  }
  await pullShared();
  S.in = true; $('app').classList.remove('hidden'); tab(store.get('tab', 'chart')); paintTools(store.get('tools', false));
  saveScripts(); applyTables(); applyScale(); paintPrice(); loadChart(); loadSignals(); follow(S.session);
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); stopStream(); return; }
  if (S.in) { loadChart(); loadSignals(); if (S.busy && Date.now() - hiddenAt > 3000) follow(S.session); if (S.tab === 'panda') $('pandaDot').classList.add('hidden'); }
  ping();
});
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => { /* works without it */ });
misses = 1; ping();
})();
