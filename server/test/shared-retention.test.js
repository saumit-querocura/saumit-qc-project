// Shared chat retention: each organisation's own rules, applied to a neutral copy. Runs in-process on a temp folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-shared-ret-'));
process.env.QC_DATA_DIR = dataDir;
let S, D;
const DAY = 864e5;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

before(async () => {
  D = await import('../src/db.js');
  S = await import('../src/shared-chats.js');
});
after(() => { S?.closeSharedChats(); D?.closeAll(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function setup({ acme = null, beta = null } = {}) {
  const a = D.accounts;
  const user = (email) => Number(a.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, 'x')").run(email, email.split('@')[0]).lastInsertRowid);
  const teamRow = (name) => Number(a.prepare('INSERT INTO teams (uid, name, invite_code) VALUES (?, ?, ?)').run(crypto.randomUUID(), name, D.newInviteCode()).lastInsertRowid);
  const sfx = Math.random().toString(36).slice(2, 8);
  const ada = user(`ada-${sfx}@acme.com`), zoe = user(`zoe-${sfx}@beta.io`);
  const t1 = teamRow('Acme'), t2 = teamRow('Beta');
  const uid = S.newChatUid();
  const chatId = Number(a.prepare('INSERT INTO shared_chats (uid, name) VALUES (?, ?)').run(uid, 'Launch').lastInsertRowid);
  const party = (team, days, host) => Number(a.prepare("INSERT INTO shared_parties (chat_id, kind, team_id, host, status, retention_days) VALUES (?, 'team', ?, ?, 'active', ?)").run(chatId, team, host, days).lastInsertRowid);
  const p1 = party(t1, acme, 1), p2 = party(t2, beta, 0);
  a.prepare('INSERT INTO shared_members (chat_id, account_id, party_id) VALUES (?, ?, ?), (?, ?, ?)').run(chatId, ada, p1, chatId, zoe, p2);
  const chat = S.chatById(chatId);
  const d = S.chatDb(uid);
  const msg = (party, author, days, body) => Number(d.prepare('INSERT INTO messages (author_id, party_id, body, created_at) VALUES (?, ?, ?, ?)').run(author, party, body, ago(days)).lastInsertRowid);
  return { chat, d, p1, p2, ada, zoe, msg };
}
const bodies = (d) => d.prepare('SELECT body FROM messages ORDER BY id').all().map((m) => m.body);

test('an organisation’s retention erases its own people’s messages for everyone, and leaves the others’ alone', () => {
  const { d, p1, p2, ada, zoe, msg } = setup({ acme: 30, beta: null });
  msg(p1, ada, 40, 'old acme');
  msg(p1, ada, 10, 'new acme');
  msg(p2, zoe, 40, 'old beta');
  S.sweepSharedRetention();
  assert.deepEqual(bodies(d), ['new acme', 'old beta']);
});

test('the shared copy goes once it is older than every organisation’s retention', () => {
  const { d, p1, p2, ada, zoe, msg } = setup({ acme: 30, beta: 90 });
  msg(p2, zoe, 100, 'very old beta');
  msg(p2, zoe, 60, 'beta, kept for Beta');
  msg(p1, ada, 60, 'acme, past Acme retention');
  S.sweepSharedRetention();
  assert.deepEqual(bodies(d), ['beta, kept for Beta']);
});

test('people only see what their own organisation keeps', () => {
  const { p1 } = setup({ acme: 30 });
  const party = S.partyById(p1);
  const cut = S.cutoffFor(party);
  assert.ok(Math.abs(Date.parse(cut) - (Date.now() - 30 * DAY)) < 5000);
  assert.equal(S.cutoffFor({ retention_days: null }), null);
});

test('files go with their messages, from disk too', () => {
  const { chat, d, p1, ada, msg } = setup({ acme: 7 });
  const m = msg(p1, ada, 8, 'file');
  fs.mkdirSync(S.chatFilesDir(chat.uid), { recursive: true });
  fs.writeFileSync(path.join(S.chatFilesDir(chat.uid), 'stored-1'), 'x');
  d.prepare("INSERT INTO files (message_id, name, mime, size, stored) VALUES (?, 'a.txt', 'text/plain', 1, 'stored-1')").run(m);
  assert.equal(S.sweepSharedRetention() >= 1, true);
  assert.equal(fs.existsSync(path.join(S.chatFilesDir(chat.uid), 'stored-1')), false);
});

test('a chat nobody is in any more is erased completely', () => {
  const { chat } = setup();
  D.accounts.prepare('DELETE FROM shared_parties WHERE chat_id = ?').run(chat.id);
  S.sweepSharedRetention();
  assert.equal(S.chatById(chat.id), null);
  assert.equal(fs.existsSync(S.chatDbPath(chat.uid)), false);
});

test('deleting a team removes it from its shared chats (the database cascades)', () => {
  const { chat, p1 } = setup();
  const team = S.partyById(p1).team_id;
  D.accounts.prepare('DELETE FROM teams WHERE id = ?').run(team);
  assert.equal(S.partyById(p1), null);
  assert.equal(S.membersOf(chat.id).length, 1);
});

test('policy changes are checked', () => {
  assert.equal(S.cleanPolicy({ who_can_invite: 'owner' }).error, 'who_can_invite must be admin, manager or member');
  assert.equal(S.cleanPolicy({ retention_days: 0 }).policy.retention_days, null);
  assert.ok(S.cleanPolicy({ retention_days: 5000 }).error);
  assert.deepEqual(S.cleanPolicy({ allowed_domains: '@Beta.io, partner.co.in' }).policy.allowed_domains, ['beta.io', 'partner.co.in']);
  assert.ok(S.cleanPolicy({ enabled: 'yes' }).error);
});

test('daily backups of each shared chat, pruned with the chat', () => {
  const { chat } = setup();
  S.backupSharedChats();
  const dir = path.join(dataDir, 'backups', 'shared', chat.uid);
  assert.equal(fs.readdirSync(dir).length, 1);
  S.backupSharedChats(); // not again within a day
  assert.equal(fs.readdirSync(dir).length, 1);
  S.eraseChat(chat);
  S.backupSharedChats();
  assert.equal(fs.existsSync(dir), false);
});
