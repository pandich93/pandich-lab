// Long intraday history for forex / metals / indices from the free public quote archive (Dukascopy datafeed, BID candles).
// Broker MT5 servers often keep only weeks of M1–M15; the archive has years. Files are cached on disk forever (past days never change).
import fs from 'node:fs';
import path from 'node:path';
import { lzmaDecompress } from './lzma.mjs';

const BASE = 'https://datafeed.dukascopy.com/datafeed/';
const CCY = ['EUR', 'USD', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF'];
const INDEX = [
  [['NAS100', 'USTEC', 'US100', 'NDX', 'NASDAQ', 'USTECH', 'NAS'], 'USATECHIDXUSD'],
  [['US500', 'SPX500', 'SP500', 'SPX', 'USA500'], 'USA500IDXUSD'],
  [['US30', 'DJ30', 'DJI', 'WS30', 'DOW', 'USA30'], 'USA30IDXUSD'],
  [['GER40', 'DE40', 'DAX', 'GER30', 'DE30'], 'DEUIDXEUR'],
  [['UK100', 'FTSE', 'FTSE100'], 'GBRIDXGBP'],
  [['JP225', 'JPN225', 'NIKKEI', 'N225'], 'JPNIDXJPY'],
  [['USOIL', 'WTI', 'XTIUSD'], 'LIGHTCMDUSD'],
  [['UKOIL', 'BRENT', 'XBRUSD'], 'BRENTCMDUSD'],
];
const near = (n, a) => n === a || (n.startsWith(a) && n.length - a.length <= 4);

// broker symbol (XAUUSDm, EURUSD.raw, USTEC…) → archive instrument + default price scale
export function archiveInstrument(symbol) {
  const n = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!n) return null;
  if (near(n, 'XAUUSD') || near(n, 'GOLD')) return { inst: 'XAUUSD', scale: 1e3 };
  if (near(n, 'XAGUSD') || near(n, 'SILVER')) return { inst: 'XAGUSD', scale: 1e3 };
  for (const [al, inst] of INDEX) if (al.some(a => near(n, a))) return { inst, scale: 1e3 };
  const m = n.match(/^([A-Z]{3})([A-Z]{3})/);
  if (m && CCY.includes(m[1]) && CCY.includes(m[2]) && m[1] !== m[2] && n.length - 6 <= 4) return { inst: m[1] + m[2], scale: m[2] === 'JPY' ? 1e3 : 1e5 };
  return null;
}

// ── polite downloader: one request at a time, backoff on 429/503 (the archive throttles bursts) ──
let lastReq = 0;
// the archive refuses bursts (HTTP 429, then dropped connections): ~1 request/s, slower for the rest of the run once it complains
let GAP = 1000;
const GAP_MAX = 4000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchFile(url) {
  for (let a = 0; a < 6; a++) {
    const wait = lastReq + GAP - Date.now(); if (wait > 0) await sleep(wait);
    lastReq = Date.now();
    let r;
    try { r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (pandich-lab; quote archive reader)' }, signal: AbortSignal.timeout(30000) }); }
    catch (e) { GAP = Math.min(GAP_MAX, GAP * 1.5); if (a >= 5) throw new Error(`архив котировок недоступен: ${e.message}`); await sleep(3000 * (a + 1)); continue; }
    if (r.status === 200) { if (GAP > 1000) GAP = Math.max(1000, GAP * 0.95); return Buffer.from(await r.arrayBuffer()); }
    if (r.status === 404) return null;
    if (r.status === 429 || r.status === 503) { GAP = Math.min(GAP_MAX, GAP * 2); const ra = Number(r.headers.get('retry-after')); await sleep(Math.min(60000, ra > 0 ? ra * 1000 : 5000 * 2 ** a)); continue; }
    throw new Error(`архив котировок: HTTP ${r.status}`);
  }
  throw new Error('архив котировок отвечает «слишком много запросов» — уже загруженное сохранено, следующая попытка продолжит с этого места');
}
// decoded records of one archive file (cached); null = no file (holiday / not published yet)
async function records(cacheDir, inst, rel) {
  const f = path.join(cacheDir, inst, rel.replace(/\//g, '_') + '.bin'), miss = f + '.none';
  if (fs.existsSync(f)) return fs.readFileSync(f);
  if (fs.existsSync(miss) && Date.now() - fs.statSync(miss).mtimeMs < 7 * 864e5) return null;
  const raw = await fetchFile(BASE + inst + '/' + rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!raw || !raw.length) { try { fs.writeFileSync(miss, ''); } catch { /* cache is optional */ } return null; }
  const d = Buffer.from(lzmaDecompress(raw));
  try { fs.writeFileSync(f, d); } catch { /* cache is optional */ }
  return d;
}
// 24-byte records: uint32 seconds from file start, open, close, low, high (uint32 price × scale), float32 volume (big-endian)
function parse(buf, t0, scale, out) {
  for (let o = 0; o + 24 <= buf.length; o += 24) {
    const vol = buf.readFloatBE(o + 20), op = buf.readUInt32BE(o + 4), cl = buf.readUInt32BE(o + 8), lo = buf.readUInt32BE(o + 12), hi = buf.readUInt32BE(o + 16);
    if (!(vol > 0) && op === cl && lo === hi) continue; // market closed (weekend / holiday filler)
    out.push({ t: t0 + buf.readUInt32BE(o) * 1000, o: op / scale, c: cl / scale, l: lo / scale, h: hi / scale, v: vol });
  }
}
// choose the price scale that puts archive prices next to the broker's (guards against a wrong default)
function fixScale(rows, ref, scale) {
  if (!rows.length || !(ref > 0)) return rows;
  const raw = rows[rows.length - 1].c * scale;
  const best = [1e5, 1e3, 1e2, 1e1, 1e4, 1e6].map(s => ({ s, e: Math.abs(Math.log(raw / s / ref)) })).sort((a, b) => a.e - b.e)[0];
  if (best.s === scale || best.e > Math.log(1.6)) return rows;
  const k = scale / best.s;
  return rows.map(r => ({ ...r, o: r.o * k, c: r.c * k, l: r.l * k, h: r.h * k }));
}
const pad = n => String(n).padStart(2, '0');

// bars of `tfSec` (60…86400) ending at the last archived day; want = how many bars
export async function archiveBars({ inst, scale, tfSec, want, cacheDir, ref, onProgress, maxDays = 1500, budgetMs = 240000 }) {
  const deadline = Date.now() + budgetMs;
  const guard = (d, t) => { if (Date.now() > deadline) throw new Error(`архив котировок отвечает медленно: загружено ${d} из ${t} файлов, загруженное сохранено — следующая попытка продолжит с этого места`); };
  const tfMs = tfSec * 1000, rows = [];
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const tradingFrac = /IDX|CMD/.test(inst) ? 0.65 : 0.72; // share of minutes with quotes (weekends, closures)
  const daysNeeded = Math.min(maxDays, Math.ceil(want * tfSec / 86400 / tradingFrac) + 3);
  const useHours = tfSec >= 3600;
  let done = 0, total = useHours ? Math.min(31, daysNeeded) + Math.ceil(daysNeeded / 30) : daysNeeded;
  // 1) minute files day by day, newest first (for ≥ 1h only the current month — older months come from hourly files)
  const firstOfMonth = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
  const minuteDays = useHours ? Math.round((today - firstOfMonth) / 864e5) + 1 : daysNeeded;
  for (let k = 1; k <= minuteDays; k++) {
    const d = new Date(today.getTime() - k * 864e5); if (useHours && d.getTime() < firstOfMonth) break;
    const rel = `${d.getUTCFullYear()}/${pad(d.getUTCMonth())}/${pad(d.getUTCDate())}/BID_candles_min_1.bi5`;
    guard(done, total);
    const b = await records(cacheDir, inst, rel); if (b) parse(b, d.getTime(), scale, rows);
    done++; onProgress && onProgress(done, total);
  }
  // 2) hourly files month by month for ≥ 1h
  if (useHours) {
    const months = Math.ceil(daysNeeded / 30);
    for (let k = 1; k <= months; k++) {
      const y = today.getUTCFullYear(), m = today.getUTCMonth() - k, d = new Date(Date.UTC(y, m, 1));
      const rel = `${d.getUTCFullYear()}/${pad(d.getUTCMonth())}/BID_candles_hour_1.bi5`;
      guard(done, total);
      const b = await records(cacheDir, inst, rel); if (b) parse(b, d.getTime(), scale, rows);
      done++; onProgress && onProgress(done, total);
    }
  }
  rows.sort((a, b) => a.t - b.t);
  const fixed = fixScale(rows, ref, scale);
  // aggregate to the timeframe (UTC-aligned buckets)
  const bars = [];
  for (const r of fixed) {
    const bt = Math.floor(r.t / tfMs) * tfMs, last = bars[bars.length - 1];
    if (last && last.openTime === bt) { last.high = Math.max(last.high, r.h); last.low = Math.min(last.low, r.l); last.close = r.c; last.volume += r.v; }
    else bars.push({ openTime: bt, open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v, closeTime: bt + tfMs - 1 });
  }
  return bars.slice(-want);
}

// bars between two UTC times (ms) from minute files — for checking a dated example from the past
export async function archiveRange({ inst, scale, tfSec, fromMs, toMs, cacheDir, ref, budgetMs = 240000 }) {
  const deadline = Date.now() + budgetMs, tfMs = tfSec * 1000, rows = [];
  const d0 = Math.floor(fromMs / 864e5) * 864e5, today = Math.floor(Date.now() / 864e5) * 864e5;
  for (let d = d0; d <= toMs && d < today; d += 864e5) {
    if (Date.now() > deadline) throw new Error('архив котировок отвечает медленно — загруженное сохранено, повторите позже');
    const dt = new Date(d), rel = `${dt.getUTCFullYear()}/${pad(dt.getUTCMonth())}/${pad(dt.getUTCDate())}/BID_candles_min_1.bi5`;
    const b = await records(cacheDir, inst, rel); if (b) parse(b, d, scale, rows);
  }
  const fixed = fixScale(rows.filter(r => r.t >= fromMs && r.t <= toMs), ref, scale), bars = [];
  for (const r of fixed) {
    const bt = Math.floor(r.t / tfMs) * tfMs, last = bars[bars.length - 1];
    if (last && last.openTime === bt) { last.high = Math.max(last.high, r.h); last.low = Math.min(last.low, r.l); last.close = r.c; last.volume += r.v; }
    else bars.push({ openTime: bt, open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v, closeTime: bt + tfMs - 1 });
  }
  return bars;
}
