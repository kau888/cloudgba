/* CloudGBA Unified Service Worker
 * 1) Injects COOP/COEP headers on same-origin responses so mGBA pthreads / SharedArrayBuffer
 *    work even on static hosts like GitHub Pages.
 * 2) Caches app shell + bundled mGBA WASM runtime for 100% offline PWA play.
 * 3) Bypasses Google OAuth & Google Drive API requests cleanly.
 */

const CACHE_NAME = 'cloudgba-cache-v17';

const GOOGLE_BYPASS_HOSTS = new Set([
  'accounts.google.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
]);

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './mgba/mgba.js',
  './mgba/mgba.wasm',
  './mgba/mgba.data',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(url, { cache: 'reload' }).then((res) => {
              if (res.ok) return cache.put(url, res);
              return undefined;
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

function withIsolationHeaders(response) {
  if (!response || response.status === 0 || response.type === 'opaque') {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (GOOGLE_BYPASS_HOSTS.has(url.hostname)) {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const isDocumentRequest =
        request.mode === 'navigate' || url.pathname.endsWith('/index.html');

      if (isDocumentRequest) {
        try {
          const networkResponse = await fetch(request, { cache: 'no-cache' });
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
            return withIsolationHeaders(networkResponse);
          }
        } catch {
          // Offline — fall through to cache
        }
        const cachedDoc =
          (await cache.match(request, { ignoreSearch: true })) ||
          (await cache.match('./index.html'));
        if (cachedDoc) return withIsolationHeaders(cachedDoc);
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }

      const cached = await cache.match(request, { ignoreSearch: true });

      const networkPromise = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return withIsolationHeaders(cached);
      }

      const networkResponse = await networkPromise;
      if (networkResponse) {
        return withIsolationHeaders(networkResponse);
      }

      return new Response('Offline', { status: 503, statusText: 'Offline' });
    })(),
  );
});
