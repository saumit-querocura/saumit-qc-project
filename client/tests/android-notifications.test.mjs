import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const script = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const scope = 'https://agram.querocura.com/';
const tab = (pathname, extra = {}) => ({
  url: new URL(pathname, scope).href, focused: true, visibilityState: 'visible',
  async focus() {}, postMessage() {}, ...extra,
});
const env = (wins = []) => {
  const handlers = new Map(), shown = [], opened = [];
  const self = {
    location: { origin: new URL(scope).origin },
    registration: { scope, showNotification: async (title, options) => shown.push({ title, options }) },
    clients: { matchAll: async () => wins, openWindow: async url => opened.push(new URL(url)) },
    addEventListener: (name, cb) => handlers.set(name, cb),
  };
  runInNewContext(script, { self, URL, URLSearchParams });
  const dispatch = (name, e) => {
    let pending;
    handlers.get(name)({ ...e, waitUntil: p => { pending = p; } });
    return pending;
  };
  return { dispatch, shown, opened };
};

test('an ordinary browser window does not swallow an Android push', async () => {
  const { dispatch, shown } = env([tab('app')]);
  await dispatch('push', { data: { json: () => ({ title: 'Agram message', tag:'chat-1-2', kind: 'message', delivery: 'android' }) } });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].options.tag, 'chat-1-2');
  assert.equal(shown[0].options.renotify, false);
  assert.equal(shown[0].options.actions[0].title, 'Open chat');
});

test('a focused installed Agram window handles activity through live updates, without duplicate push', async () => {
  const { dispatch, shown } = env([tab('app?source=android-app')]);
  await dispatch('push', { data: { json: () => ({ kind:'message', delivery:'android' }) } });
  assert.equal(shown.length, 0);
});

test('Android notification taps open the app rather than a download page or regular tab', async () => {
  const { dispatch, opened } = env([tab('android.html?utm_source=download'), tab('app')]);
  await dispatch('notificationclick', { notification: { close() {}, data: { kind:'message', team_id:31, conversation_id:17, delivery:'android' } } });
  assert.equal(opened[0].pathname, '/app');
  assert.equal(opened[0].searchParams.get('source'), 'android-app');
  assert.equal(opened[0].searchParams.get('team'), '31');
  assert.equal(opened[0].searchParams.get('chat'), '17');
});

test('Android notification taps reuse the installed app and preserve destination', async () => {
  const seen = [];
  const { dispatch, opened } = env([tab('app'), tab('app?source=android-app', { postMessage: m => seen.push(m) })]);
  await dispatch('notificationclick', { notification: { close() {}, data: { kind:'notification', view:'digest', delivery:'android', team_id:9 } } });
  assert.equal(opened.length, 0);
  assert.equal(seen[0].team, 9);
  assert.equal(seen[0].view, 'digest');
});
