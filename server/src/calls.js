// Voice and video calls: WebRTC between the people in the call (audio/video goes directly between them,
// or through a TURN relay if configured). The server only rings people and passes connection messages along.
import crypto from 'node:crypto';
import { inTeam, db } from './db.js';
import { sendToUserInTeam, sendToUser, isUserConnected } from './realtime.js';
import { pushToUser } from './push.js';
import { accounts } from './db.js';
import { conversationById, isConversationMember, conversationMemberIds, directChatWith, logCall } from './routes/collab.js';

const RING_MS = 45e3;
const MAX_PEOPLE = 8; // everyone connects to everyone, so keep calls small
const calls = new Map(); // id -> { teamId, convId, from, video, invited:Set, joined:Set, startedAt, answeredAt, timer }

const toCall = (call, type, payload, except = null) => {
  for (const u of new Set([...call.invited, ...call.joined])) if (u !== except) sendToUserInTeam(u, type, payload, call.teamId);
};
const toUser = (call, userId, type, payload) => sendToUserInTeam(userId, type, payload, call.teamId);

function end(call, reason) {
  if (!calls.has(call.id)) return;
  calls.delete(call.id);
  clearTimeout(call.timer);
  toCall(call, 'call:ended', { call_id: call.id, reason });
  const duration = call.answeredAt ? Math.round((Date.now() - call.answeredAt) / 1000) : 0;
  try {
    inTeam(call.teamId, () => {
      // A one-to-one call (answered or missed) goes in those two people's direct chat
      const people = new Set([...call.everyone, ...call.rang]);
      const other = [...people].find((u) => u !== call.from);
      const convId = call.convId || (people.size === 2 && other ? directChatWith(call.from, other).id : null);
      if (convId) logCall(convId, call.from, { video: call.video, duration_s: duration, missed: !call.answeredAt, people: [...call.everyone] });
    });
  } catch (e) { console.error('Could not log the call', e); }
}

/**
 * Ring a person everywhere: windows showing this team ring; windows on another of their teams offer to
 * switch; and their phone/computer gets a system notification if Agram isn't open on this team.
 */
function ring(call, u, from = call.from) {
  const payload = { call_id: call.id, from, video: call.video, conversation_id: call.convId, invited: [...call.invited], joined: [...call.joined], team_id: call.teamId };
  toUser(call, u, 'call:incoming', payload);
  const caller = inTeam(call.teamId, () => db.prepare('SELECT name FROM users WHERE id = ?').get(from)?.name) || 'Someone';
  const team = accounts.prepare('SELECT name FROM teams WHERE id = ?').get(call.teamId)?.name || '';
  if (!isUserConnected(u, call.teamId)) sendToUser(u, 'call:elsewhere', { ...payload, caller, team_name: team });
  pushToUser(u, { kind: 'call', title: `${caller} is calling you${call.video ? ' (video)' : ''}`, body: `${team} · tap to answer`, team_id: call.teamId, call_id: call.id, tag: `call-${call.id}`, topic: `call${call.id.replace(/[^\w-]/g, '').slice(0, 26)}` }, { teamId: call.teamId, ttl: 45, urgency: 'high' });
}

/** A window just connected: if this person is being rung on this team, ring there too. */
export function ringAgain(userId, teamId) {
  for (const call of calls.values()) {
    if (call.teamId === teamId && call.invited.has(userId)) toUser(call, userId, 'call:incoming', { call_id: call.id, from: call.from, video: call.video, conversation_id: call.convId, invited: [...call.invited], joined: [...call.joined], team_id: teamId });
  }
}

/** Handle a call message sent by a window (client = { userId, teamId }). */
export function handleCallMessage(client, msg) {
  const { userId, teamId } = client;
  const call = msg.call_id ? calls.get(String(msg.call_id)) : null;
  if (call && call.teamId !== teamId) return;
  switch (msg.type) {
    case 'call:start': {
      const video = !!msg.video;
      let invited = [...new Set((msg.to || []).map(Number))].filter((u) => u && u !== userId);
      let convId = null;
      const ok = inTeam(teamId, () => {
        if (msg.conversation_id) {
          const c = conversationById(msg.conversation_id);
          if (!c || !isConversationMember(c.id, userId)) return false;
          convId = c.id;
          if (!invited.length) invited = conversationMemberIds(c).filter((u) => u !== userId);
        }
        if (!invited.length || invited.length + 1 > MAX_PEOPLE) return false;
        const active = db.prepare(`SELECT id FROM users WHERE active = 1 AND id IN (${invited.map(() => '?').join(',')})`).all(...invited).map((u) => u.id);
        invited = active;
        return invited.length > 0;
      });
      if (!ok) return sendToUserInTeam(userId, 'call:error', { call_id: msg.call_id, error: invited.length + 1 > MAX_PEOPLE ? `Calls can have up to ${MAX_PEOPLE} people` : 'Nobody to call' }, teamId);
      const id = /^[\w-]{8,64}$/.test(String(msg.call_id || '')) ? String(msg.call_id) : crypto.randomUUID();
      const c = { id, teamId, convId, from: userId, video, invited: new Set(invited), joined: new Set([userId]), everyone: new Set([userId]), rang: new Set(invited), recording: new Set(), hands: new Set(), startedAt: Date.now(), answeredAt: null };
      c.timer = setTimeout(() => { if (calls.get(id) && !c.answeredAt) end(c, 'no_answer'); }, RING_MS);
      calls.set(id, c);
      toUser(c, userId, 'call:started', { call_id: id, invited, video, conversation_id: convId });
      for (const u of invited) ring(c, u);
      return;
    }
    case 'call:join': {
      if (!call || (!call.invited.has(userId) && !call.joined.has(userId))) return;
      if (call.joined.size >= MAX_PEOPLE) return toUser(call, userId, 'call:error', { call_id: call.id, error: 'This call is full' });
      call.invited.delete(userId);
      const peers = [...call.joined].filter((u) => u !== userId);
      call.joined.add(userId);
      call.everyone.add(userId);
      if (!call.answeredAt) { call.answeredAt = Date.now(); clearTimeout(call.timer); }
      toUser(call, userId, 'call:joined', { call_id: call.id, peers, video: call.video, from: call.from });
      for (const from of call.recording) toUser(call, userId, 'call:recording', { call_id: call.id, from, active: true });
      for (const from of call.hands) toUser(call, userId, 'call:hand', { call_id: call.id, from, active: true });
      toCall(call, 'call:peer-joined', { call_id: call.id, user_id: userId }, userId);
      return;
    }
    case 'call:decline': {
      if (!call || !call.invited.has(userId)) return;
      call.invited.delete(userId);
      toCall(call, 'call:declined', { call_id: call.id, user_id: userId, busy: !!msg.busy }, userId);
      if (!call.invited.size && call.joined.size <= 1) end(call, msg.busy ? 'busy' : 'declined');
      return;
    }
    case 'call:invite': { // add someone to a call in progress
      if (!call || !call.joined.has(userId)) return;
      const add = [...new Set((msg.to || []).map(Number))].filter((u) => u && !call.joined.has(u) && !call.invited.has(u));
      const ok = inTeam(teamId, () => add.filter((u) => db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(u)));
      for (const u of ok.slice(0, MAX_PEOPLE - call.joined.size - call.invited.size)) {
        call.invited.add(u);
        call.rang.add(u);
        ring(call, u, userId);
        // Stop ringing someone added mid-call who doesn't answer
        setTimeout(() => {
          if (calls.get(call.id) !== call || !call.invited.has(u)) return;
          call.invited.delete(u);
          sendToUserInTeam(u, 'call:ended', { call_id: call.id, reason: 'cancelled' }, call.teamId);
          toCall(call, 'call:declined', { call_id: call.id, user_id: u, no_answer: true });
        }, RING_MS);
      }
      toCall(call, 'call:invited', { call_id: call.id, invited: [...call.invited] });
      return;
    }
    case 'call:leave': {
      if (!call) return;
      if (call.invited.has(userId)) { call.invited.delete(userId); return; }
      if (!call.joined.has(userId)) return;
      call.joined.delete(userId);
      if (call.recording.delete(userId)) toCall(call, 'call:recording', { call_id: call.id, from: userId, active: false });
      if (call.hands.delete(userId)) toCall(call, 'call:hand', { call_id: call.id, from: userId, active: false });
      toCall(call, 'call:peer-left', { call_id: call.id, user_id: userId }, userId);
      // Over when nobody is left, when an answered call is down to one person, or when the caller hangs up before anyone answers
      if (!call.joined.size || (call.joined.size === 1 && (call.answeredAt || userId === call.from))) end(call, call.answeredAt ? 'ended' : 'cancelled');
      return;
    }
    case 'call:reaction': {
      if (!call || !call.joined.has(userId) || !['👍', '👏', '❤️', '🎉', '✋'].includes(msg.emoji)) return;
      toCall(call, 'call:reaction', { call_id: call.id, from: userId, emoji: msg.emoji });
      return;
    }
    case 'call:recording': {
      if (!call || !call.joined.has(userId) || typeof msg.active !== 'boolean') return;
      if (msg.active) call.recording.add(userId);
      else call.recording.delete(userId);
      toCall(call, 'call:recording', { call_id: call.id, from: userId, active: msg.active });
      return;
    }
    case 'call:hand': {
      if (!call || !call.joined.has(userId) || typeof msg.active !== 'boolean') return;
      if (msg.active) call.hands.add(userId);
      else call.hands.delete(userId);
      toCall(call, 'call:hand', { call_id: call.id, from: userId, active: msg.active });
      return;
    }
    case 'call:signal': {
      const to = Number(msg.to);
      if (!call || !call.joined.has(userId) || !call.joined.has(to)) return;
      const data = msg.data;
      if (!data || JSON.stringify(data).length > 100_000) return;
      toUser(call, to, 'call:signal', { call_id: call.id, from: userId, data });
      return;
    }
    case 'call:media': { // mute / camera state, shown to the others
      if (!call || !call.joined.has(userId)) return;
      toCall(call, 'call:media', { call_id: call.id, user_id: userId, audio: !!msg.audio, video: !!msg.video, screen: !!msg.screen }, userId);
      return;
    }
    default:
  }
}

/** A person's last window on a team closed: they leave any call there. */
export function leaveAllCalls(userId, teamId) {
  for (const call of [...calls.values()]) {
    if (call.teamId === teamId && (call.joined.has(userId) || call.invited.has(userId))) handleCallMessage({ userId, teamId }, { type: 'call:leave', call_id: call.id });
  }
}
export const activeCalls = () => calls.size;
