import FoldlingDock from '../components/FoldlingDock.jsx';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, downloadFile } from '../api.js';
import { timeAgo } from '../lib.js';
import { Avatar, Icon } from '../components/ui.jsx';
import { chatTitle, FileView, fmtSize } from './Messages.jsx';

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
  const { users, me, setOpenTaskId, setRoute, conversations, projects, isAdmin, subscribe } = useStore();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [where, setWhere] = useState('all');
  const load = () => api('/files').then(setData).catch(() => setData({ files: [] }));
  useEffect(() => { load(); }, []);
  useEffect(() => subscribe((m) => { if (m.type === 'activity' && /^file_/.test(m.payload?.type || '')) load(); }), [subscribe]);
  const list = useMemo(() => (data?.files || []).filter((f) =>
    (!q || f.name.toLowerCase().includes(q.toLowerCase()) || (f.task_title || '').toLowerCase().includes(q.toLowerCase()))
    && (kind === 'all' || kindOf(f.name) === kind)
    && (where !== 'tasks' || f.task_id) && (where !== 'chats' || !f.task_id)
    && (where !== 'mine' || f.user_id === me.id)), [data, q, kind, where, me.id]);
  const total = list.reduce((n, f) => n + f.size, 0);
  return (
    <div className="content files-page">
      <FoldlingDock id="files-shelf" />
      <div className="files-bar">
        <div className="search-box"><Icon name="search" size={14} /><input aria-label="Search files and tasks" placeholder="Search files and tasks" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="seg">{KINDS.map(([k, l]) => <button key={k} aria-pressed={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
        <div className="seg">{[['all', 'Everywhere'], ['tasks', 'On tasks'], ['chats', 'In chats'], ['mine', 'Added by me']].map(([k, l]) => <button key={k} aria-pressed={where === k} className={where === k ? 'on' : ''} onClick={() => setWhere(k)}>{l}</button>)}</div>
      </div>
      {isAdmin && data?.quota > 0 && (
        <div className="storage-line"><span>Team storage: {fmtSize(data.used)} of {fmtSize(data.quota)}</span><span className="pb-track"><i style={{ width: `${Math.min(100, (data.used / data.quota) * 100)}%` }} /></span></div>
      )}
      {data && !list.length && <FoldlingDock id="files-empty" />}
      {data === null ? <div className="skeleton-list">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div> : list.length ? (
        <div className="soft-panel files-list">
          <div className="fl-head"><span>{list.length} {list.length === 1 ? 'file' : 'files'} · {fmtSize(total)}</span></div>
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
                <button className="icon-btn" title="Download" onClick={() => downloadFile(f).catch(() => {})}><Icon name="download" size={14} /></button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="soft-panel empty-art">
          <span className="zero-art"><Icon name="paperclip" size={30} /></span>
          <b>{data.files.length ? 'No files match' : 'No files yet'}</b>
          {data.files.length ? <button className="btn sm" onClick={() => { setQ(''); setKind('all'); setWhere('all'); }}>Clear filters</button> : <span>Attach documents to tasks (open a task → Documents) or send them in Messages. They all collect here.</span>}
        </div>
      )}
      {list.length > 0 && <FoldlingDock id="files-tail" />}
    </div>
  );
}
