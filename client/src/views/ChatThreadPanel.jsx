import { useCallback, useEffect, useRef, useState } from 'react';
import { api, newKey } from '../api.js';
import { Avatar, Modal } from '../components/ui.jsx';
import { renderMentions } from '../lib.js';
import { escapedText, splitCommand } from '../slash-commands.js';
import { useScriptTyping } from '../components/ScriptTyping.jsx';

const order = (a, b) => a.id - b.id;
const merge = (rows, extra) => [...new Map([...rows, ...extra].map(r => [r.id, r])).values()].sort(order);
const copy = (body, users) => renderMentions(body, users).map(p => typeof p === 'string' ? p : '@' + p.mention).join('');
const date = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function ChatThreadPanel({ rootId, conversationId, teamId, users, me, isAdmin, subscribe, connected, onClose, draft, saveDraft, setCount, unread, onRead, onDecision, onConvert, onCommand }) {
  const path = `/conversations/${conversationId}/threads/${rootId}`;
  const [root, setRoot] = useState(null);
  const [replies, setReplies] = useState([]);
  const [older, setOlder] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  const [notice, setNotice] = useState('');
  const [text, setText] = useState(draft?.text || '');
  const attempt = useRef(draft?.attempt || null);
  const active = useRef(false);
  const request = useRef(0);
  const changes = useRef(new Map());
  const eventSequence = useRef(0);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [marking, setMarking] = useState(false);
  const closeRef = useRef(null);
  const compose = useRef(null);
  const replyList = useRef(null);
  const wasConnected = useRef(connected);

  const load = useCallback(async (before = null) => {
    const seq = ++request.current;
    const started = eventSequence.current;
    setNotice('');
    if (before) setLoadingOlder(true);
    try {
      const data = await api(path + (before ? `?before=${before}` : ''), { teamId, retries:0 });
      if (!active.current || seq !== request.current) return;
      if (!data.root || !Array.isArray(data.replies)) throw new Error('Missing reply data');
      const overlay = [...changes.current.entries()].filter(([,v]) => v.seq > started);
      const reconcile = list => {
        let next = list;
        for (const [id, change] of overlay) {
          if (!change.reply) next = next.filter(r => r.id !== id);
          else if (!change.edited || next.some(r => r.id === id)) next = merge(next, [change.reply]);
        }
        return next;
      };
      setRoot(data.root);
      setReplies(rows => reconcile(before ? merge(data.replies, rows) : data.replies));
      setOlder(data.next);
      if (started === eventSequence.current) setCount(data.count);
      setLoadState('ready');
      if (before) requestAnimationFrame(() => replyList.current?.querySelector('li')?.focus());
    } catch (e) {
      if (!active.current || seq !== request.current) return;
      if (e.status === 404) {
        setLoadState('missing'); setRoot(null); setReplies([]); setOlder(null);
      } else if (before) setNotice('Could not load older replies. Try again.');
      else setLoadState('error');
    } finally {
      if (active.current && seq === request.current) setLoadingOlder(false);
    }
  }, [path, setCount, teamId]);

  useEffect(() => {
    active.current = true;
    closeRef.current?.focus({preventScroll:true});
    load();
    return () => { active.current = false; request.current++; };
  }, [load]);
  useEffect(() => {
    if (connected && !wasConnected.current) load();
    wasConnected.current = connected;
  }, [connected, load]);
  useEffect(() => subscribe(({type, payload}) => {
    if (payload?.conversation_id !== conversationId) return;
    if (type === 'message:deleted' && payload.id === rootId) {
      request.current++; setLoadState('missing'); setRoot(null); setReplies([]); setOlder(null); setNotice(''); return;
    }
    if (type === 'message:updated' && payload.id === rootId) setRoot(current => current ? {...current,body:payload.body} : current);
    if (type !== 'thread:changed' || payload.root_id !== rootId) return;
    const {reply, edited, deleted_id} = payload;
    const id = reply?.id ?? deleted_id;
    if (id == null) return;
    changes.current.set(id, {seq:++eventSequence.current, reply, edited});
    if (changes.current.size > 160) changes.current.delete(changes.current.keys().next().value);
    setReplies(rows => !reply ? rows.filter(r => r.id !== id) : !edited || rows.some(r => r.id === id) ? merge(rows,[reply]) : rows);
  }), [subscribe, conversationId, rootId]);

  const updateDraft = value => {
    setText(value);
    if (attempt.current && attempt.current.body !== value.trim()) attempt.current = null;
    saveDraft({text:value,attempt:attempt.current});
  };
  const changeDraft = e => editing ? setEditing({...editing,body:e.target.value}) : updateDraft(e.target.value);
  const keyboard = useScriptTyping({ ref: compose, value: editing ? editing.body : text, onChange: changeDraft });
  const submit = async e => {
    e.preventDefault();
    const finished = keyboard.finish(editing ? editing.body : text);
    if (finished !== (editing ? editing.body : text)) { if (editing) setEditing({...editing,body:finished}); else updateDraft(finished); }
    const body = finished.trim();
    if (busy || loadState !== 'ready' || !body || body.length > 8000) return;
    const editId = editing?.id;
    // "/task …" typed in a thread runs in this chat: cards go to the chat, private answers show here
    if (!editId && onCommand && escapedText(body) == null && splitCommand(body)) {
      setBusy(true); setNotice('');
      try {
        const out = await onCommand(body);
        if (!active.current) return;
        if (out?.ok) updateDraft('');
        const said = out?.ephemeral?.text;
        setNotice(out?.ok
          ? (out.message ? `Done. The /${out.command} card is in the chat.` : said || `Ran /${out.command}.`)
          : said || 'That command didn’t run. Your text is still here.');
      } catch (err) {
        if (active.current) setNotice(err?.message && !/fetch|network/i.test(err.message) ? err.message : 'Commands need a connection. Your text is still here.');
      } finally { if (active.current) setBusy(false); }
      return;
    }
    const sent = !editId && escapedText(body) != null ? escapedText(body).trim() : body;
    if (!editId && (!attempt.current || attempt.current.body !== body)) {
      attempt.current = {body, key:newKey()};
      saveDraft({text,attempt:attempt.current});
    }
    const eventAtSend = eventSequence.current;
    setBusy(true); setNotice('');
    try {
      const m = await api(editId ? path + '/' + editId : path, {
        teamId, method:editId ? 'PATCH' : 'POST', body:editId ? {body} : {body:sent,client_key:attempt.current.key},
      });
      if (!active.current) return;
      if (!m?.id) throw new Error('Reply not confirmed');
      if (!(changes.current.get(m.id)?.seq > eventAtSend)) setReplies(rows => merge(rows,[m]));
      if (eventAtSend === eventSequence.current && Number.isInteger(m.count)) setCount(m.count);
      if (editId) setEditing(null);
      else { attempt.current = null; updateDraft(''); }
      requestAnimationFrame(() => {
        if (!editId) replyList.current?.lastElementChild?.scrollIntoView({block:'nearest'});
        compose.current?.focus({preventScroll:true});
      });
    } catch (e) {
      if (active.current) setNotice(e.status === 404 ? 'This message or reply is no longer available.' : 'Could not save your reply. Your text is still here; try again.');
    } finally { if (active.current) setBusy(false); }
  };
  const remove = async id => {
    if (busy) return;
    setBusy(true); setNotice('');
    const eventAtDelete = eventSequence.current;
    try {
      const data = await api(path + '/' + id, {teamId,method:'DELETE',retries:0});
      if (!active.current) return;
      setReplies(rows => rows.filter(r => r.id !== id));
      if (eventAtDelete === eventSequence.current && Number.isInteger(data.count)) setCount(data.count);
      if (editing?.id === id) setEditing(null);
      setConfirm(null);
      requestAnimationFrame(() => compose.current?.focus({preventScroll:true}));
    } catch { if (active.current) setNotice('Could not delete the reply. Refresh the thread and try again.'); }
    finally { if (active.current) setBusy(false); }
  };
  const markRead = async () => {
    const through = replies.at(-1)?.id;
    if (!through || marking) return;
    setMarking(true); setNotice('');
    try {
      await api(path + '/read', {teamId, method:'POST', body:{through}, retries:0});
      if (!active.current) return;
      await onRead();
      if (!active.current) return;
      setNotice('Marked through the latest reply you loaded.');
      requestAnimationFrame(() => compose.current?.focus({preventScroll:true}));
    } catch { if (active.current) setNotice('Could not mark replies read. Try again.'); }
    finally { if (active.current) setMarking(false); }
  };
  const label = editing ? 'Edit thread reply' : 'Reply in thread';
  return <Modal title="Thread" onClose={() => { if (!busy) onClose(); }} closeRef={closeRef} trapFocus wide className="chat-thread-panel"
    footer={loadState === 'ready' && <form className="thread-compose" onSubmit={submit}>
      {editing && <div className="thread-editing"><strong>Editing a reply</strong><button className="btn ghost sm" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel edit</button></div>}
      <label htmlFor="chat-thread-draft">{label}</label>
      {keyboard.bar}
      <div className="thread-compose-box">{keyboard.switchButton}
      <textarea id="chat-thread-draft" ref={compose} rows={2} className="input" maxLength={8000} readOnly={busy} value={editing ? editing.body : text}
        {...keyboard.inputProps} onChange={keyboard.onChange} onKeyDown={keyboard.onKeyDown()} /></div>
      <button type="submit" className="btn primary" disabled={busy || !(editing ? editing.body : text).trim()}>{busy ? 'Saving…' : editing ? 'Save edit' : 'Send reply'}</button>
    </form>}>
    {loadState === 'loading' && <p role="status">Loading thread…</p>}
    {loadState === 'missing' && <p role="status">This thread is no longer available.</p>}
    {loadState === 'error' && <div><p role="status">Could not load this thread.</p><button className="btn sm" type="button" onClick={() => load()}>Retry</button></div>}
    {root && <article className="thread-origin" aria-label="Original message">
      <div className="thread-meta"><Avatar user={users[root.user_id]} size={26} /><strong>{users[root.user_id]?.name || 'Former member'}</strong><time dateTime={root.created_at}>{date(root.created_at)}</time></div>
      <p>{root.kind === 'file' ? 'Attachment: ' : ''}{copy(root.body,users)}</p>
    </article>}
    {loadState === 'ready' && <div className="thread-list-heading"><strong>Replies</strong>
      {unread > 0 && replies.length > 0 && <button className="btn sm" type="button" disabled={marking} onClick={markRead}>
        {marking ? 'Marking…' : 'Mark replies read'}</button>}
      <button className="btn ghost sm" type="button" disabled={loadingOlder} onClick={() => load()}>Refresh thread</button></div>}
    <p className="thread-notice" role="status">{notice || (loadState === 'ready' && !replies.length ? 'No replies yet. Keep the side conversation here.' : '')}</p>
    {older && <button className="btn sm" type="button" disabled={loadingOlder} onClick={() => load(older)}>{loadingOlder ? 'Loading…' : 'Show older replies'}</button>}
    {loadState === 'ready' && replies.length > 0 && <ol className="thread-replies" ref={replyList}>
      {replies.map(r => <li key={r.id} tabIndex={-1}>
        <div className="thread-meta"><Avatar user={users[r.user_id]} size={24} /><strong>{users[r.user_id]?.name || 'Former member'}</strong><time dateTime={r.created_at}>{date(r.created_at)}{r.edited_at ? ' · edited' : ''}</time></div>
        <p>{copy(r.body,users)}</p>
        <div className="thread-reply-actions">
          {onConvert && confirm !== r.id && <>
            <button className="btn ghost sm" type="button" disabled={busy} onClick={() => onConvert('task', r)}>Make this a task</button>
            <button className="btn ghost sm" type="button" disabled={busy} onClick={() => onConvert('event', r)}>Make this an event</button>
          </>}
          {onDecision && confirm !== r.id && <button className="btn ghost sm" type="button" disabled={busy} onClick={()=>onDecision(r.id)}>Track decision</button>}
          {(r.user_id === me.id || isAdmin) && (
          confirm === r.id ? <><span>Delete this reply for everyone?</span>
            <button className="btn sm" type="button" disabled={busy} onClick={() => remove(r.id)}>Delete reply</button>
            <button className="btn ghost sm" type="button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></> : <>
            {r.user_id === me.id && <button className="btn ghost sm" type="button" disabled={busy} onClick={() => {setEditing({id:r.id,body:r.body});compose.current?.focus();}}>Edit</button>}
            <button className="btn ghost sm" type="button" disabled={busy} onClick={() => setConfirm(r.id)}>Delete</button>
          </>)}
        </div>
      </li>)}
    </ol>}
  </Modal>;
}
