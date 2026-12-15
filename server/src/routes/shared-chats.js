// Shared chats with other organisations and single guests (see ../shared-chats.js for the model).
//   sharedChatsRouter        /api/shared-chats/…, /api/shared-invites/…  (a person's own chats, whichever team is open)
//   sharedChatAdminRouter    /api/shared-chat-admin/…                    (a team's admins: policy, oversight, approvals)
import { Router, raw } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { accounts, inTeam, db, now, currentTeamId } from '../db.js';
import { teamAccess, requestedTeamId, emailUnverified } from '../auth.js';
import { seal, unseal } from '../security.js';
import { sendToUser } from '../realtime.js';
import { pushToUser } from '../push.js';
import { notify } from '../services.js';
import { sendSharedChatInvite, publicLink } from '../mail.js';
import {
  access, chatById, partyById, partiesOf, activeParties, membersOf, partyName, accountById, teamRoleOf,
  policyOf, readPolicy, cleanPolicy, savePolicy, cleanRetention, roleAtLeast, filesAllowed, cutoffFor,
  chatDb, chatFilesDir, newChatUid, eraseChat, eraseMessages, chatEvent, auditTeams,
  newToken, hashToken, inviteByToken, inviteState, maskEmail, emailDomain, INVITE_DAYS, blockedBetween,
} from '../shared-chats.js';

const bad = (res, msg, code = 400, reason) => res.status(code).json({ error: msg, ...(reason ? { reason } : {}) });
const MB = 1024 * 1024;
const MAX_FILE = Number(process.env.QC_MAX_FILE_MB || 25) * MB;
const CHAT_QUOTA = Number(process.env.QC_SHARED_STORAGE_MB || 1024) * MB;
const MAX_PARTIES = 20, MAX_MEMBERS = 500, MAX_OPEN_INVITES = 50;
const EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
const EMAIL = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:]{1,253}\.[a-z]{2,63}$/i;
const id = (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

export const sharedChatsRouter = Router();
const r = sharedChatsRouter;
// Shared chats are for people, in Agram's own apps. API tokens and connected apps never reach them.
r.use(['/shared-chats', '/shared-invites'], (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.apiToken) return bad(res, 'Shared chats are not available to API tokens', 403, 'token_scope');
  next();
});

/** The chat and the caller's place in it, or a 404 (never says whether a chat exists to people outside it). */
function enter(req, res) {
  const a = access(req.account.id, id(req.params.id), teamAccess, emailUnverified);
  if (!a) { bad(res, 'Chat not found', 404); return null; }
  return a;
}
/** Can this person manage their organisation's side (members, retention, files, leaving)? */
function managesParty(a) {
  if (a.party.kind === 'guest') return true;
  return roleAtLeast(a.role, readPolicyFor(a.party.team_id).who_can_invite) || a.role === 'admin';
}
const readPolicyFor = (teamId) => policyOf(teamId);
const isPartyAdmin = (a) => a.party.kind === 'guest' || a.role === 'admin';

// ---- what people see -------------------------------------------------------------------------------------------
function visibilityClause(viewerParty, parties) {
  const clauses = [], args = [];
  const mine = cutoffFor(viewerParty);
  if (mine) { clauses.push('created_at >= ?'); args.push(mine); }
  for (const p of parties) {
    const cut = cutoffFor(p);
    if (cut) { clauses.push('NOT (party_id = ? AND created_at < ?)'); args.push(p.id, cut); }
  }
  return { sql: clauses.length ? ' AND ' + clauses.join(' AND ') : '', args };
}
function messageOut(chat, m, viewerPartyId, cache = new Map()) {
  const d = chatDb(chat.uid);
  const author = (accId, partyId) => {
    const key = `${accId}:${partyId}`;
    if (!cache.has(key)) {
      const acc = accId ? accountById(accId) : null;
      const p = partyId ? partyById(partyId) : null;
      cache.set(key, { name: acc?.name || 'Former member', color: acc?.color || '#888888', org: p ? (p.kind === 'team' ? partyName(p) : 'Guest') : null });
    }
    return cache.get(key);
  };
  const reactions = {};
  for (const x of d.prepare('SELECT emoji, account_id FROM reactions WHERE message_id = ? ORDER BY rowid').all(m.id)) (reactions[x.emoji] ||= []).push(x.account_id);
  const file = m.kind === 'file' ? d.prepare('SELECT id, name, mime, size FROM files WHERE message_id = ?').get(m.id) : null;
  const reply = m.reply_to_id ? d.prepare('SELECT id, author_id, kind, body FROM messages WHERE id = ?').get(m.reply_to_id) : null;
  return {
    id: m.id, chat_id: chat.id, author_id: m.author_id, party_id: m.party_id, kind: m.kind, body: m.body,
    data: JSON.parse(m.data || '{}'), created_at: m.created_at, edited_at: m.edited_at, reply_to_id: m.reply_to_id,
    reply: reply ? { ...reply, author: author(reply.author_id, null).name } : null,
    author: m.author_id ? author(m.author_id, m.party_id) : null,
    external: !!m.party_id && m.party_id !== viewerPartyId,
    file, reactions,
  };
}
function partyOut(p, viewer, counts) {
  const base = { id: p.id, kind: p.kind, name: partyName(p), host: !!p.host, status: p.status, yours: p.id === viewer.party.id, members: counts.get(p.id) || 0, retention_days: p.retention_days, allow_files: !!p.allow_files };
  return base;
}
function memberOut(m, viewer, party) {
  const acc = accountById(m.account_id);
  const same = m.party_id === viewer.party.id;
  return {
    account_id: m.account_id, party_id: m.party_id, name: acc?.name || 'Former member', color: acc?.color || '#888888',
    avatar: acc?.avatar || null, org: party ? partyName(party) : null, guest: party?.kind === 'guest', external: !same,
    // Email addresses stay inside each organisation: people only see the emails of their own colleagues.
    ...(same ? { email: acc?.email || null } : {}),
  };
}
function chatSummary(a) {
  const { chat, party, member } = a;
  const parties = activeParties(chat.id);
  const d = chatDb(chat.uid);
  const vis = visibilityClause(party, parties);
  const last = d.prepare(`SELECT * FROM messages WHERE 1=1${vis.sql} ORDER BY id DESC LIMIT 1`).get(...vis.args);
  const unread = d.prepare(`SELECT COUNT(*) n FROM messages WHERE id > ? AND (author_id IS NULL OR author_id <> ?)${vis.sql}`).get(member.last_read_id, a.member.account_id, ...vis.args).n;
  return {
    id: chat.id, name: chat.name, purpose: chat.purpose, created_at: chat.created_at,
    last_message_at: chat.last_message_at || chat.created_at, last_message: last ? messageOut(chat, last, party.id) : null,
    unread, last_read_id: member.last_read_id,
    as: { party_id: party.id, kind: party.kind, name: party.kind === 'team' ? partyName(party) : 'Yourself (guest)', team_id: party.team_id || null },
    organisations: parties.map((p) => ({ id: p.id, name: partyName(p), kind: p.kind, yours: p.id === party.id })),
  };
}
function chatDetail(a) {
  const { chat, party } = a;
  const parties = partiesOf(chat.id);
  const members = membersOf(chat.id);
  const counts = new Map();
  for (const m of members) counts.set(m.party_id, (counts.get(m.party_id) || 0) + 1);
  const byId = new Map(parties.map((p) => [p.id, p]));
  const active = parties.filter((p) => p.status === 'active');
  const events = chatDb(chat.uid).prepare('SELECT * FROM events ORDER BY id DESC LIMIT 50').all()
    .map((e) => ({ id: e.id, at: e.at, action: e.action, detail: JSON.parse(e.detail || '{}'), org: e.party_id ? partyName(byId.get(e.party_id) || partyById(e.party_id)) : null, actor: e.actor_id ? accountById(e.actor_id)?.name || 'Former member' : null }));
  const manage = managesParty(a);
  return {
    ...chatSummary(a),
    organisations: active.map((p) => partyOut(p, a, counts)),
    pending: parties.filter((p) => p.status === 'pending').map((p) => ({ id: p.id, name: partyName(p) })),
    members: members.filter((m) => byId.get(m.party_id)?.status === 'active').map((m) => memberOut(m, a, byId.get(m.party_id))),
    files_allowed: active.every((p) => p.allow_files),
    events,
    you: {
      account_id: a.member.account_id, party_id: party.id, role: a.role,
      can_invite: party.kind === 'team' && manage,
      can_manage: manage, is_party_admin: isPartyAdmin(a),
      can_rename: !!party.host && manage,
      can_export: party.kind === 'team' && a.role === 'admin',
      retention_days: party.retention_days, allow_files: !!party.allow_files,
    },
  };
}
/** Tell every member who can open the chat. `make(viewer)` builds what each one receives. */
function fanout(chat, type, make) {
  for (const m of membersOf(chat.id)) {
    const a = access(m.account_id, chat.id, teamAccess, emailUnverified);
    if (!a) continue;
    try { sendToUser(m.account_id, type, make(a)); } catch { /* realtime is best effort */ }
  }
}
const changed = (chat) => fanout(chat, 'shared:changed', () => ({ chat_id: chat.id }));

// ---- list, create -----------------------------------------------------------------------------------------------
r.get('/shared-chats', (req, res) => {
  const mine = accounts.prepare('SELECT chat_id FROM shared_members WHERE account_id = ?').all(req.account.id);
  const list = [];
  for (const { chat_id } of mine) {
    const a = access(req.account.id, chat_id, teamAccess, emailUnverified);
    if (a) list.push(chatSummary(a));
  }
  list.sort((x, y) => String(y.last_message_at).localeCompare(String(x.last_message_at)));
  // Invites to this person's email that they have not answered yet, so they can be found without the link
  const me = accountById(req.account.id);
  const waiting = accounts.prepare(`SELECT i.id, i.chat_id, i.expires_at, i.note, c.name chat_name, i.from_party_id FROM shared_invites i JOIN shared_chats c ON c.id = i.chat_id
    WHERE i.email = ? AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ? ORDER BY i.id DESC LIMIT 20`).all(me.email, now())
    .filter((i) => !list.some((c) => c.id === i.chat_id))
    .map((i) => ({ id: i.id, chat_id: i.chat_id, chat_name: i.chat_name, from: partyName(partyById(i.from_party_id)), expires_at: i.expires_at, note: i.note }));
  // The teams this person can start a shared chat from, so someone in many teams picks the right one
  const canStart = accounts.prepare("SELECT t.id, t.name FROM memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? AND t.kind = 'team' ORDER BY t.name").all(req.account.id)
    .filter((t) => { const role = teamRoleOf(req.account.id, t.id, teamAccess); const p = role && policyOf(t.id); return p && p.enabled && roleAtLeast(role, p.who_can_invite); })
    .map((t) => ({ team_id: t.id, team_name: t.name }));
  res.json({ chats: list, invites: waiting, can_start: canStart });
});

/** Start a shared chat from the team that is open, optionally inviting people straight away. */
r.post('/shared-chats', async (req, res) => {
  const teamId = requestedTeamId(req);
  const ta = teamAccess(req.account.id, teamId);
  if (ta.error) return bad(res, ta.error, ta.code, ta.reason);
  const team = accounts.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (team.kind !== 'team') return bad(res, 'Shared chats are started from a team, not a personal space');
  const policy = policyOf(teamId);
  if (!policy.enabled) return bad(res, 'Your team has turned shared chats off', 403, 'shared_off');
  if (!roleAtLeast(ta.user.role, policy.who_can_invite)) return bad(res, `In ${team.name}, only ${policy.who_can_invite === 'admin' ? 'admins' : 'admins and managers'} can start chats with other organisations`, 403, 'shared_role');
  const purpose = String(req.body?.purpose || '').trim().slice(0, 300);
  const emails = Array.isArray(req.body?.invite_emails) ? req.body.invite_emails : [];
  if (emails.length > 20) return bad(res, 'Invite up to 20 people at a time');
  for (const e of emails) { const err = inviteProblem(String(e || '').trim(), policy, teamId); if (err) return bad(res, err); }
  // A name is optional when you invite someone: "Acme × Client Co" from your team and their email addresses.
  const name = (String(req.body?.name || '').trim() || nameFromInvites(team.name, emails)).slice(0, 80);
  if (!name) return bad(res, 'Give the chat a name, or invite someone by email');
  // Colleagues from your own team can come in from the start, so there is nothing to set up afterwards.
  const colleagues = [...new Set((Array.isArray(req.body?.member_ids) ? req.body.member_ids : []).map(Number))].filter((x) => x && x !== req.account.id);
  if (colleagues.length > MAX_MEMBERS - 1) return bad(res, 'That is more people than a chat can hold');
  for (const x of colleagues) if (!teamRoleOf(x, teamId, teamAccess, emailUnverified)) return bad(res, `Someone you chose is not in ${team.name}`);
  let chat, party;
  accounts.exec('BEGIN');
  try {
    const cid = Number(accounts.prepare('INSERT INTO shared_chats (uid, name, purpose, created_by) VALUES (?, ?, ?, ?)').run(newChatUid(), name, purpose, req.account.id).lastInsertRowid);
    const pid = Number(accounts.prepare("INSERT INTO shared_parties (chat_id, kind, team_id, host, status, retention_days, allow_files, requested_by, approved_by) VALUES (?, 'team', ?, 1, 'active', ?, ?, ?, ?)")
      .run(cid, teamId, policy.retention_days, Number(policy.allow_files), req.account.id, req.account.id).lastInsertRowid);
    const addMember = accounts.prepare('INSERT INTO shared_members (chat_id, account_id, party_id, added_by) VALUES (?, ?, ?, ?)');
    addMember.run(cid, req.account.id, pid, req.account.id);
    for (const x of colleagues) addMember.run(cid, x, pid, req.account.id);
    accounts.exec('COMMIT');
    chat = chatById(cid); party = partyById(pid);
  } catch (e) { accounts.exec('ROLLBACK'); throw e; }
  chatEvent(chat, { partyId: party.id, actorId: req.account.id, action: 'chat.created', detail: { name } });
  auditTeams(chat, req, 'shared_chat.created', { name });
  if (colleagues.length) {
    const names = colleagues.map((x) => accountById(x)?.name).filter(Boolean);
    chatEvent(chat, { partyId: party.id, actorId: req.account.id, action: 'members.added', detail: { names } });
    auditTeams(chat, req, 'shared_chat.members_added', { names }, [teamId]);
  }
  const invites = [];
  for (const e of emails) invites.push(await createInvite(req, chat, party, String(e).trim(), ''));
  const a = access(req.account.id, chat.id, teamAccess, emailUnverified);
  res.status(201).json({ chat: chatDetail(a), invites });
});

r.get('/shared-chats/:id', (req, res) => {
  const a = enter(req, res);
  if (a) res.json(chatDetail(a));
});

r.patch('/shared-chats/:id', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (!a.party.host || !managesParty(a)) return bad(res, 'Only the organisation that started this chat can rename it', 403);
  const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 80) : a.chat.name;
  const purpose = req.body?.purpose !== undefined ? String(req.body.purpose).trim().slice(0, 300) : a.chat.purpose;
  if (!name) return bad(res, 'Give the chat a name');
  accounts.prepare('UPDATE shared_chats SET name = ?, purpose = ? WHERE id = ?').run(name, purpose, a.chat.id);
  chatEvent(a.chat, { partyId: a.party.id, actorId: req.account.id, action: 'chat.renamed', detail: { name, purpose } });
  auditTeams(a.chat, req, 'shared_chat.renamed', { name }, a.party.kind === 'team' ? [a.party.team_id] : []);
  changed(chatById(a.chat.id));
  res.json(chatDetail(access(req.account.id, a.chat.id, teamAccess, emailUnverified)));
});

// ---- invites ---------------------------------------------------------------------------------------------------
/** "Acme × Client Co & Beta" from your team's name and the invited addresses' domains. */
export function nameFromInvites(teamName, emails) {
  const orgs = [...new Set(emails.map((e) => String(e || '').trim().toLowerCase().split('@')[1]).filter(Boolean)
    .map((d) => d.split('.')[0].split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')).filter(Boolean))];
  if (!orgs.length) return '';
  const shown = orgs.length > 3 ? `${orgs.slice(0, 2).join(', ')} and ${orgs.length - 2} more` : orgs.length === 3 ? `${orgs[0]}, ${orgs[1]} & ${orgs[2]}` : orgs.join(' & ');
  return `${teamName} × ${shown}`;
}
function inviteProblem(email, policy, teamId) {
  if (!EMAIL.test(email)) return `“${email.slice(0, 80)}” is not an email address`;
  if (policy.allowed_domains.length && !policy.allowed_domains.includes(emailDomain(email))) return `Your team only allows invites to ${policy.allowed_domains.map((x) => '@' + x).join(', ')}`;
  const acc = accounts.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (acc && accounts.prepare('SELECT 1 FROM memberships WHERE team_id = ? AND user_id = ?').get(teamId, acc.id)) return `${email} is already in your team: add them from your team instead`;
  return null;
}
async function createInvite(req, chat, party, email, note) {
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_DAYS * 864e5).toISOString();
  accounts.prepare('INSERT INTO shared_invites (chat_id, from_party_id, token_hash, email, note, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(chat.id, party.id, hashToken(token), email.toLowerCase(), note, req.account.id, expires);
  const link = publicLink(`/?shared=${token}`);
  let emailed = false;
  try { emailed = await sendSharedChatInvite(email, { from: req.account.name, org: partyName(party), chat: chat.name, note, link }); } catch (e) { console.error('Shared chat invite email failed:', e.message); }
  chatEvent(chat, { partyId: party.id, actorId: req.account.id, action: 'invite.sent', detail: { to: emailDomain(email) } });
  if (party.kind === 'team') auditTeams(chat, req, 'shared_chat.invite_sent', { to: email }, [party.team_id]);
  return { email: email.toLowerCase(), token, link, emailed, expires_at: expires };
}
r.post('/shared-chats/:id/invites', async (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (a.party.kind !== 'team') return bad(res, 'Guests can’t invite other people. Ask the people who invited you.', 403);
  const policy = policyOf(a.party.team_id);
  if (!roleAtLeast(a.role, policy.who_can_invite)) return bad(res, `In ${partyName(a.party)}, only ${policy.who_can_invite === 'admin' ? 'admins' : 'admins and managers'} can invite people from outside`, 403, 'shared_role');
  const emails = (Array.isArray(req.body?.emails) ? req.body.emails : [req.body?.email]).map((e) => String(e || '').trim()).filter(Boolean);
  if (!emails.length) return bad(res, 'Enter an email address');
  if (emails.length > 20) return bad(res, 'Invite up to 20 people at a time');
  for (const e of emails) { const err = inviteProblem(e, policy, a.party.team_id); if (err) return bad(res, err); }
  const open = accounts.prepare('SELECT COUNT(*) n FROM shared_invites WHERE chat_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?').get(a.chat.id, now()).n;
  if (open + emails.length > MAX_OPEN_INVITES) return bad(res, 'This chat has too many open invites. Cancel some first.');
  const note = String(req.body?.note || '').trim().slice(0, 300);
  const out = [];
  for (const e of emails) out.push(await createInvite(req, a.chat, a.party, e, note));
  res.status(201).json({ invites: out });
});
r.get('/shared-chats/:id/invites', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (!managesParty(a) || a.party.kind !== 'team') return bad(res, 'Only people who can invite see open invites', 403);
  const rows = accounts.prepare('SELECT * FROM shared_invites WHERE chat_id = ? AND from_party_id = ? ORDER BY id DESC LIMIT 100').all(a.chat.id, a.party.id);
  res.json(rows.map((i) => ({ id: i.id, email: i.email, state: inviteState(i), created_at: i.created_at, expires_at: i.expires_at, by: accountById(i.created_by)?.name || null })));
});
r.delete('/shared-chats/:id/invites/:inviteId', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const inv = accounts.prepare('SELECT * FROM shared_invites WHERE id = ? AND chat_id = ? AND from_party_id = ?').get(id(req.params.inviteId), a.chat.id, a.party.id);
  if (!inv || !managesParty(a)) return bad(res, 'Invite not found', 404);
  if (inviteState(inv) === 'open') {
    accounts.prepare('UPDATE shared_invites SET revoked_at = ? WHERE id = ?').run(now(), inv.id);
    chatEvent(a.chat, { partyId: a.party.id, actorId: req.account.id, action: 'invite.cancelled', detail: { to: emailDomain(inv.email) } });
    auditTeams(a.chat, req, 'shared_chat.invite_cancelled', { to: inv.email }, [a.party.team_id]);
  }
  res.json({ ok: true });
});

/** What the person opening an invite link can do with it. Nothing about the chat is shown to the wrong person. */
function invitePreview(inv, accountId) {
  const chat = chatById(inv.chat_id);
  const me = accountById(accountId);
  const state = inviteState(inv);
  const from = partyById(inv.from_party_id);
  // The address must match and be confirmed: nobody can claim an invite by signing up with someone else's email.
  const base = { state, email_hint: maskEmail(inv.email), email_matches: me.email.toLowerCase() === inv.email.toLowerCase() && !emailUnverified(accountId) };
  if (state !== 'open' || !base.email_matches || !chat || !from || from.status !== 'active') return base;
  const parties = partiesOf(chat.id);
  const hostPolicy = from.kind === 'team' ? policyOf(from.team_id) : POLICY_GUESTS_OK;
  const guestsOk = parties.filter((p) => p.kind === 'team' && p.status === 'active').every((p) => policyOf(p.team_id).allow_guests);
  const teams = accounts.prepare("SELECT t.id, t.name FROM memberships m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? AND t.kind = 'team' ORDER BY t.name").all(accountId);
  const options = [];
  for (const t of teams) {
    const role = teamRoleOf(accountId, t.id, teamAccess, emailUnverified);
    if (!role) continue;
    const policy = policyOf(t.id);
    const existing = parties.find((p) => p.kind === 'team' && p.team_id === t.id);
    // Trusted: the team already works with the organisation that sent this, so anyone in it may connect.
    const trusted = from.kind === 'team' && policy.trusted_team_ids.includes(from.team_id);
    let outcome;
    if (!policy.enabled) outcome = 'off';
    else if (existing?.status === 'active') outcome = 'join';
    else if (existing?.status === 'pending') outcome = 'waiting';
    else if (parties.some((p) => p.kind === 'team' && p.status === 'active' && blockedBetween(p.team_id, t.id))) outcome = 'blocked';
    else outcome = roleAtLeast(role, policy.who_can_accept) || trusted ? 'connect' : 'request';
    options.push({ as: 'team', team_id: t.id, team_name: t.name, outcome, ...(trusted && outcome === 'connect' ? { trusted: true } : {}) });
  }
  options.push({ as: 'guest', outcome: guestsOk ? 'join' : 'off' });
  return {
    ...base,
    chat: { name: chat.name, purpose: chat.purpose },
    from: { org: partyName(from), by: accountById(inv.created_by)?.name || null, note: inv.note },
    organisations: parties.filter((p) => p.status === 'active').map((p) => partyName(p)),
    expires_at: inv.expires_at,
    files_allowed: filesAllowed(chat.id),
    host_retention_days: hostPolicy.retention_days ?? null,
    options,
  };
}
const POLICY_GUESTS_OK = { retention_days: null };
r.get('/shared-invites/:token', (req, res) => {
  const inv = inviteByToken(req.params.token);
  if (!inv) return bad(res, 'This invite link is not valid. Ask for a new one.', 404);
  res.json(invitePreview(inv, req.account.id));
});
r.post('/shared-invites/:token/decline', (req, res) => {
  const inv = inviteByToken(req.params.token);
  if (!inv || inviteState(inv) !== 'open' || accountById(req.account.id).email.toLowerCase() !== inv.email.toLowerCase()) return bad(res, 'This invite link is not valid. Ask for a new one.', 404);
  accounts.prepare('UPDATE shared_invites SET revoked_at = ?, used_by = ? WHERE id = ?').run(now(), req.account.id, inv.id);
  const chat = chatById(inv.chat_id);
  chatEvent(chat, { partyId: inv.from_party_id, actorId: null, action: 'invite.declined', detail: { to: emailDomain(inv.email) } });
  changed(chat);
  res.json({ ok: true });
});
r.post('/shared-invites/:token/accept', (req, res) => {
  const inv = inviteByToken(req.params.token);
  if (!inv) return bad(res, 'This invite link is not valid. Ask for a new one.', 404);
  const preview = invitePreview(inv, req.account.id);
  if (preview.state !== 'open') return bad(res, { used: 'This invite has already been used.', expired: 'This invite has expired. Ask for a new one.', revoked: 'This invite was cancelled.' }[preview.state], 410, 'invite_' + preview.state);
  if (!preview.email_matches) return bad(res, `This invite was sent to ${preview.email_hint}. Sign in with that address to accept it.`, 403, 'invite_email');
  if (!preview.options) return bad(res, 'This chat is no longer available', 410);
  const chat = chatById(inv.chat_id);
  if (accounts.prepare('SELECT 1 FROM shared_members WHERE chat_id = ? AND account_id = ?').get(chat.id, req.account.id)) return bad(res, 'You are already in this chat', 409, 'already_member');
  const as = req.body?.as === 'guest' ? 'guest' : 'team';
  const teamId = as === 'team' ? id(req.body?.team_id) : null;
  const option = preview.options.find((o) => o.as === as && (as === 'guest' || o.team_id === teamId));
  if (!option) return bad(res, 'Choose how to join');
  if (option.outcome === 'off') return bad(res, as === 'guest' ? 'This chat does not allow guests. Join with your organisation instead.' : 'Your team has turned shared chats off', 403);
  if (option.outcome === 'blocked') return bad(res, 'Your team and an organisation in this chat don’t share chats with each other', 403, 'shared_blocked');
  if (option.outcome === 'waiting') return bad(res, 'Your team has already asked to join this chat; an admin needs to approve it', 409, 'waiting');
  if (partiesOf(chat.id).length >= MAX_PARTIES && option.outcome !== 'join') return bad(res, 'This chat has the most organisations it can have');
  if (membersOf(chat.id).length >= MAX_MEMBERS) return bad(res, 'This chat is full');
  let party, status, created = false;
  accounts.exec('BEGIN');
  try {
    if (as === 'guest') {
      party = accounts.prepare("SELECT * FROM shared_parties WHERE chat_id = ? AND kind = 'guest' AND account_id = ?").get(chat.id, req.account.id);
      if (!party) { created = true; party = partyById(Number(accounts.prepare("INSERT INTO shared_parties (chat_id, kind, account_id, status, requested_by, approved_by) VALUES (?, 'guest', ?, 'active', ?, ?)").run(chat.id, req.account.id, req.account.id, req.account.id).lastInsertRowid)); }
    } else {
      party = accounts.prepare("SELECT * FROM shared_parties WHERE chat_id = ? AND kind = 'team' AND team_id = ?").get(chat.id, teamId);
      if (!party) {
        const policy = policyOf(teamId);
        const approved = option.outcome === 'connect';
        created = true;
        party = partyById(Number(accounts.prepare("INSERT INTO shared_parties (chat_id, kind, team_id, status, retention_days, allow_files, requested_by, approved_by) VALUES (?, 'team', ?, ?, ?, ?, ?, ?)")
          .run(chat.id, teamId, approved ? 'active' : 'pending', policy.retention_days, Number(policy.allow_files), req.account.id, approved ? req.account.id : null).lastInsertRowid));
      }
    }
    status = party.status;
    accounts.prepare('INSERT INTO shared_members (chat_id, account_id, party_id, added_by) VALUES (?, ?, ?, ?)').run(chat.id, req.account.id, party.id, inv.created_by);
    accounts.prepare('UPDATE shared_invites SET used_at = ?, used_by = ? WHERE id = ?').run(now(), req.account.id, inv.id);
    accounts.exec('COMMIT');
  } catch (e) { accounts.exec('ROLLBACK'); throw e; }
  const who = accountById(req.account.id).name;
  if (status === 'pending') {
    chatEvent(chat, { partyId: party.id, actorId: req.account.id, action: 'org.requested', detail: {} });
    auditTeams(chat, req, 'shared_chat.join_requested', { from: partyName(partyById(inv.from_party_id)) }, [teamId]);
    // The team's admins decide; they are told in their Inbox.
    inTeam(teamId, () => {
      const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1").all().map((u) => u.id);
      notify(admins, { actorId: req.account.id, taskId: null, type: 'shared', message: `${who} asked to connect your team to “${chat.name}”, a chat with ${partyName(partyById(inv.from_party_id))}. Approve or decline it in Shared chats.`, link: `shared-admin:${party.id}` });
    });
    return res.status(202).json({ status: 'pending', message: `Your team’s admins need to approve this. We’ve let them know.` });
  }
  const joinedNew = created;
  chatEvent(chat, { partyId: party.id, actorId: req.account.id, action: joinedNew ? (party.kind === 'guest' ? 'guest.joined' : 'org.joined') : 'member.joined', detail: {} });
  auditTeams(chat, req, joinedNew && party.kind === 'team' ? 'shared_chat.org_joined' : 'shared_chat.member_joined', { org: partyName(party), person: who });
  changed(chat);
  res.status(201).json({ status: 'active', chat: chatDetail(access(req.account.id, chat.id, teamAccess, emailUnverified)) });
});

// ---- members, each organisation managing its own -----------------------------------------------------------------
/** Colleagues from your own side's team who could be added, whichever team the app has open right now. */
r.get('/shared-chats/:id/colleagues', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (a.party.kind !== 'team' || !managesParty(a)) return res.json([]);
  const inChat = new Set(membersOf(a.chat.id).map((m) => m.account_id));
  const people = inTeam(a.party.team_id, () => db.prepare('SELECT id, name, color, avatar, title FROM users WHERE active = 1 ORDER BY name').all())
    .filter((u) => !inChat.has(u.id) && teamRoleOf(u.id, a.party.team_id, teamAccess));
  res.json(people.slice(0, 500));
});
r.post('/shared-chats/:id/members', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (a.party.kind !== 'team') return bad(res, 'Guests can’t add people', 403);
  const ids = [...new Set((req.body?.account_ids || []).map(Number))].filter((x) => x && x !== req.account.id);
  if (!ids.length) return bad(res, 'Choose who to add');
  if (membersOf(a.chat.id).length + ids.length > MAX_MEMBERS) return bad(res, 'This chat is full');
  // Only colleagues from your own team, and only people who can open that team right now
  for (const x of ids) if (!teamRoleOf(x, a.party.team_id, teamAccess, emailUnverified)) return bad(res, `Someone you chose is not in ${partyName(a.party)}`);
  const added = [];
  for (const x of ids) {
    const existing = accounts.prepare('SELECT party_id FROM shared_members WHERE chat_id = ? AND account_id = ?').get(a.chat.id, x);
    if (existing) continue;
    accounts.prepare('INSERT INTO shared_members (chat_id, account_id, party_id, added_by) VALUES (?, ?, ?, ?)').run(a.chat.id, x, a.party.id, req.account.id);
    added.push(accountById(x).name);
  }
  if (added.length) {
    chatEvent(a.chat, { partyId: a.party.id, actorId: req.account.id, action: 'members.added', detail: { names: added } });
    auditTeams(a.chat, req, 'shared_chat.members_added', { names: added }, [a.party.team_id]);
    changed(a.chat);
  }
  res.json(chatDetail(access(req.account.id, a.chat.id, teamAccess, emailUnverified)));
});
/** Leave, or remove a colleague from your own organisation's side. Nobody can remove another organisation's people. */
r.delete('/shared-chats/:id/members/:accountId', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const target = id(req.params.accountId);
  const m = accounts.prepare('SELECT * FROM shared_members WHERE chat_id = ? AND account_id = ?').get(a.chat.id, target);
  if (!m) return bad(res, 'Member not found', 404);
  const self = target === req.account.id;
  if (!self && (m.party_id !== a.party.id || !managesParty(a))) return bad(res, 'You can only remove people from your own organisation', 403);
  accounts.prepare('DELETE FROM shared_members WHERE chat_id = ? AND account_id = ?').run(a.chat.id, target);
  const name = accountById(target)?.name || 'Former member';
  chatEvent(a.chat, { partyId: m.party_id, actorId: req.account.id, action: self ? 'member.left' : 'member.removed', detail: { name } });
  if (a.party.kind === 'team') auditTeams(a.chat, req, self ? 'shared_chat.left' : 'shared_chat.member_removed', { name }, [a.party.team_id]);
  // A party with nobody left in it leaves the chat
  if (!accounts.prepare('SELECT 1 FROM shared_members WHERE party_id = ?').get(m.party_id)) removeParty(a.chat, partyById(m.party_id), req, 'org.left');
  try { sendToUser(target, 'shared:removed', { chat_id: a.chat.id }); } catch { /* best effort */ }
  if (chatById(a.chat.id)) changed(a.chat);
  res.json({ ok: true });
});

function removeParty(chat, party, req, action) {
  if (!party) return;
  const people = accounts.prepare('SELECT account_id FROM shared_members WHERE party_id = ?').all(party.id).map((x) => x.account_id);
  chatEvent(chat, { partyId: party.id, actorId: req.account.id, action, detail: { org: partyName(party) } });
  auditTeams(chat, req, action === 'org.removed' ? 'shared_chat.org_removed' : 'shared_chat.org_left', { org: partyName(party) });
  accounts.prepare('DELETE FROM shared_parties WHERE id = ?').run(party.id);
  accounts.prepare('UPDATE shared_invites SET revoked_at = ? WHERE from_party_id = ? AND used_at IS NULL AND revoked_at IS NULL').run(now(), party.id);
  // The host role passes to the longest-standing remaining organisation
  if (party.host) {
    const next = accounts.prepare("SELECT id FROM shared_parties WHERE chat_id = ? AND status = 'active' AND kind = 'team' ORDER BY id LIMIT 1").get(chat.id);
    if (next) accounts.prepare('UPDATE shared_parties SET host = 1 WHERE id = ?').run(next.id);
  }
  for (const p of people) { try { sendToUser(p, 'shared:removed', { chat_id: chat.id }); } catch { /* best effort */ } }
  // Nobody left at all: erase it now
  if (!accounts.prepare("SELECT 1 FROM shared_parties WHERE chat_id = ? AND status = 'active'").get(chat.id)) eraseChat(chat);
}

// ---- your organisation's side ------------------------------------------------------------------------------------
r.patch('/shared-chats/:id/party', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (!isPartyAdmin(a)) return bad(res, `Only ${partyName(a.party)} admins can change this`, 403);
  const updates = {};
  if (req.body?.retention_days !== undefined) {
    const v = cleanRetention(req.body.retention_days);
    if (v === undefined) return bad(res, 'Keep history for 1 to 3,650 days, or always');
    updates.retention_days = v;
  }
  if (req.body?.allow_files !== undefined) {
    if (typeof req.body.allow_files !== 'boolean') return bad(res, 'allow_files must be true or false');
    updates.allow_files = Number(req.body.allow_files);
  }
  if (!Object.keys(updates).length) return bad(res, 'Nothing to change');
  const sets = Object.keys(updates).map((k) => `${k} = ?`).join(', ');
  accounts.prepare(`UPDATE shared_parties SET ${sets} WHERE id = ?`).run(...Object.values(updates), a.party.id);
  chatEvent(a.chat, { partyId: a.party.id, actorId: req.account.id, action: 'org.settings', detail: updates });
  if (a.party.kind === 'team') auditTeams(a.chat, req, 'shared_chat.settings_changed', updates, [a.party.team_id]);
  changed(a.chat);
  res.json(chatDetail(access(req.account.id, a.chat.id, teamAccess, emailUnverified)));
});
/** Take your whole organisation (or yourself, as a guest) out of the chat. */
r.post('/shared-chats/:id/party/leave', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (!isPartyAdmin(a)) return bad(res, `Only ${partyName(a.party)} admins can take the whole team out. You can leave yourself.`, 403);
  if (req.body?.erase_our_messages === true) {
    const ids = chatDb(a.chat.uid).prepare('SELECT id FROM messages WHERE party_id = ?').all(a.party.id).map((m) => m.id);
    eraseMessages(a.chat, ids);
  }
  removeParty(a.chat, a.party, req, 'org.left');
  if (chatById(a.chat.id)) changed(a.chat);
  res.json({ ok: true });
});
/** The organisation that hosts the chat can disconnect another organisation or guest. */
r.delete('/shared-chats/:id/parties/:partyId', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const p = partyById(id(req.params.partyId));
  if (!p || p.chat_id !== a.chat.id) return bad(res, 'Organisation not found', 404);
  if (p.id === a.party.id) return bad(res, 'To leave, use Leave chat');
  if (!a.party.host || !isPartyAdmin(a)) return bad(res, 'Only admins of the organisation that started this chat can remove another organisation', 403);
  removeParty(a.chat, p, req, 'org.removed');
  if (chatById(a.chat.id)) changed(a.chat);
  res.json({ ok: true });
});

// ---- messages ------------------------------------------------------------------------------------------------------
r.get('/shared-chats/:id/messages', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const before = id(req.query.before) || Number.MAX_SAFE_INTEGER;
  const limit = Math.min(id(req.query.limit) || 50, 200);
  const vis = visibilityClause(a.party, activeParties(a.chat.id));
  const rows = chatDb(a.chat.uid).prepare(`SELECT * FROM messages WHERE id < ?${vis.sql} ORDER BY id DESC LIMIT ?`).all(before, ...vis.args, limit);
  const cache = new Map();
  res.json(rows.reverse().map((m) => messageOut(a.chat, m, a.party.id, cache)));
});
function announce(chat, m, sender) {
  fanout(chat, 'shared:message', (v) => messageOut(chat, m, v.party.id));
  const who = sender.name;
  const text = m.kind === 'file' ? `📎 ${m.body}` : m.body;
  for (const x of membersOf(chat.id)) {
    if (x.account_id === sender.id || !access(x.account_id, chat.id, teamAccess, emailUnverified)) continue;
    try { pushToUser(x.account_id, { kind: 'message', title: `${who} · ${chat.name}`, body: text.slice(0, 200), shared_chat_id: chat.id, tag: `shared-${chat.id}` }); } catch { /* best effort */ }
  }
}
function insertMessage(a, { kind = 'text', body, data = {}, clientKey = null, replyTo = null }) {
  const d = chatDb(a.chat.uid);
  const info = d.prepare('INSERT INTO messages (author_id, party_id, kind, body, data, client_key, reply_to_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(a.member.account_id, a.party.id, kind, body, JSON.stringify(data), clientKey, replyTo);
  const m = d.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
  accounts.prepare('UPDATE shared_chats SET last_message_at = ? WHERE id = ?').run(now(), a.chat.id);
  accounts.prepare('UPDATE shared_members SET last_read_id = ? WHERE chat_id = ? AND account_id = ?').run(m.id, a.chat.id, a.member.account_id);
  return m;
}
r.post('/shared-chats/:id/messages', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const body = String(req.body?.body || '').trim();
  if (!body) return bad(res, 'Write a message first');
  if (body.length > 8000) return bad(res, 'That message is too long');
  const key = req.body?.client_key != null ? String(req.body.client_key) : null;
  if (key && !/^[A-Za-z0-9-]{1,64}$/.test(key)) return bad(res, 'Invalid message key');
  const d = chatDb(a.chat.uid);
  if (key) {
    const dup = d.prepare('SELECT * FROM messages WHERE client_key = ?').get(key);
    if (dup) {
      if (dup.author_id !== req.account.id) return bad(res, 'Message key already used', 409);
      return res.json(messageOut(a.chat, dup, a.party.id));
    }
  }
  let replyTo = null;
  if (req.body?.reply_to_id != null) {
    replyTo = id(req.body.reply_to_id);
    if (!replyTo || !d.prepare('SELECT 1 FROM messages WHERE id = ?').get(replyTo)) return bad(res, 'Reply target not found');
  }
  const m = insertMessage(a, { body, clientKey: key, replyTo });
  res.status(201).json(messageOut(a.chat, m, a.party.id));
  try { announce(a.chat, m, accountById(req.account.id)); } catch (e) { console.warn('Shared chat fan-out failed', e?.message); }
});
r.patch('/shared-chats/:id/messages/:mid', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const d = chatDb(a.chat.uid);
  const m = d.prepare('SELECT * FROM messages WHERE id = ?').get(id(req.params.mid));
  if (!m || m.author_id !== req.account.id || m.kind !== 'text') return bad(res, 'You can only edit your own messages', 403);
  const body = String(req.body?.body || '').trim();
  if (!body || body.length > 8000) return bad(res, 'Write a message of up to 8,000 characters');
  d.prepare('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?').run(body, now(), m.id);
  const fresh = d.prepare('SELECT * FROM messages WHERE id = ?').get(m.id);
  fanout(a.chat, 'shared:message:updated', (v) => messageOut(a.chat, fresh, v.party.id));
  res.json(messageOut(a.chat, fresh, a.party.id));
});
/** Your own message, or (for an organisation's admins) any message from their own people. Never another organisation's. */
r.delete('/shared-chats/:id/messages/:mid', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const m = chatDb(a.chat.uid).prepare('SELECT * FROM messages WHERE id = ?').get(id(req.params.mid));
  if (!m) return bad(res, 'Message not found', 404);
  const own = m.author_id === req.account.id;
  if (!own && !(a.party.kind === 'team' && a.role === 'admin' && m.party_id === a.party.id)) return bad(res, 'You can only delete your own messages, or your own organisation’s', 403);
  eraseMessages(a.chat, [m.id]);
  if (!own) auditTeams(a.chat, req, 'shared_chat.message_deleted', { author: accountById(m.author_id)?.name || null }, [a.party.team_id]);
  fanout(a.chat, 'shared:message:deleted', () => ({ chat_id: a.chat.id, id: m.id }));
  res.json({ ok: true });
});
r.post('/shared-chats/:id/messages/:mid/reactions', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const d = chatDb(a.chat.uid);
  const m = d.prepare('SELECT * FROM messages WHERE id = ?').get(id(req.params.mid));
  if (!m) return bad(res, 'Message not found', 404);
  const emoji = String(req.body?.emoji || '');
  if (!EMOJI.includes(emoji)) return bad(res, 'Unknown reaction');
  const had = d.prepare('SELECT 1 FROM reactions WHERE message_id = ? AND account_id = ? AND emoji = ?').get(m.id, req.account.id, emoji);
  if (had) d.prepare('DELETE FROM reactions WHERE message_id = ? AND account_id = ? AND emoji = ?').run(m.id, req.account.id, emoji);
  else d.prepare('INSERT INTO reactions (message_id, account_id, emoji) VALUES (?, ?, ?)').run(m.id, req.account.id, emoji);
  fanout(a.chat, 'shared:message:updated', (v) => messageOut(a.chat, m, v.party.id));
  res.json(messageOut(a.chat, m, a.party.id));
});
// "Ada from Acme is typing…" — sent to everyone else in the chat, never stored. Clients send it at most every few seconds.
const typingAt = new Map();
r.post('/shared-chats/:id/typing', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const key = `${a.chat.id}:${req.account.id}`, t = Date.now();
  if (t - (typingAt.get(key) || 0) < 2000) return res.json({ ok: true });
  typingAt.set(key, t);
  if (typingAt.size > 5000) for (const [k, at] of typingAt) if (t - at > 60e3) typingAt.delete(k);
  const payload = { chat_id: a.chat.id, account_id: req.account.id, name: req.account.name, org: a.party.kind === 'team' ? partyName(a.party) : 'Guest' };
  for (const m of membersOf(a.chat.id)) {
    if (m.account_id === req.account.id || !access(m.account_id, a.chat.id, teamAccess, emailUnverified)) continue;
    try { sendToUser(m.account_id, 'shared:typing', payload); } catch { /* best effort */ }
  }
  res.json({ ok: true });
});

r.post('/shared-chats/:id/read', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const last = id(req.body?.last_id) || chatDb(a.chat.uid).prepare('SELECT COALESCE(MAX(id), 0) m FROM messages').get().m;
  accounts.prepare('UPDATE shared_members SET last_read_id = MAX(last_read_id, ?) WHERE chat_id = ? AND account_id = ?').run(last, a.chat.id, req.account.id);
  res.json({ ok: true });
});

// ---- files ---------------------------------------------------------------------------------------------------------
const cleanName = (n) => String(n || 'file').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_').trim().slice(0, 180) || 'file';
const SAFE_INLINE = /^image\/(png|jpeg|gif|webp)$/;
r.post('/shared-chats/:id/files', raw({ type: () => true, limit: MAX_FILE + 1024 }), (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (!filesAllowed(a.chat.id)) return bad(res, 'Files are turned off in this chat by one of the organisations in it', 403, 'files_off');
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 'The file is empty');
  if (buf.length > MAX_FILE) return bad(res, `Files can be up to ${MAX_FILE / MB} MB`, 413);
  const d = chatDb(a.chat.uid);
  if (d.prepare('SELECT COALESCE(SUM(size), 0) s FROM files').get().s + buf.length > CHAT_QUOTA) return bad(res, 'This chat has used all its file storage. Delete some old files first.', 413);
  let name = 'file';
  try { name = decodeURIComponent(String(req.headers['x-file-name'] || 'file')); } catch { /* keep default */ }
  name = cleanName(name);
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(req.headers['x-file-type'] || '')) ? String(req.headers['x-file-type']).toLowerCase() : 'application/octet-stream';
  const stored = `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}`;
  fs.mkdirSync(chatFilesDir(a.chat.uid), { recursive: true });
  fs.writeFileSync(path.join(chatFilesDir(a.chat.uid), stored), seal(buf));
  let m;
  d.exec('BEGIN');
  try {
    m = insertMessage(a, { kind: 'file', body: name });
    d.prepare('INSERT INTO files (message_id, name, mime, size, stored) VALUES (?, ?, ?, ?, ?)').run(m.id, name, mime, buf.length, stored);
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); fs.rmSync(path.join(chatFilesDir(a.chat.uid), stored), { force: true }); throw e; }
  res.status(201).json(messageOut(a.chat, m, a.party.id));
  try { announce(a.chat, m, accountById(req.account.id)); } catch { /* best effort */ }
});
r.get('/shared-chats/:id/files/:fileId', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  const d = chatDb(a.chat.uid);
  const f = d.prepare('SELECT f.*, m.created_at, m.party_id FROM files f JOIN messages m ON m.id = f.message_id WHERE f.id = ?').get(id(req.params.fileId));
  // Same visibility as the message: nothing older than your organisation keeps
  const vis = visibilityClause(a.party, activeParties(a.chat.id));
  if (!f || !d.prepare(`SELECT 1 FROM messages WHERE id = ?${vis.sql}`).get(f.message_id, ...vis.args)) return bad(res, 'File not found', 404);
  if (!filesAllowed(a.chat.id)) return bad(res, 'Files are turned off in this chat by one of the organisations in it', 403, 'files_off');
  let body;
  try { body = unseal(fs.readFileSync(path.join(chatFilesDir(a.chat.uid), path.basename(f.stored)))); } catch { return bad(res, 'That file is missing on the server', 410); }
  const inline = req.query.inline === '1' && SAFE_INLINE.test(f.mime);
  res.setHeader('Content-Type', inline ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Content-Length', String(body.length));
  res.end(body);
});

// ---- export, for an organisation's own records ----------------------------------------------------------------------
r.get('/shared-chats/:id/export', (req, res) => {
  const a = enter(req, res);
  if (!a) return;
  if (a.party.kind !== 'team' || a.role !== 'admin') return bad(res, 'Only team admins can export a shared chat', 403);
  const vis = visibilityClause(a.party, activeParties(a.chat.id));
  const d = chatDb(a.chat.uid);
  const cache = new Map();
  const messages = d.prepare(`SELECT * FROM messages WHERE 1=1${vis.sql} ORDER BY id`).all(...vis.args).map((m) => {
    const o = messageOut(a.chat, m, a.party.id, cache);
    return { id: o.id, at: o.created_at, edited_at: o.edited_at, from: o.author?.name || null, organisation: o.author?.org || null, kind: o.kind, text: o.body, file: o.file?.name || null, reply_to: o.reply_to_id };
  });
  auditTeams(a.chat, req, 'shared_chat.exported', { messages: messages.length }, [a.party.team_id]);
  res.setHeader('Content-Disposition', `attachment; filename="shared-chat-${a.chat.id}.json"`);
  res.json({ chat: { name: a.chat.name, purpose: a.chat.purpose, created_at: a.chat.created_at }, exported_by: partyName(a.party), exported_at: now(),
    organisations: activeParties(a.chat.id).map((p) => ({ name: partyName(p), kind: p.kind, retention_days: p.retention_days })), messages,
    events: d.prepare('SELECT at, action, detail FROM events ORDER BY id').all().map((e) => ({ ...e, detail: JSON.parse(e.detail || '{}') })) });
});

// ---- a team's admins: policy, oversight and approvals ------------------------------------------------------------
export const sharedChatAdminRouter = Router();
const adm = sharedChatAdminRouter;
adm.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.apiToken) return bad(res, 'Shared chats are not available to API tokens', 403, 'token_scope');
  next();
});
/** Every shared chat this team is in or has been asked to join, without reading any messages. */
adm.get('/', (req, res) => {
  const teamId = currentTeamId();
  const policy = readPolicy();
  const isAdmin = req.user.role === 'admin';
  const rows = accounts.prepare("SELECT p.*, c.name chat_name, c.created_at chat_created, c.last_message_at FROM shared_parties p JOIN shared_chats c ON c.id = p.chat_id WHERE p.kind = 'team' AND p.team_id = ? ORDER BY COALESCE(c.last_message_at, c.created_at) DESC").all(teamId);
  const chats = rows.map((p) => ({
    party_id: p.id, chat_id: p.chat_id, name: p.chat_name, status: p.status, host: !!p.host, retention_days: p.retention_days, allow_files: !!p.allow_files,
    last_message_at: p.last_message_at || p.chat_created,
    members: accounts.prepare('SELECT COUNT(*) n FROM shared_members WHERE party_id = ?').get(p.id).n,
    organisations: partiesOf(p.chat_id).filter((x) => x.id !== p.id && x.status === 'active').map((x) => ({ name: partyName(x), kind: x.kind })),
    requested_by: p.status === 'pending' ? accountById(p.requested_by)?.name || null : undefined,
  }));
  res.json({ policy, can_edit: isAdmin, chats });
});
/**
 * The organisations this team works with in shared chats, plus any it has marked trusted or blocked.
 * Only names are shown, and only of organisations this team has shared a chat with or chose itself.
 */
adm.get('/connections', (req, res) => {
  if (req.user.role !== 'admin') return bad(res, 'Only team admins can see this', 403);
  const teamId = currentTeamId();
  const policy = readPolicy();
  const ours = accounts.prepare("SELECT id, chat_id FROM shared_parties WHERE kind = 'team' AND team_id = ? AND status = 'active'").all(teamId);
  const orgs = new Map();
  let guests = 0;
  const entry = (tid) => {
    if (!orgs.has(tid)) orgs.set(tid, { team_id: tid, name: accounts.prepare('SELECT name FROM teams WHERE id = ?').get(tid)?.name || 'Deleted organisation', chats: 0, people: 0, last_active: null });
    return orgs.get(tid);
  };
  for (const mine of ours) {
    const chat = chatById(mine.chat_id);
    for (const p of activeParties(mine.chat_id)) {
      if (p.id === mine.id) continue;
      if (p.kind === 'guest') { guests++; continue; }
      const o = entry(p.team_id);
      o.chats++;
      o.people += accounts.prepare('SELECT COUNT(*) n FROM shared_members WHERE party_id = ?').get(p.id).n;
      const at = chat.last_message_at || chat.created_at;
      if (!o.last_active || at > o.last_active) o.last_active = at;
    }
  }
  for (const tid of [...policy.trusted_team_ids, ...policy.blocked_team_ids]) if (accounts.prepare('SELECT 1 FROM teams WHERE id = ?').get(tid)) entry(tid);
  const list = [...orgs.values()].map((o) => ({ ...o, trusted: policy.trusted_team_ids.includes(o.team_id), blocked: policy.blocked_team_ids.includes(o.team_id) }))
    .sort((a, b) => (b.chats - a.chats) || a.name.localeCompare(b.name));
  res.json({ organisations: list, guests });
});
adm.put('/policy', (req, res) => {
  if (req.user.role !== 'admin') return bad(res, 'Only team admins can change this', 403);
  const before = readPolicy();
  const r2 = cleanPolicy(req.body, before);
  if (r2.error) return bad(res, r2.error);
  const teamId = currentTeamId();
  const known = new Set([...before.trusted_team_ids, ...before.blocked_team_ids, ...accounts.prepare(`SELECT DISTINCT o.team_id FROM shared_parties mine JOIN shared_parties o ON o.chat_id = mine.chat_id
    WHERE mine.kind = 'team' AND mine.team_id = ? AND o.kind = 'team' AND o.team_id IS NOT NULL`).all(teamId).map((x) => x.team_id)]);
  if ([...r2.policy.trusted_team_ids, ...r2.policy.blocked_team_ids].some((x) => x === teamId || !known.has(x))) return bad(res, 'Choose an organisation your team has shared a chat with');
  savePolicy(r2.policy);
  db.prepare('INSERT INTO audit_log (actor_id, actor_name, action, detail, ip) VALUES (?, ?, ?, ?, ?)').run(req.user.id, req.user.name, 'policy.shared_chats', JSON.stringify(r2.policy), '');
  res.json(r2.policy);
});
function pendingParty(req, res) {
  if (req.user.role !== 'admin') { bad(res, 'Only team admins can approve this', 403); return null; }
  const p = partyById(id(req.params.partyId));
  if (!p || p.kind !== 'team' || p.team_id !== currentTeamId() || p.status !== 'pending') { bad(res, 'Request not found', 404); return null; }
  return p;
}
adm.post('/requests/:partyId/approve', (req, res) => {
  const p = pendingParty(req, res);
  if (!p) return;
  const chat = chatById(p.chat_id);
  if (activeParties(chat.id).some((x) => x.kind === 'team' && blockedBetween(x.team_id, p.team_id))) return bad(res, 'Your team and an organisation in this chat don’t share chats with each other. Decline the request instead.', 409, 'shared_blocked');
  accounts.prepare("UPDATE shared_parties SET status = 'active', approved_by = ? WHERE id = ?").run(req.user.id, p.id);
  chatEvent(chat, { partyId: p.id, actorId: req.user.id, action: 'org.joined', detail: { approved_by: req.user.name } });
  auditTeams(chat, req, 'shared_chat.org_joined', { org: partyName(p) });
  changed(chat);
  res.json({ ok: true });
});
adm.post('/requests/:partyId/decline', (req, res) => {
  const p = pendingParty(req, res);
  if (!p) return;
  const chat = chatById(p.chat_id);
  const people = accounts.prepare('SELECT account_id FROM shared_members WHERE party_id = ?').all(p.id).map((x) => x.account_id);
  accounts.prepare('DELETE FROM shared_parties WHERE id = ?').run(p.id);
  chatEvent(chat, { partyId: null, actorId: null, action: 'org.declined', detail: { org: partyName(p) } });
  auditTeams(chat, req, 'shared_chat.request_declined', {}, [currentTeamId()]);
  for (const x of people) { try { sendToUser(x, 'shared:removed', { chat_id: chat.id }); } catch { /* best effort */ } }
  res.json({ ok: true });
});

