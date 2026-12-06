// Pandich Lab — automatic strategy search: pure logic (no I/O), unit-tested in tests/search/run.mjs.
// The history is split once: the first DEV_SHARE is where Panda develops and sees full numbers; the rest is held out and
// opened only for candidates that pass every criterion on the development part, at most HOLD_MAX times per search —
// each opening is recorded, and Panda learns only pass / fail from it.
import { tradeCost, metrics } from './validate.mjs';

export const DEV_SHARE = 0.7, HOLD_MAX = 5, PER_TURN = 3;

// criteria catalog: what the user can require; `dir` = how the value must compare with the threshold
export const CRITERIA = {
  pf: { label: 'Профит-фактор', dir: 'min', def: 1.3, step: 0.05, hint: 'прибыль сделок / убыток сделок, после издержек', fmt: v => v.toFixed(2), short: 'PF' },
  ddPct: { label: 'Макс. просадка, % капитала', dir: 'max', def: 25, step: 1, hint: 'худшее падение equity от пика', fmt: v => v.toFixed(1) + '%', short: 'DD' },
  trades: { label: 'Сделок (минимум)', dir: 'min', def: 100, step: 10, hint: 'меньше — результат не отличить от случайности', fmt: v => String(Math.round(v)), short: 'сделок' },
  sharpe: { label: 'Sharpe (годовой)', dir: 'min', def: 0.8, step: 0.1, hint: 'доходность на единицу риска, по дням', fmt: v => v.toFixed(2), short: 'Sharpe' },
  win: { label: 'Доля прибыльных, %', dir: 'min', def: null, step: 1, hint: 'не цель сама по себе: при большом RR может быть низкой', fmt: v => v.toFixed(0) + '%', short: 'win' },
  net: { label: 'Чистая прибыль > 0', dir: 'min', def: 0, step: 1, hint: 'после спреда, комиссии и проскальзывания', fmt: v => v.toFixed(2), short: 'net' },
};
export function normCriteria(c = {}) {
  const out = {};
  for (const [k, d] of Object.entries(CRITERIA)) {
    const v = c[k] === undefined ? d.def : c[k];
    if (v === null || v === '' || v === false) continue;
    const n = Number(v); if (Number.isFinite(n)) out[k] = n;
  }
  if (!('trades' in out)) out.trades = 30; // below this nothing is measurable
  return out;
}
// the held-out part is shorter: the trade count scales with its share
export function holdCriteria(c, devShare = DEV_SHARE) {
  const h = { ...c };
  if (Number.isFinite(h.trades)) h.trades = Math.max(10, Math.ceil(h.trades * (1 - devShare) / devShare));
  return h;
}

export function splitBars(bars, devShare = DEV_SHARE) {
  const cut = Math.max(50, Math.min(bars.length - 50, Math.floor(bars.length * devShare)));
  const sec = b => Math.floor(b.openTime / 1000);
  return { cut, devFrom: sec(bars[0]), devTo: sec(bars[cut]), holdFrom: sec(bars[cut]), holdTo: Math.floor(bars[bars.length - 1].closeTime / 1000) + 1, total: bars.length };
}

// closed trades → net after costs → metrics on a window; the metric value used for every criterion
export function evaluate(rawTrades, { from, to, costs, days, ann, capital, k = 1, entryFrom = null }) {
  const trades = rawTrades.filter(t => t.xt && (entryFrom === null || t.et >= entryFrom)).map(t => ({ ...t, net: (t.profit ?? 0) - tradeCost(t, costs, k) }));
  const m = metrics(trades, from, to, { days, ann, capital });
  const val = { pf: m.pf, ddPct: m.ddPct, trades: m.n, sharpe: m.sharpe, win: m.win * 100, net: m.net };
  const eq = []; let e = 0; for (const t of trades) if (t.xt >= from && t.xt < to) { e += t.net; eq.push([t.xt, +e.toFixed(4)]); }
  return { m, val, eq };
}
export function gates(val, crit) {
  const out = [];
  for (const [k, need] of Object.entries(crit)) {
    const d = CRITERIA[k]; if (!d) continue;
    const v = val[k], ok = Number.isFinite(v) ? (d.dir === 'min' ? (k === 'net' ? v > need : v >= need) : v <= need) : (k === 'pf' && v === Infinity);
    out.push({ k, ok, v: Number.isFinite(v) ? v : (v === Infinity ? Infinity : null), need, text: `${d.short} ${Number.isFinite(v) ? d.fmt(v) : v === Infinity ? '∞' : '—'} (${k === 'net' ? '> ' + d.fmt(need) : (d.dir === 'min' ? '≥ ' : '≤ ') + d.fmt(need)})` });
  }
  // order: the trade count first (nothing else means anything without it), then as the user listed them
  return out.sort((a, b) => (a.k === 'trades' ? -1 : b.k === 'trades' ? 1 : 0));
}
// 0–100: how close an attempt came (each criterion capped at 1; a miss gives partial credit) — ranks near misses for Panda
export function closeness(gs) {
  if (!gs.length) return 0;
  const part = g => {
    if (g.ok) return 1; if (g.v === null) return 0;
    const d = CRITERIA[g.k];
    if (g.k === 'net') return g.v > 0 ? 1 : 0;
    if (d.dir === 'min') return g.need > 0 ? Math.max(0, Math.min(1, g.v / g.need)) : 0;
    return g.v > 0 ? Math.max(0, Math.min(1, g.need / g.v)) : 1;
  };
  return Math.round(gs.reduce((s, g) => s + part(g), 0) / gs.length * 100);
}
export const firstFail = gs => gs.find(g => !g.ok) || null;

// what Panda gets at the start of every turn: the task, the score so far, and why recent attempts failed — never held-out numbers
export function brief(S, { now = Date.now() } = {}) {
  const L = [], left = Math.max(0, S.limits.minutes * 60000 - (S.elapsedMs || 0) - (S.state === 'running' && S.runStart ? now - S.runStart : 0));
  const A = S.attempts;
  L.push(`[Auto-search ${S.id}] Task: ${S.task}`);
  L.push(`Market: ${S.symbol} ${S.interval}. Direction: ${S.direction}. ${S.style ? 'Style: ' + S.style + '.' : ''}`);
  L.push(`Development data: ${S.bars.devBars} bars (${iso(S.bars.devFrom)} … ${iso(S.bars.devTo)}). The last ${Math.round((1 - S.devShare) * 100)}% of history is HELD OUT: you never see it; a candidate that passes every criterion is checked there by the app (pass / fail only).`);
  L.push(`Criteria on development data (after spread, slippage, commission): ${Object.entries(S.criteria).map(([k, v]) => `${CRITERIA[k].short} ${CRITERIA[k].dir === 'min' ? '≥' : '≤'} ${CRITERIA[k].fmt(v)}`).join(', ')}.`);
  L.push(`Budget: attempt ${A.length + 1} of ${S.limits.attempts}, ~${Math.round(left / 60000)} min left. Submit up to ${PER_TURN} attempts this turn: node ql.mjs attempt work/<name>.pine "<one-line logic>".`);
  L.push(`Held-out openings used: ${S.holdLooks}/${HOLD_MAX}.`);
  if (A.length) {
    const fam = {}; for (const a of A) fam[a.family || '?'] = (fam[a.family || '?'] || 0) + 1;
    L.push(`Logic families tried (attempts): ${Object.entries(fam).map(([k, v]) => `${k} ×${v}`).join(', ')}.`);
    const best = [...A].filter(a => a.dev).sort((a, b) => b.score - a.score).slice(0, 5);
    L.push('Closest so far (development data):');
    for (const a of best) L.push(`  #${a.n} ${a.title} — ${a.logic} | ${a.gates.map(g => (g.ok ? '✓ ' : '✗ ') + g.text).join('; ')} | score ${a.score}${a.stage === 'hold-fail' ? ' | HELD-OUT: FAILED' : a.stage === 'hold-pass' || a.stage === 'validated' ? ' | HELD-OUT: PASSED' : a.stage === 'repaint' ? ' | REPAINTS — rejected' : ''}`);
    L.push('Last attempts:');
    for (const a of A.slice(-8)) L.push(`  #${a.n} ${a.title}: ${a.error ? 'ERROR ' + a.error : a.fail ? 'failed ' + a.fail : stageText(a.stage)}`);
  }
  L.push('Change the LOGIC when a family keeps failing on the same criterion; a parameter tweak of a failed idea is still an attempt and still counts in the multiple-testing correction.');
  return L.join('\n');
}
const iso = s => new Date(s * 1000).toISOString().slice(0, 10);
export function stageText(st) {
  return ({ 'dev-fail': 'failed on development data', 'dev-pass': 'passed development criteria — queued for the held-out check', repaint: 'repaints — rejected', 'hold-fail': 'held-out check FAILED', 'hold-pass': 'held-out check passed — full validation running', 'hold-spent': 'passed development criteria, but the held-out data is used up', validated: 'held out + full validation done', error: 'error' })[st] || st;
}
// a short logic family name for diversity stats: first word(s) of the title before a digit/colon
export function familyOf(title, logic) {
  const s = String(title || logic || '').replace(/^A?\d+\s*[·:.-]?\s*/i, '').toLowerCase();
  return (s.match(/[a-zа-яё]+(?:[ -][a-zа-яё]+)?/i) || ['?'])[0].slice(0, 24);
}
