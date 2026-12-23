#!/usr/bin/env python3
"""One chart on the PC and the phone (MOCK data): python3 tests/mobile/shared.py [--chrome PATH] [--shots DIR]
Drawings, indicators and the watchlist go both ways; edits made at once are merged; Panda's drawings and full reports are on the phone too."""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
CHROME, SHOTS = arg('--chrome', '/usr/bin/google-chrome'), arg('--shots', '')
PORT = 38300 + int(time.time()) % 90; MP = PORT + 100; PC = f'http://127.0.0.1:{PORT}'
ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print(('✓' if cond else '✗'), name, '' if cond else f'— {msg}')
srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(MP), 'QL_HOME': tempfile.mkdtemp(), 'MT5': '0', 'MOCK': '1', 'CLAUDE_BIN': os.path.join(ROOT, 'tests/mobile/fake-claude.sh')}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def post(p, b): return json.load(urllib.request.urlopen(urllib.request.Request(PC + p, json.dumps(b).encode(), {'content-type': 'application/json'})))
async def until(pg, js, sec=8):
    for _ in range(sec * 10):
        if await pg.evaluate(js): return True
        await asyncio.sleep(0.1)
    return False
LIST = 'window.QLDraw.list()'
OLD = {'id': 'dold', 'type': 'hline', 'pts': [{'t': 1700000000, 'p': 61000}], 'style': {'color': '#2962FF', 'width': 1, 'dash': 'solid'}, 'locked': False, 'hidden': False}
SCR = {'id': 's1', 'name': 'EMA PC', 'code': '//@version=6\nindicator("EMA PC", overlay=true)\nn = input.int(20)\nplot(ta.ema(close, n), "E", color.orange)\n', 'inputs': {}, 'visible': True}
STRAT = '//@version=6\nstrategy("Cross", overlay=true)\nn = input.int(10, minval=5, maxval=20)\nif ta.crossover(close, ta.ema(close, n))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(close, ta.ema(close, n))\n    strategy.close("L")\n'
async def main():
    for _ in range(60):
        try: urllib.request.urlopen(PC + '/api/config'); break
        except Exception: time.sleep(0.3)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); errs = []
        shot = lambda pg, n: pg.screenshot(path=os.path.join(SHOTS, n + '.png')) if SHOTS else asyncio.sleep(0)
        pcx = await b.new_context(viewport={'width': 1440, 'height': 900}, locale='ru-RU'); pc = await pcx.new_page(); pc.on('pageerror', lambda e: errs.append('pc ' + str(e)))
        # a PC that was used before this version: its own drawing and indicator are kept
        await pc.add_init_script("if (!localStorage.getItem('ql.symbol')) { const s = (k, v) => localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.onboard', 'done'); s('ql.symbol', 'BTCUSDT'); s('ql.interval', '15m'); s('ql.watchlist', ['BTCUSDT', 'ETHUSDT']); s('ql.draw.BTCUSDT', [" + json.dumps(OLD) + "]); s('ql.scripts', [" + json.dumps(SCR) + "]); }")
        await pc.goto(PC); await until(pc, "window.QLApp && window.QLApp.S.bars.length > 0 && window.QLApp.S.scripts[0].result")
        code = (post('/api/mobile/enable', {}), post('/api/mobile/code', {}))[1]['code']['value']
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ru-RU', service_workers='block')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append('phone ' + str(e)))
        await pg.add_init_script("if (!localStorage.getItem('m.symbol')) { localStorage.setItem('m.symbol', '\"BTCUSDT\"'); localStorage.setItem('m.scripts', JSON.stringify([{ name: 'Phone ATR', code: '//@version=6\\nindicator(\"Phone ATR\")\\nplot(ta.atr(14))\\n' }])); }")
        await pg.goto(f'http://127.0.0.1:{MP}/'); await pg.fill('#code', code); await pg.click('#loginForm button'); await pg.wait_for_selector('#app:not(.hidden)')
        check("the PC's old drawing is on the phone", await until(pg, f"{LIST}.some(d => d.id === 'dold')"))
        names = "window.QLApp.S.scripts.map(s => s.name).sort().join()"
        both = await until(pg, f"{names} === 'EMA PC,Phone ATR'") and await until(pc, f"{names} === 'EMA PC,Phone ATR'")
        check('indicators of both devices are joined on both', both, f"{await pg.evaluate(names)} / {await pc.evaluate(names)}")
        check("both run on the phone and on the PC", await until(pg, "window.QLApp.S.scripts.every(s => s.result)") and await until(pc, "window.QLApp.S.scripts.every(s => s.result)"))
        # PC → phone, live
        await pc.evaluate("(() => { const B = window.QLApp.S.bars, t = B.at(-40).time, t2 = B.at(-5).time; window.QLDraw.add('trend', [{ t, p: B.at(-40).low }, { t: t2, p: B.at(-5).high }], { color: '#4CAF50', width: 3 }); })()")
        check('a line drawn on the PC appears on the phone', await until(pg, f"{LIST}.some(d => d.type === 'trend')"))
        # phone → PC with a finger
        box = await pg.locator('#chart').bounding_box(); await pg.click('#drawBtn'); await pg.wait_for_timeout(300); await shot(pg, 'tools')
        await pg.click('.dtools .dgrp:nth-of-type(2) .dmore'); await pg.wait_for_selector('.dfly:not(.hidden)'); await shot(pg, 'tool-list'); await pg.click('.dfly [data-id="hline"]')
        box = await pg.locator('#chart').bounding_box(); x, y = box['x'] + 150, box['y'] + 200
        await pg.touchscreen.tap(x, y); same = f"{LIST}.filter(d => d.type === 'hline').length === 2"
        check('a line drawn on the phone appears on the PC', await until(pg, same) and await until(pc, same)); await pg.wait_for_timeout(300); await shot(pg, 'selected')
        check('its toolbar fits the screen', await pg.evaluate("(() => { const r = document.querySelector('.dprops').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 200; })()"))
        hid = await pg.evaluate(f"{LIST}.find(d => d.type === 'hline' && d.id !== 'dold').id"); price = f"{LIST}.find(d => d.id === '{hid}').pts[0].p"; p0 = await pc.evaluate(price)
        cdp = await ctx.new_cdp_session(pg); touch = lambda t, pts: cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': pts})
        async def line_y(): return (await pg.locator('#chart').bounding_box())['y'] + await pg.evaluate(f"window.QLApp.candles.priceToCoordinate({price})") # the scale moves with the live price
        y = await line_y(); await touch('touchStart', [{'x': x, 'y': y}])
        for i in range(1, 7): await touch('touchMove', [{'x': x, 'y': y + i * 10}])
        await touch('touchEnd', []); check('a selected line is dragged with a finger, the PC follows', await until(pc, f"{price} !== {p0}"))
        await touch('touchStart', [{'x': x, 'y': (await line_y()) - 60}]); await touch('touchEnd', []); await pg.wait_for_timeout(200)
        check('a tap on empty space takes the selection off', await pg.evaluate("window.QLDraw.selectedId()") is None); p1 = await pg.evaluate(price)
        y = await line_y(); await touch('touchStart', [{'x': x, 'y': y}])
        for i in range(1, 5): await touch('touchMove', [{'x': x + i * 12, 'y': y + i * 6}])
        await touch('touchEnd', []); check('scrolling the chart from a line does not move the line', await pg.evaluate(price) == p1)
        # Fibonacci: two taps, or one stroke of the finger; every tool of the PC is in the list
        n = await pg.evaluate("window.QLDraw.tools().length"); await pg.click('.dtools .dgrp:nth-of-type(3) .dmore'); check('the phone has all the tools of the PC', n == await pc.evaluate("window.QLDraw.tools().length") and await pg.locator('.dfly-i').count() >= 6, n); await pg.click('.dfly [data-id="fib_retr"]')
        box = await pg.locator('#chart').bounding_box(); fx, fy = box['x'] + 60, box['y'] + 60; await pg.touchscreen.tap(fx, fy + 100); await pg.wait_for_timeout(150); await pg.touchscreen.tap(fx + 150, fy)
        fib = f"(d => d && d.pts.length === 2 && d.pts[0].p < d.pts[1].p)({LIST}.find(d => d.type === 'fib_retr'))"; check('Fibonacci by two taps on the phone is on the PC', await until(pg, fib) and await until(pc, fib)); await pg.wait_for_timeout(300); await shot(pg, 'fib')
        await pg.click('.dp-cfg'); await pg.wait_for_selector('.dset'); await shot(pg, 'fib-settings'); check('its settings fit the screen', await pg.evaluate("(() => { const r = document.querySelector('.dset').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()")); await pg.locator('.dset-f .dset-btn.pri').click()
        await pg.click('.dtools .dgrp:nth-of-type(2) .dmore'); await pg.click('.dfly [data-id="trend"]'); await touch('touchStart', [{'x': fx, 'y': fy + 40}])
        for i in range(1, 6): await touch('touchMove', [{'x': fx + i * 25, 'y': fy + 40 + i * 8}])
        await touch('touchEnd', []); tr = f"{LIST}.filter(d => d.type === 'trend').length === 2"; check('a trend line by one stroke is on the PC', await until(pc, tr))
        # the toolbar of the selected line, with a finger (a mouse click does not catch taps that fall through to the chart; the pause: a tap right after a stroke is not a click)
        sel = "window.QLDraw.selectedId()"; tid = await pg.evaluate(sel); await pg.wait_for_timeout(500); await pg.locator('.dp-lock').tap(); check('a tap on the toolbar keeps the line selected', bool(tid) and await until(pg, f"{sel} === '{tid}' && {LIST}.find(d => d.id === '{tid}').locked"))
        await pg.locator('.dp-del').tap(); gone = f"!{LIST}.some(d => d.id === '{tid}')"; check('the bin in the toolbar deletes the line on both', await until(pg, gone, 3) and await until(pc, gone, 3))
        # at the same time on both
        await asyncio.gather(pc.evaluate("window.QLDraw.add('vline', [{ t: window.QLApp.S.bars.at(-20).time, p: 1 }], {})"), pg.evaluate("window.QLDraw.add('vline', [{ t: window.QLApp.S.bars.at(-30).time, p: 1 }], {})"))
        two = f"{LIST}.filter(d => d.type === 'vline').length === 2"; check('edits made at once on both devices are merged', await until(pc, two) and await until(pg, two))
        await pc.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))"); await pc.wait_for_timeout(600); check('undo on the PC does not erase what came from the phone', await pg.evaluate(f"{LIST}.some(d => d.id === '{hid}')"))
        await pc.evaluate(f"window.QLDraw.remove('{hid}')"); check('a line deleted on the PC disappears from the phone', await until(pg, f"!{LIST}.some(d => d.id === '{hid}')"))
        # indicators
        await pg.click('#indBtn'); await pg.click('[data-eye="s1"]'); check('an indicator hidden on the phone is hidden on the PC', await until(pc, "window.QLApp.S.scripts.find(s => s.id === 's1').visible === false")); await shot(pg, 'on-chart')
        await pg.click('[data-eye="s1"]'); await until(pc, "window.QLApp.S.scripts.find(s => s.id === 's1').visible")
        await pc.evaluate("(() => { const s = window.QLApp.S.scripts.find(s => s.id === 's1'); s.inputs = { n: 5 }; s.style = { E: { color: '#ff00ff', width: 4 } }; window.QLApp.saveScripts(); })()")
        check("settings and colours from the PC reach the phone", await until(pg, "(s => s.inputs.n === 5 && s.style.E.width === 4 && !!s.result)(window.QLApp.S.scripts.find(s => s.id === 's1'))"))
        await pg.locator('.row', has_text='Phone ATR').locator('[data-menu]').click(); await pg.click('[data-a="del"]'); check('an indicator removed on the phone is removed on the PC', await until(pc, f"{names} === 'EMA PC'"))
        # a hidden script: its switch in the list is off and one tap shows it again
        await pg.click('#indBtn'); await pg.wait_for_selector('[data-src="lib:"]'); row = pg.locator('[data-src="lib:"]').first; nm = await row.get_attribute('data-n'); lib = pg.locator(f'[data-src="lib:"][data-n="{nm}"]'); mine_ = f"window.QLApp.S.scripts.find(s => s.name === {json.dumps(nm)})"
        await lib.tap(); await until(pg, f"!!{mine_}"); await pg.locator('.row:not([data-src])', has_text=nm).locator('[data-eye]').tap(); off = await lib.get_attribute('aria-checked') == 'false'; await lib.tap()
        check('a hidden script is off in the list, a tap shows it', off and await until(pg, f"!!({mine_} || {{}}).visible")); await lib.tap(); await until(pg, f"!{mine_}"); await pg.click('[data-x]')
        # watchlist
        await pg.click('#symBtn'); await pg.wait_for_selector('[data-w="ETHUSDT"]'); mine = await pg.inner_text('#symList'); await shot(pg, 'symbols'); await pg.fill('#q', 'SOLUSDT'); await pg.click('[data-w="SOLUSDT"]')
        check('the watchlist is common', 'Мой список' in mine and await until(pc, "(localStorage.getItem('ql.watchlist') || '').includes('SOLUSDT')")); await pg.click('[data-x]')
        # Panda from the phone, the phone loses the turn at once: her line is still on both charts
        await pg.click('[data-tab="panda"]'); await pg.fill('#prompt', 'Отметь уровни'); await pg.click('#sendBtn'); await pg.wait_for_timeout(300); await pg.evaluate("window.QLApp.S.turn.abort()")
        ag = f"{LIST}.filter(d => d.style.agent).length === 1"; check("Panda's level is on the phone and on the PC", await until(pg, ag, 20) and await until(pc, ag)); await until(pg, "!document.querySelector('.status')", 15)
        await pg.click('[data-tab="chart"]'); await pg.wait_for_timeout(500); await shot(pg, 'chart-phone'); await shot(pc, 'chart-pc')
        # the full report on the phone
        j = post('/api/validate', {'code': STRAT, 'symbol': 'BTCUSDT', 'interval': '15m', 'axes': [{'key': 'n', 'values': [6, 8, 10, 12, 14]}]}); rep = None
        for _ in range(60):
            if not j.get('ok') or j.get('state') != 'running': break
            await asyncio.sleep(0.5); j = json.load(urllib.request.urlopen(f"{PC}/api/validate/job/{j['id']}"))
        check('a validation ran', bool(j.get('report')), json.dumps(j, ensure_ascii=False)[:300])
        if j.get('report'):
            await pg.click('[data-tab="panda"]'); await pg.evaluate("r => { document.getElementById('msgs').append(window.QLValidate.chatCard(r)); }", j['report']); await pg.locator('.vd-card .st-chatbtn').last.click(); await pg.wait_for_selector('.vd-dlg'); await pg.wait_for_timeout(400); await shot(pg, 'report')
            check('the full report opens on the phone and fits', await pg.evaluate("(() => { const d = document.querySelector('.vd-dlg'), r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth && d.querySelector('.vd-gates') !== null && [...d.querySelectorAll('.ind-b > *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1); })()"))
            await pg.locator('.vd-dlg .ind-x').click()
        # a reload keeps everything
        want = await pc.evaluate(f"{LIST}.map(d => d.id).sort().join()"); await pc.reload(); await pg.reload(); await pg.wait_for_selector('#app:not(.hidden)'); ids = f"window.QLDraw && {LIST}.map(d => d.id).sort().join() === '{want}'"
        check('a reload keeps the chart on both', await until(pc, ids) and await until(pg, ids) and await until(pc, f"{names} === 'EMA PC,EMA phone'"))
        fresh = await (await b.new_context(viewport={'width': 1200, 'height': 800}, locale='ru-RU')).new_page(); await fresh.goto(PC); check('a new browser on the PC gets the same chart, not the starter EMA', await until(fresh, f"window.QLApp && window.QLApp.S.bars.length && {names} === 'EMA PC,EMA phone'"), await fresh.evaluate(names))
        check('no page errors', not errs, str(errs[:4])); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(ok)}/{len(ok)}'); sys.exit(0 if all(ok) else 1)
