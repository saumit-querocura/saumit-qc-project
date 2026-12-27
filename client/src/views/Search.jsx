// Search everything, with filters people can see and change: type, who, where, when, task status.
// Typed shortcuts work too (from:ravi in:everyone after:2026-12-01 is:open) and turn into the same filters.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { timeAgo } from '../lib.js';
import { Avatar, Icon } from '../components/ui.jsx';
import './search.css';
import Art3d from '../components/Art3d.jsx';

export const TYPES = [
  ['all', 'Everything', 'search'], ['messages', 'Messages', 'chat'], ['tasks', 'Tasks', 'checklist'],
  ['pages', 'Notebook pages', 'book'], ['files', 'Files', 'paperclip'], ['people', 'People', 'team'],
];
const WHEN = [['', 'Any time'], ['today', 'Today'], ['7', 'Past 7 days'], ['30', 'Past 30 days'], ['365', 'Past year'], ['custom', 'Choose dates…']];
const STATUS_LABEL = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 864e5));

/** Turn typed shortcuts into filters: from:ravi in:everyone after:2026-12-01 before:… is:open is:done type:tasks */
export function readShortcuts(text, { people = [], chats = [], projects = [] } = {}) {
  const f = {};
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const rest = String(text || '').replace(/(^|\s)(from|in|after|before|is|type|project):("[^"]+"|\S+)/gi, (all, lead, key, raw) => {
    const v = raw.replace(/^"|"$/g, '').replace(/^[@#]/, '');
    const k = key.toLowerCase();
    if (k === 'from') {
      const n = norm(v);
      const u = people.find((p) => norm(p.name) === n) || people.find((p) => norm(p.name.split(' ')[0]) === n) || people.find((p) => norm(p.name).startsWith(n));
      if (u) { f.from = u.id; return lead; }
    }
    if (k === 'in') {
      const n = norm(v);
      const c = chats.find(([, name]) => norm(name) === n) || chats.find(([, name]) => norm(name).startsWith(n));
      if (c) { f.chat = c[0]; return lead; }
      const p = projects.find((x) => norm(x.name) === n) || projects.find((x) => norm(x.name).startsWith(n));
      if (p) { f.project = p.id; return lead; }
    }
    if (k === 'project') {
      const n = norm(v);
      const p = projects.find((x) => norm(x.name) === n) || projects.find((x) => norm(x.name).startsWith(n));
      if (p) { f.project = p.id; return lead; }
    }
    if ((k === 'after' || k === 'before') && /^\d{4}-\d{2}-\d{2}$/.test(v)) { f.when = 'custom'; f[k] = v; return lead; }
    if (k === 'is' && ['open', 'done'].includes(v.toLowerCase())) { f.status = v.toLowerCase(); f.type = f.type || 'tasks'; return lead; }
    if (k === 'type') {
      const t = TYPES.find(([key, label]) => key === v.toLowerCase() || label.toLowerCase().startsWith(v.toLowerCase()));
      if (t) { f.type = t[0]; return lead; }
    }
    return all;
  }).replace(/\s+/g, ' ').trim();
  return { q: rest, filters: f };
}

function Highlight({ text, words }) {
  const parts = useMemo(() => {
    const ws = (words || []).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!ws.length || !text) return [text];
    return String(text).split(new RegExp(`(${ws.join('|')})`, 'gi'));
  }, [text, words]);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

// The underline under the search tabs glides to the tab that was picked, instead of jumping
function useTabGlide(selected) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return undefined;
    const place = () => {
      const on = list.querySelector('[role="tab"][aria-selected="true"]');
      if (!on) { list.classList.remove('has-glide'); return; }
      list.style.setProperty('--glide-x', `${on.offsetLeft}px`);
      list.style.setProperty('--glide-w', `${on.offsetWidth}px`);
      list.classList.add('has-glide');
    };
    place();
    if (typeof ResizeObserver !== 'function') return undefined;
    const watch = new ResizeObserver(place);
    watch.observe(list);
    return () => watch.disconnect();
  });
  const first = useRef(selected);
  useEffect(() => { // a tab picked from far along a narrow tab row slides into view
    if (first.current === selected) return;
    first.current = null;
    ref.current?.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  return ref;
}

export default function Search() {
  const { route, setRoute, setOpenTaskId, users, projects, conversationList, loadConversations, me } = useStore();
  const people = useMemo(() => Object.values(users || {}).filter((u) => u.active !== false && u.active !== 0).sort((a, b) => a.name.localeCompare(b.name)), [users]);
  const projectList = useMemo(() => Object.values(projects || {}).filter((p) => !p.archived), [projects]);
  const chats = useMemo(() => (conversationList || []).map((c) => [c.id, c.kind === 'team' ? (c.name || 'Everyone') : c.name || (c.member_ids || []).filter((id) => id !== me.id).map((id) => users[id]?.name).filter(Boolean).join(', ') || 'Chat']), [conversationList, users, me]);
  const chatName = (id) => chats.find(([cid]) => cid === id)?.[1] || 'a chat';

  const [text, setText] = useState(route.q || '');
  const [q, setQ] = useState(route.q || '');
  const [f, setF] = useState({ type: 'all', from: null, chat: null, project: null, status: null, when: '', after: '', before: '' });
  const tabsRef = useTabGlide(f.type);
  const [data, setData] = useState(null);
  const [more, setMore] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);
  useEffect(() => { loadConversations?.()?.catch?.(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The words are part of the address, so Back returns to these results
  const own = useRef(null);
  useEffect(() => {
    if (q === (route.q || '')) return undefined;
    const t = setTimeout(() => { own.current = q; setRoute({ view: 'search', q }, 'replace'); }, 400);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (route.q === own.current) return; own.current = null; if (route.q != null && route.q !== q) { const r = readShortcuts(route.q, { people, chats, projects: projectList }); setText(r.q); setQ(r.q); setF((x) => ({ ...x, ...r.filters })); } }, [route.q]); // eslint-disable-line react-hooks/exhaustive-deps

  const range = useMemo(() => {
    if (f.when === 'today') return { after: iso(new Date()), before: '' };
    if (['7', '30', '365'].includes(f.when)) return { after: daysAgo(Number(f.when)), before: '' };
    if (f.when === 'custom') return { after: f.after, before: f.before };
    return { after: '', before: '' };
  }, [f.when, f.after, f.before]);
  const params = useMemo(() => {
    const p = { q, type: f.type };
    for (const k of ['from', 'chat', 'project', 'status']) if (f[k]) p[k] = f[k];
    if (range.after) p.after = range.after;
    if (range.before) p.before = range.before;
    return p;
  }, [q, f, range]);
  const anyFilter = !!(f.from || f.chat || f.project || f.status || f.when);

  useEffect(() => {
    if (q.trim().length < 2 && !anyFilter) { setData(null); setMore([]); return undefined; }
    let live = true;
    setLoading(true); setError('');
    const t = setTimeout(() => api(`/search/all?${new URLSearchParams(params)}`).then((d) => { if (live) { setData(d); setMore([]); } })
      .catch((e) => { if (live) setError(e.message); }).finally(() => { if (live) setLoading(false); }), 180);
    return () => { live = false; clearTimeout(t); };
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e) => {
    e?.preventDefault();
    const r = readShortcuts(text, { people, chats, projects: projectList });
    if (Object.keys(r.filters).length) { setF((x) => ({ ...x, ...r.filters })); setText(r.q); }
    setQ(r.q);
  };
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const clear = () => setF({ type: f.type, from: null, chat: null, project: null, status: null, when: '', after: '', before: '' });
  const loadMore = async () => {
    const shown = (data.results[f.type] || []).length + more.length;
    const d = await api(`/search/all?${new URLSearchParams({ ...params, offset: shown })}`).catch(() => null);
    if (d) setMore((m) => [...m, ...(d.results[f.type] || [])]);
  };
  const words = data?.words || [];
  const showChat = ['all', 'messages', 'files'].includes(f.type);
  const showProject = ['all', 'tasks', 'files'].includes(f.type);
  const showStatus = ['all', 'tasks'].includes(f.type);

  const open = (r) => {
    if (r.type === 'message') setRoute({ view: 'messages', id: r.conversation_id });
    else if (r.type === 'task') setOpenTaskId(r.task_id);
    else if (r.type === 'page') setRoute({ view: 'notebooks', id: r.notebook_id, page: r.page_id });
    else if (r.type === 'file') { if (r.task_id) setOpenTaskId(r.task_id); else if (r.conversation_id) setRoute({ view: 'messages', id: r.conversation_id }); }
    else if (r.type === 'person') setRoute({ view: 'person', id: r.user_id });
  };
  const Row = ({ r }) => {
    const who = r.user_id ? users[r.user_id] : null;
    let title, meta, icon;
    if (r.type === 'message') { title = who?.name || 'Former member'; meta = `${r.thread_reply ? 'Thread reply in ' : 'in '}${chatName(r.conversation_id)}`; }
    if (r.type === 'task') { icon = 'checklist'; title = r.title; meta = [STATUS_LABEL[r.status], r.project_id && projects[r.project_id]?.name, r.due_date && `due ${r.due_date}`, (r.assignee_ids || []).map((id) => users[id]?.name).filter(Boolean).join(', ')].filter(Boolean).join(' · '); }
    if (r.type === 'page') { icon = 'book'; title = `${r.icon || '📄'} ${r.title}`; meta = `in ${r.notebook}${who ? ` · edited by ${who.name}` : ''}`; }
    if (r.type === 'file') { icon = 'paperclip'; title = r.name; meta = `${r.task_title ? `on “${r.task_title}”` : `in ${chatName(r.conversation_id)}`}${who ? ` · from ${who.name}` : ''}`; }
    if (r.type === 'person') { title = r.title; meta = r.text || 'Teammate'; }
    return (
      <li>
        <button type="button" className={`sr-row sr-${r.type} ${r.status === 'done' ? 'is-done' : ''}`} onClick={() => open(r)}>
          {r.type === 'message' || r.type === 'person' ? <Avatar user={who || users[r.user_id] || { name: title }} size={30} /> : <span className="sr-ico"><Icon name={icon} size={16} /></span>}
          <span className="sr-main">
            <span className="sr-head"><b><Highlight text={title} words={words} /></b><small>{meta}</small>{r.created_at && r.type !== 'person' && <time dateTime={r.created_at}>{timeAgo(r.created_at)}</time>}</span>
            {r.text && r.type !== 'person' && <span className="sr-text"><Highlight text={r.text} words={words} /></span>}
          </span>
        </button>
      </li>
    );
  };

  const counts = data?.counts || {};
  const total = data?.total || 0;
  return (
    <div className="sr-page">
      <form className="sr-box" onSubmit={submit} role="search">
        <Icon name="search" size={20} />
        <input ref={input} autoFocus type="search" aria-label="Search everything" placeholder="Search messages, tasks, pages, files and people" value={text} maxLength={200}
          onChange={(e) => { setText(e.target.value); if (!/\b(from|in|after|before|is|type|project):/i.test(e.target.value)) setQ(e.target.value); }} />
        <button className="btn primary">Search</button>
      </form>
      <p className="sr-tip">Tip: you can type <code>from:ravi</code>, <code>in:everyone</code>, <code>after:2026-12-01</code> or <code>is:open</code>.</p>

      <div className="sr-tabs" role="tablist" aria-label="What to search" ref={tabsRef}>
        {TYPES.map(([key, label, icon]) => (
          <button key={key} type="button" role="tab" aria-selected={f.type === key} className={f.type === key ? 'on' : ''} onClick={() => set({ type: key })}>
            <Icon name={icon} size={14} /> {label}{data && <span className="sr-count">{key === 'all' ? total : counts[key] || 0}</span>}
          </button>
        ))}
      </div>

      <div className="sr-filters" role="group" aria-label="Filters">
        <label className={`sr-filter ${f.from ? 'on' : ''}`}><span>{f.type === 'tasks' ? 'For or by' : 'From'}</span>
          <select aria-label="From" value={f.from || ''} onChange={(e) => set({ from: Number(e.target.value) || null })}><option value="">Anyone</option>{people.map((u) => <option key={u.id} value={u.id}>{u.id === me.id ? `${u.name} (you)` : u.name}</option>)}</select></label>
        {showChat && <label className={`sr-filter ${f.chat ? 'on' : ''}`}><span>In</span>
          <select aria-label="In chat" value={f.chat || ''} onChange={(e) => set({ chat: Number(e.target.value) || null })}><option value="">Any chat</option>{chats.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
        {showProject && <label className={`sr-filter ${f.project ? 'on' : ''}`}><span>Project</span>
          <select aria-label="Project" value={f.project || ''} onChange={(e) => set({ project: Number(e.target.value) || null })}><option value="">Any project</option>{projectList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        {showStatus && <label className={`sr-filter ${f.status ? 'on' : ''}`}><span>Status</span>
          <select aria-label="Task status" value={f.status || ''} onChange={(e) => set({ status: e.target.value || null })}><option value="">Open or done</option><option value="open">Still open</option><option value="done">Done</option></select></label>}
        <label className={`sr-filter ${f.when ? 'on' : ''}`}><span>When</span>
          <select aria-label="When" value={f.when} onChange={(e) => set({ when: e.target.value })}>{WHEN.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.when === 'custom' && <span className="sr-dates">
          <label>From <input type="date" className="input sm" value={f.after} onChange={(e) => set({ after: e.target.value })} /></label>
          <label>to <input type="date" className="input sm" value={f.before} onChange={(e) => set({ before: e.target.value })} /></label>
        </span>}
        {anyFilter && <button type="button" className="btn ghost sm" onClick={clear}><Icon name="close" size={12} /> Clear filters</button>}
      </div>

      <div className="sr-results" aria-live="polite">
        {error && <p className="sr-empty" role="alert">{error}</p>}
        {!data && !loading && !error && <div className="sr-start">
          <Art3d name="search" />
          <b>Find anything your team has written</b>
          <p>Messages and thread replies, tasks, notebook pages, files and people. Narrow it down with the filters above.</p>
        </div>}
        {loading && !data && <p className="sr-empty" role="status">Searching…</p>}
        {data?.hint && <p className="sr-empty">{data.hint}</p>}
        {data && !data.hint && total === 0 && <div className="sr-start"><Art3d name="search" /><b>Nothing found</b>{data.suggest && <p>Did you mean <button type="button" className="btn sm" onClick={() => set({ q: data.suggest })}>{data.suggest}</button></p>}<p>Try fewer words{anyFilter ? ', or clear the filters' : ''}.</p>{anyFilter && <button className="btn sm" onClick={clear}>Clear filters</button>}</div>}
        {data && f.type === 'all' && TYPES.slice(1).map(([key, label, icon]) => (data.results[key] || []).length > 0 && (
          <section key={key} className="sr-group" aria-label={label}>
            <h3><Icon name={icon} size={14} /> {label} <span className="sr-count">{counts[key]}</span></h3>
            <ul>{data.results[key].map((r) => <Row key={r.id} r={r} />)}</ul>
            {counts[key] > data.results[key].length && <button type="button" className="btn ghost sm sr-all" onClick={() => set({ type: key })}>See all {counts[key]} {label.toLowerCase()} →</button>}
          </section>
        ))}
        {data && f.type !== 'all' && <>
          <ul className="sr-list">{[...(data.results[f.type] || []), ...more].map((r) => <Row key={r.id} r={r} />)}</ul>
          {(counts[f.type] || 0) > (data.results[f.type] || []).length + more.length && <button type="button" className="btn sm sr-more" onClick={loadMore}>Show more</button>}
        </>}
      </div>
    </div>
  );
}
