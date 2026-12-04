#!/usr/bin/env node
// Bar Replay leak test: node tests/agent/replay.mjs — a chat turn in Replay mode with a stand-in Claude Code that runs Panda's
// commands; context/bars/run must end at the cursor, tests must be blocked. Starts its own server on MOCK data.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const port = 39500 + Math.floor(Math.random() * 400), home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-replay-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: process.env.QL_PYTHON || '/bin/false', CLAUDE_BIN: path.join(HERE, 'fake-claude.sh') }, stdio: 'ignore' });
const U = `http://127.0.0.1:${port}`, rows = [];
const check = (name, ok, msg) => { rows.push(ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 500)); }
  const k = await (await fetch(`${U}/api/klines?symbol=BTCUSDT&interval=15m`)).json();
  const cur = k.bars[k.bars.length - 300].time, curIso = new Date(cur * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const r = await fetch(U + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'replay-test', text: 'что на графике?', mode: 'look', symbol: 'BTCUSDT', interval: '15m', replayUntil: cur }) });
  const txt = await r.text(); const reply = txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l.replace(/^data: /, '')); } catch { return null; } }).filter(Boolean).map(e => e.text || e.delta || '').join('');
  const sec = name => (reply.split('== ' + name)[1] || '').split('\n== ')[0];
  const isoMax = t => (t.match(/\d{4}-\d\d-\d\d[ T]\d\d:\d\d/g) || []).sort().pop() || '';
  check('context ends at the cursor', sec('context').includes('BAR REPLAY') && isoMax(sec('context')) <= curIso, `latest time in context ${isoMax(sec('context'))}, cursor ${curIso}`);
  check('bars end at the cursor', isoMax(sec('bars')).replace('T', ' ') <= curIso && isoMax(sec('bars')) !== '', `latest bar ${isoMax(sec('bars'))}`);
  check('run sees only revealed bars', /ran on \d+ bars/.test(sec('run+repaint')) && +(sec('run+repaint').match(/ran on (\d+) bars/) || [])[1] <= k.bars.length - 299, (sec('run+repaint').match(/ran on \d+ bars/) || ['no run line'])[0]);
  check('validate blocked during Replay', /Bar Replay is on/.test(sec('validate')), sec('validate').trim().slice(0, 90));
  check('repaint blocked during Replay', /Bar Replay is on/.test(sec('run+repaint')), (sec('run+repaint').match(/Bar Replay is on[^.]*/) || ['not blocked'])[0]);
} catch (e) { check('test ran', false, e.message); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
