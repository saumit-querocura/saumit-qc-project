import FoldlingDock from '../components/FoldlingDock.jsx';
// Notebooks: personal, shared with chosen people, or for the whole team.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, uploadFile } from '../api.js';
import { timeAgo } from '../lib.js';
import { Avatar, AvatarStack, Icon, Modal } from '../components/ui.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { COVERS, EMOJI, TEMPLATES } from '../components/noteTemplates.js';
import { DB_TEMPLATES } from '../components/dbTemplates.js';
import { NOTEBOOK_TEMPLATES, pageCount } from '../components/notebookTemplates.js';
import { forgetTemplate } from '../components/pendingTemplate.js';
import { celebrate } from '../celebrate.js';
import { newLock, open as openSealed, seal as sealPage, deriveKey, unlocked } from '../components/pageLock.js';
import './notebook-studio.css';
import Art3d from '../components/Art3d.jsx';

// The editor is large, so it loads the first time a page is opened
const NoteEditor = lazy(() => import('../components/NoteEditor.jsx'));
const loadMarkdown = () => import('../components/NoteEditor.jsx').then((m) => m.toMarkdown);
// Databases load the first time one is opened too
const DatabaseView = lazy(() => import('../components/NotebookDatabase.jsx'));
const RowProperties = lazy(() => import('../components/NotebookDatabase.jsx').then((m) => ({ default: m.RowProperties })));

const VIS = {
  private: { icon: '🔒', label: 'Just me', hint: 'Only you can see it' },
  people: { icon: '👥', label: 'Chosen people', hint: 'You pick who can see or edit' },
  team: { icon: '🌍', label: 'Whole team', hint: 'Everyone in the team' },
};
const coverStyle = (c) => ({ background: COVERS[c] || COVERS.aurora });

export default function Notebooks() {
  const { route, setRoute, subscribe, toast } = useStore();
  const [data, setData] = useState(null);
  const load = useCallback(() => api('/notebooks').then(setData).catch((e) => toast(e.message, 'error')), [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => subscribe((m) => { if (m.type === 'notebook:changed') load(); }), [subscribe, load]);
  // Opened from a notification or search with just a page: find its notebook
  useEffect(() => {
    if (route.page && !route.id) api(`/pages/${route.page}`).then((p) => setRoute({ view: 'notebooks', id: p.notebook_id, page: p.id })).catch(() => { toast('That page was deleted or is no longer shared with you', 'error'); setRoute({ view: 'notebooks' }); });
  }, [route.page, route.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (route.id) return <NotebookView key={route.id} id={route.id} pageId={route.page} reloadList={load} />;
  if (route.page) return <div className="content"><div className="hint">Opening…</div></div>;
  return <NotebookHome data={data} reload={load} />;
}

// ---- home: every notebook you can open ---------------------------------------------------
function NotebookHome({ data, reload }) {
  const { setRoute, users, route } = useStore();
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const query = q.trim().toLowerCase();
  const list = (data?.notebooks || []).filter(n=>(filter==='all' || n.visibility===filter) && (!query || n.title.toLowerCase().includes(query)));
  const byRecent = (a,b) => Date.parse(b.last_edit) - Date.parse(a.last_edit) || b.id - a.id;
  list.sort(sort === 'title' ? (a,b) => a.title.localeCompare(b.title) : sort === 'size' ? (a,b) => b.page_count - a.page_count || byRecent(a,b) : byRecent);
  const recent = (data?.notebooks || []).filter(n => n.recent?.length).sort(byRecent).slice(0,3);
  const counts = { all: data?.notebooks.length || 0, private: 0, people: 0, team: 0 };
  for (const n of data?.notebooks || []) counts[n.visibility]++;
  const open = (id,page) => setRoute({view:'notebooks',id,page});
  return (
    <div className="content nb-home notebook-library">
      {route.template && <UseTemplate key={route.template} slug={route.template} onClose={() => { forgetTemplate(); setRoute({ view: 'notebooks' }); }} onMade={(id) => { forgetTemplate(); reload(); setRoute({ view: 'notebooks', id }); }} />}
      <section className="notebook-library-head" aria-label="Notebook library">
        <span className="notebook-library-mark"><Icon name="book" size={26} /></span>
        <div><h2>A place to write.</h2><span>Private notes, shared ideas and team knowledge.</span></div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <button className="btn primary" onClick={()=>setCreating(true)}><Icon name="plus" size={16} /> New notebook</button>
        </div>
      </section>
      {data?.favourites?.length > 0 && (
        <section className="notebook-favourites" aria-label="Favourite pages">
          <h3><Icon name="star" size={16} /> Favourites</h3>
          <div>{data.favourites.map(p=><button key={p.id} className="nb-fav" onClick={()=>open(p.notebook_id,p.id)}><Icon name="file" size={14} />{p.title || 'Untitled'}</button>)}</div>
        </section>
      )}
      {recent.length > 0 && <section className="notebook-favourites" aria-label="Continue writing">
        <h3><Icon name="edit" size={16} /> Continue writing</h3>
        <div>{recent.map(n => <button className="nb-fav" key={n.id} onClick={() => open(n.id, n.recent[0].id)}>
          <Icon name="file" size={14} />{n.recent[0].title || 'Untitled'} · {n.title}
        </button>)}</div>
      </section>}
      <div className="notebook-library-tools">
        <div className="notebook-filters" role="group" aria-label="Notebook visibility">
          {[['all','All','book'],['private','Just me','lock'],['people','Shared','team'],['team','Team','chat']].map(([k,l,icon])=><button key={k} type="button" aria-pressed={filter===k} onClick={()=>setFilter(k)}><Icon name={icon} size={15} /> {l} <span className="n">{counts[k]}</span></button>)}
        </div>
        <label className="notebook-search"><Icon name="search" size={16} /><input aria-label="Find a notebook…" placeholder="Find a notebook…" value={q} onChange={e=>setQ(e.target.value)} /></label>
      </div>
      <label className="nb-studio-sort">Sort <select className="input sm" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort notebooks">
        <option value="recent">Last edited</option><option value="title">Name A–Z</option><option value="size">Most pages</option>
      </select></label>
      {!data ? <div className="hint" role="status">Loading notebooks…</div> : (
        <div className="nb-grid notebook-volumes">
          {list.map(n=><article key={n.id} className="nb-card notebook-volume">
            <span className="notebook-spine" aria-hidden="true" style={coverStyle(n.cover)} />
            <button className="notebook-open" onClick={()=>open(n.id)}>
              <span className="notebook-volume-icon" aria-hidden="true" data-icon={n.icon} />
              <span className="sr-only">Open notebook </span>
              <span className="notebook-volume-title"><strong>{n.title}</strong><small>{n.page_count} {n.page_count===1 ? 'page' : 'pages'} · edited {timeAgo(n.last_edit)}</small></span>
              <Icon name="chevron" size={16} />
            </button>
            <div className="notebook-volume-access">
              <span><Icon name={n.visibility==='private'?'lock':'team'} size={14} /> {VIS[n.visibility].label}{n.access==='view' ? ' · view only' : ''}</span>
              {n.visibility==='people' && <AvatarStack ids={[n.owner_id,...n.members.map(m=>m.user_id)].filter(u=>users[u])} size={20} max={4} />}
            </div>
            {n.recent?.length > 0 && <div className="notebook-recent">
              {n.recent.slice(0,2).map(p=><button key={p.id} onClick={()=>open(n.id,p.id)}><Icon name="file" size={15} /><span>{p.title || 'Untitled'}</span><Icon name="chevron" size={13} /></button>)}
            </div>}
          </article>)}
          {!list.length && <div className="empty-art nb-empty"><Art3d name={data.notebooks.length ? 'search' : 'notebook'} />
            <b>{data.notebooks.length ? 'No notebooks match.' : 'No notebooks yet'}</b>
            {data.notebooks.length ? <button className="btn sm" onClick={()=>{setQ('');setFilter('all');}}>Clear filters</button> : <><span>Start blank or from a template.</span><button className="btn primary sm" onClick={()=>setCreating(true)}><Icon name="plus" size={14} /> Create your first notebook</button></>}
          </div>}
        </div>
      )}
      <FoldlingDock id="notebook-shelf" />
      {creating && <ShareModal onClose={() => setCreating(false)} onSaved={(nb) => { setCreating(false); reload(); if (!data?.notebooks.length) celebrate(); setRoute({ view: 'notebooks', id: nb.id, page: nb.first_page_id }); }} />}
    </div>
  );
}

// ---- a whole notebook from a template link (/t/<key>) -----------------------------------
function TemplateTree({ pages, depth = 0 }) {
  return <ul className="nb-tpl-tree" style={{ paddingInlineStart: depth ? 18 : 0 }}>
    {pages.map((pg, i) => <li key={i}><span aria-hidden="true">{pg.icon}</span> {pg.title}{pg.children?.length > 0 && <TemplateTree pages={pg.children} depth={depth + 1} />}</li>)}
  </ul>;
}
function UseTemplate({ slug, onClose, onMade }) {
  const { toast } = useStore();
  const tpl = NOTEBOOK_TEMPLATES[slug];
  const [title, setTitle] = useState(tpl?.title || '');
  const [vis, setVis] = useState('private');
  const [made, setMade] = useState(null); // pages created so far, while working
  useEffect(() => { if (!tpl) { toast('That template link isn’t valid. Check the address.', 'error'); onClose(); } }, [tpl]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!tpl) return null;
  const total = pageCount(tpl.pages);
  const create = async () => {
    setMade(0);
    try {
      const [first, ...rest] = tpl.pages;
      const nb = await api('/notebooks', { method: 'POST', body: { title: title.trim() || tpl.title, icon: tpl.icon, cover: tpl.cover, visibility: vis, team_role: 'edit', members: [], first_page: { title: first.title, icon: first.icon, content: first.content } } });
      const id = nb.notebook?.id || nb.id;
      let n = 1; setMade(n);
      // Children go in order under their parent, so the notebook looks exactly like the template
      const add = async (pages, parent) => {
        for (const pg of pages) {
          const out = await api(`/notebooks/${id}/pages`, { method: 'POST', body: { title: pg.title, icon: pg.icon, content: pg.content, parent_id: parent } });
          setMade(++n);
          if (pg.children?.length) await add(pg.children, out.id);
        }
      };
      await add(first.children || [], nb.first_page_id);
      for (const pg of rest) await add([pg], null);
      toast(`${title.trim() || tpl.title} is ready`, 'success');
      onMade(id);
    } catch (e) { toast(e.message, 'error'); setMade(null); }
  };
  const busy = made != null;
  return (
    <Modal title="Start a notebook from a template" onClose={busy ? () => {} : onClose} wide footer={<>
      <button className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={create}>{busy ? `Creating ${made} of ${total} pages…` : 'Create notebook'}</button>
    </>}>
      <div className="nb-tpl-use">
        <div className="nb-form-preview" style={coverStyle(tpl.cover)}><span className="nb-form-emoji" aria-hidden="true">{tpl.icon}</span></div>
        <p className="hint">{tpl.hint} You get your own copy: change anything, and nobody else sees it unless you share it.</p>
        <label className="field">Notebook name<input className="input" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} /></label>
        <div className="field">Who can see it
          <div className="nb-vis-pick">
            {['private', 'team'].map((k) => <button key={k} type="button" className={vis === k ? 'on' : ''} onClick={() => setVis(k)} disabled={busy}><span className="e">{VIS[k].icon}</span><b>{VIS[k].label}</b><small>{VIS[k].hint}</small></button>)}
          </div>
        </div>
        <div className="field">{total} pages<div className="nb-tpl-pages"><TemplateTree pages={tpl.pages} /></div></div>
      </div>
    </Modal>
  );
}

// ---- create / share --------------------------------------------------------------------
function ShareModal({ notebook, onClose, onSaved, onDeleted }) {
  const { userList, me, toast, users } = useStore();
  const editing = !!notebook;
  const [title, setTitle] = useState(notebook?.title || '');
  const [icon, setIcon] = useState(notebook?.icon || EMOJI[(Math.random() * 12) | 0]);
  const [cover, setCover] = useState(notebook?.cover || Object.keys(COVERS)[(Math.random() * 10) | 0]);
  const [vis, setVis] = useState(notebook?.visibility || 'private');
  const [teamRole, setTeamRole] = useState(notebook?.team_role || 'edit');
  const [members, setMembers] = useState(() => Object.fromEntries((notebook?.members || []).map((m) => [m.user_id, m.role])));
  const [tpl, setTpl] = useState('blank');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const people = userList.filter((u) => u.active && u.id !== (notebook?.owner_id ?? me.id) && u.name.toLowerCase().includes(q.toLowerCase()));
  const save = async () => {
    if (vis === 'people' && !Object.keys(members).length) { toast('Choose at least one person, or pick “Just me”', 'error'); return; }
    setBusy(true);
    const body = { title: title.trim() || 'Untitled notebook', icon, cover, visibility: vis, team_role: teamRole, members: Object.entries(members).map(([user_id, role]) => ({ user_id: Number(user_id), role })) };
    try {
      if (editing) { onSaved(await api(`/notebooks/${notebook.id}`, { method: 'PATCH', body })); toast('Sharing updated', 'success'); }
      else {
        const t = TEMPLATES.find((x) => x.key === tpl).make();
        onSaved(await api('/notebooks', { method: 'POST', body: { ...body, first_page: { title: t.title || 'Getting started', icon: TEMPLATES.find((x) => x.key === tpl).icon === '📄' ? null : TEMPLATES.find((x) => x.key === tpl).icon, content: t.content } } }));
      }
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  // Deleting is for good: every page, its history and images go, for everyone it was shared with.
  const remove = async () => {
    const pages = (notebook.pages || []).filter((p) => !p.row_of).length;
    const shared = notebook.visibility !== 'private';
    const ok = await confirmDelete({
      title: 'Delete this notebook?',
      what: `${notebook.icon || '📓'} ${notebook.title || 'Untitled notebook'}`,
      removes: [pages === 1 ? 'Its page, with its history and images' : `All ${pages} pages, with their history and images`, ...(shared ? ['It disappears for everyone it is shared with'] : [])],
      confirmLabel: 'Delete notebook',
    });
    if (!ok) return;
    setBusy(true);
    try { await api(`/notebooks/${notebook.id}`, { method: 'DELETE' }); toast('Notebook deleted', 'success'); onDeleted(); }
    catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  return (
    <Modal title={editing ? 'Notebook settings' : 'New notebook'} onClose={onClose} wide footer={<>
      {editing && onDeleted && (notebook.can_manage || notebook.access === 'owner') && <button className="btn danger nb-delete" disabled={busy} onClick={remove}><Icon name="trash" size={14} /> Delete notebook</button>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : editing ? 'Save' : 'Create notebook'}</button>
    </>}>
      <div className="nb-form">
        <div className="nb-form-preview" style={coverStyle(cover)}>
          <button className="nb-form-emoji" onClick={() => setEmojiOpen(!emojiOpen)} title="Choose an icon">{icon}</button>
          {emojiOpen && <EmojiGrid onPick={(e) => { setIcon(e); setEmojiOpen(false); }} />}
        </div>
        <input autoFocus className="input nb-title-input" placeholder="Notebook name, e.g. Team handbook" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <div className="field">Cover
          <div className="nb-covers">
            {Object.keys(COVERS).filter((c) => c !== 'none').map((c) => <button key={c} className={`nb-cover-sw ${cover === c ? 'on' : ''}`} style={coverStyle(c)} title={c} aria-label={`${c} cover`} onClick={() => setCover(c)} />)}
            <button className="nb-cover-sw dice" title="Surprise me" aria-label="Random cover and icon" onClick={() => { const k = Object.keys(COVERS).filter((c) => c !== 'none'); setCover(k[(Math.random() * k.length) | 0]); setIcon(EMOJI[(Math.random() * EMOJI.length) | 0]); }}>🎲</button>
          </div>
        </div>
        <div className="field">Who can see it
          <div className="nb-vis-pick">
            {Object.entries(VIS).map(([k, v]) => (
              <button key={k} className={vis === k ? 'on' : ''} onClick={() => setVis(k)} disabled={editing && notebook.access !== 'owner' && !notebook.can_manage}>
                <span className="e">{v.icon}</span><b>{v.label}</b><small>{v.hint}</small>
              </button>
            ))}
          </div>
        </div>
        {vis === 'team' && (
          <label className="field">Team members can
            <select className="select" value={teamRole} onChange={(e) => setTeamRole(e.target.value)}>
              <option value="edit">Edit pages</option>
              <option value="view">Only read (people you add below can edit)</option>
            </select>
          </label>
        )}
        {(vis === 'people' || (vis === 'team' && teamRole === 'view')) && (
          <div className="field">{vis === 'people' ? 'People' : 'People who can edit'}
            <input className="input sm" placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="nb-people">
              {people.map((u) => {
                const role = members[u.id];
                return (
                  <div key={u.id} className={`nb-person ${role ? 'on' : ''}`}>
                    <label><input type="checkbox" checked={!!role} onChange={(e) => setMembers((m) => { const n = { ...m }; if (e.target.checked) n[u.id] = 'edit'; else delete n[u.id]; return n; })} />
                      <Avatar user={u} size={24} /><span>{u.name}<small>{u.title || ''}</small></span></label>
                    {role && vis === 'people' && (
                      <select className="select sm" value={role} onChange={(e) => setMembers((m) => ({ ...m, [u.id]: e.target.value }))} aria-label={`${u.name} can`}>
                        <option value="edit">Can edit</option><option value="view">Can view</option>
                      </select>
                    )}
                  </div>
                );
              })}
              {!people.length && <div className="hint">Nobody else matches.</div>}
            </div>
            {vis === 'people' && <small className="hint">{Object.keys(members).length} chosen · {Object.keys(members).map((id) => users[id]?.name.split(' ')[0]).filter(Boolean).join(', ')}</small>}
          </div>
        )}
        {!editing && (
          <div className="field">First page
            <div className="nb-templates">
              {TEMPLATES.map((t) => <button key={t.key} className={tpl === t.key ? 'on' : ''} onClick={() => setTpl(t.key)}><span className="e">{t.icon}</span><b>{t.name}</b><small>{t.hint}</small></button>)}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function EmojiGrid({ onPick, onRemove }) {
  return (
    <div className="nb-emoji-grid" onMouseDown={(e) => e.stopPropagation()}>
      {EMOJI.map((e) => <button key={e} type="button" onClick={() => onPick(e)}>{e}</button>)}
      {onRemove && <button type="button" className="rm" onClick={onRemove}>Remove</button>}
    </div>
  );
}

// ---- one notebook: page tree + page --------------------------------------------------------
function buildTree(pages) {
  // Database rows are pages too, but they are listed inside their database rather than in the tree
  const by = new Map(pages.filter((p) => !p.row_of).map((p) => [p.id, { ...p, children: [] }]));
  const roots = [];
  for (const p of by.values()) (p.parent_id && by.has(p.parent_id) ? by.get(p.parent_id).children : roots).push(p);
  const sort = (l) => { l.sort((a, b) => a.position - b.position || a.id - b.id); l.forEach((x) => sort(x.children)); return l; };
  return sort(roots);
}

function NotebookView({ id, pageId, reloadList }) {
  const { setRoute, subscribe, toast, users } = useStore();
  const [nb, setNb] = useState(null);
  const [share, setShare] = useState(false);
  const [newPage, setNewPage] = useState(null); // parent id (or 0) while choosing a template
  const narrow = () => typeof window !== 'undefined' && window.innerWidth <= 860;
  const [treeOpen, setTreeOpen] = useState(() => !narrow());
  const [pageQuery, setPageQuery] = useState('');
  const [writing, setWriting] = useState(false);
  const showTree = treeOpen && !writing;
  useEffect(() => {
    const layout=window.matchMedia('(max-width:860px)');
    const resize=e=>setTreeOpen(!e.matches);
    layout.addEventListener('change',resize);
    return ()=>layout.removeEventListener('change',resize);
  },[]);
  const load = useCallback(() => api(`/notebooks/${id}`).then(setNb).catch(() => { toast('That notebook was deleted or is no longer shared with you', 'error'); setRoute({ view: 'notebooks' }); }), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => subscribe((m) => {
    if (m.type === 'notebook:changed' && m.payload?.id === id) load();
    if (m.type === 'notebook:page' && m.payload?.notebook_id === id) setNb((x) => x && { ...x, pages: x.pages.map((p) => (p.id === m.payload.id ? { ...p, title: m.payload.title, icon: m.payload.icon, updated_at: new Date().toISOString(), updated_by: m.payload.by } : p)) });
  }), [subscribe, id, load]);
  const tree = useMemo(() => buildTree(nb?.pages || []), [nb]);
  // A page made a moment ago elsewhere (a database row, a [[new page]]) may not be in the list yet: look once more
  const recheck = useRef(null);
  const missing = !!(nb && pageId && !nb.pages.some((p) => p.id === pageId));
  useEffect(() => { if (missing && recheck.current !== pageId) { recheck.current = pageId; load(); } }, [missing, pageId]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = missing && recheck.current !== pageId;
  const current = pageId && (nb?.pages.some((p) => p.id === pageId) || waiting) ? pageId : tree[0]?.id;
  useEffect(() => { if (nb && current && current !== pageId && !waiting) setRoute({ view: 'notebooks', id, page: current }); }, [nb, current, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!nb) return <div className="content"><div className="hint">Opening notebook…</div></div>;
  const canEdit = nb.access === 'owner' || nb.access === 'edit';
  const open = (pid) => { setRoute({ view: 'notebooks', id, page: pid }); if (narrow()) setTreeOpen(false); };
  const addPage = async (parent, tpl) => {
    const t = TEMPLATES.find((x) => x.key === tpl).make();
    try {
      const p = await api(`/notebooks/${id}/pages`, { method: 'POST', body: { title: t.title, content: t.content, parent_id: parent || null, icon: tpl === 'blank' ? null : TEMPLATES.find((x) => x.key === tpl).icon } });
      await load(); open(p.id);
    } catch (e) { toast(e.message, 'error'); }
    setNewPage(null);
  };
  const addDatabase = async (parent, key) => {
    const t = DB_TEMPLATES.find((x) => x.key === key);
    const d = t.make();
    try {
      const p = await api(`/notebooks/${id}/pages`, { method: 'POST', body: { kind: 'database', title: d.title, icon: t.icon, schema: d.schema, rows: d.rows, parent_id: parent || null } });
      await load(); open(p.id);
    } catch (e) { toast(e.message, 'error'); }
    setNewPage(null);
  };
  const treeCurrent = nb.pages.find((p) => p.id === current)?.row_of || current;
  const move = async (pid, body) => { try { await api(`/pages/${pid}/move`, { method: 'POST', body }); load(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className={`nb-shell notebook-desk ${showTree ? '' : 'tree-closed'} ${writing ? 'notebook-writing' : ''}`}>
      <aside className="nb-tree" id="notebook-pages">
        <button className="nb-back" onClick={() => setRoute({ view: 'notebooks' })}><Icon name="left" size={13} /> All notebooks</button>
        <div className="nb-tree-head">
          <span className="notebook-spine" aria-hidden="true" style={coverStyle(nb.cover)} />
          <span className="nb-emoji sm">{nb.icon}</span>
          <div><b title={nb.title}>{nb.title}</b><small>{VIS[nb.visibility].icon} {VIS[nb.visibility].label}{nb.access === 'view' ? ' · view only' : ''}</small></div>
        </div>
        <div className="nb-tree-actions">
          {canEdit && <button className="btn sm primary" onClick={() => setNewPage(0)}><Icon name="plus" size={13} /> Page</button>}
          <button className="btn sm" onClick={() => setShare(true)} title="Sharing and look"><Icon name="team" size={13} /> {nb.can_manage ? 'Share' : 'People'}</button>
        </div>
        <label className="nb-find-pages"><Icon name="search" size={16} /><input className="input sm" aria-label="Find a page in this notebook" type="search"
          placeholder="Find a page…" value={pageQuery} onChange={e => setPageQuery(e.target.value)} /></label>
        {pageQuery.trim() ? <div className="nb-pages nb-page-results" aria-label="Matching pages">
          {nb.pages.filter(p => (p.title || 'Untitled').toLocaleLowerCase().includes(pageQuery.trim().toLocaleLowerCase())).map(p =>
            <button key={p.id} type="button" aria-current={current === p.id ? 'page' : undefined} onClick={() => open(p.id)}>
              <span aria-hidden="true">{p.icon || '📄'}</span><span>{p.title || 'Untitled'}</span>
            </button>)}
          {!nb.pages.some(p => (p.title || 'Untitled').toLocaleLowerCase().includes(pageQuery.trim().toLocaleLowerCase())) &&
            <p className="hint" role="status">No matching page titles.</p>}
        </div> : <div className="nb-pages" role="tree">
          {tree.map((p) => <TreeItem key={p.id} p={p} depth={0} current={treeCurrent} open={open} canEdit={canEdit} onAdd={(pid) => setNewPage(pid)} onMove={move} />)}
        </div>}
        {nb.visibility !== 'private' && (
          <div className="nb-tree-people">
            {nb.owner_id && users[nb.owner_id] && <Avatar user={users[nb.owner_id]} size={22} />}
            {nb.members.slice(0, 6).map((m) => users[m.user_id] && <Avatar key={m.user_id} user={users[m.user_id]} size={22} />)}
            {nb.visibility === 'team' && <span className="hint">Everyone in the team</span>}
          </div>
        )}
      </aside>
      {!writing && <button className="nb-tree-toggle" onClick={()=>setTreeOpen(!treeOpen)} title={treeOpen?'Hide pages':'Show pages'} aria-label={treeOpen?'Hide the page list':'Show the page list'} aria-expanded={treeOpen} aria-controls="notebook-pages"><Icon name={treeOpen?'left':'list'} size={15} /><span className="nb-toggle-label">{treeOpen?(narrow()&&current?'Back to the page':'Hide pages'):`Pages · ${nb.pages.filter((p) => !p.row_of).length}`}</span></button>}
      <div className="nb-main">
        {current ? <PageView key={current} id={current} nb={nb} canEdit={canEdit} writing={writing} toggleWriting={()=>setWriting(v=>!v)} reloadNb={load} onDeleted={()=>{load();setRoute({view:'notebooks',id});}} /> : <div className="hint">No pages yet.</div>}
      </div>
      {share && <ShareModal notebook={nb} onClose={() => setShare(false)} onSaved={() => { setShare(false); load(); reloadList(); }} onDeleted={() => { setShare(false); reloadList(); setRoute({ view: 'notebooks' }); }} />}
      {newPage != null && (
        <Modal title={newPage ? 'New page inside this page' : 'New page'} onClose={() => setNewPage(null)} wide>
          <div className="nb-templates">
            {TEMPLATES.map((t) => <button key={t.key} onClick={() => addPage(newPage, t.key)}><span className="e">{t.icon}</span><b>{t.name}</b><small>{t.hint}</small></button>)}
          </div>
          <h3 className="nb-templates-sub">Databases: pages with properties, as a table, board, list, gallery or calendar</h3>
          <div className="nb-templates nb-db-templates">
            {DB_TEMPLATES.map((t) => <button key={t.key} onClick={() => addDatabase(newPage, t.key)}><span className="e">{t.icon}</span><b>{t.name}</b><small>{t.hint}</small></button>)}
          </div>
        </Modal>
      )}
    </div>
  );
}

function TreeItem({ p, depth, current, open, canEdit, onAdd, onMove }) {
  const [expanded, setExpanded] = useState(true);
  const [drop, setDrop] = useState(null); // 'before' | 'inside' | 'after'
  const zone = (e) => { const r = e.currentTarget.getBoundingClientRect(); const y = (e.clientY - r.top) / r.height; return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside'; };
  return (
    <div role="treeitem" aria-expanded={p.children.length ? expanded : undefined} aria-selected={p.id === current}>
      <div className={`nb-page ${p.id === current ? 'on' : ''} ${drop ? `drop-${drop}` : ''}`} style={{ paddingLeft: 8 + depth * 14 }}
        draggable={canEdit} onDragStart={(e) => { e.dataTransfer.setData('text/x-nb-page', String(p.id)); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('text/x-nb-page')) { e.preventDefault(); setDrop(zone(e)); } }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault(); setDrop(null);
          const from = Number(e.dataTransfer.getData('text/x-nb-page'));
          if (!from || from === p.id) return;
          const z = zone(e);
          if (z === 'inside') onMove(from, { parent_id: p.id });
          else onMove(from, { parent_id: p.parent_id, position: p.position + (z === 'before' ? -0.5 : 0.5) });
        }}
        onClick={() => open(p.id)}>
        <button className={`nb-caret ${p.children.length ? '' : 'none'}`} onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }} aria-label={expanded ? 'Collapse' : 'Expand'}><Icon name={expanded ? 'down' : 'chevron'} size={10} /></button>
        <span className="nb-page-icon">{p.icon || (p.kind === 'database' ? '🗂️' : '📄')}</span>{p.locked && <span className="nb-lock-mini" title="Locked">🔒</span>}
        <span className="nb-page-title">{p.title || 'Untitled'}</span>
        {canEdit && <button className="nb-page-add" title="Add a page inside" aria-label="Add a page inside" onClick={(e) => { e.stopPropagation(); onAdd(p.id); }}><Icon name="plus" size={11} /></button>}
      </div>
      {expanded && p.children.map((c) => <TreeItem key={c.id} p={c} depth={depth + 1} current={current} open={open} canEdit={canEdit} onAdd={onAdd} onMove={onMove} />)}
    </div>
  );
}

// ---- a page ---------------------------------------------------------------------------------
const STYLES = { default: 'Default', serif: 'Serif', mono: 'Mono', hand: 'Playful' };
function PageView({ id, nb, canEdit, writing, toggleWriting, reloadNb, onDeleted }) {
  const { users, userList, me, toast, subscribe, createTask, setOpenTaskId, setRoute } = useStore();
  const [page, setPage] = useState(null);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('saved'); // saving | saved | error | conflict
  const [conflict, setConflict] = useState(null);
  const [remote, setRemote] = useState(null); // someone else saved while I had unsaved changes
  const [iconOpen, setIconOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [words, setWords] = useState(0);
  const [toc, setToc] = useState([]);
  const [pageStyle, setPageStyle] = useState(() => { try { return localStorage.getItem(`qc.nbstyle.${id}`) || 'default'; } catch { return 'default'; } });
  const [wide, setWide] = useState(() => { try { return localStorage.getItem('qc.nbwide') === '1'; } catch { return false; } });
  const ed = useRef(null);
  const pending = useRef(null); // { content?, title? } not yet saved
  const version = useRef(0);
  const timer = useRef(null);
  const lastLocal = useRef(0);
  const checkAll = useRef(null);

  const [lockModal, setLockModal] = useState(false);
  // A locked page is opened here with the key unlocked in this window, or waits for the passphrase
  const load = useCallback(async () => {
    const p = await api(`/pages/${id}`);
    version.current = p.version;
    if (p.lock) {
      const k = unlocked.get(id);
      p.needsUnlock = true;
      if (k) { try { p.content = await openSealed(k.key, p.lock); p.needsUnlock = false; } catch { unlocked.delete(id); } }
    }
    setPage(p); setTitle(p.title);
    return p;
  }, [id]);
  useEffect(() => { load().catch(() => onDeleted()); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback(async (force = false) => {
    clearTimeout(timer.current);
    const body = pending.current;
    if (!body) return;
    pending.current = null;
    setStatus('saving');
    try {
      // Locked page: seal it in the browser; the readable text never leaves this device
      let send = body;
      const k = unlocked.get(id);
      if (body.content && k) { const { content, ...rest } = body; send = { ...rest, locked: await sealPage(k, content) }; }
      const out = await api(`/pages/${id}`, { method: 'PATCH', body: { ...send, ...(force ? {} : { base_version: version.current }) } });
      version.current = out.version;
      setPage((p) => ({ ...p, ...out, content: p?.content, needsUnlock: false }));
      setStatus(pending.current ? 'saving' : 'saved');
      if (body.title !== undefined) reloadNb();
    } catch (e) {
      if (e.status === 409) { pending.current = { ...body, ...(pending.current || {}) }; setConflict(e.data?.page || true); setStatus('conflict'); return; }
      pending.current = { ...body, ...(pending.current || {}) };
      setStatus('error');
      timer.current = setTimeout(() => flush(), 5000);
    }
  }, [id, reloadNb]);
  const queue = (patch) => {
    pending.current = { ...(pending.current || {}), ...patch };
    lastLocal.current = Date.now();
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 700);
  };
  // Save before leaving the page or closing the window
  useEffect(() => {
    const bye = () => { if (pending.current) flush(); };
    window.addEventListener('beforeunload', bye);
    return () => { window.removeEventListener('beforeunload', bye); bye(); };
  }, [flush]);

  // Someone else saved this page
  useEffect(() => subscribe((m) => {
    if (m.type !== 'notebook:page' || m.payload?.id !== id || m.payload.version <= version.current) return;
    const who = users[m.payload.by]?.name.split(' ')[0] || 'Someone';
    if (!pending.current && Date.now() - lastLocal.current > 4000) {
      load().then((p) => { ed.current?.setContent(p.content); toast(`${who} updated this page`); }).catch(() => {});
    } else setRemote(who);
  }), [subscribe, id, users, load, toast]);

  // When someone else edited while I was typing: pick up their changes as soon as I pause
  useEffect(() => {
    if (!remote) return undefined;
    const iv = setInterval(() => {
      if (pending.current || Date.now() - lastLocal.current < 4000) return;
      load().then((p) => { ed.current?.setContent(p.content); setRemote(null); }).catch(() => {});
    }, 1000);
    return () => clearInterval(iv);
  }, [remote, load]);

  const onChange = (json) => {
    queue({ content: json });
    setWords(ed.current?.words() || 0);
    setToc(headingsOf(json));
    // A little cheer when every checkbox on the page is ticked
    const boxes = countChecks(json);
    if (boxes.total >= 3 && boxes.done === boxes.total && checkAll.current !== true) celebrate();
    checkAll.current = boxes.total > 0 && boxes.done === boxes.total;
  };
  useEffect(() => { if (page) { setToc(headingsOf(page.content)); const b = countChecks(page.content); checkAll.current = b.total > 0 && b.done === b.total; } }, [page?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!page) return <div className="hint" style={{ padding: 30 }}>Loading page…</div>;
  if (page.needsUnlock) return <UnlockPage page={page} onUnlocked={(k, doc) => { unlocked.set(id, k); setPage({ ...page, content: doc, needsUnlock: false }); }} />;
  const lockNow = async () => { await flush(); unlocked.delete(id); setPage(null); load().catch(() => {}); };
  const removeLock = async () => {
    try {
      await flush();
      const out = await api(`/pages/${id}`, { method: 'PATCH', body: { locked: null, content: ed.current?.editor?.getJSON() || page.content, base_version: version.current } });
      unlocked.delete(id); version.current = out.version; setPage({ ...page, ...out, content: page.content }); reloadNb();
      toast('The lock was removed. The page is readable by everyone who can open this notebook.');
    } catch (e) { toast(e.message, 'error'); }
  };
  const setIcon = (icon) => { setPage({ ...page, icon }); setIconOpen(false); api(`/pages/${id}`, { method: 'PATCH', body: { icon } }).then(reloadNb).catch((e) => toast(e.message, 'error')); };
  const setCover = (cover) => { setPage({ ...page, cover }); api(`/pages/${id}`, { method: 'PATCH', body: { cover } }).catch((e) => toast(e.message, 'error')); };
  const exportMd = async () => {
    const md = (await loadMarkdown())(title, ed.current?.editor?.getJSON() || page.content);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = `${(title || 'page').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80)}.md`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copyLink = () => { navigator.clipboard?.writeText(`${nb.title} › ${title || 'Untitled'} (in Agram: Notebooks)`); toast('Page name copied. Teammates with access find it with Ctrl K'); };
  const del = async () => {
    const kids = nb.pages.filter((p) => p.parent_id === id).length;
    if (!(await confirmDelete({ title: 'Delete this page?', what: `“${title || 'Untitled'}”`, removes: [kids && `${kids} page${kids === 1 ? '' : 's'} inside it`, 'its history and images'].filter(Boolean) }))) return;
    try { await api(`/pages/${id}`, { method: 'DELETE' }); pending.current = null; onDeleted(); } catch (e) { toast(e.message, 'error'); }
  };
  const duplicate = async () => { try { const p = await api(`/pages/${id}/duplicate`, { method: 'POST' }); await reloadNb(); toast('Page duplicated'); window.__setRoute?.({ view: 'notebooks', id: nb.id, page: p.id }); } catch (e) { toast(e.message, 'error'); } };
  const fav = async () => { const r = await api(`/pages/${id}/favourite`, { method: 'POST' }); setPage({ ...page, favourite: r.favourite }); toast(r.favourite ? 'Added to favourites ⭐' : 'Removed from favourites'); };
  const makeTask = async (text) => {
    try {
      const t = await createTask({ title: text.slice(0, 140), description: `From the notebook page “${title || 'Untitled'}” (${nb.title}):\n\n${text}`, assignee_ids: [me.id] });
      toast('Task created', 'success'); if (t?.id) setOpenTaskId(t.id);
    } catch (e) { toast(e.message, 'error'); }
  };
  // [[New page]] and /Sub-page or /Database make a page inside this one
  const createPage = async (kind, name = '', inside = true) => {
    try {
      const body = kind === 'database'
        ? (() => { const d = DB_TEMPLATES[0].make(); return { kind: 'database', title: name || 'Untitled database', icon: '🗂️', schema: d.schema, rows: d.rows }; })()
        : { title: name || 'Untitled' };
      const p = await api(`/notebooks/${nb.id}/pages`, { method: 'POST', body: { ...body, parent_id: inside ? id : page.parent_id || null } });
      reloadNb();
      toast(kind === 'database' ? 'Database added. Open it from the link.' : `Page “${p.title || 'Untitled'}” made`, 'success');
      return p;
    } catch (e) { toast(e.message, 'error'); return null; }
  };
  const editedBy = users[page.updated_by];
  const isDb = page.kind === 'database';
  const openPage = (pid) => setRoute({ view: 'notebooks', id: nb.id, page: pid });
  const coverKey = page.cover;
  return (
    <article className={`nb-page-view style-${pageStyle} ${wide ? 'wide' : ''} ${isDb ? 'is-database' : ''}`}>
      {coverKey && coverKey !== 'none' && (
        <div className="nb-page-cover" style={coverStyle(coverKey)}>
          {canEdit && <span className="nb-cover-tools">{Object.keys(COVERS).filter((c) => c !== 'none').map((c) => <button key={c} className="nb-cover-sw xs" style={coverStyle(c)} aria-label={`${c} cover`} onClick={() => setCover(c)} />)}<button className="btn sm" onClick={() => setCover(null)}>Remove cover</button></span>}
        </div>
      )}
      <div className="nb-page-inner">
        <div className="nb-page-top">
          <span className="nb-crumbs" title={nb.title}>{nb.icon} {nb.title}{page.database ? <> › <button type="button" className="nb-crumb-link" onClick={() => openPage(page.database.id)}>{page.database.icon || '🗂️'} {page.database.title || 'Untitled database'}</button></> : page.parent_id && nb.pages.find((p) => p.id === page.parent_id) ? ` › ${nb.pages.find((p) => p.id === page.parent_id).title || 'Untitled'}` : ''}</span>
          <span className={`nb-save s-${status}`} role="status">{{ saving: 'Saving…', saved: canEdit ? '✓ Saved' : 'View only', error: 'Offline: will save when back', conflict: 'Not saved: see above' }[status]}</span>
          <span className="spacer" />
          <button type="button" className="icon-btn notebook-writing-toggle" title={writing?'Exit writing view':'Writing view'} aria-label="Writing view" aria-pressed={writing} onClick={toggleWriting}><Icon name={writing?'shrink':'expand'} size={16} /><span>{writing?'Done':'Focus'}</span></button>
          <div className="notebook-page-secondary">
          {toc.length >= 2 && <Contents toc={toc} />}
          <button className={`icon-btn ${page.favourite ? 'fav-on' : ''}`} title={page.favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={fav}>{page.favourite ? '★' : '☆'}</button>
          {page.lock ? <span className="nb-locked-tag" title="End-to-end encrypted with a passphrase">🔒 Locked</span> : <button className="icon-btn" title="Page history" aria-label="Page history" onClick={() => setHistory({ version: version.current })}><Icon name="clock" size={15} /></button>}
          <PageMenu canEdit={canEdit} style={pageStyle} setStyle={(s) => { setPageStyle(s); try { localStorage.setItem(`qc.nbstyle.${id}`, s); } catch { /* ignore */ } }}
            wide={wide} setWide={(w) => { setWide(w); try { localStorage.setItem('qc.nbwide', w ? '1' : '0'); } catch { /* ignore */ } }}
            hasCover={coverKey && coverKey !== 'none'} addCover={() => setCover(Object.keys(COVERS)[(Math.random() * 10) | 0])}
            onExport={exportMd} onPrint={() => window.print()} onDuplicate={duplicate} onDelete={del} onCopy={copyLink}
            locked={!!page.lock} onLock={() => setLockModal(true)} onLockNow={lockNow} onUnlockForGood={removeLock} />
          </div>
        </div>
        {conflict && (
          <div className="nb-banner warn">
            <b>{users[conflict.updated_by]?.name.split(' ')[0] || 'Someone'} changed this page while you were editing.</b>
            <span>
              <button className="btn sm" onClick={async () => { pending.current = null; const p = await load(); ed.current?.setContent(p.content); setConflict(null); setStatus('saved'); }}>Load their version</button>
              <button className="btn sm primary" onClick={() => { setConflict(null); flush(true); }}>Keep mine</button>
            </span>
          </div>
        )}
        {remote && !conflict && (
          <div className="nb-banner">
            <b>{remote} just edited this page.</b>
            <button className="btn sm" onClick={async () => { await flush(); const p = await load(); ed.current?.setContent(p.content); setRemote(null); }}>Show the latest</button>
            <button className="icon-btn" onClick={() => setRemote(null)} aria-label="Dismiss"><Icon name="close" size={12} /></button>
          </div>
        )}
        <div className="nb-head">
          <span className="nb-icon-wrap">
            {(page.icon || canEdit) && <button className={`nb-page-emoji ${page.icon ? '' : 'empty'}`} disabled={!canEdit} onClick={() => setIconOpen(!iconOpen)} title="Choose an icon">{page.icon || <Icon name="sparkle" size={17} />}</button>}
            {iconOpen && <EmojiGrid onPick={setIcon} onRemove={page.icon ? () => setIcon(null) : null} />}
          </span>
          <h1 className="sr-only">{title || 'Untitled page'}</h1>
          <textarea className="nb-title" rows={1} placeholder="Untitled" value={title} readOnly={!canEdit} maxLength={140}
            ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }}
            onChange={(e) => { setTitle(e.target.value.replace(/\n/g, '')); queue({ title: e.target.value.replace(/\n/g, '') }); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ed.current?.editor?.commands.focus('start'); } }} aria-label="Page title" />
          <div className="nb-meta">
            {editedBy && <><Avatar user={editedBy} size={18} /><span>{editedBy.id === me.id ? 'Edited by you' : `Edited by ${editedBy.name.split(' ')[0]}`}</span><span>{`· ${timeAgo(page.updated_at)}`}</span></>}
            {isDb ? <span>· Database</span> : <span>{`· ${words || page.words} words · ${Math.max(1, Math.round((words || page.words) / 220))} min read`}</span>}
          </div>
        </div>
        {page.database && !page.lock && <Suspense fallback={null}><RowProperties page={page} database={page.database} canEdit={canEdit} onOpenDatabase={() => openPage(page.database.id)} /></Suspense>}
        {isDb ? <Suspense fallback={<div className="hint">Loading the database…</div>}><DatabaseView page={page} canEdit={canEdit} openRow={openPage} /></Suspense> : <Suspense fallback={<div className="hint">Loading the editor…</div>}>
          <NoteEditor ref={(r) => { ed.current = r; if (r && !words) setTimeout(() => setWords(r.words()), 0); }} content={page.content} editable={canEdit} people={userList} onChange={onChange} onMakeTask={canEdit ? makeTask : null}
            pages={nb.pages} pageId={id} onOpenPage={(pid) => { flush(); openPage(pid); }} onCreatePage={canEdit && !page.lock ? createPage : null}
            onUpload={async (file) => { try { const r = await uploadFile(`/pages/${id}/images`, file); return r.id; } catch (e) { toast(e.message, 'error'); return null; } }} />
        </Suspense>}
        {page.backlinks?.length > 0 && (
          <section className="nb-backlinks" aria-label="Pages that link here">
            <h2>Linked from {page.backlinks.length} {page.backlinks.length === 1 ? 'page' : 'pages'}</h2>
            <div>{page.backlinks.map((b) => <button key={b.id} type="button" onClick={() => openPage(b.id)}><span aria-hidden="true">{b.icon || '📄'}</span>{b.title || 'Untitled'}</button>)}</div>
          </section>
        )}
      </div>
      {lockModal && <LockModal onClose={() => setLockModal(false)} onLock={async (pass, hint) => {
        await flush();
        const k = await newLock(pass, hint);
        const sealed = await sealPage(k, ed.current?.editor?.getJSON() || page.content);
        const out = await api(`/pages/${id}`, { method: 'PATCH', body: { locked: sealed, base_version: version.current } });
        unlocked.set(id, k); version.current = out.version;
        setPage({ ...page, ...out, content: page.content, needsUnlock: false }); setLockModal(false); reloadNb();
        toast('🔒 Page locked. Only people who know the passphrase can read it.', 'success');
      }} />}
      {history && <HistoryModal id={id} onClose={() => setHistory(false)} canEdit={canEdit} baseVersion={history.version}
        ready={status === 'saved' && !remote && !conflict && !pending.current && history.version === version.current} onRestored={(p) => { version.current = p.version; setPage(p); setTitle(p.title); ed.current?.setContent(p.content); setHistory(false); toast('Earlier version restored. You can undo this in history too', 'success'); }} />}
    </article>
  );
}

function Contents({ toc }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <span className="nb-menu" ref={ref}>
      <button className="btn ghost sm" onClick={() => setOpen(!open)} title="Jump to a section"><Icon name="list" size={13} /> Contents</button>
      {open && (
        <nav className="nb-menu-pop nb-toc" aria-label="On this page">
          <div className="nb-pop-h">On this page</div>
          {toc.map((h, i) => <button key={i} className={`l${h.level}`} onClick={() => { setOpen(false); document.querySelectorAll('.nb-prose h1, .nb-prose h2, .nb-prose h3')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{h.text}</button>)}
        </nav>
      )}
    </span>
  );
}

/** Ask for the passphrase of a locked page and open it here in the browser. */
function UnlockPage({ page, onUnlocked }) {
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const key = await deriveKey(pass, page.lock.salt, page.lock.iter);
      const doc = await openSealed(key, page.lock);
      onUnlocked({ key, salt: page.lock.salt, iter: page.lock.iter, hint: page.lock.hint }, doc);
    } catch { setErr('That passphrase is not right.'); } finally { setBusy(false); }
  };
  return (
    <div className="nb-unlock">
      <form className="nb-unlock-card" onSubmit={go}>
        <div className="nb-unlock-ico">🔒</div>
        <h2>{page.icon ? `${page.icon} ` : ''}{page.title || 'Untitled'}</h2>
        <p className="hint">This page is end-to-end encrypted. Enter its passphrase to read it. It is opened here on your device; the server can't read it.</p>
        {page.lock.hint && <p className="hint">Hint: <i>{page.lock.hint}</i></p>}
        <input className="input" type="password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase" aria-label="Passphrase" autoComplete="off" />
        {err && <div className="error-text">{err}</div>}
        <button className="btn primary" disabled={busy || !pass}>{busy ? 'Opening…' : 'Unlock'}</button>
      </form>
    </div>
  );
}

function LockModal({ onClose, onLock }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [hint, setHint] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const problem = a.length < 8 ? 'Use at least 8 characters (a few words is best)' : a !== b ? 'The two passphrases are different' : hint && a.toLowerCase().includes(hint.toLowerCase()) ? "The hint can't contain the passphrase" : null;
  return (
    <Modal title="🔒 Lock this page" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!!problem || !ok || busy} onClick={async () => { setBusy(true); setErr(''); try { await onLock(a, hint); } catch (e) { setErr(e.message); setBusy(false); } }}>{busy ? 'Locking…' : 'Lock page'}</button>
    </>}>
      <p className="hint" style={{ margin: 0 }}>The page will be encrypted on this device with your passphrase before it is saved. Nobody without the passphrase can read it: not teammates, not admins, not the server.</p>
      <label className="field">Passphrase<input className="input" type="password" autoFocus value={a} onChange={(e) => setA(e.target.value)} autoComplete="new-password" placeholder="e.g. tiger mango rainbow" /></label>
      <label className="field">Type it again<input className="input" type="password" value={b} onChange={(e) => setB(e.target.value)} autoComplete="new-password" /></label>
      <label className="field">Hint <span className="hint" style={{ fontWeight: 500 }}>(optional, everyone with access can see it)</span><input className="input" value={hint} maxLength={100} onChange={(e) => setHint(e.target.value)} /></label>
      {a && problem && <div className="error-text">{problem}</div>}
      <label className="check-line warn-line"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span><b>If the passphrase is forgotten, this page can never be opened again.</b><small className="hint">Agram cannot recover it. Share the passphrase in person with anyone who needs it. The title stays visible; images are encrypted on the server but not with the passphrase.</small></span></label>
      {err && <div className="error-text">{err}</div>}
    </Modal>
  );
}

function PageMenu({ canEdit, style, setStyle, wide, setWide, hasCover, addCover, onExport, onPrint, onDuplicate, onDelete, onCopy, locked, onLock, onLockNow, onUnlockForGood }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const item = (label, fn, cls = '') => <button className={`nb-menu-opt ${cls}`} onClick={() => { setOpen(false); fn(); }}>{label}</button>;
  return (
    <span className="nb-menu" ref={ref}>
      <button className="icon-btn" title="Page options" aria-label="Page options" onClick={() => setOpen(!open)}><Icon name="more" size={17} /></button>
      {open && (
        <div className="nb-menu-pop">
          <div className="nb-pop-h">Page style</div>
          <div className="nb-style-pick">{Object.entries(STYLES).map(([k, l]) => <button key={k} className={`ps-${k} ${style === k ? 'on' : ''}`} onClick={() => setStyle(k)}><b>Aa</b><small>{l}</small></button>)}</div>
          <label className="nb-menu-opt check"><input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} /> Full width</label>
          {canEdit && !hasCover && item('🎨 Add a cover', addCover)}
          <hr />
          {item('⬇️ Download as Markdown', onExport)}
          {item('🖨️ Print or save as PDF', onPrint)}
          {item('🔗 Copy page name', onCopy)}
          {canEdit && item('📑 Duplicate', onDuplicate)}
          <hr />
          {locked ? <>{item('🔒 Lock now (ask for the passphrase again)', onLockNow)}{canEdit && item('🔓 Remove the lock', onUnlockForGood)}</> : canEdit && item('🔒 Lock with a passphrase…', onLock)}
          {canEdit && <><hr />{item('🗑️ Delete page', onDelete, 'danger')}</>}
        </div>
      )}
    </span>
  );
}

function HistoryModal({ id, onClose, onRestored, canEdit, baseVersion, ready }) {
  const { users, toast } = useStore();
  const [list, setList] = useState(null);
  const [options, setOptions] = useState(null);
  const [sel, setSel] = useState(null);
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const refresh = useCallback(async (preferred = null) => {
    const rows = await api(`/pages/${id}/versions`);
    setList(rows);
    setSel(preferred ?? rows[0]?.id ?? null);
  }, [id]);
  useEffect(() => {
    let live = true;
    refresh().catch(e => { if (live) setProblem(e.message); });
    api(`/pages/${id}/history-options`).then(o => { if (live) setOptions(o); }).catch(() => {});
    return () => { live = false; };
  }, [id, refresh]);
  useEffect(() => {
    setPreview(null);
    if (!sel) return;
    let live = true;
    api(`/pages/${id}/versions/${sel}`).then(p => { if (live) setPreview(p); }).catch(e => { if (live) setProblem(e.message); });
    return () => { live = false; };
  }, [id, sel]);
  const checkpoint = async () => {
    if (!ready || busy) return;
    setBusy(true); setProblem('');
    try {
      const saved = await api(`/pages/${id}/versions`, { method:'POST', body:{ base_version:baseVersion } });
      setFilter('');
      await refresh(saved.id);
      toast(saved.reused ? 'This version is already in history' : 'Checkpoint saved', 'success');
    } catch(e) { setProblem(e.message); }
    finally { setBusy(false); }
  };
  const restore = async () => {
    if (!ready || busy || preview?.id !== sel) return;
    setBusy(true); setProblem('');
    try {
      const page = await api(`/pages/${id}/versions/${sel}/restore`, { method:'POST', body:{ base_version:baseVersion } });
      onRestored(page);
    } catch(e) { setProblem(e.message); }
    finally { setBusy(false); }
  };
  const needle = filter.trim().toLocaleLowerCase();
  const shown = list?.filter(v => !needle || [v.title || 'Untitled', users[v.user_id]?.name || 'Someone']
    .some(x => x.toLocaleLowerCase().includes(needle)));
  return (
    <Modal title="Page history" onClose={onClose} wide footer={<>
      <button className="btn ghost" disabled={busy} onClick={onClose}>Close</button>
      {canEdit && <button className="btn primary" disabled={!ready || busy || !sel || preview?.id !== sel || !shown?.some(v => v.id === sel)}
        onClick={restore}>Restore this version</button>}
    </>}>
      <div className="nb-history-bar">
        <div><b>{list != null ? `${list.length} saved ${list.length === 1 ? 'version' : 'versions'}` : 'Saved versions'}</b>
          <span className="hint">Restoring keeps a copy of your current page.</span></div>
        {options?.checkpoints && <button className="btn sm" disabled={!ready || busy} onClick={checkpoint}><Icon name="plus" size={14} /> Save checkpoint</button>}
      </div>
      {canEdit && !ready && <p className="hint" role="status">Close and reopen history after the page is saved and up to date.</p>}
      {problem && <p className="error-text" role="alert">{problem}</p>}
      {list?.length > 0 && <input type="search" className="input sm nb-history-search" aria-label="Filter history by page title or author"
        placeholder="Filter by title or author…" value={filter} onChange={e => setFilter(e.target.value)} />}
      {!list ? !problem && <div className="hint">Loading…</div> : !list.length ? <div className="hint">No earlier versions yet. Agram saves versions as you work.</div>
        : !shown.length ? <div className="hint" role="status">No versions match that filter.</div> : (
        <div className="nb-history">
          <div className="nb-history-list" aria-label="Saved versions">
            {shown.map(v => (
              <button key={v.id} aria-pressed={sel === v.id} className={sel === v.id ? 'on' : ''} onClick={() => { setProblem(''); setSel(v.id); }}>
                <Avatar user={users[v.user_id]} size={22} />
                <span><b>{v.title || 'Untitled'}</b><small>{users[v.user_id]?.name || 'Someone'} · {new Date(v.created_at).toLocaleString(undefined, { day:'numeric', month:'short', hour: 'numeric', minute:'2-digit' })}</small></span>
              </button>
            ))}
          </div>
          <div className="nb-history-preview">
            {!shown.some(v => v.id === sel) ? <div className="hint">Choose a matching version to preview.</div>
              : preview?.id === sel ? <Suspense fallback={<div className="hint">Loading preview…</div>}><h2 className="nb-hp-title">{preview.title || 'Untitled'}</h2><NoteEditor key={preview.id} content={preview.content} editable={false} /></Suspense>
              : !problem && <div className="hint">Loading…</div>}
          </div>
        </div>
      )}
    </Modal>
  );
}

function headingsOf(doc) {
  const out = [];
  const walk = (n) => {
    if (n.type === 'heading') out.push({ level: n.attrs.level, text: (n.content || []).map((x) => x.text || x.attrs?.label || '').join('') || 'Untitled section' });
    else (n.content || []).forEach(walk);
  };
  if (doc) walk(doc);
  return out;
}
function countChecks(doc) {
  let total = 0, done = 0;
  const walk = (n) => { if (n.type === 'taskItem') { total++; if (n.attrs?.checked) done++; } (n.content || []).forEach(walk); };
  if (doc) walk(doc);
  return { total, done };
}
