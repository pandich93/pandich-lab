#!/usr/bin/env node
// Auto-search: node tests/search/run.mjs — unit checks of search.mjs + a full search driven by a stand-in Claude Code (MOCK data).
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { splitBars, evaluate, gates, closeness, holdCriteria, normCriteria, brief } from '../../search.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const rows = [], check = (name, ok, msg) => { rows.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ── unit ──
{
  const bars = Array.from({ length: 1000 }, (_, i) => ({ openTime: (1e9 + i * 3600) * 1000, closeTime: (1e9 + i * 3600 + 3599) * 1000 }));
  const sp = splitBars(bars, 0.7);
  check('split 70/30 at a bar boundary', sp.cut === 700 && sp.holdFrom === 1e9 + 700 * 3600 && sp.devTo === sp.holdFrom, JSON.stringify(sp));
  const days = [...new Set(bars.map(b => Math.floor(b.openTime / 86400000)))];
  const tr = [{ et: 1e9 + 3600, xt: 1e9 + 7200, size: 1, ep: 100, xp: 102, profit: 2 }, { et: 1e9 + 800 * 3600, xt: 1e9 + 801 * 3600, size: 1, ep: 100, xp: 99, profit: -1 }, { et: 1e9 + 699 * 3600, xt: 1e9 + 702 * 3600, size: 1, ep: 100, xp: 101, profit: 1 }];
  const dev = evaluate(tr, { from: sp.devFrom, to: sp.holdFrom, costs: { spread: 0.5 }, days, ann: 252, capital: 1000 });
  const hold = evaluate(tr, { from: sp.holdFrom, to: sp.holdTo, entryFrom: sp.holdFrom, costs: { spread: 0.5 }, days, ann: 252, capital: 1000 });
  check('development window: costs charged, trades exiting in the held-out part excluded', dev.m.n === 1 && Math.abs(dev.m.net - 1.5) < 1e-9, `n ${dev.m.n}, net ${dev.m.net}`);
  check('held-out window: only trades entered there (no straddling trade)', hold.m.n === 1 && Math.abs(hold.m.net + 1.5) < 1e-9, `n ${hold.m.n}, net ${hold.m.net}`);
  const c = normCriteria({}), g = gates({ pf: 1.1, ddPct: 10, trades: 150, sharpe: 1, win: 40, net: 5 }, c);
  check('defaults PF ≥ 1.3, DD ≤ 25%, trades ≥ 100, Sharpe ≥ 0.8, net > 0; trades checked first', g[0].k === 'trades' && g.find(x => x.k === 'pf').ok === false && g.filter(x => x.ok).length === 4, g.map(x => (x.ok ? '✓' : '✗') + x.text).join(' | '));
  check('closeness ranks a near miss', closeness(g) > 90 && closeness(gates({ pf: 0.5, ddPct: 80, trades: 20, sharpe: -1, net: -5 }, c)) < 40, `${closeness(g)}`);
  check('held-out trade minimum scales with its share', holdCriteria(c).trades === 43, `trades ≥ ${holdCriteria(c).trades}`);
  const S = { id: 'sX', task: 'trend on gold', symbol: 'XAUUSD', interval: '1h', direction: 'both', limits: { minutes: 60, attempts: 40 }, criteria: c, devShare: 0.7, holdLooks: 2, state: 'paused', elapsedMs: 0,
    bars: { devBars: 700, devFrom: sp.devFrom, devTo: sp.devTo }, attempts: [{ n: 1, title: 'Breakout: a', logic: 'x', family: 'breakout', dev: {}, gates: g, score: 93, stage: 'hold-fail' }, { n: 2, title: 'RSI: b', logic: 'y', family: 'rsi', dev: {}, gates: g, score: 50, stage: 'dev-fail', fail: 'PF 1.10 (≥ 1.30)' }] };
  const B = brief(S);
  check('brief: budget, held-out openings, near misses, no held-out numbers', /attempt 3 of 40/.test(B) && /Held-out openings used: 2\/5/.test(B) && /HELD-OUT: FAILED/.test(B) && !/hold\.|holdGates/.test(B), B.split('\n').slice(4, 6).join(' / '));
}

// ── a whole search on MOCK data with a stand-in Claude Code ──
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-search-')), port = 39500 + Math.floor(Math.random() * 90), log = path.join(home, 'fake.log');
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: '/bin/false', CLAUDE_BIN: path.join(HERE, 'fake-claude-search.sh'), FAKE_LOG: log }, stdio: 'ignore' });
const U = `http://127.0.0.1:${port}`, get = p => fetch(U + p).then(r => r.json()), post = (p, b) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await wait(300); }
  const cat = await get('/api/search');
  check('catalog of criteria', cat.ok && cat.criteria.pf && cat.holdMax === 5 && cat.devShare === 0.7, Object.keys(cat.criteria || {}).join(','));
  // loose criteria so that every attempt passes development → the held-out cap must stop at 5 openings
  const st = await post('/api/search/start', { task: 'EMA crosses', symbol: 'BTCUSDT', interval: '15m', minutes: 30, attempts: 8, stopOnPass: false, telegram: false, bars: 5000,
    criteria: { pf: 0.01, ddPct: 100000, trades: 5, sharpe: -100, net: '' } });
  check('search started', st.ok, st.ok ? st.search.id : st.error);
  const id = st.search && st.search.id; let S;
  for (let i = 0; i < 400; i++) { S = (await get(`/api/search/${id}`)).search; if (S && ['done', 'stopped', 'error', 'limit'].includes(S.state)) break; await wait(1000); }
  const f = S.funnel, fake = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  check('search finished on the attempt budget', S.state === 'done' && S.stopReason === 'attempts' && f.attempts === 8, `${S.state}/${S.stopReason}, attempts ${f.attempts}, turns ${S.turns}`);
  check('charts/history refused inside a search turn', /Auto-search turn: only `node ql.mjs attempt/.test(fake), (fake.split('== context')[1] || '').trim().split('\n')[0].slice(0, 90));
  check(`${3} attempts per turn: the 4th refused`, /3 attempts per turn/.test(fake), (fake.match(/.*attempts per turn.*/) || ['no refusal'])[0].slice(0, 80));
  check('held-out data opened at most 5 times', S.holdLooks === 5 && f.holdSpent >= 1, `openings ${S.holdLooks}, used-up ${f.holdSpent}, held-out pass ${f.holdPass}, fail ${f.holdFail}, repaint ${f.repaint}`);
  const v = S.attempts.find(a => a.validation);
  check('finalist validated with every attempt in the deflation', v && v.validation.trials >= S.attempts.length, v ? `#${v.n}: ${v.validation.verdict.title}, trials ${v.validation.trials}, CPCV ${v.validation.cpcv ? 'yes' : 'no'}` : 'no finalist');
  const code = await get(`/api/search/${id}/code/1`), rep = v ? await get(`/api/search/${id}/report/${v.n}`) : {};
  check('code and report of an attempt', code.ok && /strategy\(/.test(code.code) && (!v || (rep.ok && rep.report.verdict)), `code ${code.ok}, report ${rep.ok}`);
  const del = await post(`/api/search/${id}/delete`);
  check('delete a finished search', del.ok && !(await get(`/api/search/${id}`)).ok, 'gone');
} catch (e) { check('test ran', false, e.stack); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
