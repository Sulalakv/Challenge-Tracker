/* Cache the landing page and complete app shell, but never API requests. */
const V = 'ct-v9-recruiter-demo';
const APP_SHELL = [
  "./",
  "./app/",
  "./privacy/",
  "css/landing.css",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "css/base.css",
  "css/pages/todo.css",
  "css/pages/planner.css",
  "js/config.js",
  "js/core/state.js",
  "js/core/planner-engine.js",
  "js/core/logic.js",
  "js/core/charts.js",
  "js/components/task-row.js",
  "js/pages/auth.js",
  "js/pages/dashboard.js",
  "js/pages/challenges.js",
  "js/pages/challenge-detail.js",
  "js/pages/tabs/today.js",
  "js/pages/tabs/progress.js",
  "js/pages/tabs/calendar.js",
  "js/pages/tabs/plan.js",
  "js/pages/tabs/manage.js",
  "js/pages/history.js",
  "js/pages/profile.js",
  "js/pages/goals.js",
  "js/pages/todo.js",
  "js/pages/planner.js",
  "js/pages/form.js",
  "js/core/render.js",
  "js/services/api.js",
  "js/services/pwa.js",
  "js/services/push.js",
  "js/services/icons.js",
  "js/services/reminders.js",
  "js/core/demo.js",
  "js/main.js"
];
const absolute = path => new URL(path, self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(V).then(cache => cache.addAll(APP_SHELL.map(absolute))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('ct-') && key !== V).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(V);
    const path = url.pathname;
    const known = path === '/' || path === '/index.html' ? './' :
      path === '/app' || path === '/app/' || path === '/app/index.html' ? './app/' :
      path === '/privacy' || path === '/privacy/' || path === '/privacy/index.html' ? './privacy/' : null;
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request);
        if (response.ok && !response.redirected && known) {
          await cache.put(absolute(known), response.clone());
        }
        return response;
      } catch (_) {
        return (known && await cache.match(absolute(known))) ||
          await cache.match(request) ||
          new Response('You are offline. Connect to the internet and try again.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    }
    const cached = await cache.match(request) || (known && await cache.match(absolute(known)));
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected && APP_SHELL.map(absolute).includes(url.href)) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (_) {
      return new Response('Resource unavailable offline.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data.json(); } catch (_) {}
  const targetUrl = typeof data.url === 'string' && data.url.startsWith('./app/') ? data.url : './app/';
  event.waitUntil(self.registration.showNotification(data.title || 'Reminder', {
    body: data.body || '',
    icon: absolute('icons/icon-192.png'),
    badge: absolute('icons/icon-192.png'),
    tag: data.tag || 'ct',
    data: { url: targetUrl }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const rel = event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : './app/';
  const target = new URL(rel, self.registration.scope);
  // Only allow navigating within our own origin.
  const safeHref = target.origin === self.location.origin ? target.href : absolute('./app/');
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find(client => {
      const path = new URL(client.url).pathname;
      return new URL(client.url).searchParams.get('demo') !== '1' && (path === '/app/' || path === '/app' || path === '/app/index.html');
    });
    if (app) {
      if ('navigate' in app && target.search) {
        try { await app.navigate(safeHref); } catch (_) {}
      }
      return app.focus();
    }
    return self.clients.openWindow(safeHref);
  })());
});
