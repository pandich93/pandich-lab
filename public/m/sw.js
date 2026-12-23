// Keeps the page shell so the icon opens to «ПК не в сети» when the PC is off. Browsers run it over HTTPS only
// (plain http in the home network has no service worker); quotes, chats and signals are never cached.
const CACHE = 'ql-m-3';
const SHELL = ['/', '/m/app.js', '/m/render.js', '/m/pine.js', '/inputs.js', '/m/style.css', '/m/shared.css', '/sync.js', '/cards.js', '/drawings.js', '/validate.js', '/repaint.js', '/forward.js', '/journal.js', '/i18n.js', '/i18n-dict.js', '/vendor/lwc.js', '/m/icon-180.png', '/fonts/inter-latin-wght-normal.woff2', '/fonts/inter-cyrillic-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !SHELL.includes(u.pathname)) return;
  e.respondWith((async () => { // the PC's copy first, so an update shows at once; the saved one when it does not answer
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { signal: AbortSignal.timeout(4000) });
      if (r.ok) { c.put(u.pathname, r.clone()); return r; }
    } catch { /* PC is off */ }
    return (await c.match(u.pathname)) || Response.error();
  })());
});
