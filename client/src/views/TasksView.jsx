import { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { addDays, applyFilters, parseDate, PRIORITIES, PRIORITY, sortTasks, STATUS, STATUSES, toDateStr, todayStr } from '../lib.js';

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
import { DueChip, FilterBar, TaskCard } from '../components/tasks.jsx';
import { AvatarStack, Check, Icon, LabelChip, PriorityBadge, StatusPill } from '../components/ui.jsx';

const safeGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

/** Board / List / Calendar over a scope of tasks (all, mine, a project). */
export default function TasksView({ scope, defaultView = 'board', defaultGroup = 'status', onQuickAdd }) {
  const { taskList, me } = useStore();
  const key = `qc.view.${scope.key}`;
  const [filters, setFiltersState] = useState(() => ({ view: defaultView, hideDone: false, ...(safeGet(key) || {}) }));
  const setFilters = (f) => { setFiltersState(f); safeSet(key, { view: f.view, hideDone: f.hideDone, sort: f.sort, group: f.group }); };

  const scoped = useMemo(() => taskList.filter(scope.filter), [taskList, scope]);
  const visible = useMemo(() => applyFilters(scoped, filters, me.id), [scoped, filters, me.id]);
  const view = filters.view || defaultView;

  return (
    <div className="content flush">
      <FilterBar filters={filters} setFilters={setFilters} hide={scope.hide || []}>
        <div className="seg view-seg" role="tablist">
          {[['board', 'Board'], ['list', 'List'], ['calendar', 'Calendar']].map(([v, l]) => (
            <button key={v} className={view === v ? 'on' : ''} onClick={() => setFilters({ ...filters, view: v })} title={`${l} view`}><Icon name={v} size={14} /><span>{l}</span></button>
          ))}
        </div>
      </FilterBar>
      {view === 'board' && <Board tasks={visible} onQuickAdd={onQuickAdd} />}
      {view === 'list' && <ListView tasks={visible} filters={filters} setFilters={setFilters} defaultGroup={defaultGroup} />}
      {view === 'calendar' && <CalendarView tasks={visible} onQuickAdd={onQuickAdd} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Board({ tasks, onQuickAdd }) {
  const { setOpenTaskId, updateTask } = useStore();
  const [drag, setDrag] = useState(null); // task id
  const [over, setOver] = useState(null); // { status, before }
  const columns = useMemo(() => {
    const m = Object.fromEntries(STATUSES.map((s) => [s.id, []]));
    for (const t of tasks) m[t.status]?.push(t);
    for (const k in m) m[k] = sortTasks(m[k], 'position');
    return m;
  }, [tasks]);

  const drop = (status) => {
    if (!drag) return;
    const list = columns[status].filter((t) => t.id !== drag);
    const idx = over?.before ? list.findIndex((t) => t.id === over.before) : list.length;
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
    <div className="board">
      {STATUSES.map((s) => (
        <div
          key={s.id}
          className={`column ${over?.status === s.id ? 'drop' : ''}`}
          onDragOver={(e) => { e.preventDefault(); if (over?.status !== s.id && !e.target.closest('.card')) setOver({ status: s.id, before: null }); }}
          onDrop={(e) => { e.preventDefault(); drop(s.id); }}
        >
          <div className="column-h">
            <i className="dot" style={{ background: s.color, borderRadius: '50%' }} />
            {s.label} <span className="n">{columns[s.id].length}</span>
            <button className="icon-btn" title={`Add to ${s.label}`} onClick={() => onQuickAdd({ status: s.id })}><Icon name="plus" size={15} /></button>
          </div>
          <div className="column-b">
            {columns[s.id].map((t) => (
              <TaskCard
                key={t.id} task={t} onOpen={setOpenTaskId} draggable
                className={`${drag === t.id ? 'dragging' : ''} ${over?.before === t.id && drag !== t.id ? 'drop-before' : ''}`}
                onDragStart={(e) => { setDrag(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); }}
                onDragEnd={() => { setDrag(null); setOver(null); }}
              />
            )).map((el, i) => (
              <div key={el.key} onDragOver={(e) => { e.preventDefault(); const t = columns[s.id][i]; if (over?.before !== t.id) setOver({ status: s.id, before: t.id }); }}>
                {el}
              </div>
            ))}
            {!columns[s.id].length && <div className="hint" style={{ textAlign: 'center', padding: '18px 0' }}>Drop tasks here</div>}
            <button className="add-inline" onClick={() => onQuickAdd({ status: s.id })}><Icon name="plus" size={14} /> Add task</button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
function ListView({ tasks, filters, setFilters, defaultGroup }) {
  const { setOpenTaskId, users, projects, labels, updateTask, bulkUpdate, bulkDelete, canManage, userList, me } = useStore();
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
  const allOn = sel.length && sel.length === tasks.length;

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '0 0 90px' }}>
      <div style={{ display: 'flex', gap: 10, padding: '12px 28px', alignItems: 'center' }}>
        <span className="hint">{tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
        <span style={{ flex: 1 }} />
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
      <div className="panel" style={{ margin: '0 28px', overflow: 'hidden' }}>
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 36 }}><Check on={allOn} onClick={() => setSel(allOn ? [] : tasks.map((t) => t.id))} /></th>
              <th>Task</th><th>Status</th><th>Priority</th><th>Assignees</th><th>Due</th><th>Project</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Group key={g.key} g={g}>
                {g.items.map((t) => (
                  <tr key={t.id} className={`row ${sel.includes(t.id) ? 'sel' : ''}`} onClick={() => setOpenTaskId(t.id)}>
                    <td><Check on={sel.includes(t.id)} onClick={() => toggle(t.id)} /></td>
                    <td>
                      <div className="t-title">
                        <Check round on={t.status === 'done'} title="Mark done" onClick={() => updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' }).catch(() => {})} />
                        <span style={t.status === 'done' ? { textDecoration: 'line-through', color: 'var(--muted)' } : null}>{t.title}</span>
                        {t.parent_id && <span className="hint">↳ subtask</span>}
                        {t.is_blocked && <span className="chip blocked"><Icon name="lock" size={11} /> Blocked</span>}
                        {t.label_ids.slice(0, 3).map((id) => <LabelChip key={id} label={labels[id]} />)}
                      </div>
                    </td>
                    <td><StatusPill status={t.status} /></td>
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td><AvatarStack ids={t.assignee_ids} size={22} /></td>
                    <td><DueChip task={t} /></td>
                    <td className="hint">{projects[t.project_id]?.name || '—'}</td>
                  </tr>
                ))}
              </Group>
            ))}
            {!tasks.length && <tr><td colSpan={7}><div className="empty"><b>No tasks match</b>Try clearing filters or add a new task.</div></td></tr>}
          </tbody>
        </table>
      </div>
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
          {canManage && <button className="btn sm" onClick={() => { if (confirm(`Delete ${sel.length} tasks? This cannot be undone.`)) bulkDelete(sel).then(() => setSel([])); }}><Icon name="trash" size={13} /> Delete</button>}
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
  const { setOpenTaskId, updateTask, projects } = useStore();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [dropDay, setDropDay] = useState(null);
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
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '16px 28px 28px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <h3 style={{ fontSize: 18, minWidth: 180 }}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><Icon name="left" /></button>
        <button className="btn sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><Icon name="chevron" /></button>
        <span style={{ flex: 1 }} />
        {undated > 0 && <span className="hint">{undated} open task{undated === 1 ? '' : 's'} without a due date</span>}
      </div>
      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dow">{d}</div>)}
        {days.map((d) => {
          const items = byDay[d] || [];
          const other = parseDate(d).getMonth() !== month.getMonth();
          return (
            <div
              key={d}
              className={`day ${other ? 'other' : ''} ${d === today ? 'today' : ''} ${dropDay === d ? 'drop' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDropDay(d); }}
              onDragLeave={() => setDropDay(null)}
              onDrop={(e) => { e.preventDefault(); setDropDay(null); const id = Number(e.dataTransfer.getData('text/plain')); if (id) updateTask(id, { due_date: d }).catch(() => {}); }}
              onDoubleClick={() => onQuickAdd({ due_date: d })}
            >
              <span className="num">{parseDate(d).getDate()}</span>
              {items.slice(0, 4).map((t) => (
                <div
                  key={t.id} className={`ev ${t.status === 'done' ? 'done' : ''}`} draggable
                  style={{ '--c': projects[t.project_id]?.color || PRIORITY[t.priority].color }}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}
                  onClick={() => setOpenTaskId(t.id)} title={t.title}
                >{t.title}</div>
              ))}
              {items.length > 4 && <span className="more">+{items.length - 4} more</span>}
            </div>
          );
        })}
      </div>
      <p className="hint">Drag a task to another day to reschedule it. Double-click a day to add a task due then.</p>
    </div>
  );
}

