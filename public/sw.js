// 通知の表示だけを行う（ページの保存はしないので、サイトの表示が古くなることはない）
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || '新しいハイライト', {
    body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/badge.png', data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) {
      try { await open.focus(); await open.navigate(url); return; } catch {}
    }
    await self.clients.openWindow(url);
  })());
});
