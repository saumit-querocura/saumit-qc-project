import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

test('a version 13 workspace keeps existing task attachments and gets retry keys', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'agram-task-file-migration-'));
  const prior = process.env.QC_DATA_DIR;
  process.env.QC_DATA_DIR = root;
  let storage;
  t.after(() => {
    storage?.closeAll();
    if (prior === undefined) delete process.env.QC_DATA_DIR;
    else process.env.QC_DATA_DIR = prior;
    rmSync(root, { recursive: true, force: true });
  });
  storage = await import('../src/db.js');
  const team = 17;
  storage.teamDb(team).exec(`
    INSERT INTO users (id, name, email, password_hash) VALUES (1, 'Nila', 'nila@example.test', '');
    INSERT INTO tasks (id, title, creator_id) VALUES (2, 'Existing task', 1);
    INSERT INTO attachments (id, task_id, user_id, name, size, stored)
      VALUES (3, 2, 1, 'brief.txt', 5, 'existing-encrypted-file');
  `);
  storage.closeTeamDb(team);

  const v13 = new DatabaseSync(storage.teamDbPath(team));
  try {
    v13.exec('DROP INDEX idx_task_upload_key; ALTER TABLE attachments DROP COLUMN upload_key; PRAGMA user_version = 13');
  } finally { v13.close(); }

  const upgraded = storage.teamDb(team);
  assert.equal(upgraded.prepare("PRAGMA user_version").get().user_version, storage.SCHEMA_VERSION);
  assert.deepEqual({ ...upgraded.prepare('SELECT name, size, stored, upload_key FROM attachments WHERE id = 3').get() },
    { name: 'brief.txt', size: 5, stored: 'existing-encrypted-file', upload_key: null });
  const insert = upgraded.prepare("INSERT INTO attachments (task_id, user_id, name, size, stored, upload_key) VALUES (2, 1, 'notes.txt', 5, ?, 'retry-key')");
  insert.run('new-encrypted-file');
  assert.throws(() => insert.run('same-key-different-file'), /UNIQUE constraint failed/);
  assert.deepEqual(upgraded.prepare('PRAGMA foreign_key_check').all(), []);

  storage.closeTeamDb(team);
  const v15 = new DatabaseSync(storage.teamDbPath(team));
  try {
    v15.exec("DROP TABLE enterprise_setup; PRAGMA user_version = 15");
  } finally { v15.close(); }
  const v16 = storage.teamDb(team);
  assert.equal(v16.prepare('PRAGMA user_version').get().user_version, storage.SCHEMA_VERSION);
  assert.equal(v16.prepare('SELECT COUNT(*) AS n FROM enterprise_setup').get().n, 0);
  assert.equal(v16.prepare('SELECT stored FROM attachments WHERE id=3').get().stored, 'existing-encrypted-file');
});
