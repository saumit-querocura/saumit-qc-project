import FoldlingDock from '../components/FoldlingDock.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { timeAgo } from '../lib.js';
import { Avatar, Icon } from '../components/ui.jsx';
import { chatTitle, FileView, fmtSize } from './Messages.jsx';
import './file-library.css';

const KINDS = [
  ['all', 'All'],
  ['doc', 'Documents', /\.(pdf|docx?|odt|rtf|txt|md|pptx?|key)$/i],
  ['sheet', 'Spreadsheets', /\.(xlsx?|csv|ods|numbers)$/i],
  ['image', 'Images', /\.(png|jpe?g|gif|webp|heic|svg)$/i],
  ['other', 'Other'],
];
const kindOf = (name) => KINDS.find((k) => k[2]?.test(name))?.[0] || 'other';

/** Every document shared in the team: attached to tasks or sent in chats you're in. */
export default function Files() {
  const { users, me, team, setOpenTaskId, setRoute, conversations, projects, isAdmin, subscribe } = useStore();
  const [result, setResult] = useState(null);
  const sequence = useRef(0);
  const teamId = team.id;
  const data = result?.teamId === teamId ? result.data : null;
  const failed = result?.teamId === teamId && result.failed;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [where, setWhere] = useState('all');
  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const data = await api('/files', { teamId });
      if (current === sequence.current) setResult({ teamId, data });
    } catch {
      if (current === sequence.current) setResult(old => ({
        teamId, failed: true, data: old?.teamId === teamId ? old.data : null,
      }));
    }
  }, [teamId]);
  useEffect(() => {
    load();
    const unsubscribe = subscribe((m) => { if (m.type === 'activity' && /^file_/.test(m.payload?.type || '')) load(); });
    return () => { sequence.current++; unsubscribe(); };
  }, [load, subscribe]);
  const list = useMemo(() => (data?.files || []).filter((f) =>
    (!q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase()) || (f.task_title || '').toLowerCase().includes(q.trim().toLowerCase()))
    && (kind === 'all' || kindOf(f.name) === kind)
    && (where !== 'tasks' || f.task_id) && (where !== 'chats' || !f.task_id)
    && (where !== 'mine' || f.user_id === me.id)), [data, q, kind, where, me.id]);
  const total = list.reduce((n, f) => n + f.size, 0);
  return (
    <div className="content files-page file-library">
      <section className="library-overview" aria-label="Workspace files">
        <span className="library-mark"><Icon name="files" size={25} /></span>
        <div><p className="inbox-caption">Workspace library</p><h2>Shared files</h2>
          <small>Find documents from tasks and conversations you can access.</small></div>
      </section>
      <FoldlingDock id="files-shelf" />
      <div className="files-bar" role="group" aria-label="Filter files">
        <div className="search-box"><Icon name="search" size={14} /><input aria-label="Search files and tasks" placeholder="Search files and tasks" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label><span>File type</span><select className="select" value={kind} onChange={e => setKind(e.target.value)}>
          {KINDS.map(([key, label]) => <option key={key} value={key}>{key === 'all' ? 'All types' : label}</option>)}
        </select></label>
        <label><span>Shared in</span><select className="select" value={where} onChange={e => setWhere(e.target.value)}>
          <option value="all">Everywhere</option><option value="tasks">On tasks</option>
          <option value="chats">In chats</option><option value="mine">Added by me</option>
        </select></label>
      </div>
      {isAdmin && data?.quota > 0 && (
        <div className="storage-line"><span>Team storage: {fmtSize(data.used)} of {fmtSize(data.quota)}</span><span className="pb-track" aria-hidden="true"><i style={{ width: `${Math.min(100, (data.used / data.quota) * 100)}%` }} /></span></div>
      )}
      {failed && <div className="library-error" role="alert">
        <span>{data ? 'Could not refresh your files. Showing the last loaded list.' : 'Could not load your files.'}</span>
        <button className="btn sm" onClick={load}>Try again</button>
      </div>}
      {data && !list.length && <FoldlingDock id="files-empty" />}
      {data === null ? !failed && <div className="skeleton-list" role="status" aria-label="Loading files">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div> : list.length ? (
        <div className="files-list">
          <div className="fl-head" role="status"><span>{list.length} {list.length === 1 ? 'file' : 'files'} · {fmtSize(total)}</span></div>
          {list.map((f) => {
            const c = f.conversation_id ? conversations[f.conversation_id] : null;
            return (
              <div key={f.id} className="fl-row">
                <FileView file={f} compact />
                <button className="fl-where" onClick={() => (f.task_id ? setOpenTaskId(f.task_id) : setRoute({ view: 'messages', id: f.conversation_id }))} title="Open where it was shared">
                  <Icon name={f.task_id ? 'checklist' : 'chat'} size={13} />
                  <span>{f.task_id ? f.task_title : c ? chatTitle(c, users, me) : 'Chat'}</span>
                  {f.project_id && projects[f.project_id] && <i className="dot" style={{ background: projects[f.project_id].color }} />}
                </button>
                <span className="fl-who"><Avatar user={users[f.user_id]} size={20} /> {users[f.user_id]?.name.split(' ')[0] || 'Former member'}</span>
                <small className="hint">{timeAgo(f.created_at)}</small>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="soft-panel empty-art">
          <span className="zero-art"><Icon name="files" size={30} /></span>
          <b>{data.files.length ? 'No files match' : 'No files yet'}</b>
          {data.files.length ? <button className="btn sm" onClick={() => { setQ(''); setKind('all'); setWhere('all'); }}>Clear filters</button> : <span>Attach documents to tasks (open a task → Documents) or send them in Messages. They all collect here.</span>}
        </div>
      )}
      {list.length > 0 && <FoldlingDock id="files-tail" />}
    </div>
  );
}
