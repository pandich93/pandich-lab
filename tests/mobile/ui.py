#!/usr/bin/env python3
"""The phone page in a browser at 390 px (MOCK data): python3 tests/mobile/ui.py [--chrome PATH] [--shots DIR]
Code on the PC → sign-in → chart, an indicator, Panda (with a lost connection in the middle of a turn), an alert, «ПК не в сети» and back."""
import asyncio, os, signal, subprocess, sys, tempfile, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
CHROME, SHOTS = arg('--chrome', '/usr/bin/google-chrome'), arg('--shots', '')
PORT = 38500 + int(time.time()) % 90; MP = PORT + 100
ok = []
def check(name, cond, msg=''):
    ok.append(bool(cond)); print(('✓' if cond else '✗'), name, '' if cond else f'— {msg}')
home = tempfile.mkdtemp()
def boot(): return subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT), 'QL_MOBILE_PORT': str(MP), 'QL_HOME': home, 'MT5': '0', 'MOCK': '1', 'CLAUDE_BIN': os.path.join(ROOT, 'tests/mobile/fake-claude.sh')}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = boot()
WIDE = "(() => { const w = innerWidth; const bad = [...document.querySelectorAll('#app *, #login *, #sheet *')].filter(e => e.offsetParent && !e.closest('#chart,#tables,.md-tw,.md pre') && e.getBoundingClientRect().right > w + 1); return document.documentElement.scrollWidth <= w && !bad.length ? '' : (bad[0] ? bad[0].outerHTML.slice(0, 120) : 'page'); })()"
SMALL = "[...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.classList.contains('sw')).filter(b => { const r = b.getBoundingClientRect(); return r.height < 40 || r.width < 40; }).map(b => b.outerHTML.slice(0, 80)).join()"
async def until(pg, js, sec=20): # the page's CSP forbids eval, so wait_for_function cannot be used
    for _ in range(sec * 10):
        if await pg.evaluate(js): return
        await asyncio.sleep(0.1)
    raise TimeoutError(js)
async def main():
    global srv
    for _ in range(60):
        try: urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/config'); break
        except Exception: time.sleep(0.3)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); errs = []
        async def ctx_new(**k): c = await b.new_context(**k); c.set_default_timeout(12000); return c
        shot = lambda pg, n: pg.screenshot(path=os.path.join(SHOTS, n + '.png')) if SHOTS else asyncio.sleep(0)
        # PC: Settings → iPhone
        pc = await (await ctx_new(viewport={'width': 1440, 'height': 900}, locale='ru-RU')).new_page(); pc.on('pageerror', lambda e: errs.append('pc ' + str(e)))
        await pc.add_init_script("localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.onboard', 'done')")
        await pc.goto(f'http://127.0.0.1:{PORT}/'); await pc.wait_for_timeout(1500); await pc.click('#settingsBtn')
        await pc.click('[data-mob="enable"]', timeout=30000); await pc.click('[data-mob="code"]'); code = (await pc.inner_text('.st-code')).replace(' ', '')
        await pc.locator('.st-mob').scroll_into_view_if_needed(); await shot(pc, 'pc')
        lan = any(u for u in __import__('json').load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/mobile/state'))['urls'])
        check('the PC shows a 6-digit code' + (' and the address' if lan else ' (no home network here)'), len(code) == 6 and (not lan or f':{MP}' in await pc.inner_text('.st-mob')), code)
        # phone
        ctx = await ctx_new(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ru-RU', service_workers='block')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append('phone ' + str(e)))
        await pg.goto(f'http://127.0.0.1:{MP}/'); await pg.wait_for_selector('#login:not(.hidden)'); await shot(pg, 'login')
        check('sign-in fits 390 px', await pg.evaluate(WIDE) == '', await pg.evaluate(WIDE))
        await pg.fill('#code', '12'); await pg.click('#loginForm button'); check('a short code is explained', '6 цифр' in await pg.inner_text('#loginErr'))
        await pg.fill('#code', code); await pg.click('#loginForm button'); await pg.wait_for_selector('#app:not(.hidden)'); await until(pg, "document.getElementById('pxTxt').textContent !== '—'")
        await pg.wait_for_timeout(2600); check('the used code disappears on the PC and the phone is listed', await pc.locator('.st-code').count() == 0 and await pc.locator('[data-revoke]').count() == 1)
        await pg.click('[data-tf="1h"]'); await pg.wait_for_timeout(1000)
        check('timeframe switches', await pg.inner_text('.tfs .on') == '1h')
        await pg.click('#indBtn'); await pg.wait_for_selector('[data-src="lib:"]'); await pg.locator('[data-src="lib:"]').first.click(); await pg.wait_for_timeout(1500)
        await shot(pg, 'indicators'); check('indicator list fits 390 px', await pg.evaluate(WIDE) == '', await pg.evaluate(WIDE))
        await pg.click('[data-x]'); check('the indicator is on the chart', await pg.inner_text('#indN') == '1' and await pg.inner_text('#chartMsg') == '', await pg.inner_text('#chartMsg'))
        await pg.click('#symBtn'); await pg.fill('#q', 'eth'); await pg.click('[data-s="ETHUSDT"]'); await pg.wait_for_timeout(1200)
        check('symbol search', await pg.inner_text('#symTxt') == 'ETHUSDT' and await pg.inner_text('#pxTxt') != '—')
        # Panda, whole turn
        await pg.click('[data-tab="panda"]'); await shot(pg, 'panda-empty'); check('Panda start screen fits', await pg.evaluate(WIDE) == '', await pg.evaluate(WIDE))
        await pg.fill('#prompt', 'Собери EMA 20'); await pg.click('#sendBtn'); await pg.wait_for_selector('.msg.ai .md-t', timeout=30000); await pg.wait_for_selector('.status', state='detached')
        await pg.wait_for_timeout(500); await shot(pg, 'panda'); check('Panda answers, a wide table scrolls inside itself', await pg.evaluate(WIDE) == '' and await pg.locator('.card').count() == 2, await pg.evaluate(WIDE))
        await pg.locator('.card .btn').last.click(); await pg.wait_for_timeout(800); await shot(pg, 'chart'); check("Panda's script is on the chart with its table", await pg.locator('#tables .pt').count() == 1)
        # connection lost in the middle of a turn
        await pg.click('[data-tab="panda"]'); await pg.fill('#prompt', 'Ещё раз'); await pg.click('#sendBtn'); await until(pg, "document.querySelectorAll('.msg.ai').length === 3")
        await ctx.set_offline(True); await pg.wait_for_timeout(300); await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_selector('#offline:not(.hidden)', timeout=15000); await shot(pg, 'offline')
        await ctx.set_offline(False); await pg.wait_for_selector('#offline', state='hidden', timeout=15000); await until(pg, "document.querySelectorAll('.msg.ai').length === 4 && !document.querySelector('.status')")
        check('a turn survives a lost connection, nothing is doubled', await pg.locator('.msg.user').count() == 2, str(await pg.locator('.msg.user').count()))
        # signals
        await pg.click('[data-tab="sig"]'); await pg.click('#addAlert'); await pg.fill('#alP', '1234,5'); await shot(pg, 'alert-form'); await pg.click('#alF .btn'); await pg.wait_for_selector('[data-del]')
        check('alert is set (comma accepted)', '1234.5' in await pg.inner_text('#sig')); await shot(pg, 'signals')
        await pg.click('[data-k="alert"]'); await pg.wait_for_selector('[data-k="alert"][aria-checked="false"]')
        await pg.click('[data-del]'); await pg.click('[data-del]'); await pg.wait_for_selector('[data-del]', state='detached'); check('alert is switched off and deleted in two taps', True)
        small = ''
        for t in ('chart', 'panda', 'sig'): await pg.click(f'[data-tab="{t}"]'); small += await pg.evaluate(SMALL); check(f'{t}: no horizontal scroll', await pg.evaluate(WIDE) == '', await pg.evaluate(WIDE))
        check('buttons are at least 40 px', small == '', small)
        # the PC goes down and comes back
        srv.send_signal(signal.SIGTERM); srv.wait(); await pg.wait_for_selector('#offline:not(.hidden)', timeout=20000); srv = boot(); await pg.wait_for_selector('#offline', state='hidden', timeout=30000)
        check('«ПК не в сети» appears and goes away by itself', await pg.is_visible('#app'))
        await pg.evaluate("localStorage.setItem('ql.lang', 'en')"); await pg.reload(); await pg.wait_for_selector('#app:not(.hidden)'); left = ''
        for t in ('chart', 'panda', 'sig'): await pg.click(f'[data-tab="{t}"]'); await pg.wait_for_timeout(500); left += await pg.evaluate("[...document.querySelectorAll('#app *')].filter(e => e.offsetParent && !e.children.length && !e.closest('[data-noi18n],.msg,.card') && /[А-Яа-я]/.test(e.textContent)).map(e => e.textContent).join('|')")
        check('English interface has no Russian left', left == '', left)
        # HTTPS / localhost: the shell opens without the PC
        sw = await ctx_new(viewport={'width': 390, 'height': 844}); sp = await sw.new_page(); await sp.goto(f'http://localhost:{MP}/'); await sp.evaluate('navigator.serviceWorker.ready.then(() => 1)')
        srv.send_signal(signal.SIGTERM); srv.wait(); await sp.reload(); await sp.wait_for_selector('#offline:not(.hidden)', timeout=20000); check('over a secure address the icon opens to «ПК не в сети» with the PC off', True)
        check('no page errors', not errs, str(errs[:3])); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(ok)}/{len(ok)}'); sys.exit(0 if all(ok) else 1)
