// Pandich Lab — repaint / lookahead check.
// The script runs once on the whole history ("what the chart shows") and then bar by bar on growing prefixes of the same
// closed bars ("what you would have seen live at each bar close"). Any output that differs between the two at the same bar
// was not knowable at that bar: the indicator repaints, or draws its marks back in time (confirmation delay).
// Pure functions — the server feeds normalized run results (with the raw PineTS ctx attached as res.ctx).

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const same = (a, b) => (isNum(a) && isNum(b) ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b);
const fmt = v => (isNum(v) ? +v.toPrecision(8) : v === null || v === undefined ? 'na' : String(v));
const EX = 6; // examples kept per output

const MARKUP = new Set(['label', 'line', 'box']);
// ───────── static hints from the source code (heuristics, not a verdict) ─────────
export function lintRepaint(code) {
  const out = [], lines = String(code || '').split('\n');
  const add = (sev, i, text) => out.push({ sev, line: i + 1, text });
  lines.forEach((ln, i) => {
    const s = ln.replace(/\/\/.*$/, '');
    if (/request\.security\s*\(/.test(s)) {
      if (/lookahead\s*=\s*barmerge\.lookahead_on/.test(s) && !/\[\s*1\s*\]/.test(s)) add('warn', i, 'request.security с lookahead_on: без сдвига [1] это значение ещё не закрытого старшего бара — заглядывание в будущее. Проверьте, что выражение берётся как expr[1] (здесь или там, где используется результат).');
      else if (!/lookahead\s*=\s*barmerge\.lookahead_on/.test(s) && !/\[\s*1\s*\]/.test(s)) add('warn', i, 'request.security без [1]: в реальном времени значение незакрытого старшего бара меняется до его закрытия. Для сигналов берите expr[1] и lookahead_on.');
    }
    if (/\boffset\s*=\s*-\s*\d/.test(s)) add('warn', i, 'offset с минусом сдвигает рисунок в прошлое: значение посчитано позже, чем бар, на котором оно нарисовано.');
    if (/\bta\.pivot(high|low)\s*\(/.test(s)) add('info', i, 'ta.pivothigh/pivotlow подтверждаются только через N баров справа: если рисовать пивот на его баре, сигнал появляется с задержкой.');
    if (/\b(barstate\.isrealtime|barstate\.isconfirmed|barstate\.islast|timenow)\b/.test(s)) add('info', i, 'barstate/timenow ведут себя по-разному на истории и в реальном времени — проверьте, что сигнал не зависит от этого.');
    if (/\bvarip\b/.test(s)) add('info', i, 'varip хранит значение между тиками внутри бара: на истории (без тиков) работает иначе, чем в реальном времени.');
    if (/calc_on_every_tick\s*=\s*true/.test(s)) add('info', i, 'calc_on_every_tick=true: стратегия в реальном времени считает на каждом тике, а на истории — по закрытию бара.');
  });
  // one hint per message: «строки 4, 5»
  const merged = [];
  for (const h of out) { const m = merged.find(x => x.text === h.text); if (m) m.lines.push(h.line); else merged.push({ ...h, lines: [h.line] }); }
  return merged.map(h => ({ sev: h.sev, line: h.lines.join(', '), text: h.text }));
}

// ───────── tracker: feed the full run, then each prefix run (bar index i, oldest → newest) ─────────
export function makeRepaintTracker({ bars, start, full }) {
  const n = bars.length, tSec = bars.map(b => Math.floor(b.openTime / 1000));
  const idxOfSec = t => { let lo = 0, hi = n - 1; if (t <= tSec[0]) return 0; if (t >= tSec[hi]) return hi; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tSec[m] <= t) lo = m; else hi = m; } return lo; };
  const idxOfMs = ms => idxOfSec(Math.floor(ms / 1000));

  const outs = new Map(); // key → { kind, name, n, delays[], ex[], kinds: {changed, appeared, vanished, delayed} }
  const outFor = (kind, name) => { const k = kind + '|' + name; if (!outs.has(k)) outs.set(k, { kind, name, checks: 0, diff: 0, delays: [], ex: [], kinds: {} }); return outs.get(k); };
  const note = (o, kind, t, text) => { o.diff++; o.kinds[kind] = (o.kinds[kind] || 0) + 1; if (o.ex.length < EX) o.ex.push({ t, kind, text }); };

  // full run, indexed by time
  const fSeries = new Map(); for (const s of full.series || []) { const m = new Map(); for (const d of s.data) m.set(d.t, d.v); fSeries.set(s.title, m); }
  const bgAt = (list, t) => (list || []).filter(b => b.t === t).map(b => b.c).sort().join(' + ') || null; // several bgcolor() calls may colour one bar
  const fBg = new Map(); for (const b of full.bg || []) fBg.set(b.t, bgAt(full.bg, b.t));
  const mSig = m => `${m.position}|${m.shape}|${m.text || ''}`;
  const shapeName = sig => { const [p, sh, tx] = sig.split('|'); const base = p === 'lbl' ? sh : `${sh} (${p})`; return base + (tx ? ` «${tx}»` : ''); };
  const lSig = l => `lbl|${l.style}|${l.text || ''}`;
  const fMarks = new Map(); // time → Set(sig)
  const addMark = (map, t, sig) => { if (!map.has(t)) map.set(t, new Set()); map.get(t).add(sig); };
  for (const m of full.markers || []) addMark(fMarks, m.time, mSig(m));
  for (const l of full.labels || []) if (l.fromShape) addMark(fMarks, Math.round(l.t), lSig(l));
  const aSig = a => `${a.type}|${a.id ?? a.title ?? ''}|${a.message ?? ''}`;
  const alertsOf = res => { const m = new Map(); for (const a of ((res.ctx && res.ctx.alerts) || [])) { const t = a.time > 1e12 ? Math.floor(a.time / 1000) : a.time; addMark(m, t, aSig(a)); } return m; };
  const fAlerts = alertsOf(full);
  const tradesOf = res => { const S = res.strategy; if (!S) return null; return [...(S.closedtrades || []), ...(S.opentrades || [])]; };
  const eSig = t => `${t.entry_id || ''}|${t.size > 0 ? 'L' : 'S'}|${fmt(t.entry_price)}`, xSig = t => `${t.exit_id || ''}|${fmt(t.exit_price)}`;
  const byTime = (list, key, sig) => { const m = new Map(); for (const t of list || []) if (t[key]) addMark(m, t[key], sig(t)); return m; };
  const fTr = tradesOf(full), fEntries = fTr ? byTime(fTr, 'entry_time', eSig) : null, fExits = fTr ? byTime(fTr, 'exit_time', xSig) : null;

  // markers: first prefix run in which each final marker appears (for the delay)
  const markFirst = new Map(); // `${t}|${sig}` → first run index
  // drawing objects. PineTS ids are a process-wide counter (they differ between runs), so objects are matched by geometry:
  // labels by (bar, price, text), lines by their start point, boxes by (left, top, bottom).
  const objKinds = [['__labels__', 'label'], ['__lines__', 'line'], ['__boxes__', 'box']];
  const X = (o, v) => (o.xloc === 'bt' || o.xloc === 'bar_time' ? (isNum(v) ? idxOfMs(v) : null) : (isNum(v) ? Math.round(v) : null));
  const r6 = v => (isNum(v) ? +v.toPrecision(10) : 'na');
  const objView = (type, o) => {
    if (type === 'label') { const pr = /^(pr|price)$/.test(String(o.yloc || 'pr')); return { a: X(o, o.x), key: `label|${X(o, o.x)}|${pr ? r6(o.y) : o.yloc}|${o.text || ''}`, kind: `label|${o.style}|${o.color}`, y2: null, x2: null }; }
    if (type === 'line') return { a: X(o, o.x1), key: `line|${X(o, o.x1)}|${r6(o.y1)}|${o.color}`, kind: `line|${o.color}|${o.style}|${o.width}`, x2: X(o, o.x2), y2: o.y2 };
    return { a: X(o, o.left), key: `box|${X(o, o.left)}|${r6(o.top)}|${r6(o.bottom)}`, kind: `box|${o.border_color}|${o.bgcolor}`, x2: null, y2: null };
  };
  const rawObjs = (res, key) => { const P = res.ctx && res.ctx.plots && res.ctx.plots[key]; if (!P || !Array.isArray(P.data) || !P.data.length) return []; const v = P.data[P.data.length - 1].value; return Array.isArray(v) ? v.filter(o => o && !o._deleted) : []; };
  const objFirst = new Map();   // key → first run index where an object with this geometry existed
  const objSeen = new Map();    // key → { type, a, kind, runs: [first, last], lineEnd: {x2,y2} }
  const curKinds = new Map();   // run index → Set(kind) of objects anchored at that run's current bar
  const preexist = new Set();   // geometry keys already on the chart at the first checked bar (anchored before the window)
  let runs = 0, errors = 0, firstErr = null;

  function add(i, res, err) {
    if (err) { errors++; firstErr = firstErr || { t: tSec[i], text: String(err.message || err).slice(0, 200) }; return; }
    runs++;
    const t = tSec[i];
    // 1. plots: value at the bar when it was the last closed bar vs final value at that bar
    for (const s of res.series || []) {
      const last = s.data.length ? s.data[s.data.length - 1] : null;
      const rv = last && last.t === t ? last.v : null, fm = fSeries.get(s.title), fv = fm ? fm.get(t) ?? null : null;
      const o = outFor('plot', s.title); o.checks++;
      if (rv === null && fv === null) continue;
      if (rv === null) note(o, 'appeared', t, `в реальном времени na, на истории ${fmt(fv)}`);
      else if (fv === null) note(o, 'vanished', t, `в реальном времени ${fmt(rv)}, на истории na`);
      else if (!same(rv, fv)) note(o, 'changed', t, `в реальном времени ${fmt(rv)}, на истории ${fmt(fv)}`);
    }
    // 2. background colour
    if ((res.bg && res.bg.length) || fBg.size) {
      const o = outFor('bg', 'bgcolor'); o.checks++;
      const rc = bgAt(res.bg, t), fc = fBg.get(t) ?? null;
      if (rc !== fc) note(o, rc ? (fc ? 'changed' : 'vanished') : 'appeared', t, `в реальном времени ${rc || 'нет'}, на истории ${fc || 'нет'}`);
    }
    // 3. shapes (plotshape/plotchar/plotarrow, label-style shapes)
    const rMarks = new Map();
    for (const m of res.markers || []) if (m.time >= tSec[start]) addMark(rMarks, m.time, mSig(m));
    for (const l of res.labels || []) if (l.fromShape && Math.round(l.t) >= tSec[start]) addMark(rMarks, Math.round(l.t), lSig(l));
    for (const [mt, set] of rMarks) for (const sig of set) { const k = mt + '|' + sig; if (!markFirst.has(k)) markFirst.set(k, i); }
    const nowR = rMarks.get(t) || new Set(), nowF = fMarks.get(t) || new Set();
    if (nowR.size || nowF.size) {
      for (const sig of nowR) if (!nowF.has(sig)) note(outFor('shape', shapeName(sig)), 'vanished', t, 'сигнал был на закрытии бара, на истории его нет');
    }
    // 4. alerts fired on this bar
    const rA = alertsOf(res).get(t) || new Set(), fA = fAlerts.get(t) || new Set();
    if (rA.size || fA.size) {
      const o = outFor('alert', 'alert / alertcondition'); o.checks++;
      for (const a of rA) if (!fA.has(a)) note(o, 'vanished', t, `алерт сработал в реальном времени, на истории его нет: ${a.split('|').slice(1).join(' ').slice(0, 80)}`);
      for (const a of fA) if (!rA.has(a)) note(o, 'appeared', t, `на истории алерт есть, в реальном времени не сработал: ${a.split('|').slice(1).join(' ').slice(0, 80)}`);
    }
    // 5. strategy fills on this bar
    if (fTr) {
      const tr = tradesOf(res) || [], rE = byTime(tr, 'entry_time', eSig).get(t) || new Set(), rX = byTime(tr, 'exit_time', xSig).get(t) || new Set();
      const fE = fEntries.get(t) || new Set(), fX = fExits.get(t) || new Set(), o = outFor('trades', 'сделки стратегии'); o.checks++;
      for (const e of rE) if (!fE.has(e)) note(o, 'vanished', t, `вход в реальном времени (${e}), на истории его нет`);
      for (const e of fE) if (!rE.has(e)) note(o, 'appeared', t, `вход на истории (${e}), в реальном времени его не было`);
      for (const x of rX) if (!fX.has(x)) note(o, 'vanished', t, `выход в реальном времени (${x}), на истории другой`);
      for (const x of fX) if (!rX.has(x)) note(o, 'appeared', t, `выход на истории (${x}), в реальном времени его не было`);
    }
    // 6. drawing objects anchored inside the checked window (or created inside it)
    const ck = new Set();
    for (const [key, type] of objKinds) for (const ob of rawObjs(res, key)) {
      const v = objView(type, ob); if (v.a === null) continue;
      if (v.a === i) ck.add(v.kind);
      if (!objFirst.has(v.key)) objFirst.set(v.key, i);
      if (i === start && v.a < start) preexist.add(v.key);
      if (preexist.has(v.key)) continue; // existed before the window — creation time unknown
      const r = objSeen.get(v.key);
      if (!r) objSeen.set(v.key, { type, a: v.a, kind: v.kind, first: i, last: i, x2: v.x2, y2: v.y2 });
      else { r.last = i; r.x2 = v.x2; r.y2 = v.y2; }
    }
    curKinds.set(i, ck);
  }

  function finish(meta = {}) {
    // markers: final shapes in the window — when did each first appear?
    for (const [mt, set] of fMarks) {
      if (mt < tSec[start]) continue;
      const ai = idxOfSec(mt);
      for (const sig of set) {
        const o = outFor('shape', shapeName(sig)); o.checks++;
        const f = markFirst.get(mt + '|' + sig);
        if (f === undefined) { note(o, 'appeared', mt, 'на истории есть, ни на одном закрытии бара не появлялся'); continue; }
        if (f > ai) { o.delays.push(f - ai); note(o, 'delayed', mt, `появился на ${f - ai} бар(а) позже, чем нарисован`); }
      }
    }
    // objects: drawn back in time, changed afterwards, or deleted later
    const name = { label: 'метки', line: 'линии', box: 'боксы' };
    const fin = new Map(), finByAnchor = new Set();
    for (const [key, type] of objKinds) for (const ob of rawObjs(full, key)) { const v = objView(type, ob); if (v.a === null) continue; fin.set(v.key, v); finByAnchor.add(`${type}|${v.a}|${v.kind}`); }
    const counted = new Set(), gone = [], kept = [];
    for (const [k, r] of objSeen) {
      if (!(r.a >= start || r.first > start)) continue;
      if (fin.has(k)) kept.push([k, r]);
      // not on the final chart with this geometry: an object following the current bar (moved on next bar) is fine
      else if (!(r.first === r.last && r.a === r.first && curKinds.get(r.first + 1) && curKinds.get(r.first + 1).has(r.kind))) gone.push([k, r]);
    }
    const changedGrp = new Set();
    for (const [, r] of gone) {
      const grp = `${r.type}|${r.a}|${r.kind}`; if (counted.has(grp)) continue; counted.add(grp);
      const o = outFor(r.type, name[r.type]), t = tSec[Math.max(0, Math.min(n - 1, r.a))]; o.checks++;
      if (finByAnchor.has(grp)) { changedGrp.add(grp); note(o, 'changed', t, r.type === 'box' ? 'границы бокса потом изменились: на истории он нарисован с итоговыми границами, а на закрытии этого бара они были другими' : 'объект на этом баре потом изменился (цена или текст)'); }
      else note(o, 'deleted', t, 'объект был на закрытии бара, позже удалён — на истории его не видно');
    }
    for (const [, r] of kept) {
      const grp = `${r.type}|${r.a}|${r.kind}`; if (changedGrp.has(grp) || counted.has(grp + '|ok')) continue; counted.add(grp + '|ok');
      const o = outFor(r.type, name[r.type]), t = tSec[Math.max(0, Math.min(n - 1, r.a))]; o.checks++;
      if (r.first > r.a) { o.delays.push(r.first - r.a); note(o, 'delayed', t, `нарисован на ${r.first - r.a} бар(а) позже своей точки`); }
    }
    for (const [k, r] of kept) { const f = fin.get(k); if (r.type === 'line' && f && f.x2 === r.x2 && !same(f.y2, r.y2)) note(outFor('line', name.line), 'changed', tSec[Math.max(0, Math.min(n - 1, r.a))], `конец линии сдвинулся: ${fmt(r.y2)} → ${fmt(f.y2)}`); }
    // per output status
    const list = [...outs.values()].filter(o => o.checks > 0 || o.diff > 0).map(o => {
      const rep = (o.kinds.changed || 0) + (o.kinds.vanished || 0) + (o.kind === 'alert' || o.kind === 'trades' ? (o.kinds.appeared || 0) : 0);
      const delay = (o.kinds.delayed || 0) + (o.kind !== 'alert' && o.kind !== 'trades' ? (o.kinds.appeared || 0) : 0);
      const ds = o.delays.slice().sort((x, y) => x - y);
      const hide = o.kinds.deleted || 0;
      return { kind: o.kind, name: o.name, checks: o.checks, diff: o.diff, kinds: o.kinds, status: rep ? 'repaint' : hide ? 'hides' : delay ? 'delay' : 'ok',
        delay: ds.length ? { median: ds[ds.length >> 1], max: ds[ds.length - 1], n: ds.length } : null, examples: o.ex };
    }).sort((x, y) => ({ repaint: 0, hides: 1, delay: 2, ok: 3 }[x.status] - { repaint: 0, hides: 1, delay: 2, ok: 3 }[y.status]));
    const rp = list.filter(o => o.status === 'repaint'), hd = list.filter(o => o.status === 'hides'), dl = list.filter(o => o.status === 'delay' || (o.delay && o.status === 'hides'));
    const dmax = Math.max(0, ...dl.filter(o => o.delay).map(o => o.delay.max));
    const delayTxt = dl.length ? ` ${dl.map(o => o.name).slice(0, 3).join(', ')} появляются позже бара, на котором нарисованы${dmax ? ` (задержка до ${dmax} бар.)` : ''} — входить можно только в момент появления.` : '';
    const verdict = errors && !runs ? { code: 'error', title: 'НЕ ПРОВЕРЕНО', text: `Скрипт не запускается на коротком куске истории: ${firstErr ? firstErr.text : ''}` }
      : rp.length ? { code: 'repaints', title: 'ПЕРЕРИСОВЫВАЕТ', text: `${rp.map(o => o.name).slice(0, 4).join(', ')}: на истории значения не те, что были видны на закрытии бара. Сигналам на истории верить нельзя.` }
      : hd.length ? { code: 'hides', title: 'УДАЛЯЕТ ОБЪЕКТЫ НА ИСТОРИИ', text: `${hd.map(o => o.name).slice(0, 3).join(', ')}: часть того, что было видно в моменте, позже удаляется. На истории остаются только «выжившие» зоны и метки — визуально индикатор выглядит лучше, чем был в реальном времени.${delayTxt}` }
      // only drawings (label/line/box) appear late, while the strategy's trades were checked and are clean → that is markup (a zone drawn once the
      // setup confirms, a trade box once the trade closes), not a signal shown before it existed
      : dl.length && dl.every(o => MARKUP.has(o.kind)) && list.some(o => o.kind === 'trades' && o.status === 'ok' && o.checks > 0) && list.filter(o => !MARKUP.has(o.kind)).every(o => o.status === 'ok')
        ? { code: 'markup', title: 'СДЕЛКИ ЧЕСТНЫЕ, РАЗМЕТКА ЗАДНИМ ЧИСЛОМ', text: `Сделки стратегии совпадают с тем, что было видно на закрытии каждого бара. ${dl.map(o => o.name).slice(0, 3).join(', ')} появляются позже своей точки${dmax ? ` (до ${dmax} бар.)` : ''} — это разметка (зона рисуется после подтверждения, итог сделки — после её закрытия), а не сигнал. Результаты бэктеста этим не искажены.` }
      : dl.length ? { code: 'delayed', title: 'РИСУЕТ ЗАДНИМ ЧИСЛОМ', text: `${dl.map(o => o.name).slice(0, 4).join(', ')}: появляются позже бара, на котором нарисованы${dl.some(o => o.delay) ? ` (задержка до ${Math.max(...dl.filter(o => o.delay).map(o => o.delay.max))} бар.)` : ''}. Входить можно только в момент появления, а не там, где метка стоит на истории.` }
      : { code: 'clean', title: 'НЕ ПЕРЕРИСОВЫВАЕТ', text: 'На всех проверенных барах то, что видно на истории, совпадает с тем, что было видно на закрытии каждого бара.' };
    return { verdict, outputs: list, runs, errors, firstError: firstErr, window: { from: tSec[start], to: tSec[n - 1], bars: n - start, history: n }, ...meta };
  }

  return { add, finish };
}

// compact text for Panda
export function summarizeRepaint(r) {
  const L = [`REPAINT CHECK "${r.title || 'Script'}" ${r.symbol || ''} ${r.interval || ''}: ${r.verdict.title} — ${r.verdict.text}`];
  L.push(`checked ${r.window.bars} closed bars (history ${r.window.history}); prefix runs ${r.runs}${r.errors ? `, failed ${r.errors}` : ''}. Intrabar (tick) changes inside a forming bar are NOT checked.`);
  for (const o of r.outputs) {
    if (o.status === 'ok') { L.push(`ok: ${o.kind} "${o.name}" (${o.checks} checks)`); continue; }
    L.push(`${o.status.toUpperCase()}: ${o.kind} "${o.name}" ${o.diff}/${o.checks} differ ${JSON.stringify(o.kinds)}${o.delay ? `, delay median ${o.delay.median} max ${o.delay.max} bars` : ''}`);
    for (const e of o.examples.slice(0, 3)) L.push(`   ${new Date(e.t * 1000).toISOString().slice(0, 16)} ${e.text}`);
  }
  if (r.warmup) {
    L.push(`WARM-UP (chart ${r.warmup.shortBars} bars vs ${r.warmup.longBars} bars, last ${r.warmup.bars} bars): ${r.warmup.ok ? 'same values' : 'DIFFERENT'}`);
    for (const o of r.warmup.outputs.filter(x => x.diff)) L.push(`   ${o.kind} "${o.name}" ${o.diff}/${o.checks} differ${o.worst ? `, max rel diff ${o.worst.toExponential(1)}` : ''}${o.example ? ` (e.g. ${new Date(o.example.t * 1000).toISOString().slice(0, 16)}: chart ${fmt(o.example.short)}, long ${fmt(o.example.long)})` : ''}`);
  }
  if (r.lint && r.lint.length) { L.push('code hints:'); for (const h of r.lint) L.push(`   line ${h.line} [${h.sev}] ${h.text}`); }
  L.push('Tell the user the verdict in plain words; if it repaints or draws back in time, explain the cause in the code and offer a fix (e.g. request.security(..., expr[1], lookahead=barmerge.lookahead_on), signals on confirmed bars, markers at the confirmation bar).');
  return L.join('\n');
}

// ───────── warm-up check (idea of freqtrade's recursive-analysis) ─────────
// The chart runs a script on ~1500 bars, the checks on up to 50 000. Values that depend on how much history was loaded
// (long EMA/RMA seeds, ta.cum, var counters, path-dependent strategy positions) differ between the two on the same bars.
// `short` = run on the chart's history, `long` = run on a longer history that ends at the same bar; both compared on `times`.
export function compareWarmup({ short, long, times, shortBars, longBars }) {
  const win = new Set(times), outs = [];
  const medAbs = arr => { const a = arr.filter(isNum).map(Math.abs).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  const lSeries = new Map(); for (const s of long.series || []) lSeries.set(s.title, new Map(s.data.map(d => [d.t, d.v])));
  for (const s of short.series || []) {
    const lm = lSeries.get(s.title); if (!lm) continue;
    const pts = s.data.filter(d => win.has(d.t));
    const scale = Math.max(1e-12, medAbs(pts.map(d => d.v)), medAbs(pts.map(d => lm.get(d.t))));
    let diff = 0, checks = 0, worst = 0, ex = null;
    for (const d of pts) {
      const a = d.v, b = lm.get(d.t) ?? null;
      if (a === null && b === null) continue;
      checks++;
      const bad = a === null || b === null || Math.abs(a - b) > 1e-6 * Math.max(Math.abs(b), scale);
      if (!bad) continue;
      diff++; const rel = a === null || b === null ? Infinity : Math.abs(a - b) / Math.max(Math.abs(b), scale);
      if (rel > worst) { worst = rel; ex = { t: d.t, short: a, long: b }; }
    }
    if (checks) outs.push({ kind: 'plot', name: s.title, checks, diff, worst: Number.isFinite(worst) ? worst : null, example: ex });
  }
  const sigSet = res => { const m = new Set(); for (const x of res.markers || []) if (win.has(x.time)) m.add(`${x.time}|${x.position}|${x.shape}|${x.text || ''}`); for (const l of res.labels || []) if (l.fromShape && win.has(Math.round(l.t))) m.add(`${Math.round(l.t)}|lbl|${l.style}|${l.text || ''}`); return m; };
  const sS = sigSet(short), sL = sigSet(long);
  if (sS.size || sL.size) { const only = [...sS].filter(x => !sL.has(x)).length + [...sL].filter(x => !sS.has(x)).length; outs.push({ kind: 'shape', name: 'сигналы (plotshape / метки)', checks: new Set([...sS, ...sL]).size, diff: only, example: null }); }
  const trSet = res => { const S = res.strategy; if (!S) return null; const m = new Set(); for (const t of [...(S.closedtrades || []), ...(S.opentrades || [])]) if (win.has(t.entry_time)) m.add(`${t.entry_time}|${t.size > 0 ? 'L' : 'S'}`); return m; };
  const tS = trSet(short), tL = trSet(long);
  if (tS && tL) { const only = [...tS].filter(x => !tL.has(x)).length + [...tL].filter(x => !tS.has(x)).length; outs.push({ kind: 'trades', name: 'входы стратегии', checks: new Set([...tS, ...tL]).size, diff: only, example: null }); }
  const bad = outs.filter(o => o.diff > 0);
  return { shortBars, longBars, bars: times.length, outputs: outs, ok: !bad.length,
    text: bad.length ? `На графике (${shortBars} баров) и на длинной истории (${longBars}) расходятся: ${bad.map(o => `${o.name} — ${o.diff} из ${o.checks}`).slice(0, 4).join('; ')}. Индикатор не «разогревается» на истории графика: длинные EMA/RMA, ta.cum, счётчики var или открытая позиция стратегии зависят от того, сколько баров загружено. Сигналы на графике и в проверке стратегии могут отличаться — увеличьте число баров графика или сократите период.`
      : `Значения на графике (${shortBars} баров) и на длинной истории (${longBars}) совпадают на последних ${times.length} барах.` };
}
