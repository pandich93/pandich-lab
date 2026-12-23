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
const S = {
  symbol: store.get('symbol', ''), interval: store.get('interval', '15m'), bars: [], prev: null, digits: 2,
  scripts: store.get('scripts', []).map(s => ({ ...s, visible: true, result: null })),
  session: store.get('session', '') || newSession(), busy: false, symbols: [], sig: null, tab: 'chart', in: false,
};
store.set('session', S.session);
const saveScripts = () => { store.set('scripts', S.scripts.map(({ name, code, file }) => ({ name, code, file }))); $('indN').textContent = S.scripts.length || ''; };

// ───────── requests: 401 → sign-in screen, no answer → «ПК не в сети» ─────────
class Offline extends Error {}
async function api(path, body, ms = 60000) {
  let r;
  try { r = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) }); }
  catch (e) { throw e.name === 'TimeoutError' && ms > 10000 ? new Error('ПК отвечает слишком долго') : new Offline('ПК не в сети'); }
  if (r.status === 401) { showLogin(); throw new Error('нужен вход по коду'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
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
const R = createRenderer({ chart, candles, S, cv: $('overlay'), tablesEl: $('tables') });
chart.timeScale().subscribeVisibleLogicalRangeChange(R.requestDraw);
new ResizeObserver(() => { R.requestDraw(); R.renderTables(); }).observe($('chart'));
for (const ev of ['touchmove', 'touchend', 'pointerup', 'wheel']) $('chart').addEventListener(ev, R.requestDraw, { passive: true }); // the price scale moves without a time-range event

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
    candles.setData(S.bars.map(b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));
    if (fresh) { chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().scrollToRealTime(); }
    chartMsg(); paintPrice(); startStream(); runAll();
  } catch (e) { if (id === loadId) { S.bars = []; candles.setData([]); for (const s of S.scripts) s.result = null; S.shown = null; R.render(); chartMsg(e.message); paintPrice(); } }
}
let runId = 0;
async function runAll() {
  const id = ++runId, { symbol, interval } = S;
  await Promise.all(S.scripts.map(async s => {
    try { const r = await api('/api/run', { code: s.code, symbol, interval, limit: 1000 }, 120000); if (id === runId) { s.result = r.ok ? r.result : null; s.error = r.ok ? null : r.error; } }
    catch (e) { if (id === runId) { s.result = null; s.error = e.message; } }
  }));
  if (id !== runId) return;
  R.render(); const bad = S.scripts.find(s => s.error); chartMsg(bad ? `${bad.name}: ${bad.error}`.slice(0, 120) : '');
}
let es = null, rerun = 0;
function stopStream() { if (es) es.close(); es = null; clearTimeout(rerun); }
function startStream() {
  stopStream(); const key = `${S.symbol}|${S.interval}`;
  es = new EventSource('/api/stream?subs=' + encodeURIComponent(key));
  es.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.key !== key || !S.bars.length) return;
    let added = false;
    for (const b of m.bars) {
      const last = S.bars.at(-1); if (b.time < last.time) continue;
      if (b.time > last.time) { S.bars.push(b); added = true; } else S.bars[S.bars.length - 1] = b;
      candles.update({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
    }
    paintPrice(); R.requestDraw();
    if ((added || m.newBar) && S.scripts.length) { clearTimeout(rerun); rerun = setTimeout(runAll, 500); }
  };
}
const TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
function paintTfs() {
  const list = TFS.includes(S.interval) ? TFS : [...TFS, S.interval];
  $('tfs').innerHTML = list.map(t => `<button data-tf="${esc(t)}" class="${t === S.interval ? 'on' : ''}">${esc(t)}</button>`).join('');
}
$('tfs').onclick = e => { const t = e.target.closest('[data-tf]'); if (t && t.dataset.tf !== S.interval) setChart(null, t.dataset.tf); };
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
  const box = sheet('Символ', '<input class="in" id="q" placeholder="Поиск: XAUUSD, BTCUSDT…" autocapitalize="characters" autocorrect="off" spellcheck="false"><div id="symList" data-noi18n></div>');
  const draw = () => {
    const q = ($('q') ? $('q').value : '').trim().toUpperCase();
    const hit = S.symbols.filter(s => !q || s.name.toUpperCase().includes(q) || String(s.desc).toUpperCase().includes(q)).slice(0, 60);
    if (q && !hit.some(s => s.name.toUpperCase() === q)) hit.push({ name: q, desc: '' });
    if ($('symList')) $('symList').innerHTML = hit.map(s => `<button class="row" data-s="${esc(s.name)}"><div><b>${esc(s.name)}</b><small>${esc(s.desc || '')}</small></div></button>`).join('');
  };
  draw(); $('q').oninput = draw;
  box.querySelector('#symList').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { closeSheet(); setChart(b.dataset.s); } };
  await loadSymbols().catch(() => {}); draw();
};
async function loadSymbols() {
  const j = await api('/api/symbols');
  S.symbols = [...j.mt5.symbols, ...j.crypto.map(name => ({ name, desc: 'Binance' }))];
}

const same = (a, b) => (a.file ? a.file === b.file : a.name === b.name);
function addScript(s) { // the same script again replaces the older one; five are enough for a phone screen
  S.scripts = S.scripts.filter(x => !same(x, s) && x.name !== s.name).concat({ ...s, visible: true, result: s.result || null }).slice(-5); saveScripts();
}
$('indBtn').onclick = async () => {
  const box = sheet('Индикаторы', '<div class="empty">загрузка…</div>');
  let lib, mine; try { [lib, mine] = await Promise.all([api('/api/library'), api('/api/scripts')]); } catch (e) { box.querySelector('.empty').textContent = e.message; return; }
  if (!box.querySelector('.empty')) return;
  const seen = new Set(); mine = mine.filter(x => !seen.has(x.name) && seen.add(x.name)).slice(0, 40);
  const draw = () => {
    const row = (x, src) => { const on = S.scripts.some(s => s.file === src + x.file); return `<button class="row" role="switch" aria-checked="${on}" data-src="${src}" data-f="${esc(x.file)}" data-n="${esc(x.name)}"><div><b>${esc(x.name)}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</div><span class="sw" aria-checked="${on}"></span></button>`; };
    const other = S.scripts.filter(s => !s.file || ![...mine.map(x => 'my:' + x.file), ...lib.map(x => 'lib:' + x.file)].includes(s.file));
    const h = `<div class="lb"><span>Таблицы скриптов на графике</span><button class="sw" id="tblSw" role="switch" aria-label="Таблицы скриптов на графике" aria-checked="${store.get('tables', true)}"></button></div>
      ${other.length ? `<div class="h">На графике</div>${other.map(s => `<div class="row"><div><b data-noi18n>${esc(s.name)}</b></div><button class="del" data-rm="${esc(s.name)}">Убрать</button></div>`).join('')}` : ''}
      ${mine.length ? `<div class="h">Мои скрипты</div><div data-noi18n>${mine.map(x => row(x, 'my:')).join('')}</div>` : ''}<div class="h">Встроенные</div>${lib.map(x => row(x, 'lib:')).join('')}`;
    const top = box.scrollTop, head = box.querySelector('.sheet-h'); while (head.nextSibling) head.nextSibling.remove(); head.insertAdjacentHTML('afterend', h); box.scrollTop = top;
  };
  draw();
  box.onclick = async e => {
    if (e.target.closest('#tblSw')) { store.set('tables', !store.get('tables', true)); applyTables(); return draw(); }
    const rm = e.target.closest('[data-rm]'), b = e.target.closest('[data-f]');
    if (rm) { S.scripts = S.scripts.filter(s => s.name !== rm.dataset.rm); saveScripts(); draw(); return runAll(); }
    if (!b || b.disabled) return; b.disabled = true; const file = b.dataset.src + b.dataset.f;
    try {
      if (S.scripts.some(s => s.file === file)) { S.scripts = S.scripts.filter(s => s.file !== file); saveScripts(); }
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
    if (target.name && target.name !== s.name) S.scripts = S.scripts.filter(x => x.name !== target.name); // Panda renamed its own script
    target.name = s.name; addScript(s); runAll();
    if (ev.type === 'script') scriptCard(s.name, ev.file);
  }
  else if (ev.type === 'watch' && ev.watch) card('Сигнал Watch включён', `${ev.watch.name} · ${ev.watch.symbol} ${ev.watch.interval}`, ['Открыть сигналы', () => tab('sig')]);
  else if (ev.type === 'draw') add('note', 'Рисунки Panda видны только на ПК.');
  else if (ev.type === 'error') add('err', '⚠ ' + esc(ev.text));
  else if (CHECK[ev.type]) checkCard(ev.type, ev.report || ev.test || ev.research || ev.video || {});
}
function checkCard(k, x) {
  const t = verdict(x.verdict) || x.goal || x.title || '';
  if (k === 'research' && msgs.querySelector(`[data-rs="${CSS.escape(String(x.id))}"]`)) return; // comes again on every step
  const el = card(T(CHECK[k]), [t, 'Полный отчёт на ПК'].map(T).filter(Boolean).join(' · ')); if (k === 'research') el.dataset.rs = x.id;
}
function scriptCard(name, file) {
  card(name, 'Скрипт сохранён на ПК', ['Показать на графике', async () => {
    try { if (file && !S.scripts.some(s => s.name === name)) { const j = await api('/api/scripts/file?f=' + encodeURIComponent(file)); addScript({ name, code: j.code, file: 'my:' + file }); runAll(); } tab('chart'); }
    catch (e) { add('err', '⚠ ' + esc(e.message)); }
  }]);
}
async function send(text) {
  text = String(text || '').trim(); if (!text || S.busy) return;
  msgs.querySelector('.hello')?.remove(); $('prompt').value = ''; grow();
  add('user', esc(text)); setBusy(true); status('Думаю'); msgs.scrollTop = msgs.scrollHeight;
  const sid = S.session, active = S.scripts.at(-1), target = { name: null }, ctrl = S.turn = new AbortController(); let ended = false, got = false;
  try {
    const r = await fetch('/api/chat', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      sessionId: sid, text, lang: (window.QLI18n && window.QLI18n.lang) || 'ru', symbol: S.symbol, interval: S.interval, limit: 1000,
      activeScript: active ? { name: active.name, code: active.code } : null, chartState: { scripts: S.scripts.map(s => ({ name: s.name, visible: true })), drawings: [] } }) });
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
  if (!got && sid === S.session && ![...msgs.querySelectorAll('.user')].some(x => x.textContent === text)) { $('prompt').value = text; grow(); add('err', 'Сообщение не отправлено, ПК не ответил.'); }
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
    else if (e.k === 'script' && e.name) scriptCard(e.name, e.file); else if (CHECK[e.k]) checkCard(e.k, e);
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
$('addAlert').onclick = () => {
  const last = S.bars.at(-1);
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
};
setInterval(() => { if (S.in && !document.hidden) loadSignals(); }, 15000);

// ───────── tabs, keyboard, start ─────────
const SC = { chart: 'scChart', panda: 'scPanda', sig: 'scSig' };
function tab(t) {
  S.tab = t; store.set('tab', t);
  for (const [k, id] of Object.entries(SC)) $(id).classList.toggle('hidden', k !== t);
  document.querySelectorAll('.nav [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-current', b.dataset.tab === t ? 'page' : 'false'); });
  if (t === 'panda') { $('pandaDot').classList.add('hidden'); msgs.scrollTop = msgs.scrollHeight; }
  if (t === 'sig') loadSignals();
  if (t === 'chart') R.requestDraw();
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
  S.in = true; $('app').classList.remove('hidden'); tab(store.get('tab', 'chart'));
  saveScripts(); applyTables(); paintPrice(); loadChart(); loadSignals(); follow(S.session);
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
