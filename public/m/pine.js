// Pandich Lab on the phone: the Pine editor. A plain text field over coloured text (Monaco does not work on phones), a row of Pine symbols
// and suggestions above the keyboard, errors with a jump to the line. The script runs on the PC, like everything else.
(() => {
'use strict';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const T = x => (window.QLI18n ? window.QLI18n.t(x) : x);
const TEMPLATE = '//@version=6\nindicator("Мой индикатор", overlay = true)\n\nlen = input.int(20, "Период", minval = 1)\nplot(ta.ema(close, len), "EMA", color = color.orange, linewidth = 2)\n';
const words = s => new Set(s.split(' '));
const KEY = words('if else for to by in while switch var varip import export method type enum and or not true false na break continue return');
const TYPE = words('int float bool string line label box table linefill polyline array matrix map series simple const void');
const VAR = words('open high low close volume hl2 hlc3 ohlc4 hlcc4 time time_close timenow bar_index last_bar_index year month dayofmonth dayofweek hour minute second');
const FN = words('indicator strategy library plot plotshape plotchar plotarrow plotcandle plotbar bgcolor barcolor fill hline alert alertcondition nz fixnan timestamp max_bars_back');
const EXTRA = { // constants the PC's list of functions does not have
  plot: 'style_line style_linebr style_stepline style_histogram style_columns style_circles style_cross style_area', shape: 'xcross cross triangleup triangledown flag circle arrowup arrowdown labelup labeldown square diamond',
  location: 'abovebar belowbar top bottom absolute', size: 'auto tiny small normal large huge', position: 'top_left top_center top_right middle_left middle_center middle_right bottom_left bottom_center bottom_right',
  barmerge: 'gaps_on gaps_off lookahead_on lookahead_off', extend: 'none left right both', line: 'style_solid style_dashed style_dotted', label: 'style_label_up style_label_down style_label_left style_label_right style_none',
  strategy: 'long short percent_of_equity fixed cash position_size position_avg_price equity netprofit', hline: 'style_solid style_dashed style_dotted', display: 'all none data_window pane price_scale', format: 'price percent volume mintick',
};
const TOKEN = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(#[0-9a-fA-F]{6,8}\b|\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|([A-Za-z_]\w*)/g;
function paint(src) {
  let out = '', at = 0;
  for (const m of src.matchAll(TOKEN)) {
    out += esc(src.slice(at, m.index)); at = m.index + m[0].length;
    const w = m[4], next = src[at], c = m[1] !== undefined ? 'c' : m[2] !== undefined ? 's' : m[3] !== undefined ? 'n'
      : src[m.index - 1] === '.' ? 'f' : KEY.has(w) ? 'k' : TYPE.has(w) && next !== '.' ? 't' : VAR.has(w) ? 'v' : FN.has(w) || next === '(' ? 'f' : next === '.' ? 'm' : '';
    out += c ? `<i class="${c}">${esc(m[0])}</i>` : esc(m[0]);
  }
  return out + esc(src.slice(at)) + '\n';
}
/** error text → line number (1-based) or 0; the engine names a position or only the unknown name */
function errorLine(msg, src) {
  const m = /at (\d+):\d+/.exec(msg) || /line (\d+)/i.exec(msg), lines = src.split('\n');
  if (m) return Math.min(lines.length, Math.max(1, +m[1]));
  const t = /([A-Za-z_][\w.]*) is not (?:a function|defined)/.exec(msg) || /'([\w.]+)'/.exec(msg);
  return t ? lines.findIndex(l => !/^\s*\/\//.test(l) && l.includes(t[1])) + 1 : 0;
}

/** host = { api, sheet, closeSheet, script(id), run(code, inputs) → {ok, result, error}, apply({id, name, code, file, result}) → id, ask(text, id), draft } */
function create(host) {
  const el = document.createElement('div'); el.className = 'ed hidden'; el.id = 'editor';
  el.innerHTML = `<header class="ed-h"><button class="ib" data-e="close" aria-label="Закрыть">✕</button><button class="ed-n" data-e="files"><b data-noi18n></b><small></small></button>
      <button class="ib" data-e="undo" aria-label="Отменить"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4L3 8l4 4M3 8h9a4.5 4.5 0 010 9H8"/></svg></button><button class="btn ed-save" data-e="save">Сохранить</button></header>
    <div class="ed-b"><div class="ed-in"><div class="ed-g" aria-hidden="true" data-noi18n></div><div class="ed-c"><pre aria-hidden="true" data-noi18n></pre><textarea aria-label="Код Pine Script" data-noi18n wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea></div></div></div>
    <div class="ed-err hidden"><p data-noi18n></p><div><button class="btn" data-e="line"></button><button class="btn" data-e="fix">Исправить с Panda</button></div></div>
    <div class="ed-keys" data-noi18n></div>
    <footer class="ed-f"><button class="btn" data-e="ask">Спросить Panda</button><button class="btn pri" data-e="run"></button></footer>`;
  document.getElementById('app').after(el);
  const q = s => el.querySelector(s), ta = q('textarea'), pre = q('pre'), gut = q('.ed-g'), keys = q('.ed-keys'), errBox = q('.ed-err');
  const E = { id: null, name: '', file: '', base: '', saved: '', err: '', ns: null, lines: 0 };
  const isOpen = () => !el.classList.contains('hidden');
  const linked = () => (E.id ? host.script(E.id) : null);

  let frame = 0;
  function repaint() {
    frame = 0; const src = ta.value; pre.innerHTML = paint(src);
    const n = src.split('\n').length; if (n !== E.lines) { E.lines = n; gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
  }
  function changed() { if (!frame) frame = requestAnimationFrame(repaint); if (E.err) error(''); host.draft.set({ id: E.id, name: E.name, file: E.file, saved: E.saved, code: ta.value }); head(); suggest(); }
  function head() {
    const s = linked(); q('.ed-n b').textContent = E.name || T('Мой скрипт');
    q('.ed-n small').textContent = ta.value !== E.saved ? 'не сохранён' : E.file ? 'сохранён на ПК' : 'другие скрипты';
    q('[data-e="run"]').textContent = s ? 'Обновить на графике' : 'Добавить на график';
  }
  function setCode(code) { ta.value = code; E.lines = 0; repaint(); error(''); head(); suggest(); q('.ed-b').scrollTo(0, 0); ta.setSelectionRange(0, 0); }
  function load({ id = null, name = '', code = '', file = '', saved }) { Object.assign(E, { id, name, file, saved: saved ?? (file || id ? code : '') }); setCode(code); host.draft.set({ id, name, file, saved: E.saved, code }); }

  // typing helpers: execCommand keeps the phone's own undo
  function insert(text, back = 0) {
    ta.focus({ preventScroll: true });
    if (!document.execCommand('insertText', false, text)) { ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end'); changed(); }
    if (back) ta.setSelectionRange(ta.selectionStart - back, ta.selectionStart - back);
    suggest();
  }
  const token = () => (ta.selectionStart === ta.selectionEnd ? /([A-Za-z_]\w*\.)?(\w*)$/.exec(ta.value.slice(Math.max(0, ta.selectionStart - 80), ta.selectionStart)) : null);
  const PAIR = { '()': 1, '[]': 1, '""': 1 }, SYMS = ['    ', '()', '=', ':=', ',', '.', '""', '[]', '<', '>', '==', '=>', '?', ':', '+', '-', '*', '/', '_', '//', '#'];
  function suggest() {
    const t = token(), pre0 = t && t[1] ? t[1].slice(0, -1) : '', w = t ? t[2] : ''; let list = [];
    if (pre0 && E.ns && E.ns[pre0]) list = E.ns[pre0].filter(x => x.startsWith(w) && x !== w);
    else if (t && !t[1] && w.length > 1) list = [...FN, ...VAR, ...KEY, ...TYPE, ...Object.keys(E.ns || {})].filter((x, i, a) => x.startsWith(w) && x !== w && a.indexOf(x) === i);
    list = list.sort((a, b) => a.length - b.length).slice(0, 14);
    keys.innerHTML = list.map(x => `<button class="sg" data-w="${esc(x)}">${esc(x)}</button>`).join('') + SYMS.map(s => `<button data-s="${esc(s)}">${s === '    ' ? '⇥' : esc(s)}</button>`).join('');
    keys.scrollLeft = 0;
  }
  keys.onpointerdown = e => e.preventDefault(); // the keyboard stays open
  keys.onmousedown = e => e.preventDefault();
  keys.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) return insert(b.dataset.s, PAIR[b.dataset.s] ? 1 : 0);
    const w = token()[2]; const call = FN.has(b.dataset.w) || (E.ns && token()[1] && !/^(style_|[a-z]+bar$)/.test(b.dataset.w) && ['ta', 'math', 'str', 'input', 'request', 'array'].includes(token()[1].slice(0, -1)));
    insert(b.dataset.w.slice(w.length) + (call ? '()' : ''), call ? 1 : 0);
  };
  ta.addEventListener('input', changed);
  document.addEventListener('selectionchange', () => { if (isOpen() && document.activeElement === ta) suggest(); });
  ta.addEventListener('beforeinput', e => { // Enter keeps the indent and adds one after if / for / =>
    if (e.inputType !== 'insertLineBreak' || !e.cancelable) return;
    const line = ta.value.slice(ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1, ta.selectionStart), pad = /^\s*/.exec(line)[0] + (/^\s*(if|else|for|while|switch)\b|=>\s*$/.test(line) ? '    ' : '');
    if (!pad) return; e.preventDefault(); insert('\n' + pad);
  });

  function error(msg) { E.err = msg; errBox.classList.toggle('hidden', !msg); if (!msg) return; q('.ed-err p').textContent = msg; const n = errorLine(msg, ta.value), b = q('[data-e="line"]'); b.classList.toggle('hidden', !n); b.dataset.n = n; b.textContent = `${T('Строка')} ${n}`; }
  function goLine(n) {
    const L = ta.value.split('\n'), at = L.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0); ta.focus({ preventScroll: true }); ta.setSelectionRange(at, at + L[n - 1].length);
    q('.ed-b').scrollTo({ left: 0, top: Math.max(0, (n - 1) * 20 - 60) });
  }
  async function run() {
    const code = ta.value, b = q('[data-e="run"]'); if (!code.trim() || b.disabled) return; b.disabled = true; b.textContent = 'Запускаю…'; error('');
    try {
      const s = linked(), r = await host.run(code, s ? s.inputs || {} : {});
      if (!r.ok) return error(r.error || 'ошибка');
      E.name = E.name || r.result.title || ''; E.id = host.apply({ id: s ? s.id : null, name: s ? s.name : r.result.title || E.name || T('Мой скрипт'), code, file: E.file && code === E.saved ? E.file : '', result: r.result }); host.draft.set({ id: E.id, name: E.name, file: E.file, saved: E.saved, code });
      close();
    } catch (e) { error(e.message); } finally { b.disabled = false; head(); }
  }
  function save() {
    const box = host.sheet('Сохранить скрипт', `<form id="edSave"><input class="in" id="edName" aria-label="Название" autocorrect="off" value="${esc(E.name || T('Мой скрипт'))}"><button class="btn pri wide">Сохранить</button><p class="empty" id="edMsg">Файл появится в «Моих скриптах» и на ПК. Прежние версии остаются.</p></form>`);
    box.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const name = box.querySelector('#edName').value.trim(), code = ta.value; if (!name) return;
      try { const r = await host.api('/api/scripts/save', { name, code }); if (!r.ok) throw new Error(r.error); E.name = name; E.file = 'my:' + r.file; E.saved = code; const s = linked(); if (s && s.code === code) host.apply({ id: s.id, name, code, file: E.file, result: s.result }); host.draft.set({ id: E.id, name, file: E.file, saved: code, code }); host.closeSheet(); head(); }
      catch (err) { const m = box.querySelector('#edMsg'); if (m) m.textContent = err.message; }
    };
  }
  async function files() {
    const chart = host.scripts(), box = host.sheet('Открыть в редакторе', `<button class="btn wide" data-new>＋ Новый скрипт</button>${chart.length ? `<div class="h">На графике</div>${chart.map(s => `<button class="row" data-id="${esc(s.id)}"><div><b data-noi18n>${esc(s.name)}</b></div></button>`).join('')}` : ''}<div class="h">Мои скрипты</div><div id="edFiles"><div class="empty">загрузка…</div></div>`);
    const pick = fn => { const go = () => { host.closeSheet(); fn(); }; if (ta.value === E.saved || !ta.value.trim() || ta.value === TEMPLATE || (linked() && linked().code === ta.value)) return go();
      const b2 = host.sheet('Правки не сохранены', '<p class="empty">Открыть другой скрипт и потерять эти правки?</p><button class="btn wide" data-go>Открыть без сохранения</button><button class="btn pri wide" data-stay style="margin-top:10px">Остаться</button>'); b2.querySelector('[data-go]').onclick = go; b2.querySelector('[data-stay]').onclick = host.closeSheet; };
    box.querySelector('[data-new]').onclick = () => pick(() => load({ code: TEMPLATE }));
    box.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => pick(() => open(b.dataset.id)); });
    const list = box.querySelector('#edFiles');
    try {
      const seen = new Set(), all = (await host.api('/api/scripts')).filter(x => !seen.has(x.name) && seen.add(x.name)).slice(0, 60);
      list.innerHTML = all.map((x, i) => `<button class="row" data-i="${i}"><div><b data-noi18n>${esc(x.name)}</b></div><time>${esc(x.time.slice(8, 10) + '.' + x.time.slice(5, 7))}</time></button>`).join('') || '<div class="empty">Сохранённых скриптов ещё нет</div>';
      list.onclick = async e => { const b = e.target.closest('[data-i]'); if (!b) return; const x = all[b.dataset.i]; try { const j = await host.api('/api/scripts/file?f=' + encodeURIComponent(x.file)); pick(() => load({ name: x.name, code: j.code, file: 'my:' + x.file })); } catch (err) { list.innerHTML = `<div class="empty">${esc(err.message)}</div>`; } };
    } catch (e) { list.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  el.onclick = e => {
    const b = e.target.closest('[data-e]'); if (!b) return; const a = b.dataset.e;
    if (a === 'close') close(); else if (a === 'run') run(); else if (a === 'save') save(); else if (a === 'files') files();
    else if (a === 'undo') { ta.focus({ preventScroll: true }); document.execCommand('undo'); }
    else if (a === 'line') goLine(+b.dataset.n);
    else { const err = E.err; close(); host.ask(`${T(a === 'fix' ? 'Исправь ошибку в этом скрипте' : 'Посмотри этот скрипт')}${a === 'fix' ? `: ${err}` : ''}\n\`\`\`pine\n${ta.value}\n\`\`\`\n`, linked() ? E.id : null); }
  };
  function close() { ta.blur(); el.classList.add('hidden'); document.body.classList.remove('editing'); }
  function show() {
    el.classList.remove('hidden'); document.body.classList.add('editing'); suggest();
    if (!E.ns) host.api('/api/pine/meta').then(m => { E.ns = { ...m.namespaces }; for (const [k, v] of Object.entries(EXTRA)) E.ns[k] = [...new Set([...(E.ns[k] || []), ...v.split(' ')])]; }).catch(() => { /* symbols only */ });
  }
  /** a script of the chart by id; without an id: the last text, or a template */
  function open(id) {
    const s = id && host.script(id), d = host.draft.get();
    if (s && !(d && d.id === id && d.code !== d.saved)) { load({ id: s.id, name: s.name, code: s.code, file: s.file || '' }); if (s.error) error(s.error); }
    else if (d && (!id || d.id === id)) load(d); else load({ code: TEMPLATE });
    show();
  }
  return { open, close, isOpen };
}
window.QLPine = { create, paint, errorLine };
})();
