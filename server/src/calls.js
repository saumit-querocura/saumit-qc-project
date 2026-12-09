// Voice and video calls: WebRTC between the people in the call (audio/video goes directly between them,
// or through a TURN relay if configured). The server only rings people and passes connection messages along.
import crypto from 'node:crypto';
import { inTeam, db } from './db.js';
import { sendToUserInTeam, sendToUser, isUserConnected } from './realtime.js';
import { pushToUser } from './push.js';
import { accounts } from './db.js';
import { conversationById, isConversationMember, conversationMemberIds, directChatWith, logCall } from './routes/collab.js';
import { addCallTime, addRelayBytes, currentLimits, secondsLeft, secondsToReset } from './call-budget.js';

/** Calls can be switched off for everyone with QC_CALLS=off (e.g. until the call relay is set up). */
export const callsEnabled = () => process.env.QC_CALLS !== 'off';
const RING_MS = 45e3;
const MAX_PEOPLE = 8; // everyone connects to everyone, so keep calls small
const calls = new Map(); // id -> { teamId, convId, from, video, invited:Set, joined:Set, startedAt, answeredAt, timer }

const toCall = (call, type, payload, except = null) => {
  for (const u of new Set([...call.invited, ...call.joined])) if (u !== except) sendToUserInTeam(u, type, payload, call.teamId);
};
const toUser = (call, userId, type, payload) => sendToUserInTeam(userId, type, payload, call.teamId);

// ---- daily call time (see call-budget.js) -----------------------------------------------------------------
const WARN_S = 120;
/** A call counts as video while anyone in it has their camera or screen on. */
const kindOf = (call) => ([...call.joined].some((u) => { const m = call.media.get(u); return m ? m.video || m.screen : call.video; }) ? 'video' : 'voice');
/** Count the time since we last counted for this person (only once the call is answered). */
function settle(call, u, now = Date.now()) {
  const since = call.since.get(u);
  if (since == null) return;
  call.since.set(u, now);
  try { addCallTime(u, kindOf(call), (now - since) / 1000, call.relayed.has(u)); } catch (e) { console.error('Could not count call time', e); }
}
const settleAll = (call, now = Date.now()) => { for (const u of call.joined) settle(call, u, now); };
const minutes = (s) => `${Math.max(1, Math.round(s / 60))} minute${Math.round(s / 60) === 1 ? '' : 's'}`;
function resetText() {
  const h = Math.floor(secondsToReset() / 3600), m = Math.ceil((secondsToReset() % 3600) / 60);
  return h ? `in ${h} h ${m} min (midnight)` : `in ${m} min (midnight)`;
}
/** Why this person can't start or join a call of this kind right now, or null when they can. */
function outOfTime(userId, kind) {
  if (secondsLeft(userId, kind) > 0) return null;
  const l = currentLimits();
  if (kind === 'video') {
    const voice = secondsLeft(userId, 'voice');
    return `You've used today's ${l.video_min} minutes of video calls. They reset ${resetText()}.` + (voice > 0 ? ` You can still make voice calls (${minutes(voice)} left today).` : '');
  }
  return `You've used today's ${l.voice_min} minutes of calls. They reset ${resetText()}.`;
}
/** Every 10 seconds: count call time, warn two minutes before someone's time runs out, and end it when it does. */
function checkTime() {
  const now = Date.now();
  for (const call of [...calls.values()]) {
    if (!call.answeredAt) continue;
    settleAll(call, now);
    const kind = kindOf(call);
    for (const u of [...call.joined]) {
      const left = secondsLeft(u, kind);
      if (left <= 0) {
        toUser(call, u, 'call:limit', { call_id: call.id, kind, ended: true, message: outOfTime(u, kind) });
        handleCallMessage({ userId: u, teamId: call.teamId }, { type: 'call:leave', call_id: call.id });
      } else if (left <= WARN_S && !call.warned.has(`${u}:${kind}`)) {
        call.warned.add(`${u}:${kind}`);
        toUser(call, u, 'call:limit', { call_id: call.id, kind, seconds_left: Math.round(left),
          message: `${minutes(left)} of today's ${kind === 'video' ? 'video call' : 'call'} time left.` });
      }
    }
  }
}
setInterval(() => { try { checkTime(); } catch (e) { console.error('Call time check failed', e); } }, 10e3).unref();
const timeLeftFor = (u, kind) => { const left = secondsLeft(u, kind); return Number.isFinite(left) ? Math.max(0, Math.round(left)) : null; };

function end(call, reason) {
  if (!calls.has(call.id)) return;
  settleAll(call);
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
  if (!callsEnabled() && msg.type === 'call:start') return sendToUserInTeam(userId, 'call:error', { call_id: msg.call_id, error: 'Calls are not available yet.' }, teamId);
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
      const noTime = outOfTime(userId, video ? 'video' : 'voice');
      if (noTime) return sendToUserInTeam(userId, 'call:error', { call_id: msg.call_id, error: noTime, limit: true }, teamId);
      const id = /^[\w-]{8,64}$/.test(String(msg.call_id || '')) ? String(msg.call_id) : crypto.randomUUID();
      const c = { id, teamId, convId, from: userId, video, invited: new Set(invited), joined: new Set([userId]), everyone: new Set([userId]), rang: new Set(invited), recording: new Set(), hands: new Set(), startedAt: Date.now(), answeredAt: null,
        media: new Map(), since: new Map(), relayed: new Set(), warned: new Set(), usageAt: new Map() };
      c.timer = setTimeout(() => { if (calls.get(id) && !c.answeredAt) end(c, 'no_answer'); }, RING_MS);
      calls.set(id, c);
      toUser(c, userId, 'call:started', { call_id: id, invited, video, conversation_id: convId, seconds_left: timeLeftFor(userId, video ? 'video' : 'voice') });
      for (const u of invited) ring(c, u);
      return;
    }
    case 'call:join': {
      if (!call || (!call.invited.has(userId) && !call.joined.has(userId))) return;
      if (call.joined.size >= MAX_PEOPLE) return toUser(call, userId, 'call:error', { call_id: call.id, error: 'This call is full' });
      const noTime = outOfTime(userId, call.answeredAt ? kindOf(call) : (call.video ? 'video' : 'voice'));
      if (noTime) {
        toUser(call, userId, 'call:error', { call_id: call.id, error: noTime, limit: true });
        return handleCallMessage({ userId, teamId }, { type: 'call:decline', call_id: call.id });
      }
      settleAll(call); // the call's kind may change with them in it
      call.invited.delete(userId);
      const peers = [...call.joined].filter((u) => u !== userId);
      call.joined.add(userId);
      call.everyone.add(userId);
      if (!call.answeredAt) { call.answeredAt = Date.now(); clearTimeout(call.timer); for (const u of call.joined) call.since.set(u, call.answeredAt); }
      call.since.set(userId, Date.now());
      toUser(call, userId, 'call:joined', { call_id: call.id, peers, video: call.video, from: call.from, seconds_left: timeLeftFor(userId, kindOf(call)) });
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
      settleAll(call);
      call.since.delete(userId);
      call.media.delete(userId);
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
      settleAll(call); // time so far counts as the kind it was
      call.media.set(userId, { video: !!msg.video, screen: !!msg.screen });
      toCall(call, 'call:media', { call_id: call.id, user_id: userId, audio: !!msg.audio, video: !!msg.video, screen: !!msg.screen }, userId);
      return;
    }
    case 'call:usage': { // how much traffic this person's relay connection carried (sent every ~30 s)
      if (!call || !call.joined.has(userId)) return;
      const now = Date.now();
      if (now - (call.usageAt.get(userId) || 0) < 10e3) return;
      call.usageAt.set(userId, now);
      if (msg.relayed) call.relayed.add(userId); else call.relayed.delete(userId);
      const bytes = Number(msg.relay_bytes);
      // At most what 8 people's video could carry in a minute, so a broken app can't use up the month.
      if (Number.isFinite(bytes) && bytes > 0) addRelayBytes(Math.min(bytes, 120 * 1024 * 1024));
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
