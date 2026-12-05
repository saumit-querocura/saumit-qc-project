import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('an existing v12 workspace gets its missing chat reply column without losing messages', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'agram-chat-migration-'));
  const priorDataDir = process.env.QC_DATA_DIR;
  let storage;
  t.after(() => {
    storage?.closeAll();
    if (priorDataDir === undefined) delete process.env.QC_DATA_DIR;
    else process.env.QC_DATA_DIR = priorDataDir;
    rmSync(root, { recursive: true, force: true });
  });
  process.env.QC_DATA_DIR = root;
  storage = await import('../src/db.js');

  // Build a real on-disk workspace with data, then reproduce the schema that shipped
  // at v12 before reply_to_id was added without advancing the schema version.
  const teamId = 17;
  const seed = storage.teamDb(teamId);
  seed.exec(`
    INSERT INTO users (id, email, name, password_hash) VALUES
      (1, 'sender@example.test', 'Sender', ''), (2, 'receiver@example.test', 'Receiver', '');
    INSERT INTO conversations (id, kind, direct_key, created_by) VALUES (3, 'direct', '1:2', 1);
    INSERT INTO conversation_members (conversation_id, user_id) VALUES (3, 1), (3, 2);
    INSERT INTO messages (id, conversation_id, user_id, body, client_key)
      VALUES (9, 3, 1, 'Message saved before the upgrade', 'original-message-key');
  `);
  storage.closeTeamDb(teamId);

  const v12 = new DatabaseSync(storage.teamDbPath(teamId));
  try {
    v12.exec('ALTER TABLE messages DROP COLUMN reply_to_id; PRAGMA user_version = 12');
    assert.equal(v12.prepare('PRAGMA user_version').get().user_version, 12);
    assert.equal(v12.prepare('PRAGMA table_info(messages)').all().some(c => c.name === 'reply_to_id'), false);
  } finally { v12.close(); }

  const upgraded = storage.teamDb(teamId);
  assert.equal(upgraded.prepare('PRAGMA table_info(messages)').all().find(c => c.name === 'reply_to_id')?.type, 'INTEGER');
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, storage.SCHEMA_VERSION);
  const get = id => ({ ...upgraded.prepare('SELECT conversation_id, user_id, body, client_key, reply_to_id FROM messages WHERE id = ?').get(id) });
  assert.deepEqual(get(9), { conversation_id: 3, user_id: 1, body: 'Message saved before the upgrade', client_key: 'original-message-key', reply_to_id: null });
  const result = upgraded.prepare('INSERT INTO messages (conversation_id, user_id, kind, body, data, client_key, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(3, 2, 'text', 'Reply saved after the upgrade', '{}', 'reply-message-key', 9);
  const replyId = Number(result.lastInsertRowid);
  assert.deepEqual(get(replyId), { conversation_id: 3, user_id: 2, body: 'Reply saved after the upgrade', client_key: 'reply-message-key', reply_to_id: 9 });
  assert.deepEqual(upgraded.prepare('PRAGMA foreign_key_check').all(), []);

  storage.closeTeamDb(teamId);
  const reopened = storage.teamDb(teamId);
  assert.equal(reopened.prepare('SELECT reply_to_id FROM messages WHERE id = ?').get(replyId).reply_to_id, 9);
  assert.equal(reopened.prepare('SELECT COUNT(*) n FROM messages').get().n, 2);
});
