/* Pandich Lab — switching the MT5 account / broker while the app is open.
   The server notices the switch (polls the terminal every 30 s), clears everything tied to the old account and moves
   server-side alerts. Here the main window moves what lives in the browser: the charts (main + multi-chart cells) and the
   watchlist. When the new broker has several candidates for one instrument (XAUUSD and XAUUSD_GB) the user picks —
   nothing is guessed. The ⟳ button next to the data status reconnects MT5 by hand. */
(() => {
'use strict';
const A = window.QLApp; if (!A || A.EMBED) return;
const { S, esc, api, log } = A;
const $ = id => document.getElementById(id);
const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
let epoch = null, busy = false;

// every place in the browser that names a symbol: [{ where, symbol, apply(to) }]
function places() {
  const out = [{ where: T('график'), symbol: S.symbol, apply: to => A.setChart(to) }];
  for (let k = 1; k < 8; k++) {
    const key = `ql.c${k}.symbol`, sym = store.get(key, null); let win = null;
    const f = document.querySelector(`[data-cell="${k}"] iframe`); try { win = f && f.contentWindow && f.contentWindow.QLApp ? f.contentWindow : null; } catch { win = null; }
    const cur = win ? win.QLApp.S.symbol : sym;
    if (cur) out.push({ where: `${T('график')} ${k + 1}`, symbol: cur, apply: to => (win ? win.QLApp.setChart(to) : store.set(key, to)) });
  }
  for (const sym of store.get('ql.watchlist', []) || []) out.push({ where: T('список'), symbol: sym, apply: to => window.dispatchEvent(new CustomEvent('ql:symmove', { detail: { from: sym, to } })) });
  return out;
}
const mtSyms = () => new Set(((S.symbols && S.symbols.mt5 && S.symbols.mt5.symbols) || []).map(x => x.name.toUpperCase()));

async function moveAll(ps, from, to) {
  for (const p of ps.filter(x => x.symbol.toUpperCase() === from.toUpperCase())) { try { await p.apply(to); } catch (e) { log(`broker: ${p.where}: ${e.message}`); } }
  try { await api('/api/mt5/alias', { from, to }); } catch { /* server moves alerts on its own for unambiguous ones */ }
}

function toast(html, title = 'Брокер сменился') {
  let host = document.querySelector('.wt-toasts'); if (!host) { host = document.createElement('div'); host.className = 'wt-toasts'; document.body.appendChild(host); }
  const d = document.createElement('div'); d.className = 'wt-toast bk-toast';
  d.innerHTML = `<div class="wt-row"><b>${esc(T(title))}</b><div class="spacer"></div><button>✕</button></div>${html}`;
  d.querySelector('button').onclick = () => d.remove(); host.prepend(d); setTimeout(() => d.remove(), 20000);
}

// the user picks one candidate per symbol; resolves with [{from, to}] (skipped ones left out)
function ask(items, server) {
  return new Promise(resolve => {
    const m = $('modal'), box = $('modalBox'); if (!m || !box) return resolve([]);
    box.innerHTML = `<h3>${esc(T('Выберите инструмент у нового брокера'))} <span class="muted" data-noi18n>${esc(server || '')}</span></h3>
      <div class="muted bk-hint">${esc(T('У брокера несколько похожих символов — выберите тот, что вы торгуете (например, без суффикса или из вашего «Обзора рынка»).'))}</div>
      ${items.map((it, i) => `<div class="bk-row"><div class="bk-from" data-noi18n><b>${esc(it.symbol)}</b> <span class="muted">${esc(it.where.join(', '))}</span></div><div class="bk-cands">${it.candidates.map(c => `<button class="ind-btn bk-c" data-i="${i}" data-to="${esc(c.name)}" title="${esc(c.desc || '')}" data-noi18n>${esc(c.name)}${c.visible ? ' ★' : ''}</button>`).join('')}<button class="ind-btn bk-skip" data-i="${i}">${esc(T('Пропустить'))}</button></div></div>`).join('')}
      <div class="muted bk-hint">★ ${esc(T('— символ в «Обзоре рынка» MT5'))}</div>
      <div class="modal-actions"><button class="btn" id="bkDone">${esc(T('Готово'))}</button></div>`;
    m.classList.remove('hidden');
    const pick = new Map();
    box.querySelectorAll('.bk-c, .bk-skip').forEach(b => b.onclick = () => {
      const i = +b.dataset.i; box.querySelectorAll(`[data-i="${i}"]`).forEach(x => x.classList.toggle('on', x === b));
      if (b.classList.contains('bk-c')) pick.set(i, b.dataset.to); else pick.delete(i);
    });
    $('bkDone').onclick = () => { m.classList.add('hidden'); resolve([...pick].map(([i, to]) => ({ from: items[i].symbol, to }))); };
  });
}

async function onChange(st, startup = false) {
  if (busy) return; busy = true;
  try {
    const ch = (!startup && st.change) || {};
    await A.loadSymbols(); // the new broker's Market Watch
    const ps = places(), known = mtSyms();
    const need = [...new Set(ps.map(p => p.symbol.toUpperCase()))].filter(sy => !known.has(sy));
    const r = need.length ? await api('/api/mt5/map', { symbols: need }) : { items: [] };
    const moved = [], amb = new Map(), missing = [];
    for (const it of r.items || []) {
      if (it.status === 'mapped') { await moveAll(ps, it.symbol, it.to); if (it.to.toUpperCase() !== it.symbol.toUpperCase()) moved.push(`${it.symbol} → ${it.to}`); }
      else if (it.status === 'ambiguous') amb.set(it.symbol, { symbol: it.symbol, candidates: it.candidates, where: ps.filter(p => p.symbol.toUpperCase() === it.symbol).map(p => p.where) });
      else if (it.status === 'missing') missing.push(it.symbol);
    }
    for (const x of ch.mapped || []) moved.push(`${x.from} → ${x.to} (${x.where.map(w => T(w === 'alert' ? 'алерт' : 'сигнал')).join(', ')})`);
    for (const x of ch.ambiguous || []) { const a = amb.get(x.symbol); if (a) a.where.push(...x.where.map(w => T(w === 'alert' ? 'алерт' : 'сигнал'))); else amb.set(x.symbol, { symbol: x.symbol, candidates: x.candidates, where: x.where.map(w => T(w === 'alert' ? 'алерт' : 'сигнал')) }); }
    for (const x of ch.missing || []) missing.push(x.symbol);
    if (startup && !moved.length && !amb.size && !missing.length) return; // nothing saved under another broker
    // charts that kept their symbol (same name at both brokers) still show the old broker's bars: reload them
    if (!startup) for (const p of ps) if (p.where !== T('список') && known.has(p.symbol.toUpperCase())) { try { await p.apply(p.symbol); } catch { /* cell gone */ } }
    const from = startup ? null : ch.from && ch.from.server, to = st.server;
    toast((startup ? `<div class="wt-meta" data-noi18n>${esc(to || '')}</div>` : `<div class="wt-meta" data-noi18n>${esc(from || '?')} → ${esc(to || '?')}</div>`)
      + (moved.length ? `<div class="wt-hit" data-noi18n>${moved.map(esc).join('<br>')}</div>` : '')
      + ((ch.forwards || []).length ? `<div class="wt-hit">${esc(T('Форвард-тесты остановлены (сделки разных брокеров не смешиваются)'))}: <span data-noi18n>${ch.forwards.map(esc).join(', ')}</span></div>` : '')
      + (missing.length ? `<div class="wt-hit">${esc(T('Нет у нового брокера'))}: <span data-noi18n>${[...new Set(missing)].map(esc).join(', ')}</span>. ${esc(T('Выберите другой символ в поиске.'))}</div>` : ''), startup ? 'Символы другого брокера' : 'Брокер сменился');
    log(`Брокер: ${from || '?'} → ${to || '?'}${moved.length ? '; ' + moved.join(', ') : ''}${amb.size ? '; выбрать: ' + [...amb.keys()].join(', ') : ''}`);
    if (amb.size) for (const c of await ask([...amb.values()], to)) await moveAll(places(), c.from, c.to);
  } finally { busy = false; }
}

async function poll() {
  let st; try { st = await fetch('/api/mt5/state').then(x => x.json()); } catch { return; }
  if (!st || !st.ok) return;
  const btn = $('mt5Re'); if (btn) btn.classList.toggle('hidden', !(st.ready || st.error));
  // a switch the browser hasn't handled yet — also one that happened while the app was closed (seen at server start)
  const seen = store.get('ql.broker.seen', 0), fresh = st.change && st.change.at && st.change.at !== seen;
  if (epoch === null) { epoch = st.epoch; if (!fresh) { if (st.ready) await onChange(st, true); return; } } // startup: symbols saved under another broker
  if (st.epoch !== epoch || fresh) { epoch = st.epoch; if (st.change) store.set('ql.broker.seen', st.change.at); await onChange(st); }
}

async function reconnect() {
  const b = $('mt5Re'); if (!b || b.disabled) return;
  b.disabled = true; b.classList.add('spin'); log('MT5: переподключение…');
  try { await api('/api/mt5/reconnect', {}); } catch (e) { log('MT5: ' + e.message); }
  const before = epoch; await poll();
  if (epoch === before) { await A.loadSymbols(); for (const p of places()) if (p.where !== T('список')) { try { await p.apply(p.symbol); } catch { /* cell gone */ } } }
  b.disabled = false; b.classList.remove('spin');
}

(() => { // ⟳ next to the data status
  const ds = $('dataStatus'); if (!ds || $('mt5Re')) return;
  const b = document.createElement('button'); b.id = 'mt5Re'; b.className = 'tb-btn icon hidden'; b.title = T('Переподключить MT5 (после смены счёта или брокера)');
  b.innerHTML = '<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14.5 9a5.5 5.5 0 1 1-1.6-3.9M14.5 3v3.2h-3.2"/></svg>';
  b.onclick = reconnect; ds.after(b);
})();
poll(); setInterval(poll, 15000);
window.addEventListener('focus', poll);
window.QLBroker = { poll, reconnect, places };
})();
