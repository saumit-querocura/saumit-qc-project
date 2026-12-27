import test from 'node:test';
import assert from 'node:assert/strict';
import { placeFromLink, placeHash, placeLink, readPlace } from '../src/places.js';

test('every kind of screen survives being written to an address and read back', () => {
  const routes = [{ view: 'home' }, { view: 'my' }, { view: 'project', id: 12 }, { view: 'project', id: 12, tab: 'overview' }, { view: 'person', id: 4 },
    { view: 'messages' }, { view: 'messages', id: 8 }, { view: 'shared', id: 2 }, { view: 'shared', tab: 'admin' }, { view: 'events', id: 5 },
    { view: 'notebooks' }, { view: 'notebooks', id: 4 }, { view: 'notebooks', id: 4, page: 31 }, { view: 'notebooks', page: 31 },
    { view: 'workflows', form: 7 }, { view: 'settings', tab: 'notifications' }, { view: 'search', q: 'naïve & 50% off? #3' }];
  for (const route of routes) for (const task of [null, 55]) assert.deepEqual(readPlace(placeHash(3, route, task)), { team: 3, route, task });
});

test('addresses are readable, and things that only matter once stay out of them', () => {
  assert.equal(placeHash(3, { view: 'project', id: 12, tab: 'tasks' }, 55), '#/3/project/12/task-55');
  assert.equal(placeHash(3, { view: 'notebooks', template: 'exam' }), '#/3/notebooks');
  assert.equal(placeHash(3, { view: 'integrations', connector: 'google' }), '#/3/integrations');
  assert.equal(placeHash(null, { view: 'home' }), null);
  assert.equal(placeHash(3, { view: 'nowhere' }), null);
});

test('anything that is not an Agram address is ignored', () => {
  for (const bad of ['', '#', '#main-content', '#/', '#/home', '#/0/home', '#/3', '#/3/nowhere', '#/3/__proto__', '#/3/home<script>', '#/-1/home', null]) assert.equal(readPlace(bad), null, String(bad));
  assert.deepEqual(readPlace('#/3/project'), { team: 3, route: { view: 'home' }, task: null });
  assert.deepEqual(readPlace('#/3/messages/abc'), { team: 3, route: { view: 'messages' }, task: null });
  assert.equal(readPlace('#/3/search?q=%E0%A4%A').team, 3);
});

test('only links to this same Agram open inside the app', () => {
  const link = placeLink('https://agram.work/', 3, { view: 'messages', id: 8 });
  assert.equal(link, 'https://agram.work/app#/3/messages/8');
  assert.deepEqual(placeFromLink(link, 'https://agram.work'), { team: 3, route: { view: 'messages', id: 8 }, task: null });
  for (const other of ['https://agram.work.evil.test/app#/3/home', 'http://agram.work/app#/3/home', 'https://agram.work/pricing.html#/3/home', 'https://agram.work/app', 'javascript:alert(1)', undefined])
    assert.equal(placeFromLink(other, 'https://agram.work'), null);
});
