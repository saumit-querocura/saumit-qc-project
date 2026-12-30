// Daily call time: the limits follow the relay's monthly traffic and the number of active people, and a call
// can't start (or goes on) once someone's time for the day is used up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-call-time-'));
process.env.QC_DATA_DIR = dir;
process.env.QC_TURN_URL = 'turn:turn.example.test:3478';
process.env.QC_TURN_SECRET = 'test-only-secret';
for (const k of ['QC_CF_TURN_KEY_ID', 'QC_CF_TURN_TOKEN', 'QC_METERED_DOMAIN', 'QC_METERED_KEY', 'QC_RELAY_MONTHLY_GB', 'QC_RELAY_BUDGET_SHARE', 'QC_CALL_MAX_VOICE_MIN', 'QC_CALL_MAX_VIDEO_MIN', 'QC_CALL_MIN_VOICE_MIN', 'QC_CALL_MIN_VIDEO_MIN', 'QC_CALL_LIMITS']) delete process.env[k];
const { accounts, closeAll } = await import('../src/db.js');
const budget = await import('../src/call-budget.js');
test.after(() => { closeAll(); fs.rmSync(dir, { recursive: true, force: true }); });

const addPeople = (n, seen = new Date().toISOString()) => {
  const add = accounts.prepare("INSERT INTO users (name, email, password_hash, last_seen) VALUES ('P', ?, 'x', ?)");
  for (let i = 0; i < n; i++) add.run(`p${Math.random()}@example.invalid`, seen);
};

test('limits shrink as more people use Agram and as the month\'s relay traffic is used', () => {
  // Pin the clock to mid-month: the daily limit is the month's budget spread over the days left, so near month-end
  // (only a day or two left) each person's share is large enough to stay at the cap however many people there are.
  const realNow = Date.now;
  Date.now = () => Date.UTC(2026, 5, 15); // 15 June 2026, 16 days left in the month
  const active = new Date(Date.now()).toISOString();
  try {
    addPeople(10, active);
    addPeople(50, '2020-01-01T00:00:00Z'); // not active for years: not counted
    budget.forgetLimitsCache();
    const few = budget.currentLimits();
    assert.equal(few.active_users, 10);
    assert.equal(few.budget_gb, 8192); // 80% of Oracle's free 10 TB
    assert.equal(few.voice_min, 240); // plenty of traffic: the caps apply
    assert.equal(few.video_min, 120);
    assert.equal(few.relay_open, true);

    addPeople(20000, active);
    budget.forgetLimitsCache();
    const many = budget.currentLimits();
    assert.ok(many.video_min < few.video_min && many.voice_min < few.voice_min, JSON.stringify(many));
    assert.ok(many.video_min >= 5 && many.voice_min >= 10, 'never below the minimums');

    // Most of the month's traffic used: limits drop to the minimums, and at the budget the relay closes.
    budget.addRelayBytes(8000 * 1024 ** 3);
    budget.forgetLimitsCache();
    const tight = budget.currentLimits();
    assert.ok(tight.video_min <= many.video_min);
    assert.equal(tight.relay_open, true);
    budget.addRelayBytes(500 * 1024 ** 3);
    assert.equal(budget.currentLimits().relay_open, false, 'closes straight away when the budget runs out');
  } finally {
    Date.now = realNow;
    budget.forgetLimitsCache();
  }
});

test('voice and video time are counted separately per person per day', () => {
  budget.forgetLimitsCache();
  const user = Number(accounts.prepare("INSERT INTO users (name, email, password_hash) VALUES ('Q', 'q@example.invalid', 'x')").run().lastInsertRowid);
  const l = budget.currentLimits();
  assert.equal(budget.secondsLeft(user, 'video'), l.video_min * 60);
  budget.addCallTime(user, 'video', 90, true);
  budget.addCallTime(user, 'voice', 30, false);
  assert.equal(budget.secondsLeft(user, 'video'), l.video_min * 60 - 90);
  assert.equal(budget.secondsLeft(user, 'voice'), l.voice_min * 60 - 30);
  assert.deepEqual(budget.callTimeToday(user).video, { limit_min: l.video_min, used_min: 1 });
  process.env.QC_CALL_LIMITS = 'off';
  budget.forgetLimitsCache();
  assert.equal(budget.secondsLeft(user, 'video'), Infinity);
  delete process.env.QC_CALL_LIMITS;
  budget.forgetLimitsCache();
});

test('the share of calls that use the relay is measured, starting from a cautious guess', () => {
  const before = budget.relayShare();
  assert.ok(before > 0.05 && before <= 1);
  const u = Number(accounts.prepare("INSERT INTO users (name, email, password_hash) VALUES ('R', 'r@example.invalid', 'x')").run().lastInsertRowid);
  budget.addCallTime(u, 'voice', 100 * 3600, false); // lots of direct calls
  assert.ok(budget.relayShare() < before);
  assert.ok(budget.relayShare() >= 0.05);
});

test('the free monthly traffic follows the relay in use: own relay 10 TB, Cloudflare 1,000 GB', () => {
  assert.equal(budget.settings().monthly_gb, 10240);
  const keep = { url: process.env.QC_TURN_URL, secret: process.env.QC_TURN_SECRET };
  delete process.env.QC_TURN_URL; delete process.env.QC_TURN_SECRET;
  process.env.QC_CF_TURN_KEY_ID = 'id'; process.env.QC_CF_TURN_TOKEN = 'token';
  assert.equal(budget.settings().monthly_gb, 1000);
  process.env.QC_RELAY_MONTHLY_GB = '1500';
  assert.equal(budget.settings().monthly_gb, 1500, 'an explicit setting wins');
  delete process.env.QC_RELAY_MONTHLY_GB; delete process.env.QC_CF_TURN_KEY_ID; delete process.env.QC_CF_TURN_TOKEN;
  assert.equal(budget.settings().monthly_gb, 50, 'unknown relays: cautious');
  process.env.QC_TURN_URL = keep.url; process.env.QC_TURN_SECRET = keep.secret;
});

test('days reset at midnight India time', () => {
  assert.equal(budget.dayKey(Date.parse('2026-12-08T18:29:00Z')), '2026-12-08');
  assert.equal(budget.dayKey(Date.parse('2026-12-08T18:31:00Z')), '2026-12-09');
  assert.equal(budget.secondsToReset(Date.parse('2026-12-08T18:00:00Z')), 30 * 60);
});

test('a real server refuses a video call when the day\'s video time is used up, and offers voice', async (t) => {
  const PORT = 5300 + Math.floor(Math.random() * 300);
  const BASE = `http://127.0.0.1:${PORT}/api`;
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-call-time-srv-'));
  const server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: data, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off',
      QC_PUSH_TEST_LOG: path.join(data, 'push.log'), QC_MAIL_TEST_LOG: path.join(data, 'mail.log'),
      QC_CALL_MAX_VIDEO_MIN: '0', QC_CALL_MIN_VIDEO_MIN: '0' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  t.after(() => { server.kill('SIGTERM'); fs.rmSync(data, { recursive: true, force: true }); });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  const post = async (url, body, token, team) => (await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(team ? { 'X-Team': String(team) } : {}) }, body: JSON.stringify(body) })).json();
  const a = await post('/auth/register', { name: 'Ana', email: 'ana@x.com', password: 'mango river lantern' });
  const team = (await post('/teams', { name: 'Calls', timezone: 'Asia/Kolkata' }, a.token)).team.id;
  const boot = await (await fetch(BASE + '/bootstrap', { headers: { Authorization: `Bearer ${a.token}`, 'X-Team': String(team) } })).json();
  const b = await post('/auth/register', { name: 'Bo', email: 'bo@x.com', password: 'mango river lantern', invite_code: boot.team.invite_code });
  const cfg = await (await fetch(BASE + '/calls/config', { headers: { Authorization: `Bearer ${a.token}`, 'X-Team': String(team) } })).json();
  assert.equal(cfg.call_time.video.limit_min, 0);
  assert.ok(cfg.call_time.voice.limit_min >= 10);
  const ws = await new Promise((resolve) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${a.token}&team=${team}`); w.inbox = []; w.onmessage = (e) => w.inbox.push(JSON.parse(e.data)); w.onopen = () => resolve(w); });
  const waitFor = async (type) => { for (let i = 0; i < 50; i++) { const m = ws.inbox.find((x) => x.type === type); if (m) { ws.inbox.splice(ws.inbox.indexOf(m), 1); return m.payload; } await new Promise((r) => setTimeout(r, 40)); } throw new Error(`no ${type}`); };
  ws.send(JSON.stringify({ type: 'call:start', call_id: 'limit-call-0001', to: [b.user.id], video: true }));
  const err = await waitFor('call:error');
  assert.equal(err.limit, true);
  assert.match(err.error, /used today's 0 minutes of video calls.*voice calls/);
  ws.send(JSON.stringify({ type: 'call:start', call_id: 'limit-call-0002', to: [b.user.id], video: false }));
  const ok = await waitFor('call:started');
  assert.ok(ok.seconds_left >= 600);
  ws.send(JSON.stringify({ type: 'call:leave', call_id: 'limit-call-0002' }));
  ws.close();
});

test('QC_CALLS=off turns calls off for everyone: the apps hide them and the server refuses to start one', async (t) => {
  const PORT = 5600 + Math.floor(Math.random() * 300);
  const BASE = `http://127.0.0.1:${PORT}/api`;
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-calls-off-'));
  const server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: data, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_VERIFY_EMAIL: 'off',
      QC_PUSH_TEST_LOG: path.join(data, 'push.log'), QC_MAIL_TEST_LOG: path.join(data, 'mail.log'), QC_CALLS: 'off' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  t.after(() => { server.kill('SIGTERM'); fs.rmSync(data, { recursive: true, force: true }); });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  const post = async (url, body, token) => (await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
  const a = await post('/auth/register', { name: 'Ana', email: 'ana@x.com', password: 'mango river lantern' });
  const team = (await post('/teams', { name: 'Quiet', timezone: 'Asia/Kolkata' }, a.token)).team.id;
  const boot = await (await fetch(BASE + '/bootstrap', { headers: { Authorization: `Bearer ${a.token}`, 'X-Team': String(team) } })).json();
  assert.equal(boot.calls, false);
  const b = await post('/auth/register', { name: 'Bo', email: 'bo@x.com', password: 'mango river lantern', invite_code: boot.team.invite_code });
  const ws = await new Promise((resolve) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${a.token}&team=${team}`); w.inbox = []; w.onmessage = (e) => w.inbox.push(JSON.parse(e.data)); w.onopen = () => resolve(w); });
  ws.send(JSON.stringify({ type: 'call:start', call_id: 'off-call-0001', to: [b.user.id], video: false }));
  for (let i = 0; i < 50 && !ws.inbox.some((m) => m.type === 'call:error'); i++) await new Promise((r) => setTimeout(r, 40));
  assert.match(ws.inbox.find((m) => m.type === 'call:error').payload.error, /not available/);
  assert.ok(!ws.inbox.some((m) => m.type === 'call:started'));
  ws.close();
});
