import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { renderMentions } from '../lib.js';
import { Icon, Modal } from '../components/ui.jsx';

const messageText = (body, users) => renderMentions(body, users)
  .map(part => typeof part === 'string' ? part : '@' + part.mention).join('');

function excerpt(body, query) {
  const index = body.toLowerCase().indexOf(query.toLowerCase());
  const start = Math.max(0, index - 52);
  const end = Math.min(body.length, Math.max(start + 162, index + query.length + 40));
  if (index < 0) return <>{body.slice(0, end)}{end < body.length && '…'}</>;
  return <>{start > 0 && '…'}{body.slice(start, index)}<mark>{body.slice(index, index + query.length)}</mark>{body.slice(index + query.length, end)}{end < body.length && '…'}</>;
}

export default function ChatHistorySearch({ conversationId, teamId, title, users, onClose, onJump, isLoaded }) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [context, setContext] = useState([]);
  const [contextError, setContextError] = useState('');
  const inputRef = useRef(null);
  const contextHeading = useRef(null);
  const loadOlder = useRef(null);
  const resultList = useRef(null);
  const generation = useRef(0);
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    return () => { generation.current++; };
  }, []);
  useEffect(() => { if (preview) contextHeading.current?.focus({ preventScroll: true }); }, [preview]);
  const base = `/conversations/${conversationId}`;
  const find = async (q, before = null) => {
    const current = ++generation.current;
    const offset = before ? hits.length : 0;
    if (!before) { setQuery(q); setHits([]); setCursor(null); }
    setError('');
    setBusy(true);
    try {
      const params = new URLSearchParams({ q });
      if (before) params.set('before', before);
      const data = await api(`${base}/search?${params}`, { retries: 0, teamId });
      if (current !== generation.current) return;
      if (!Array.isArray(data.messages)) throw new Error('Unavailable');
      setHits(rows => before ? [...rows, ...data.messages] : data.messages);
      setCursor(data.next);
      if (before) requestAnimationFrame(() => {
        if (generation.current === current) (resultList.current?.querySelectorAll('li button')[offset] || inputRef.current)?.focus();
      });
    } catch (e) {
      if (current !== generation.current) return;
      setError(!e.status ? 'Search needs a connection. Your conversation hasn’t moved.' : 'Could not search this chat. Try again.');
      if (before) requestAnimationFrame(() => { if (generation.current === current) loadOlder.current?.focus(); });
    } finally {
      if (current === generation.current) setBusy(false);
    }
  };
  const open = async (hit) => {
    const current = ++generation.current;
    setPreview(hit.id);
    setContext([]);
    setContextError('');
    setBusy(true);
    try {
      const data = await api(`${base}/messages/${hit.id}/context`, { retries: 0, teamId });
      if (current !== generation.current) return;
      if (!Array.isArray(data.messages) || !data.messages.some(m => m.id === hit.id)) throw new Error('Unavailable');
      setContext(data.messages);
    } catch (e) {
      if (current === generation.current) setContextError(e.status === 404 ? 'That message is no longer available.' : 'Could not load the surrounding messages.');
    } finally {
      if (current === generation.current) setBusy(false);
    }
  };
  const results = () => {
    const id = preview;
    generation.current++;
    setBusy(false);
    setPreview(null);
    setContext([]);
    requestAnimationFrame(() => (resultList.current?.querySelector(`[data-search-hit="${id}"]`) || inputRef.current)?.focus());
  };
  return <Modal title="Search this chat" wide onClose={onClose} trapFocus className="ct-search-modal">
    {preview == null ? <>
      <p className="ct-search-scope">Messages and file names in <strong>{title}</strong></p>
      <form className="ct-search-form" onSubmit={e => { e.preventDefault(); if (input.trim().length >= 2) find(input.trim()); }}>
        <input className="input" ref={inputRef} aria-label="Words or file name" placeholder="Words or file name" maxLength={100} value={input} onChange={e => setInput(e.target.value)} />
        <button className="btn primary" type="submit" disabled={input.trim().length < 2}><Icon name="search" size={16} /> Search</button>
      </form>
      <p className="ct-search-status" role="status">{busy ? 'Searching…' : error || (!query ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'} loaded` : 'No matches in this chat.')}</p>
      <ul ref={resultList} className="ct-search-results">
        {hits.map(m => <li key={m.id}><button type="button" data-search-hit={m.id} onClick={() => open(m)}>
          <span className="ct-search-meta"><strong>{users[m.user_id]?.name || 'Former member'}</strong><time dateTime={m.created_at}>{new Date(m.created_at).toLocaleDateString()}</time></span>
          <span>{m.kind === 'file' && <><Icon name="paperclip" size={14} /> </>}{excerpt(messageText(m.body, users), query)}</span>
        </button></li>)}
      </ul>
      {cursor && <button className="btn sm" ref={loadOlder} type="button" disabled={busy} onClick={() => find(query, cursor)}>Show older matches</button>}
    </> : <>
      <button className="btn sm" type="button" onClick={results}>Back to results</button>
      <h3 className="ct-search-context-heading" ref={contextHeading} tabIndex={-1}>Message in context</h3>
      {busy || contextError ? <p role="status">{busy ? 'Loading surrounding messages…' : contextError}</p> : null}
      <ul className="ct-search-context">
        {context.map(m => <li key={m.id} className={m.id === preview ? 'matched' : ''}>
          <span className="ct-search-meta"><strong>{users[m.user_id]?.name || 'Former member'}</strong><time dateTime={m.created_at}>{new Date(m.created_at).toLocaleString()}</time></span>
          <span>{m.kind === 'file' ? 'Attachment: ' : ''}{messageText(m.body, users)}</span>
        </li>)}
      </ul>
      {context.length > 0 && isLoaded(preview) && <button className="btn primary" type="button" onClick={() => onJump(preview)}>Jump to message</button>}
    </>}
  </Modal>;
}
