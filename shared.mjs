// The chart that the PC and the phone share: drawings by symbol, indicators, the watchlist. Pages send changes, everyone else hears about them.
import fs from 'node:fs';
import './public/sync.js';

const LIMIT = { draw: 500, scripts: 60, watchlist: 300 }, MAX_KEYS = 400;
const kindOf = key => (key === 'scripts' || key === 'watchlist' ? key : /^draw\|[^\s"'<>&|]{1,40}$/.test(key) ? 'draw' : null);
const short = (s, n) => typeof s === 'string' && s.length <= n, plain = o => o === undefined || (!!o && typeof o === 'object' && !Array.isArray(o));
const color = c => c === undefined || c === null || /^[#\w(),.%\s]{0,60}$/.test(String(c));
const OK = {
  draw: x => /^\w{1,24}$/.test(x.type) && Array.isArray(x.pts) && x.pts.length > 0 && x.pts.length <= 5000 && x.pts.every(p => p && Number.isFinite(p.t) && Number.isFinite(p.p)) && plain(x.style) && color(x.style && x.style.color),
  scripts: x => short(x.name, 300) && short(x.code, 400000) && plain(x.inputs) && plain(x.style),
  watchlist: () => true,
};
const idOk = (kind, id) => typeof id === 'string' && (kind === 'watchlist' ? /^[^\s"'<>&]{1,40}$/ : /^[\w-]{1,60}$/).test(id);

/** send(message) → every open page */
export function createShared({ file, send }) {
  const st = { rev: 0, keys: new Map() };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); st.rev = j.rev || 0; st.keys = new Map(Object.entries(j.keys || {})); } catch { /* first run */ }
  const save = () => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ rev: st.rev, keys: Object.fromEntries(st.keys) }), 'utf8'); fs.renameSync(tmp, file); };
  const items = key => (st.keys.get(key) || { items: [] }).items;
  function change({ key, set = [], del = [], order }) {
    const kind = kindOf(String(key)); if (!kind) throw new Error('unknown key');
    if (!Array.isArray(set) || !Array.isArray(del) || (order !== undefined && !Array.isArray(order))) throw new Error('bad change');
    for (const x of set) if (!x || !idOk(kind, x.id) || !OK[kind](x)) throw new Error('bad item');
    if (!st.keys.has(key) && st.keys.size >= MAX_KEYS) throw new Error('too many symbols with drawings');
    const next = globalThis.QLSync.apply(items(key), { set, del, order });
    if (next.length > LIMIT[kind]) throw new Error('too many items');
    st.keys.set(key, { rev: ++st.rev, items: next }); save();
    send({ shared: key, rev: st.rev, items: next });
    return { rev: st.rev, items: next };
  }
  return {
    change, items,
    since(rev) { const from = rev > st.rev ? 0 : rev; return { rev: st.rev, keys: Object.fromEntries([...st.keys].filter(([, v]) => v.rev > from)) }; },
  };
}
