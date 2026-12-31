const cachePrefix = `starfrost-images:${self.registration.scope}:`;
const imageCache = cachePrefix + 'v14';
const gameRoot = new URL(self.registration.scope);

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      for (const key of await caches.keys()) {
        if (key.startsWith(cachePrefix) && key !== imageCache) await caches.delete(key);
      }
    } catch (_) { /* A browser without cache storage can still serve network images. */ }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range') || request.headers.has('Authorization')) return;
  const url = new URL(request.url);
  if (url.origin !== gameRoot.origin || !url.pathname.startsWith(gameRoot.pathname)) return;
  const path = url.pathname.slice(gameRoot.pathname.length);
  if (!/^(?:assets\/|content\/(?:cards|enemies|bosses)\/[^/]+\/assets\/|content\/monsters\/m\d+\/)/.test(path) || !/\.(?:webp|png|jpe?g|gif|avif|svg)$/i.test(path)) return;
  event.respondWith((async () => {
    let cache;
    try {
      cache = await caches.open(imageCache);
      const hit = await cache.match(request);
      if (hit) return hit;
    } catch (_) { /* Storage can be unavailable in private browsing. */ }
    const response = await fetch(request, {cache: 'reload'});
    if (cache && response.status === 200 && !response.redirected && /^image\//i.test(response.headers.get('Content-Type') || '')) {
      event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
    }
    return response;
  })());
});
