#!/usr/bin/env python3
"""Broker switch in the browser: python3 tests/broker/ui.py
Two charts on XAUUSDm and a watchlist with EURUSDm at broker A; the fake terminal switches to broker B.
Expect: a choice dialog for gold (XAUUSD / XAUUSD_GB — nothing guessed), the watchlist moved to EURUSD, both charts on the
picked symbol with broker B prices, a toast naming both brokers, and the ⟳ reconnect button."""
import asyncio, json, os, subprocess, sys, tempfile, time, urllib.request, random
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
rows = []
def check(name, ok, msg=''):
    rows.append(bool(ok)); print(('✓' if ok else '✗'), name, '—', msg, flush=True)

async def main():
    home = tempfile.mkdtemp(); state = os.path.join(home, 'fake_mt5.json'); port = 39600 + random.randint(0, 90)
    json.dump({'account': 'A'}, open(state, 'w'))
    env = {**os.environ, 'PORT': str(port), 'QL_HOME': home, 'MT5': '1', 'MOCK': '0', 'QL_PYTHON': f"node {os.path.join(HERE, 'fake-bridge.mjs')}", 'FAKE_MT5_STATE': state, 'QL_MT5_POLL_MS': '1500'}
    srv = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    U = f'http://127.0.0.1:{port}'
    for _ in range(60):
        try: urllib.request.urlopen(U + '/api/config', timeout=1); break
        except Exception: time.sleep(0.4)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 1400, 'height': 820})
            await ctx.add_init_script("""if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
              localStorage.setItem('ql.onboard.done', '1'); localStorage.setItem('ql.symbol', '"XAUUSDM"'); localStorage.setItem('ql.interval', '"15m"');
              localStorage.setItem('ql.c1.symbol', '"XAUUSDM"'); localStorage.setItem('ql.c1.interval', '"15m"');
              localStorage.setItem('ql.watchlist', '["XAUUSDM","EURUSDM","BTCUSDT"]'); localStorage.setItem('ql.mc', '{"layout":"2h"}'); }""")
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(U + '/'); await pg.wait_for_timeout(5000)
            s0 = await pg.evaluate("[QLApp.S.symbol, QLApp.S.srcLabel, QLApp.S.bars.length && QLApp.S.bars.at(-1).close]")
            check('broker A: chart on XAUUSDM', s0[0] == 'XAUUSDM' and 'BrokerA' in s0[1] and abs(s0[2] - 2000) < 20, str(s0))
            vis = await pg.evaluate("!document.getElementById('mt5Re').classList.contains('hidden')")
            check('⟳ reconnect button shown', vis, 'visible' if vis else 'hidden')
            json.dump({'account': 'B'}, open(state, 'w'))
            await pg.evaluate("QLBroker.poll(), null")  # what the 15 s timer / window focus does
            dlg = None
            for _ in range(30):
                dlg = await pg.evaluate("(() => { const m = document.getElementById('modal'); return m && !m.classList.contains('hidden') ? [...m.querySelectorAll('.bk-c')].map(b => b.dataset.to) : null; })()")
                if dlg: break
                await pg.evaluate("QLBroker.poll(), null"); await pg.wait_for_timeout(500)
            check('choice dialog for gold, nothing guessed', dlg == ['XAUUSD', 'XAUUSD_GB'], str(dlg))
            where = await pg.evaluate("document.querySelector('.bk-from') && document.querySelector('.bk-from').textContent")
            check('dialog names where the symbol is used', where and 'XAUUSDM' in where and ('2' in where), (where or '')[:80])
            toast = await pg.evaluate("document.querySelector('.bk-toast') && document.querySelector('.bk-toast').innerText")
            check('toast: A → B', toast and 'BrokerA-Demo' in toast and 'BrokerB-Live' in toast, (toast or '').replace('\n', ' | ')[:120])
            await pg.screenshot(path='/tmp/broker_dialog.png')
            await pg.click('.bk-c[data-to="XAUUSD"]'); await pg.click('#bkDone'); await pg.wait_for_timeout(3000)
            s1 = await pg.evaluate("[QLApp.S.symbol, QLApp.S.srcLabel, QLApp.S.bars.length && QLApp.S.bars.at(-1).close]")
            check('main chart → XAUUSD at broker B', s1[0] == 'XAUUSD' and 'BrokerB' in s1[1] and abs(s1[2] - 3000) < 20, str(s1))
            c1 = await pg.evaluate("(() => { const f = document.querySelector('[data-cell=\"1\"] iframe'); const A = f && f.contentWindow.QLApp; return A ? [A.S.symbol, A.S.srcLabel, A.S.bars.length && A.S.bars.at(-1).close] : null; })()")
            check('second chart → XAUUSD at broker B', c1 and c1[0] == 'XAUUSD' and 'BrokerB' in c1[1] and abs(c1[2] - 3000) < 20, str(c1))
            wl = await pg.evaluate("localStorage.getItem('ql.watchlist')")
            check('watchlist moved, crypto kept', wl == '["XAUUSD","EURUSD","BTCUSDT"]', wl)
            await pg.screenshot(path='/tmp/broker_after.png')
            # app restarted with a chart symbol that only the other broker has (like a synthetic index)
            await pg.evaluate("localStorage.setItem('ql.symbol', '\"SYNTH 600\"'); localStorage.setItem('ql.watchlist', '[\"EURUSD\"]'); localStorage.setItem('ql.mc', '{\"layout\":\"1\"}')")
            await pg.reload(); await pg.wait_for_timeout(4000)
            t2 = None
            for _ in range(20):
                t2 = await pg.evaluate("[...document.querySelectorAll('.bk-toast')].map(x => x.innerText).join(' || ')")
                if t2: break
                await pg.wait_for_timeout(500)
            check('startup: symbol missing at this broker is reported', t2 and 'SYNTH 600' in t2 and 'BrokerB-Live' in t2, (t2 or '').replace('\n', ' | ')[:140])
            check('no page errors', not errs, '; '.join(errs)[:200])
            await b.close()
    finally:
        srv.kill()
    print(f"\n{sum(rows)}/{len(rows)} passed"); sys.exit(0 if all(rows) else 1)

asyncio.run(main())
