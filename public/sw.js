const CACHE_NAME = 'masrofat-shell-v2';

function getScopeBasePath() {
  try {
    const scopePath = new URL(self.registration.scope).pathname.replace(/\/+$/, '');
    return scopePath === '/' ? '' : scopePath;
  } catch {
    return '';
  }
}

self.addEventListener('install', (event) => {
  const base = getScopeBasePath();
  const assets = [
    `${base}/`,
    `${base}/app/`,
    `${base}/manifest.json`,
    `${base}/apple-touch-icon.png`,
    `${base}/icon-192.png`,
    `${base}/icon-512.png`,
  ];
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(assets.map((u) => cache.add(u).catch(() => undefined)));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

function isUncacheableRequest(request, url) {
  if (request.method !== 'GET') {
    return true;
  }
  if (url.origin !== self.location.origin) {
    return true;
  }
  const base = getScopeBasePath();
  const relPath = base && url.pathname.startsWith(base)
    ? url.pathname.slice(base.length) || '/'
    : url.pathname;
  if (
    relPath.startsWith('/api/') ||
    relPath.startsWith('/cloud/') ||
    relPath.startsWith('/.netlify/') ||
    relPath.startsWith('/downloads/') ||
    relPath.startsWith('/models/')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isUncacheableRequest(request, url)) {
    return;
  }

  const base = getScopeBasePath();

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (url.pathname.includes('/app')) {
            const appShell = await caches.match(`${base}/app/`);
            if (appShell) return appShell;
          }
          return caches.match(`${base}/`);
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
