// Pandich Lab — cards of finished checks in the chat, the same on the PC and the phone.
(() => {
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// ───────── author's examples card: does the script take the trades the author shows? ─────────
function examplesCard(rep) {
  const d = document.createElement('div'); d.className = 'xc-card';
  const ST = { match: ['совпало', 'ok'], near: ['рядом', 'mid'], far: ['далеко', 'bad'], opposite: ['наоборот', 'bad'], missed: ['не взяла', 'bad'], nodata: ['нет данных', 'na'] };
  const v = rep.verdict || { code: 'na', title: '—', text: '' }, vc = { ok: 'ok', partial: 'mid', bad: 'bad', na: 'na' }[v.code] || 'na';
  const num = x => (x === null || x === undefined || !Number.isFinite(+x)) ? '—' : String(+(+x).toPrecision(6));
  const tm = t => new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ');
  const arrow = dir => dir === 'short' ? '▼' : '▲';
  const rows = (rep.rows || []).map(r => {
    const [lab, cls] = ST[r.status] || ST.nodata;
    const au = `${arrow(r.dir)} ${num(r.entry)}<div class="muted" data-noi18n>${esc(r.time || '')}</div>`;
    const fo = r.found ? `${arrow(r.dir)} ${num(r.found.entry)}<div class="muted" data-noi18n>${tm(r.found.time)} UTC</div>` : '—';
    return `<tr><td>${esc(r.id)}${r.frame ? ` <span class="muted">[${esc(r.frame)}]</span>` : ''}</td><td data-noi18n>${esc(r.symbol || '')} ${esc(r.tf || '')}</td><td>${au}</td><td>${fo}</td><td><span class="xc-st ${cls}"${r.error ? ` title="${esc(r.error)}"` : ''}>${lab}</span></td></tr>`;
  }).join('');
  const clk = Number.isFinite(rep.clockOffsetH) ? `<div class="xc-note">Часы на графике автора ≈ UTC${rep.clockOffsetH >= 0 ? '+' : ''}${rep.clockOffsetH}.</div>` : '';
  d.innerHTML = `<div class="xc-h"><b>Примеры автора</b><span class="xc-v ${vc}">${esc(v.title)}</span></div><div class="xc-sub">${esc(v.text)}</div>`
    + `<div class="md-tw"><table class="md-t"><thead><tr><th>Пример</th><th>Рынок</th><th>Автор</th><th>Стратегия</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    + clk + `<div class="xc-note">Проверяет, правильно ли поняты правила, а не прибыльность: примеры автор выбирал сам.</div>`;
  return d;
}

// ───────── portability card: the same frozen script on other markets / timeframes ─────────
function crosscheckCard(rep) {
  const d = document.createElement('div'); d.className = 'xc-card';
  const ST = { plus: ['в плюсе', 'ok'], zero: ['около нуля', 'mid'], minus: ['в минусе', 'bad'], few: ['мало сделок', 'na'], error: ['нет данных', 'na'] };
  const v = rep.verdict || { code: 'na', title: '—', text: '' }, vc = { yes: 'ok', no: 'bad', mixed: 'mid', na: 'na' }[v.code] || 'na';
  const num = (x, k = 2) => (x === null || x === undefined || !Number.isFinite(+x)) ? '—' : (+x).toFixed(k);
  const rows = (rep.rows || []).map(r => {
    const [lab, cls] = ST[r.status] || ST.error;
    const sym = r.symbol && String(r.symbol).toUpperCase() !== r.market ? ` <span class="muted">${esc(r.symbol)}</span>` : '';
    return `<tr><td>${esc(r.market)}${sym}</td><td>${esc(r.interval)}</td><td>${r.error ? '—' : r.n}</td><td>${r.error ? '—' : num(r.win * 100, 0) + '%'}</td><td>${r.error ? '—' : num(r.pf)}</td><td>${r.error ? '—' : (r.netPct >= 0 ? '+' : '') + num(r.netPct, 1) + '%'}</td><td><span class="xc-st ${cls}"${r.error ? ` title="${esc(r.error)}"` : ''}>${lab}</span></td></tr>`;
  }).join('');
  d.innerHTML = `<div class="xc-h"><b>Переносимость</b><span class="xc-v ${vc}">${esc(v.title)}</span></div>`
    + `<div class="xc-sub">${esc(v.text)}</div>`
    + `<div class="md-tw"><table class="md-t"><thead><tr><th>Рынок</th><th>ТФ</th><th>Сделок</th><th>В плюс</th><th>PF</th><th>Итог</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    + `<div class="xc-note">Параметры заморожены, издержки брокера, подбора нет: каждая строка — проверка вне выборки.</div>`;
  return d;
}
window.QLCards = { crosscheck: crosscheckCard, examples: examplesCard };
})();
