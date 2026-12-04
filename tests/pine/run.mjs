#!/usr/bin/env node
// Pine reference set: node tests/pine/run.mjs [--url http://localhost:3779] [--symbol BTCUSDT] [--interval 15m] [--only name] [--json out.json]
// Without --url it starts its own server (Binance data, no MT5, a temporary home). Exit code 1 if any case fails.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { CASES } from './cases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SYMBOL = arg('--symbol', 'BTCUSDT'), INTERVAL = arg('--interval', '15m'), ONLY = arg('--only', ''), JSON_OUT = arg('--json', '');
let URL_ = arg('--url', ''), child = null;

async function startServer() {
  const port = 39000 + Math.floor(Math.random() * 900), home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-pine-'));
  child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), QL_HOME: home, MT5: '0', QL_PYTHON: process.env.QL_PYTHON || '/bin/false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  URL_ = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${URL_}/api/config`); if (r.ok) return; } catch { /* starting */ } await new Promise(r => setTimeout(r, 500)); }
  throw new Error(`server did not start:\n${log.slice(-2000)}`);
}
const get = async p => (await fetch(URL_ + p)).json();
const post = async (p, b) => (await fetch(URL_ + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();

try {
  if (!URL_) await startServer();
  const k = await get(`/api/klines?symbol=${SYMBOL}&interval=${INTERVAL}`);
  if (!k.bars || k.bars.length < 600) throw new Error(`not enough bars: ${k.bars && k.bars.length}`);
  const until = k.bars[k.bars.length - 3].time; // pin the data: no live bar appears between the reference and the runs
  const bars = k.bars.filter(b => b.time <= until);
  const h1 = (await get(`/api/klines?symbol=${SYMBOL}&interval=1h`)).bars || null;
  const eth = (await get(`/api/klines?symbol=ETHUSDT&interval=${INTERVAL}`)).bars || null;
  const X = { h1, eth };
  console.log(`data: ${SYMBOL} ${INTERVAL} ${bars.length} bars (${k.srcLabel}), until ${new Date(until * 1000).toISOString()}\n`);
  const rows = [];
  for (const c of CASES) {
    if (ONLY && !c.name.includes(ONLY)) continue;
    let pass = false, msg = '';
    try {
      if (c.repaint) { // a repaint/warm-up job instead of a plain run
        const j = await post('/api/repaint', { code: c.code, symbol: SYMBOL, interval: INTERVAL, check: c.repaint.check || 60 });
        if (!j.ok) throw new Error(j.error);
        let st = j; for (let k = 0; k < 600 && st.state === 'running'; k++) { await new Promise(r => setTimeout(r, 500)); st = await get(`/api/repaint/job/${j.id}`); }
        if (st.state !== 'done') msg = `ERROR: ${st.error || st.state}`; else [pass, msg] = c.check(st.report, bars, X);
      } else {
        const r = await post('/api/run', { code: c.code, symbol: SYMBOL, interval: INTERVAL, until });
        if (!r.ok) msg = `ERROR: ${String(r.error).slice(0, 200)}`;
        else [pass, msg] = c.check(r.result, bars, X);
      }
    } catch (e) { msg = `EXCEPTION: ${e.message}`; }
    rows.push({ group: c.group, name: c.name, pass, msg });
    console.log(`${pass ? '✓' : '✗'} [${c.group}] ${c.name} — ${msg}`);
  }
  // every library script must compile, run and show something
  if (!ONLY) for (const f of fs.readdirSync(path.join(ROOT, 'library')).filter(f => f.endsWith('.pine')).sort()) {
    const code = fs.readFileSync(path.join(ROOT, 'library', f), 'utf8');
    const r = await post('/api/run', { code, symbol: SYMBOL, interval: INTERVAL, until });
    const R = r.result || {}, shown = r.ok && ((R.series || []).some(s => s.data.some(d => d.v !== null)) || (R.markers || []).length || (R.labels || []).length || (R.lines || []).length || (R.boxes || []).length || (R.bg || []).length || (R.tables || []).length || R.strategy);
    const row = { group: 'library', name: f, pass: !!shown, msg: r.ok ? (shown ? 'runs, has output' : 'runs, NO visible output') : `ERROR: ${String(r.error).slice(0, 160)}` };
    rows.push(row); console.log(`${row.pass ? '✓' : '✗'} [library] ${f} — ${row.msg}`);
  }
  const failed = rows.filter(r => !r.pass);
  console.log(`\n${rows.length - failed.length}/${rows.length} passed${failed.length ? `; failed: ${failed.map(r => r.name).join(', ')}` : ''}`);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), symbol: SYMBOL, interval: INTERVAL, bars: bars.length, rows }, null, 1));
  process.exitCode = failed.length ? 1 : 0;
} catch (e) { console.error(e.message); process.exitCode = 2; }
finally { if (child) child.kill(); }
