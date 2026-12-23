// Pandich Lab on the phone: a second, separate listener for the home network.
// The main server keeps listening on 127.0.0.1 only. This one is off by default and lets a request through only when
//   1) the client is in the same private subnet as this PC (or is this PC itself — e.g. a local HTTPS proxy),
//   2) the Host header is an address of this PC (a foreign domain pointed at it is refused — DNS rebinding),
//   3) the route is on the short list below (no settings, installers, file or admin routes),
//   4) the phone has signed in with a one-time code shown on the PC.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const CODE_TTL = 10 * 60 * 1000, CODE_TRIES = 5, DEVICE_TTL = 180 * 86400 * 1000, MAX_DEVICES = 10;
const COOKIE = 'ql_m';
const VIRTUAL = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|br-|veth|loopback|tailscale|zerotier|wireguard|tap|tun/i;

// what a signed-in phone may call on the main server; everything else is 404
const GET_OK = [/^\/api\/(config|version|klines|stream|quote|quotes|symbols|alerts|journal|library|library\/file|scripts|scripts\/file|shared|research|forward|validate\/defaults|pine\/meta)$/,
  /^\/api\/(journal|journal\/report|research|forward|validate\/job|repaint\/job)\/[\w-]+$/, /^\/api\/research\/[\w-]+\/report\/[\w-]+$/];
const POST_OK = [/^\/api\/(run|chat|reset)$/, /^\/api\/alerts\/(save|delete|toggle)$/, /^\/api\/watch\/toggle$/, /^\/api\/(shared|scripts\/save)$/, /^\/api\/(validate|repaint)(\/cancel)?$/, /^\/api\/forward\/(start|[\w-]+\/(stop|resume|telegram|delete))$/];
export const routeAllowed = (method, p) => (method === 'GET' ? GET_OK : method === 'POST' ? POST_OK : []).some(re => re.test(p));

const ip4 = s => String(s || '').replace(/^::ffff:/i, '');
const toInt = ip => ip.split('.').reduce((a, x) => (a * 256 + Number(x)) >>> 0, 0);
const isLoop = ip => ip === '::1' || (net.isIPv4(ip) && ip.startsWith('127.'));
export function isPrivate(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
function lanAddrs() { // this PC's private IPv4 addresses, the likely home one first
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal && isPrivate(a.address)) out.push({ name, address: a.address, netmask: a.netmask, virtual: VIRTUAL.test(name) || a.address.startsWith('169.254.') });
  }
  return out.sort((x, y) => (x.virtual - y.virtual) || (y.address.startsWith('192.168.') - x.address.startsWith('192.168.')));
}
export function clientAllowed(raw, addrs = lanAddrs()) {
  const ip = ip4(raw);
  if (isLoop(ip)) return true;
  if (!isPrivate(ip)) return false;
  return addrs.some(a => { const m = toInt(a.netmask); return ((toInt(ip) & m) >>> 0) === ((toInt(a.address) & m) >>> 0); });
}
function hostAllowed(header, extra) {
  let h; try { h = new URL(`http://${header}`).hostname.toLowerCase(); } catch { return false; }
  if (net.isIPv4(h)) return isLoop(h) || isPrivate(h);
  const me = os.hostname().toLowerCase();
  return h === 'localhost' || h === me || h === `${me}.local` || h.endsWith('.ts.net') || extra.includes(h);
}
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return crypto.timingSafeEqual(x, y); };
function cookieOf(req) { const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie || ''); return m ? m[1] : ''; }
function smallBody(req, max = 2000) {
  return new Promise((resolve, reject) => {
    let s = ''; req.on('data', c => { s += c; if (s.length > max) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } }); req.on('error', reject);
  });
}

const M = 'public/m/';
const STATIC = {
  '/': [M + 'index.html', 'text/html; charset=utf-8'],
  '/m/app.js': [M + 'app.js', 'text/javascript; charset=utf-8'],
  '/m/render.js': [M + 'render.js', 'text/javascript; charset=utf-8'],
  '/m/pine.js': [M + 'pine.js', 'text/javascript; charset=utf-8'],
  '/m/style.css': [M + 'style.css', 'text/css; charset=utf-8'],
  '/m/manifest.webmanifest': [M + 'manifest.webmanifest', 'application/manifest+json'],
  '/m/icon-180.png': [M + 'icon-180.png', 'image/png'],
  '/m/icon-512.png': [M + 'icon-512.png', 'image/png'],
  '/sw.js': [M + 'sw.js', 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['sync', 'cards', 'inputs', 'drawings', 'validate', 'repaint', 'forward', 'journal'].map(f => [`/${f}.js`, [`public/${f}.js`, 'text/javascript; charset=utf-8']])), // the same files as on the PC
  '/i18n.js': ['public/i18n.js', 'text/javascript; charset=utf-8'],
  '/i18n-dict.js': ['public/i18n-dict.js', 'text/javascript; charset=utf-8'],
  '/vendor/lwc.js': ['node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js', 'text/javascript; charset=utf-8'],
  '/fonts/inter-latin-wght-normal.woff2': ['public/fonts/inter-latin-wght-normal.woff2', 'font/woff2'],
  '/fonts/inter-cyrillic-wght-normal.woff2': ['public/fonts/inter-cyrillic-wght-normal.woff2', 'font/woff2'],
};
// drawing tools and reports look like on the PC: the phone takes their rules from the desktop stylesheet
const SHARED_CSS = /\.(dbtn|dgrp|dsep|dmore|dfly|dprops|dp-|dset|ind-|vd-|rs-|rp-(?!ui|pick|modal)|fw-|xc-|stats?\b|st-chatbtn)|#drawlayer/;
export function sharedCss(css) {
  const out = []; let depth = 0, from = 0;
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) { const rule = css.slice(from, i + 1).trim(), sel = rule.slice(0, rule.indexOf('{')); if (SHARED_CSS.test(sel) && !sel.startsWith('@') && !/data-theme|light/.test(sel)) out.push(rule); from = i + 1; }
  }
  return out.join('\n');
}
STATIC['/apple-touch-icon.png'] = STATIC['/m/icon-180.png'];
const SEC_HEADERS = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

/** main = the main http.Server (its request handler serves the allowed routes); signals/chat = data for the phone's own routes */
export function createMobile({ root, file, main, signals, chat, port = 3790 }) {
  const st = { enabled: false, port, hosts: [], devices: [] };
  try { Object.assign(st, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* first run: off */ }
  const save = () => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(st, null, 2), { encoding: 'utf8', mode: 0o600 }); fs.renameSync(tmp, file); };
  let srv = null, error = null, retry = null, code = null, savedAt = 0;
  const open = new Map(); // device id → its open responses (closed at once when the device is removed)

  const json = (res, status, obj, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
  function deviceOf(req) {
    const t = cookieOf(req); if (!t) return null;
    const h = sha(t), d = st.devices.find(x => x.hash === h);
    if (!d || Date.now() - d.seen > DEVICE_TTL) return null;
    d.seen = Date.now(); if (d.seen - savedAt > 10 * 60 * 1000) { savedAt = d.seen; save(); }
    return d;
  }
  function login(b) { // → { token } | { error }
    if (!code || Date.now() > code.exp) { code = null; return { error: 'Код не действует. Получите новый на ПК: Настройки → iPhone.' }; }
    if (!same(String(b.code || '').replace(/\D/g, ''), code.value)) {
      if (++code.tries >= CODE_TRIES) { code = null; console.log('mobile: 5 wrong codes, the code is cancelled'); return { error: 'Слишком много ошибок, код отменён. Получите новый на ПК.' }; }
      return { error: 'Неверный код' };
    }
    code = null;
    const token = crypto.randomBytes(32).toString('base64url'), now = Date.now();
    st.devices = st.devices.filter(d => now - d.seen <= DEVICE_TTL);
    st.devices.push({ id: crypto.randomBytes(5).toString('hex'), name: String(b.name || 'Телефон').slice(0, 40), hash: sha(token), created: now, seen: now });
    if (st.devices.length > MAX_DEVICES) drop(st.devices.slice().sort((x, y) => x.seen - y.seen)[0].id);
    savedAt = now; save(); console.log('mobile: a phone signed in');
    return { token };
  }
  function drop(id) {
    st.devices = st.devices.filter(d => d.id !== id);
    for (const r of open.get(id) || []) r.destroy();
    open.delete(id);
  }

  async function handle(req, res) {
    try {
      if (!clientAllowed(req.socket.remoteAddress)) return req.socket.destroy();
      if (!hostAllowed(req.headers.host || '', st.hosts)) return json(res, 403, { error: 'forbidden host' });
      const p = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && p === '/m/shared.css') { res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-cache', ...SEC_HEADERS }); return res.end(sharedCss(fs.readFileSync(path.join(root, 'public', 'style.css'), 'utf8'))); }
      if (req.method === 'GET' && Object.hasOwn(STATIC, p)) { // the page itself holds no data, so it opens before the sign-in
        const [f, type] = STATIC[p];
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', ...SEC_HEADERS });
        return fs.createReadStream(path.join(root, f)).pipe(res);
      }
      if (req.method === 'POST') { // only from our own page
        let o = ''; try { o = new URL(req.headers.origin).host; } catch { /* none */ }
        if (!o || o !== String(req.headers.host).toLowerCase()) return json(res, 403, { error: 'forbidden origin' });
      }
      if (req.method === 'POST' && p === '/api/m/login') {
        const r = login(await smallBody(req)); if (r.error) return json(res, 401, { error: r.error });
        const https = isLoop(ip4(req.socket.remoteAddress)) && req.headers['x-forwarded-proto'] === 'https';
        return json(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=${r.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DEVICE_TTL / 1000}${https ? '; Secure' : ''}` });
      }
      const dev = deviceOf(req);
      if (!dev) return json(res, 401, { error: 'нужен вход по коду' });
      if (req.method === 'POST' && p === '/api/m/logout') { drop(dev.id); save(); return json(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` }); }
      if (req.method === 'GET' && p === '/api/m/signals') return json(res, 200, signals());
      if (req.method === 'GET' && p === '/api/m/chat') return json(res, 200, chat(new URL(req.url, 'http://localhost').searchParams.get('id') || ''));
      if (!routeAllowed(req.method, p)) return json(res, 404, { error: 'not found' });
      const set = open.get(dev.id) || new Set(); open.set(dev.id, set); set.add(res); res.on('close', () => set.delete(res));
      // checked above; the main handler expects requests from its own page on this PC
      delete req.headers.origin; delete req.headers.cookie; delete req.headers['x-ql-sid']; req.headers.host = 'localhost';
      main.emit('request', req, res);
    } catch (e) { if (!res.headersSent) json(res, 400, { error: 'bad request' }); else res.end(); }
  }

  function start() {
    clearTimeout(retry); if (srv || !st.enabled) return Promise.resolve();
    return new Promise(done => {
      const s = srv = http.createServer(handle);
      s.on('error', e => {
        error = e.code === 'EADDRINUSE' ? `Порт ${st.port} занят другой программой` : e.message; console.log(`mobile: ${e.code || e.message}`);
        srv = null; retry = setTimeout(start, 10000); retry.unref(); done(); // a restart can overlap with the old process
      });
      s.listen(st.port, '0.0.0.0', () => { error = null; console.log(`Phone access → port ${st.port} (home network, sign-in by code)`); done(); });
    });
  }
  function stop() { clearTimeout(retry); const s = srv; srv = null; error = null; code = null; return new Promise(r => { if (!s) return r(); s.close(() => r()); s.closeAllConnections(); }); }

  function state() {
    if (code && Date.now() > code.exp) code = null;
    return {
      enabled: st.enabled, listening: !!(srv && srv.listening), error, port: st.port,
      urls: lanAddrs().map(a => ({ url: `http://${a.address}:${st.port}`, name: a.name, virtual: a.virtual })),
      code: code ? { value: code.value, exp: code.exp } : null,
      devices: st.devices.map(({ hash, ...d }) => d),
      setup: process.platform === 'win32' ? `powershell -ExecutionPolicy Bypass -File "${path.join(root, 'mobile', 'setup-windows.ps1')}"` : null, // opens the firewall port
    };
  }
  async function admin(act, b = {}) { // the PC's Settings page
    if (act === 'enable') { st.enabled = true; save(); await start(); }
    else if (act === 'disable') { st.enabled = false; save(); await stop(); }
    else if (act === 'code') { if (!st.enabled) throw new Error('Сначала включите доступ с телефона'); code = { value: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), exp: Date.now() + CODE_TTL, tries: 0 }; }
    else if (act === 'revoke') { drop(String(b.id || '')); save(); }
    else return null;
    return state();
  }
  return { start, stop, state, admin };
}
