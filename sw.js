/**
 * YRSF Main Website — Service Worker
 * Network-First caching strategy ensures the site ALWAYS loads live updates instantly
 * while falling back cleanly to cached versions when offline.
 */

const CACHE_NAME = 'yrsf-main-v38';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/ourfleet',
  '/css/tailwind.css',
  '/css/shared.css',
  '/js/pages/home.js',
  '/js/services/fleet-bootstrap.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS_TO_CACHE.map((asset) => cache.add(asset)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Stale-While-Revalidate strategy for blazing fast loads while keeping data fresh
self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('supabase.co') || event.request.method !== 'GET') {
    return;
  }

  const reqUrl = new URL(event.request.url);
  // Never intercept dynamic serverless API endpoints (except immutable /api/boat-image)
  if (reqUrl.pathname.startsWith('/api/') && reqUrl.pathname !== '/api/boat-image') {
    return;
  }
  
  const isHtml = event.request.headers.get('accept')?.includes('text/html');
  const isAdminRequest =
    reqUrl.pathname.startsWith('/admin/') ||
    (event.request.referrer && event.request.referrer.includes('/admin/'));

  if (isHtml || isAdminRequest) {
    // NETWORK FIRST for HTML & Admin Portal modules so new exports/updates never mismatch cached chunks
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
        }
        return networkResponse;
      }).catch(() => caches.match(event.request))
    );
  } else {
    // STALE-WHILE-REVALIDATE for CSS/JS/Images
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }
          return networkResponse;
        }).catch(() => {});
        return cachedResponse || fetchPromise;
      })
    );
  }
});

// Web Push Protocol handlers
self.addEventListener('push', (event) => {
  if (event.data) {
    try {
      const payload = event.data.json();
      const targetUrl = payload.url || '/admin/dashboard.html';
      const options = {
        body: payload.body || 'You have a new reservation.',
        icon: '/logo.png',
        badge: '/logo.png',
        vibrate: [200, 100, 200, 100, 250],
        tag: payload.tag || undefined,
        renotify: payload.tag ? Boolean(payload.renotify !== false) : false,
        requireInteraction: Boolean(payload.requireInteraction),
        data: targetUrl
      };
      
      event.waitUntil(
        self.registration.showNotification(payload.title || 'YRSF Admin Alert', options)
      );
    } catch (err) {
      console.error('Error parsing push payload:', err);
    }
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data || '/admin/dashboard.html';
  
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.includes('/admin/dashboard.html') && 'focus' in client) {
          client.postMessage({ type: 'OPEN_POST_CHARTER_SETTLEMENT', url: targetUrl });
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
