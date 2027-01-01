// Keeps a copy of Startracker on the computer, so the installed app opens without the server or a connection.
importScripts('app-files.js');
const SHELF = `startracker-${self.APP.version}`, TILES = 'startracker-tiles', MOST = 3000;
const here = f => new URL(f, self.registration.scope).href;

self.addEventListener('install', e => e.waitUntil((async () => {
  const shelf = await caches.open(SHELF), left = [...self.APP.files];
  const fetchAll = async () => { for (let f; (f = left.pop());) { const r = await fetch(here(f), { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f}: ${r.status}`); await shelf.put(here(f), r); } };
  await Promise.all(Array.from({ length: 6 }, fetchAll)); await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('startracker-') && k !== SHELF && k !== TILES) await caches.delete(k);
  await self.clients.claim();
})()));

let added = 0;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // The server's copy first, so changes show at once; the kept copy when it isn't running.
    const key = e.request.mode === 'navigate' ? here('index.html') : url.origin + url.pathname;
    e.respondWith((async () => { try { const r = await fetch(e.request); if (r.ok) return r; throw 0; } catch { return await (await caches.open(SHELF)).match(key) ?? Response.error(); } })());
  } else if (url.hostname === 'alasky.cds.unistra.fr') {
    // Sky and planet photographs already seen stay available offline.
    e.respondWith((async () => {
      const box = await caches.open(TILES), had = await box.match(url.href); if (had) return had;
      const r = await fetch(url.href, { mode: 'cors', credentials: 'omit' }); if (r.ok) { e.waitUntil(box.put(url.href, r.clone()).then(async () => { if (++added % 200 === 0) for (const k of (await box.keys()).slice(0, -MOST)) await box.delete(k); }).catch(() => {})); } return r;
    })());
  }
});
