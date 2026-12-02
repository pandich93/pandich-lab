// Independent reference implementations (TradingView definitions) used to check what the Pine runtime computes.
// Arrays are oldest → newest; NaN = na.
export const NA = NaN;
const isN = x => Number.isFinite(x);

export function sma(src, n) {
  const out = src.map(() => NA); let s = 0, cnt = 0;
  for (let i = 0; i < src.length; i++) {
    s += src[i]; cnt++;
    if (cnt > n) { s -= src[i - n]; cnt--; }
    if (cnt === n) out[i] = s / n;
  }
  return out;
}
// TradingView ema/rma: seeded with the SMA of the first n values
function expMA(src, n, alpha) {
  const out = src.map(() => NA); let prev = NA, s = 0;
  for (let i = 0; i < src.length; i++) {
    if (i < n - 1) { s += src[i]; continue; }
    if (i === n - 1) { s += src[i]; prev = s / n; out[i] = prev; continue; }
    prev = alpha * src[i] + (1 - alpha) * prev; out[i] = prev;
  }
  return out;
}
export const ema = (src, n) => expMA(src, n, 2 / (n + 1));
export const rma = (src, n) => expMA(src, n, 1 / n);
export function wma(src, n) {
  const out = src.map(() => NA), den = n * (n + 1) / 2;
  for (let i = n - 1; i < src.length; i++) { let s = 0; for (let k = 0; k < n; k++) s += src[i - k] * (n - k); out[i] = s / den; }
  return out;
}
export function change(src, n = 1) { return src.map((v, i) => i >= n ? v - src[i - n] : NA); }
export function rsi(src, n) {
  const ch = change(src), up = ch.map(x => isN(x) ? Math.max(x, 0) : NA), dn = ch.map(x => isN(x) ? Math.max(-x, 0) : NA);
  const u = rma(up.slice(1), n), d = rma(dn.slice(1), n);
  return [NA, ...u.map((x, i) => !isN(x) ? NA : d[i] === 0 ? 100 : x === 0 ? 0 : 100 - 100 / (1 + x / d[i]))];
}
export function tr(b) { return b.map((x, i) => i === 0 ? x.high - x.low : Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close))); }
export const atr = (b, n) => rma(tr(b), n);
export function stdev(src, n) { // biased (population), like ta.stdev
  const m = sma(src, n);
  return src.map((_, i) => { if (!isN(m[i])) return NA; let s = 0; for (let k = 0; k < n; k++) s += (src[i - k] - m[i]) ** 2; return Math.sqrt(s / n); });
}
export function highest(src, n) { return src.map((_, i) => i < n - 1 ? NA : Math.max(...src.slice(i - n + 1, i + 1))); }
export function lowest(src, n) { return src.map((_, i) => i < n - 1 ? NA : Math.min(...src.slice(i - n + 1, i + 1))); }
export function cci(src, n) {
  const m = sma(src, n);
  return src.map((v, i) => { if (!isN(m[i])) return NA; let d = 0; for (let k = 0; k < n; k++) d += Math.abs(src[i - k] - m[i]); d /= n; return d === 0 ? 0 : (v - m[i]) / (0.015 * d); });
}
export function stochK(b, n) { const h = highest(b.map(x => x.high), n), l = lowest(b.map(x => x.low), n); return b.map((x, i) => isN(h[i]) ? 100 * (x.close - l[i]) / (h[i] - l[i]) : NA); }
export function crossCount(a, b) { let c = 0; for (let i = 1; i < a.length; i++) if (isN(a[i]) && isN(b[i]) && isN(a[i - 1]) && isN(b[i - 1]) && a[i] > b[i] && a[i - 1] <= b[i - 1]) c++; return c; }
export function vwapDaily(b) { // anchored to the UTC day (crypto session)
  let day = null, pv = 0, v = 0;
  return b.map(x => { const d = Math.floor(x.time / 86400); if (d !== day) { day = d; pv = 0; v = 0; } const s = (x.high + x.low + x.close) / 3; pv += s * x.volume; v += x.volume; return v ? pv / v : NA; });
}
export function pivotHighCount(src, l, r) { let c = 0; for (let i = l; i < src.length - r; i++) { let ok = true; for (let k = 1; k <= l && ok; k++) if (src[i - k] >= src[i]) ok = false; for (let k = 1; k <= r && ok; k++) if (src[i + k] > src[i]) ok = false; if (ok) c++; } return c; }
export function obv(b) { let s = 0; return b.map((x, i) => { if (i > 0) s += x.close > b[i - 1].close ? x.volume : x.close < b[i - 1].close ? -x.volume : 0; return s; }); }
