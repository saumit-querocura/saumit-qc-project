import { useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { dueInfo, fmtMinutes, PRIORITIES, PRIORITY, STATUSES } from '../lib.js';
import TaskRiskBadge from './TaskRiskBadge.jsx';
import { VisibilityBadge } from './TaskVisibility.jsx';
import { AvatarStack, Icon, LabelChip, useOutside } from './ui.jsx';

export function DueChip({ task }) {
  const d = dueInfo(task);
  if (!d) return null;
  return (
    <span className={`chip ${d.overdue ? 'overdue' : d.soon ? 'soon' : ''}`} title={`Due ${task.due_date}`}>
      <Icon name="calendar" size={11} /> {d.text}
    </span>
  );
}

/** A calm card: title first, then only the details that matter. */
export function TaskCard({ task, onOpen, draggable, onDragStart, onDragEnd, className = '', showProject = true, onMove, movePending }) {
  const { labels, projects, timer } = useStore();
  const project = projects[task.project_id];
  const done = task.status === 'done';
  const running = timer?.task_id === task.id;
  const total = task.checklist_total + task.subtask_total;
  const doneCount = task.checklist_done + task.subtask_done;
  const pct = task.progress_pct ?? (total ? Math.round((doneCount / total) * 100) : 0);
  const hasProgress = !done && (total > 0 || task.progress_source === 'manual' || pct > 0);
  const hot = task.priority === 'urgent' || task.priority === 'high';
  return (
    <div
      className={`card ${done ? 'done' : ''} ${hot ? 'hot' : ''} ${className}`}
      style={{ '--p': PRIORITY[task.priority].color }}
      onClick={() => onOpen(task.id)}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      data-task={task.id}
    >
      {showProject && project && <span className="card-proj"><i className="dot" style={{ background: project.color }} />{project.name}</span>}
      <div className="board-card-heading">
      <button type="button" className="title task-link" onClick={(e) => { e.stopPropagation(); onOpen(task.id); }}>{task.title}</button>
        {onMove && <label className="board-move" onClick={e => e.stopPropagation()}>
          <Icon name="transfer" size={14} />
          <select aria-label={`Move ${task.title}`} title="Move to another column" value={task.status} disabled={movePending} onChange={e => onMove(task, e.target.value)}>
            {STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>}
      </div>
      {(task.label_ids.length > 0 || task.is_blocked || task.priority === 'urgent' || (task.visibility && task.visibility !== 'team')) && (
        <div className="meta">
          <VisibilityBadge task={task} />
          {task.priority === 'urgent' && !done && <span className="chip urgent"><Icon name="bolt" size={11} /> Urgent</span>}
          {task.is_blocked && <span className="chip blocked"><Icon name="lock" size={11} /> Blocked</span>}
          {task.label_ids.slice(0, 3).map((id) => <LabelChip key={id} label={labels[id]} />)}
        </div>
      )}
      {hasProgress && (
        <div className="card-progress" title={task.progress_source === 'checklist' ? `${doneCount} of ${total} steps done` : `${pct}% done`}>
          <div className="progress"><i style={{ width: `${pct}%` }} /></div>
          <span>{task.progress_source === 'checklist' ? `${doneCount}/${total}` : `${pct}%`}</span>
        </div>
      )}
      <div className="foot">
        <DueChip task={task} />
        <TaskRiskBadge task={task} />
        {running && <span className="chip live"><span className="pulse" /> {fmtMinutes(task.tracked_minutes)}</span>}
        {task.deadline_changes > 0 && !done && <span className="moved-badge" title={`Deadline moved ${task.deadline_changes} time${task.deadline_changes === 1 ? '' : 's'}. Open the task to see why`}><Icon name="calendar" size={10} />moved</span>}
        {task.comment_count > 0 && <span className="stat" title="Comments"><Icon name="comment" size={12} />{task.comment_count}</span>}
        {task.attachment_count > 0 && <span className="stat" title="Documents"><Icon name="files" size={12} />{task.attachment_count}</span>}
        {(task.recurrence || task.repeat_weeks != null) && <span className="stat" title={task.repeat_weeks != null ? `Repeat interval: ${task.repeat_weeks} weeks` : `Repeats ${task.recurrence}`}><Icon name="repeat" size={12} /></span>}
        <span className="spacer" />
        <AvatarStack ids={task.assignee_ids} size={22} />
      </div>
    </div>
  );
}

const FILTER_KEYS = ['assignee', 'project', 'priority', 'label', 'due'];

/** Search + one "Filter" button. Active filters show as removable chips. */
export function FilterBar({ filters, setFilters, children, hide = [] }) {
  const { userList, projectList, labelList, users, projects, labels } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value || undefined });
  const keys = FILTER_KEYS.filter((k) => !hide.includes(k));
  const active = keys.filter((k) => filters[k]);
  const describe = (k, v) => ({
    assignee: v === 'me' ? 'Assigned to me' : v === 'none' ? 'Unassigned' : users[v]?.name,
    project: v === 'none' ? 'No project' : projects[v]?.name,
    priority: PRIORITY[v]?.label + ' priority',
    label: '#' + (labels[v]?.name || ''),
    due: { overdue: 'Overdue', week: 'Due this week', none: 'No due date' }[v],
  }[k]);

  return (
    <div className="filterbar">
      <div className="search-box">
        <Icon name="search" size={14} />
        <input placeholder="Search tasks" value={filters.q || ''} onChange={set('q')} aria-label="Search tasks" />
        {filters.q && <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setFilters({ ...filters, q: undefined })} aria-label="Clear search"><Icon name="close" size={12} /></button>}
      </div>
      <div className="picker-wrap" ref={ref}>
        <button className={`btn sm ${active.length ? 'tinted' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name="flag" size={13} /> Filter{active.length ? ` · ${active.length}` : ''}
        </button>
        {open && (
          <div className="popover filter-pop">
            {keys.includes('assignee') && (
              <label className="field">Person
                <select className="select sm" value={filters.assignee || ''} onChange={set('assignee')}>
                  <option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Unassigned</option>
                  {userList.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            )}
            {keys.includes('project') && (
              <label className="field">Project
                <select className="select sm" value={filters.project || ''} onChange={set('project')}>
                  <option value="">All projects</option><option value="none">No project</option>
                  {projectList.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            <label className="field">Priority
              <select className="select sm" value={filters.priority || ''} onChange={set('priority')}>
                <option value="">Any</option>{PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            {labelList.length > 0 && (
              <label className="field">Label
                <select className="select sm" value={filters.label || ''} onChange={set('label')}>
                  <option value="">Any</option>{labelList.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
            )}
            <label className="field">Due
              <select className="select sm" value={filters.due || ''} onChange={set('due')}>
                <option value="">Any time</option><option value="overdue">Overdue</option><option value="week">Within 7 days</option><option value="none">No due date</option>
              </select>
            </label>
            <label className="toggle-row"><input type="checkbox" checked={!!filters.hideDone} onChange={(e) => setFilters({ ...filters, hideDone: e.target.checked })} /> Hide completed</label>
          </div>
        )}
      </div>
      {active.map((k) => (
        <span key={k} className="filter-chip">{describe(k, filters[k])}
          <button onClick={() => setFilters({ ...filters, [k]: undefined })} aria-label="Remove filter"><Icon name="close" size={11} /></button>
        </span>
      ))}
      {filters.hideDone && <span className="filter-chip">Hiding done<button onClick={() => setFilters({ ...filters, hideDone: false })} aria-label="Show done"><Icon name="close" size={11} /></button></span>}
      <span className="filterbar-spacer" style={{ flex: 1 }} />
      {children}
    </div>
  );
}
