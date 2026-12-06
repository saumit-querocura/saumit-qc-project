import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { renderMentions } from '../lib.js';
import { Icon, Modal } from '../components/ui.jsx';

const utcDate = new Intl.DateTimeFormat(undefined, { dateStyle:'medium', timeZone:'UTC' });

const messageText = (body, users) => renderMentions(body, users)
  .map(part => typeof part === 'string' ? part : '@' + part.mention).join('');

function excerpt(body, query) {
  const index = query ? body.toLowerCase().indexOf(query.toLowerCase()) : -1;
  const start = Math.max(0, index - 52);
  const end = Math.min(body.length, Math.max(start + 162, index + query.length + 40));
  if (index < 0) return <>{body.slice(0, end)}{end < body.length && '…'}</>;
  return <>{start > 0 && '…'}{body.slice(start, index)}<mark>{body.slice(index, index + query.length)}</mark>{body.slice(index + query.length, end)}{end < body.length && '…'}</>;
}

export default function ChatHistorySearch({ conversationId, teamId, title, users, memberIds, onClose, onJump, isLoaded }) {
  const [input, setInput] = useState('');
  const [applied, setApplied] = useState(null);
  const [filters, setFilters] = useState({});
  const [showFilters, setShowFilters] = useState(false);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const invalidRange = filters.from && filters.through && filters.from > filters.through;
  const canSearch = !invalidRange && (input.trim().length >= 2 || (!input.trim() && filterCount > 0));
  const senders = (memberIds || []).filter(id => users[id]?.name)
    .sort((a, b) => users[a].name.localeCompare(users[b].name));
  const updateFilter = e => {
    const { name, value } = e.target;
    setFilters(prev => ({...prev, [name]:value}));
  };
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
  const find = async (criteria, before = null) => {
    const current = ++generation.current;
    const offset = before ? hits.length : 0;
    if (!before) { setApplied(criteria); setHits([]); setCursor(null); }
    setError('');
    setBusy(true);
    try {
      const params = new URLSearchParams(Object.entries(criteria).filter(([,value]) => value));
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
      <form className="ct-search-form" onSubmit={e => { e.preventDefault(); if (canSearch) find({ q:input.trim(), ...filters }); }}>
        <input className="input" ref={inputRef} aria-label="Words or file name" placeholder="Words or file name" maxLength={100} value={input} onChange={e => setInput(e.target.value)} />
        <button className="btn primary" type="submit" disabled={!canSearch}><Icon name="search" size={16} /> Search</button>
        <div className="ct-search-filter-tools">
          <button className="btn sm" type="button" aria-expanded={showFilters} onClick={() => setShowFilters(v => !v)}>Filters{filterCount ? ` (${filterCount})` : ''}</button>
          {filterCount > 0 && <button className="btn sm" type="button" onClick={() => {
            setFilters({});
            if (input.trim().length >= 2) find({q:input.trim()});
            else { generation.current++; setApplied(null); setHits([]); setCursor(null); setBusy(false); setError(''); }
            inputRef.current?.focus();
          }}>Clear filters</button>}
        </div>
        {showFilters && <fieldset className="ct-search-filters">
          <legend>Refine this chat</legend>
          <label>From person<select className="input" name="sender" value={filters.sender || ''} onChange={updateFilter}>
            <option value="">Anyone</option>{senders.map(id => <option value={id} key={id}>{users[id].name}</option>)}
          </select></label>
          <label>Contains<select className="input" name="kind" value={filters.kind || ''} onChange={updateFilter}>
            <option value="">Messages and files</option><option value="text">Messages only</option><option value="file">Files only</option>
          </select></label>
          <label>Start date (UTC)<input className="input" type="date" name="from" value={filters.from || ''} onChange={updateFilter} /></label>
          <label>End date (UTC)<input className="input" type="date" name="through" value={filters.through || ''} onChange={updateFilter} /></label>
          {invalidRange && <p role="alert">End date must be on or after the start date.</p>}
        </fieldset>}
      </form>
      <p className="ct-search-status" role="status">{busy ? 'Searching…' : error || (!applied ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'} loaded` : 'No matches in this chat.')}</p>
      <ul ref={resultList} className="ct-search-results">
        {hits.map(m => <li key={m.id}><button type="button" data-search-hit={m.id} onClick={() => open(m)}>
          <span className="ct-search-meta"><strong>{users[m.user_id]?.name || 'Former member'}</strong><time dateTime={m.created_at}>{utcDate.format(new Date(m.created_at))}</time></span>
          <span>{m.kind === 'file' && <><Icon name="paperclip" size={14} /> </>}{excerpt(messageText(m.body, users), applied?.q || '')}</span>
        </button></li>)}
      </ul>
      {cursor && <button className="btn sm" ref={loadOlder} type="button" disabled={busy} onClick={() => find(applied, cursor)}>Show older matches</button>}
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
