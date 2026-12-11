// Service worker mínimo: permite instalar o PWA, abre a casca do app sem rede e mostra as notificações (DEC-045).
// Nunca guarda respostas da API (cupons e acesso são sempre conferidos ao vivo).
const CACHE = 'cdr-shell-v2';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest', '/marca/clube-do-role-192.png']))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/')));
});

// Notificação cifrada pelo servidor; o navegador entrega o texto já decifrado.
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data ? e.data.text() : '' }; }
  const title = typeof m.title === 'string' && m.title ? m.title : 'Clube do Rolê';
  e.waitUntil(self.registration.showNotification(title, {
    body: typeof m.body === 'string' ? m.body : '',
    icon: '/marca/clube-do-role-192.png',
    badge: '/marca/clube-do-role-192.png',
    tag: typeof m.tag === 'string' ? m.tag : undefined,
    data: { url: typeof m.url === 'string' ? m.url : '/#/conta' },
  }));
});
// Toque na notificação: abre (ou foca) o app. Só endereços do próprio site.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || '/#/conta', location.origin);
  const url = target.origin === location.origin ? target.href : location.origin + '/#/conta';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === location.origin);
    if (open) return open.focus().then(c => (c && 'navigate' in c ? c.navigate(url) : c));
    return self.clients.openWindow(url);
  }));
});
