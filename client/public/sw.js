// X-factor service worker: shows notifications (messages, tasks, incoming calls) when X-factor isn't open,
// and opens the right place when one is clicked.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch { p = { title: 'X-factor', body: event.data?.text() || '' }; }
  event.waitUntil((async () => {
    // If X-factor is open and in front, it already shows this itself
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (p.kind !== 'call' && wins.some((w) => w.focused && w.visibilityState === 'visible')) return;
    const call = p.kind === 'call';
    await self.registration.showNotification(p.title || 'X-factor', {
      body: p.body || '',
      tag: p.tag,
      renotify: true,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      requireInteraction: call, // a call stays on screen until answered or dismissed
      vibrate: call ? [400, 200, 400, 200, 400, 200, 400] : [120],
      data: p,
      actions: call ? [{ action: 'answer', title: 'Answer' }] : p.kind === 'message' ? [{ action: 'reply', title: 'Open chat' }] : [],
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  const p = event.notification.data || {};
  event.notification.close();
  const params = new URLSearchParams();
  if (p.team_id) params.set('team', p.team_id);
  if (p.kind === 'call') params.set('call', p.call_id);
  else if (p.conversation_id) params.set('chat', p.conversation_id);
  else if (p.link?.startsWith('chat:')) params.set('chat', p.link.slice(5));
  else if (p.link?.startsWith('page:')) params.set('page', p.link.slice(5));
  else if (p.task_id) params.set('task', p.task_id);
  const url = new URL(`./?${params}`, self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.focus(); win.postMessage({ type: 'open', team: p.team_id, call: p.call_id, chat: p.conversation_id || (p.link?.startsWith('chat:') ? Number(p.link.slice(5)) : null), page: p.link?.startsWith('page:') ? Number(p.link.slice(5)) : null, task: p.task_id }); return; }
    await self.clients.openWindow(url);
  })());
});
