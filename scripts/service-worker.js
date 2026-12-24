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

// Navigation stays network-first. Never store HTML, sessions, query strings
// or account data. The fallback lives in this worker, independent of Render.
async function navigate(req) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),4500);
  try {
    const response=await fetch(req,{signal:controller.signal});
    if(response.status<500) return response;
  } catch { /* The origin is temporarily unreachable. */ }
  finally {clearTimeout(timeout);}
  return new Response(warmPage,{headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; script-src 'sha256-"+warmHash+"'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy':'no-referrer'
  }});
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.mode==='navigate' && req.method==='GET'){
    const url=new URL(req.url);
    if(url.origin===self.location.origin && /^\/(?:index\.html|play\/?|controller(?:\/(?:index\.html)?)?)?$/.test(url.pathname))
      event.respondWith(navigate(req));
    return;
  }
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
