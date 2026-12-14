// Agram service worker: shows notifications (messages, tasks, incoming calls) when Agram isn't open,
// and opens the right place when one is clicked.
// It also keeps the app itself on this device, so Agram opens without internet (your work comes from
// the copy the app saves; changes wait in its outbox). The team's data (/api) is never cached here.
const SHELL = 'xf-shell-v5';
const appClient = (win) => {
  const url = new URL(win.url);
  return url.origin === self.location.origin && ['/app', '/index.html'].includes(url.pathname);
};
const androidClient = (win) => new URL(win.url).searchParams.get('source') === 'android-app';
const APP = './app'; // the app's page (the address's front page can be the website, which is never kept)
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then((c) => c.addAll([APP, './manifest.webmanifest', './logo.png'])).catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('xf-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.endsWith('/sw.js')) return;
  // The public site has unversioned paths; let HTTP caching revalidate them rather than serving stale app-shell entries.
  if (url.pathname.startsWith('/site/')) return;
  // Media players request byte ranges. Partial HTTP 206 responses cannot be put in Cache Storage.
  if ((url.pathname.startsWith('/audio/') || url.pathname.startsWith('/media/')) && req.headers.has('range')) return;
  // Pages: the newest from the server, or the saved copy when offline (or the server is slow to answer)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 6000))]);
        if (res.ok && res.headers.get('X-Agram-Page') === 'app') cache.put(APP, res.clone());
        return res;
      } catch {
        // Offline: the app (it shows your saved work); the website pages need the internet
        return (await cache.match(APP)) || Response.error();
      }
    })());
    return;
  }
  // App files (named by their content, so a saved copy is always right): saved copy first, refreshed in the background
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const hit = await cache.match(req);
    const fresh = fetch(req).then((res) => { if (res.ok && res.type === 'basic') cache.put(req, res.clone()); return res; }).catch(() => null);
    return hit || (await fresh) || Response.error();
  })());
});

self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch { p = { title: 'Agram', body: event.data?.text() || '' }; }
  event.waitUntil((async () => {
    // If Agram is open and in front, it already shows this itself
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const activeApp = wins.some(w => appClient(w) && w.focused && w.visibilityState === 'visible'
      && (p.delivery !== 'android' || androidClient(w)));
    if (p.kind !== 'call' && activeApp) return;
    const call = p.kind === 'call', reminder = p.kind === 'reminder';
    await self.registration.showNotification(p.title || 'Agram', {
      body: p.body || '',
      tag: p.tag,
      renotify: !['android', 'phone'].includes(p.delivery),
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      requireInteraction: call || reminder, // persistent fallback where the OS supports it
      vibrate: call ? [400, 200, 400, 200, 400, 200, 400] : reminder ? [350, 180, 350] : [120],
      data: p,
      actions: call ? [{ action: 'answer', title: 'Answer' }] : p.kind === 'message' ? [{ action: 'reply', title: 'Open chat' }] : p.event_type === 'assigned' ? [{ action: 'open-task', title: 'Open task' }] : [],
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
  else if (Number.isSafeInteger(p.shared_chat_id) && p.shared_chat_id > 0) params.set('shared_chat', p.shared_chat_id);
  else if (p.link?.startsWith('chat:')) params.set('chat', p.link.slice(5));
  else if (p.link?.startsWith('page:')) params.set('page', p.link.slice(5));
  else if (p.link?.startsWith('event:')) params.set('event', p.link.slice(6));
  else if (p.task_id) params.set('task', p.task_id);
  else if (['inbox', 'digest'].includes(p.view)) params.set('view', p.view);
  if (p.delivery === 'android') params.set('source', 'android-app');
  const url = new URL(`./app?${params}`, self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Target only Agram app windows. A marketing or download page can't open a conversation.
    const clients = wins.filter(appClient);
    const win = p.delivery === 'android' ? clients.find(androidClient) : clients[0];
    if (win) {
      await win.focus();
      win.postMessage({ type:'open', team:p.team_id, call:params.get('call'), chat:params.get('chat'),
        page:params.get('page'), event:params.get('event'), task:params.get('task'), view:params.get('view'), sharedChat:params.get('shared_chat') });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
