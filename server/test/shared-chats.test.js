// Shared chats between organisations: end-to-end against a real server on a temporary database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4900 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agram-shared-'));
let server;
const tok = {}, uid = {}, team = {};
const links = {};

async function call(who, method, url, body, teamId) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(teamId ? { 'X-Team': String(teamId) } : {}), ...(who ? { Authorization: `Bearer ${tok[who]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const tokenOf = (link) => new URL(link).searchParams.get('shared');

before(async () => {
  server = spawn(process.execPath, ['--no-warnings', 'src/index.js'], {
    env: { ...process.env, PORT: String(PORT), QC_DATA_DIR: dataDir, QC_DIGEST: 'off', QC_BACKUPS: 'off', QC_SHARED_SWEEP: 'off', QC_PUSH_TEST_LOG: path.join(dataDir, 'push.log'), QC_MAIL_TEST_LOG: path.join(dataDir, 'mail.log'), QC_PUBLIC_URL: 'https://agram.example.com', QC_VERIFY_EMAIL: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stderr.on('data', (d) => { log += d; if (process.env.SHOW_LOG) process.stderr.write(d); });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE + '/health')).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 59) throw new Error('server did not start: ' + log);
  }
  // Two organisations (Acme and Beta), a freelancer with no team (Gus) and a stranger (Eve)
  const reg = async (key, name, invite) => {
    const r = await call(null, 'POST', '/auth/register', { name, email: `${key}@${key === 'zoe' || key === 'yan' ? 'beta.io' : key === 'gus' ? 'freelance.dev' : key === 'eve' ? 'nowhere.net' : 'acme.com'}`, password: 'mango river lantern', ...(invite ? { invite_code: invite } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    tok[key] = r.data.token; uid[key] = r.data.user.id;
  };
  await reg('ada', 'Ada Admin');
  team.acme = (await call('ada', 'POST', '/teams', { name: 'Acme' })).data.team.id;
  const acmeCode = (await call('ada', 'GET', '/bootstrap', undefined, team.acme)).data.team.invite_code;
  await reg('ben', 'Ben Member', acmeCode);
  await reg('zoe', 'Zoe Admin');
  team.beta = (await call('zoe', 'POST', '/teams', { name: 'Beta' })).data.team.id;
  const betaCode = (await call('zoe', 'GET', '/bootstrap', undefined, team.beta)).data.team.invite_code;
  await reg('yan', 'Yan Member', betaCode);
  await reg('gus', 'Gus Guest');
  await reg('eve', 'Eve Stranger');
});
after(() => { server?.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('safe defaults: only admins and managers start shared chats, and invites must be real outside addresses', async () => {
  const ben = await call('ben', 'POST', '/shared-chats', { name: 'Nope' }, team.acme);
  assert.equal(ben.status, 403);
  assert.equal(ben.data.reason, 'shared_role');
  const inside = await call('ada', 'POST', '/shared-chats', { name: 'x', invite_emails: ['ben@acme.com'] }, team.acme);
  assert.equal(inside.status, 400);
  assert.match(inside.data.error, /already in your team/);
  assert.equal((await call('ada', 'POST', '/shared-chats', { name: 'x', invite_emails: ['not-an-email'] }, team.acme)).status, 400);
});

test('an admin starts a chat and invites people by email; each invite is a single-use, email-bound link', async () => {
  const r = await call('ada', 'POST', '/shared-chats', { name: 'Launch plan', purpose: 'Acme × Beta launch', invite_emails: ['yan@beta.io', 'zoe@beta.io', 'gus@freelance.dev'] }, team.acme);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  uid.chat = r.data.chat.id;
  assert.equal(r.data.chat.organisations.length, 1);
  assert.equal(r.data.chat.you.can_invite, true);
  for (const i of r.data.invites) {
    assert.match(i.link, /^https:\/\/agram\.example\.com\/\?shared=/);
    assert.equal(i.emailed, true);
    links[i.email.split('@')[0]] = tokenOf(i.link);
  }
  const mail = fs.readFileSync(path.join(dataDir, 'mail.log'), 'utf8');
  assert.match(mail, /zoe@beta\.io/);
  assert.match(mail, /Ada Admin \(Acme\) invited you/);
  // The chat is not part of Acme's own chats, search or files
  const convs = await call('ada', 'GET', '/conversations', undefined, team.acme);
  assert.ok(!convs.data.some((c) => c.name === 'Launch plan'));
});

test('someone else signed in cannot use or even see an invite meant for another address', async () => {
  const peek = await call('eve', 'GET', `/shared-invites/${links.zoe}`);
  assert.equal(peek.status, 200);
  assert.equal(peek.data.email_matches, false);
  assert.equal(peek.data.chat, undefined, 'no chat details for the wrong person');
  assert.match(peek.data.email_hint, /^z.*@beta\.io$/);
  const steal = await call('eve', 'POST', `/shared-invites/${links.zoe}/accept`, { as: 'guest' });
  assert.equal(steal.status, 403);
  assert.equal(steal.data.reason, 'invite_email');
  assert.equal((await call('eve', 'GET', '/shared-invites/bogus-token-that-is-long-enough')).status, 404);
  assert.equal((await call('eve', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
});

test('a member who joins for their organisation needs their admin’s approval; the admin approves from their team', async () => {
  const preview = await call('yan', 'GET', `/shared-invites/${links.yan}`);
  assert.equal(preview.data.chat.name, 'Launch plan');
  assert.equal(preview.data.from.org, 'Acme');
  assert.deepEqual(preview.data.options.map((o) => [o.as, o.outcome]), [['team', 'request'], ['guest', 'join']]);
  const r = await call('yan', 'POST', `/shared-invites/${links.yan}/accept`, { as: 'team', team_id: team.beta });
  assert.equal(r.status, 202);
  assert.equal(r.data.status, 'pending');
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 404, 'nothing is visible before approval');
  // Beta's admin is told in their Inbox, and sees the request in Beta's shared chat overview
  const inbox = await call('zoe', 'GET', '/notifications', undefined, team.beta);
  assert.ok(inbox.data.some((n) => n.type === 'shared' && /Launch plan/.test(n.message)));
  const overview = await call('zoe', 'GET', '/shared-chat-admin', undefined, team.beta);
  const pending = overview.data.chats.find((c) => c.status === 'pending');
  assert.equal(pending.requested_by, 'Yan Member');
  assert.deepEqual(pending.organisations.map((o) => o.name), ['Acme']);
  // Only Beta's admins can approve Beta's requests
  assert.equal((await call('yan', 'POST', `/shared-chat-admin/requests/${pending.party_id}/approve`, {}, team.beta)).status, 403);
  assert.equal((await call('ada', 'POST', `/shared-chat-admin/requests/${pending.party_id}/approve`, {}, team.acme)).status, 404);
  assert.equal((await call('zoe', 'POST', `/shared-chat-admin/requests/${pending.party_id}/approve`, {}, team.beta)).status, 200);
  const chat = await call('yan', 'GET', `/shared-chats/${uid.chat}`);
  assert.equal(chat.status, 200);
  assert.deepEqual(chat.data.organisations.map((o) => o.name), ['Acme', 'Beta']);
  // Both organisations' own audit logs record it
  const betaAudit = await call('zoe', 'GET', '/admin/audit', undefined, team.beta);
  assert.ok(betaAudit.data.some((e) => e.action === 'shared_chat.org_joined'));
  const acmeAudit = await call('ada', 'GET', '/admin/audit', undefined, team.acme);
  assert.ok(acmeAudit.data.some((e) => e.action === 'shared_chat.org_joined' && e.detail.org === 'Beta'));
});

test('once an organisation is connected, its other invited people join straight in; a single guest joins as themselves', async () => {
  const zoe = await call('zoe', 'GET', `/shared-invites/${links.zoe}`);
  assert.equal(zoe.data.options.find((o) => o.as === 'team').outcome, 'join');
  assert.equal((await call('zoe', 'POST', `/shared-invites/${links.zoe}/accept`, { as: 'team', team_id: team.beta })).status, 201);
  const gus = await call('gus', 'GET', `/shared-invites/${links.gus}`);
  assert.deepEqual(gus.data.options, [{ as: 'guest', outcome: 'join' }], 'no team of his own: guest only');
  const joined = await call('gus', 'POST', `/shared-invites/${links.gus}/accept`, { as: 'guest' });
  assert.equal(joined.status, 201);
  assert.equal(joined.data.chat.as.kind, 'guest');
  // Invites work once
  const again = await call('gus', 'POST', `/shared-invites/${links.gus}/accept`, { as: 'guest' });
  assert.equal(again.status, 410);
});

test('external people are clearly marked, and email addresses stay inside each organisation', async () => {
  const sent = await call('ada', 'POST', `/shared-chats/${uid.chat}/messages`, { body: 'Hello Beta!', client_key: 'k-ada-1' });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.external, false);
  const seen = await call('zoe', 'GET', `/shared-chats/${uid.chat}/messages`);
  const m = seen.data.find((x) => x.body === 'Hello Beta!');
  assert.equal(m.external, true);
  assert.equal(m.author.org, 'Acme');
  // Retrying with the same key never posts twice
  assert.equal((await call('ada', 'POST', `/shared-chats/${uid.chat}/messages`, { body: 'Hello Beta!', client_key: 'k-ada-1' })).data.id, sent.data.id);
  const detail = await call('zoe', 'GET', `/shared-chats/${uid.chat}`);
  const ada = detail.data.members.find((x) => x.name === 'Ada Admin');
  const yan = detail.data.members.find((x) => x.name === 'Yan Member');
  const gus = detail.data.members.find((x) => x.name === 'Gus Guest');
  assert.equal(ada.external, true);
  assert.equal(ada.org, 'Acme');
  assert.equal(ada.email, undefined, 'no emails across organisations');
  assert.equal(yan.email, 'yan@beta.io', 'colleagues see each other');
  assert.equal(gus.guest, true);
  assert.equal(gus.external, true);
  // Realtime and push reach the other members (push log stands in for devices)
  await new Promise((r) => setTimeout(r, 200));
  const pushes = fs.readFileSync(path.join(dataDir, 'push.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(pushes.some((p) => p.userId === uid.zoe && p.payload.title === 'Ada Admin · Launch plan'));
  assert.ok(!pushes.some((p) => p.userId === uid.ada && p.payload.shared_chat_id), 'the sender gets no push');
});

test('typing signals reach members only, and are never stored', async () => {
  assert.equal((await call('zoe', 'POST', `/shared-chats/${uid.chat}/typing`, {})).status, 200);
  assert.equal((await call('zoe', 'POST', `/shared-chats/${uid.chat}/typing`, {})).status, 200, 'a quick repeat is fine, just not sent again');
  assert.equal((await call('eve', 'POST', `/shared-chats/${uid.chat}/typing`, {})).status, 404, 'a stranger cannot signal into the chat');
  const msgs = await call('ada', 'GET', `/shared-chats/${uid.chat}/messages`);
  assert.ok(!msgs.data.some((m) => /typing/i.test(m.body || '')));
});

test('each organisation manages only its own people and its own people’s messages', async () => {
  assert.equal((await call('ben', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
  assert.equal((await call('ada', 'POST', `/shared-chats/${uid.chat}/members`, { account_ids: [uid.yan] })).status, 400, 'cannot add another organisation’s people');
  assert.equal((await call('ada', 'POST', `/shared-chats/${uid.chat}/members`, { account_ids: [uid.ben] })).status, 200);
  const bens = await call('ben', 'POST', `/shared-chats/${uid.chat}/messages`, { body: 'Ben here' });
  assert.equal(bens.status, 201);
  assert.equal((await call('zoe', 'DELETE', `/shared-chats/${uid.chat}/members/${uid.ben}`)).status, 403);
  assert.equal((await call('zoe', 'DELETE', `/shared-chats/${uid.chat}/messages/${bens.data.id}`)).status, 403);
  assert.equal((await call('zoe', 'PATCH', `/shared-chats/${uid.chat}/messages/${bens.data.id}`, { body: 'edited' })).status, 403);
  // Acme's admin can remove Acme's own people's messages
  assert.equal((await call('ada', 'DELETE', `/shared-chats/${uid.chat}/messages/${bens.data.id}`)).status, 200);
  const acmeAudit = await call('ada', 'GET', '/admin/audit', undefined, team.acme);
  assert.ok(acmeAudit.data.some((e) => e.action === 'shared_chat.message_deleted'));
  // Guests and members can't invite; members can't change their organisation's settings
  assert.equal((await call('gus', 'POST', `/shared-chats/${uid.chat}/invites`, { email: 'x@y.com' })).status, 403);
  assert.equal((await call('ben', 'POST', `/shared-chats/${uid.chat}/invites`, { email: 'x@y.com' })).status, 403);
  assert.equal((await call('ben', 'PATCH', `/shared-chats/${uid.chat}/party`, { retention_days: 5 })).status, 403);
  // Only the hosting organisation renames the chat
  assert.equal((await call('zoe', 'PATCH', `/shared-chats/${uid.chat}`, { name: 'Ours now' })).status, 403);
  assert.equal((await call('ada', 'PATCH', `/shared-chats/${uid.chat}`, { name: 'Launch room' })).data.name, 'Launch room');
});

test('files are allowed only while every organisation allows them (the strictest wins)', async () => {
  const up = (who) => fetch(`${BASE}/shared-chats/${uid.chat}/files`, { method: 'POST', headers: { Authorization: `Bearer ${tok[who]}`, 'Content-Type': 'application/octet-stream', 'X-File-Name': 'brief.txt', 'X-File-Type': 'text/plain' }, body: 'launch brief' });
  const first = await up('ada');
  assert.equal(first.status, 201);
  const msg = await first.json();
  const got = await fetch(`${BASE}/shared-chats/${uid.chat}/files/${msg.file.id}`, { headers: { Authorization: `Bearer ${tok.gus}` } });
  assert.equal(await got.text(), 'launch brief');
  const off = await call('zoe', 'PATCH', `/shared-chats/${uid.chat}/party`, { allow_files: false });
  assert.equal(off.status, 200);
  assert.equal(off.data.files_allowed, false);
  const refused = await up('ada');
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).reason, 'files_off');
  assert.equal((await fetch(`${BASE}/shared-chats/${uid.chat}/files/${msg.file.id}`, { headers: { Authorization: `Bearer ${tok.gus}` } })).status, 403);
  // Everyone can see why, in the chat's own history
  const detail = await call('gus', 'GET', `/shared-chats/${uid.chat}`);
  assert.ok(detail.data.events.some((e) => e.action === 'org.settings' && e.org === 'Beta' && e.detail.allow_files === 0));
  await call('zoe', 'PATCH', `/shared-chats/${uid.chat}/party`, { allow_files: true });
});

test('team policy: domain allow-list, turning shared chats off, and who may invite', async () => {
  assert.equal((await call('ben', 'PUT', '/shared-chat-admin/policy', { who_can_invite: 'member' }, team.acme)).status, 403);
  const bad = await call('ada', 'PUT', '/shared-chat-admin/policy', { allowed_domains: ['not a domain'] }, team.acme);
  assert.equal(bad.status, 400);
  const set = await call('ada', 'PUT', '/shared-chat-admin/policy', { allowed_domains: ['beta.io'], retention_days: 90 }, team.acme);
  assert.deepEqual(set.data.allowed_domains, ['beta.io']);
  const outside = await call('ada', 'POST', `/shared-chats/${uid.chat}/invites`, { email: 'someone@other.org' });
  assert.equal(outside.status, 400);
  assert.match(outside.data.error, /@beta\.io/);
  assert.equal((await call('ada', 'POST', `/shared-chats/${uid.chat}/invites`, { email: 'new@beta.io' })).status, 201);
  await call('ada', 'PUT', '/shared-chat-admin/policy', { allowed_domains: [] }, team.acme);
  // Turning shared chats off for Beta closes the chat to Beta's people at once
  await call('zoe', 'PUT', '/shared-chat-admin/policy', { enabled: false }, team.beta);
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
  await call('zoe', 'PUT', '/shared-chat-admin/policy', { enabled: true }, team.beta);
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 200);
  const policyAudit = await call('zoe', 'GET', '/admin/audit', undefined, team.beta);
  assert.ok(policyAudit.data.some((e) => e.action === 'policy.shared_chats'));
});

test('losing access to your team (paused or removed) closes its shared chats too', async () => {
  await call('zoe', 'PATCH', `/users/${uid.yan}`, { active: false }, team.beta);
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
  assert.ok(!(await call('yan', 'GET', '/shared-chats')).data.chats.length);
  await call('zoe', 'PATCH', `/users/${uid.yan}`, { active: true }, team.beta);
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 200);
});

test('people in several teams see which teams they can start from; admins trust or block other organisations', async () => {
  assert.deepEqual((await call('ada', 'GET', '/shared-chats')).data.can_start, [{ team_id: team.acme, team_name: 'Acme' }]);
  assert.deepEqual((await call('yan', 'GET', '/shared-chats')).data.can_start, [], 'members can’t start one by default');
  // Beta's admin sees who Beta works with, without reading any messages
  const conn = await call('zoe', 'GET', '/shared-chat-admin/connections', undefined, team.beta);
  assert.equal(conn.status, 200);
  const acme = conn.data.organisations.find((o) => o.team_id === team.acme);
  assert.equal(acme.name, 'Acme');
  assert.equal(acme.chats, 1);
  assert.equal(conn.data.guests, 1);
  assert.equal((await call('yan', 'GET', '/shared-chat-admin/connections', undefined, team.beta)).status, 403);
  // Only organisations Beta has actually worked with can be trusted or blocked, and never Beta itself
  assert.equal((await call('zoe', 'PUT', '/shared-chat-admin/policy', { trusted_team_ids: [team.beta] }, team.beta)).status, 400);
  assert.equal((await call('zoe', 'PUT', '/shared-chat-admin/policy', { trusted_team_ids: [999999] }, team.beta)).status, 400);
  // Trusted: anyone in Beta may connect Beta to Acme's chats without waiting for an admin
  assert.deepEqual((await call('zoe', 'PUT', '/shared-chat-admin/policy', { trusted_team_ids: [team.acme] }, team.beta)).data.trusted_team_ids, [team.acme]);
  const second = await call('ada', 'POST', '/shared-chats', { name: 'Second', invite_emails: ['yan@beta.io'] }, team.acme);
  const t2 = tokenOf(second.data.invites[0].link);
  const p2 = await call('yan', 'GET', `/shared-invites/${t2}`);
  assert.deepEqual(p2.data.options.find((o) => o.as === 'team'), { as: 'team', team_id: team.beta, team_name: 'Beta', outcome: 'connect', trusted: true });
  const in2 = await call('yan', 'POST', `/shared-invites/${t2}/accept`, { as: 'team', team_id: team.beta });
  assert.equal(in2.status, 201);
  assert.equal(in2.data.status, 'active');
  // The colleague picker lists people from the chat's own side, whichever team is open, and only for people who can add them
  const mates = await call('ada', 'GET', `/shared-chats/${second.data.chat.id}/colleagues`, undefined, team.beta);
  assert.equal(mates.status, 200);
  assert.ok(Array.isArray(mates.data) && mates.data.every((u) => u.id && u.name && !('email' in u)));
  const inChat = (await call('ada', 'GET', `/shared-chats/${second.data.chat.id}`)).data.members.map((m) => m.account_id);
  assert.ok(mates.data.every((u) => !inChat.includes(u.id)), 'nobody already in the chat is offered');
  assert.deepEqual((await call('yan', 'GET', `/shared-chats/${second.data.chat.id}/colleagues`)).data, []);
  // Blocked: blocking replaces trust, and new connections between the two are refused either way round
  const blocked = await call('zoe', 'PUT', '/shared-chat-admin/policy', { blocked_team_ids: [team.acme] }, team.beta);
  assert.deepEqual([blocked.data.trusted_team_ids, blocked.data.blocked_team_ids], [[], [team.acme]]);
  const third = await call('ada', 'POST', '/shared-chats', { name: 'Third', invite_emails: ['yan@beta.io'] }, team.acme);
  const t3 = tokenOf(third.data.invites[0].link);
  assert.equal((await call('yan', 'GET', `/shared-invites/${t3}`)).data.options.find((o) => o.as === 'team').outcome, 'blocked');
  const refused = await call('yan', 'POST', `/shared-invites/${t3}/accept`, { as: 'team', team_id: team.beta });
  assert.equal(refused.status, 403);
  assert.equal(refused.data.reason, 'shared_blocked');
  // The block list keeps Acme visible to Beta's admins so it can be lifted
  assert.ok((await call('zoe', 'GET', '/shared-chat-admin/connections', undefined, team.beta)).data.organisations.find((o) => o.team_id === team.acme).blocked);
  await call('zoe', 'PUT', '/shared-chat-admin/policy', { blocked_team_ids: [] }, team.beta);
  // Tidy up: the extra chats are erased once everyone has left
  for (const c of [second.data.chat.id, third.data.chat.id]) assert.equal((await call('ada', 'POST', `/shared-chats/${c}/party/leave`, {})).status, 200);
  assert.equal((await call('yan', 'DELETE', `/shared-chats/${second.data.chat.id}/members/${uid.yan}`)).status, 200);
});

test('an admin exports what their organisation can see; members cannot', async () => {
  assert.equal((await call('ben', 'GET', `/shared-chats/${uid.chat}/export`)).status, 403);
  const ex = await call('ada', 'GET', `/shared-chats/${uid.chat}/export`);
  assert.equal(ex.status, 200);
  assert.ok(ex.data.messages.some((m) => m.text === 'Hello Beta!' && m.organisation === 'Acme'));
  assert.ok((await call('ada', 'GET', '/admin/audit', undefined, team.acme)).data.some((e) => e.action === 'shared_chat.exported'));
});

test('an organisation leaves (optionally taking its messages); the host can disconnect a guest; the last one out erases the chat', async () => {
  await call('yan', 'POST', `/shared-chats/${uid.chat}/messages`, { body: 'From Beta' });
  assert.equal((await call('yan', 'POST', `/shared-chats/${uid.chat}/party/leave`, {})).status, 403, 'only Beta admins take Beta out');
  assert.equal((await call('zoe', 'POST', `/shared-chats/${uid.chat}/party/leave`, { erase_our_messages: true })).status, 200);
  assert.equal((await call('yan', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
  const left = await call('ada', 'GET', `/shared-chats/${uid.chat}`);
  assert.deepEqual(left.data.organisations.map((o) => o.name), ['Acme', 'Gus Guest']);
  const msgs = await call('ada', 'GET', `/shared-chats/${uid.chat}/messages`);
  assert.ok(!msgs.data.some((m) => m.body === 'From Beta'), 'Beta took its own messages with it');
  assert.ok(msgs.data.some((m) => m.body === 'Hello Beta!'), 'Acme keeps its own');
  const gusParty = left.data.organisations.find((o) => o.kind === 'guest');
  assert.equal((await call('ben', 'DELETE', `/shared-chats/${uid.chat}/parties/${gusParty.id}`)).status, 403);
  assert.equal((await call('ada', 'DELETE', `/shared-chats/${uid.chat}/parties/${gusParty.id}`)).status, 200);
  assert.equal((await call('gus', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
  const file = path.join(dataDir, 'shared');
  assert.equal(fs.readdirSync(file).filter((f) => f.endsWith('.db')).length, 1);
  assert.equal((await call('ada', 'POST', `/shared-chats/${uid.chat}/party/leave`, {})).status, 200);
  assert.equal(fs.readdirSync(file).filter((f) => f.endsWith('.db')).length, 0, 'nobody left: the conversation file is erased');
  assert.equal((await call('ada', 'GET', `/shared-chats/${uid.chat}`)).status, 404);
});

test('starting is quick: an email is enough, colleagues come in at once, and AI assistants stay out', async () => {
  assert.equal((await call('ada', 'POST', '/shared-chats', {}, team.acme)).status, 400, 'a name or an invite is needed');
  assert.equal((await call('ada', 'POST', '/shared-chats', { invite_emails: ['priya@client-co.com'], member_ids: [uid.eve] }, team.acme)).status, 400, 'only colleagues from your own team');
  const quick = await call('ada', 'POST', '/shared-chats', { invite_emails: ['priya@client-co.com', 'sam@client-co.com', 'zed@beta.io'], member_ids: [uid.ben] }, team.acme);
  assert.equal(quick.status, 201, JSON.stringify(quick.data));
  assert.equal(quick.data.chat.name, 'Acme × Client Co & Beta');
  assert.equal(quick.data.invites.length, 3);
  const forBen = await call('ben', 'GET', `/shared-chats/${quick.data.chat.id}`);
  assert.equal(forBen.status, 200, 'the colleague is in from the start');
  assert.equal((await call('ada', 'POST', '/shared-chats', { name: 'Named', invite_emails: ['x@gamma.dev'] }, team.acme)).data.chat.name, 'Named');
  const key = await call('ada', 'POST', '/integrations/tokens', { name: 'Assistant', write: true, team_id: team.acme });
  assert.equal(key.status, 201);
  const viaToken = await fetch(BASE + '/shared-chats', { headers: { Authorization: `Bearer ${key.data.token}`, 'X-Team': String(team.acme) } });
  assert.equal(viaToken.status, 403, 'shared chats stay closed to API tokens and AI assistants');
});
