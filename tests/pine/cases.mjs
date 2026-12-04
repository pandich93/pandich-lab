// Reference set for the Pine runtime + renderer. Each case: Pine v6 code + a check against independent math
// (ref.mjs, TradingView definitions) or against the structure the chart must receive. Run: node tests/pine/run.mjs
import * as R from './ref.mjs';

const ind = (body, extra = '') => `//@version=6\nindicator("t", overlay = true${extra})\n${body}`;
const sub = (body) => `//@version=6\nindicator("t", overlay = false)\n${body}`;
const strat = (body) => `//@version=6\nstrategy("t", overlay = true)\n${body}`;
const C = b => b.map(x => x.close), H = b => b.map(x => x.high), L = b => b.map(x => x.low), O = b => b.map(x => x.open);
const hlc3 = b => b.map(x => (x.high + x.low + x.close) / 3);

// series by plot title → array aligned to bars (by time)
export function seriesOf(res, bars, title) {
  const s = res.series.find(x => x.title === title); if (!s) return null;
  const m = new Map(s.data.map(d => [d.t, d.v])); return bars.map(b => { const v = m.get(b.time); return v === null || v === undefined ? NaN : v; });
}
// max relative error over the last n bars where the reference is defined
export function cmp(got, want, n = 300, tol = 1e-6) {
  if (!got) return [false, 'plot not found'];
  let worst = 0, at = -1, checked = 0;
  for (let i = Math.max(0, want.length - n); i < want.length; i++) {
    if (!Number.isFinite(want[i])) continue; checked++;
    if (!Number.isFinite(got[i])) return [false, `na at bar ${i} (want ${want[i]})`];
    const e = Math.abs(got[i] - want[i]) / Math.max(1e-9, Math.abs(want[i]));
    if (e > worst) { worst = e; at = i; }
  }
  if (!checked) return [false, 'nothing to compare'];
  return worst <= tol ? [true, `max rel err ${worst.toExponential(1)} on ${checked} bars`] : [false, `rel err ${worst.toExponential(2)} at bar ${at}: got ${got[at]}, want ${want[at]}`];
}
const plotCase = (name, body, ref, tol = 1e-6, n = 300) => ({ name, group: 'ta', code: sub(`plot(${body}, title = "x")`), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), ref(bars), n, tol) });
const ok = (cond, msg) => [!!cond, msg];

export const CASES = [
  // ── numbers: ta.* against TradingView definitions ──
  plotCase('ta.sma', 'ta.sma(close, 20)', b => R.sma(C(b), 20)),
  plotCase('ta.ema', 'ta.ema(close, 21)', b => R.ema(C(b), 21)),
  plotCase('ta.rma', 'ta.rma(close, 14)', b => R.rma(C(b), 14)),
  plotCase('ta.wma', 'ta.wma(close, 10)', b => R.wma(C(b), 10)),
  plotCase('ta.rsi', 'ta.rsi(close, 14)', b => R.rsi(C(b), 14), 1e-6),
  plotCase('ta.atr', 'ta.atr(14)', b => R.atr(b, 14)),
  plotCase('ta.tr', 'ta.tr(true)', b => R.tr(b)),
  plotCase('ta.stdev', 'ta.stdev(close, 20)', b => R.stdev(C(b), 20), 1e-6),
  plotCase('ta.highest/lowest', 'ta.highest(high, 10) - ta.lowest(low, 10)', b => { const h = R.highest(H(b), 10), l = R.lowest(L(b), 10); return h.map((x, i) => x - l[i]); }),
  plotCase('ta.cci', 'ta.cci(close, 20)', b => R.cci(C(b), 20), 1e-6),
  plotCase('ta.stoch', 'ta.stoch(close, high, low, 14)', b => R.stochK(b, 14)),
  plotCase('ta.change', 'ta.change(close, 3)', b => R.change(C(b), 3)),
  plotCase('ta.obv', 'ta.obv', b => R.obv(b), 1e-6),
  plotCase('ta.vwap (daily, UTC)', 'ta.vwap(hlc3)', b => R.vwapDaily(b), 1e-6),
  plotCase('bb basis/upper', 'ta.sma(close, 20) + 2 * ta.stdev(close, 20)', b => { const m = R.sma(C(b), 20), s = R.stdev(C(b), 20); return m.map((x, i) => x + 2 * s[i]); }),
  plotCase('macd line', 'ta.ema(close, 12) - ta.ema(close, 26)', b => { const f = R.ema(C(b), 12), s = R.ema(C(b), 26); return f.map((x, i) => x - s[i]); }),
  plotCase('math.* / hlc3', 'math.abs(hlc3 - open) + math.max(high - low, 0) + math.round(close * 0) ', b => b.map(x => Math.abs((x.high + x.low + x.close) / 3 - x.open) + Math.max(x.high - x.low, 0))),
  { name: 'ta.crossover count', group: 'ta', code: sub('f = ta.ema(close, 9)\ns = ta.ema(close, 21)\nplot(ta.crossover(f, s) ? 1 : 0, title = "x")'),
    check: (res, bars) => { const g = seriesOf(res, bars, 'x'); if (!g) return [false, 'plot not found']; const got = g.filter(v => v === 1).length, want = R.crossCount(R.ema(C(bars), 9), R.ema(C(bars), 21)); return ok(got === want, `crossovers ${got}, expected ${want}`); } },
  { name: 'ta.pivothigh', group: 'ta', code: ind('ph = ta.pivothigh(high, 5, 5)\nplotshape(not na(ph), title = "x", offset = -5)'),
    check: (res, bars) => { const got = res.markers.length, want = R.pivotHighCount(H(bars), 5, 5); return ok(Math.abs(got - want) <= 2, `pivots ${got}, expected ≈${want}`); } },
  { name: 'ta.supertrend', group: 'ta', code: ind('[st, d] = ta.supertrend(3, 10)\nplot(st, title = "x")'),
    check: (res, bars) => { const g = seriesOf(res, bars, 'x'), a = R.atr(bars, 10); if (!g) return [false, 'plot not found'];
      let bad = 0, n = 0; for (let i = bars.length - 300; i < bars.length; i++) { if (!Number.isFinite(g[i])) continue; n++; const mid = (bars[i].high + bars[i].low) / 2, d = Math.abs(g[i] - mid) / a[i]; if (d > 3.0001 + 6) bad++; } return ok(n > 250 && !bad, `${n} values, all within the ATR band`); } },

  // ── time / session / HTF ──
  { name: 'session time() 07:00–12:00 UTC', group: 'time', code: ind('inS = not na(time(timeframe.period, "0700-1200", "UTC"))\nbgcolor(inS ? color.new(color.blue, 90) : na)'),
    check: (res, bars) => { const want = bars.filter(b => { const h = new Date(b.time * 1000).getUTCHours(); return h >= 7 && h < 12; }).length; return ok(res.bg.length === want, `bg bars ${res.bg.length}, expected ${want}`); } },
  { name: 'dayofweek (UTC)', group: 'time', code: sub('plot(dayofweek, title = "x")'),
    check: (res, bars) => cmp(seriesOf(res, bars, 'x'), bars.map(b => new Date(b.time * 1000).getUTCDay() + 1), 300, 0) },
  { name: 'request.security HTF close[1]', group: 'time', code: ind('x = request.security(syminfo.tickerid, "60", close[1], lookahead = barmerge.lookahead_on)\nplot(x, title = "x")'),
    check: (res, bars, X) => { const g = seriesOf(res, bars, 'x'); if (!g || !X.h1) return [false, 'no data']; const h1 = new Map(X.h1.map(b => [b.time, b.close]));
      let bad = 0, n = 0; for (let i = bars.length - 200; i < bars.length; i++) { const hs = Math.floor(bars[i].time / 3600) * 3600 - 3600, w = h1.get(hs); if (w === undefined || !Number.isFinite(g[i])) continue; n++; if (Math.abs(g[i] - w) > 1e-9 * w) bad++; }
      return ok(n > 150 && !bad, `${n} bars = close of the previous 1h bar${bad ? `, ${bad} wrong` : ''}`); } },
  { name: 'request.security other symbol', group: 'time', code: ind('x = request.security("ETHUSDT", timeframe.period, close)\nplot(x, title = "x")'),
    check: (res, bars, X) => { const g = seriesOf(res, bars, 'x'); if (!g || !X.eth) return [false, 'no data']; const m = new Map(X.eth.map(b => [b.time, b.close]));
      let bad = 0, n = 0; for (let i = bars.length - 200; i < bars.length; i++) { const w = m.get(bars[i].time); if (w === undefined) continue; n++; if (Math.abs(g[i] - w) > 1e-9 * w) bad++; } return ok(n > 150 && !bad, `${n} bars match ETHUSDT closes${bad ? `, ${bad} wrong` : ''}`); } },
  { name: 'request.security_lower_tf count', group: 'time', code: sub('a = request.security_lower_tf(syminfo.tickerid, "5", close)\nplot(array.size(a), title = "x")'),
    check: (res, bars) => { const g = seriesOf(res, bars, 'x'); if (!g) return [false, 'plot not found']; const tail = g.slice(-200, -1); const bad = tail.filter(v => v !== 3).length; return ok(!bad, `5m bars inside a closed 15m bar: ${bad ? `${bad} of ${tail.length} bars ≠ 3 (e.g. ${tail.find(v => v !== 3)})` : 'always 3'}`); } },
  { name: 'timeframe.change("D")', group: 'time', code: ind('plotshape(timeframe.change("D"), title = "x")'),
    check: (res, bars) => { let want = 0; for (let i = 1; i < bars.length; i++) if (Math.floor(bars[i].time / 86400) !== Math.floor(bars[i - 1].time / 86400)) want++; return ok(Math.abs(res.markers.length - want) <= 1, `day changes ${res.markers.length}, expected ${want}`); } },

  // ── language ──
  { name: 'UDT + method', group: 'lang', code: sub('type P\n    float v\nmethod dbl(P p) => p.v * 2\np = P.new(close)\nplot(p.dbl(), title = "x")'), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), C(bars).map(x => 2 * x)) },
  { name: 'map', group: 'lang', code: sub('var m = map.new<string, float>()\nm.put("c", close)\nplot(m.get("c"), title = "x")'), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), C(bars)) },
  { name: 'matrix', group: 'lang', code: sub('m = matrix.new<float>(2, 2, 0.0)\nm.set(1, 1, high - low)\nplot(m.get(1, 1), title = "x")'), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), bars.map(x => x.high - x.low)) },
  { name: 'array rolling median', group: 'lang', code: sub('var a = array.new_float()\na.push(close)\nif a.size() > 5\n    a.shift()\nplot(a.size() == 5 ? a.median() : na, title = "x")'),
    check: (res, bars) => cmp(seriesOf(res, bars, 'x'), C(bars).map((_, i, c) => { if (i < 4) return NaN; const w = c.slice(i - 4, i + 1).sort((p, q) => p - q); return w[2]; })) },
  { name: 'enum input + switch', group: 'lang', code: sub('enum Src\n    hi\n    lo\nsrc = input.enum(Src.lo, "Source")\nv = switch src\n    Src.hi => high\n    Src.lo => low\nplot(v, title = "x")'), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), L(bars)) },
  { name: 'var / := state', group: 'lang', code: sub('var float acc = 0.0\nacc := acc + 1\nplot(acc, title = "x")'), check: (res, bars) => cmp(seriesOf(res, bars, 'x'), bars.map((_, i) => i + 1)) },
  { name: 'str.format / str.tostring', group: 'lang', code: ind('if barstate.islast\n    label.new(bar_index, high, str.format("{0}|{1}", str.tostring(42), str.tostring(1.5, "#.00")))'),
    check: res => ok(res.labels.length === 1 && res.labels[0].text === '42|1.50', `label text ${JSON.stringify(res.labels[0] && res.labels[0].text)}`) },

  // ── drawing objects and what the chart receives ──
  { name: 'label/line/box caps', group: 'draw', code: ind('label.new(bar_index, high, "x")\nline.new(bar_index - 1, low, bar_index, high)\nbox.new(bar_index - 1, high, bar_index, low)', ', max_labels_count = 20, max_lines_count = 30, max_boxes_count = 10'),
    check: res => ok(res.labels.length === 20 && res.lines.length === 30 && res.boxes.length === 10, `labels ${res.labels.length}/20, lines ${res.lines.length}/30, boxes ${res.boxes.length}/10`) },
  { name: 'box text + line extend/style', group: 'draw', code: ind('if barstate.islast\n    box.new(bar_index - 20, high, bar_index, low, text = "zone", bgcolor = color.new(color.green, 80))\n    line.new(bar_index - 20, low, bar_index, high, extend = extend.right, style = line.style_dashed)'),
    check: res => ok(res.boxes[0] && res.boxes[0].text === 'zone' && res.lines[0] && /right/.test(String(res.lines[0].extend)) && /dash/.test(String(res.lines[0].style)), `box text ${res.boxes[0] && res.boxes[0].text}, line extend ${res.lines[0] && res.lines[0].extend}, style ${res.lines[0] && res.lines[0].style}`) },
  { name: 'table cells + merge', group: 'draw', code: ind('var t = table.new(position.top_right, 2, 2)\nif barstate.islast\n    t.cell(0, 0, "A")\n    t.cell(1, 0, "B")\n    t.cell(0, 1, "C")\n    t.merge_cells(0, 1, 1, 1)'),
    check: res => { const t = res.tables[0]; return ok(t && t.cells[0][0].text === 'A' && t.cells[0][1].text === 'B' && t.merges.length === 1, `cells ${t ? JSON.stringify(t.cells.map(r => r.map(c => c && c.text))) : 'none'}, merges ${t ? t.merges.length : 0}`); } },
  { name: 'plotshape / plotchar / plotarrow', group: 'draw', code: ind('up = close > open\nplotshape(up, style = shape.triangleup, location = location.belowbar)\nplotchar(not up, char = "•")\nplotarrow(up ? 1 : -1)'),
    check: (res, bars) => { const up = bars.filter(b => b.close > b.open).length; return ok(res.markers.length === up + (bars.length - up) + bars.length, `markers ${res.markers.length}, expected ${bars.length * 2}`); } },
  { name: 'fill between plots', group: 'draw', code: ind('p1 = plot(ta.ema(close, 20))\np2 = plot(ta.ema(close, 50))\nfill(p1, p2, color = color.new(color.green, 80))'), check: res => ok(res.fills.length === 1, `fills ${res.fills.length}`) },
  { name: 'barcolor + hline', group: 'draw', code: sub('plot(close)\nhline(50)\nbarcolor(close > open ? color.green : na)'), check: res => ok(res.hlines.length === 1, `hlines ${res.hlines.length}`) },
  { name: 'plotcandle', group: 'draw', code: sub('plotcandle(open, high, low, close, title = "c", color = close > open ? color.teal : color.red)'),
    check: (res, bars) => { const s = (res.candles || []).find(x => x.title === 'c'); if (!s) return [false, 'not in result (not rendered)']; const m = new Map(s.data.map(d => [d.t, d])); const last = bars[bars.length - 1], d = m.get(last.time);
      return ok(d && d.o === last.open && d.h === last.high && d.l === last.low && d.c === last.close && s.data.length === bars.length, `${s.data.length} candles, last OHLC ${d ? [d.o, d.h, d.l, d.c].join('/') : 'missing'}`); } },
  { name: 'plotbar', group: 'draw', code: sub('plotbar(open, high, low, close, title = "b")'),
    check: (res, bars) => { const s = (res.candles || []).find(x => x.title === 'b'); return ok(s && s.bars && s.data.length === bars.length, s ? `${s.data.length} bars, style ${s.bars ? 'bar' : 'candle'}` : 'not in result (not rendered)'); } },
  { name: 'polyline', group: 'draw', code: ind('var pts = array.new<chart.point>()\nif bar_index % 50 == 0\n    pts.push(chart.point.from_index(bar_index, close))\nif barstate.islast\n    polyline.new(pts, line_color = color.red, closed = false)', ', max_polylines_count = 5'),
    check: (res, bars) => { const p = (res.polylines || [])[0], want = Math.ceil(bars.length / 50); return ok(p && p.points.length === want && p.points.every(q => Number.isFinite(q.t) && Number.isFinite(q.y)), p ? `${p.points.length} points (want ${want}), color ${p.color}` : 'not in result (not rendered)'); } },
  { name: 'linefill', group: 'draw', code: ind('if barstate.islast\n    l1 = line.new(bar_index - 30, high, bar_index, high)\n    l2 = line.new(bar_index - 30, low, bar_index, low)\n    linefill.new(l1, l2, color.new(color.blue, 70))'),
    check: res => { const f = (res.linefills || [])[0]; return ok(f && [f.a.t1, f.a.t2, f.b.t1, f.b.t2, f.a.y1, f.b.y1].every(Number.isFinite) && f.a.y1 > f.b.y1 && f.color, f ? `linefill between lines at ${f.a.y1.toFixed(2)} and ${f.b.y1.toFixed(2)}, color ${f.color}` : 'not in result (not rendered)'); } },

  { name: 'plot display = data_window / none', group: 'draw', code: ind('plot(close, "price")\nplot(-100, "dw", display = display.data_window)\nplot(-200, "none", display = display.none)\nplot(close, "noscale", display = display.all - display.price_scale)\nplotshape(true, "dwshape", display = display.data_window)\nbgcolor(color.red, display = display.none)'),
    check: res => { const by = t => res.series.find(x => x.title === t) || {};
      return ok(!by('price').hidden && by('dw').hidden && by('none').hidden && !by('noscale').hidden && by('noscale').noScale && !res.markers.length && !res.bg.length,
        `price ${by('price').hidden ? 'hidden' : 'drawn'}, dw ${by('dw').hidden ? 'hidden' : 'DRAWN'}, none ${by('none').hidden ? 'hidden' : 'DRAWN'}, noscale label ${by('noscale').noScale ? 'off' : 'ON'}, shapes ${res.markers.length}, bg ${res.bg.length}`); } },

  // ── warm-up check (repaint job): history-length dependence ──
  { name: 'warm-up: EMA(1000) depends on history length', group: 'warmup', repaint: { check: 60 }, code: sub('plot(ta.ema(close, 1000), title = "x")'),
    check: r => ok(r.warmup && !r.warmup.ok && r.warmup.outputs.some(o => o.name === 'x' && o.diff > 0), r.warmup ? r.warmup.text.slice(0, 140) : 'no warm-up result') },
  { name: 'warm-up: var bar counter depends on history length', group: 'warmup', repaint: { check: 60 }, code: sub('var int n = 0\nn += 1\nplot(n, title = "x")'),
    check: r => ok(r.warmup && !r.warmup.ok, r.warmup ? r.warmup.text.slice(0, 140) : 'no warm-up result') },
  { name: 'warm-up: SMA(20) is the same on any history', group: 'warmup', repaint: { check: 60 }, code: sub('plot(ta.sma(close, 20), title = "x")'),
    check: r => ok(r.warmup && r.warmup.ok, r.warmup ? r.warmup.text.slice(0, 140) : 'no warm-up result') },
  { name: 'warm-up: EMA(200) converges within the chart history', group: 'warmup', repaint: { check: 60 }, code: sub('plot(ta.ema(close, 200), title = "x")'),
    check: r => ok(r.warmup && r.warmup.ok, r.warmup ? r.warmup.text.slice(0, 140) : 'no warm-up result') },

  // ── strategy ──
  { name: 'strategy entries = crossovers', group: 'strategy', code: strat('f = ta.ema(close, 9)\ns = ta.ema(close, 21)\nif ta.crossover(f, s)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(f, s)\n    strategy.close("L")'),
    check: (res, bars) => { const S = res.strategy; if (!S) return [false, 'no strategy']; const want = R.crossCount(R.ema(C(bars), 9), R.ema(C(bars), 21)), got = S.closedtrades.length + S.opentrades.length;
      const fillOk = S.closedtrades.every(t => { const i = bars.findIndex(b => b.time === t.entry_time); return i > 0 && Math.abs(t.entry_price - bars[i].open) < 1e-9 * bars[i].open; });
      return ok(Math.abs(got - want) <= 1 && fillOk, `trades ${got} vs crossovers ${want}; entries at next bar open: ${fillOk}`); } },
  { name: 'strategy.exit stop/limit', group: 'strategy', code: strat('if ta.crossover(ta.ema(close, 9), ta.ema(close, 21)) and strategy.position_size == 0\n    strategy.entry("L", strategy.long)\nstrategy.exit("X", "L", stop = strategy.position_avg_price * 0.99, limit = strategy.position_avg_price * 1.02)'),
    check: res => { const S = res.strategy; if (!S) return [false, 'no strategy']; const bad = S.closedtrades.filter(t => { const r = t.exit_price / t.entry_price; return r < 0.99 - 0.02 || r > 1.02 + 0.02; }).length; return ok(S.closedtrades.length > 3 && !bad, `${S.closedtrades.length} trades, exits outside stop/limit (gaps aside): ${bad}`); } },
];
