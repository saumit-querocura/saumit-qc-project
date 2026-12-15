import FoldlingDock from '../components/FoldlingDock.jsx';
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VoiceButton, addSpoken } from '../components/Voice.jsx';
import { useScriptTyping } from '../components/ScriptTyping.jsx';
import { AttachGlyph } from '../components/ComposerGlyph.jsx';
import { useStore } from '../store.jsx';
import { isNetworkError, kvGet, kvSet, onOutbox, outboxItems, queue } from '../offline.js';
import { api, fetchAttachment, newKey, sendRealtime, uploadFile } from '../api.js';
import { timeAgo, renderMentions } from '../lib.js';
import { Avatar, AvatarStack, Icon, Modal } from '../components/ui.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { startCall } from '../components/Calls.jsx';
import { setFlag } from '../achievements.js';
import { ChatWallpaperPicker, useChatWallpaper } from './ChatWallpaper.jsx';
import ChatThreadPanel from './ChatThreadPanel.jsx';
import { SaveDecision } from './DecisionTrail.jsx';
import { useThreadUnread } from './ThreadUnread.jsx';
import { messageSource } from '../components/MessageSource.jsx';
import { readMessage, requestForMe } from '../smart-intent.js';
import { similarTasks } from '../smart-find.js';
import { EFFECTS, effectFor, playEffect } from '../components/message-effects.js';
import { haptic } from '../android-notifications.js';
import { teamReferenceDate } from '../smart-schedule.js';
import ChatHistorySearch from './ChatHistorySearch.jsx';
import { ConnectorLogo } from '../components/ConnectorLogo.jsx';
import './messages.css';
import { FilePreview, fmtSize } from '../components/FilePreview.jsx';
import { readPreview } from '../components/file-preview.js';
import { useSharedChats } from '../components/SharedInvite.jsx';
import { withWhom } from '../shared-chat-lib.js';
import { CommandCard, CommandPreview, EphemeralNote, SlashMenu, menuItems, useCommandPreview, useSlashCommands } from '../components/SlashCommands.jsx';
import { escapedText, slashQuery, splitCommand } from '../slash-commands.js';
export { fmtSize };

const MAX_CALL = 8;
const EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
const MAX_MESSAGE_LENGTH = 8000;
const mergeMessages = (older, newer) => [...new Map([...older, ...newer].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id);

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

const CHAT_FILTERS = [['all', 'All'], ['unread', 'Unread'], ['groups', 'Groups']];

export default function Messages({ drafts, onQuickAdd, onEvent }) {
  const { route, setRoute, conversationList, conversations, users, me, teamId, loadConversations } = useStore();
  const [newChat, setNewChat] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const searchInput = useRef(null);
  const saveDraft = (id, text, reply) => {
    const key = JSON.stringify([me.id, teamId, id]);
    drafts.delete(key);
    if (!text && !reply) return;
    if (drafts.size >= 32) drafts.delete(drafts.keys().next().value);
    drafts.set(key, { text, reply });
  };
  const getDraft = id => drafts.get(JSON.stringify([me.id, teamId, id]));
  useEffect(() => { setFilter('all'); setQ(''); }, [teamId]);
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
  const term = q.trim().toLocaleLowerCase();
  const words = term.split(/\s+/).filter(Boolean);
  const list = conversationList.filter(c => {
    if (filter === 'unread' && !Number(c.unread)) return false;
    if (filter === 'groups' && c.kind === 'direct') return false;
    if (!words.length) return true;
    const people = c.kind === 'team' ? [] : c.member_ids.filter(id => id !== me.id).map(id => users[id]?.name);
    const search = [chatTitle(c, users, me), ...people].filter(Boolean).join(' ').toLocaleLowerCase();
    return words.every(word => search.includes(word));
  });
  // Chats with other organisations sit in the same list, marked with who they're with
  const shared = useSharedChats();
  const sharedList = (shared?.chats || []).filter(c => {
    if (filter === 'unread' && !Number(c.unread)) return false;
    if (!words.length) return true;
    const search = [c.name, withWhom(c.organisations)].join(' ').toLocaleLowerCase();
    return words.every(word => search.includes(word));
  });
  const resetFilters = () => { setQ(''); setFilter('all'); };
  const unreadChats = conversationList.filter(c => Number(c.unread) > 0).length;
  return (
    <div className={`chat chat-studio ${open ? 'has-open' : ''}`}>
      <aside className="chat-list" aria-label="Conversations">
        <div className="chat-index-heading">
          <div><h2>Conversations</h2><p>{unreadChats ? `${unreadChats} unread ${unreadChats === 1 ? 'conversation' : 'conversations'}` : 'You’re up to date'}</p></div>
          <button className="btn sm primary" onClick={() => setNewChat(true)} title="New chat" aria-label="New chat"><Icon name="plus" size={16} /> New</button>
        </div>
        <div className="cl-head">
          <div className="search-box"><Icon name="search" size={14} /><input ref={searchInput} aria-label="Search chats" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ(''); }
              if (e.key === 'Enter' && term && list.length) {
                e.preventDefault(); e.currentTarget.blur(); setRoute({view:'messages',id:list[0].id});
              }
            }} />
            {q && <button className="chat-clear-query" type="button" aria-label="Clear chat search" onClick={() => { setQ(''); searchInput.current?.focus(); }}><Icon name="close" size={14} /></button>}
          </div>
        </div>
        <div className="phone-chat-filters chat-index-filters" role="group" aria-label="Filter conversations">
          {CHAT_FILTERS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <div className="cl-items">
          {list.map((c) => (
            <button key={c.id} aria-current={c.id === openId ? 'page' : undefined} className={`cl-item ${c.id === openId ? 'on' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => setRoute({ view: 'messages', id: c.id })}>
              <ChatAvatar c={c} />
              <span className="cl-text">
                <span className="cl-row"><b>{chatTitle(c, users, me)}</b><small>{c.last_message ? timeAgo(c.last_message.created_at) : ''}</small></span>
                <span className="cl-row"><span className="cl-prev">{getDraft(c.id)?.text.trim() ? <><strong className="chat-draft-label">Draft: </strong>{getDraft(c.id).text.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1')}</> : preview(c.last_message, users, me)}</span>{c.unread > 0 && <span className="count hot">{c.unread}</span>}</span>
              </span>
            </button>
          ))}
          {sharedList.length > 0 && <div className="cl-shared" role="group" aria-label="Shared with other organisations">
            <div className="cl-shared-head"><Icon name="external" size={13} /> With other organisations</div>
            {sharedList.map((c) => (
              <button key={`s${c.id}`} type="button" className={`cl-item cl-item-shared ${c.unread ? 'unread' : ''}`} onClick={() => setRoute({ view: 'shared', id: c.id })}>
                <span className="cl-shared-mark" aria-hidden="true">{(withWhom(c.organisations) || c.name || '?').charAt(0).toUpperCase()}</span>
                <span className="cl-text">
                  <span className="cl-row"><b>{c.name}</b><small>{c.last_message_at ? timeAgo(c.last_message_at) : ''}</small></span>
                  <span className="cl-row"><span className="cl-prev"><span className="cl-shared-with">{withWhom(c.organisations)}</span>{c.last_message ? ` · ${c.last_message.author ? `${c.last_message.author.name}: ` : ''}${c.last_message.body}` : ''}</span>{c.unread > 0 && <span className="count hot">{c.unread}</span>}</span>
                </span>
              </button>
            ))}
          </div>}
          {!open && chatListStatus === 'ready' && !term && <FoldlingDock id="conversation-list" compact />}
          {chatListStatus === 'error' && <div className="chat-status" role="status"><span>Could not refresh chats</span><button className="btn sm" onClick={refreshChats}>Retry chats</button></div>}
          {!list.length && chatListStatus === 'loading' && <p className="chat-status hint" role="status">Loading chats…</p>}
          {!list.length && !sharedList.length && chatListStatus === 'ready' && <div className="chat-empty chat-list-empty" role="status">
            <span className={`zero-art ${term ? '' : 'orbit-buddy-fallback'}`}><Icon name={filter === 'unread' && !term ? 'check' : 'chat'} size={21} /></span>
            {!term && <OrbitBuddy className="orbit-buddy-mobile" kind="mail" />}
            <b>{term ? 'No chats match' : filter === 'unread' ? 'You’re all caught up' : filter === 'groups' ? 'No groups yet' : 'No chats yet'}</b>
            {term || filter !== 'all'
              ? <button className="btn sm" onClick={resetFilters}>{filter === 'all' ? 'Clear search' : 'Show all chats'}</button>
              : <button className="btn sm" onClick={() => setNewChat(true)}>Start a chat</button>}
          </div>}
        </div>
      </aside>
      {open ? <Thread key={`${me.id}:${teamId}:${open.id}`} c={open} onQuickAdd={onQuickAdd} onEvent={onEvent} draft={() => getDraft(open.id)} saveDraft={(value, reply) => saveDraft(open.id, value, reply)} /> : (
        <div className="chat-empty chat-reading-room">
          <span className="chat-room-mark" aria-hidden="true"><Icon name="chat" size={24} /></span>
          <h2>Open a conversation</h2>
          <p className="hint">Choose a chat from the list, or start one with a teammate.</p>
          <button className="btn primary" onClick={() => setNewChat(true)}><Icon name="plus" size={14} /> Start a chat</button>
        </div>
      )}
      {newChat && <NewChatModal onClose={() => setNewChat(false)} />}
    </div>
  );
}

function NewChatModal({ onClose }) {
  const { userList, me, startChat } = useStore();
  const [sel, setSel] = useState([]);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const people = userList.filter((u) => u.active && u.id !== me.id && (!q || u.name.toLowerCase().includes(q.toLowerCase())));
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const go = () => startChat(sel, sel.length > 1 ? name : undefined).then(onClose).catch(() => {});
  return (
    <Modal title="New chat" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!sel.length} onClick={go}>{sel.length > 1 ? 'Create group' : 'Open chat'}</button></>}>
      <input className="input" autoFocus placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pick-people">
        {people.map((u) => (
          <label key={u.id} className={`pp-row ${sel.includes(u.id) ? 'on' : ''}`}>
            <input type="checkbox" checked={sel.includes(u.id)} onChange={() => toggle(u.id)} />
            <Avatar user={u} size={30} /><span><b>{u.name}</b><small>{u.title || u.email}</small></span>
          </label>
        ))}
        {!people.length && <span className="hint">No one else here yet. Invite people from the People page.</span>}
      </div>
      {sel.length > 1 && <label className="field">Group name <span className="hint" style={{ fontWeight: 500 }}>(optional)</span><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Launch crew" /></label>}
    </Modal>
  );
}

function Thread({ c, draft, saveDraft, onQuickAdd, onEvent }) {
  const { users, me, subscribe, markChatRead, setRoute, toast, isAdmin, userList, conversations, teamId, team, savedOffline, connected, taskList, callsOn } = useStore();
  const [typing, setTyping] = useState({}); // userId -> until
  const [mention, setMention] = useState(null); // { q, start }
  const slash = useSlashCommands(teamId);
  const [slashQ, setSlashQ] = useState(null); // the command name being typed after "/", while the menu is open
  const [slashActive, setSlashActive] = useState(0);
  const [ephemerals, setEphemerals] = useState([]); // replies to commands that only this person sees
  const [running, setRunning] = useState(null);
  const composer = useRef(null);
  const wallpaperLauncher = useRef(null);
  const searchLauncher = useRef(null);
  const [historySearch, setHistorySearch] = useState(false);
  const [threadRoot, setThreadRoot] = useState(null);
  const [decision, setDecision] = useState(null);
  const [threadCounts, setThreadCounts] = useState({});
  const threadDrafts = useRef(new Map());
  const unreadThreads = useThreadUnread({conversationId:c.id,teamId,subscribe,connected});
  const threadUnreadById = useMemo(() => new Map(unreadThreads.rows.map(r=>[r.root_id,r.unread])), [unreadThreads.rows]);
  const unreadHeading = useRef(null);
  const [showUnreadThreads, setShowUnreadThreads] = useState(false);
  const noticeCount = unreadThreads.rows.length;
  const unreadLabel = `${noticeCount}${unreadThreads.next ? '+' : ''} ${noticeCount === 1 && !unreadThreads.next ? 'thread has' : 'threads have'} unread replies`;

  const reportThreadCount = useCallback(count => {
    if (threadRoot != null && Number.isInteger(count)) setThreadCounts(current => ({...current, [threadRoot]:count}));
  }, [threadRoot]);

  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [wallpaper, saveWallpaper] = useChatWallpaper(me.id, team?.uid || teamId, c.id);
  const closeWallpaper = useCallback(() => {
    setWallpaperOpen(false);
    wallpaperLauncher.current?.focus({ preventScroll: true });
  }, []);
  const lastTyped = useRef(0);
  const reads = conversations[c.id]?.reads || c.reads || {};
  const [msgs, setMsgs] = useState([]);
  const [historyStatus, setHistoryStatus] = useState('loading');
  const historyRequest = useRef(false);
  const olderRequest = useRef(false);
  const scrollNavigation = useRef(0);
  const [more, setMore] = useState(true);
  const [pending, setPending] = useState([]); // { key, body, file, progress, error, queued }
  const [replying, setReplying] = useState(() => draft()?.reply || null);
  const [sendEffect, setSendEffect] = useState(null); // confetti, fireworks… for the next message
  const [effectMenu, setEffectMenu] = useState(false);
  // Messages written offline: shown as waiting, sent when the connection is back
  useEffect(() => {
    outboxItems(teamId).then((l) => setPending((p) => [...p, ...l.filter((x) => x.kind === 'message' && x.ref === c.id && !p.some((y) => y.key === x.key)).map((x) => ({ key: x.key, body: x.body.body, reply_to_id: x.body.reply_to_id, queued: true }))])).catch(() => {});
    return onOutbox((ev) => {
      if (ev.item?.kind !== 'message' || ev.item.team !== teamId || ev.item.ref !== c.id) return;
      if (ev.type === 'sent') { setPending((p) => p.filter((x) => x.key !== ev.item.key)); if (ev.result?.id) setMsgs((list) => mergeMessages([ev.result], list)); }
      if (ev.type === 'failed') setPending((p) => p.map((x) => (x.key === ev.item.key ? { ...x, queued: false, error: ev.error } : x)));
    });
  }, [c.id, teamId]);
  const [text, setText] = useState(() => draft()?.text || '');
  const [editing, setEditing] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [drag, setDrag] = useState(false);
  const scroller = useRef(null);
  const atBottom = useRef(true);
  const entryUnread = useRef(Number(c.unread) > 0 ? Number(c.last_read_id) || 0 : null);
  const firstPositioned = useRef(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [highlighted, setHighlighted] = useState(null);
  const [returnPoint, setReturnPoint] = useState(null);
  const [quoteSource, setQuoteSource] = useState(null);
  const quoteClose = useRef(null);
  const voiceAppend = useRef(null);
  const fileInput = useRef(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      // Keep the latest bubble in view when the keyboard appears, without moving someone reading history.
      if (atBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const updateText = next => {
    setText(next);
    if (!editing) saveDraft(next, replying);
  };
  voiceAppend.current = t => updateText(addSpoken(text, t).slice(0, MAX_MESSAGE_LENGTH));
  const changeReply = next => {
    const value = editing ? draft()?.text || '' : text;
    if (editing) { setEditing(null); setText(value); setMention(null); }
    setReplying(next);
    saveDraft(value, next);
  };
  const endEdit = () => {
    setEditError(''); setEditing(null); setMention(null);
    setText(draft()?.text || '');
    setReplying(draft()?.reply || null);
  };
  const title = chatTitle(c, users, me);
  const members = c.member_ids.map((u) => users[u]).filter(Boolean);
  const canCall = callsOn !== false && c.member_ids.length >= 2 && c.member_ids.length <= MAX_CALL;
  const commandPreview = useCommandPreview(c.id, editing ? '' : text, slash.commands);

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
      // Someone else's message with an effect (picked, or asked for by its words) plays here too
      if (payload.user_id !== me.id && payload.kind === 'text') { const fx = payload.data?.effect || effectFor(payload.body); if (fx) playEffect(fx); }
      if (document.hasFocus()) markChatRead(c.id, payload.id);
    }
    if (type === 'message:updated') setMsgs((m) => m?.map((x) => (x.id === payload.id ? payload : x.reply_to_id === payload.id ? { ...x, reply: { id: payload.id, user_id: payload.user_id, kind: payload.kind, body: payload.body } } : x)));
    if (type === 'message:deleted') setMsgs((m) => m?.filter((x) => x.id !== payload.id).map((x) => x.reply_to_id === payload.id ? { ...x, reply: null } : x));
    if (type === 'thread:changed') setThreadCounts(current => ({...current, [payload.root_id]:payload.count}));
    if (type === 'command:ephemeral') setEphemerals((l) => [...l.slice(-4), { id: `${Date.now()}-${Math.random()}`, ...payload }]);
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
    updateText(next);
    setMention(null);
    requestAnimationFrame(() => el?.focus());
  };
  useLayoutEffect(() => {
    const el = composer.current;
    if (!el) return;
    el.style.height = '';
    if (text) el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);
  const onType = (e) => {
    const v = e.target.value;
    updateText(v);
    const caret = e.target.selectionStart;
    const m = v.slice(0, caret).match(/(?:^|\s)@([\p{L}\w]*)$/u);
    setMention(m ? { q: m[1], start: caret - m[1].length - 1 } : null);
    const q = editing ? null : slashQuery(v, caret);
    if (q !== slashQ) setSlashActive(0);
    setSlashQ(q);
    if (v && Date.now() - lastTyped.current > 2500) { lastTyped.current = Date.now(); sendRealtime({ type: 'chat:typing', conversation_id: c.id }); }
  };
  const keyboard = useScriptTyping({ ref: composer, value: text, onChange: onType });
  const react = (m, emoji) => api(`/messages/${m.id}/reactions`, { method: 'POST', body: { emoji } }).then((out) => setMsgs((l) => l.map((x) => (x.id === out.id ? out : x)))).catch((e) => toast(e.message, 'error'));
  // Read the message once: a clean title, when, who and how urgent. Nothing is saved until the person confirms.
  const convertMessage = (kind, message) => {
    // Dates are read as of when the message was sent: "by Friday" in last week's message means that Friday.
    const smart = readMessage(message, { users: userList, me, members: c.member_ids, direct: c.kind === 'direct', group: c.kind === 'group',
      mode: kind === 'task' ? 'task' : 'event', referenceDate: teamReferenceDate(team.timezone, new Date(message.created_at || Date.now())) });
    const source = { ...messageSource(message, users[message.user_id]?.name || 'a teammate', c.kind !== 'team'), smart };
    if (kind === 'task') onQuickAdd({ source, teamId });
    else onEvent(smart.title, source);
  };
  useEffect(() => {
    const f = () => msgs?.length && markChatRead(c.id, msgs.at(-1).id);
    window.addEventListener('focus', f);
    return () => window.removeEventListener('focus', f);
  }, [msgs, c.id, markChatRead]);

  const unreadMessage = entryUnread.current == null ? null
    : msgs.find(m => m.id > entryUnread.current && m.user_id !== me.id)?.id ?? null;
  const nearLatest = el => el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  const rowFor = id => scroller.current?.querySelector(`[data-chat-message="${id}"]`);
  const quote = quoteSource == null ? null : msgs.find(m => m.id === quoteSource)?.reply;
  useLayoutEffect(() => { if (quoteSource != null) quoteClose.current?.focus({ preventScroll:true }); }, [quoteSource]);
  const closeQuote = () => {
    const source = quoteSource;
    setQuoteSource(null);
    requestAnimationFrame(() => {
      const target = rowFor(source)?.querySelector('.reply-jump') || scroller.current;
      target?.focus({ preventScroll:true });
    });
  };
  const jumpLatest = () => {
    const el = scroller.current;
    if (!el) return;
    scrollNavigation.current++;
    atBottom.current = true;
    el.scrollTop = el.scrollHeight;
    setAwayFromLatest(false);
    setHighlighted(null);
    setReturnPoint(null);
    el.focus({ preventScroll:true });
  };
  const openOriginal = (id, sourceId) => {
    const el = scroller.current, row = rowFor(id), source = rowFor(sourceId);
    if (!el) return;
    if (!row) { setQuoteSource(sourceId); return; }
    scrollNavigation.current++;
    setReturnPoint({ sourceId, scroll:el.scrollTop, top:source ? source.getBoundingClientRect().top - el.getBoundingClientRect().top : null });
    atBottom.current = false;
    el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
    const latest = nearLatest(el);
    atBottom.current = latest;
    setAwayFromLatest(!latest);
    setHighlighted(id);
    row.focus({ preventScroll:true });
  };
  const backToReply = () => {
    const el = scroller.current, source = rowFor(returnPoint?.sourceId);
    if (!el || !returnPoint) return;
    scrollNavigation.current++;
    el.scrollTop = source && returnPoint.top != null
      ? el.scrollTop + source.getBoundingClientRect().top - el.getBoundingClientRect().top - returnPoint.top
      : returnPoint.scroll;
    atBottom.current = nearLatest(el);
    setAwayFromLatest(!atBottom.current);
    setHighlighted(null);
    setReturnPoint(null);
    (source?.querySelector('.reply-jump') || source || el).focus({ preventScroll:true });
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (!firstPositioned.current && (historyStatus === 'ready' || historyStatus === 'cached')) {
      firstPositioned.current = true;
      const marker = unreadMessage && el.querySelector('[data-chat-unread]');
      if (marker) {
        el.scrollTop += marker.getBoundingClientRect().top - el.getBoundingClientRect().top - 10;
        atBottom.current = nearLatest(el);
        setAwayFromLatest(!atBottom.current);
        return;
      }
    }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs, pending, historyStatus, unreadMessage]);
  const onScroll = async (e) => {
    const el = e.currentTarget;
    atBottom.current = nearLatest(el);
    setAwayFromLatest(!atBottom.current);
    if (el.scrollTop < 60 && more && historyStatus === 'ready' && msgs.length && !olderRequest.current) {
      const h = el.scrollHeight, before = el.scrollTop, navigation = scrollNavigation.current;
      olderRequest.current = true;
      try {
        await load(msgs[0].id);
        requestAnimationFrame(() => {
          if (navigation === scrollNavigation.current) el.scrollTop = before + el.scrollHeight - h;
        });
      } catch { toast('Could not load older messages. Scroll up to retry.', 'error'); }
      finally { olderRequest.current = false; }
    }
  };

  // Sending: shown at once, retried safely (the server ignores duplicates of the same key)
  const sendText = async (body, key = newKey(), replyToId = null, effect = null) => {
    setPending((p) => [...p.filter((x) => x.key !== key), { key, body, reply_to_id: replyToId, effect }]);
    atBottom.current = true;
    setAwayFromLatest(false);
    try {
      const m = await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { body, client_key: key, reply_to_id: replyToId, ...(effect ? { effect } : {}) } });
      if (!Number.isSafeInteger(m?.id) || m.conversation_id !== c.id) throw new Error('Could not confirm delivery');
      const fx = m.data?.effect || effectFor(body);
      if (fx) playEffect(fx);
      haptic();
      setMsgs((list) => mergeMessages([m], list));
      setPending((p) => p.filter((x) => x.key !== key));
      setFlag(me.id, 'sentMessage');
    } catch (e) {
      if (isNetworkError(e)) {
        try {
          await queue({ key, team: teamId, method: 'POST', path: `/conversations/${c.id}/messages`, body: { body, client_key: key, reply_to_id: replyToId, ...(effect ? { effect } : {}) }, kind: 'message', ref: c.id, label: 'message' });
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
      setAwayFromLatest(false);
      try {
        const m = await uploadFile(`/conversations/${c.id}/files`, file, (progress) => setPending((p) => p.map((x) => (x.key === key ? { ...x, progress } : x))));
        if (!Number.isSafeInteger(m?.id) || m.conversation_id !== c.id) throw new Error('Could not confirm delivery');
        setMsgs((list) => mergeMessages([m], list));
        setPending((p) => p.filter((x) => x.key !== key));
      } catch (e) { setPending((p) => p.map((x) => (x.key === key ? { ...x, error: e.message } : x))); }
    }
  };
  // ---- slash commands -------------------------------------------------------------------------
  const fillComposer = (value) => {
    updateText(value);
    setSlashQ(slashQuery(value));
    requestAnimationFrame(() => { const el = composer.current; if (el) { el.focus(); el.setSelectionRange(value.length, value.length); } });
  };
  const pickCommand = (cmd) => fillComposer(`/${cmd.name} `);
  const applyCommandResult = (out, original) => {
    if (out?.message) { atBottom.current = true; setMsgs((list) => mergeMessages([out.message], list)); }
    if (out?.ephemeral && !out.done && !out.planned) setEphemerals((l) => [...l.slice(-4), { id: newKey(), original, ...out.ephemeral }]);
    if (out?.effect) playEffect(out.effect);
  };
  const runSlash = async (body, { fromThread = false } = {}) => {
    const cmd = splitCommand(body);
    const known = slash.commands.find((x) => x.name === cmd.name || (x.aliases || []).includes(cmd.name));
    if (known?.client) {
      if (!canCall) toast('Calls need two to eight people in the chat, with calls turned on.', 'error');
      else startCall({ conversation_id: c.id, video: known.name === 'video' });
      return { ok: canCall, command: known.name, client: true };
    }
    setRunning(`/${known?.name || cmd.name}`);
    atBottom.current = true;
    try {
      const out = await api(`/conversations/${c.id}/commands`, { method: 'POST', body: { text: body, client_key: newKey() } });
      applyCommandResult(out, body);
      if (!out.ok && !fromThread) fillComposer(body); // keep their words so they can fix them
      haptic();
      return out;
    } catch (e) {
      if (fromThread) throw e;
      fillComposer(body);
      toast(isNetworkError(e) ? 'Commands need a connection. Your text is still in the box.' : e.message, 'error');
      return null;
    } finally {
      setRunning(null);
      slash.reload();
    }
  };
  const pressCard = async (m, a, value) => {
    try {
      const out = await api(`/messages/${m.id}/actions`, { method: 'POST', body: { action_id: a.id, value } });
      applyCommandResult(out);
      return out;
    } catch (e) { toast(isNetworkError(e) ? 'You’re offline. Try the button again when you’re back.' : e.message, 'error'); return null; }
  };
  const pressEphemeral = async (note, a, value) => {
    try {
      const out = await api('/commands/actions', { method: 'POST', body: { token: note.card?.token, action_id: a.id, value, card: note.card } });
      applyCommandResult(out);
      return out;
    } catch (e) { toast(e.message, 'error'); return null; }
  };
  const dismissEphemeral = (id) => setEphemerals((l) => l.filter((x) => x.id !== id));

  const submit = async () => {
    const body = keyboard.finish(text).trim();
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
      endEdit();
      return;
    } else if (escapedText(body) == null && splitCommand(body)) {
      runSlash(body);
      saveDraft('', null);
      setSlashQ(null);
    } else {
      sendText(escapedText(body) ?? body, newKey(), replying?.id, sendEffect);
      setSendEffect(null);
      setEffectMenu(false);
      saveDraft('', null);
    }
    setAwayFromLatest(false);
    setReplying(null);
    setText('');
    setMention(null);
    if (composer.current) composer.current.style.height = '';
  };
  const remove = async (m) => {
    if (!(await confirmDelete({ title: 'Delete this message?', what: m.kind === 'file' ? m.body : m.body.slice(0, 140), removes: [m.kind === 'file' ? 'The message and its file, for everyone' : 'The message, for everyone in this chat', 'Any replies in its thread'], backupNote: false }))) return;
    api(`/messages/${m.id}`, { method: 'DELETE' }).then(() => setMsgs((l) => l.filter((x) => x.id !== m.id).map((x) => x.reply_to_id === m.id ? { ...x, reply: null } : x))).catch((e) => toast(e.message, 'error'));
  };

  const messageIds = useMemo(() => new Set(msgs.map(m => m.id)), [msgs]);
  // Recent requests to me with a deadline that isn't on my list yet get a one-tap "Add as task".
  const asks = useMemo(() => {
    const out = new Map();
    const today = new Date().toISOString().slice(0, 10);
    const recent = Date.now() - 14 * 864e5;
    for (const m of msgs.slice(-60)) {
      if (!m.created_at || Date.parse(m.created_at) < recent) continue;
      const read = requestForMe(m, { users: userList, me, members: c.member_ids, direct: c.kind === 'direct', referenceDate: teamReferenceDate(team.timezone, new Date(m.created_at)) });
      if (!read || read.due_date < today || similarTasks(read.title, taskList, { limit: 1 }).length) continue;
      const day = new Date(`${read.due_date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      const time = read.due_time ? ' ' + new Date(`2000-01-01T${read.due_time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
      out.set(m.id, { title: read.title, when: day + time });
    }
    return out;
  }, [msgs, userList, me, c.member_ids, c.kind, team.timezone, taskList]);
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
    <section aria-label={`Conversation with ${title}`} className={`chat-thread ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) sendFiles([...e.dataTransfer.files]); }}>
      <header className="ct-head">
        <button className="icon-btn ct-back" onClick={() => setRoute({ view: 'messages' })} aria-label="Back to chats"><Icon name="chevron" size={16} style={{ transform: 'rotate(180deg)' }} /></button>
        <ChatAvatar c={c} size={36} />
        <div className="ct-title"><h2 title={title}>{title}</h2><small>{c.kind === 'direct' ? 'Direct message' : `${c.kind === 'team' ? 'Team chat' : 'Group chat'} · ${members.length} ${members.length === 1 ? 'person' : 'people'}`}</small></div>
        {c.kind !== 'direct' && <AvatarStack ids={c.member_ids} size={24} max={5} />}
        {canCall && <button className="btn sm" onClick={() => startCall({ conversation_id: c.id, video: false })} title="Voice call" aria-label="Voice call"><Icon name="phone" size={17} /> <span className="ct-call-label">Call</span></button>}
        {canCall && <button className="btn sm" onClick={() => startCall({ conversation_id: c.id, video: true })} title="Video call" aria-label="Video call"><Icon name="video" size={17} /></button>}
        <button type="button" ref={searchLauncher} className="icon-btn ct-search-launch" title="Search this chat" aria-label="Search this chat"
          aria-haspopup="dialog" aria-expanded={historySearch} onClick={() => setHistorySearch(true)}><Icon name="search" size={18} /></button>
        <button type="button" ref={wallpaperLauncher} className="icon-btn wp-launch" title="Chat wallpaper" aria-label="Chat wallpaper"
          aria-haspopup="dialog" aria-expanded={wallpaperOpen} onClick={() => setWallpaperOpen(true)}><Icon name="image" size={18} /></button>
      </header>
      {noticeCount > 0 && <section className="thread-inbox" aria-label="Unread thread replies">
        <button ref={unreadHeading} className="thread-inbox-toggle" type="button" aria-label={unreadLabel} aria-expanded={showUnreadThreads} onClick={() => setShowUnreadThreads(v=>!v)}>
          <Icon name="chat" size={16} /> <span role="status">{unreadLabel}</span>
          <Icon name="chevron" size={14} />
        </button>
        {showUnreadThreads && <div className="thread-inbox-list">
          <ul>{unreadThreads.rows.map(row => <li key={row.root_id}>
            <button type="button" onClick={() => {setShowUnreadThreads(false);setThreadRoot(row.root_id);}}>
              <strong>{renderMentions(row.preview,users).map(p=>typeof p === 'string' ? p : '@'+p.mention).join('') || 'Earlier message'}</strong>
              <span>{row.unread} unread</span>
            </button>
          </li>)}</ul>
          {unreadThreads.moreError && <p role="status">Could not load more unread replies.</p>}
          {unreadThreads.next && <button type="button" className="btn sm" disabled={unreadThreads.loading}
            onClick={() => unreadThreads.refresh(unreadThreads.next)}>Show more unread threads</button>}
        </div>}
      </section>}
      <div className="wp-thread-canvas wp-canvas" data-wallpaper={wallpaper}>
      <div className="ct-body" tabIndex={-1} ref={scroller} onScroll={onScroll}>
        {historyStatus === 'loading' && !msgs.length && <div className="skeleton-list">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div>}
        {(historyStatus === 'error' || historyStatus === 'cached') && <div className="chat-status" role="status">
          <span>{historyStatus === 'cached' ? 'Showing messages saved on this device' : 'Could not load messages'}</span>
          <button className="btn sm" onClick={refreshHistory}>Retry loading messages</button>
        </div>}
        {historyStatus === 'ready' && !msgs.length && !pending.length && <div className="ct-start"><ChatAvatar c={c} size={56} /><b>{title}</b><span className="hint">{c.kind === 'team' ? 'Everyone in the team is here. Say hello!' : 'This is the start of your conversation.'}</span></div>}
        {rows.map((r) => (r.sep ? <div key={r.key} className="ct-day"><span>{r.sep}</span></div> : (
          <Fragment key={r.key}>
            {r.m.id === unreadMessage && <div className="ct-unread-mark" data-chat-unread><span>Unread when you opened this chat</span></div>}
            <MessageRow m={r.m} grouped={r.grouped && r.m.id !== unreadMessage} users={users} me={me}
              highlighted={r.m.id === highlighted} originalInView={r.m.reply && messageIds.has(r.m.reply.id)}
              onJumpReply={r.m.reply ? () => openOriginal(r.m.reply.id, r.m.id) : null}
              suggestion={asks.get(r.m.id)}
              onReact={(e) => react(r.m, e)} onTask={() => convertMessage('task', r.m)} onEvent={() => convertMessage('event', r.m)} onDecision={() => setDecision({messageId:r.m.id})}
              threadCount={threadCounts[r.m.id] ?? r.m.thread_count ?? 0} threadUnread={threadUnreadById.get(r.m.id) || 0}
              onOpenThread={() => setThreadRoot(r.m.id)}
              onReply={() => { if (savingEdit) return; setEditError(''); changeReply(r.m); composer.current?.focus(); }}
              seen={r.m.id === lastMineId ? seenText : null}
              onCard={(a, value) => pressCard(r.m, a, value)} onFill={fillComposer}
              onEdit={() => { if (savingEdit) return; setEditError(''); setMention(null); setReplying(null); setEditing(r.m.id); setText(r.m.body); }} onDelete={() => remove(r.m)} canDelete={r.m.user_id === me.id || isAdmin} />
          </Fragment>
        )))}
        {running && <div className="slash-running" role="status"><span className="dots"><i /><i /><i /></span> Running {running}…</div>}
        {ephemerals.map((n) => <EphemeralNote key={n.id} note={n} onDismiss={() => dismissEphemeral(n.id)} onFill={fillComposer}
          onPress={(a, value) => pressEphemeral(n, a, value)}
          onSendText={() => { dismissEphemeral(n.id); if (n.original) { sendText(n.original); updateText(''); } }} />)}
        {pending.map((p) => (
          <div key={p.key} className="msg mine pending">
            <div className="bubble">
              {p.reply_to_id && <span className="msg-reply-preview">↳ Replying to message #{p.reply_to_id}</span>}
              {p.file ? <span className="file-chip"><Icon name="file" size={14} /> {p.file.name} · {p.error ? '' : `${Math.round((p.progress || 0) * 100)}%`}</span> : p.body}
              {!p.file && !p.queued && !p.error && <span className="msg-queued" role="status">Sending…</span>}
              {p.queued && <span className="msg-queued">⏳ Will send when you're back online</span>}
              {p.error && <span className="msg-err">{p.error} {p.body && <button onClick={() => sendText(p.body, p.key, p.reply_to_id, p.effect)}>Retry</button>} <button onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))}>Dismiss</button></span>}
            </div>
          </div>
        ))}
        {typingNames.length > 0 && <div className="typing"><span className="dots"><i /><i /><i /></span> {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…</div>}
      </div>
      {(returnPoint || awayFromLatest) && <div className="ct-jump-controls">
        {returnPoint && <button className="ct-jump-latest" type="button" onClick={backToReply}>Back to reply</button>}
        {awayFromLatest && <button className="ct-jump-latest ct-jump-to-end" type="button" onClick={jumpLatest}>Jump to latest <Icon name="chevron" size={14} /></button>}
      </div>}
      </div>
      <footer className="ct-compose">
        {slashQ != null && !editing && <SlashMenu commands={slash.commands} recent={slash.recent} query={slashQ} active={slashActive} onHover={setSlashActive} onPick={pickCommand} />}
        {slashQ == null && !editing && <CommandPreview preview={commandPreview} />}
        {mention && matches.length > 0 && (
          <div className="mention-pop">
            {matches.map((u, i) => <button key={u.id} className={i === 0 ? 'hl' : ''} onPointerDown={(e) => e.preventDefault()} onClick={() => pickMention(u)}><Avatar user={u} size={20} /> {u.name}</button>)}
          </div>
        )}
        {editing && <div className="ct-editing">{savingEdit ? 'Saving edit…' : 'Editing message'} <button className="btn ghost sm" disabled={savingEdit} onClick={endEdit}>Cancel</button></div>}
        {editError && <div className="ct-editing" role="alert">{editError}</div>}
        {replying && !editing && <div className="ct-replying"><span>Replying to <b>{users[replying.user_id]?.name || 'Former member'}</b>: {replying.kind === 'file' ? `📎 ${replying.body}` : replying.body}</span><button className="btn ghost sm" onClick={() => changeReply(null)} aria-label="Cancel reply">Cancel</button></div>}
        {keyboard.bar}
        <div className="ct-compose-controls">
          <button type="button" className="icon-btn ct-input-tool" title="Attach files" aria-label="Attach files" onClick={() => fileInput.current?.click()}><AttachGlyph /></button>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = ''; }} />
          {!text && !editing && <button type="button" className="icon-btn ct-input-tool slash-btn" title="Slash commands" aria-label="Slash commands"
            onClick={() => { updateText('/'); setSlashQ(''); setSlashActive(0); composer.current?.focus(); }}>/</button>}
          {keyboard.switchButton}
          <textarea ref={composer} rows={1} enterKeyHint="enter" aria-label={`Message ${title}`} readOnly={savingEdit} maxLength={MAX_MESSAGE_LENGTH} placeholder="Write a message…" value={text}
            {...keyboard.inputProps}
            onChange={keyboard.onChange}
            onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); sendFiles(files); } }}
            onKeyDown={keyboard.onKeyDown((e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              const phone = window.matchMedia('(max-width: 820px) and (pointer: coarse)').matches;
              const slashList = slashQ != null && !editing ? menuItems(slash.commands, slashQ, slash.recent) : [];
              if (slashList.length) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setSlashActive((i) => (i + 1) % slashList.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setSlashActive((i) => (i - 1 + slashList.length) % slashList.length); return; }
                if (e.key === 'Escape') { e.preventDefault(); setSlashQ(null); return; }
                if (e.key === 'Tab' || (!phone && e.key === 'Enter' && !e.shiftKey)) {
                  const pick = slashList[slashActive] || slashList[0];
                  e.preventDefault();
                  // The whole name of a command that needs nothing more (like /mytasks) runs on Enter
                  if (e.key === 'Enter' && text.trim().toLowerCase() === `/${pick.name}` && !/\s/.test(pick.usage.trim())) { setSlashQ(null); submit(); return; }
                  pickCommand(pick);
                  return;
                }
              }
              if (mention && matches.length && (e.key === 'Tab' || (!phone && e.key === 'Enter' && !e.shiftKey))) {
                e.preventDefault(); pickMention(matches[0]); return;
              }
              if (e.key === 'Escape' && mention) { setMention(null); return; }
              if (e.key === 'Enter' && !e.shiftKey && (!phone || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
              if (e.key === 'Escape' && editing && !savingEdit) endEdit();
              else if (e.key === 'Escape' && replying) changeReply(null);
            })} />
          <VoiceButton className="ct-input-tool" label="Say your message" onText={(t) => voiceAppend.current?.(t)} />
          {!editing && <div className="fx-wrap">
            <button type="button" className={`icon-btn ct-input-tool fx-btn ${sendEffect ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={effectMenu}
              title={sendEffect ? `Sending with ${EFFECTS.find((e) => e.id === sendEffect)?.label}` : 'Send with an effect'} aria-label="Send with an effect"
              onClick={() => setEffectMenu((o) => !o)}>{sendEffect ? EFFECTS.find((e) => e.id === sendEffect)?.icon : '✨'}</button>
            {effectMenu && <div className="fx-menu" role="menu" aria-label="Message effects">
              {EFFECTS.map((e) => <button key={e.id} type="button" role="menuitemradio" aria-checked={sendEffect === e.id}
                className={sendEffect === e.id ? 'on' : ''}
                onClick={() => { setSendEffect(sendEffect === e.id ? null : e.id); setEffectMenu(false); playEffect(e.id); composer.current?.focus(); }}>
                <span aria-hidden="true">{e.icon}</span>{e.label}</button>)}
              {sendEffect && <button type="button" className="fx-none" onClick={() => { setSendEffect(null); setEffectMenu(false); }}>No effect</button>}
            </div>}
          </div>}
          <button className={`btn primary send-btn ${sendEffect ? 'with-fx' : ''}`} disabled={savingEdit || !text.trim() || text.trim().length > MAX_MESSAGE_LENGTH} onClick={submit} title={sendEffect ? `Send with ${EFFECTS.find((e) => e.id === sendEffect)?.label}` : 'Send message'} aria-label="Send"><Icon name="send" size={16} /></button>
        </div>
      </footer>
      {threadRoot != null && <ChatThreadPanel key={threadRoot} rootId={threadRoot} conversationId={c.id} teamId={teamId}
        me={me} isAdmin={isAdmin} users={users} subscribe={subscribe} connected={connected} setCount={reportThreadCount} unread={threadUnreadById.get(threadRoot) || 0} onRead={unreadThreads.refresh}
        onConvert={(kind, message) => { setThreadRoot(null); convertMessage(kind, message); }}
        onDecision={replyId=>setDecision({messageId:threadRoot,replyId})}
        onCommand={(body) => runSlash(body, { fromThread: true })}
        draft={threadDrafts.current.get(threadRoot)} saveDraft={draft => {
          if (draft.text) threadDrafts.current.set(threadRoot, draft);
          else threadDrafts.current.delete(threadRoot);
        }} onClose={() => {
          const id = threadRoot;
          setThreadRoot(null);
          requestAnimationFrame(() => {
            const row = rowFor(id);
            (row?.querySelector('.thread-count') || row || unreadHeading.current || searchLauncher.current || scroller.current)?.focus({preventScroll:true});
          });
        }} />}
      {decision && <SaveDecision {...decision} teamId={teamId} onClose={()=>setDecision(null)} />}
      {historySearch && <ChatHistorySearch conversationId={c.id} teamId={teamId} title={title} users={users} memberIds={c.member_ids}
        isLoaded={id => messageIds.has(id)} onClose={() => {
          setHistorySearch(false);
          requestAnimationFrame(() => searchLauncher.current?.focus({ preventScroll:true }));
        }} onJump={id => {
          setHistorySearch(false);
          requestAnimationFrame(() => {
            const el = scroller.current, row = rowFor(id);
            if (!el || !row) { searchLauncher.current?.focus({ preventScroll:true }); return; }
            scrollNavigation.current++;
            el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
            atBottom.current = nearLatest(el);
            setAwayFromLatest(!atBottom.current);
            setHighlighted(id);
            setReturnPoint(null);
            row.focus({ preventScroll:true });
          });
        }} />}
      {quoteSource != null && <Modal title="Earlier message" onClose={closeQuote} closeRef={quoteClose} trapFocus className="ct-quote-modal"
        footer={<button className="btn primary" type="button" onClick={closeQuote}>Back to conversation</button>}>
        {quote ? <section className="ct-quote-detail" aria-label="Original message">
          <div className="ct-quote-sender"><Avatar user={users[quote.user_id]} size={30} /><strong>{users[quote.user_id]?.name || 'Former member'}</strong></div>
          <div className="ct-quote-body">{quote.kind === 'file' ? <>Attachment: {quote.body}</>
            : renderMentions(quote.body, users).map((part,i) => typeof part === 'string' ? <Linkify key={i} text={part} /> : <span key={i}>@{part.mention}</span>)}</div>
        </section> : <p className="hint">The original message is no longer available.</p>}
      </Modal>}
      {wallpaperOpen && <ChatWallpaperPicker value={wallpaper} onClose={closeWallpaper} onApply={value => {
        if (!saveWallpaper(value)) toast('Wallpaper changed for now. This browser could not save it.', 'error');
        closeWallpaper();
      }} />}
      {drag && <div className="drop-hint"><AttachGlyph /> Drop files to send them to {title}</div>}
    </section>
  );
}

function MessageRow({ onCard, onFill, suggestion, highlighted, originalInView, onJumpReply, m, grouped, users, me, onEdit, onDelete, canDelete, onReact, onTask, onEvent, onDecision, onReply, threadCount, threadUnread, onOpenThread, seen }) {
  const [picking, setPicking] = useState(false);
  const [phoneActions, setPhoneActions] = useState(false);
  const collapse = (callback) => {
    setPhoneActions(false);
    setPicking(false);
    callback?.();
  };
  const mine = m.user_id === me.id;
  const u = users[m.user_id];
  const card = m.data?.card || null;
  const cardBody = card && card.kind === 'app' && m.body && m.body !== card.title && m.body !== card.text && m.body !== 'Shared a card';
  if (m.kind === 'call') {
    const d = m.data || {};
    return (
      <div data-chat-message={m.id} tabIndex={-1} className={`msg-call ${d.missed ? 'missed' : ''}`}>
        <Icon name={d.video ? 'video' : 'phone'} size={14} />
        {d.missed ? `Missed ${d.video ? 'video ' : ''}call from ${users[m.user_id]?.name?.split(' ')[0] || 'someone'}` : `${d.video ? 'Video' : 'Voice'} call · ${Math.floor((d.duration_s || 0) / 60)}m ${(d.duration_s || 0) % 60}s`}
        <small>{clock(m.created_at)}</small>
      </div>
    );
  }
  return (
    <div data-chat-message={m.id} tabIndex={-1} className={`msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''} ${highlighted ? 'chat-jump-target' : ''}`}>
      {!mine && <span className="msg-av">{!grouped && <Avatar user={u} size={30} />}</span>}
      <div className="msg-main">
        {!grouped && <div className="msg-meta">{!mine && <b>{u?.name || 'Former member'}</b>}{m.data?.app?.name && <span className="msg-app" title="Posted by a connected app" data-no-tr><ConnectorLogo name={m.data.app.name} size={15} className="is-mini" />via {m.data.app.name}</span>}{m.data?.command?.by === 'agram' && <span className="msg-cmd" title="Posted with a slash command" data-no-tr>/{m.data.command.name}</span>}<small>{clock(m.created_at)}{m.edited_at ? ' · edited' : ''}</small></div>}
        <div className={`bubble ${card ? 'has-card' : ''}`}>
          {(m.reply_to_id || m.reply) && (() => {
            const quote = m.reply ? `${users[m.reply.user_id]?.name || 'Former member'}: ${m.reply.kind === 'file' ? '📎 ' : ''}${m.reply.body}` : 'Original message deleted';
            return onJumpReply ? <button className="msg-reply-preview reply-jump" type="button" onClick={onJumpReply} aria-label={originalInView ? 'Jump to original message' : 'Preview earlier message'}>↳ {quote}</button>
              : <span className="msg-reply-preview">↳ {quote}</span>;
          })()}
          {m.kind === 'file' && m.file ? <FileView file={m.file} /> : m.kind === 'file' ? <span className="hint">File removed</span>
            : card ? (cardBody ? <span className="cc-lead">{m.body}</span> : null)
            : <span className={m.data?.emote ? 'msg-emote' : undefined}>{renderMentions(m.body, users).map((p, i) => (typeof p === 'string' ? <Linkify key={i} text={p} /> : <span key={i} className="mention">@{p.mention}</span>))}</span>}
          {card && <CommandCard card={card} onPress={onCard} onFill={onFill} />}
        </div>
        {Object.keys(m.reactions || {}).length > 0 && (
          <div className="reactions">
            {Object.entries(m.reactions).map(([e, who]) => (
              <button key={e} className={who.includes(me.id) ? 'mine' : ''} onClick={() => onReact(e)} title={who.map((u) => users[u]?.name || 'Someone').join(', ')}>{e} {who.length}</button>
            ))}
          </div>
        )}
        {(threadCount > 0 || threadUnread > 0) && <button className={`thread-count ${threadUnread ? 'has-unread' : ''}`} type="button" onClick={onOpenThread} aria-haspopup="dialog">
          <Icon name="chat" size={14} /> {threadCount} {threadCount === 1 ? 'thread reply' : 'thread replies'}{threadUnread > 0 && <span className="thread-unread-pill">{threadUnread} unread</span>}
        </button>}
        {m.data?.effect && EFFECTS.some((e) => e.id === m.data.effect) && <button type="button" className="fx-replay" onClick={() => playEffect(m.data.effect)} title="Play the effect again">
          {EFFECTS.find((e) => e.id === m.data.effect).icon} Replay</button>}
        {seen && <span className="seen">{seen}</span>}
        {suggestion && <button type="button" className="msg-suggest" onClick={onTask} title={`Add “${suggestion.title}” as your task`}>
          <Icon name="checklist" size={13} /> Add as task <span>· {suggestion.when}</span></button>}
      </div>
      <button className="phone-msg-more icon-btn" aria-label="Message actions" aria-expanded={phoneActions}
        onClick={() => { setPhoneActions(v => !v); setPicking(false); }}><Icon name="more" size={19} /></button>
      <span className={`msg-actions ${phoneActions ? 'phone-actions-open' : ''}`}>
        <button title="Reply" aria-label="Reply to message" onClick={() => collapse(onReply)}>↩</button>
        {['text','file'].includes(m.kind) && <button title="Reply in thread" aria-label="Reply in thread" aria-haspopup="dialog" onClick={() => collapse(onOpenThread)}><Icon name="chat" size={14} /></button>}

        <span className="react-wrap">
          <button title="React" onClick={() => setPicking(!picking)}>😊</button>
          {picking && <span className="react-pick" onMouseLeave={() => { if (!phoneActions) setPicking(false); }}>{EMOJI.map((e) => <button key={e} onClick={() => collapse(() => onReact(e))}>{e}</button>)}</span>}
        </span>
        {m.kind === 'text' && <button aria-label="Track decision" title="Track decision" onClick={() => collapse(onDecision)}><Icon name="flag" size={14} /></button>}
        {m.kind === 'text' && !card && <button aria-label="Make this a task" title="Make this a task" onClick={() => collapse(onTask)}><Icon name="checklist" size={13} /></button>}
        {m.kind === 'text' && !card && <button aria-label="Make this an event" title="Make this an event" onClick={() => collapse(onEvent)}><Icon name="calendar" size={13} /></button>}
        {mine && m.kind === 'text' && !card && <button title="Edit" onClick={() => collapse(onEdit)}><Icon name="edit" size={13} /></button>}
        {canDelete && <button title="Delete" onClick={() => collapse(onDelete)}><Icon name="trash" size={13} /></button>}
      </span>
    </div>
  );
}

function Linkify({ text }) {
  const parts = text.split(/(https?:\/\/[^\s<]+)/g);
  return parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer noopener">{p}</a> : p));
}

/** One preview entry point for files in a task, file library, or message. */
export function FileView({ file, compact }) {
  const { teamId } = useStore();
  const scope = `${teamId}:${file.id}`;
  const [thumbnail, setThumbnail] = useState(null);
  const [openScope, setOpenScope] = useState(null);
  const src = thumbnail?.scope === scope ? thumbnail.url : null;
  const button = useRef(null);
  const img = /^image\/(png|jpeg|gif|webp)$/.test(file.mime);
  useEffect(() => {
    setOpenScope(null); setThumbnail(null);
    if (!img || compact || file.size > 2 * 1024 * 1024) return;
    const controller = new AbortController();
    let url;
    (async () => {
      const response = await fetchAttachment(file.id, {teamId, signal:controller.signal, inline:true});
      if (!/^image\/(png|jpeg|gif|webp)$/i.test(response.headers.get('content-type') || '')) { await response.body?.cancel(); return; }
      const {blob,limited} = await readPreview(response, 2 * 1024 * 1024);
      if (!controller.signal.aborted && !limited) {
        url = URL.createObjectURL(new Blob([blob], {type:response.headers.get('content-type')}));
        setThumbnail({scope,url});
      }
    })().catch(() => {});
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file.id, file.size, img, compact, teamId, scope]);
  const label = `Preview ${file.name}`;
  return <>
    {src ? <button type="button" ref={button} className="file-img" onClick={()=>setOpenScope(scope)} title={label} aria-label={label}><img src={src} alt="" /></button> :
      <button type="button" ref={button} className="file-chip" onClick={()=>setOpenScope(scope)} title={label} aria-label={label}>
        <span className="fc-ext">{(file.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>
        <span className="fc-name"><b>{file.name}</b><small>{fmtSize(file.size)}</small></span>
        <Icon name="expand" size={14} />
      </button>}
    {openScope === scope && <FilePreview key={scope} file={file} teamId={teamId} onClose={()=>{
      setOpenScope(null);
      requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
    }} />}
  </>;
}
