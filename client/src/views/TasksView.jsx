import FoldlingDock from '../components/FoldlingDock.jsx';
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { holidayOn, offDay } from '../holidays.js';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { allowsWorkspaceFeature } from '../plan-access.js';
import { addDays, applyFilters, clockText, dueInfo, parseDate, PRIORITIES, PRIORITY, sortTasks, STATUS, STATUSES, toDateStr, todayStr } from '../lib.js';

const DUE_BUCKETS = [['overdue', 'Overdue'], ['today', 'Today'], ['week', 'This week'], ['later', 'Later'], ['none', 'No due date'], ['done', 'Done']];
function dueBucket(t) {
  if (t.status === 'done') return 'done';
  if (!t.due_date) return 'none';
  const today = todayStr();
  if (t.due_date < today) return 'overdue';
  if (t.due_date === today) return 'today';
  if (t.due_date <= addDays(today, 7)) return 'week';
  return 'later';
}
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip, FilterBar, TaskCard } from '../components/tasks.jsx';
import { Avatar, AvatarStack, Check, Icon, LabelChip, PriorityBadge, StatusPill } from '../components/ui.jsx';
import { SaveViewModal } from '../components/organize.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import Art3d from '../components/Art3d.jsx';

const safeGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

/** Board / List / Calendar over a scope of tasks (all, mine, a project). */
export default function TasksView({ scope, defaultView = 'board', defaultGroup = 'status', onQuickAdd }) {
  const store = useStore();
  const { taskList, me, setRoute } = store;
  const timelineAllowed = allowsWorkspaceFeature(store, 'timeline');
  const key = `qc.view.${scope.key}`;
  const [filters, setFiltersState] = useState(() => ({ view: defaultView, hideDone: false, ...(scope.initial || {}), ...(scope.initial ? {} : safeGet(key) || {}) }));
  const [saving, setSaving] = useState(false);
  const setFilters = (f) => { setFiltersState(f); safeSet(key, { view: f.view, hideDone: f.hideDone, sort: f.sort, group: f.group }); };

  const scoped = useMemo(() => taskList.filter(scope.filter), [taskList, scope]);
  const visible = useMemo(() => applyFilters(scoped, filters, me.id), [scoped, filters, me.id]);
  const requestedView = filters.view || defaultView;
  const view = requestedView === 'timeline' && !timelineAllowed ? 'list' : requestedView;

  return (
    <div className={`content flush task-view ${view === 'board' ? 'task-board-view' : ''}`}>
      <FilterBar filters={filters} setFilters={setFilters} hide={scope.hide || []}>
        {!scope.initial && <button className="btn ghost sm adv task-save-view" onClick={() => setSaving(true)} title="Save these filters as a view in the sidebar" aria-label="Save view"><Icon name="star" size={16} /> <span>Save view</span></button>}
        <div className="seg view-seg" role="group" aria-label="View">
          {[['board', 'Board'], ['list', 'List'], ['calendar', 'Calendar'], ...(timelineAllowed ? [['timeline', 'Timeline']] : [])].map(([v, l]) => (
            <button key={v} aria-pressed={view === v} className={`${view === v ? 'on' : ''} ${v === 'timeline' ? 'adv' : ''}`} onClick={() => setFilters({ ...filters, view: v })} title={`${l} view`}><Icon name={v} size={14} /><span>{l}</span></button>
          ))}
        </div>
      </FilterBar>
      {!timelineAllowed && requestedView === 'timeline' && <div className="content"><span className="hint">Timeline is available on Personal Premium and verified Student plans. Your tasks are shown as a list.</span> <button className="btn ghost sm" onClick={() => setRoute({view:'plans'})}>Compare plans</button></div>}
      {view === 'board' && <Board tasks={visible} onQuickAdd={onQuickAdd} />}
      {view === 'list' && <ListView tasks={visible} filters={filters} setFilters={setFilters} defaultGroup={defaultGroup} />}
      {view === 'calendar' && <CalendarView tasks={visible} onQuickAdd={onQuickAdd} />}
      {view === 'timeline' && <Timeline tasks={visible} />}
      {saving && <SaveViewModal config={{ ...filters, ...(scope.base || {}) }} onClose={() => setSaving(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Board({ tasks, onQuickAdd }) {
  const { setOpenTaskId, updateTask, taskList } = useStore();
  const [drag, setDrag] = useState(null); // task id
  const [over, setOver] = useState(null); // { status, before }
  const boardRef = useRef(null);
  const boardId = useId();
  const [activeLane, setActiveLane] = useState(STATUSES[0].id);
  const [lens, setLens] = useState('all');
  const [movingId, setMovingId] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const lensBar = useRef(null);
  const signals = useMemo(() => {
    const active = tasks.filter(t => t.status !== 'done');
    return {
      all: tasks,
      overdue: active.filter(t => t.risk === 'overdue' || (t.risk == null && dueInfo(t)?.overdue)),
      blocked: active.filter(t => t.is_blocked),
      review: active.filter(t => t.status === 'review'),
    };
  }, [tasks]);

  const syncLane = () => {
    const board = boardRef.current;
    if (!board || board.clientWidth >= board.scrollWidth) return;
    const style = getComputedStyle(board);
    const rtl = style.direction === 'rtl';
    const side = rtl ? 'right' : 'left';
    const gap = parseFloat(style.paddingInlineStart) || 0;
    const edge = board.getBoundingClientRect()[side] + (rtl ? -gap : gap);
    let match = null;
    let closest = Infinity;
    for (const lane of board.children) {
      const distance = Math.abs(lane.getBoundingClientRect()[side] - edge);
      if (distance < closest) { closest = distance; match = lane.dataset.status; }
    }
    if (match) setActiveLane(match);
  };
  const jumpToLane = (status) => {
    const board = boardRef.current;
    const lane = document.getElementById(`${boardId}-${status}`);
    if (!board || !lane) return;
    const style = getComputedStyle(board);
    const rtl = style.direction === 'rtl';
    const side = rtl ? 'right' : 'left';
    const gap = parseFloat(style.paddingInlineStart) || 0;
    // Move only the horizontal board, not the page or any card's vertical scroller.
    const edge = board.getBoundingClientRect()[side] + (rtl ? -gap : gap);
    board.scrollBy({ left: lane.getBoundingClientRect()[side] - edge, behavior: 'auto' });
  };
  useEffect(() => {
    const board = boardRef.current;
    if (!board || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(syncLane);
    observer.observe(board);
    return () => observer.disconnect();
  }, []);
  const columns = useMemo(() => {
    const m = Object.fromEntries(STATUSES.map((s) => [s.id, []]));
    for (const t of signals[lens]) m[t.status]?.push(t);
    for (const k in m) m[k] = sortTasks(m[k], 'position');
    return m;
  }, [signals, lens]);

  const moveTask = async (task, status) => {
    if (movingId != null || task.status === status || !STATUS[status]) return;
    setMovingId(task.id);
    setAnnouncement('');
    const last = taskList.reduce((max, t) => t.status === status && !t.archived_at && Number.isFinite(t.position)
      ? Math.max(max, t.position) : max, 0);
    try {
      await updateTask(task.id, { status, position: last + 1024 });
      setAnnouncement(`${task.title} moved to ${STATUS[status].label}.`);
      setActiveLane(status);
      requestAnimationFrame(() => {
        const target = boardRef.current?.querySelector(`[data-task="${task.id}"] .board-move select`);
        if (target) { jumpToLane(status); target.focus(); }
        else lensBar.current?.querySelector('[aria-pressed="true"]')?.focus();
      });
    } catch {
      requestAnimationFrame(() => boardRef.current?.querySelector(`[data-task="${task.id}"] .board-move select`)?.focus());
    } finally { setMovingId(null); }
  };

  const drop = (status) => {
    if (!drag) return;
    const list = columns[status].filter((t) => t.id !== drag);
    const found = over?.status === status && over?.before ? list.findIndex((t) => t.id === over.before) : -1;
    const idx = found < 0 ? list.length : found;
    const prev = list[idx - 1]?.position;
    const next = list[idx]?.position;
    let position;
    if (prev == null && next == null) position = 1024;
    else if (prev == null) position = next - 1024;
    else if (next == null) position = prev + 1024;
    else position = (prev + next) / 2;
    updateTask(drag, { status, position }).catch(() => {});
    setDrag(null);
    setOver(null);
  };

  return (
    <>
      <div className="board-signal-bar" ref={lensBar} role="group" aria-label="Board focus">
        <span className="board-signal-mark" aria-hidden="true"><Icon name="activity" size={16} /></span>
        {[['all', 'All work'], ['overdue', 'Overdue'], ['blocked', 'Blocked'], ['review', 'In review']].map(([key, label]) => (
          <button key={key} type="button" className={`board-signal ${key}`}
            aria-pressed={lens === key} onClick={() => {
              setLens(key);
              const first = STATUSES.find(s => signals[key].some(task => task.status === s.id));
              const dest = key === 'all' ? STATUSES[0].id : first?.id ?? STATUSES[0].id;
              setActiveLane(dest);
              jumpToLane(dest);
            }}>
            <span>{label}</span><b>{signals[key].length}</b>
          </button>
        ))}
        <span className="sr-only" role="status">{announcement}</span>
      </div>
      <div className="board-lane-nav" role="group" aria-label="Board status columns">
        {STATUSES.map((s) => (
          <button key={s.id} type="button" onClick={() => jumpToLane(s.id)}
            aria-current={s.id === activeLane ? 'true' : undefined}
            aria-controls={`${boardId}-${s.id}`}>
            <span className="lane-nav-label">{s.label}</span>
            <span className="lane-nav-count">{columns[s.id].length}</span>
          </button>
        ))}
      </div>
      <div className="board" ref={boardRef} onScroll={syncLane}>
        {STATUSES.map((s) => (
          <div
            key={s.id}
            id={`${boardId}-${s.id}`}
            data-status={s.id}
            role="region"
            aria-labelledby={`${boardId}-${s.id}-label`}
            style={{ '--lane-color': s.color }}
            className={`column ${over?.status === s.id ? 'drop' : ''}`}
            onDragOver={(e) => { e.preventDefault(); if (!e.target.closest('.card') && over?.status !== s.id) setOver({ status: s.id, before: null }); }}
            onDrop={(e) => { e.preventDefault(); drop(s.id); }}
          >
            <div className="column-h">
              <i className="dot" style={{ background: s.color }} />
              <span className="column-label" id={`${boardId}-${s.id}-label`}>{s.label}</span>
              <span className="n">{columns[s.id].length}</span>
              <button className="icon-btn" title={`Add to ${s.label}`} onClick={() => onQuickAdd({ status: s.id })}><Icon name="plus" size={15} /></button>
            </div>
            <div className="column-b">
              {columns[s.id].map((t) => (
                <TaskCard
                  key={t.id} task={t} onOpen={setOpenTaskId} draggable onMove={moveTask} movePending={movingId !== null}
                  className={`${drag === t.id ? 'dragging' : ''} ${over?.before === t.id && drag !== t.id ? 'drop-before' : ''}`}
                  onDragStart={(e) => { setDrag(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                />
              )).map((el, i) => (
                <div key={el.key} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); const t = columns[s.id][i]; const after = e.clientY > e.currentTarget.getBoundingClientRect().top + e.currentTarget.offsetHeight / 2; const before = after ? columns[s.id][i + 1]?.id || null : t.id; if (over?.status !== s.id || over?.before !== before) setOver({ status: s.id, before }); }}>
                  {el}
                </div>
              ))}
              {!columns[s.id].length && <div className="hint column-empty">
                <span className="board-empty-phone"><OrbitBuddy kind="board" /></span>
                <span>{lens === 'all' ? 'No tasks in this column' : 'No matching tasks'}</span>
              </div>}
              <FoldlingDock id={`lane-${s.id}`} compact />
              <button className="add-inline" onClick={() => onQuickAdd({ status: s.id })}><Icon name="plus" size={14} /> Add task</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
function ListView({ tasks, filters, setFilters, defaultGroup }) {
  const { setOpenTaskId, users, projects, labels, updateTask, bulkUpdate, bulkDelete, canManage, userList, me, tasks: taskById } = useStore();
  const [sel, setSel] = useState([]);
  const sort = filters.sort || 'smart';
  const group = filters.group || defaultGroup;
  const sorted = useMemo(() => sortTasks(tasks, sort), [tasks, sort]);
  const groups = useMemo(() => {
    if (group === 'none') return [{ key: 'all', label: null, items: sorted }];
    const keyOf = {
      due: dueBucket,
      status: (t) => t.status,
      priority: (t) => t.priority,
      project: (t) => t.project_id || 0,
      assignee: (t) => t.assignee_ids[0] || 0,
    }[group];
    const order = {
      due: DUE_BUCKETS.map(([k]) => k),
      status: STATUSES.map((s) => s.id),
      priority: PRIORITIES.map((p) => p.id),
      project: [...Object.keys(projects).map(Number), 0],
      assignee: [me.id, ...userList.filter((u) => u.id !== me.id).map((u) => u.id), 0],
    }[group];
    const labelOf = {
      due: (k) => DUE_BUCKETS.find(([x]) => x === k)[1],
      status: (k) => STATUS[k].label,
      priority: (k) => PRIORITY[k].label,
      project: (k) => projects[k]?.name || 'No project',
      assignee: (k) => (k ? users[k]?.name + (k === me.id ? ' (you)' : '') : 'Unassigned'),
    }[group];
    const m = new Map(order.map((k) => [k, []]));
    for (const t of sorted) { const k = keyOf(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
    return [...m.entries()].filter(([, v]) => v.length).map(([k, items]) => ({ key: k, label: labelOf(k), items }));
  }, [sorted, group, projects, users, userList, me.id]);

  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allOn = sel.length > 0 && sel.length === tasks.length; // a boolean: `0 && …` would print “0” in the box

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '0 0 90px' }}>
      <div className="list-tools">
        <span className="hint">{tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
        <span className="list-tools-gap" />
        <label className="hint">Group&nbsp;
          <select className="select sm" value={group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}>
            <option value="due">Due date</option><option value="status">Status</option><option value="priority">Priority</option><option value="project">Project</option><option value="assignee">Assignee</option><option value="none">No grouping</option>
          </select>
        </label>
        <label className="hint">Sort&nbsp;
          <select className="select sm" value={sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })}>
            <option value="smart">Smart (due, priority)</option><option value="priority">Priority</option><option value="due">Due date</option><option value="updated">Recently updated</option><option value="created">Newest</option><option value="title">Title</option>
          </select>
        </label>
      </div>
      {tasks.length ? <div className="panel list-panel">
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 36 }}><Check on={allOn} label={allOn ? 'Clear selection' : 'Select all tasks'} onClick={() => setSel(allOn ? [] : tasks.map((t) => t.id))} /></th>
              <th>Task</th><th>Status</th><th>Priority</th><th>Assignees</th><th>Due</th><th>Project</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Group key={g.key} g={g}>
                {g.items.map((t) => (
                  <tr key={t.id} className={`row ${sel.includes(t.id) ? 'sel' : ''}`} onClick={() => setOpenTaskId(t.id)}>
                    <td><Check on={sel.includes(t.id)} label={`Select “${t.title}”`} onClick={() => toggle(t.id)} /></td>
                    <td>
                      <div className="t-title">
                        <Check round on={t.status === 'done'} title="Mark done" onClick={() => updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' }).catch(() => {})} />
                        <span style={t.status === 'done' ? { textDecoration: 'line-through', color: 'var(--muted)' } : null}>{t.title}</span>
                        {t.parent_id && <span className="hint">↳ subtask</span>}
                        {t.is_blocked && <span className="chip blocked"><Icon name="lock" size={11} /> Blocked</span>}
                        {t.label_ids.slice(0, 3).map((id) => <LabelChip key={id} label={labels[id]} />)}
                      </div>
                      <div className="task-list-risk"><TaskRiskBadge task={t} /></div>
                    </td>
                    <td><StatusPill status={t.status} /></td>
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td><AvatarStack ids={t.assignee_ids} size={22} /></td>
                    <td><DueChip task={t} /></td>
                    <td className="hint" data-empty={projects[t.project_id] ? undefined : ''}>{projects[t.project_id]?.name || '—'}</td>
                  </tr>
                ))}
              </Group>
            ))}
          </tbody>
        </table>
      </div> : <div className="panel list-panel"><div className="empty"><Art3d name="search" size={96} /><b>No tasks match</b>Try clearing filters or add a new task.</div></div>}
      <FoldlingDock id="list-shelf" />
      {sel.length > 0 && (
        <div className="bulkbar">
          <b>{sel.length} selected</b>
          <select className="select" value="" onChange={(e) => { bulkUpdate(sel, { status: e.target.value }); }}>
            <option value="" disabled>Set status…</option>
            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select className="select" value="" onChange={(e) => { bulkUpdate(sel, { priority: e.target.value }); }}>
            <option value="" disabled>Set priority…</option>
            {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select className="select" value="" onChange={(e) => { bulkUpdate(sel, { assignee_ids: e.target.value === 'none' ? [] : [Number(e.target.value)] }); }}>
            <option value="" disabled>Assign to…</option>
            <option value="none">Nobody</option>
            {userList.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          {canManage && <button className="btn sm" onClick={async () => { if (await confirmDelete({ title: `Delete ${sel.length} task${sel.length === 1 ? '' : 's'} permanently?`, what: sel.slice(0, 5).map((i) => taskById[i]?.title).filter(Boolean).join(', ') + (sel.length > 5 ? ` and ${sel.length - 5} more` : ''), removes: ['Their subtasks, checklists, comments and time logged', 'Their history, reminders and notifications'] })) bulkDelete(sel).then(() => setSel([])).catch(() => {}); }}><Icon name="trash" size={13} /> Delete</button>}
          <button className="btn sm" onClick={() => setSel([])}>Clear</button>
        </div>
      )}
    </div>
  );
}

function Group({ g, children }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      {g.label && (
        <tr className="group-h" onClick={() => setOpen(!open)} style={{ cursor: 'pointer' }}>
          <td colSpan={7}>
            <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
              <Icon name={open ? 'down' : 'chevron'} size={14} /><span className={g.key === 'overdue' ? 'grp-overdue' : g.key === 'today' ? 'grp-today' : ''}>{g.label}</span><span className="hint" style={{ fontFamily: 'var(--font)' }}>{g.items.length}</span>
            </span>
          </td>
        </tr>
      )}
      {open && children}
    </>
  );
}

// ---------------------------------------------------------------------------
function CalendarView({ tasks, onQuickAdd }) {
  const { setOpenTaskId, updateTask, projects, calendar } = useStore();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [dropDay, setDropDay] = useState(null);
  const [events, setEvents] = useState([]);
  useEffect(() => {
    const from = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-01T00:00`;
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const to = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-01T00:00`;
    api(`/events?from=${from}&to=${to}`).then(setEvents).catch(() => setEvents([]));
  }, [month]);
  const today = todayStr();
  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7)); // weeks start Monday
  const days = Array.from({ length: 42 }, (_, i) => toDateStr(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  const byDay = useMemo(() => {
    const m = {};
    for (const t of tasks) if (t.due_date) (m[t.due_date] ||= []).push(t);
    for (const k in m) m[k] = sortTasks(m[k], 'priority');
    return m;
  }, [tasks]);
  const undated = tasks.filter((t) => !t.due_date && t.status !== 'done').length;
  const grid = useRef(null);
  const showToday = () => { grid.current?.querySelector('.day.today')?.scrollIntoView({ block: 'nearest' }); };
  useEffect(() => { showToday(); }, []); // late in the month, today's row starts below the screen
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return (
    <div className="calendar-view">
      <div className="calendar-toolbar">
        <h3 aria-live="polite">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><Icon name="left" /></button>
        <button className="btn sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setTimeout(showToday, 60); }}>Today</button>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><Icon name="chevron" /></button>
        <span style={{ flex: 1 }} />
        {undated > 0 && <span className="hint">{undated} open task{undated === 1 ? '' : 's'} without a due date</span>}
      </div>
      <div ref={grid} className="calendar-scroll" role="region" aria-label="Monthly task calendar" tabIndex={0}>
      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dow">{d}</div>)}
        {days.map((d) => {
          const items = byDay[d] || [];
          const dayEvents = events.filter((event) => event.starts_at.slice(0, 10) <= d && event.ends_at.slice(0, 10) >= d);
          const ranges = [...items.filter((t) => t.status !== 'done' && (t.start_date || t.start_time)).map((t) => ({ start: `${t.start_date || t.due_date}T${t.start_time || '00:00'}`, end: `${t.due_date}T${t.due_time || '23:59'}` })), ...dayEvents.map((event) => ({ start: event.starts_at, end: event.ends_at }))];
          const clash = ranges.some((a, i) => ranges.some((b, j) => j > i && a.start < b.end && b.start < a.end));
          const other = parseDate(d).getMonth() !== month.getMonth();
          return (
            <div
              key={d}
              className={`day ${other ? 'other' : ''} ${d === today ? 'today' : ''} ${dropDay === d ? 'drop' : ''} ${clash ? 'conflict' : ''} ${offDay(calendar, d) ? 'off' : ''} ${holidayOn(calendar, d) ? 'holiday' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDropDay(d); }}
              onDragLeave={() => setDropDay(null)}
              onDrop={(e) => { e.preventDefault(); setDropDay(null); const id = Number(e.dataTransfer.getData('text/plain')); if (id) updateTask(id, { due_date: d }).catch(() => {}); }}
              onDoubleClick={() => onQuickAdd({ due_date: d })}
            >
              <span className="num">{parseDate(d).getDate()}</span>
              {clash && <span className="cal-clash" title="Tasks or events overlap in time">Time clash</span>}
              {holidayOn(calendar, d) && <span className="hol-tag" title={holidayOn(calendar, d).name}>🎉 {holidayOn(calendar, d).name}</span>}
              {items.slice(0, 4).map((t) => (
                <button
                  type="button" key={t.id} className={`ev task-cal-event ${t.status === 'done' ? 'done' : ''}`} draggable
                  style={{ '--c': projects[t.project_id]?.color || PRIORITY[t.priority].color }}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}
                  onClick={() => setOpenTaskId(t.id)} onDoubleClick={(e) => e.stopPropagation()} title={t.title}
                ><span className="task-cal-title">{t.title}</span><TaskRiskBadge task={t} compact /></button>
              ))}
              {dayEvents.slice(0, 2).map((event) => <div key={`event-${event.id}`} className="ev calendar-event" title={`${clockText(event.starts_at.slice(11, 16))} ${event.title}`}>{clockText(event.starts_at.slice(11, 16))} {event.title}</div>)}
              {items.length > 4 && <span className="more">+{items.length - 4} more</span>}
            </div>
          );
        })}
      </div>
      </div>
      <p className="hint">Open a task to edit its dates, or drag it to another day. Double-click a day to add a task due then.</p>
    </div>
  );
}


// ---------------------------------------------------------------------------
const DAY_W = 34;
const DAYS = 42;

/** Gantt-style timeline: bars from start date to due date, drag a bar to reschedule. */
function Timeline({ tasks }) {
  const { projects, users, setOpenTaskId, updateTask } = useStore();
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const [dragging, setDragging] = useState(null); // { id, startX, delta }
  const today = todayStr();
  const start = useMemo(() => {
    const d = parseDate(today);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 + offsetWeeks * 7);
    return toDateStr(d);
  }, [today, offsetWeeks]);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
  const end = days[DAYS - 1];
  const idx = (d) => Math.round((parseDate(d) - parseDate(start)) / 864e5);

  const { groups, undated } = useMemo(() => {
    const dated = tasks.filter((t) => t.due_date || t.start_date);
    const by = new Map();
    for (const t of sortTasks(dated, 'due')) {
      const k = t.project_id || 0;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(t);
    }
    return { groups: [...by.entries()].sort((a, b) => (projects[a[0]]?.name || '~').localeCompare(projects[b[0]]?.name || '~')), undated: tasks.filter((t) => !t.due_date && !t.start_date && t.status !== 'done').length };
  }, [tasks, projects]);

  const range = (t) => {
    const s = t.start_date || t.due_date;
    const e = t.due_date || t.start_date;
    return s <= e ? [s, e] : [e, s];
  };
  const onDown = (e, t) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging({ id: t.id, startX: e.clientX, delta: 0, moved: false });
  };
  const onMove = (e) => {
    if (!dragging) return;
    const delta = Math.round((e.clientX - dragging.startX) / DAY_W);
    if (delta !== dragging.delta) setDragging({ ...dragging, delta, moved: true });
  };
  const onUp = (t) => {
    if (!dragging) return;
    const { delta, moved } = dragging;
    setDragging(null);
    if (!moved) return setOpenTaskId(t.id);
    if (!delta) return;
    const changes = {};
    if (t.start_date) changes.start_date = addDays(t.start_date, delta);
    if (t.due_date) changes.due_date = addDays(t.due_date, delta);
    updateTask(t.id, changes).catch(() => {});
  };

  return (
    <div className="timeline-wrap">
      <div className="tl-toolbar">
        <button className="icon-btn" onClick={() => setOffsetWeeks(offsetWeeks - 2)} aria-label="Earlier"><Icon name="left" /></button>
        <button className="btn sm" onClick={() => setOffsetWeeks(0)}>Today</button>
        <button className="icon-btn" onClick={() => setOffsetWeeks(offsetWeeks + 2)} aria-label="Later"><Icon name="chevron" /></button>
        <span className="muted small">{parseDate(start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – {parseDate(end).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <span style={{ flex: 1 }} />
        {undated > 0 && <span className="muted small">{undated} open task{undated === 1 ? '' : 's'} without dates aren't shown</span>}
        <span className="muted small">Drag a bar to reschedule</span>
      </div>
      <div className="timeline" style={{ '--dw': `${DAY_W}px` }}>
        <div className="tl-head">
          <div className="tl-label-col" />
          <div className="tl-days">
            {days.map((d) => {
              const dt = parseDate(d);
              const weekend = dt.getDay() === 0 || dt.getDay() === 6;
              return (
                <div key={d} className={`tl-day ${weekend ? 'we' : ''} ${d === today ? 'today' : ''}`}>
                  {dt.getDate() === 1 || d === start || dt.getDay() === 1 ? <small>{dt.toLocaleDateString(undefined, { month: 'short' })}</small> : <small>&nbsp;</small>}
                  <b>{dt.getDate()}</b>
                </div>
              );
            })}
          </div>
        </div>
        {groups.map(([pid, list]) => (
          <div key={pid} className="tl-group">
            <div className="tl-group-h"><i className="dot" style={{ background: projects[pid]?.color || 'var(--line-strong)' }} />{projects[pid]?.name || 'No project'}<span className="muted small">{list.length}</span></div>
            {list.map((t) => {
              const [s0, e0] = range(t);
              const shift = dragging?.id === t.id ? dragging.delta : 0;
              const a = idx(s0) + shift, b = idx(e0) + shift;
              const visible = b >= 0 && a < DAYS;
              const left = Math.max(a, 0), right = Math.min(b, DAYS - 1);
              const late = t.status !== 'done' && t.due_date && t.due_date < today;
              return (
                <div key={t.id} className="tl-row">
                  <button type="button" className="tl-label-col" onClick={() => setOpenTaskId(t.id)} title={t.title}>
                    <StatusDot status={t.status} />
                    <span className={`tl-title ${t.status === 'done' ? 'done' : ''}`}>{t.title}</span>
                    <TaskRiskBadge task={t} compact />
                    {t.assignee_ids[0] && <Avatar user={users[t.assignee_ids[0]]} size={20} />}
                  </button>
                  <div className="tl-track">
                    {days.map((d, i) => <span key={d} className={`tl-cell ${d === today ? 'today' : ''} ${[0, 6].includes(parseDate(d).getDay()) ? 'we' : ''}`} style={{ left: i * DAY_W }} />)}
                    {visible && (
                      <div className={`tl-bar ${right - left < 2 ? 'short' : ''} ${t.status === 'done' ? 'done' : ''} ${late ? 'late' : ''} ${dragging?.id === t.id ? 'drag' : ''}`}
                        style={{ left: left * DAY_W + 3, width: (right - left + 1) * DAY_W - 6, '--c': projects[t.project_id]?.color || PRIORITY[t.priority].color }}
                        onPointerDown={(e) => onDown(e, t)} onPointerMove={onMove} onPointerUp={() => onUp(t)} title={`${t.title}\n${s0 === e0 ? e0 : `${s0} → ${e0}`}`}>
                        <span>{t.title}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        <FoldlingDock id="timeline-tail" />
        {!groups.length && <div className="empty"><Art3d name="calendar" size={96} /><b>Nothing scheduled</b>Give tasks a start or due date to see them on the timeline.</div>}
      </div>
    </div>
  );
}

function StatusDot({ status }) {
  return <i className="dot" style={{ background: STATUS[status].color, borderRadius: '50%', flex: '0 0 auto' }} title={STATUS[status].label} />;
}
