/* PHOBOS BREACH v1.0.0 — Lightweight Offline-First Service Worker (Vite dist/ compatible) */
const CACHE_NAME = 'phobos-breach-cache-v1.0.0';

const CORE_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './icon.svg'
];

/**
 * Extracts built JS/CSS asset URLs referenced inside Vite's compiled dist/index.html
 * so 100% of the procedural engine is pre-cached for offline play right on initial install.
 */
function extractViteBundleUrls(htmlText, baseUrl) {
  const urls = [];
  const attrRegex = /\b(?:src|href)=["']([^"']+)["']/gi;
  let match = null;
  while ((match = attrRegex.exec(htmlText)) !== null) {
    const raw = match[1];
    if (!raw || raw.startsWith('data:') || raw.startsWith('http://') || raw.startsWith('https://')) {
      continue;
    }
    if (raw.includes('@vite') || raw.endsWith('.ts')) {
      continue;
    }
    try {
      const resolved = new URL(raw, baseUrl).href;
      urls.push(resolved);
    } catch {
      // Ignore malformed attribute URLs
    }
  }
  return urls;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const scopeBase = self.registration.scope;

      // 1. Pre-cache core app shell & icons
      await Promise.allSettled(
        CORE_SHELL_ASSETS.map((rel) => cache.add(new URL(rel, scopeBase).href))
      );

      // 2. Discover & pre-cache hashed Vite JS/CSS bundles from index.html
      try {
        const indexUrl = new URL('./index.html', scopeBase).href;
        const res = await fetch(indexUrl, { cache: 'no-cache' });
        if (res.ok) {
          await cache.put(indexUrl, res.clone());
          const html = await res.text();
          const bundleUrls = extractViteBundleUrls(html, indexUrl);
          await Promise.allSettled(bundleUrls.map((u) => cache.add(u)));
        }
      } catch {
        // Offline install fallback
      }

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('phobos-breach-cache-') && key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite HMR / dev-server module endpoints
  if (
    url.pathname.includes('/@vite/') ||
    url.pathname.includes('/@fs/') ||
    url.pathname.includes('/node_modules/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.endsWith('.ts')
  ) {
    return;
  }

  // 1. Hashed Vite production bundles (/assets/*): Cache-First for instant 0ms loads
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(req);
        if (cached) return cached;

        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })()
    );
    return;
  }

  // 2. HTML Navigation & Shell Assets: Network-First with guaranteed Offline Cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok) {
            const indexKey = new URL('./index.html', self.registration.scope).href;
            cache.put(indexKey, fresh.clone());
          }
          return fresh;
        } catch {
          const indexKey = new URL('./index.html', self.registration.scope).href;
          const cachedIndex = (await cache.match(req)) || (await cache.match(indexKey)) || (await cache.match('./'));
          if (cachedIndex) return cachedIndex;
          throw new Error('PHOBOS BREACH: Offline cache miss');
        }
      })()
    );
    return;
  }

  // 3. Manifest, Icons & Other Same-Origin Static Files: Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      const networkFetch = fetch(req)
        .then((fresh) => {
          if (fresh && fresh.ok) {
            cache.put(req, fresh.clone());
          }
          return fresh;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })()
  );
});
