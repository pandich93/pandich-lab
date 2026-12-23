#!/usr/bin/env python3
"""Working with an indicator on the phone (MOCK data): python3 tests/mobile/pine.py [--chrome PATH] [--shots DIR]
Its menu on the chart, settings with live preview, the Pine editor (typing, suggestions, errors, saving), chart types, «＋» at the crosshair, pictures for Panda."""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
CHROME, SHOTS = arg('--chrome', '/usr/bin/google-chrome'), arg('--shots', '')
PORT = 38800 + int(time.time()) % 90; MP = PORT + 100; PC = f'http://127.0.0.1:{PORT}'; home = tempfile.mkdtemp()
ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print(('✓' if cond else '✗'), name, '' if cond else f'— {msg}')
srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(MP), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'CLAUDE_BIN': os.path.join(ROOT, 'tests/mobile/fake-claude.sh')}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def post(p, b): return json.load(urllib.request.urlopen(urllib.request.Request(PC + p, json.dumps(b).encode(), {'content-type': 'application/json'})))
async def until(pg, js, sec=10): # the page's CSP forbids eval, so wait_for_function cannot be used
    for _ in range(sec * 10):
        if await pg.evaluate(js): return True
        await asyncio.sleep(0.1)
    return False
CODE = '//@version=6\nindicator("Band", overlay = true)\nn = input.int(20, "Период", minval = 2)\nk = input.float(1.5, "Сдвиг", step = 0.5)\nsrc = input.source(close, "Источник")\non = input.bool(true, "Вторая линия")\nc = input.color(color.orange, "Цвет")\ne = ta.ema(src, n)\nplot(e, "Линия", color = c)\nplot(on ? e + k * ta.atr(14) : na, "Верх", color = color.aqua)\nbarcolor(close > e ? color.new(color.lime, 0) : na)\n'
SC = "window.QLApp.S.scripts[0]"
FITS = "(q => { const r = document.querySelector(q).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth; })"
SMALL = "[...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.classList.contains('sw')).filter(b => { const r = b.getBoundingClientRect(); return r.height < 40 || r.width < 40; }).map(b => b.outerHTML.slice(0, 90)).join()"
async def main():
    for _ in range(60):
        try: urllib.request.urlopen(PC + '/api/config'); break
        except Exception: time.sleep(0.3)
    post('/api/mobile/enable', {}); code = post('/api/mobile/code', {})['code']['value']; post('/api/scripts/save', {'name': 'Band', 'code': CODE})
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); errs = []
        ctx = await b.new_context(viewport={'width': 390, 'height': 760}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ru-RU', service_workers='block'); ctx.set_default_timeout(8000)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); shot = lambda n: pg.screenshot(path=os.path.join(SHOTS, n + '.png')) if SHOTS else asyncio.sleep(0)
        await pg.goto(f'http://127.0.0.1:{MP}/'); await pg.fill('#code', code); await pg.click('#loginForm button'); await pg.wait_for_selector('#app:not(.hidden)'); await until(pg, 'window.QLApp.S.bars.length > 0')
        # from the list to the chart, the menu on the chart
        await pg.tap('#indBtn'); await pg.wait_for_selector('#indQ'); await pg.fill('#indQ', 'band'); found = await pg.locator('[data-f]').count(); check('indicator search', 0 < found < 6 and await pg.input_value('#indQ') == 'band', found); await shot('list')
        await pg.tap('[data-src="my:"]'); check('a saved script is on the chart', await until(pg, f"{SC} && !!{SC}.result")); await pg.tap('[data-x]')
        await pg.tap('#legend button'); await shot('menu'); check('its name on the chart opens the menu', await pg.locator('.row.act').count() >= 6); await pg.tap('[data-a="cfg"]'); await pg.wait_for_selector('.ind-set')
        # settings
        await shot('settings'); check('settings fit under the chart', await pg.evaluate(FITS + "('.ind-dlg')") and (await pg.locator('.ind-dlg').bounding_box())['y'] > 250); small = await pg.evaluate(SMALL)
        await pg.locator('[data-st="1"]').first.tap(); check('＋ changes a number and the chart follows', await until(pg, f"{SC}.inputs.n === 21 && !!{SC}.result"))
        for _ in range(4): await pg.locator('[data-stk="1"][data-st="-1"]').tap()
        check('a negative value without a keyboard', await until(pg, f"{SC}.inputs.k === -0.5"))
        await pg.locator('.ind-num').first.fill('9'); await pg.locator('.ind-bool input').first.tap(); check('typing and a switch', await until(pg, f"{SC}.inputs.n === 9 && {SC}.inputs.on === false"))
        await pg.tap('[data-t="style"]'); await pg.tap('[data-pc="0"]'); await pg.tap('[data-c="#E91E63"]'); await shot('style'); check('colour of a line', await pg.evaluate(f"{SC}.style['Линия'].color.startsWith('#E91E63')"), await pg.evaluate(f"JSON.stringify({SC}.style)")); small += await pg.evaluate(SMALL)
        await pg.tap('[data-t="inputs"]'); await pg.tap('.ind-btn[data-a="ok"]'); saved = json.load(urllib.request.urlopen(PC + '/api/shared?since=0')); await pg.wait_for_timeout(700); saved = json.load(urllib.request.urlopen(PC + '/api/shared?since=0'))['keys']['scripts']['items'][0]
        check('settings are on the PC', saved['inputs'].get('n') == 9 and saved['style']['Линия']['color'].startswith('#E91E63'), json.dumps(saved.get('inputs')))
        await pg.tap('#legend button'); await pg.tap('[data-a="cfg"]'); await pg.wait_for_selector('.ind-set'); await pg.locator('[data-st="1"]').first.tap(); await until(pg, f"{SC}.inputs.n === 10"); await pg.tap('.ind-btn[data-a="cancel"]'); check('Cancel puts the values back', await until(pg, f"{SC}.inputs.n === 9 && !!{SC}.result"))
        # editor
        await pg.tap('#legend button'); await pg.tap('[data-a="code"]'); await pg.wait_for_selector('#editor:not(.hidden)'); await pg.wait_for_timeout(300); await shot('editor')
        same = "(() => { const t = document.querySelector('.ed-c textarea'), p = document.querySelector('.ed-c pre'); return p.textContent === t.value + '\\n' && Math.abs(t.clientWidth - p.offsetWidth) <= 1 && t.scrollHeight <= p.offsetHeight + 1; })()"
        check('the code opens, coloured text lies under the typed one', await pg.input_value('.ed-c textarea') == CODE and await pg.evaluate(same) and await pg.evaluate(FITS + "('#editor')")); small += await pg.evaluate(SMALL)
        end = "(() => { const t = document.querySelector('.ed-c textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()"
        await pg.evaluate(end); await pg.keyboard.type('plot(ta.sm'); await until(pg, "!!document.querySelector('.sg[data-w=\"sma\"]')"); await shot('suggest'); await pg.tap('.sg[data-w="sma"]'); await pg.keyboard.type('close, 50'); v = await pg.input_value('.ed-c textarea')
        check('a suggestion completes the word with brackets', v.endswith('plot(ta.sma(close, 50)'), v[-40:]); await pg.keyboard.press('End'); await pg.locator('.ed-keys [data-s="[]"]').tap(); await pg.tap('[data-e="undo"]'); v = await pg.input_value('.ed-c textarea'); check('undo', v.endswith('close, 50)'), v[-20:])
        await pg.keyboard.type(')\nif close > open'); await pg.keyboard.press('Enter'); await pg.keyboard.type('x'); v = await pg.input_value('.ed-c textarea'); check('Enter after if makes an indent', v.endswith('if close > open\n    x'), repr(v[-30:]))
        for _ in range(23): await pg.keyboard.press('Backspace')
        await pg.keyboard.type('\nplot(nope(close))'); await pg.tap('[data-e="run"]'); await pg.wait_for_selector('.ed-err:not(.hidden)'); await shot('error'); line = await pg.get_attribute('[data-e="line"]', 'data-n'); lines = (await pg.input_value('.ed-c textarea')).split('\n')
        check('an error shows its line, the chart keeps the working version', 'nope' in lines[int(line) - 1] and await pg.evaluate(f"!!{SC}.result && !{SC}.code.includes('nope')"), line); await pg.tap('[data-e="line"]'); check('the jump selects it', 'nope' in await pg.evaluate("getSelection().toString() || (t => t.value.slice(t.selectionStart, t.selectionEnd))(document.querySelector('.ed-c textarea'))"))
        # leaving in the middle does not lose the text
        await pg.reload(); await pg.wait_for_selector('#app:not(.hidden)'); await until(pg, f"{SC} && !!{SC}.result"); await pg.tap('#legend button'); await pg.tap('[data-a="code"]'); check('unfinished code survives a reload', 'nope' in await pg.input_value('.ed-c textarea'))
        await pg.fill('.ed-c textarea', CODE.replace('"Band"', '"Band 2"') + 'plot(ta.sma(close, 50), "SMA")\n'); await pg.tap('[data-e="run"]'); check('a run updates the script and shows the chart', await until(pg, f"document.querySelector('#editor').classList.contains('hidden') && {SC}.code.includes('Band 2') && {SC}.result.series.length === 3") and await pg.evaluate('window.QLApp.S.scripts.length') == 1 and await pg.evaluate(f'{SC}.inputs.n') == 9)
        await pg.tap('#legend button'); await pg.tap('[data-a="code"]'); await pg.tap('[data-e="save"]'); await pg.fill('#edName', 'Band phone'); await pg.tap('#edSave .btn'); await pg.wait_for_selector('#sheet', state='hidden')
        files = [x['name'] for x in json.load(urllib.request.urlopen(PC + '/api/scripts'))]; check('saved as a file on the PC', 'Band phone' in files and 'Band' in files, files)
        await pg.tap('[data-e="files"]'); await pg.wait_for_selector('[data-i]'); await shot('files'); await pg.tap('[data-new]'); await pg.tap('[data-e="run"]'); check('a new script is added next to the first', await until(pg, 'window.QLApp.S.scripts.length === 2 && window.QLApp.S.scripts.every(s => s.result)'))
        await pg.tap('#legend button:nth-child(2)'); await pg.tap('[data-a="ask"]'); check('«Изменить с Panda» picks the script', await pg.locator('.pick').count() == 1 and await pg.is_visible('#scPanda'))
        # pictures for Panda
        await pg.tap('#attBtn'); await pg.tap('[data-a="shot"]'); await pg.wait_for_selector('.pic img'); bright = await pg.evaluate("(() => { const i = document.querySelector('.pic img'), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = i.naturalWidth; c.height = i.naturalHeight; g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) n += d[k + 1] > 120; return [c.width, c.height, n / d.length * 400]; })()"); check('the snapshot shows the chart', bright[1] > 500 and bright[2] > 0.5, bright); small += await pg.evaluate(SMALL); await shot('panda'); req = {}
        pg.on('request', lambda r: req.update(json.loads(r.post_data)) if r.url.endswith('/api/chat') else None); await pg.fill('#prompt', 'Что здесь?'); await pg.tap('#sendBtn'); await pg.wait_for_selector('.status', state='detached', timeout=20000)
        check('the snapshot and the picked script go to Panda', len(req.get('images', [])) == 1 and req['images'][0]['dataUrl'].startswith('data:image/jpeg') and req['activeScript']['name'] == await pg.evaluate("'Мой индикатор'"), json.dumps(req.get('activeScript'))[:100])
        # chart view
        await pg.tap('[data-tab="chart"]'); await pg.tap('[data-more]'); await shot('view'); small += await pg.evaluate(SMALL); bad = []
        for t in ('hollow', 'bars', 'ha', 'line', 'step', 'area', 'columns', 'candles'): await pg.tap(f'[data-vct="{t}"]'); bad += [t] if await pg.evaluate('window.QLApp.S.chartType') != t else []
        await pg.tap('[data-vsc="1"]'); await pg.tap('[data-vsc="0"]'); await pg.tap('[data-vtf="30m"]'); check('chart types, scale, any timeframe', not bad and await until(pg, "window.QLApp.S.interval === '30m' && window.QLApp.S.bars.length > 0"), bad)
        # crosshair
        box = await pg.locator('#chart').bounding_box(); x, y = box['x'] + 120, box['y'] + 220; cdp = await ctx.new_cdp_session(pg); touch = lambda t, pts: cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': pts}); await pg.wait_for_timeout(600)
        await touch('touchStart', [{'x': x, 'y': y}]); await pg.wait_for_timeout(700); await touch('touchMove', [{'x': x + 4, 'y': y + 6}]); await touch('touchEnd', []); await pg.wait_for_timeout(300); await shot('cross')
        check('a long press shows the bar and «＋»', 'O ' in await pg.inner_text('#ohlc') and await pg.is_visible('#plusBtn')); n = await pg.evaluate('window.QLDraw.list().length'); await pg.tap('#plusBtn'); await pg.tap('[data-a="ln"]'); check('a line at that price', await pg.evaluate('window.QLDraw.list().length') == n + 1)
        await pg.wait_for_timeout(400); await pg.touchscreen.tap(x, y + 120); await pg.wait_for_timeout(600); await touch('touchStart', [{'x': x, 'y': y + 60}]); await pg.wait_for_timeout(700); await touch('touchEnd', []); await pg.wait_for_timeout(300); await pg.tap('#plusBtn'); await pg.tap('[data-a="al"]'); price = float(await pg.input_value('#alP')); await pg.tap('#alF .btn'); await pg.wait_for_selector('#sheet', state='hidden')
        al = json.load(urllib.request.urlopen(PC + '/api/alerts')); al = al if isinstance(al, list) else al.get('alerts', al.get('list', [])); check('an alert at that price', any(abs(float(a['price']) - price) < 0.02 for a in al), str(al)[:200])
        # checks from the menu
        await pg.tap('#legend button'); await pg.tap('[data-a="rp"]'); await pg.wait_for_timeout(1200); await shot('repaint'); check('the repaint check opens', await pg.locator('.ind-ov, .rp-dlg').count() >= 1)
        # English: the same windows without Russian
        await pg.evaluate("localStorage.setItem('ql.lang', 'en')"); await pg.reload(); await pg.wait_for_selector('#app:not(.hidden)'); await until(pg, f"{SC} && !!{SC}.result"); await pg.tap('[data-tab="chart"]'); left = ''
        RU = "[...document.querySelectorAll('body *')].filter(e => e.offsetParent && !e.children.length && !e.closest('[data-noi18n],.msg,.card,#legend,textarea') && /[А-Яа-я]/.test(e.textContent)).map(e => e.textContent).join(' | ')"
        await pg.tap('[data-more]'); left += await pg.evaluate(RU); await pg.tap('[data-x]'); await pg.tap('#legend button'); left += await pg.evaluate(RU); await pg.tap('[data-a="cfg"]'); await pg.wait_for_timeout(300); left += await pg.evaluate(RU); await pg.tap('.ind-btn[data-a="cancel"]')
        await pg.tap('#legend button'); await pg.tap('[data-a="code"]'); await pg.wait_for_timeout(300); left += await pg.evaluate(RU); await pg.tap('[data-e="save"]'); left += await pg.evaluate(RU); await pg.tap('[data-x]'); await pg.tap('[data-e="files"]'); await pg.wait_for_selector('[data-i]'); left += await pg.evaluate(RU); await pg.tap('[data-x]'); await pg.tap('[data-e="close"]'); await pg.tap('#indBtn'); await pg.wait_for_selector('#indQ')
        left += await pg.evaluate(RU.replace("!e.closest('", "!e.closest('[data-src],")); check('English has no Russian left', left == '', left[:300])
        check('buttons are at least 40 px', small == '', small); check('no page errors', not errs, str(errs[:4])); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(ok)}/{len(ok)}'); sys.exit(0 if ok and all(ok) else 1)
