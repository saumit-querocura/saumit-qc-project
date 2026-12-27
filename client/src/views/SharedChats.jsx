// Shared chats: talk with people from other organisations, or a single guest, in one place.
// The rules are kept on the server (each organisation controls its own people, history and files); this screen keeps
// the everyday part simple: a list, the conversation, and one panel for people and settings. It works the same
// whichever of a person's teams is open, because shared chats belong to the person, not to the team on screen.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getServerUrl, getToken, newKey, uploadFile } from '../api.js';
import { useStore } from '../store.jsx';
import { timeAgo } from '../lib.js';
import { Avatar, Icon, Modal, Picker, useUserOptions } from '../components/ui.jsx';
import { GuideHint, GuideNudge, HowItWorksButton } from '../components/HowItWorks.jsx';
import { useScriptTyping } from '../components/ScriptTyping.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { dayLabel, eventText, filterChats, groupMembers, inviteUrl, linkParts, nameFromInvites, parseEmails, retentionLabel, RETENTION_CHOICES, sameDay, sidesOf, withWhom } from '../shared-chat-lib.js';
import './shared-chats.css';

const REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
const opts = { teamEvents: false };
/** "Bob from Beta is typing…", "Bob and Cara are typing…", "Several people are typing…" (your own organisation isn't named). */
export function typingLine(list, yourOrg) {
  const who = (t) => (t.org && t.org !== yourOrg ? `${t.name} from ${t.org}` : t.name);
  if (list.length === 1) return `${who(list[0])} is typing…`;
  if (list.length === 2) return `${who(list[0])} and ${who(list[1])} are typing…`;
  return 'Several people are typing…';
}
const onShared = (fn) => { const h = (e) => fn(e.detail || {}); window.addEventListener('qc:shared', h); return () => window.removeEventListener('qc:shared', h); };
const draftKey = (id) => `qc.shared.draft.${id}`;
const readDraft = (id) => { try { return sessionStorage.getItem(draftKey(id)) || ''; } catch { return ''; } };
const saveDraft = (id, text) => { try { if (text) sessionStorage.setItem(draftKey(id), text); else sessionStorage.removeItem(draftKey(id)); } catch { /* storage unavailable */ } };

async function fetchSharedFile(chatId, fileId, inline) {
  const res = await fetch(`${getServerUrl()}/api/shared-chats/${chatId}/files/${fileId}${inline ? '?inline=1' : ''}`, { headers: getToken() ? { Authorization: 'Bearer ' + getToken() } : {}, cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not open this file.');
  return URL.createObjectURL(await res.blob());
}
function saveAs(url, name) {
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const copy = async (text, toast) => {
  try { await navigator.clipboard.writeText(text); toast('Link copied', 'success'); } catch { toast('Couldn’t copy. Select the link and copy it.', 'error'); }
};

/** Small round marks for the organisations in a chat: amber for outside, so "who's here" reads at a glance. */
function OrgMarks({ organisations = [], max = 3 }) {
  const list = organisations.filter((o) => o.status !== 'pending');
  const others = list.filter((o) => !o.yours);
  return (
    <span className="sc-marks" aria-hidden="true">
      {others.slice(0, max).map((o) => <i key={o.id} className={o.kind === 'guest' ? 'guest' : ''} title={o.name}>{o.kind === 'guest' ? <Icon name="user" size={11} /> : (o.name || '?').slice(0, 1).toUpperCase()}</i>)}
      {others.length > max && <i className="more">+{others.length - max}</i>}
    </span>
  );
}

export default function SharedChats() {
  const { route, setRoute, toast, isAdmin, team } = useStore();
  const [list, setList] = useState(null);
  const [invites, setInvites] = useState([]);
  const [canStart, setCanStart] = useState([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [side, setSide] = useState('all');
  const tab = route.tab === 'admin' ? 'admin' : 'chats';
  const openId = route.id || null;

  const load = useCallback(() => api('/shared-chats', opts).then((r) => { setList(r.chats); setInvites(r.invites); setCanStart(r.can_start || []); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let t;
    const off = onShared(({ type, payload }) => {
      if (type === 'shared:typing') return;
      clearTimeout(t); t = setTimeout(load, 250);
      if (type === 'shared:removed' && payload?.chat_id === openId) { toast('You’re no longer in that shared chat', 'info'); setRoute({ view: 'shared' }, 'replace'); }
    });
    return () => { clearTimeout(t); off(); };
  }, [load, openId, setRoute, toast]);

  const sides = useMemo(() => sidesOf(list || []), [list]);
  const shown = useMemo(() => filterChats(list || [], { query, side }), [list, query, side]);
  useEffect(() => { if (side !== 'all' && !sides.some((x) => x.key === side)) setSide('all'); }, [sides, side]);
  const adminTab = isAdmin && team?.kind !== 'personal';
  const start = canStart.length ? () => setCreating(true) : null;
  return (
    <div className={`content flush sc ${openId || tab === 'admin' ? 'sc-has-open' : ''}`}>
      <aside className="sc-list" aria-label="Shared chats">
        <div className="sc-list-top">
          <div className="sc-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'chats'} className={tab === 'chats' ? 'on' : ''} onClick={() => setRoute({ view: 'shared' })}>Chats</button>
            {adminTab && <button role="tab" aria-selected={tab === 'admin'} className={tab === 'admin' ? 'on' : ''} onClick={() => setRoute({ view: 'shared', tab: 'admin' })}>{team.name} rules</button>}
          </div>
          <HowItWorksButton id="shared" className="icon-btn sc-guide-btn" iconOnly />
          {start && <button className="btn primary sm" onClick={start}><Icon name="plus" size={14} /> New</button>}
        </div>
        <GuideNudge id="shared" compact />
        {(list?.length > 4 || query) && <div className="sc-search">
          <Icon name="search" size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats and organisations" aria-label="Search shared chats" />
        </div>}
        {sides.length > 1 && <div className="sc-sides" role="group" aria-label="Show chats for">
          {[{ key: 'all', label: 'All' }, ...sides].map((x) => <button key={x.key} className={side === x.key ? 'on' : ''} aria-pressed={side === x.key} onClick={() => setSide(x.key)}>{x.label}</button>)}
        </div>}
        {invites.length > 0 && <div className="sc-waiting">
          <div className="sc-label">Invites for you</div>
          {invites.map((i) => <div key={i.id} className="sc-waiting-row"><b>{i.chat_name}</b><small>From {i.from}. Open the link in the invite email to join.</small></div>)}
        </div>}
        {error && <p className="error-text sc-pad">{error}</p>}
        {list && !list.length && !invites.length && <Welcome onStart={start} />}
        {list && list.length > 0 && !shown.length && <p className="muted sc-pad">No chats match.</p>}
        {shown.map((c) => (
          <button key={c.id} className={`sc-item ${openId === c.id && tab === 'chats' ? 'on' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => setRoute({ view: 'shared', id: c.id })}>
            <OrgMarks organisations={c.organisations} />
            <span className="sc-item-main">
              <span className="sc-item-name">{c.name}</span>
              <small className="sc-item-with">{withWhom(c.organisations)}{sides.length > 1 && <span className="sc-as"> · as {c.as.kind === 'guest' ? 'guest' : c.as.name}</span>}</small>
              {c.last_message && <small className="sc-item-prev">{c.last_message.author ? `${c.last_message.author.name}: ` : ''}{c.last_message.body}</small>}
            </span>
            <span className="sc-item-side">
              <time dateTime={c.last_message_at}>{timeAgo(c.last_message_at)}</time>
              {c.unread > 0 && <span className="count hot" aria-label={`${c.unread} unread`}>{c.unread}</span>}
            </span>
          </button>
        ))}
      </aside>
      {tab === 'admin' && adminTab ? <SharedAdmin onChanged={load} onBack={() => setRoute({ view: 'shared' }, 'back')} />
        : openId ? <Conversation key={openId} id={openId} onListChanged={load} onBack={() => setRoute({ view: 'shared' }, 'back')} />
          : <section className="sc-blank"><Welcome onStart={start} big /></section>}
      {creating && <NewSharedChat canStart={canStart} onClose={() => setCreating(false)} onCreated={(chat) => { load(); setRoute({ view: 'shared', id: chat.id }); }} />}
    </div>
  );
}

function Welcome({ onStart, big }) {
  return (
    <div className={big ? 'sc-welcome big' : 'sc-welcome'}>
      {big && <span className="sc-org-mark big" aria-hidden="true"><Icon name="external" size={28} /></span>}
      <h2 className="h3">{big ? 'Chats with other organisations' : 'No shared chats yet'}</h2>
      <ol className="sc-steps">
        <li><b>Invite by email.</b> A client, partner or freelancer gets a link that only works for them.</li>
        <li><b>They choose how to join:</b> with their own team, or just themselves as a guest.</li>
        <li><b>Each side keeps its own rules.</b> Everyone sees who is from where.</li>
      </ol>
      {big && <HowItWorksButton id="shared" className="btn ghost sm" />}
      {onStart ? <button className="btn primary" onClick={onStart}><Icon name="plus" size={15} /> Start a shared chat</button>
        : <p className="muted sc-small">When another organisation invites you, the chat shows up here. To start one, ask a team admin.</p>}
    </div>
  );
}

function InviteLinks({ invites }) {
  const { toast } = useStore();
  if (!invites?.length) return null;
  return (
    <div className="sc-links">
      {invites.map((i) => {
        const url = inviteUrl(i, location.origin);
        return (
          <div key={i.token} className="sc-link">
            <span><b>{i.email}</b><small>{i.emailed ? 'Emailed. You can also send the link yourself.' : 'Not emailed. Send this link yourself.'} It works once, for this address, for 7 days.</small></span>
            <button className="btn sm" onClick={() => copy(url, toast)}><Icon name="copy" size={13} /> Copy link</button>
          </div>
        );
      })}
    </div>
  );
}

function NewSharedChat({ canStart, onClose, onCreated }) {
  const { teamId, me, users } = useStore();
  const userOptions = useUserOptions();
  const [from, setFrom] = useState(() => (canStart.some((t) => t.team_id === teamId) ? teamId : canStart[0]?.team_id));
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [emails, setEmails] = useState('');
  const [colleagues, setColleagues] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState(null);
  const parsed = parseEmails(emails);
  const fromName = canStart.find((t) => t.team_id === from)?.team_name;
  // Colleagues can be added here when the chat starts from the team on screen (whose people this app has loaded).
  const sameTeam = from === teamId;
  const colleagueOptions = useMemo(() => userOptions.filter((o) => o.value !== me?.id), [userOptions, me?.id]);
  const autoName = nameFromInvites(fromName || 'Us', parsed.valid);
  const ready = Boolean(name.trim() || parsed.valid.length);
  const create = async (e) => {
    e.preventDefault();
    if (parsed.invalid.length) return setError(`Check ${parsed.invalid.join(', ')}`);
    if (!ready) return setError('Add the email of someone you’re working with, or give the chat a name.');
    setBusy(true); setError('');
    try {
      const r = await api('/shared-chats', { method: 'POST', body: { name: name.trim(), purpose, invite_emails: parsed.valid, member_ids: sameTeam ? colleagues : [] }, teamId: from, teamEvents: false });
      if (r.invites.length) setMade(r); else { onCreated(r.chat); onClose(); }
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const finish = () => { onCreated(made.chat); onClose(); };
  if (made) return (
    <Modal title="Chat started" onClose={finish} footer={<button className="btn primary" onClick={finish}>Open the chat</button>}>
      <p>{`${made.chat.name} is ready. When they accept, they choose to join with their own team or just themselves.`}<GuideHint id="shared" card={2} /></p>
      <InviteLinks invites={made.invites} />
    </Modal>
  );
  return (
    <Modal title="Start a shared chat" onClose={onClose} trapFocus footer={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" form="sc-new" disabled={busy || !ready}>{parsed.valid.length ? `Start and invite ${parsed.valid.length}` : 'Start chat'}</button>
    </>}>
      <form id="sc-new" className="sc-form" onSubmit={create}>
        <p className="muted sc-small sc-new-lead">Type their email and press Start. Everything else is optional.</p>
        {canStart.length > 1 && <label className="field"><span>Start it from<GuideHint id="teams" card={1} /></span>
          <select className="select" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
            {canStart.map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
          </select>
        </label>}
        <label className="field"><span>Who are you working with?<GuideHint id="shared" card={1} /></span>
          <textarea className="textarea" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="priya@client.com, sam@agency.io" autoFocus aria-describedby="sc-new-emails-hint" />
          <small id="sc-new-emails-hint" className="muted">Each person gets a link that only works for their address. You can invite more later.</small>
        </label>
        {parsed.valid.length > 0 && <div className="sc-chips">{parsed.valid.map((x) => <span key={x} className="chip">{x}</span>)}</div>}
        {sameTeam && colleagueOptions.length > 0 && <div className="field"><span>{fromName ? `Bring colleagues from ${fromName}` : 'Add colleagues'} <span className="muted">(optional)</span></span>
          <Picker multi options={colleagueOptions} value={colleagues} onChange={setColleagues} placeholder="Search colleagues…"
            renderButton={() => <button type="button" className="btn sm sc-colleagues">
              <Icon name="adduser" size={14} /> {colleagues.length ? colleagues.map((u) => users[u]?.name.split(' ')[0]).filter(Boolean).join(', ') : 'Add colleagues'}
            </button>} />
        </div>}
        <label className="field">Name <span className="muted">(optional)</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={autoName || `${fromName || 'Us'} × Client launch`} /></label>
        <label className="field">What it’s for <span className="muted">(optional)</span><input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={300} placeholder="Planning the March launch together" /></label>
        <p className="muted sc-small">People from outside are always marked with their organisation. {fromName ? `${fromName}’s` : 'Your team’s'} rules (who can invite, history, files) apply to your side.</p>
        {error && <p className="error-text" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

const nearBottom = (el) => !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;

function Conversation({ id, onListChanged, onBack }) {
  const { toast, me } = useStore();
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState(() => readDraft(id));
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [panel, setPanel] = useState(false);
  const [more, setMore] = useState(true);
  const [upload, setUpload] = useState(null);
  const [drag, setDrag] = useState(false);
  const [below, setBelow] = useState(0);
  const [readMark, setReadMark] = useState(null);
  const scroller = useRef(null);
  const fileInput = useRef(null);
  const box = useRef(null);
  const stick = useRef(true);
  const meId = chat?.you?.account_id ?? me?.id;

  const loadChat = useCallback(() => api(`/shared-chats/${id}`, opts).then((c) => { setChat(c); setReadMark((m) => m ?? c.last_read_id); }).catch((e) => setError(e.message)), [id]);
  const markRead = useCallback(() => {
    api(`/shared-chats/${id}/read`, { method: 'POST', body: {}, ...opts }).then(() => window.dispatchEvent(new Event('qc:shared-read'))).catch(() => {});
  }, [id]);
  useEffect(() => {
    // The chat first, so the "New" line is placed from where you'd read up to before this visit marks it read.
    loadChat().then(() => api(`/shared-chats/${id}/messages?limit=50`, opts)).then((m) => { setMessages(m); setMore(m.length === 50); markRead(); }).catch((e) => setError(e.message));
  }, [id, loadChat, markRead]);
  // Who is typing right now: { [account_id]: { name, org, at } }, dropped after a few quiet seconds
  const [typing, setTyping] = useState({});
  const sentTyping = useRef(0);
  const announceTyping = (value) => {
    if (!value.trim() || editing || Date.now() - sentTyping.current < 3000) return;
    sentTyping.current = Date.now();
    api(`/shared-chats/${id}/typing`, { method: 'POST', body: {}, retries: 0, ...opts }).catch(() => {});
  };
  const keyboard = useScriptTyping({ ref: box, value: text, onChange: (e) => { setText(e.target.value); announceTyping(e.target.value); } });
  const typingNow = Object.values(typing);
  useEffect(() => {
    if (!typingNow.length) return undefined;
    const t = setInterval(() => setTyping((x) => {
      const fresh = Object.fromEntries(Object.entries(x).filter(([, v]) => Date.now() - v.at < 5000));
      return Object.keys(fresh).length === Object.keys(x).length ? x : fresh;
    }), 1000);
    return () => clearInterval(t);
  }, [typingNow.length]);
  useEffect(() => { setTyping({}); }, [id]);
  useEffect(() => onShared(({ type, payload }) => {
    if (!payload || payload.chat_id !== id) return;
    if (type === 'shared:typing') { setTyping((x) => ({ ...x, [payload.account_id]: { name: payload.name, org: payload.org, at: Date.now() } })); return; }
    if (type === 'shared:message' && payload.author_id != null) setTyping((x) => { if (!x[payload.author_id]) return x; const { [payload.author_id]: _, ...rest } = x; return rest; });
    if (type === 'shared:changed') loadChat();
    if (type === 'shared:message') {
      stick.current = nearBottom(scroller.current);
      setMessages((l) => (l && !l.some((m) => m.id === payload.id) ? [...l, payload] : l));
      if (!stick.current) setBelow((n) => n + 1);
      if (document.hasFocus() && stick.current) markRead();
    }
    if (type === 'shared:message:updated') setMessages((l) => l?.map((m) => (m.id === payload.id ? payload : m)));
    if (type === 'shared:message:deleted') setMessages((l) => l?.filter((m) => m.id !== payload.id));
  }), [id, loadChat, markRead]);
  useEffect(() => { saveDraft(id, text); }, [id, text]);
  const count = messages?.length || 0;
  const lastId = messages?.at(-1)?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  const toBottom = () => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); setBelow(0); markRead(); };
  const onScroll = () => { if (below && nearBottom(scroller.current)) { setBelow(0); markRead(); } };

  const older = async () => {
    const el = scroller.current;
    const from = el ? el.scrollHeight - el.scrollTop : 0;
    const r = await api(`/shared-chats/${id}/messages?limit=50&before=${messages[0].id}`, opts);
    stick.current = false;
    setMore(r.length === 50); setMessages((l) => [...r, ...l]);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - from; });
  };
  const send = async (e) => {
    e?.preventDefault();
    const body = keyboard.finish(text).trim();
    if (!body) return;
    if (editing) {
      const m = editing;
      setEditing(null); setText(readDraft(`${id}.held`)); saveDraft(`${id}.held`, '');
      if (body === m.body) return;
      return api(`/shared-chats/${id}/messages/${m.id}`, { method: 'PATCH', body: { body }, ...opts })
        .then((u) => setMessages((l) => l.map((x) => (x.id === u.id ? u : x)))).catch((err) => toast(err.message, 'error'));
    }
    setText(''); setReplyTo(null); stick.current = true;
    try {
      const m = await api(`/shared-chats/${id}/messages`, { method: 'POST', body: { body, client_key: newKey(), reply_to_id: replyTo?.id }, ...opts });
      setMessages((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
      setReadMark(m.id);
      onListChanged();
    } catch (err) { setText(body); toast(err.message, 'error'); }
  };
  const startEdit = (m) => { saveDraft(`${id}.held`, text); setEditing(m); setReplyTo(null); setText(m.body); requestAnimationFrame(() => box.current?.focus()); };
  const cancelEdit = () => { setEditing(null); setText(readDraft(`${id}.held`)); saveDraft(`${id}.held`, ''); };
  const attach = async (files) => {
    const list = [...(files || [])];
    if (!list.length) return;
    if (!chat.files_allowed) return toast('Files are off in this chat', 'error');
    stick.current = true;
    for (const file of list) {
      setUpload(0);
      try {
        const m = await uploadFile(`/shared-chats/${id}/files`, file, setUpload, { teamId: null });
        setMessages((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
      } catch (err) { toast(`${file.name}: ${err.message}`, 'error'); break; }
    }
    setUpload(null); if (fileInput.current) fileInput.current.value = '';
  };
  const react = (m, emoji) => api(`/shared-chats/${id}/messages/${m.id}/reactions`, { method: 'POST', body: { emoji }, ...opts })
    .then((u) => setMessages((l) => l.map((x) => (x.id === u.id ? u : x)))).catch((err) => toast(err.message, 'error'));
  const remove = async (m) => {
    if (!(await confirmDelete({ title: 'Delete this message?', what: 'It’s removed for everyone in the chat, in every organisation.' }))) return;
    api(`/shared-chats/${id}/messages/${m.id}`, { method: 'DELETE', ...opts }).then(() => setMessages((l) => l.filter((x) => x.id !== m.id))).catch((err) => toast(err.message, 'error'));
  };

  if (error && !chat) return <section className="sc-thread"><p className="error-text sc-pad">{error}</p></section>;
  if (!chat) return <section className="sc-thread"><p className="muted sc-pad">Loading…</p></section>;
  const others = chat.organisations.filter((o) => !o.yours && o.status === 'active');
  const firstUnread = readMark != null ? messages?.find((m) => m.id > readMark && m.author_id !== meId)?.id : null;
  return (
    <div className="sc-main">
      <section className={`sc-thread chat-thread ${drag ? 'dragging' : ''}`}
        onDragOver={(e) => { if (chat.files_allowed && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); attach(e.dataTransfer.files); }}>
        <header className="sc-head">
          <button className="icon-btn sc-back" aria-label="Back to shared chats" onClick={onBack}><Icon name="left" size={18} /></button>
          <OrgMarks organisations={chat.organisations} max={4} />
          <div className="sc-head-title">
            <h2 className="h3">{chat.name}</h2>
            <small>{others.length ? <>With {withWhom(chat.organisations)}</> : 'Waiting for others to join'} · <span className="sc-as">you’re here {chat.as.kind === 'guest' ? 'as a guest' : `for ${chat.as.name}`}</span></small>
          </div>
          <button className={`btn sm ${panel ? 'primary' : ''}`} onClick={() => setPanel((v) => !v)} aria-expanded={panel}><Icon name="team" size={14} /> <span className="sc-hide-narrow">People &amp; settings</span></button>
        </header>
        <div className="sc-banner" role="note">
          <Icon name="external" size={14} /> <span>People outside {chat.as.kind === 'guest' ? 'your own account' : chat.as.name} can read this chat{others.length ? `: ${withWhom(chat.organisations)}` : ''}.{!chat.files_allowed && ' Files are off here.'}</span><GuideHint id="shared" card={3} />
        </div>
        <div className="sc-messages" ref={scroller} onScroll={onScroll} aria-live="polite">
          {more && count >= 50 && <button className="btn ghost sm sc-older" onClick={older}>Show earlier messages</button>}
          {messages && !count && <div className="empty"><b>{others.length ? 'Say hello' : 'Waiting for others to join'}</b>{others.length ? 'Everyone sees your name and organisation.' : 'They’ll appear here once they accept the invite.'} {chat.purpose}
            {!others.length && <button type="button" className="btn sm sc-empty-invite" onClick={() => setPanel(true)}><Icon name="adduser" size={14} /> Invite people</button>}</div>}
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            return (
              <Fragment key={m.id}>
                {!sameDay(prev?.created_at, m.created_at) && <div className="sc-day"><span>{dayLabel(m.created_at)}</span></div>}
                {m.id === firstUnread && <div className="sc-new"><span>New</span></div>}
                <Message m={m} prev={sameDay(prev?.created_at, m.created_at) && m.id !== firstUnread ? prev : null} chatId={id} mine={m.author_id === meId}
                  canModerate={chat.you.is_party_admin && !m.external} onReact={react} onReply={(x) => { setReplyTo(x); setEditing(null); box.current?.focus(); }} onEdit={startEdit} onDelete={remove} />
              </Fragment>
            );
          })}
        </div>
        <div className="sc-typing typing" aria-live="polite">{typingNow.length ? <><span className="dots"><i /><i /><i /></span> {typingLine(typingNow, chat.as?.name)}</> : null}</div>
        {below > 0 && <button className="sc-jump" onClick={toBottom}>{below} new message{below === 1 ? '' : 's'} ↓</button>}
        <form className="sc-compose" onSubmit={send}>
          {(replyTo || editing) && <div className="sc-replying">
            <span>{editing ? <>Editing your message</> : <>Replying to <b>{replyTo.author?.name}</b>: {replyTo.body.slice(0, 80)}</>}</span>
            <button type="button" className="icon-btn" aria-label={editing ? 'Cancel editing' : 'Cancel reply'} onClick={() => (editing ? cancelEdit() : setReplyTo(null))}><Icon name="close" size={14} /></button>
          </div>}
          {keyboard.bar}
          <div className="sc-compose-row">
            {chat.files_allowed && !editing && <>
              <button type="button" className="icon-btn" aria-label="Attach files" title="Attach files" onClick={() => fileInput.current?.click()} disabled={upload != null}><Icon name="attach" size={18} /></button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => attach(e.target.files)} />
            </>}
            {keyboard.switchButton}
            <textarea ref={box} className="textarea" rows={1} value={text} placeholder={`Message ${chat.name}`} aria-label="Message"
              {...keyboard.inputProps}
              onChange={keyboard.onChange}
              onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length && !editing) { e.preventDefault(); attach(files); } }}
              onKeyDown={keyboard.onKeyDown((e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
                else if (e.key === 'Escape' && (editing || replyTo)) { e.preventDefault(); editing ? cancelEdit() : setReplyTo(null); }
                else if (e.key === 'ArrowUp' && !text && !editing) { const mine = [...(messages || [])].reverse().find((m) => m.author_id === meId && m.kind === 'text'); if (mine) { e.preventDefault(); startEdit(mine); } }
              })} />
            <button className="btn primary" disabled={!text.trim()} aria-label={editing ? 'Save' : 'Send'}>{editing ? 'Save' : <Icon name="send" size={16} />}</button>
          </div>
          {upload != null && <progress className="sc-progress" max={1} value={upload} aria-label="Uploading" />}
        </form>
        {drag && <div className="sc-drop" aria-hidden="true">Drop files to share them with everyone in this chat</div>}
      </section>
      {panel && <Details chat={chat} reload={loadChat} onListChanged={onListChanged} onClose={() => setPanel(false)} onLeft={onBack} />}
    </div>
  );
}

function RichText({ text }) {
  return linkParts(text).map((p, i) => (p.link ? <a key={i} href={p.link} target="_blank" rel="noopener noreferrer nofollow">{p.link}</a> : <Fragment key={i}>{p.text}</Fragment>));
}

function Message({ m, prev, chatId, mine, canModerate, onReact, onReply, onEdit, onDelete }) {
  const [picking, setPicking] = useState(false);
  const grouped = prev && prev.author_id === m.author_id && prev.kind !== 'system' && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60e3;
  if (m.kind === 'system') return <div className="sc-system">{m.body}</div>;
  const who = m.author || { name: 'Former member', color: '#888' };
  return (
    <div className={`sc-msg ${mine ? 'mine' : ''} ${m.external ? 'external' : ''} ${grouped ? 'grouped' : ''}`}>
      {!grouped ? <Avatar user={{ name: who.name, color: who.color }} size={30} /> : <span className="sc-gutter" />}
      <div className="sc-msg-body">
        {!grouped && <div className="sc-msg-meta">
          <b>{who.name}</b>
          {m.external && <span className="sc-ext" title={`From ${who.org}, outside your organisation`}><Icon name="external" size={11} /> {who.org}</span>}
          <time dateTime={m.created_at} title={new Date(m.created_at).toLocaleString()}>{new Date(m.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
        </div>}
        {m.reply && <div className="sc-quote">↪ {m.reply.author}: {m.reply.body?.slice(0, 100)}</div>}
        {m.kind === 'file' && m.file ? <SharedFile chatId={chatId} file={m.file} /> : <div className="sc-text"><RichText text={m.body} />{m.edited_at && <small className="sc-edited" title={new Date(m.edited_at).toLocaleString()}> (edited)</small>}</div>}
        {Object.keys(m.reactions || {}).length > 0 && <div className="sc-reactions">
          {Object.entries(m.reactions).map(([e, ids]) => <button key={e} className="sc-reaction" onClick={() => onReact(m, e)} aria-label={`${e} ${ids.length}`}>{e} {ids.length}</button>)}
        </div>}
      </div>
      <div className="sc-actions">
        <button className="icon-btn" aria-label="React" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>☺</button>
        <button className="icon-btn" aria-label="Reply" onClick={() => onReply(m)}><Icon name="reply" size={14} /></button>
        {mine && m.kind === 'text' && <button className="icon-btn" aria-label="Edit message" onClick={() => onEdit(m)}><Icon name="edit" size={14} /></button>}
        {(mine || canModerate) && <button className="icon-btn" aria-label="Delete message" onClick={() => onDelete(m)}><Icon name="trash" size={14} /></button>}
        {picking && <div className="sc-picker">{REACTIONS.map((e) => <button key={e} onClick={() => { setPicking(false); onReact(m, e); }} aria-label={`React ${e}`}>{e}</button>)}</div>}
      </div>
    </div>
  );
}

function SharedFile({ chatId, file }) {
  const { toast } = useStore();
  const [src, setSrc] = useState(null);
  const image = /^image\/(png|jpeg|gif|webp)$/.test(file.mime || '');
  useEffect(() => {
    if (!image) return undefined;
    let url; let live = true;
    fetchSharedFile(chatId, file.id, true).then((u) => { url = u; if (live) setSrc(u); else URL.revokeObjectURL(u); }).catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [chatId, file.id, image]);
  const download = () => fetchSharedFile(chatId, file.id, false).then((u) => saveAs(u, file.name)).catch((e) => toast(e.message, 'error'));
  const size = file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  return (
    <div className="sc-file">
      {src && <button className="sc-image" onClick={download} aria-label={`Download ${file.name}`}><img src={src} alt={file.name} /></button>}
      <button className="btn sm" onClick={download}><Icon name="download" size={13} /> {file.name} <small className="muted">{size}</small></button>
    </div>
  );
}

function OpenInvites({ chat, refreshKey }) {
  const { toast } = useStore();
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api(`/shared-chats/${chat.id}/invites`, opts).then(setRows).catch(() => setRows([])), [chat.id]);
  useEffect(() => { load(); }, [load, refreshKey]);
  const open = (rows || []).filter((i) => i.state === 'open');
  if (!open.length) return null;
  const cancel = (i) => api(`/shared-chats/${chat.id}/invites/${i.id}`, { method: 'DELETE', ...opts }).then(() => { toast('Invite cancelled', 'success'); load(); }).catch((e) => toast(e.message, 'error'));
  return (
    <div className="sc-open-invites">
      <div className="sc-label">Waiting to accept</div>
      {open.map((i) => (
        <div key={i.id} className="sc-invite-row">
          <span><b>{i.email}</b><small>Sent {timeAgo(i.created_at)}{i.by ? ` by ${i.by}` : ''} · ends {new Date(i.expires_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small></span>
          <button className="btn ghost sm" onClick={() => cancel(i)}>Cancel</button>
        </div>
      ))}
    </div>
  );
}

function Details({ chat, reload, onListChanged, onClose, onLeft }) {
  const { toast } = useStore();
  const you = chat.you;
  const groups = useMemo(() => groupMembers(chat.members, chat.organisations), [chat]);
  const [emails, setEmails] = useState('');
  const [note, setNote] = useState('');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [colleagues, setColleagues] = useState(null);
  const [find, setFind] = useState('');
  const [name, setName] = useState(chat.name);
  useEffect(() => { setName(chat.name); }, [chat.name]);
  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok, 'success'); await reload(); onListChanged(); return true; } catch (e) { toast(e.message, 'error'); return false; } finally { setBusy(false); }
  };
  const invite = (e) => {
    e.preventDefault();
    const p = parseEmails(emails);
    if (p.invalid.length || !p.valid.length) return toast(p.invalid.length ? `Check ${p.invalid.join(', ')}` : 'Enter an email address', 'error');
    run(async () => { const r = await api(`/shared-chats/${chat.id}/invites`, { method: 'POST', body: { emails: p.valid, note }, ...opts }); setMade(r.invites); setEmails(''); setNote(''); });
  };
  const openAdd = () => { setAdding(true); api(`/shared-chats/${chat.id}/colleagues`, opts).then(setColleagues).catch((e) => { setColleagues([]); toast(e.message, 'error'); }); };
  const add = (u) => run(() => api(`/shared-chats/${chat.id}/members`, { method: 'POST', body: { account_ids: [u.id] }, ...opts }), `${u.name} added`)
    .then((ok) => { if (ok) setColleagues((l) => l.filter((x) => x.id !== u.id)); });
  const matches = (colleagues || []).filter((u) => !find.trim() || `${u.name} ${u.title || ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const setParty = (body) => run(() => api(`/shared-chats/${chat.id}/party`, { method: 'PATCH', body, ...opts }), 'Saved for your organisation');
  const leaveSelf = async () => {
    if (!(await confirmDelete({ title: 'Leave this chat?', what: chat.as.kind === 'guest' ? 'You stop seeing it. Someone in the chat can invite you again.' : 'You stop seeing it. Someone from your organisation can add you back.', confirmLabel: 'Leave' }))) return;
    run(async () => { await api(`/shared-chats/${chat.id}/members/${you.account_id}`, { method: 'DELETE', ...opts }); onLeft(); });
  };
  const leaveOrg = async () => {
    const choice = await confirmDelete({
      title: `Take ${chat.as.name} out of this chat?`, what: `Everyone from ${chat.as.name} leaves the chat.`, confirmLabel: 'Leave chat',
      options: [
        { value: 'keep', label: 'Keep our messages', hint: 'The other organisations keep them, under their own history rules.' },
        { value: 'erase', label: 'Erase our messages for everyone', hint: `Every message sent from ${chat.as.name} is deleted from the chat.` },
      ],
    });
    if (!choice) return;
    run(async () => { await api(`/shared-chats/${chat.id}/party/leave`, { method: 'POST', body: { erase_our_messages: choice === 'erase' }, ...opts }); onLeft(); });
  };
  const exportChat = () => run(async () => {
    const r = await api(`/shared-chats/${chat.id}/export`, opts);
    saveAs(URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })), `${chat.name.replace(/[^\w -]+/g, '').trim() || 'shared-chat'}.json`);
  });
  const hostAdmin = chat.organisations.find((o) => o.yours)?.host && you.is_party_admin;
  return (
    <aside className="sc-details" aria-label="People and settings">
      <div className="sc-details-head"><h3>People &amp; settings</h3><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>

      {you.can_rename && <form className="sc-row" onSubmit={(e) => { e.preventDefault(); run(() => api(`/shared-chats/${chat.id}`, { method: 'PATCH', body: { name }, ...opts }), 'Renamed'); }}>
        <input className="input sm" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Chat name" />
        <button className="btn sm" disabled={busy || !name.trim() || name === chat.name}>Rename</button>
      </form>}

      {groups.map((g) => (
        <section key={g.id} className={`sc-org ${g.yours ? 'yours' : 'external'}`}>
          <div className="sc-org-title">
            <b>{g.name}</b>
            {g.yours && <span className="chip">{g.kind === 'guest' ? 'You' : 'Your side'}</span>}
            {g.host && <span className="chip">Started the chat</span>}
            {!g.yours && <span className="sc-ext"><Icon name="external" size={11} /> {g.kind === 'guest' ? 'Guest' : 'External'}</span>}
          </div>
          <small className="muted">Keeps messages: {retentionLabel(g.retention_days).toLowerCase()} · {g.allow_files ? 'files on' : 'files off'}</small>
          <ul>
            {g.people.map((p) => (
              <li key={p.account_id}>
                <Avatar user={{ name: p.name, color: p.color, avatar: p.avatar }} size={24} />
                <span>{p.name}{p.account_id === you.account_id ? ' (you)' : ''}{p.email && <small className="muted"> {p.email}</small>}</span>
                {g.yours && you.can_manage && p.account_id !== you.account_id && <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => run(() => api(`/shared-chats/${chat.id}/members/${p.account_id}`, { method: 'DELETE', ...opts }), `${p.name} removed`)}><Icon name="close" size={13} /></button>}
              </li>
            ))}
          </ul>
          {!g.yours && hostAdmin && (
            <button className="btn ghost sm danger" onClick={async () => { if (await confirmDelete({ title: `Remove ${g.name}?`, what: `Everyone from ${g.name} loses access to this chat.`, confirmLabel: 'Remove' })) run(() => api(`/shared-chats/${chat.id}/parties/${g.id}`, { method: 'DELETE', ...opts }), `${g.name} removed`); }}>Remove {g.kind === 'guest' ? 'guest' : 'organisation'}</button>
          )}
        </section>
      ))}
      {chat.pending?.length > 0 && <p className="muted sc-small">Waiting for their admins to approve: {chat.pending.map((p) => p.name).join(', ')}</p>}

      {chat.as.kind === 'team' && you.can_manage && <section className="sc-block">
        <h4>Add people from {chat.as.name}</h4>
        {!adding ? <button className="btn sm" onClick={openAdd}><Icon name="adduser" size={14} /> Add people</button>
          : <div className="sc-pick">
            <input className="input sm" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Search ${chat.as.name}`} aria-label="Search colleagues" autoFocus />
            {colleagues == null ? <small className="muted">Loading…</small> : !matches.length ? <small className="muted">{colleagues.length ? 'Nobody matches.' : `Everyone from ${chat.as.name} is already here.`}</small>
              : matches.slice(0, 40).map((u) => (
                <button key={u.id} className="sc-pick-row" onClick={() => add(u)} disabled={busy}>
                  <Avatar user={u} size={22} /> <span>{u.name}{u.title && <small className="muted"> {u.title}</small>}</span> <Icon name="plus" size={13} />
                </button>))}
            <button className="btn ghost sm" onClick={() => { setAdding(false); setFind(''); }}>Done</button>
          </div>}
      </section>}

      {you.can_invite && <section className="sc-block">
        <h4>Invite someone from outside</h4>
        <form className="sc-form" onSubmit={invite}>
          <input className="input sm" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@theircompany.com" aria-label="Email addresses" />
          <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Add a note (optional)" aria-label="Note" />
          <button className="btn sm primary" disabled={busy || !emails.trim()}>Send invite</button>
        </form>
        <InviteLinks invites={made} />
        <OpenInvites chat={chat} refreshKey={made} />
      </section>}

      {you.is_party_admin && <section className="sc-block">
        <h4>{chat.as.kind === 'guest' ? 'Your settings' : `${chat.as.name}’s settings`}<GuideHint id="shared" card={4} /></h4>
        <label className="field">Keep our messages for
          <select className="select sm" value={you.retention_days ?? ''} disabled={busy} onChange={(e) => setParty({ retention_days: e.target.value === '' ? null : Number(e.target.value) })}>
            {RETENTION_CHOICES.map((d) => <option key={d ?? 'always'} value={d ?? ''}>{retentionLabel(d)}</option>)}
            {you.retention_days != null && !RETENTION_CHOICES.includes(you.retention_days) && <option value={you.retention_days}>{retentionLabel(you.retention_days)}</option>}
          </select>
        </label>
        <small className="muted">After this, messages from your side are erased for everyone, and your people only see messages newer than this.</small>
        <label className="toggle-row"><input type="checkbox" checked={!!you.allow_files} disabled={busy} onChange={(e) => setParty({ allow_files: e.target.checked })} /> Allow files in this chat</label>
        <small className="muted">Files work only when every organisation allows them.</small>
      </section>}

      <details className="sc-block sc-history">
        <summary><h4>What’s happened</h4></summary>
        <ul className="sc-events">{chat.events.slice(0, 20).map((e) => <li key={e.id}><span>{eventText(e)}</span><time dateTime={e.at}>{timeAgo(e.at)}</time></li>)}</ul>
      </details>

      <section className="sc-block sc-end">
        {you.can_export && <button className="btn sm" onClick={exportChat} disabled={busy}><Icon name="download" size={14} /> Export what {chat.as.name} can see</button>}
        <button className="btn sm danger" onClick={leaveSelf} disabled={busy}>Leave chat</button>
        {chat.as.kind === 'team' && you.is_party_admin && <button className="btn sm danger" onClick={leaveOrg} disabled={busy}>Take {chat.as.name} out</button>}
      </section>
    </aside>
  );
}

const WHO = { member: 'Everyone', manager: 'Admins and managers', admin: 'Admins only' };
const orgNames = (list) => list.map((o) => (typeof o === 'string' ? o : o.name)).join(', ');
function SharedAdmin({ onChanged, onBack }) {
  const { toast, team } = useStore();
  const [data, setData] = useState(null);
  const [conn, setConn] = useState(null);
  const [error, setError] = useState('');
  const [domains, setDomains] = useState('');
  const load = useCallback(() => {
    api('/shared-chat-admin', opts).then((d) => { setData(d); setDomains(d.policy.allowed_domains.join(', ')); }).catch((e) => setError(e.message));
    api('/shared-chat-admin/connections', opts).then(setConn).catch(() => setConn({ organisations: [], guests: 0 }));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onShared(() => load()), [load]);
  const save = (patch) => api('/shared-chat-admin/policy', { method: 'PUT', body: patch, ...opts })
    .then((policy) => { setData((d) => ({ ...d, policy })); toast('Saved', 'success'); load(); }).catch((e) => toast(e.message, 'error'));
  const decide = (partyId, what) => api(`/shared-chat-admin/requests/${partyId}/${what}`, { method: 'POST', body: {}, ...opts })
    .then(() => { toast(what === 'approve' ? 'Approved' : 'Declined', 'success'); load(); onChanged(); }).catch((e) => toast(e.message, 'error'));
  const standing = (o, to) => {
    const p = data.policy;
    const trusted = p.trusted_team_ids.filter((x) => x !== o.team_id);
    const blocked = p.blocked_team_ids.filter((x) => x !== o.team_id);
    if (to === 'trusted') trusted.push(o.team_id);
    if (to === 'blocked') blocked.push(o.team_id);
    save(to === 'blocked' ? { trusted_team_ids: trusted, blocked_team_ids: blocked } : { blocked_team_ids: blocked, trusted_team_ids: trusted });
  };
  if (error) return <section className="sc-admin"><p className="error-text">{error}</p></section>;
  if (!data) return <section className="sc-admin"><p className="muted">Loading…</p></section>;
  const p = data.policy;
  const pending = data.chats.filter((c) => c.status === 'pending');
  const active = data.chats.filter((c) => c.status === 'active');
  return (
    <section className="sc-admin">
      <button className="btn ghost sm sc-back" onClick={onBack}><Icon name="left" size={14} /> Chats</button>
      <div>
        <h2 className="h3">{team.name}’s rules for shared chats</h2>
        <p className="muted">These apply to {team.name}’s side of every shared chat. Other organisations set their own, and people in several teams follow each team’s rules in that team’s chats.</p>
        <HowItWorksButton id="rules" className="btn ghost sm" />
      </div>
      {pending.length > 0 && <div className="sc-block">
        <h4>Waiting for you ({pending.length})<GuideHint id="rules" card={1} /></h4>
        {pending.map((c) => (
          <div key={c.party_id} className="sc-request">
            <span><b>{c.name}</b><small>{c.requested_by ? `${c.requested_by} asked to connect ${team.name}` : 'Asked to connect'} · with {orgNames(c.organisations) || 'nobody yet'}</small></span>
            <button className="btn sm primary" onClick={() => decide(c.party_id, 'approve')}>Approve</button>
            <button className="btn sm" onClick={() => decide(c.party_id, 'decline')}>Decline</button>
          </div>
        ))}
      </div>}

      <div className="sc-block">
        <h4>Organisations you work with<GuideHint id="rules" card={2} /></h4>
        {!conn ? <small className="muted">Loading…</small> : !conn.organisations.length ? <p className="muted sc-small">Once {team.name} shares a chat with another organisation, it shows up here so you can trust or block it.</p> : (
          <ul className="sc-conn">
            {conn.organisations.map((o) => {
              const now = o.blocked ? 'blocked' : o.trusted ? 'trusted' : 'normal';
              return (
                <li key={o.team_id}>
                  <span className="sc-org-mark small" aria-hidden="true">{o.name.slice(0, 1).toUpperCase()}</span>
                  <span className="sc-conn-main"><b>{o.name}</b><small>{o.chats ? (o.chats === 1 ? `1 chat · ${o.people} of their people` : `${o.chats} chats · ${o.people} of their people`) : 'No shared chats right now'}{o.last_active ? ` · active ${timeAgo(o.last_active)}` : ''}</small></span>
                  <span className="sc-seg" role="group" aria-label={`How ${team.name} works with ${o.name}`}>
                    {[['trusted', 'Trusted'], ['normal', 'Ask'], ['blocked', 'Blocked']].map(([k, label]) => (
                      <button key={k} className={now === k ? `on ${k}` : ''} aria-pressed={now === k} disabled={!data.can_edit} onClick={() => now !== k && standing(o, k)}>{label}</button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <small className="muted"><b>Trusted:</b> anyone in {team.name} can connect to their chats straight away. <b>Ask:</b> your usual rule below. <b>Blocked:</b> no new shared chats between you; chats you already share stay until you leave them.</small>
        {conn?.guests > 0 && <small className="muted">You also share chats with {conn.guests} single guest{conn.guests === 1 ? '' : 's'}.</small>}
      </div>

      <fieldset className="sc-policy" disabled={!data.can_edit}>
        <legend>Everyday rules</legend>
        <label className="toggle-row"><input type="checkbox" checked={p.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Allow shared chats with other organisations</label>
        <label className="field">Who can start chats and invite people
          <select className="select sm" value={p.who_can_invite} onChange={(e) => save({ who_can_invite: e.target.value })}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="field">Who can connect {team.name} to another organisation’s chat
          <select className="select sm" value={p.who_can_accept} onChange={(e) => save({ who_can_accept: e.target.value })}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <small className="muted">When anyone else accepts an invite, you get a request to approve here.</small>
        <label className="toggle-row"><input type="checkbox" checked={p.allow_guests} onChange={(e) => save({ allow_guests: e.target.checked })} /> Allow single guests (people joining without their organisation)</label>
        <label className="toggle-row"><input type="checkbox" checked={p.allow_files} onChange={(e) => save({ allow_files: e.target.checked })} /> Allow files in new shared chats</label>
        <label className="field">Keep messages in new shared chats for
          <select className="select sm" value={p.retention_days ?? ''} onChange={(e) => save({ retention_days: e.target.value === '' ? null : Number(e.target.value) })}>
            {RETENTION_CHOICES.map((d) => <option key={d ?? 'always'} value={d ?? ''}>{retentionLabel(d)}</option>)}
          </select>
        </label>
        <form className="field" onSubmit={(e) => { e.preventDefault(); save({ allowed_domains: domains.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) }); }}>
          <span>Only invite people at these email domains <span className="muted">(leave empty for anyone)</span><GuideHint id="rules" card={3} /></span>
          <div className="sc-row"><input className="input sm" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="client.com, partner.io" /><button className="btn sm">Save</button></div>
        </form>
      </fieldset>
      {!data.can_edit && <p className="muted sc-small">Only admins can change these.</p>}

      <div className="sc-block">
        <h4>{team.name}’s shared chats ({active.length})</h4>
        {!active.length && <p className="muted">None yet.</p>}
        <ul className="sc-events">{active.map((c) => <li key={c.party_id}><span><b>{c.name}</b> with {orgNames(c.organisations) || 'nobody yet'} · {c.members} from {team.name} · keeps messages {retentionLabel(c.retention_days).toLowerCase()}</span>{c.last_message_at && <time dateTime={c.last_message_at}>{timeAgo(c.last_message_at)}</time>}</li>)}</ul>
      </div>
    </section>
  );
}
