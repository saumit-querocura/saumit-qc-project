import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VoiceButton, addSpoken } from '../components/Voice.jsx';
import { useStore } from '../store.jsx';
import { isNetworkError, kvGet, kvSet, onOutbox, outboxItems, queue } from '../offline.js';
import { api, downloadFile, fileUrl, newKey, sendRealtime, uploadFile } from '../api.js';
import { timeAgo, renderMentions } from '../lib.js';
import { Avatar, AvatarStack, Icon, Modal } from '../components/ui.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { startCall } from '../components/Calls.jsx';
import { setFlag } from '../achievements.js';
import './messages.css';

const MAX_CALL = 8;
const EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
const MAX_MESSAGE_LENGTH = 8000;
const MAX_GROUP_INVITEES = 50;
const CHAT_FILTERS = [['all', 'All'], ['direct', 'Direct'], ['group', 'Groups']];
const mergeMessages = (older, newer) => [...new Map([...older, ...newer].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id);

export const fmtSize = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const dayLabel = (iso) => {
  const d = new Date(iso), t = new Date();
  const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};
const clock = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Display name and picture for a chat. */
export function chatTitle(c, users, me) {
  if (!c) return '';
  if (c.kind === 'team') return 'Everyone';
  const others = c.member_ids.filter((u) => u !== me.id).map((u) => users[u]).filter(Boolean);
  if (c.kind === 'direct') return others[0]?.name || 'Former member';
  return c.name || others.map((u) => u.name.split(' ')[0]).join(', ') || 'Group';
}
function ChatAvatar({ c, size = 38 }) {
  const { users, me, team } = useStore();
  if (c.kind === 'team') return <span className="chat-av team" style={{ width: size, height: size }}><Icon name="team" size={size * 0.45} /></span>;
  const others = c.member_ids.filter((u) => u !== me.id).map((u) => users[u]).filter(Boolean);
  if (c.kind === 'direct') return <Avatar user={others[0]} size={size} />;
  return <span className="chat-av group" style={{ width: size, height: size }}>{others.slice(0, 2).map((u) => <Avatar key={u.id} user={u} size={size * 0.62} />)}{!others.length && <Icon name="team" size={size * 0.45} />}{team && null}</span>;
}
const preview = (m, users, me) => {
  if (!m) return 'No messages yet';
  const who = m.user_id === me.id ? 'You: ' : '';
  if (m.kind === 'call') return `${m.data?.missed ? 'Missed ' : ''}${m.data?.video ? 'video call' : 'call'}`;
  if (m.kind === 'file') return `${who}📎 ${m.body}`;
  return who + m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
};

export default function Messages() {
  const { route, setRoute, conversationList, conversations, users, me, teamId, loadConversations } = useStore();
  const [newChat, setNewChat] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [chatListStatus, setChatListStatus] = useState('loading');
  const refreshChats = useCallback(async () => {
    setChatListStatus('loading');
    try {
      await loadConversations();
      setChatListStatus('ready');
    } catch { setChatListStatus('error'); }
  }, [loadConversations]);
  useEffect(() => { refreshChats(); }, [refreshChats]);
  const openId = route.id || null;
  const open = conversations[openId];
  const query = q.trim().toLowerCase();
  const list = conversationList.filter(c => (filter === 'all' || c.kind === filter) && (!query || chatTitle(c, users, me).toLowerCase().includes(query)));
  const openComposer = () => setNewChat(filter === 'group' ? 'group' : 'direct');
  return (
    <div className={`chat ${open ? 'has-open' : ''}`}>
      <aside className="chat-list" aria-label="Conversations">
        <div className="cl-head">
          <div className="cl-top"><strong>Conversations</strong><button className="btn sm primary" onClick={openComposer}><Icon name="plus" size={14} /> New chat</button></div>
          <div className="search-box"><Icon name="search" size={15} /><input type="search" aria-label="Search chats" placeholder="Search chats" value={q} onChange={e => setQ(e.target.value)} /></div>
          <div className="chat-filters" role="group" aria-label="Filter conversations">
            {CHAT_FILTERS.map(([id, label]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
          </div>
        </div>
        <div className="cl-items">
          {list.map((c) => (
            <button key={c.id} aria-current={c.id === openId ? 'page' : undefined} className={`cl-item ${c.id === openId ? 'on' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => setRoute({ view: 'messages', id: c.id })}>
              <ChatAvatar c={c} />
              <span className="cl-text">
                <span className="cl-row"><b>{chatTitle(c, users, me)}</b><small>{c.last_message ? timeAgo(c.last_message.created_at) : ''}</small></span>
                <span className="cl-row"><span className="cl-prev">{preview(c.last_message, users, me)}</span>{c.unread > 0 && <span className="count hot">{c.unread}</span>}</span>
              </span>
            </button>
          ))}
          {chatListStatus === 'error' && <div className="chat-status" role="status"><span>Could not refresh chats</span><button className="btn sm" onClick={refreshChats}>Retry chats</button></div>}
          {!list.length && chatListStatus === 'loading' && <p className="chat-status hint" role="status">Loading chats…</p>}
          {!list.length && chatListStatus === 'ready' && <div className="chat-list-empty">
            <span>{query ? 'No matching chats.' : filter === 'group' ? 'No group chats yet.' : 'No chats yet.'}</span>
            {query ? <button className="btn sm" onClick={() => setQ('')}>Clear search</button> : <button className="btn sm" onClick={openComposer}>{filter === 'group' ? 'Create a group' : 'Start a chat'}</button>}
          </div>}
        </div>
      </aside>
      {open ? <Thread key={`${teamId}:${open.id}`} c={open} /> : (
        <div className="chat-empty">
          <span className="zero-art"><Icon name="chat" size={30} /></span>
          <b>Messages</b>
          <span className="hint">Chat with anyone in the team, one to one or in groups, share files, and start voice or video calls.</span>
          <button className="btn primary" onClick={openComposer}><Icon name="plus" size={14} /> New chat</button>
        </div>
      )}
      {newChat && <NewChatModal initialMode={newChat} onClose={() => setNewChat(null)} />}
    </div>
  );
}

function NewChatModal({ initialMode, onClose }) {
  const { userList, me, startChat } = useStore();
  const [mode, setMode] = useState(initialMode);
  const [sel, setSel] = useState([]);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const group = mode === 'group';
  const teammates = userList.filter(u => u.active && u.id !== me.id);
  const people = teammates.filter(u => u.name.toLowerCase().includes(q.trim().toLowerCase()));
  const selected = teammates.filter(u => sel.includes(u.id));
  const canSubmit = group ? selected.length >= 2 : selected.length === 1;
  const changeMode = next => { setMode(next); setSel([]); setError(''); };
  const toggle = id => {
    setError('');
    setSel(ids => !group ? [id] : ids.includes(id) ? ids.filter(x => x !== id) : ids.length < MAX_GROUP_INVITEES ? [...ids, id] : ids);
  };
  const go = async () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await startChat(selected.map(u => u.id), group ? name.trim() : undefined);
      onClose();
    } catch (e) {
      setError(e?.message || 'The chat could not be opened. Try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal title="New chat" onClose={() => { if (!submitting.current) onClose(); }} footer={<>
      <button className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!canSubmit || busy} onClick={go}>{busy ? (group ? 'Creating…' : 'Opening…') : group ? 'Create group' : 'Open chat'}</button>
    </>}>
      <div className="chat-flow">
        <div className="chat-filters chat-mode" role="group" aria-label="Chat type">
          <button type="button" aria-pressed={!group} disabled={busy} onClick={() => { if (group) changeMode('direct'); }}><Icon name="chat" /> Direct message</button>
          <button type="button" aria-pressed={group} disabled={busy} onClick={() => { if (!group) changeMode('group'); }}><Icon name="team" /> Group chat</button>
        </div>
        {group && <label className="field"><span>Group name <small className="hint">(optional)</small></span><input className="input" value={name} maxLength={60} disabled={busy} onChange={e => setName(e.target.value)} placeholder="e.g. Launch team" /></label>}
        <label className="field">Find teammates<input className="input" type="search" autoFocus value={q} disabled={busy} onChange={e => setQ(e.target.value)} placeholder="Search by name" /></label>
        <div className="selected-people" aria-label="Selected teammates">
          {selected.map(u => <button key={u.id} type="button" aria-label={`Remove ${u.name}`} disabled={busy} onClick={() => setSel(ids => ids.filter(id => id !== u.id))}>{u.name}<span aria-hidden="true">×</span></button>)}
          {!selected.length && <span className="hint">{group ? 'Choose at least two teammates.' : 'Choose one teammate.'}</span>}
        </div>
        <div className="pick-people">
          {people.map(u => <label key={u.id} className={`pp-row ${sel.includes(u.id) ? 'on' : ''}`}>
            <input type={group ? 'checkbox' : 'radio'} name="chat-teammate" checked={sel.includes(u.id)} disabled={busy || (group && selected.length >= MAX_GROUP_INVITEES && !sel.includes(u.id))} onChange={() => toggle(u.id)} />
            <Avatar user={u} size={30} /><span><b>{u.name}</b><small>{u.title || u.email}</small></span>
          </label>)}
          {!people.length && <span className="hint">{teammates.length ? 'No teammates match that name.' : 'Invite teammates from People to start chatting.'}</span>}
        </div>
        {group && <small className="hint">{selected.length} selected · Only people in this team can be added.</small>}
        {error && <p className="chat-form-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

function Thread({ c }) {
  const { users, me, subscribe, markChatRead, setRoute, toast, isAdmin, userList, createTask, setOpenTaskId, conversations, teamId, savedOffline } = useStore();
  const [showMembers, setShowMembers] = useState(false);
  const [typing, setTyping] = useState({}); // userId -> until
  const [mention, setMention] = useState(null); // { q, start }
  const composer = useRef(null);
  const lastTyped = useRef(0);
  const reads = conversations[c.id]?.reads || c.reads || {};
  const [msgs, setMsgs] = useState([]);
  const [historyStatus, setHistoryStatus] = useState('loading');
  const historyRequest = useRef(false);
  const olderRequest = useRef(false);
  const [more, setMore] = useState(true);
  const [pending, setPending] = useState([]); // { key, body, file, progress, error, queued }
  const [replying, setReplying] = useState(null);
  // Messages written offline: shown as waiting, sent when the connection is back
  useEffect(() => {
    outboxItems(teamId).then((l) => setPending((p) => [...p, ...l.filter((x) => x.kind === 'message' && x.ref === c.id && !p.some((y) => y.key === x.key)).map((x) => ({ key: x.key, body: x.body.body, reply_to_id: x.body.reply_to_id, queued: true }))])).catch(() => {});
    return onOutbox((ev) => {
      if (ev.item?.kind !== 'message' || ev.item.team !== teamId || ev.item.ref !== c.id) return;
      if (ev.type === 'sent') { setPending((p) => p.filter((x) => x.key !== ev.item.key)); if (ev.result?.id) setMsgs((list) => mergeMessages([ev.result], list)); }
      if (ev.type === 'failed') setPending((p) => p.map((x) => (x.key === ev.item.key ? { ...x, queued: false, error: ev.error } : x)));
    });
  }, [c.id, teamId]);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [drag, setDrag] = useState(false);
  const scroller = useRef(null);
  const atBottom = useRef(true);
  const fileInput = useRef(null);
  const title = chatTitle(c, users, me);
  const members = c.member_ids.map((u) => users[u]).filter(Boolean);
  const canCall = c.member_ids.length >= 2 && c.member_ids.length <= MAX_CALL;

  const load = useCallback(async (before) => {
    let list;
    try {
      list = await api(`/conversations/${c.id}/messages${before ? `?before=${before}` : ''}`);
      if (!Array.isArray(list)) throw new Error('Chat history was not available');
      if (!before) kvSet(`chat:${teamId}:${c.id}`, list).catch(() => {});
    } catch (e) {
      // Offline: the latest messages saved on this device
      const cached = !before && isNetworkError(e) ? await kvGet(`chat:${teamId}:${c.id}`) : null;
      if (!Array.isArray(cached)) throw e;
      setMsgs(m => mergeMessages(cached, m)); setMore(false);
      return null;
    }
    setMore(list.length === 50);
    setMsgs(m => before ? mergeMessages(list, m) : mergeMessages(m, list));
    if (!before && list.length) markChatRead(c.id, list.at(-1).id);
    return list;
  }, [c.id, markChatRead, teamId]);
  const refreshHistory = useCallback(async () => {
    if (historyRequest.current) return;
    historyRequest.current = true;
    setHistoryStatus('loading');
    try { setHistoryStatus((await load()) === null ? 'cached' : 'ready'); }
    catch { setHistoryStatus('error'); }
    finally { historyRequest.current = false; }
  }, [load]);
  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  useEffect(() => subscribe(({ type, payload }) => {
    if (payload?.conversation_id !== c.id) return;
    if (type === 'message:new') {
      setMsgs((m) => mergeMessages([payload], m));
      if (document.hasFocus()) markChatRead(c.id, payload.id);
    }
    if (type === 'message:updated') setMsgs((m) => m?.map((x) => (x.id === payload.id ? payload : x.reply_to_id === payload.id ? { ...x, reply: { id: payload.id, user_id: payload.user_id, kind: payload.kind, body: payload.body } } : x)));
    if (type === 'message:deleted') setMsgs((m) => m?.filter((x) => x.id !== payload.id).map((x) => x.reply_to_id === payload.id ? { ...x, reply: null } : x));
    if (type === 'chat:typing') setTyping((t) => ({ ...t, [payload.user_id]: Date.now() + 4000 }));
    if (type === 'message:new') setTyping((t) => { const n = { ...t }; delete n[payload.user_id]; return n; });
  }), [subscribe, c.id, markChatRead]);
  useEffect(() => {
    const iv = setInterval(() => setTyping((t) => (Object.values(t).some((u) => u < Date.now()) ? Object.fromEntries(Object.entries(t).filter(([, u]) => u > Date.now())) : t)), 1000);
    return () => clearInterval(iv);
  }, []);
  const typingNames = Object.keys(typing).map((u) => users[u]?.name.split(' ')[0]).filter(Boolean);
  const matches = mention ? userList.filter((u) => u.active && u.id !== me.id && c.member_ids.includes(u.id) && u.name.toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6) : [];
  const pickMention = (u) => {
    const el = composer.current;
    const caret = el?.selectionStart ?? text.length;
    const next = text.slice(0, mention.start) + `@[${u.name}](${u.id}) ` + text.slice(caret);
    setText(next);
    setMention(null);
    requestAnimationFrame(() => el?.focus());
  };
  const onType = (e) => {
    const v = e.target.value;
    setText(v);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
    const caret = e.target.selectionStart;
    const m = v.slice(0, caret).match(/(?:^|\s)@([\p{L}\w]*)$/u);
    setMention(m ? { q: m[1], start: caret - m[1].length - 1 } : null);
    if (v && Date.now() - lastTyped.current > 2500) { lastTyped.current = Date.now(); sendRealtime({ type: 'chat:typing', conversation_id: c.id }); }
  };
  const react = (m, emoji) => api(`/messages/${m.id}/reactions`, { method: 'POST', body: { emoji } }).then((out) => setMsgs((l) => l.map((x) => (x.id === out.id ? out : x)))).catch((e) => toast(e.message, 'error'));
  const toTask = async (m) => {
    const plain = m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
    const who = users[m.user_id]?.name || 'someone';
    try {
      const t = await createTask({ title: plain.split('\n')[0].slice(0, 140), description: `From ${who} in ${title}:\n\n> ${plain.replace(/\n/g, '\n> ')}` });
      toast(`Task #${t.id} created`, 'success', { label: 'Open', run: () => setOpenTaskId(t.id) });
    } catch { /* toast shown */ }
  };
  useEffect(() => {
    const f = () => msgs?.length && markChatRead(c.id, msgs.at(-1).id);
    window.addEventListener('focus', f);
    return () => window.removeEventListener('focus', f);
  }, [msgs, c.id, markChatRead]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs, pending]);
  const onScroll = async (e) => {
    const el = e.currentTarget;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60 && more && historyStatus === 'ready' && msgs.length && !olderRequest.current) {
      const h = el.scrollHeight;
      olderRequest.current = true;
      try {
        await load(msgs[0].id);
        requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - h; });
      } catch { toast('Could not load older messages. Scroll up to retry.', 'error'); }
      finally { olderRequest.current = false; }
    }
  };

  // Sending: shown at once, retried safely (the server ignores duplicates of the same key)
  const sendText = async (body, key = newKey(), replyToId = null) => {
    setPending((p) => [...p.filter((x) => x.key !== key), { key, body, reply_to_id: replyToId }]);
    atBottom.current = true;
    try {
      const m = await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { body, client_key: key, reply_to_id: replyToId } });
      if (!Number.isSafeInteger(m?.id) || m.conversation_id !== c.id) throw new Error('Could not confirm delivery');
      setMsgs((list) => mergeMessages([m], list));
      setPending((p) => p.filter((x) => x.key !== key));
      setFlag(me.id, 'sentMessage');
    } catch (e) {
      if (isNetworkError(e)) {
        try {
          await queue({ key, team: teamId, method: 'POST', path: `/conversations/${c.id}/messages`, body: { body, client_key: key, reply_to_id: replyToId }, kind: 'message', ref: c.id, label: 'message' });
          setPending(p => p.map(x => x.key === key ? { ...x, queued: true, error: null } : x));
          savedOffline();
          return;
        } catch { /* Keep the message visible for manual retry if it can't be queued. */ }
      }
      const error = e.status >= 500 ? 'The server could not confirm delivery. You can retry safely.' : e.message;
      setPending((p) => p.map((x) => (x.key === key ? { ...x, error } : x)));
    }
  };
  const sendFiles = async (files) => {
    for (const file of files) {
      const key = newKey();
      setPending((p) => [...p, { key, file, progress: 0 }]);
      atBottom.current = true;
      try {
        const m = await uploadFile(`/conversations/${c.id}/files`, file, (progress) => setPending((p) => p.map((x) => (x.key === key ? { ...x, progress } : x))));
        if (!Number.isSafeInteger(m?.id) || m.conversation_id !== c.id) throw new Error('Could not confirm delivery');
        setMsgs((list) => mergeMessages([m], list));
        setPending((p) => p.filter((x) => x.key !== key));
      } catch (e) { setPending((p) => p.map((x) => (x.key === key ? { ...x, error: e.message } : x))); }
    }
  };
  const submit = async () => {
    const body = text.trim();
    if (!body || savingEdit || body.length > MAX_MESSAGE_LENGTH) return;
    if (editing) {
      setSavingEdit(true);
      setEditError('');
      try {
        const m = await api(`/messages/${editing}`, { method: 'PATCH', body: { body } });
        setMsgs(list => list.map(x => x.id === m.id ? m : x));
        setEditing(null);
      } catch {
        setEditError('Could not save your edit. Your text is still here.');
        return;
      } finally { setSavingEdit(false); }
    } else {
      sendText(body, newKey(), replying?.id);
    }
    setReplying(null);
    setText('');
    setMention(null);
    if (composer.current) composer.current.style.height = '';
  };
  const remove = async (m) => {
    if (!(await confirmDelete({ title: 'Delete this message?', what: m.kind === 'file' ? m.body : m.body.slice(0, 140), removes: [m.kind === 'file' ? 'The message and its file, for everyone' : 'The message, for everyone in this chat'], backupNote: false }))) return;
    api(`/messages/${m.id}`, { method: 'DELETE' }).then(() => setMsgs((l) => l.filter((x) => x.id !== m.id).map((x) => x.reply_to_id === m.id ? { ...x, reply: null } : x))).catch((e) => toast(e.message, 'error'));
  };

  const rows = useMemo(() => {
    const out = [];
    let last = null;
    for (const m of msgs || []) {
      const day = dayLabel(m.created_at);
      if (day !== last?.day) out.push({ sep: day, key: `d-${m.id}` });
      const grouped = last && last.m.user_id === m.user_id && m.kind !== 'call' && last.m.kind !== 'call' && day === last.day && new Date(m.created_at) - new Date(last.m.created_at) < 5 * 60e3;
      out.push({ m, grouped, key: m.id });
      last = { m, day };
    }
    return out;
  }, [msgs]);

  // "Seen" under my latest message, in direct and group chats
  const lastMine = [...(msgs || [])].reverse().find((m) => m.user_id === me.id && m.kind !== 'call');
  const lastMineId = lastMine && (msgs || []).at(-1)?.id === lastMine.id ? lastMine.id : null;
  const seenBy = lastMineId && c.kind !== 'team' ? c.member_ids.filter((u) => u !== me.id && (reads[u] || 0) >= lastMineId) : [];
  const seenText = !lastMineId || c.kind === 'team' ? null : c.kind === 'direct' ? (seenBy.length ? 'Seen' : 'Sent') : seenBy.length ? `Seen by ${seenBy.length === c.member_ids.length - 1 ? 'everyone' : seenBy.map((u) => users[u]?.name.split(' ')[0]).join(', ')}` : 'Sent';

  return (
    <section className={`chat-thread ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) sendFiles([...e.dataTransfer.files]); }}>
      <header className="ct-head">
        <button className="icon-btn ct-back" onClick={() => setRoute({ view: 'messages' })} aria-label="Back to chats"><Icon name="chevron" size={16} style={{ transform: 'rotate(180deg)' }} /></button>
        <ChatAvatar c={c} size={36} />
        <div className="ct-title"><b>{title}</b><small>{c.kind === 'direct' ? (members.find((u) => u.id !== me.id)?.title || 'Direct message') : `${members.length} people`}</small></div>
        {c.kind === 'group' && <button className="btn sm chat-members" onClick={() => setShowMembers(true)} aria-label="Group members"><Icon name="team" size={16} /><span>Members</span></button>}
        {c.kind === 'team' && <AvatarStack ids={c.member_ids} size={24} max={5} />}
        {canCall && <button className="btn sm" onClick={() => startCall({ conversation_id: c.id, video: false })} title="Voice call"><Icon name="phone" size={14} /> Call</button>}
        {canCall && <button className="btn sm" onClick={() => startCall({ conversation_id: c.id, video: true })} title="Video call"><Icon name="video" size={14} /></button>}
      </header>
      <div className="ct-body" ref={scroller} onScroll={onScroll}>
        {historyStatus === 'loading' && !msgs.length && <div className="skeleton-list">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div>}
        {(historyStatus === 'error' || historyStatus === 'cached') && <div className="chat-status" role="status">
          <span>{historyStatus === 'cached' ? 'Showing messages saved on this device' : 'Could not load messages'}</span>
          <button className="btn sm" onClick={refreshHistory}>Retry loading messages</button>
        </div>}
        {historyStatus === 'ready' && !msgs.length && !pending.length && <div className="ct-start"><ChatAvatar c={c} size={56} /><b>{title}</b><span className="hint">{c.kind === 'team' ? 'Everyone in the team is here. Say hello!' : 'This is the start of your conversation.'}</span></div>}
        {rows.map((r) => (r.sep ? <div key={r.key} className="ct-day"><span>{r.sep}</span></div> : (
          <MessageRow key={r.key} m={r.m} grouped={r.grouped} users={users} me={me} onReact={(e) => react(r.m, e)} onTask={() => toTask(r.m)}
            onReply={() => { if (savingEdit) return; setEditError(''); setEditing(null); setReplying(r.m); composer.current?.focus(); }}
            seen={r.m.id === lastMineId ? seenText : null}
            onEdit={() => { if (savingEdit) return; setEditError(''); setReplying(null); setEditing(r.m.id); setText(r.m.body); }} onDelete={() => remove(r.m)} canDelete={r.m.user_id === me.id || isAdmin} />
        )))}
        {pending.map((p) => (
          <div key={p.key} className="msg mine pending">
            <div className="bubble">
              {p.reply_to_id && <span className="msg-reply-preview">↳ Replying to message #{p.reply_to_id}</span>}
              {p.file ? <span className="file-chip"><Icon name="file" size={14} /> {p.file.name} · {p.error ? '' : `${Math.round((p.progress || 0) * 100)}%`}</span> : p.body}
              {!p.file && !p.queued && !p.error && <span className="msg-queued" role="status">Sending…</span>}
              {p.queued && <span className="msg-queued">⏳ Will send when you're back online</span>}
              {p.error && <span className="msg-err">{p.error} {p.body && <button onClick={() => sendText(p.body, p.key, p.reply_to_id)}>Retry</button>} <button onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))}>Dismiss</button></span>}
            </div>
          </div>
        ))}
        {typingNames.length > 0 && <div className="typing"><span className="dots"><i /><i /><i /></span> {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…</div>}
      </div>
      <footer className="ct-compose">
        {mention && matches.length > 0 && (
          <div className="mention-pop">
            {matches.map((u, i) => <button key={u.id} className={i === 0 ? 'hl' : ''} onMouseDown={(e) => { e.preventDefault(); pickMention(u); }}><Avatar user={u} size={20} /> {u.name}</button>)}
          </div>
        )}
        {editing && <div className="ct-editing">{savingEdit ? 'Saving edit…' : 'Editing message'} <button className="btn ghost sm" disabled={savingEdit} onClick={() => { setEditError(''); setEditing(null); setText(''); }}>Cancel</button></div>}
        {editError && <div className="ct-editing" role="alert">{editError}</div>}
        {replying && !editing && <div className="ct-replying"><span>Replying to <b>{users[replying.user_id]?.name || 'Former member'}</b>: {replying.kind === 'file' ? `📎 ${replying.body}` : replying.body}</span><button className="btn ghost sm" onClick={() => setReplying(null)} aria-label="Cancel reply">Cancel</button></div>}
        <button className="icon-btn" title="Attach files" onClick={() => fileInput.current?.click()}><Icon name="paperclip" size={18} /></button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = ''; }} />
        <textarea ref={composer} rows={1} aria-label={`Message ${title}`} readOnly={savingEdit} maxLength={MAX_MESSAGE_LENGTH} placeholder={`Message ${title}${c.kind !== 'direct' ? ' · type @ to mention someone' : ''}`} value={text}
          onChange={onType}
          onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); sendFiles(files); } }}
          onKeyDown={(e) => { if (mention && matches.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(matches[0]); return; } if (e.key === 'Escape' && mention) { setMention(null); return; } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } if (e.key === 'Escape' && editing && !savingEdit) { setEditError(''); setEditing(null); setText(''); } else if (e.key === 'Escape' && replying) setReplying(null); }} />
        <VoiceButton label="Say your message" onText={(t) => setText((x) => addSpoken(x, t))} />
        <button className="btn primary send-btn" disabled={savingEdit || !text.trim() || text.trim().length > MAX_MESSAGE_LENGTH} onClick={submit} title="Send (Enter)" aria-label="Send"><Icon name="send" size={16} /></button>
      </footer>
      {showMembers && <Modal title="Group members" onClose={() => setShowMembers(false)} footer={<button className="btn" onClick={() => setShowMembers(false)}>Close</button>}>
        <p className="hint">{title} · {members.length} people</p>
        <ul className="chat-member-list">{members.map(u => <li key={u.id}><Avatar user={u} size={30} /> <span>{u.name}{u.id === me.id && <small> (you)</small>}</span></li>)}</ul>
      </Modal>}
      {drag && <div className="drop-hint"><Icon name="paperclip" size={22} /> Drop files to send them to {title}</div>}
    </section>
  );
}

function MessageRow({ m, grouped, users, me, onEdit, onDelete, canDelete, onReact, onTask, onReply, seen }) {
  const [picking, setPicking] = useState(false);
  const mine = m.user_id === me.id;
  const u = users[m.user_id];
  if (m.kind === 'call') {
    const d = m.data || {};
    return (
      <div className={`msg-call ${d.missed ? 'missed' : ''}`}>
        <Icon name={d.video ? 'video' : 'phone'} size={14} />
        {d.missed ? `Missed ${d.video ? 'video ' : ''}call from ${users[m.user_id]?.name?.split(' ')[0] || 'someone'}` : `${d.video ? 'Video' : 'Voice'} call · ${Math.floor((d.duration_s || 0) / 60)}m ${(d.duration_s || 0) % 60}s`}
        <small>{clock(m.created_at)}</small>
      </div>
    );
  }
  return (
    <div className={`msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}`}>
      {!mine && <span className="msg-av">{!grouped && <Avatar user={u} size={30} />}</span>}
      <div className="msg-main">
        {!grouped && <div className="msg-meta">{!mine && <b>{u?.name || 'Former member'}</b>}<small>{clock(m.created_at)}{m.edited_at ? ' · edited' : ''}</small></div>}
        <div className="bubble">
          {(m.reply_to_id || m.reply) && <span className="msg-reply-preview">↳ {m.reply ? `${users[m.reply.user_id]?.name || 'Former member'}: ${m.reply.kind === 'file' ? '📎 ' : ''}${m.reply.body}` : 'Original message deleted'}</span>}
          {m.kind === 'file' && m.file ? <FileView file={m.file} /> : m.kind === 'file' ? <span className="hint">File removed</span>
            : renderMentions(m.body, users).map((p, i) => (typeof p === 'string' ? <Linkify key={i} text={p} /> : <span key={i} className="mention">@{p.mention}</span>))}
        </div>
        {Object.keys(m.reactions || {}).length > 0 && (
          <div className="reactions">
            {Object.entries(m.reactions).map(([e, who]) => (
              <button key={e} className={who.includes(me.id) ? 'mine' : ''} onClick={() => onReact(e)} title={who.map((u) => users[u]?.name || 'Someone').join(', ')}>{e} {who.length}</button>
            ))}
          </div>
        )}
        {seen && <span className="seen">{seen}</span>}
      </div>
      <span className="msg-actions">
        <button title="Reply" aria-label="Reply to message" onClick={onReply}>↩</button>
        <span className="react-wrap">
          <button title="React" onClick={() => setPicking(!picking)}>😊</button>
          {picking && <span className="react-pick" onMouseLeave={() => setPicking(false)}>{EMOJI.map((e) => <button key={e} onClick={() => { onReact(e); setPicking(false); }}>{e}</button>)}</span>}
        </span>
        {m.kind === 'text' && <button title="Make this a task" onClick={onTask}><Icon name="checklist" size={13} /></button>}
        {mine && m.kind === 'text' && <button title="Edit" onClick={onEdit}><Icon name="edit" size={13} /></button>}
        {canDelete && <button title="Delete" onClick={onDelete}><Icon name="trash" size={13} /></button>}
      </span>
    </div>
  );
}

function Linkify({ text }) {
  const parts = text.split(/(https?:\/\/[^\s<]+)/g);
  return parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a> : p));
}

/** A shared file: images preview inline, everything else is a download chip. */
export function FileView({ file, compact }) {
  const [src, setSrc] = useState(null);
  const img = /^image\/(png|jpeg|gif|webp)$/.test(file.mime);
  useEffect(() => { if (img) fileUrl(file.id, true).then(setSrc).catch(() => {}); }, [file.id, img]);
  if (img && src && !compact) return <button className="file-img" onClick={() => downloadFile(file)} title={`Download ${file.name}`}><img src={src} alt={file.name} /></button>;
  return (
    <button className="file-chip" onClick={() => downloadFile(file).catch(() => {})} title="Download">
      {img && src ? <img src={src} alt="" /> : <span className="fc-ext">{(file.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>}
      <span className="fc-name"><b>{file.name}</b><small>{fmtSize(file.size)}</small></span>
      <Icon name="download" size={14} />
    </button>
  );
}
