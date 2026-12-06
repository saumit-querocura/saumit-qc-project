import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('v16 chat databases safely add isolated threads and cascade deleted roots', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agram-thread-migration-'));
  process.env.QC_DATA_DIR = dir;
  const storage = await import('../src/db.js');
  const teamId = 8319;
  t.after(() => { storage.closeAll(); rmSync(dir,{recursive:true,force:true}); });
  const ws = storage.teamDb(teamId);
  ws.exec(`
    INSERT INTO users (id, email, name, password_hash) VALUES (1, 'thread@example.test', 'Writer', '');
    INSERT INTO conversations (id, kind, name, created_by) VALUES (7, 'group', 'Release crew', 1);
    INSERT INTO conversation_members (conversation_id, user_id, last_read_id) VALUES (7, 1, 9);
    INSERT INTO messages (id, conversation_id, user_id, body, reply_to_id)
      VALUES (9, 7, 1, 'Original message', NULL), (10, 7, 1, 'Existing quoted reply', 9);
    DROP TABLE chat_thread_reads;
    DROP TABLE chat_thread_replies;
    PRAGMA user_version = 16;
  `);
  storage.closeTeamDb(teamId);
  const upgraded = storage.teamDb(teamId);
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, storage.SCHEMA_VERSION);
  upgraded.prepare('INSERT INTO chat_thread_replies (root_id,user_id,body,client_key) VALUES (?,?,?,?)').run(9,1,'Side reply','test-key');
  assert.equal(upgraded.prepare('SELECT COUNT(*) n FROM messages').get().n, 2);
  assert.equal(upgraded.prepare('SELECT last_read_id FROM conversation_members WHERE conversation_id=7 AND user_id=1').get().last_read_id, 9);
  assert.equal(upgraded.prepare('SELECT reply_to_id FROM messages WHERE id=10').get().reply_to_id, 9);
  storage.closeTeamDb(teamId);
  const reopened = storage.teamDb(teamId);
  assert.equal(reopened.prepare('SELECT body FROM chat_thread_replies WHERE root_id=9').get().body, 'Side reply');
  // Reopen an older thread-capable database before read pointers existed.
  reopened.exec('DROP TABLE chat_thread_reads; DROP INDEX idx_chat_thread_author; PRAGMA user_version=17');
  storage.closeTeamDb(teamId);
  const withReads = storage.teamDb(teamId);
  assert.equal(withReads.prepare('PRAGMA user_version').get().user_version, storage.SCHEMA_VERSION);
  const { id: reply } = withReads.prepare('SELECT id FROM chat_thread_replies WHERE root_id=9').get();
  withReads.prepare('INSERT INTO chat_thread_reads (root_id,user_id,last_read_id) VALUES (9,1,?)').run(reply);
  withReads.prepare('DELETE FROM messages WHERE id=9').run();
  assert.equal(withReads.prepare('SELECT COUNT(*) n FROM chat_thread_replies').get().n, 0);
  assert.equal(withReads.prepare('SELECT COUNT(*) n FROM chat_thread_reads').get().n, 0);
  assert.deepEqual(withReads.prepare('PRAGMA foreign_key_check').all(), []);
  withReads.exec('DROP TABLE decision_marks; PRAGMA user_version=18');
  storage.closeTeamDb(teamId);
  const decisions = storage.teamDb(teamId);
  assert.equal(decisions.prepare('PRAGMA user_version').get().user_version, storage.SCHEMA_VERSION);
  decisions.prepare('INSERT INTO decision_marks(owner_id,message_id,title) VALUES (1,10,?)').run('Follow this outcome');
  decisions.prepare('DELETE FROM messages WHERE id=10').run();
  assert.equal(decisions.prepare('SELECT title FROM decision_marks').get().title,'Follow this outcome');
  decisions.prepare('DELETE FROM users WHERE id=1').run();
  assert.equal(decisions.prepare('SELECT COUNT(*) n FROM decision_marks').get().n,0);
  assert.deepEqual(decisions.prepare('PRAGMA foreign_key_check').all(),[]);
});
