const CACHE_NAME = 'tm-youtube-shell-v7';
const RUNTIME_CACHE_PREFIX = 'tm-youtube-runtime-ytdlp-wasm-';
const SHELL_ASSETS = [
  '/',
  '/downloads',
  '/library',
  '/settings',
  '/settings/storage',
  '/settings/providers',
  '/offline.html',
  '/icon.svg',
  '/icons/pwa-192x192.png',
  '/icons/pwa-512x512.png',
  '/icons/apple-touch-icon-180x180.png',
  '/icons/favicon-32x32.png',
];

const AUTH_BYPASS_ORIGINS = new Set([
  'https://accounts.google.com',
  'https://apis.google.com',
  'https://www.googleapis.com',
  'https://youtube.googleapis.com',
  'https://securetoken.googleapis.com',
  'https://identitytoolkit.googleapis.com',
]);

function isAuthBypassRequest(url) {
  if (AUTH_BYPASS_ORIGINS.has(url.origin)) return true;
  if (url.origin === self.location.origin) {
    return (
      url.pathname.startsWith('/__/auth/') ||
      url.pathname === '/__/auth' ||
      url.pathname.startsWith('/auth/') ||
      url.pathname === '/auth' ||
      url.pathname.startsWith('/api/auth/')
    );
  }
  return false;
}

const allowedRuntimeUrls = new Set();

function isAppRuntimeCacheKey(key) {
  return key.startsWith(RUNTIME_CACHE_PREFIX);
}

function isAllowlistedRuntimeRequest(url) {
  if (
    url.origin === self.location.origin &&
    url.pathname.startsWith('/vendor/yt-dlp-wasm/') &&
    url.pathname !== '/vendor/yt-dlp-wasm/runtime-manifest.json'
  ) {
    return true;
  }
  if (
    url.origin === 'https://cdn.jsdelivr.net' &&
    (url.pathname.startsWith('/pyodide/') ||
      url.pathname.startsWith('/npm/@project516/ffmpeg-wasm-core-jspi'))
  ) {
    return true;
  }
  return allowedRuntimeUrls.has(url.href);
}

async function matchVerifiedRuntimeCache(req) {
  const keys = await caches.keys();
  const runtimeKeys = keys.filter((k) => isAppRuntimeCacheKey(k) && !k.endsWith('-staging'));
  for (const key of runtimeKeys) {
    const cache = await caches.open(key);
    const match = await cache.match(req, { ignoreVary: true });
    if (match && match.ok && match.type !== 'opaque') {
      return match;
    }
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && !isAppRuntimeCacheKey(k))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'SET_RUNTIME_URLS' && Array.isArray(event.data.urls)) {
    for (const rawUrl of event.data.urls) {
      if (typeof rawUrl === 'string' && rawUrl.startsWith('http')) {
        allowedRuntimeUrls.add(rawUrl);
      }
    }
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept or cache OAuth, Firebase /__/auth handler, or Google API requests
  if (isAuthBypassRequest(url)) return;

  // Never intercept range requests or backend API routes
  if (req.headers.has('range')) return;
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  // Serve prepared runtime assets (same-origin vendor + explicit CORS CDN assets) cache-first
  // when verified inside an active runtime cache; otherwise fall back to network without blind caching.
  if (isAllowlistedRuntimeRequest(url)) {
    event.respondWith(
      matchVerifiedRuntimeCache(req).then((cached) => cached || fetch(req))
    );
    return;
  }

  // Never cache non-runtime external origins
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with offline fallback (including /?source=pwa)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          if (url.pathname === '/') {
            const rootCached = await caches.match('/');
            if (rootCached) return rootCached;
          }
          return (await caches.match('/offline.html')) || Response.error();
        })
    );
    return;
  }

  // Next chunks: network-first, cached only as the offline fallback. Chunk URLs are not
  // content-hashed in dev, so cache-first would pin old JS and break hydration.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || Response.error())
    );
    return;
  }

  // Icons: cache-first
  if (url.pathname.startsWith('/icons/') || url.pathname === '/icon.svg') {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        });
      })
    );
  }
});
