// Pandich Lab — one chart on the PC and the phone: drawings, indicators and the watchlist live on the server, every open page keeps a copy.
// A page sends only what changed (by item id), so edits made on two devices at once are merged instead of overwritten.
// The server imports this file too (shared.mjs): both sides apply changes with the same function.
(() => {
'use strict';
/** items with { set: [item], del: [id], order: [id] } applied; an unknown item goes to the end */
function apply(items, { set = [], del = [], order } = {}) {
  const m = new Map(items.map(x => [x.id, x]));
  for (const x of set) m.set(x.id, x);
  for (const id of del) m.delete(id);
  if (!order) return [...m.values()];
  const pos = new Map(order.map((id, i) => [id, i]));
  return [...m.values()].map((x, i) => [pos.has(x.id) ? pos.get(x.id) : order.length + i, x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
const canon = v => JSON.stringify(sorted(v));

/** pull/push = the server's /api/shared; read/write = this page's copy of a key; busy = the user is dragging something right now */
function create({ pull, push, keys, read, write, busy = () => false, joined = true, mine = [] }) {
  const base = new Map(), revs = new Map(), timers = new Map(), sending = new Set(); // base: key → the server's items as last seen here
  let seen = 0, first = true;
  function diff(from, now) {
    const a = new Map(from.map(x => [x.id, canon(x)])), ids = new Set(now.map(x => x.id));
    const set = now.filter(x => a.get(x.id) !== canon(x)), del = from.filter(x => !ids.has(x.id)).map(x => x.id);
    const kept = from.filter(x => ids.has(x.id)).map(x => x.id).join('\n'), order = kept !== now.filter(x => a.has(x.id)).map(x => x.id).join('\n') ? now.map(x => x.id) : undefined;
    return set.length || del.length || order ? { set, del, order } : null;
  }
  const later = (key, ms, fn) => { clearTimeout(timers.get(key)); timers.set(key, setTimeout(fn, ms)); };
  const touch = key => later(key, 250, () => flush(key));
  async function flush(key, last) {
    if (first || !base.has(key) || sending.has(key)) return first || last ? undefined : later(key, 400, () => flush(key));
    const ops = diff(base.get(key), read(key)); if (!ops) return;
    sending.add(key);
    try { const j = await push({ key, ...ops }, last); base.set(key, apply(base.get(key), ops)); sending.delete(key); receive(key, j.items, j.rev); }
    catch (e) { sending.delete(key); if (!last && !e.refused) later(key, 3000, () => flush(key)); }
  }
  function receive(key, items, rev) {
    if (rev <= (revs.get(key) || 0) && base.has(key)) return;
    if (busy(key) || sending.has(key)) return later('in ' + key, 250, () => receive(key, items, rev));
    const local = read(key); let ops = null;
    if (base.has(key)) ops = diff(base.get(key), local);
    else if (mine.includes(key)) ops = diff(items, local); // a saved layout was just loaded here: this page is right
    else if (!joined) { const names = new Set(items.map(x => x.name).filter(Boolean)), ids = new Set(items.map(x => x.id)), set = local.filter(x => !ids.has(x.id) && !names.has(x.name)); if (set.length) ops = { set }; } // this page's own things from before the sync
    revs.set(key, rev); base.set(key, items); seen = Math.max(seen, rev);
    const next = ops ? apply(items, ops) : items;
    if (canon(next) !== canon(local)) write(key, next);
    if (ops) touch(key);
  }
  async function sync() { // on start and after every reconnect
    const j = await pull(first ? 0 : seen);
    if (j.rev < seen) { seen = 0; revs.clear(); } // the server started with new data
    for (const [key, x] of Object.entries(j.keys)) receive(key, x.items, x.rev);
    seen = Math.max(seen, j.rev); first = false;
    for (const key of keys()) if (!base.has(key) && !j.keys[key]) { base.set(key, []); touch(key); }
  }
  addEventListener('pagehide', () => { for (const key of base.keys()) flush(key, true); });
  return { touch: key => { if (!first && !base.has(key)) base.set(key, []); touch(key); }, receive, sync };
}
globalThis.QLSync = { apply, create, DRAW: /^ql\.draw\.(?!magnet$|lastInGroup$|def\.|tpl\.)(.+)$/ };
})();
