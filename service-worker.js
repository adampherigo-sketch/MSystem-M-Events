const CACHE_NAME = 'm-events-shell-v1';
const STATIC_RESOURCES = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/src/admin/event-manager.css',
  '/src/admin/login.js',
  '/src/admin/event-manager.js',
  '/src/admin/forgot-password.js',
  '/src/admin/reset-password.js',
  '/src/data/supabase-auth-client.js',
  '/src/data/supabase-event-provider.js',
  '/src/data/supabase-event-mapper.js',
  '/src/data/supabase-public-event-source.js',
  '/src/data/http-auth-client.js',
  '/src/data/http-event-provider.js',
  '/src/data/http-public-event-source.js',
  '/src/data/runtime-config.js',
  '/src/data/public-event-source.js',
  '/src/data/event-repository.js',
  '/src/data/local-event-provider.js',
  '/src/core/event-model.js',
  '/src/admin/event-form.js',
  '/src/admin/admin-calendar.js',
  '/src/public/public-events.js',
  '/src/embed/m-events-calendar.js',
  '/src/embed/m-events-calendar.css',
  '/views/login.html',
  '/views/events.html',
  '/views/forgot-password.html',
  '/views/reset-password.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_RESOURCES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('m-events-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isSupabaseRequest(url) {
  return url.origin !== self.location.origin
    || url.pathname.startsWith('/auth/v1/')
    || url.pathname.startsWith('/rest/v1/');
}

function isConfigRequest(url) {
  return url.origin === self.location.origin
    && url.pathname === '/config/m-events-config.js';
}

function isStaticRequest(request, url) {
  return request.method === 'GET'
    && url.origin === self.location.origin
    && (url.pathname.endsWith('.js')
      || url.pathname.endsWith('.css')
      || url.pathname.endsWith('.png')
      || url.pathname === '/manifest.webmanifest');
}

function isNavigationRequest(request) {
  return request.mode === 'navigate';
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response.ok && request.method === 'GET') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    throw new Error('Network unavailable.');
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isSupabaseRequest(url)) {
    return;
  }

  if (isConfigRequest(url) || isNavigationRequest(request)) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (isStaticRequest(request, url)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
  }
});
