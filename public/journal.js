// Pandich Lab — Panda journal: chats survive reloads; history with search, continue, Markdown export; stored validation / research reports.
(() => {
  const A = window.QLApp; if (!A || A.EMBED) return;
  const { S, esc } = A;
  const T = s => (window.QLI18n ? window.QLI18n.t(s) : s);
  const f = (x, d = 2) => (Number.isFinite(x) ? (+x).toFixed(d) : '—');
  const VERD = { no: 'bad', check: 'warn', forward: 'ok', na: 'na' };
  const dt = ms => new Date(ms).toLocaleString(undefined, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const get = p => fetch(p).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
  const post = (p, b) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(e => ({ ok: false, error: e.message }));
  try { if (!localStorage.getItem('ql.session')) localStorage.setItem('ql.session', JSON.stringify(S.sessionId)); } catch { /* storage unavailable */ } // keep the chat id across reloads

  // ───────── cards for stored results ─────────
  function validationCard(e) {
    const el = document.createElement('div'); el.className = 'vd-card ' + (VERD[e.verdict && e.verdict.code] || '');
    const R = e.region;
    el.innerHTML = `<div class="vd-ct">✓ <span>Проверка стратегии</span>: <b>${esc((e.verdict && e.verdict.title) || '')}</b></div>` +
      (R ? `<div class="vd-cl" data-noi18n>${esc(e.title || '')} · Sharpe ${f(R.mean)} ± ${f(R.se)} · ${R.size} · deflated ${f(e.dsr)} · WF OOS ${f(e.wf)}</div>` : '') + '<button class="st-chatbtn">Открыть отчёт</button>';
    el.querySelector('button').onclick = async () => {
      const j = await get('/api/journal/report/' + e.job);
      if (j.ok && window.QLValidate) window.QLValidate.showReport(j.report, S.scripts.find(x => (x.result && x.result.title) === e.title) || null); else alert(j.error || 'нет отчёта');
    };
    return el;
  }
  function researchCard(e) {
    const el = document.createElement('div'); el.className = 'vd-card rs-card';
    el.innerHTML = `<div class="vd-ct">🔬 <span>Исследование</span>: <b data-noi18n>${esc(e.goal || '')}</b></div><button class="st-chatbtn">Подробнее</button>`;
    el.querySelector('button').onclick = () => window.QLValidate && window.QLValidate.showResearch(e.id);
    return el;
  }

  // ───────── restore the current chat after a reload ─────────
  (async () => {
    const j = await get('/api/journal/' + encodeURIComponent(S.sessionId));
    if (j.ok && j.journal.events.length && !document.querySelector('#messages .msg') && window.QLChat) window.QLChat.restore(j.journal.events);
  })();

  // ───────── Markdown export ─────────
  function toMarkdown(j) {
    const L = [`# ${j.title || 'Panda'}`, '', `_${j.symbol || ''} ${j.interval || ''} · ${new Date(j.created).toISOString().slice(0, 16).replace('T', ' ')} UTC · Pandich Lab_`, ''];
    for (const e of j.events) {
      if (e.k === 'user') L.push(`### 🧑 ${new Date(e.t).toISOString().slice(11, 16)}`, '', e.text, '');
      else if (e.k === 'ai') L.push(`**Panda:**`, '', e.text, '');
      else if (e.k === 'run') L.push(`> ▶ ${T('запуск на графике')}: ${e.ok ? 'OK' : T('ошибка')} — ${String(e.summary).split('\n')[0]}`, '');
      else if (e.k === 'validation') L.push(`> ✓ ${T('Проверка стратегии')} «${e.title || ''}»: **${e.verdict ? e.verdict.title : ''}**${e.region ? ` · Sharpe ${f(e.region.mean)} ± ${f(e.region.se)} · deflated ${f(e.dsr)} · WF OOS ${f(e.wf)}` : ''}`, '');
      else if (e.k === 'research') L.push(`> 🔬 ${T('Исследование')}: ${e.goal || e.id}`, '');
      else if (e.k === 'error') L.push(`> ⚠ ${e.text}`, '');
      else if (e.k === 'chart') L.push(`> 📈 ${e.symbol} ${e.interval}`, '');
    }
    return L.join('\n');
  }
  function download(name, text) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), download: name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ───────── history window ─────────
  async function open() {
    const ov = document.createElement('div'); ov.className = 'ind-ov';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg jr-dlg'; ov.appendChild(dlg); document.body.appendChild(ov);
    const close = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    dlg.innerHTML = `<div class="ind-h"><b>История</b><input class="jr-q" id="jrQ" placeholder="Поиск по чатам" spellcheck="false"><button class="ind-x" title="Закрыть (Esc)">✕</button></div>
      <div class="jr-main"><div class="jr-list" id="jrList"><div class="ind-empty">Загрузка…</div></div><div class="jr-view" id="jrView"><div class="ind-empty">Выберите чат слева.</div></div></div>
      <div class="ind-f"><span class="muted jr-note">Чаты, проверки и исследования хранятся у вас на компьютере (папка данных Pandich Lab).</span><span class="sp"></span><button class="ind-btn" id="jrVideos">▶ Проверенные видео</button><button class="ind-btn" id="jrResearch">🔬 Исследования</button></div>`;
    dlg.querySelector('.ind-x').onclick = close;
    dlg.querySelector('#jrResearch').onclick = () => { close(); window.QLValidate && window.QLValidate.listResearch(); };
    dlg.querySelector('#jrVideos').onclick = () => { close(); videos(); };
    const listEl = dlg.querySelector('#jrList'), view = dlg.querySelector('#jrView');
    let items = [], sel = null;
    const renderList = (arr, snip) => {
      listEl.innerHTML = arr.length ? arr.map(it => `<div class="jr-it${it.id === sel ? ' on' : ''}${it.id === S.sessionId ? ' cur' : ''}" data-id="${esc(it.id)}">
        <div class="jr-t" data-noi18n>${esc(it.title || 'Чат')}</div>
        <div class="jr-m"><span data-noi18n>${esc(it.symbol || '')} ${esc(it.interval || '')}</span> · ${dt(it.updated)} · ${it.n} ${esc(T('сообщ.'))}${it.checks ? ` · ✓ ${it.checks}` : ''}${it.id === S.sessionId ? ` · <b>${esc(T('текущий'))}</b>` : ''}</div>
        ${snip && it.snippet ? `<div class="jr-s" data-noi18n>${esc(it.snippet)}</div>` : ''}</div>`).join('') : `<div class="ind-empty">${esc(T(snip ? 'Ничего не найдено.' : 'Чатов пока нет.'))}</div>`;
      listEl.querySelectorAll('.jr-it').forEach(d => { d.onclick = () => show(d.dataset.id); });
    };
    async function show(id) {
      sel = id; listEl.querySelectorAll('.jr-it').forEach(d => d.classList.toggle('on', d.dataset.id === id));
      const r = await get('/api/journal/' + encodeURIComponent(id)); if (!r.ok) { view.innerHTML = `<div class="ind-empty">${esc(r.error)}</div>`; return; }
      const j = r.journal;
      view.innerHTML = `<div class="jr-vh"><b data-noi18n>${esc(j.title || 'Чат')}</b><span class="sp"></span>
        <button class="ind-btn" data-a="cont">${id === S.sessionId ? 'Открыт в чате' : 'Продолжить этот чат'}</button><button class="ind-btn" data-a="md">⤓ Markdown</button><button class="ind-btn" data-a="ren" title="Переименовать">✎</button><button class="ind-btn" data-a="del" title="Удалить">🗑</button></div>
        <div class="jr-msgs" id="jrMsgs"></div>`;
      const box = view.querySelector('#jrMsgs');
      for (const e of j.events) {
        let d;
        if (e.k === 'user') { d = document.createElement('div'); d.className = 'msg user'; d.textContent = e.text; }
        else if (e.k === 'ai') { d = document.createElement('div'); d.className = 'msg ai'; d.innerHTML = A.md(e.text); }
        else if (e.k === 'run') { d = document.createElement('details'); d.className = 'run ' + (e.ok ? 'ok' : 'bad'); d.innerHTML = `<summary>▶ запуск на графике: <b>${e.ok ? 'OK' : 'ошибка'}</b></summary><pre>${esc(e.summary)}</pre>`; }
        else if (e.k === 'validation') d = validationCard(e);
        else if (e.k === 'research') d = researchCard(e);
        else if (e.k === 'error') { d = document.createElement('div'); d.className = 'msg err'; d.textContent = '⚠ ' + e.text; }
        if (d) box.appendChild(d);
      }
      view.querySelector('[data-a="cont"]').onclick = () => { if (id !== S.sessionId && window.QLChat) { window.QLChat.continueChat(id, j.events); } close(); };
      view.querySelector('[data-a="md"]').onclick = () => download(`panda-${(j.title || 'chat').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}-${new Date(j.created).toISOString().slice(0, 10)}.md`, toMarkdown(j));
      view.querySelector('[data-a="ren"]').onclick = async () => { const t = prompt(T('Новое название чата'), j.title || ''); if (t && t.trim()) { await post('/api/journal-rename', { id, title: t.trim() }); await reload(); show(id); } };
      view.querySelector('[data-a="del"]').onclick = async () => {
        if (!confirm(T('Удалить этот чат из истории? Файл переносится в папку _deleted, его можно вернуть вручную.'))) return;
        const r2 = await post('/api/journal-delete', { id }); if (!r2.ok) { alert(r2.error); return; }
        if (id === S.sessionId) document.getElementById('newChatBtn').click();
        sel = null; view.innerHTML = `<div class="ind-empty">${esc(T('Удалено.'))}</div>`; await reload();
      };
    }
    async function reload() { const r = await get('/api/journal'); items = r.ok ? r.list : []; renderList(items); }
    let qt = null;
    dlg.querySelector('#jrQ').oninput = e => { clearTimeout(qt); const q = e.target.value.trim(); qt = setTimeout(async () => { if (q.length < 2) return renderList(items); const r = await get('/api/journal/search?q=' + encodeURIComponent(q)); renderList(r.ok ? r.hits : [], true); }, 250); };
    await reload();
    if (items.length) show(items.find(i => i.id === S.sessionId) ? S.sessionId : items[0].id);
    setTimeout(() => dlg.querySelector('#jrQ').focus(), 30);
  }
  const hb = document.getElementById('historyBtn'); if (hb) hb.onclick = open;
  // ───────── checked videos: every YouTube video Panda analysed, with the verdicts, a way back to the chat and a ready-to-post summary ─────────
  const VC = { no: 'bad', check: 'warn', forward: 'ok', na: 'na', yes: 'ok', mixed: 'warn' };
  const mmss = s => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function videoSummary(v) {
    const L = [`▶ ${v.title}${v.channel ? ` — ${v.channel}` : ''}`, v.url];
    if (v.validation) {
      const R = v.validation.region;
      L.push(`${T('Проверка')}: ${v.validation.verdict ? T(v.validation.verdict.title) : '—'}${R ? ` (Sharpe ${f(R.mean)} ± ${f(R.se)}${Number.isFinite(v.validation.dsr) ? `, deflated ${f(v.validation.dsr)}` : ''}${Number.isFinite(v.validation.wf) ? `, WF OOS ${f(v.validation.wf)}` : ''})` : ''}`);
    } else L.push(T('Проверки ещё не было.'));
    if (v.examples && v.examples.total) L.push(`${T('Примеры автора')}: ${v.examples.good}/${v.examples.total} — ${T(v.examples.verdict.title)}`);
    if (v.crosscheck) {
      L.push(`${T('Переносимость')}: ${T(v.crosscheck.verdict.title)}`);
      for (const r of (v.crosscheck.rows || []).filter(r => !r.error)) L.push(`  ${r.market} ${r.interval}: ${r.n} ${T('сделок')}, PF ${f(r.pf)}, ${r.netPct >= 0 ? '+' : ''}${f(r.netPct, 1)}%`);
    }
    L.push(T('Проверено в Pandich Lab: бэктест с издержками, поправка на перебор, walk-forward. Это не инвестиционная рекомендация.'));
    return L.join('\n');
  }
  async function videos() {
    const ov = document.createElement('div'); ov.className = 'ind-ov';
    const dlg = document.createElement('div'); dlg.className = 'ind-dlg jr-dlg vl-dlg'; ov.appendChild(dlg); document.body.appendChild(ov);
    const close = () => { document.removeEventListener('keydown', onKey, true); ov.remove(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    dlg.innerHTML = `<div class="ind-h"><b>Проверенные видео</b><button class="ind-x" title="Закрыть (Esc)">✕</button></div><div class="vl-list"><div class="ind-empty">Загрузка…</div></div>`;
    dlg.querySelector('.ind-x').onclick = close;
    const list = dlg.querySelector('.vl-list'), j = await get('/api/videos');
    if (!j.ok || !j.list.length) { list.innerHTML = `<div class="ind-empty">${esc(T('Пока ни одного видео. Отправьте Panda ссылку на YouTube — разбор появится здесь.'))}</div>`; return; }
    list.innerHTML = j.list.map((v, i) => {
      const vv = v.validation && v.validation.verdict, xv = v.crosscheck && v.crosscheck.verdict;
      return `<div class="vl-it" data-i="${i}">
        <img class="vl-th" src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/mqdefault.jpg" alt="" loading="lazy">
        <div class="vl-b"><div class="vl-t" data-noi18n>${esc(v.title || v.id)}</div>
          <div class="vl-m"><span data-noi18n>${esc(v.channel || '')}</span> · ${mmss(v.duration)} · ${dt(v.at)}</div>
          <div class="vl-v">${vv ? `<span class="vl-badge ${VC[vv.code] || 'na'}">${esc(T(vv.title))}</span>` : `<span class="vl-badge na">${esc(T('без проверки'))}</span>`}${xv ? `<span class="vl-badge ${VC[xv.code] || 'na'}">${esc(T('Переносимость'))}: ${esc(T(xv.title))}</span>` : ''}${v.examples && v.examples.total ? `<span class="vl-badge ${{ ok: 'ok', partial: 'warn', bad: 'bad' }[v.examples.verdict.code] || 'na'}">${esc(T('Примеры автора'))}: ${v.examples.good}/${v.examples.total}</span>` : ''}</div>
          <div class="vl-a"><button class="st-chatbtn" data-a="chat">Открыть чат</button><button class="st-chatbtn" data-a="copy">Скопировать итог</button><a class="st-chatbtn" href="${esc(v.url)}" target="_blank" rel="noopener">YouTube</a></div></div></div>`;
    }).join('');
    list.querySelectorAll('.vl-it').forEach(el => {
      const v = j.list[+el.dataset.i];
      el.querySelector('[data-a="chat"]').onclick = async () => {
        const r = await get('/api/journal/' + encodeURIComponent(v.chat));
        if (r.ok && window.QLChat) window.QLChat.continueChat(v.chat, r.journal.events);
        close();
      };
      el.querySelector('[data-a="copy"]').onclick = async e => {
        const txt = videoSummary(v);
        try { await navigator.clipboard.writeText(txt); } catch { const ta = Object.assign(document.createElement('textarea'), { value: txt }); document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
        e.target.textContent = T('Скопировано'); setTimeout(() => { e.target.textContent = T('Скопировать итог'); }, 1500);
      };
    });
  }
  window.QLJournal = { open, validationCard, researchCard, toMarkdown, videos };
})();
