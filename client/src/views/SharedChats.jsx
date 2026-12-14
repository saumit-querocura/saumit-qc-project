// Shared chats: talk with people from other organisations, or a single guest, in one place.
// The rules are kept on the server (each organisation controls its own people, history and files); this screen keeps
// the everyday part simple: a list, the conversation, and one panel for people and settings.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getServerUrl, getToken, newKey, uploadFile } from '../api.js';
import { useStore } from '../store.jsx';
import { timeAgo } from '../lib.js';
import { Avatar, Icon, Modal } from '../components/ui.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { eventText, groupMembers, inviteUrl, parseEmails, retentionLabel, RETENTION_CHOICES, withWhom } from '../shared-chat-lib.js';
import './shared-chats.css';

const REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];
const opts = { teamEvents: false };
const onShared = (fn) => { const h = (e) => fn(e.detail || {}); window.addEventListener('qc:shared', h); return () => window.removeEventListener('qc:shared', h); };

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

export default function SharedChats() {
  const { route, setRoute, toast, isAdmin, team } = useStore();
  const [list, setList] = useState(null);
  const [invites, setInvites] = useState([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const tab = route.tab === 'admin' ? 'admin' : 'chats';
  const openId = route.id || null;

  const load = useCallback(() => api('/shared-chats', opts).then((r) => { setList(r.chats); setInvites(r.invites); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let t;
    const off = onShared(({ type, payload }) => {
      clearTimeout(t); t = setTimeout(load, 250);
      if (type === 'shared:removed' && payload?.chat_id === openId) { toast('You’re no longer in that shared chat', 'info'); setRoute({ view: 'shared' }); }
    });
    return () => { clearTimeout(t); off(); };
  }, [load, openId, setRoute, toast]);

  const personal = team?.kind === 'personal';
  return (
    <div className="content flush sc">
      <aside className="sc-list" aria-label="Shared chats">
        <div className="sc-list-top">
          <div className="sc-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'chats'} className={tab === 'chats' ? 'on' : ''} onClick={() => setRoute({ view: 'shared' })}>Chats</button>
            {isAdmin && !personal && <button role="tab" aria-selected={tab === 'admin'} className={tab === 'admin' ? 'on' : ''} onClick={() => setRoute({ view: 'shared', tab: 'admin' })}>Team rules</button>}
          </div>
          {!personal && <button className="btn primary sm" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New</button>}
        </div>
        {invites.length > 0 && <div className="sc-waiting">
          <div className="sc-label">Invites for you</div>
          {invites.map((i) => <div key={i.id} className="sc-waiting-row"><b>{i.chat_name}</b><small>From {i.from}. Open the link in your email to join.</small></div>)}
        </div>}
        {error && <p className="error-text sc-pad">{error}</p>}
        {list && !list.length && !invites.length && <div className="empty sc-pad">
          <b>No shared chats yet</b>
          {personal ? 'When another organisation invites you, the chat shows up here.' : 'Start one to talk with a client, partner or freelancer. They join with their own team, or just themselves.'}
        </div>}
        {list?.map((c) => (
          <button key={c.id} className={`sc-item ${openId === c.id && tab === 'chats' ? 'on' : ''}`} onClick={() => setRoute({ view: 'shared', id: c.id })}>
            <span className="sc-item-name"><Icon name="external" size={14} /> {c.name}</span>
            <small className="sc-item-with">{withWhom(c.organisations)}</small>
            {c.last_message && <small className="sc-item-prev">{c.last_message.author ? `${c.last_message.author.name}: ` : ''}{c.last_message.body}</small>}
            {c.unread > 0 && <span className="count hot" aria-label={`${c.unread} unread`}>{c.unread}</span>}
          </button>
        ))}
      </aside>
      {tab === 'admin' && isAdmin ? <SharedAdmin onChanged={load} /> : openId ? <Conversation key={openId} id={openId} onListChanged={load} /> : (
        <section className="sc-blank">
          <span className="sc-org-mark big" aria-hidden="true"><Icon name="external" size={28} /></span>
          <h2 className="h3">Chats with other organisations</h2>
          <p className="muted">Invite a client, partner or freelancer by email. Each organisation keeps its own people, history and rules, and everyone can see who is from where.</p>
          {!personal && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" size={15} /> Start a shared chat</button>}
        </section>
      )}
      {creating && <NewSharedChat onClose={() => setCreating(false)} onCreated={(chat) => { load(); setRoute({ view: 'shared', id: chat.id }); }} />}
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

function NewSharedChat({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState(null);
  const parsed = parseEmails(emails);
  const create = async (e) => {
    e.preventDefault();
    if (parsed.invalid.length) return setError(`Check ${parsed.invalid.join(', ')}`);
    setBusy(true); setError('');
    try {
      const r = await api('/shared-chats', { method: 'POST', body: { name, purpose, invite_emails: parsed.valid }, ...opts });
      if (r.invites.length) setMade(r); else { onCreated(r.chat); onClose(); }
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  if (made) return (
    <Modal title="Chat started" onClose={() => { onCreated(made.chat); onClose(); }} footer={<button className="btn primary" onClick={() => { onCreated(made.chat); onClose(); }}>Open the chat</button>}>
      <p>When they accept, they choose to join with their own team or just themselves.</p>
      <InviteLinks invites={made.invites} />
    </Modal>
  );
  return (
    <Modal title="Start a shared chat" onClose={onClose} trapFocus footer={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" form="sc-new" disabled={busy || !name.trim()}>{parsed.valid.length ? `Start and invite ${parsed.valid.length}` : 'Start chat'}</button>
    </>}>
      <form id="sc-new" className="sc-form" onSubmit={create}>
        <label className="field">Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Acme × Kaveri launch" autoFocus /></label>
        <label className="field">What it’s for <span className="muted">(optional)</span><input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={300} placeholder="Planning the March launch together" /></label>
        <label className="field">Invite by email <span className="muted">(optional)</span>
          <textarea className="textarea" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="priya@client.com, sam@agency.io" />
        </label>
        <p className="muted sc-small">People from outside are always marked with their organisation. Your team’s rules (who can invite, history, files) apply to your side.</p>
        {error && <p className="error-text" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

function Conversation({ id, onListChanged }) {
  const { toast, me } = useStore();
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [panel, setPanel] = useState(false);
  const [more, setMore] = useState(true);
  const [upload, setUpload] = useState(null);
  const end = useRef(null);
  const fileInput = useRef(null);
  const meId = chat?.you?.account_id ?? me?.id;

  const loadChat = useCallback(() => api(`/shared-chats/${id}`, opts).then(setChat).catch((e) => setError(e.message)), [id]);
  const markRead = useCallback(() => {
    api(`/shared-chats/${id}/read`, { method: 'POST', body: {}, ...opts }).then(() => window.dispatchEvent(new Event('qc:shared-read'))).catch(() => {});
  }, [id]);
  useEffect(() => {
    loadChat();
    api(`/shared-chats/${id}/messages?limit=50`, opts).then((m) => { setMessages(m); setMore(m.length === 50); markRead(); }).catch((e) => setError(e.message));
  }, [id, loadChat, markRead]);
  useEffect(() => onShared(({ type, payload }) => {
    if (!payload || payload.chat_id !== id) return;
    if (type === 'shared:changed') loadChat();
    if (type === 'shared:message') { setMessages((l) => (l && !l.some((m) => m.id === payload.id) ? [...l, payload] : l)); if (document.hasFocus()) markRead(); }
    if (type === 'shared:message:updated') setMessages((l) => l?.map((m) => (m.id === payload.id ? payload : m)));
    if (type === 'shared:message:deleted') setMessages((l) => l?.filter((m) => m.id !== payload.id));
  }), [id, loadChat, markRead]);
  const count = messages?.length || 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count]);

  const older = async () => {
    const r = await api(`/shared-chats/${id}/messages?limit=50&before=${messages[0].id}`, opts);
    setMore(r.length === 50); setMessages((l) => [...r, ...l]);
  };
  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText(''); setReplyTo(null);
    try {
      const m = await api(`/shared-chats/${id}/messages`, { method: 'POST', body: { body, client_key: newKey(), reply_to_id: replyTo?.id }, ...opts });
      setMessages((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
      onListChanged();
    } catch (err) { setText(body); toast(err.message, 'error'); }
  };
  const attach = async (file) => {
    if (!file) return;
    setUpload(0);
    try {
      const m = await uploadFile(`/shared-chats/${id}/files`, file, setUpload, { teamId: null });
      setMessages((l) => (l.some((x) => x.id === m.id) ? l : [...l, m]));
    } catch (err) { toast(err.message, 'error'); } finally { setUpload(null); if (fileInput.current) fileInput.current.value = ''; }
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
  return (
    <div className="sc-main">
      <section className="sc-thread chat-thread">
        <header className="sc-head">
          <div className="sc-head-title">
            <h2 className="h3">{chat.name}</h2>
            <small>{others.length ? <>With {withWhom(chat.organisations)}</> : 'Waiting for others to join'}{chat.purpose ? ` · ${chat.purpose}` : ''}</small>
          </div>
          <button className={`btn sm ${panel ? 'primary' : ''}`} onClick={() => setPanel((v) => !v)} aria-expanded={panel}><Icon name="team" size={14} /> People &amp; settings</button>
        </header>
        <div className="sc-banner" role="note">
          <Icon name="external" size={14} /> This chat includes people outside {chat.as.name}. Anything you send here is visible to {others.length ? withWhom(chat.organisations) : 'everyone who joins'}.
          {!chat.files_allowed && ' Files are off here.'}
        </div>
        <div className="sc-messages" aria-live="polite">
          {more && count >= 50 && <button className="btn ghost sm sc-older" onClick={older}>Show earlier messages</button>}
          {messages && !count && <div className="empty"><b>Say hello</b>Everyone sees your name and organisation.</div>}
          {messages?.map((m, i) => <Message key={m.id} m={m} prev={messages[i - 1]} chatId={id} mine={m.author_id === meId} canModerate={chat.you.is_party_admin && !m.external} onReact={react} onReply={setReplyTo} onDelete={remove} />)}
          <div ref={end} />
        </div>
        <form className="sc-compose" onSubmit={send}>
          {replyTo && <div className="sc-replying"><span>Replying to <b>{replyTo.author?.name}</b>: {replyTo.body.slice(0, 80)}</span><button type="button" className="icon-btn" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><Icon name="close" size={14} /></button></div>}
          <div className="sc-compose-row">
            {chat.files_allowed && <>
              <button type="button" className="icon-btn" aria-label="Attach a file" title="Attach a file" onClick={() => fileInput.current?.click()} disabled={upload != null}><Icon name="attach" size={18} /></button>
              <input ref={fileInput} type="file" hidden onChange={(e) => attach(e.target.files?.[0])} />
            </>}
            <textarea className="textarea" rows={1} value={text} placeholder={`Message ${chat.name}`} aria-label="Message"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
            <button className="btn primary" disabled={!text.trim()} aria-label="Send"><Icon name="send" size={16} /></button>
          </div>
          {upload != null && <progress className="sc-progress" max={1} value={upload} aria-label="Uploading" />}
        </form>
      </section>
      {panel && <Details chat={chat} reload={loadChat} onListChanged={onListChanged} onClose={() => setPanel(false)} />}
    </div>
  );
}

function Message({ m, prev, chatId, mine, canModerate, onReact, onReply, onDelete }) {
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
          {m.external && <span className="sc-ext" title={`From ${who.org}`}><Icon name="external" size={11} /> {who.org}</span>}
          <time dateTime={m.created_at} title={new Date(m.created_at).toLocaleString()}>{timeAgo(m.created_at)}</time>
        </div>}
        {m.reply && <div className="sc-quote">↪ {m.reply.author}: {m.reply.body?.slice(0, 100)}</div>}
        {m.kind === 'file' && m.file ? <SharedFile chatId={chatId} file={m.file} /> : <div className="sc-text">{m.body}</div>}
        {Object.keys(m.reactions || {}).length > 0 && <div className="sc-reactions">
          {Object.entries(m.reactions).map(([e, ids]) => <button key={e} className="sc-reaction" onClick={() => onReact(m, e)} aria-label={`${e} ${ids.length}`}>{e} {ids.length}</button>)}
        </div>}
      </div>
      <div className="sc-actions">
        <button className="icon-btn" aria-label="React" onClick={() => setPicking((v) => !v)}>☺</button>
        <button className="icon-btn" aria-label="Reply" onClick={() => onReply(m)}><Icon name="reply" size={14} /></button>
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
  return (
    <div className="sc-file">
      {src && <img src={src} alt={file.name} />}
      <button className="btn sm" onClick={download}><Icon name="download" size={13} /> {file.name} <small className="muted">{Math.max(1, Math.round(file.size / 1024))} KB</small></button>
    </div>
  );
}

function Details({ chat, reload, onListChanged, onClose }) {
  const { toast, setRoute, userList } = useStore();
  const you = chat.you;
  const groups = useMemo(() => groupMembers(chat.members, chat.organisations), [chat]);
  const [emails, setEmails] = useState('');
  const [note, setNote] = useState('');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(chat.name);
  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok, 'success'); await reload(); onListChanged(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const invite = (e) => {
    e.preventDefault();
    const p = parseEmails(emails);
    if (p.invalid.length || !p.valid.length) return toast(p.invalid.length ? `Check ${p.invalid.join(', ')}` : 'Enter an email address', 'error');
    run(async () => { const r = await api(`/shared-chats/${chat.id}/invites`, { method: 'POST', body: { emails: p.valid, note }, ...opts }); setMade(r.invites); setEmails(''); setNote(''); });
  };
  const inChat = new Set(chat.members.map((m) => m.account_id));
  const colleagues = (userList || []).filter((u) => u.active !== false && u.active !== 0 && !inChat.has(u.id));
  const setParty = (body) => run(() => api(`/shared-chats/${chat.id}/party`, { method: 'PATCH', body, ...opts }), 'Saved for your organisation');
  const leaveSelf = async () => {
    if (!(await confirmDelete({ title: 'Leave this chat?', what: 'You stop seeing it. Someone from your organisation can add you back.', confirmLabel: 'Leave' }))) return;
    run(async () => { await api(`/shared-chats/${chat.id}/members/${you.account_id}`, { method: 'DELETE', ...opts }); setRoute({ view: 'shared' }); });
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
    run(async () => { await api(`/shared-chats/${chat.id}/party/leave`, { method: 'POST', body: { erase_our_messages: choice === 'erase' }, ...opts }); setRoute({ view: 'shared' }); });
  };
  const exportChat = () => run(async () => {
    const r = await api(`/shared-chats/${chat.id}/export`, opts);
    saveAs(URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })), `${chat.name.replace(/[^\w -]+/g, '').trim() || 'shared-chat'}.json`);
  });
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
            {g.yours && <span className="chip">You</span>}
            {g.host && <span className="chip">Started the chat</span>}
            {!g.yours && <span className="sc-ext"><Icon name="external" size={11} /> {g.kind === 'guest' ? 'Guest' : 'External'}</span>}
          </div>
          <small className="muted">History: {retentionLabel(g.retention_days)} · {g.allow_files ? 'Files on' : 'Files off'}</small>
          <ul>
            {g.people.map((p) => (
              <li key={p.account_id}>
                <Avatar user={{ name: p.name, color: p.color, avatar: p.avatar }} size={24} />
                <span>{p.name}{p.account_id === you.account_id ? ' (you)' : ''}{p.email && <small className="muted"> {p.email}</small>}</span>
                {g.yours && you.can_manage && p.account_id !== you.account_id && <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => run(() => api(`/shared-chats/${chat.id}/members/${p.account_id}`, { method: 'DELETE', ...opts }), `${p.name} removed`)}><Icon name="close" size={13} /></button>}
              </li>
            ))}
          </ul>
          {!g.yours && you.can_manage && chat.organisations.find((o) => o.yours)?.host && you.is_party_admin && (
            <button className="btn ghost sm danger" onClick={async () => { if (await confirmDelete({ title: `Remove ${g.name}?`, what: `Everyone from ${g.name} loses access to this chat.`, confirmLabel: 'Remove' })) run(() => api(`/shared-chats/${chat.id}/parties/${g.id}`, { method: 'DELETE', ...opts }), `${g.name} removed`); }}>Remove {g.kind === 'guest' ? 'guest' : 'organisation'}</button>
          )}
        </section>
      ))}
      {chat.pending?.length > 0 && <p className="muted sc-small">Waiting for an admin to approve: {chat.pending.map((p) => p.name).join(', ')}</p>}

      {chat.as.kind === 'team' && you.can_manage && <section className="sc-block">
        <h4>Add colleagues from {chat.as.name}</h4>
        {!adding ? <button className="btn sm" onClick={() => setAdding(true)} disabled={!colleagues.length}><Icon name="adduser" size={14} /> {colleagues.length ? 'Add people' : 'Everyone is already here'}</button>
          : <div className="sc-pick">{colleagues.slice(0, 50).map((u) => (
            <button key={u.id} className="sc-pick-row" onClick={() => run(() => api(`/shared-chats/${chat.id}/members`, { method: 'POST', body: { account_ids: [u.id] }, ...opts }), `${u.name} added`)}>
              <Avatar user={u} size={22} /> {u.name}
            </button>))}
            <button className="btn ghost sm" onClick={() => setAdding(false)}>Done</button>
          </div>}
      </section>}

      {you.can_invite && <section className="sc-block">
        <h4>Invite someone from outside</h4>
        <form className="sc-form" onSubmit={invite}>
          <input className="input sm" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@theircompany.com" aria-label="Email addresses" />
          <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="A note (optional)" aria-label="Note" />
          <button className="btn sm primary" disabled={busy || !emails.trim()}>Send invite</button>
        </form>
        <InviteLinks invites={made} />
      </section>}

      {you.is_party_admin && <section className="sc-block">
        <h4>{chat.as.kind === 'guest' ? 'Your settings' : `${chat.as.name}’s settings`}</h4>
        <label className="field">Keep our messages for
          <select className="select sm" value={you.retention_days ?? ''} disabled={busy} onChange={(e) => setParty({ retention_days: e.target.value === '' ? null : Number(e.target.value) })}>
            {RETENTION_CHOICES.map((d) => <option key={d ?? 'always'} value={d ?? ''}>{retentionLabel(d)}</option>)}
            {you.retention_days != null && !RETENTION_CHOICES.includes(you.retention_days) && <option value={you.retention_days}>{retentionLabel(you.retention_days)}</option>}
          </select>
        </label>
        <small className="muted">Older messages from your side are erased for everyone, and your people only see messages newer than this.</small>
        <label className="toggle-row"><input type="checkbox" checked={!!you.allow_files} disabled={busy} onChange={(e) => setParty({ allow_files: e.target.checked })} /> Allow files in this chat</label>
        <small className="muted">Files work only when every organisation allows them.</small>
      </section>}

      <section className="sc-block">
        <h4>History</h4>
        <ul className="sc-events">{chat.events.slice(0, 12).map((e) => <li key={e.id}><span>{eventText(e)}</span><time dateTime={e.at}>{timeAgo(e.at)}</time></li>)}</ul>
      </section>

      <section className="sc-block sc-end">
        {you.can_export && <button className="btn sm" onClick={exportChat} disabled={busy}><Icon name="download" size={14} /> Export what {chat.as.name} can see</button>}
        <button className="btn sm danger" onClick={leaveSelf} disabled={busy}>Leave chat</button>
        {chat.as.kind === 'team' && you.is_party_admin && <button className="btn sm danger" onClick={leaveOrg} disabled={busy}>Take {chat.as.name} out</button>}
      </section>
    </aside>
  );
}

const WHO = { member: 'Everyone', manager: 'Admins and managers', admin: 'Admins only' };
function SharedAdmin({ onChanged }) {
  const { toast } = useStore();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [domains, setDomains] = useState('');
  const load = useCallback(() => api('/shared-chat-admin', opts).then((d) => { setData(d); setDomains(d.policy.allowed_domains.join(', ')); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => onShared(() => load()), [load]);
  const save = (patch) => api('/shared-chat-admin/policy', { method: 'PUT', body: { ...data.policy, ...patch }, ...opts })
    .then((policy) => { setData((d) => ({ ...d, policy })); toast('Saved', 'success'); }).catch((e) => toast(e.message, 'error'));
  const decide = (partyId, what) => api(`/shared-chat-admin/requests/${partyId}/${what}`, { method: 'POST', body: {}, ...opts })
    .then(() => { toast(what === 'approve' ? 'Approved' : 'Declined', 'success'); load(); onChanged(); }).catch((e) => toast(e.message, 'error'));
  if (error) return <section className="sc-admin"><p className="error-text">{error}</p></section>;
  if (!data) return <section className="sc-admin"><p className="muted">Loading…</p></section>;
  const p = data.policy;
  const pending = data.chats.filter((c) => c.status === 'pending');
  const active = data.chats.filter((c) => c.status === 'active');
  return (
    <section className="sc-admin">
      <h2 className="h3">Team rules for shared chats</h2>
      <p className="muted">These apply to your team’s side of every shared chat. Other organisations set their own.</p>
      {pending.length > 0 && <div className="sc-block">
        <h4>Waiting for you</h4>
        {pending.map((c) => (
          <div key={c.party_id} className="sc-request">
            <span><b>{c.name}</b><small>{c.requested_by ? `${c.requested_by} asked to join` : 'Asked to join'} · with {c.organisations.join(', ')}</small></span>
            <button className="btn sm primary" onClick={() => decide(c.party_id, 'approve')}>Approve</button>
            <button className="btn sm" onClick={() => decide(c.party_id, 'decline')}>Decline</button>
          </div>
        ))}
      </div>}
      <fieldset className="sc-policy" disabled={!data.can_edit}>
        <label className="toggle-row"><input type="checkbox" checked={p.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Allow shared chats with other organisations</label>
        <label className="field">Who can start chats and invite people
          <select className="select sm" value={p.who_can_invite} onChange={(e) => save({ who_can_invite: e.target.value })}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="field">Who can connect the team to someone else’s chat
          <select className="select sm" value={p.who_can_accept} onChange={(e) => save({ who_can_accept: e.target.value })}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <small className="muted">Anyone else who accepts an invite sends you a request to approve here.</small>
        <label className="toggle-row"><input type="checkbox" checked={p.allow_guests} onChange={(e) => save({ allow_guests: e.target.checked })} /> Allow single guests (people joining without their organisation)</label>
        <label className="toggle-row"><input type="checkbox" checked={p.allow_files} onChange={(e) => save({ allow_files: e.target.checked })} /> Allow files in new shared chats</label>
        <label className="field">Keep messages in new shared chats for
          <select className="select sm" value={p.retention_days ?? ''} onChange={(e) => save({ retention_days: e.target.value === '' ? null : Number(e.target.value) })}>
            {RETENTION_CHOICES.map((d) => <option key={d ?? 'always'} value={d ?? ''}>{retentionLabel(d)}</option>)}
          </select>
        </label>
        <form className="field" onSubmit={(e) => { e.preventDefault(); save({ allowed_domains: domains.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) }); }}>
          Only invite people at these domains <span className="muted">(leave empty for anyone)</span>
          <div className="sc-row"><input className="input sm" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="client.com, partner.io" /><button className="btn sm">Save</button></div>
        </form>
      </fieldset>
      {!data.can_edit && <p className="muted sc-small">Only admins can change these.</p>}
      <div className="sc-block">
        <h4>Your team’s shared chats ({active.length})</h4>
        {!active.length && <p className="muted">None yet.</p>}
        <ul className="sc-events">{active.map((c) => <li key={c.party_id}><span><b>{c.name}</b> with {c.organisations.join(', ') || 'nobody yet'} · {c.members} from your team · history {retentionLabel(c.retention_days).toLowerCase()}</span>{c.last_message_at && <time dateTime={c.last_message_at}>{timeAgo(c.last_message_at)}</time>}</li>)}</ul>
      </div>
    </section>
  );
}
