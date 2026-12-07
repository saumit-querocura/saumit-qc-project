// Off-site backups: signing (AWS's published example), encryption, and uploads to a fake S3 server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xf-offsite-'));
const seen = [];
const store = new Map();
let server;
let off;

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      seen.push({ method: req.method, url: req.url, headers: req.headers, size: body.length });
      // The payload hash the client signed must match what actually arrived
      if (req.headers['x-amz-content-sha256'] !== crypto.createHash('sha256').update(body).digest('hex')) { res.statusCode = 400; return res.end('<Error><Message>bad hash</Message></Error>'); }
      if (!/^AWS4-HMAC-SHA256 Credential=KEYID\/\d{8}\/test-region\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(req.headers.authorization || '')) { res.statusCode = 403; return res.end('<Error><Message>bad auth</Message></Error>'); }
      if (req.method === 'PUT') store.set(req.url, body);
      if (req.method === 'DELETE') store.delete(req.url);
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    QC_DATA_DIR: dir, QC_S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`, QC_S3_BUCKET: 'bk', QC_S3_REGION: 'test-region',
    QC_S3_KEY_ID: 'KEYID', QC_S3_SECRET: 'SECRET', QC_BACKUP_KEY: 'correct horse battery staple', QC_BACKUP_KEEP: '3',
  });
  off = await import('../src/offsite.js');
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('request signing matches the example in the AWS documentation', () => {
  const h = off.signV4({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { range: 'bytes=0-9' },
    payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', region: 'us-east-1',
    keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', date: new Date('2013-05-24T00:00:00Z') });
  assert.equal(h.signature, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

test('backups are encrypted before they leave the server, and only the passphrase opens them', async () => {
  const file = path.join(dir, 'sample.db');
  fs.writeFileSync(file, 'SQLite format 3\0 secret team data');
  assert.equal(off.offsiteStatus().enabled, true);
  assert.equal(await off.uploadBackup(off.teamKey(7, 1), file), true);
  const stored = store.get('/bk/teams/team-7/day-01.db.xfb');
  assert.ok(stored, 'uploaded to the team\'s day slot');
  assert.ok(!stored.includes(Buffer.from('secret team data')), 'the provider never sees the data');
  assert.equal(off.decrypt(stored, 'correct horse battery staple').toString(), 'SQLite format 3\0 secret team data');
  assert.throws(() => off.decrypt(stored, 'wrong passphrase!!!!'));
  assert.equal(off.offsiteStatus().uploads, 1);
});

test('deleting a team removes all of its off-site copies; failures are reported, not thrown', async () => {
  await off.uploadBackup(off.teamKey(9, 0), path.join(dir, 'sample.db'));
  await off.uploadBackup(off.teamKey(9, 2), path.join(dir, 'sample.db'));
  await off.removeTeamCopies(9);
  assert.equal([...store.keys()].filter((k) => k.includes('team-9')).length, 0);
  assert.equal(seen.filter((r) => r.method === 'DELETE' && r.url.includes('team-9')).length, 3, 'one per kept day');
  process.env.QC_S3_SECRET = '';
  assert.equal(off.offsiteStatus().enabled, false);
  process.env.QC_S3_SECRET = 'SECRET';
  process.env.QC_BACKUP_KEY = 'short';
  assert.equal(off.offsiteStatus().enabled, false, 'a weak passphrase is refused');
  assert.match(off.offsiteStatus().problems[0], /QC_BACKUP_KEY/);
  process.env.QC_BACKUP_KEY = 'correct horse battery staple';
  server.close(); // storage unreachable
  assert.equal(await off.uploadBackup(off.teamKey(7, 0), path.join(dir, 'sample.db')), false);
  assert.ok(off.offsiteStatus().last_error);
});

test('on AWS, backups use the machine role: short-lived keys with a session token, refreshed before they expire', async () => {
  const { instanceCredentials, _resetInstanceCredentials, signV4 } = await import('../src/offsite.js');
  _resetInstanceCredentials();
  const calls = [];
  const exp = (min) => new Date(Date.now() + min * 60e3).toISOString();
  let n = 0;
  const fetcher = async (url, opts = {}) => {
    calls.push([opts.method || 'GET', url.replace(/^http:\/\/[^/]+/, ''), opts.headers]);
    if (url.endsWith('/api/token')) return { text: async () => 'tok' };
    if (url.endsWith('/security-credentials/')) return { text: async () => 'agram-server\n' };
    n++;
    return { json: async () => ({ AccessKeyId: `AKIA${n}`, SecretAccessKey: 's', Token: 'session', Expiration: exp(n === 1 ? 3 : 60) }) };
  };
  const a = await instanceCredentials({ fetcher });
  assert.equal(calls[0][0], 'PUT'); // IMDSv2: a token first
  assert.equal(calls[1][2]['X-aws-ec2-metadata-token'], 'tok');
  assert.equal(a.AccessKeyId, 'AKIA1');
  const b = await instanceCredentials({ fetcher }); // expiring in 3 minutes: refreshed
  assert.equal(b.AccessKeyId, 'AKIA2');
  const c = await instanceCredentials({ fetcher }); // good for an hour: cached
  assert.equal(c.AccessKeyId, 'AKIA2');
  const h = signV4({ method: 'PUT', host: 'b.s3.ap-south-1.amazonaws.com', path: '/x', headers: { 'x-amz-security-token': 'session' }, payloadHash: 'UNSIGNED-PAYLOAD', region: 'ap-south-1', keyId: 'AKIA2', secret: 's' });
  assert.match(h.authorization, /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token/);
  _resetInstanceCredentials();
});

test('role mode needs no stored key and defaults to the region\'s S3 address', async () => {
  const before = { ...process.env };
  Object.assign(process.env, { QC_S3_AWS_ROLE: '1', QC_S3_BUCKET: 'agram-backups', QC_S3_REGION: 'ap-south-1', QC_BACKUP_KEY: 'a-long-enough-passphrase' });
  delete process.env.QC_S3_KEY_ID; delete process.env.QC_S3_SECRET; delete process.env.QC_S3_ENDPOINT;
  const { offsiteStatus } = await import('../src/offsite.js');
  const s = offsiteStatus();
  assert.equal(s.configured, true); assert.equal(s.enabled, true);
  for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k];
  Object.assign(process.env, before);
});
