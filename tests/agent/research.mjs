#!/usr/bin/env node
// Hypothesis journal test: node tests/agent/research.mjs — a research session driven by a stand-in Claude Code (MOCK data):
// lessons only after a result, derived ideas need an existing parent and a "why", every journal entry carries the shared trial count.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const port = 39900 + Math.floor(Math.random() * 90), home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-research-'));
const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', MOCK: '1', QL_PYTHON: process.env.QL_PYTHON || '/bin/false', CLAUDE_BIN: path.join(HERE, 'fake-claude-research.sh') }, stdio: 'ignore' });
const U = `http://127.0.0.1:${port}`, rows = [];
const check = (name, ok, msg) => { rows.push(ok); console.log(`${ok ? '✓' : '✗'} ${name} — ${msg}`); };
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(U + '/api/config')).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 500)); }
  const r = await fetch(U + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'rs-test', text: 'исследуй', mode: 'research', symbol: 'BTCUSDT', interval: '15m' }) });
  const txt = await r.text(); const reply = txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l.replace(/^data: /, '')); } catch { return null; } }).filter(Boolean).map(e => e.text || e.delta || '').join('');
  const sec = name => (reply.split('== ' + name + '\n')[1] || '').split('\n== ')[0].trim();
  check('plan registered', /registered \(frozen\).*Trials so far: 0/s.test(sec('plan')), sec('plan').split('\n')[0].slice(0, 100));
  check('lesson refused before a result', /no result yet/.test(sec('note-early')), sec('note-early').slice(0, 90));
  check('validation finished', /VERDICT:/.test(sec('validate')), sec('validate').split('\n').slice(-2).join(' | ').slice(0, 110));
  check('lesson recorded with trial count', /lesson for I1 recorded \(trials so far: [1-9]/.test(sec('note')), sec('note').slice(0, 80));
  check('derived idea without "why" refused', /needs "why"/.test(sec('append-nowhy')), sec('append-nowhy').slice(0, 80));
  check('unknown parent refused', /"parent" must be an idea/.test(sec('append-badparent')), sec('append-badparent').slice(0, 80));
  check('derived idea registered', /I3 EMA cross \+ ADX filter/.test(sec('append')), sec('append').split('\n')[0].slice(0, 100));
  const s = sec('summary'), J = s.split('HYPOTHESIS JOURNAL')[1] || '';
  check('journal: plan → result → lesson → append, stamped', /\[0\] plan:/.test(J) && /\[\d+\] result I1:/.test(J) && /\[[1-9]\d*\] lesson I1: edge only/.test(J) && /\[[1-9]\d*\] append I3: .*from I1/.test(J), J.trim().split('\n').map(x => x.trim().slice(0, 28)).join(' | '));
  check('summary flags derived ideas', /derived from earlier results \(I3←I1\)/.test(s), (s.match(/\d+ idea\(s\) were derived[^:]*/) || ['no flag'])[0]);
  const sk = path.join(home, 'agent', 'skills', 'pandich-lab', 'SKILL.md'), md = fs.existsSync(sk) ? fs.readFileSync(sk, 'utf8') : '';
  check('SKILL.md generated locally', /^---\nname: pandich-lab\n/.test(md) && md.includes(`127.0.0.1:${port}`) && md.includes('research-note') && !/https?:\/\//.test(md), md ? `${md.length} chars, no URLs: ${!/https?:\/\//.test(md)}` : 'missing');
} catch (e) { check('test ran', false, e.message); }
finally { srv.kill(); }
console.log(`\n${rows.filter(Boolean).length}/${rows.length} passed`); process.exitCode = rows.every(Boolean) ? 0 : 1;
