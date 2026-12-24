// Only fingerprinted public files from this build may enter this cache.
const allowed = new Set(files.map(path => new URL(path,self.location.origin).href));
const name = 'phonepadel-public-v1';
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (!allowed.has(request.url)) await cache.delete(request);
      }
    } finally {
      await self.clients.claim();
    }
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !allowed.has(req.url) || req.headers.has('range') ||
      req.headers.has('authorization') || req.mode === 'navigate') return;
  let write;
  const result = (async () => {
    const cache = await caches.open(name).catch(() => null);
    if (!cache) return fetch(req);
    const hit = await cache.match(req).catch(() => null);
    if (hit) return hit;
    const response = await fetch(req);
    if (response.status === 200 && !response.redirected &&
        !response.headers.get('content-type')?.includes('text/html') &&
        !/no-store|private/i.test(response.headers.get('cache-control') || '')) {
      write = cache.put(req, response.clone()).catch(() => {});
    }
    return response;
  })();
  event.respondWith(result);
  event.waitUntil(result.then(() => write, () => {}));
});
