/* Service worker de Escenarios 3D (generado en cada build; ver vite.config.js).
 * - index.html: red primero (con copia de respaldo sin conexión).
 * - JS/CSS del build, iconos y miniaturas: precacheados en una caché versionada por build.
 * - Texturas, modelos y HDRI: caché primero, guardados al usarlos en una caché versionada
 *   por el contenido de public/assets, así un escenario ya visitado funciona sin conexión.
 */
const VERSION = '__VERSION__';
const SHELL = `e3d-shell-${VERSION}`;
const ASSETS = 'e3d-assets-__ASSETS_HASH__';
const PRECACHE = __PRECACHE__;
const MAX_ASSET_ENTRIES = 400; // ~todo el contenido actual (≈ 200 archivos) con margen
const SCOPE = new URL(self.registration.scope).pathname;
const INDEX = SCOPE + 'index.html';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE.map((p) => SCOPE + p))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('e3d-') && k !== SHELL && k !== ASSETS) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  if (e.data === 'VERSION') e.source?.postMessage({ type: 'VERSION', version: VERSION });
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ASSET_ENTRIES; i++) await cache.delete(keys[i]);
}

async function networkFirstIndex(req) {
  const cache = await caches.open(SHELL);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(req, { signal: ctrl.signal, cache: 'no-cache' });
    clearTimeout(t);
    if (res.ok) await cache.put(INDEX, res.clone());
    return res;
  } catch {
    return (await cache.match(INDEX)) || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(req, cacheName) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const cache = await caches.open(cacheName);
    await cache.put(req, res.clone());
    if (cacheName === ASSETS) trim(cache);
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  const path = url.pathname.slice(SCOPE.length);
  if (req.mode === 'navigate' || path === '' || path === 'index.html') { e.respondWith(networkFirstIndex(req)); return; }
  if (path === 'version.json' || path === 'sw.js') return; // siempre de la red
  const big = /^assets\/(textures|models|hdri)\//.test(path);
  e.respondWith(cacheFirst(req, big ? ASSETS : SHELL));
});
