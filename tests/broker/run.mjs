#!/usr/bin/env node
// Broker switch test: node tests/broker/run.mjs — a stand-in MT5 bridge (fake-bridge.mjs) switches from broker A to broker B
// while the app runs. Checks: the switch is noticed, MT5 caches and aliases are dropped, the time offset is re-detected,
// an ambiguous symbol is not guessed, server-side alerts move on the user's choice, forward tests stop and do not resume
// on the other broker, and the ⟳ reconnect notices a switch back.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-broker-')), stateF = path.join(home, 'fake_mt5.json'), port = 39700 + Math.floor(Math.random() * 90);
const setAcc = a => fs.writeFileSync(stateF, JSON.stringify({ account: a }));
setAcc('A');
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '1', MOCK: '0', QL_PYTHON: `${process.execPath} ${path.join(HERE, 'fake-bridge.mjs')}`, FAKE_MT5_STATE: stateF, QL_MT5_POLL_MS: '1500' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
const U = `http://127.0.0.1:${port}`, rows = [];
const check = (name, ok, msg) => { rows.push(ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
const get = p => fetch(U + p).then(r => r.json()), post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
const wait = ms => new Promise(r => setTimeout(r, ms));
const STRAT = '//@version=6\nstrategy("fw", overlay=true)\nf = ta.ema(close, 3)\ns = ta.ema(close, 8)\nif ta.crossover(f, s)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(f, s)\n    strategy.close("L")\n';
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(300); }
  let st; for (let i = 0; i < 30; i++) { st = await get('/api/mt5/state'); if (st.ready) break; await wait(300); }
  check('connected to broker A', st.ready && st.server === 'BrokerA-Demo' && st.epoch === 0 && st.offsetHours === 2, `${st.server}, epoch ${st.epoch}, offset ${st.offsetHours}h`);
  const k1 = await get('/api/klines?symbol=XAUUSDM&interval=15m&limit=200');
  check('broker A gold', k1.bars && Math.abs(k1.bars.at(-1).close - 2000) < 20 && /BrokerA/.test(k1.srcLabel), `${k1.srcLabel}, last ${k1.bars && k1.bars.at(-1).close.toFixed(1)}`);
  const al = await post('/api/alerts/save', { symbol: 'XAUUSDM', price: 2100, cond: 'cross_up' }), al2 = await post('/api/alerts/save', { symbol: 'EURUSDM', price: 1.3, cond: 'cross_up' });
  const fw = await post('/api/forward/start', { code: STRAT, symbol: 'XAUUSDM', interval: '15m', name: 'fw-A', telegram: false });
  check('alerts + forward test on broker A', al.ok && al2.ok && fw.ok, fw.ok ? `forward ${fw.test.id}` : fw.error);

  setAcc('B'); // the user logs the terminal into another broker
  for (let i = 0; i < 30; i++) { st = await get('/api/mt5/state'); if (st.epoch === 1) break; await wait(300); }
  const ch = st.change || {};
  check('switch noticed by polling', st.epoch === 1 && st.server === 'BrokerB-Live' && ch.from && ch.from.server === 'BrokerA-Demo', `epoch ${st.epoch}, ${ch.from && ch.from.server} → ${st.server}`);
  check('time offset re-detected', st.offsetHours === 3 && st.offsetKnown, `${st.offsetHours}h`);
  check('unambiguous alert moved (EURUSDm → EURUSD)', (ch.mapped || []).some(x => x.from === 'EURUSDM' && x.to === 'EURUSD'), JSON.stringify(ch.mapped));
  check('ambiguous gold not guessed', (ch.ambiguous || []).some(x => x.symbol === 'XAUUSDM' && x.candidates.map(c => c.name).join() === 'XAUUSD,XAUUSD_GB'), JSON.stringify((ch.ambiguous || []).map(x => [x.symbol, x.candidates.map(c => c.name)])));
  check('forward test stopped', (ch.forwards || []).includes('fw-A'), JSON.stringify(ch.forwards));
  const k2 = await get('/api/klines?symbol=XAUUSDM&interval=15m&limit=200');
  check('old gold name → asks, no stale bars', !k2.bars && /похожих несколько: XAUUSD, XAUUSD_GB/.test(k2.error || ''), (k2.error || `bars ${k2.bars && k2.bars.at(-1).close}`).slice(0, 110));
  const mp = await post('/api/mt5/map', { symbols: ['EURUSDM', 'XAUUSDM', 'BTCUSDT', 'NAS100'] });
  check('map: mapped / ambiguous / Binance / missing', mp.items.map(x => x.status).join() === 'mapped,ambiguous,same,missing', mp.items.map(x => `${x.symbol}:${x.status}${x.to ? '→' + x.to : ''}`).join(' '));
  const pick = await post('/api/mt5/alias', { from: 'XAUUSDM', to: 'XAUUSD' }), bad = await post('/api/mt5/alias', { from: 'XAUUSDM', to: 'XAUUSDZZ' });
  const alerts = (await get('/api/alerts')).alerts.map(a => a.symbol).sort().join();
  check('user choice moves the alert; unknown target refused', pick.ok && pick.moved.alerts === 1 && !bad.ok && alerts === 'EURUSD,XAUUSD', `${alerts}; bad: ${bad.error}`);
  const k3 = await get('/api/klines?symbol=XAUUSDM&interval=15m&limit=200');
  check('old name now opens broker B gold', k3.bars && Math.abs(k3.bars.at(-1).close - 3000) < 20 && /BrokerB/.test(k3.srcLabel), `${k3.srcLabel}, last ${k3.bars && k3.bars.at(-1).close.toFixed(1)}`);
  const rs = await post(`/api/forward/${fw.test.id}/resume`);
  check('forward test does not resume on the other broker', !rs.ok && /BrokerA-Demo/.test(rs.error || ''), (rs.error || 'resumed!').slice(0, 90));

  setAcc('A'); // back to A, then the ⟳ button
  await post('/api/mt5/reconnect');
  st = await get('/api/mt5/state');
  check('⟳ reconnect notices the switch back', st.epoch >= 2 && st.server === 'BrokerA-Demo' && st.offsetHours === 2, `epoch ${st.epoch}, ${st.server}, ${st.offsetHours}h`);
  const rs2 = await post(`/api/forward/${fw.test.id}/resume`);
  check('forward test resumes on its own broker', rs2.ok, rs2.ok ? 'running' : rs2.error);
  const logl = out.split('\n').filter(l => /account changed/.test(l));
  check('one log line per switch, login masked', logl.length >= 2 && logl.every(l => /#…\d{3}\b/.test(l) && !/11111111|22222222/.test(l)), logl[0] ? logl[0].slice(0, 160) : 'no line');
  // the app is closed, the user switches the terminal, the app starts again: the last account is kept on disk
  srv.kill(); await wait(500); setAcc('B');
  const srv2 = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port + 1), QL_HOME: home, MT5: '1', MOCK: '0', QL_PYTHON: `${process.execPath} ${path.join(HERE, 'fake-bridge.mjs')}`, FAKE_MT5_STATE: stateF, QL_MT5_POLL_MS: '1500' }, stdio: 'ignore' });
  try {
    const U2 = `http://127.0.0.1:${port + 1}`;
    for (let i = 0; i < 60; i++) { try { if ((await fetch(U2 + '/api/config')).ok) break; } catch { /* starting */ } await wait(300); }
    let s2; for (let i = 0; i < 30; i++) { s2 = await fetch(U2 + '/api/mt5/state').then(r => r.json()); if (s2.ready) break; await wait(300); }
    check('switch while the app was closed is noticed at start', s2.epoch === 1 && s2.change && s2.change.from.server === 'BrokerA-Demo' && s2.server === 'BrokerB-Live', `epoch ${s2.epoch}, ${s2.change && s2.change.from.server} → ${s2.server}`);
  } finally { srv2.kill(); }
} catch (e) { check('test ran', false, e.stack); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
