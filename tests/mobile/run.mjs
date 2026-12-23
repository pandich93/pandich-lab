// Phone access and the Telegram commands: node tests/mobile/run.mjs (MOCK data, its own server and a temporary data folder)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { clientAllowed, isPrivate, routeAllowed } from '../../mobile.mjs';
import { createTgBot } from '../../tgbot.mjs';
const ROOT = path.resolve(import.meta.dirname, '../..');
let bad = 0; const ok = (name, cond, msg = '') => { if (!cond) bad++; console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ` — ${msg}`}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── rules
const nets = [{ address: '192.168.1.5', netmask: '255.255.255.0' }];
ok('same subnet allowed, other private and public addresses refused', clientAllowed('::ffff:192.168.1.77', nets) && clientAllowed('127.0.0.1', nets) && !clientAllowed('192.168.2.7', nets) && !clientAllowed('10.0.0.3', nets) && !clientAllowed('8.8.8.8', nets));
ok('a public address stays refused even in the PC\'s own subnet', !isPrivate('203.0.113.9') && !clientAllowed('203.0.113.9', [{ address: '203.0.113.5', netmask: '255.255.255.0' }]));
const closed = ['/api/health', '/api/diagnostics', '/api/claude/auth', '/api/settings/telegram', '/api/admin/shutdown', '/api/admin/restart', '/api/mobile/state', '/api/mobile/code', '/api/agent/run', '/api/scripts/delete', '/api/scripts/save', '/api/watch', '/api/watch/save', '/api/desk', '/api/desk/create', '/api/chat/x', '/api/journal/../settings'];
ok('settings, installers, admin, desk and agent routes are not on the phone list', closed.every(p => !routeAllowed('GET', p) && !routeAllowed('POST', p)), closed.filter(p => routeAllowed('GET', p) || routeAllowed('POST', p)).join());

// ── server
const PORT = 38700 + Math.floor(Math.random() * 100), MP = PORT + 100, home = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-m-'));
const boot = () => spawn('node', ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), QL_MOBILE_PORT: String(MP), QL_HOME: home, MOCK: '1', MT5: '0', CLAUDE_BIN: '/bin/false' }, stdio: 'ignore' });
let srv = boot();
const PC = `http://127.0.0.1:${PORT}`, PH = `http://127.0.0.1:${MP}`;
const up = async u => { for (let i = 0; i < 60; i++) { try { await fetch(u); return true; } catch { await sleep(200); } } return false; };
const post = (u, b, h = {}) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b || {}) });
const raw = (port, pathName, headers) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: pathName, headers }, r => { let s = ''; r.on('data', c => { s += c; }); r.on('end', () => res({ status: r.statusCode, body: s })); }).on('error', rej));
try {
  ok('server starts', await up(`${PC}/api/config`));
  ok('off by default: the phone port is closed', await fetch(PH).then(() => false, () => true) && !(await (await fetch(`${PC}/api/mobile/state`)).json()).enabled);
  ok('another website cannot switch it on', (await post(`${PC}/api/mobile/enable`, {}, { origin: 'http://evil.example' })).status === 403);
  ok('a foreign domain pointed at 127.0.0.1 cannot read the state', (await raw(PORT, '/api/mobile/state', { host: 'evil.example' })).status === 403);
  let st = await (await post(`${PC}/api/mobile/enable`)).json();
  ok('enabled from the PC', st.enabled && st.listening && !st.code, JSON.stringify(st));
  const page = await fetch(PH), html = await page.text();
  ok('the page opens before the sign-in, with a CSP', page.status === 200 && html.includes('scChart') && page.headers.get('content-security-policy').includes("default-src 'self'"));
  ok('files outside the list are 401/404', (await raw(MP, '/server.mjs', { host: `127.0.0.1:${MP}` })).status === 401 && (await raw(MP, '/..%2fdata%2fsettings.json', { host: `127.0.0.1:${MP}` })).status === 401);
  ok('data needs the sign-in', (await fetch(`${PH}/api/klines?symbol=BTCUSDT`)).status === 401 && (await fetch(`${PH}/api/m/signals`)).status === 401);
  ok('foreign Host is refused', (await raw(MP, '/', { host: 'evil.example' })).status === 403);
  const O = { origin: PH };
  ok('no code yet → refused', (await post(`${PH}/api/m/login`, { code: '000000' }, O)).status === 401);
  const code = async () => (await (await post(`${PC}/api/mobile/code`)).json()).code.value;
  let c = await code(); const wrong = c === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await post(`${PH}/api/m/login`, { code: wrong }, O);
  ok('5 wrong codes cancel the code', (await post(`${PH}/api/m/login`, { code: c }, O)).status === 401);
  c = await code();
  ok('sign-in from another origin is refused', (await post(`${PH}/api/m/login`, { code: c }, { origin: 'http://evil.example' })).status === 403 && (await post(`${PH}/api/m/login`, { code: c })).status === 403);
  const r = await post(`${PH}/api/m/login`, { code: c, name: 'iPhone' }, O), sc = r.headers.get('set-cookie') || '', cookie = sc.split(';')[0];
  ok('right code signs in with an HttpOnly, SameSite=Strict cookie', r.status === 200 && /HttpOnly/.test(sc) && /SameSite=Strict/.test(sc), sc);
  ok('the code works once', (await post(`${PH}/api/m/login`, { code: c }, O)).status === 401);
  const A = { cookie }, AO = { cookie, ...O };
  ok('bars and signals after the sign-in', (await (await fetch(`${PH}/api/klines?symbol=BTCUSDT&interval=15m&limit=50`, { headers: A })).json()).bars?.length > 0 && Array.isArray((await (await fetch(`${PH}/api/m/signals`, { headers: A })).json()).watches));
  ok('closed routes stay closed after the sign-in', (await fetch(`${PH}/api/health`, { headers: A })).status === 404 && (await post(`${PH}/api/admin/shutdown`, {}, AO)).status === 404 && (await post(`${PH}/api/mobile/disable`, {}, AO)).status === 404);
  ok('POST without our Origin is refused', (await post(`${PH}/api/alerts/save`, { symbol: 'BTCUSDT', price: 1 }, A)).status === 403);
  const line = { id: 'd1', type: 'hline', pts: [{ t: 1, p: 2 }], style: { color: '#fff' } }, share = (b, h = AO) => post(`${PH}/api/shared`, b, h);
  const sh = await (await share({ key: 'draw|BTCUSDT', set: [line] })).json(), seen = await (await fetch(`${PC}/api/shared`)).json();
  ok('a drawing from the phone is stored on the PC', sh.ok && seen.keys['draw|BTCUSDT'].items[0].id === 'd1' && Object.keys((await (await fetch(`${PC}/api/shared?since=${sh.rev}`)).json()).keys).length === 0);
  const bad = [{ key: '__proto__', set: [line] }, { key: 'settings', set: [line] }, { key: 'draw|X', set: [{ ...line, id: '"><img>' }] }, { key: 'draw|X', set: [{ ...line, type: '<b>' }] }, { key: 'draw|X', set: [{ ...line, style: { color: '"><script>' } }] }, { key: 'draw|X', set: [{ ...line, pts: [{ t: 'a', p: 1 }] }] }, { key: 'scripts', set: [{ id: 's', name: 1, code: '' }] }];
  ok('broken or foreign shared items are refused', (await Promise.all(bad.map(b => share(b)))).every(r => r.status === 400) && (await share({ key: 'scripts', set: [] }, { cookie, origin: 'http://evil.example' })).status === 403 && (await share({ key: 'scripts' }, { origin: PH })).status === 401);
  const al = await (await post(`${PH}/api/alerts/save`, { symbol: 'BTCUSDT', price: 1, cond: 'cross' }, AO)).json();
  ok('an alert can be set from the phone', al.ok === true, JSON.stringify(al));
  const file = fs.readFileSync(path.join(home, 'data', 'mobile.json'), 'utf8');
  ok('the device token is stored only as a hash and never shown', !file.includes(cookie.split('=')[1]) && !JSON.stringify(await (await fetch(`${PC}/api/mobile/state`)).json()).includes('hash'));
  srv.kill(); await sleep(400); srv = boot(); await up(`${PC}/api/config`); await up(PH);
  ok('access and the sign-in survive a restart', (await fetch(`${PH}/api/version`, { headers: A })).status === 200);
  const es = await fetch(`${PH}/api/stream?subs=BTCUSDT|15m`, { headers: A }); const rd = es.body.getReader(); await rd.read();
  st = await (await fetch(`${PC}/api/mobile/state`)).json(); await post(`${PC}/api/mobile/revoke`, { id: st.devices[0].id });
  const cut = await Promise.race([(async () => { try { while (!(await rd.read()).done); } catch { /* reset */ } return true; })(), sleep(3000).then(() => false)]);
  ok('«Отключить» cuts the live stream and the next request', cut && (await fetch(`${PH}/api/version`, { headers: A })).status === 401);
  await post(`${PC}/api/mobile/disable`);
  ok('disabled: the port closes, the PC version works on', await fetch(PH).then(() => false, () => true) && (await fetch(PC)).status === 200);
} finally { srv.kill(); }

// ── Telegram commands on a stand-in API
{
  const sent = [], calls = []; let batch = [], n = 1; const now = Math.floor(Date.now() / 1000), me = 42;
  const msg = (from, text, extra = {}) => ({ update_id: n++, message: { from: { id: from }, chat: { id: extra.chat ?? from, type: extra.type || 'private', first_name: 'X' }, date: extra.date ?? now, text } });
  batch = [msg(7, '/status'), msg(me, '/status', { date: now - 3600 }), msg(me, '/status', { chat: -100, type: 'group' }), msg(me, 'привет'), msg(me, '/status@my_bot'), msg(me, '/start')];
  const call = async (method, body, _t, opt = {}) => {
    calls.push([method, body]);
    if (method === 'sendMessage') { sent.push(body); return {}; }
    if (method !== 'getUpdates') return {};
    const out = batch.filter(u => u.update_id >= (body.offset || 0)); if (out.length) return out;
    return new Promise((res, rej) => { const t = setTimeout(() => res([]), 200); opt.signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }); });
  };
  const bot = createTgBot({ get: () => ({ token: 't', chatId: me }), call, status: () => 'STATUS', idleMs: 20 }); await sleep(300);
  ok('/status answers only the owner, in a private chat, only fresh messages', sent.length === 2 && sent[0].text === 'STATUS' && sent[1].text.includes('/status') && sent.every(x => x.chat_id === me), JSON.stringify(sent));
  ok('each update is read once', calls.filter(c => c[0] === 'getUpdates').at(-1)[1].offset === 7);
  bot.pause(); await sleep(50); const k = calls.length; await sleep(300); ok('polling pauses for «Найти чат»', calls.length === k); bot.stop();
}
console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
