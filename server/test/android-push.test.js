import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'agram-android-push-'));
process.env.QC_DATA_DIR = dir;
delete process.env.QC_PUSH;
delete process.env.QC_ANDROID_FCM_ACCOUNTS;
process.env.QC_ANDROID_FCM_CREDENTIALS = join(dir, 'test-only.json');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
writeFileSync(process.env.QC_ANDROID_FCM_CREDENTIALS, JSON.stringify({
  project_id: 'agram-test-only', client_email: 'test@example.invalid',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
}));
const { accounts, closeAll } = await import('../src/db.js');
const { androidPushReady, registerAndroidPush, testAndroidPush, sendAndroidPush, nativeMessage, readAndroidNote, parseCredentials, hasNativeAndroid } = await import('../src/android-push.js');
const { pushToUser } = await import('../src/push.js');
const { stopHashing } = await import('../src/hashing.js');
await import('../src/security.js');

test('native Android push sends only to the signed-in installation and no message content reaches FCM', async t => {
  t.after(() => { stopHashing(); closeAll(); rmSync(dir, { recursive: true, force: true }); });
  const { lastInsertRowid: user } = accounts.prepare("INSERT INTO users (name, email, password_hash) VALUES ('QA', 'qa@example.invalid', 'irrelevant')").run();
  const { lastInsertRowid: other } = accounts.prepare("INSERT INTO users (name, email, password_hash) VALUES ('Other', 'other@example.invalid', 'irrelevant')").run();
  const session = accounts.prepare('INSERT INTO sessions (id, user_id) VALUES (?, ?)');
  session.run('s1', user);
  session.run('s2', user);
  session.run('s3', other);
  const token = 'token-A'.repeat(9);
  const second = 'token-B'.repeat(9);
  assert.equal(androidPushReady(user), true); // on for everyone once the Firebase key is set
  process.env.QC_ANDROID_FCM_ACCOUNTS = 'none';
  assert.equal(androidPushReady(user), false);
  assert.equal(registerAndroidPush('s1', token), null);
  process.env.QC_ANDROID_FCM_ACCOUNTS = `${user},oops`;
  assert.equal(androidPushReady(user), false);
  process.env.QC_ANDROID_FCM_ACCOUNTS = String(user);
  assert.equal(registerAndroidPush('s3', token), null);
  assert.equal(hasNativeAndroid(Number(user)), false);
  const first = registerAndroidPush('s1', token);
  const { binding, key } = first;
  assert.match(key, /^[\w-]{32}$/);
  assert.notEqual(key, binding);
  assert.deepEqual(registerAndroidPush('s1', token), first);
  assert.equal(hasNativeAndroid(Number(user)), true);
  assert.equal(registerAndroidPush('s2', 'bad'), null);
  registerAndroidPush('s2', second);
  let sent = [];
  let unregistered = false;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.match(opts.body.get('assertion'), /^[\w-]+\.[\w-]+\.[\w-]+$/);
      return Response.json({ access_token: 'synthetic-access', expires_in: 3600 });
    }
    assert.equal(url, 'https://fcm.googleapis.com/v1/projects/agram-test-only/messages:send');
    assert.equal(opts.headers.Authorization, 'Bearer synthetic-access');
    sent.push(JSON.parse(opts.body).message);
    return unregistered ? Response.json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 }) : Response.json({ name: 'fake' });
  });
  assert.equal(await testAndroidPush('s1'), true);
  assert.deepEqual(sent.map(x => [x.token, x.data.kind, x.data.binding]), [[token, 'test', binding]]);
  sent = [];
  sendAndroidPush(Number(user), {
    kind: 'message', title: 'Private team', body: 'Private text',
    team_id: 7, conversation_id: 2, link: 'https://not-an-app-link.invalid',
  }, 45);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 2);
  assert.ok(sent.every(x => x.data.team_id === '7' && x.data.conversation_id === '2' && x.android.ttl === '45s'));
  assert.ok(sent.every(x => !JSON.stringify(x).includes('Private') && !x.data.link && !x.notification));
  assert.ok(sent.every(x => !JSON.stringify(x).includes(key)));
  // The phone fetches the words with its own key, once. Wrong keys, bindings or ids get nothing.
  const mine = sent.find(x => x.data.binding === binding);
  assert.match(mine.data.note, /^[\w-]{22}$/);
  assert.equal(readAndroidNote({ binding, key: 'x'.repeat(32), id: mine.data.note }), null);
  const otherDevice = sent.find(x => x.data.binding !== binding);
  assert.equal(readAndroidNote({ binding, key, id: otherDevice.data.note }), null);
  assert.equal(readAndroidNote({ binding, key }), null);
  assert.deepEqual(readAndroidNote({ binding, key, id: mine.data.note }), { title: 'Private team', body: 'Private text' });
  assert.equal(readAndroidNote({ binding, key, id: mine.data.note }), null);
  sent = [];
  // Use the actual common push router that receives the task assignment event.
  // The fallback Web Push list is deliberately empty for a native-only user.
  pushToUser(Number(user), {
    kind: 'notification', event_type: 'assigned', team_id: 7, task_id: 8,
    body: 'Private task title', title: 'Private workspace name',
  }, { teamId: 7 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 2);
  assert.ok(sent.every(x => x.data.kind === 'assignment' && x.data.team_id === '7' &&
    x.data.task_id === '8' && !JSON.stringify(x).includes('Private')));
  // Prior registrations are also gated if the pilot scope changes.
  sent = [];
  process.env.QC_ANDROID_FCM_ACCOUNTS = String(other);
  assert.equal(await testAndroidPush('s1'), false);
  sendAndroidPush(user, { kind: 'message' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, []);
  process.env.QC_ANDROID_FCM_ACCOUNTS = 'all';
  process.env.QC_PUSH = 'off';
  assert.equal(androidPushReady(other), false);
  assert.equal(await testAndroidPush('s1'), false);
  delete process.env.QC_PUSH;
  const changed = registerAndroidPush('s3', token);
  assert.notEqual(changed.binding, binding);
  assert.notEqual(changed.key, key);
  assert.equal(await testAndroidPush('s1'), false); // token reassigned, previous account loses it
  accounts.prepare("DELETE FROM sessions WHERE id = 's2'").run();
  assert.equal(await testAndroidPush('s2'), false);
  assert.equal(accounts.prepare("SELECT 1 FROM android_push_devices WHERE session_id = 's2'").get(), undefined);
  unregistered = true;
  assert.equal(await testAndroidPush('s3'), false);
  unregistered = false;
  assert.equal(await testAndroidPush('s3'), false); // unregistered no longer stored
  assert.deepEqual(nativeMessage({ kind: 'notification', event_type: 'assigned', task_id: 8, title: 'Private' }, binding),
    { kind: 'assignment', binding, task_id: '8' });
  assert.deepEqual(nativeMessage({ kind: 'bad', view: 'x ;', link: 'event:43' }, binding),
    { kind: 'notification', binding, link: 'event:43' });
});

test('the Firebase key can be a file path, the JSON itself, or base64 JSON (Parameter Store)', () => {
  const json = JSON.stringify({ project_id: 'agram-abc12', client_email: 'a@b.invalid', private_key: 'k' });
  const file = join(mkdtempSync(join(tmpdir(), 'agram-fcm-')), 'key.json');
  writeFileSync(file, json);
  for (const raw of [json, file, Buffer.from(json).toString('base64'), `  ${json}\n`]) {
    assert.equal(parseCredentials(raw).project_id, 'agram-abc12');
  }
  assert.equal(parseCredentials(''), null);
  assert.throws(() => parseCredentials(Buffer.from('{"project_id":"x"}').toString('base64')));
});
