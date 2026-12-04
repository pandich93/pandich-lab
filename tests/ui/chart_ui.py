#!/usr/bin/env python3
"""Chart UI checks in a real browser: layout switches, resize, Pine tables, legend, script removal, cell scripts.
Run from the repo root:  python3 tests/ui/chart_ui.py [--url http://127.0.0.1:3779] [--chrome /path/to/chrome]
Needs: pip install playwright (and a Chrome/Chromium). Without --url it starts its own server on MOCK data.
"""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
URL, CHROME = arg('--url'), arg('--chrome', '/usr/bin/google-chrome')

TABLE = '''//@version=6
indicator("Table probe", overlay = true)
var t = table.new(position.top_right, 2, 2, bgcolor = color.new(color.gray, 70))
if barstate.islast
    t.cell(0, 0, "A")
    t.cell(1, 0, "B")
plot(ta.ema(close, 20), title = "ema")
'''
SUB = '''//@version=6
indicator("Sub probe", overlay = false)
plot(ta.rsi(close, 14), title = "rsi")
'''
RESULTS = []
def near(off):
    return off is not None and abs(off) <= 2
def check(name, cond, msg=''):
    RESULTS.append((name, bool(cond), msg)); print(('✓' if cond else '✗'), name, '—', msg, flush=True)

async def table_off(pg):
    """distance (px) between the Pine table's right edge and where it must be (8 px from the price pane's right edge)"""
    return await pg.evaluate("""() => {
      const t = document.querySelector('#tables .pt'); if (!t) return null;
      const wrap = document.getElementById('chartWrap').getBoundingClientRect(), pw = QLApp.chart.timeScale().width();
      return Math.round(t.getBoundingClientRect().right - (wrap.left + pw - 8));
    }""")

async def set_layout(pg, lay):
    await pg.click('#layoutBtn'); await pg.click(f'#layoutPop [data-l="{lay}"]'); await pg.wait_for_timeout(1500)
    await pg.keyboard.press('Escape'); await pg.mouse.click(5, 5); await pg.wait_for_timeout(300)

async def main():
    srv = None; url = URL
    if not url:
        port = 39900 + int(time.time()) % 90
        home = tempfile.mkdtemp(prefix='ql-ui-')
        env = {**os.environ, 'PORT': str(port), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'QL_PYTHON': os.environ.get('QL_PYTHON', '/bin/false')}
        srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        url = f'http://127.0.0.1:{port}'
        for _ in range(60):
            try: urllib.request.urlopen(url + '/api/config', timeout=1); break
            except Exception: time.sleep(0.5)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 1500, 'height': 900})
            await ctx.add_init_script("localStorage.setItem('ql.onboard.done','1')")
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(url + '/'); await pg.wait_for_timeout(4000)
            # clean start: no scripts on the main chart, one script in cell 2
            await pg.evaluate("localStorage.setItem('ql.c1.scripts', JSON.stringify([{id:'cell2', name:'Cell probe', code:%s, visible:true, inputs:{}}]))" % json.dumps(SUB))
            await pg.evaluate("QLApp.S.scripts.length = 0; QLApp.saveScripts(); QLApp.renderAll()")
            for code in (TABLE, SUB):
                await pg.evaluate("async c => { const A = QLApp; const s = { id: A.newId(), name: 'x', code: c, visible: true, inputs: {} }; A.S.scripts.push(s); await A.runScript(s); A.saveScripts(); A.renderAll(); }", code)
            await pg.wait_for_timeout(800)
            check('table placed at start', near(await table_off(pg)), f'offset {await table_off(pg)} px')
            panes0 = await pg.evaluate('QLApp.chart.panes().length')
            check('sub-pane for the oscillator', panes0 == 2, f'panes {panes0}')

            for lay, n in (('2h', 2), ('4', 4), ('2v', 2), ('1', 1)):
                await set_layout(pg, lay)
                frames = await pg.evaluate('document.querySelectorAll("#mcGrid iframe").length')
                off = await table_off(pg)
                check(f'layout {lay}: cells', frames == n - 1, f'{frames} extra cell(s)')
                check(f'layout {lay}: table follows the chart', near(off), f'offset {off} px')

            await set_layout(pg, '2h'); await pg.wait_for_timeout(2500)
            cell = await pg.evaluate("(() => { const f = document.querySelector('#mcGrid iframe'); try { const A = f.contentWindow.QLApp; return { names: A.S.scripts.map(s => s.name), err: A.S.scripts.map(s => s.error) }; } catch (e) { return { e: String(e) }; } })()")
            check('cell 2 keeps its scripts across layout switches', cell.get('names') == ['Sub probe'], json.dumps(cell, ensure_ascii=False))
            await set_layout(pg, '1')

            await pg.set_viewport_size({'width': 1200, 'height': 800}); await pg.wait_for_timeout(800)
            check('window resize: table follows', near(await table_off(pg)), f'offset {await table_off(pg)} px')
            await pg.evaluate('QLApp.setChatCollapsed && QLApp.setChatCollapsed(true)'); await pg.wait_for_timeout(800)
            check('chat collapsed: table follows', near(await table_off(pg)), f'offset {await table_off(pg)} px')
            await pg.evaluate('QLApp.setChatCollapsed && QLApp.setChatCollapsed(false)'); await pg.wait_for_timeout(500)

            # symbol / timeframe / chart type / replay: scripts re-run, table and panes stay right
            await pg.evaluate("QLApp.setChart('ETHUSDT', '1h')"); await pg.wait_for_timeout(2500)
            st = await pg.evaluate("({ sym: QLApp.S.symbol, tf: QLApp.S.interval, ok: QLApp.S.scripts.every(s => s.result && !s.error && s.result.symbol === 'ETHUSDT' && s.result.interval === '1h'), panes: QLApp.chart.panes().length })")
            check('symbol + TF switch re-runs scripts on the new data', st['ok'] and st['panes'] == 2, json.dumps(st))
            check('table placed after the switch', near(await table_off(pg)), f'offset {await table_off(pg)} px')
            for t in ('line', 'ha', 'bars', 'candles'):
                await pg.evaluate(f"QLApp.setChartType('{t}')"); await pg.wait_for_timeout(300)
            check('chart types cycle without errors', not errs, '; '.join(errs)[:200])
            await pg.evaluate("QLApp.replayStart(QLApp.S.bars.length - 50)"); await pg.wait_for_timeout(1500)
            await pg.evaluate("QLApp.replayStep(5)"); await pg.wait_for_timeout(1500)
            rp = await pg.evaluate("({ n: QLApp.S.bars.length, last: QLApp.S.scripts[0].result && QLApp.S.scripts[0].result.lastBarTime, bar: QLApp.S.bars[QLApp.S.bars.length - 1].time })")
            check('replay: scripts see only revealed bars', rp['last'] == rp['bar'], json.dumps(rp))
            await pg.evaluate("QLApp.replayStop()"); await pg.wait_for_timeout(2000)
            check('table placed after replay', near(await table_off(pg)), f'offset {await table_off(pg)} px')

            rows = await pg.evaluate('document.querySelectorAll("#legend .leg").length')
            check('legend lists every script', rows == 2, f'{rows} rows')
            await pg.click('#legend .leg:nth-child(2) [data-a="del"]'); await pg.wait_for_timeout(300)
            if await pg.evaluate('QLApp.S.scripts.length') == 2: await pg.click('#legend .leg:nth-child(2) [data-a="del"]'); await pg.wait_for_timeout(500)
            left = await pg.evaluate('({ n: QLApp.S.scripts.length, panes: QLApp.chart.panes().length, rows: document.querySelectorAll("#legend .leg").length })')
            check('removing a script drops its series and empty pane', left == {'n': 1, 'panes': 1, 'rows': 1}, json.dumps(left))
            await pg.click('#legend .leg:nth-child(1) [data-a="eye"]'); await pg.wait_for_timeout(500)
            hidden = await pg.evaluate('document.querySelectorAll("#tables .pt").length')
            check('hiding a script hides its table', hidden == 0, f'{hidden} table(s) visible')
            # plotcandle in its own pane, polyline + linefill drawn on the price pane
            CANDLE = '//@version=6\nindicator("Candle probe", overlay = false)\nplotcandle(open, high, low, close, title = "c")\n'
            DRAW = '//@version=6\nindicator("Draw probe", overlay = true)\nvar pts = array.new<chart.point>()\nif bar_index % 40 == 0\n    pts.push(chart.point.from_index(bar_index, close))\nif barstate.islast\n    polyline.new(pts, line_color = color.yellow)\n    l1 = line.new(bar_index - 30, high, bar_index, high, extend = extend.right)\n    l2 = line.new(bar_index - 30, low, bar_index, low)\n    linefill.new(l1, l2, color.new(color.blue, 70))\n'
            for code in (CANDLE, DRAW):
                await pg.evaluate("async c => { const A = QLApp; const s = { id: A.newId(), name: 'x', code: c, visible: true, inputs: {} }; A.S.scripts.push(s); await A.runScript(s); A.renderAll(); }", code)
            await pg.wait_for_timeout(800)
            types = await pg.evaluate("QLApp.chart.panes().map(p => p.getSeries().map(s => s.seriesType()))")
            check('plotcandle → candlestick series in its own pane', any(t == ['Candlestick'] for t in types[1:]), json.dumps(types))
            px = await pg.evaluate("""() => { const c = document.getElementById('overlay'), g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let y = 0, b = 0;
              for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] < 80) y++; if (d[i + 2] > 120 && d[i] < 90 && d[i + 3] > 0) b++; } return { yellow: y, blue: b }; }""")
            check('polyline and linefill are drawn', px['yellow'] > 50 and px['blue'] > 500, json.dumps(px))
            # plots with display = data_window must not be drawn or stretch the price scale (Pandich Scalper case)
            DW = '//@version=6\nindicator("DW probe", overlay = true)\nplot(-111.57, "pips", display = display.data_window)\nplot(0, "flag", display = display.data_window)\n'
            await pg.evaluate("async c => { const A = QLApp; const s = { id: A.newId(), name: 'x', code: c, visible: true, inputs: {} }; A.S.scripts.push(s); await A.runScript(s); A.renderAll(); }", DW)
            await pg.wait_for_timeout(800)
            rng = await pg.evaluate("(() => { const r = QLApp.candles.priceScale().getVisibleRange(); const lo = Math.min(...QLApp.S.bars.map(b => b.low)); return { from: r && r.from, lowest: lo }; })()")
            check('display.data_window plots do not stretch the price scale', rng['from'] is not None and rng['from'] > rng['lowest'] * 0.5, json.dumps(rng))
            # drawing tools: pitchforks + Fib extension render, and a drawing made on one chart appears on the other (sync drawings on)
            tools = await pg.evaluate("QLDraw.tools().filter(t => ['pitchfork', 'schiff_pf', 'mschiff_pf', 'fib_ext', 'channel'].includes(t.id)).map(t => t.id + ':' + t.points)")
            check('pitchforks, Fib extension and channel are in the toolbar', len(tools) == 5 and all(t.endswith(':3') for t in tools), ', '.join(tools))
            await set_layout(pg, '2h')
            fr = None
            for _ in range(20):
                fr = next((f for f in pg.frames if 'cell=' in f.url), None)
                if fr:
                    try:
                        if await fr.evaluate('!!window.QLDraw && QLApp.S.bars.length > 100'): break
                    except Exception: pass
                await pg.wait_for_timeout(500)
            BLUE = "(() => { const c = document.getElementById('drawlayer'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 80 && d[i + 1] > 70 && d[i + 1] < 130 && d[i + 2] > 200 && d[i + 3] > 100) n++; return n; })()"
            await pg.evaluate("QLDraw.clear()"); await pg.wait_for_timeout(400)
            before = await fr.evaluate(BLUE) if fr else -1
            same = await fr.evaluate('QLApp.S.symbol') == await pg.evaluate('QLApp.S.symbol') if fr else False
            ids = await pg.evaluate('''() => { const B = QLApp.S.bars, n = B.length, at = k => ({ t: B[n - k].time, p: B[n - k].close });
              return ['pitchfork', 'schiff_pf', 'mschiff_pf'].map((t, i) => QLDraw.add(t, [{ t: B[n - 90].time, p: B[n - 90].low }, { t: B[n - 60].time, p: B[n - 60].high + i }, { t: B[n - 30].time, p: B[n - 30].low }])); }''')
            await pg.wait_for_timeout(800)
            main_px = await pg.evaluate(BLUE); cell_px = await fr.evaluate(BLUE) if fr else -1
            cell_n = await fr.evaluate("QLDraw.list().filter(d => d.type.endsWith('pf') || d.type === 'pitchfork').length") if fr else -1
            check('pitchforks are drawn', main_px > 1500, f'{main_px} blue px')
            check('drawings sync to the other chart', same and cell_n == 3 and cell_px > before + 500, f'same symbol {same}, cell has {cell_n} pitchforks, blue px {before} → {cell_px}')
            await pg.evaluate("QLDraw.clear()"); await pg.wait_for_timeout(600)
            gone = await fr.evaluate("QLDraw.list().length") if fr else -1
            check('clearing syncs too', gone == 0, f'{gone} drawing(s) left in the other chart')
            await set_layout(pg, '1')
            check('no page errors', not errs, '; '.join(errs)[:300])
            await b.close()
    finally:
        if srv: srv.terminate()
    bad = [r for r in RESULTS if not r[1]]
    print(f'\n{len(RESULTS) - len(bad)}/{len(RESULTS)} passed')
    sys.exit(1 if bad else 0)

asyncio.run(main())
