// Pandich Lab — «Проверка перерисовки»: the script runs on the whole history and bar by bar on the same closed bars;
// anything that differs at the same bar was not visible at that bar's close (repaint, look-ahead, drawn back in time).
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { esc, S } = A;
  const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const VERD = { clean: 'ok', markup: 'ok', delayed: 'warn', hides: 'warn', repaints: 'bad', error: 'na' };
  const ST = { ok: ['✓', 'ok'], delay: ['◷', 'warn'], hides: ['−', 'warn'], repaint: ['✕', 'bad'] };
  const STXT = { ok: 'совпадает', delay: 'с задержкой', hides: 'удаляет', repaint: 'перерисовывает' };
  const KIND = { plot: 'линия plot', shape: 'метка plotshape', bg: 'фон bgcolor', alert: 'алерты', trades: 'сделки', label: 'label.new', line: 'line.new', box: 'box.new' };
  const KTXT = { changed: 'изменилось', appeared: 'появилось позже', vanished: 'исчезло', delayed: 'нарисовано позже', deleted: 'удалено позже' };
  const SEV = { high: 'bad', warn: 'warn', info: 'na' };
  const dt = t => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const lastOf = s => (s && s.repaint) || null;

  function overlay(cls) {
    const ov = document.createElement('div'); ov.className = 'ind-ov vd-ov';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg vd-dlg ' + (cls || ''); ov.appendChild(dlg); document.body.appendChild(ov);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); if (dlg._onClose) dlg._onClose(); };
    document.addEventListener('keydown', onKey, true);
    return { ov, dlg, close };
  }
  const pick = () => S.scripts.find(x => x.id === S.selectedId) || S.scripts.find(x => x.visible) || S.scripts[0];

  // ───────── setup ─────────
  function open(s) {
    s = s || pick();
    if (!s) { alert(T('На графике нет скрипта. Добавьте индикатор или попросите Panda его написать.')); return; }
    const { dlg, close } = overlay('vd-setup rp-setup');
    const saved = Number((s.rpSetup || {}).check) || 200;
    dlg.innerHTML = `<div class="ind-h"><b>Проверка перерисовки</b><span class="sp"></span><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
      <div class="ind-b vd-b">
        <div class="vd-meta" data-noi18n>${esc(s.name || 'Script')} · ${esc(S.symbol)} ${esc(S.interval)}</div>
        <p class="vd-lead">Скрипт запускается дважды: один раз на всей истории — так, как вы видите его на графике, — и затем бар за баром, как будто каждый бар только что закрылся. Если на каком-то баре история показывает не то, что было видно в момент его закрытия, индикатор перерисовывает или рисует задним числом.</p>
        <div class="ind-row"><span class="ind-lbl">Проверить последние</span><span class="sp"></span>
          <select id="rpN" class="ind-in">${[100, 200, 500].map(v => `<option value="${v}"${v === saved ? ' selected' : ''}>${v} ${esc(T('баров'))}</option>`).join('')}</select></div>
        <p class="vd-hint">Проверяется закрытие каждого бара. Изменения внутри ещё не закрытого бара (по тикам) не проверяются — сигналы стоит брать по закрытию бара.</p>
      </div>
      <div class="ind-f"><span class="sp"></span><button class="ind-btn" data-a="close">Отмена</button><button class="ind-btn pri" data-a="go">Запустить проверку</button></div>`;
    dlg.querySelector('.ind-x').onclick = close; dlg.querySelector('[data-a="close"]').onclick = close;
    dlg.querySelector('[data-a="go"]').onclick = () => { const check = +dlg.querySelector('#rpN').value; s.rpSetup = { check }; A.saveScripts(); close(); run(s, check); };
  }

  // ───────── progress ─────────
  async function run(s, check) {
    const { dlg, close } = overlay('vd-prog');
    dlg.innerHTML = `<div class="ind-h"><b>Проверка перерисовки</b></div><div class="ind-b vd-b"><div class="vd-progtxt" id="rpPT">Готовлю данные…</div><div class="vd-bar"><i id="rpPB"></i></div><div class="vd-hint">Прогоны идут на сервере, график можно смотреть дальше.</div></div><div class="ind-f"><span class="sp"></span><button class="ind-btn" data-a="cancel">Остановить</button></div>`;
    let id = null, stop = false;
    dlg.querySelector('[data-a="cancel"]').onclick = async () => { stop = true; if (id) await fetch('/api/repaint/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {}); close(); };
    const j = await fetch('/api/repaint', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: s.code, inputs: s.inputs || {}, symbol: S.symbol, interval: S.interval, check }) }).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
    if (!j.ok) { close(); alert(T('Проверка не запустилась: ') + (j.error || '')); return; }
    id = j.id;
    for (;;) {
      await new Promise(r => setTimeout(r, 500));
      if (stop) return;
      const st = await fetch('/api/repaint/job/' + id).then(r => r.json()).catch(() => null);
      if (!st || !st.ok) { close(); alert((st && st.error) || T('нет ответа сервера')); return; }
      const pt = dlg.querySelector('#rpPT'), pb = dlg.querySelector('#rpPB');
      if (pt && st.total) { pt.textContent = `${T('Прогон')} ${st.done} / ${st.total}`; pb.style.width = Math.round(100 * st.done / st.total) + '%'; }
      if (st.state === 'done') { close(); s.repaint = st.report; showReport(st.report, s); return; }
      if (st.state !== 'running') { close(); if (st.state !== 'cancelled') alert(st.error || st.state); return; }
    }
  }

  // ───────── report ─────────
  function jump(t) {
    try { const bs = A.barSec(S.bars); A.chart.timeScale().setVisibleRange({ from: t - bs * 80, to: t + bs * 40 }); } catch { /* outside loaded data */ }
  }
  function toMarkdown(r) {
    const L = [`## Проверка перерисовки: ${r.title || ''} · ${r.symbol} ${r.interval}`, '', `**${r.verdict.title}** — ${r.verdict.text}`, '',
      `Проверено ${r.window.bars} закрытых баров (${dt(r.window.from)} … ${dt(r.window.to)}), история ${r.window.history} баров.`, '', '| Выход | Что | Статус | Расхождений | Задержка |', '|---|---|---|---|---|'];
    for (const o of r.outputs) L.push(`| ${KIND[o.kind] || o.kind} | ${o.name} | ${STXT[o.status]} | ${o.diff}/${o.checks} | ${o.delay ? `до ${o.delay.max} бар.` : '—'} |`);
    if (r.warmup) L.push('', `**Разогрев:** ${r.warmup.text}`);
    if (r.lint && r.lint.length) { L.push('', 'Подсказки по коду:'); for (const h of r.lint) L.push(`- строка ${h.line}: ${h.text}`); }
    L.push('', '_Проверяется закрытие баров; изменения внутри незакрытого бара не проверяются._');
    return L.join('\n');
  }
  function showReport(r, s) {
    const { dlg, close } = overlay('vd-rep rp-rep');
    const V = r.verdict;
    const rows = r.outputs.map((o, k) => {
      const [ic, cls] = ST[o.status] || ['', ''];
      const kinds = Object.entries(o.kinds || {}).map(([k2, v]) => `${esc(T(KTXT[k2] || k2))}: ${v}`).join(', ');
      return `<tr class="rp-r ${cls}" data-k="${k}"><td class="ic">${ic}</td><td><span>${esc(T(KIND[o.kind] || o.kind))}</span></td><td${['label', 'line', 'box', 'trades'].includes(o.kind) ? '' : ' data-noi18n'}>${esc(o.name)}</td><td><span>${esc(T(STXT[o.status]))}</span></td>
        <td class="v" data-noi18n>${o.diff}/${o.checks}</td><td class="v">${o.delay ? `<span>до ${o.delay.max} бар.</span>` : '—'}</td></tr>` +
        (o.examples && o.examples.length ? `<tr class="rp-ex"><td></td><td colspan="5"><div class="rp-kinds">${kinds}</div>${o.examples.map(e => `<div class="rp-e"><button class="rp-go" data-t="${e.t}" title="Показать на графике">${esc(dt(e.t))}</button> <span>${esc(e.text)}</span></div>`).join('')}</td></tr>` : '');
    }).join('');
    dlg.innerHTML = `<div class="ind-h"><b data-noi18n>${esc(r.title || 'Script')} · ${esc(r.symbol || '')} ${esc(r.interval || '')}</b><span class="sp"></span><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
      <div class="ind-b vd-b">
        <div class="vd-verdict ${VERD[V.code] || 'na'}"><div class="vd-vt">${esc(V.title)}</div><div class="vd-vs">${esc(V.text)}</div></div>
        <div class="vd-meta" data-noi18n>${esc(dt(r.window.from))} … ${esc(dt(r.window.to))} · ${r.window.bars} ${esc(T('баров проверено'))} · ${esc(T('история'))} ${r.window.history} · ${Math.round((r.ms || 0) / 100) / 10} ${esc(T('с'))}${r.errors ? ` · ${esc(T('ошибок прогона'))}: ${r.errors}` : ''}</div>
        <div class="ind-grp">Что рисует скрипт</div>
        ${r.outputs.length ? `<table class="vd-tbl rp-tbl"><tr><th></th><th>Тип</th><th>Название</th><th>Итог</th><th>Расхождений</th><th>Задержка</th></tr>${rows}</table>` : '<div class="ind-empty">Скрипт ничего не рисует на проверенных барах.</div>'}
        ${r.warmup ? `<div class="ind-grp">Разогрев</div><div class="rp-lint ${r.warmup.ok ? 'ok' : 'warn'}"><span>${esc(r.warmup.text)}</span></div>` : ''}
        ${r.lint && r.lint.length ? `<div class="ind-grp">Подсказки по коду</div>${r.lint.map(h => `<div class="rp-lint ${SEV[h.sev] || 'na'}"><b><span>${esc(T(String(h.line).includes(",") ? "строки" : "строка"))}</span> <span data-noi18n>${h.line}</span></b> <span>${esc(h.text)}</span></div>`).join('')}` : ''}
        <div class="vd-hint">«Перерисовывает» — на истории значение не то, что было видно на закрытии бара. «С задержкой» — метка появилась через несколько баров, но нарисована на прошлом баре. «Удаляет» — объект был виден, потом удалён, и на истории его нет. Изменения внутри незакрытого бара (по тикам) не проверяются.</div>
      </div>
      <div class="ind-f"><button class="ind-btn" data-a="md">Скопировать отчёт</button><span class="sp"></span>${V.code !== 'clean' && V.code !== 'markup' && V.code !== 'error' && window.QLChat ? '<button class="ind-btn" data-a="fix">Попросить Panda исправить</button>' : ''}<button class="ind-btn pri" data-a="close">Закрыть</button></div>`;
    dlg.querySelector('.ind-x').onclick = close; dlg.querySelector('[data-a="close"]').onclick = close;
    dlg.querySelectorAll('.rp-go').forEach(b => { b.onclick = () => jump(+b.dataset.t); });
    dlg.querySelector('[data-a="md"]').onclick = async e => { try { await navigator.clipboard.writeText(toMarkdown(r)); e.target.textContent = '✓ ' + T('Скопировано'); } catch { e.target.textContent = T('Не удалось скопировать'); } };
    const fx = dlg.querySelector('[data-a="fix"]');
    if (fx) fx.onclick = () => {
      close(); if (s) A.selectScript(s.id);
      const bad = r.outputs.filter(o => o.status !== 'ok').map(o => `${KIND[o.kind] || o.kind} «${o.name}»: ${STXT[o.status]}${o.delay ? ` (задержка до ${o.delay.max} бар.)` : ''}`).join('; ');
      window.QLChat.prefill(`${T('Проверка перерисовки')}: ${V.title}. ${bad}. ${T('Найди причину в коде и исправь так, чтобы на истории было то же, что видно на закрытии бара; потом снова проверь перерисовку.')}`, 'fix');
    };
  }

  function chatCard(r, s) {
    const el = document.createElement('div'); el.className = 'vd-card ' + (VERD[r.verdict.code] || '');
    const bad = r.outputs.filter(o => o.status !== 'ok');
    el.innerHTML = `<div class="vd-ct">⟲ <span>Проверка перерисовки</span>: <b>${esc(r.verdict.title)}</b></div>
      <div class="vd-cl" data-noi18n>${esc(r.symbol)} ${esc(r.interval)} · ${r.window.bars} ${esc(T('баров'))}${bad.length ? ' · ' + bad.map(o => esc(o.name)).slice(0, 3).join(', ') : ''}</div>
      <button class="st-chatbtn">Открыть отчёт</button>`;
    el.querySelector('button').onclick = () => showReport(r, s || pick());
    return el;
  }

  window.QLRepaint = { open, showReport, chatCard, last: lastOf };
})();
