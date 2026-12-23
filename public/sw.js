// Reçoit les notifications, même quand l'application est fermée.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  const m = e.data?.json() ?? {};
  const taches = [self.registration.showNotification(m.titre ?? 'Annabelle Alternance', {
    body: m.texte ?? '',
    icon: '/icones/icone-192.png',
    badge: '/icones/badge-96.png',
    lang: 'fr',
    tag: 'annonces',
    renotify: true,
    data: { offre: m.offre },
  })];
  if (m.nonLues && navigator.setAppBadge) taches.push(navigator.setAppBadge(m.nonLues).catch(() => {}));
  e.waitUntil(Promise.all(taches));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { offre } = e.notification.data ?? {};
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    if (!page) return self.clients.openWindow(offre ? `/#offre=${offre}` : '/');
    page.postMessage({ offre });
    return page.focus();
  })());
});
