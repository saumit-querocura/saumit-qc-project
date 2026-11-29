import { useStore } from '../store.jsx';
import { dueInfo, fmtMinutes, PRIORITIES } from '../lib.js';
import { AvatarStack, Icon, LabelChip, PriorityBadge } from './ui.jsx';

export function DueChip({ task }) {
  const d = dueInfo(task);
  if (!d) return null;
  return (
    <span className={`chip ${d.overdue ? 'overdue' : d.soon ? 'soon' : ''}`} title={`Due ${task.due_date}`}>
      <Icon name="calendar" size={11} /> {d.text}
    </span>
  );
}

export function TaskCard({ task, onOpen, draggable, onDragStart, onDragEnd, className = '', showProject = true }) {
  const { labels, projects, timer } = useStore();
  const project = projects[task.project_id];
  const done = task.status === 'done';
  const checkPct = task.checklist_total ? (task.checklist_done / task.checklist_total) * 100 : null;
  return (
    <div
      className={`card ${done ? 'done' : ''} ${className}`}
      onClick={() => onOpen(task.id)}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      data-task={task.id}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div className="title" style={{ flex: 1 }}>{task.title}</div>
        <PriorityBadge priority={task.priority} showLabel={false} />
      </div>
      {(task.label_ids.length > 0 || task.is_blocked) && (
        <div className="meta">
          {task.is_blocked && <span className="chip blocked"><Icon name="lock" size={11} /> Blocked</span>}
          {task.label_ids.map((id) => <LabelChip key={id} label={labels[id]} />)}
        </div>
      )}
      {checkPct !== null && <div className="progress" title={`${task.checklist_done}/${task.checklist_total} checklist`}><i style={{ width: `${checkPct}%` }} /></div>}
      <div className="foot">
        <DueChip task={task} />
        <span className="meta">
          {task.subtask_total > 0 && <span className="stat" title="Subtasks"><Icon name="sub" size={12} />{task.subtask_done}/{task.subtask_total}</span>}
          {task.checklist_total > 0 && <span className="stat" title="Checklist"><Icon name="checklist" size={12} />{task.checklist_done}/{task.checklist_total}</span>}
          {task.comment_count > 0 && <span className="stat" title="Comments"><Icon name="comment" size={12} />{task.comment_count}</span>}
          {(task.tracked_minutes > 0 || timer?.task_id === task.id) && (
            <span className="stat" title="Time tracked" style={timer?.task_id === task.id ? { color: 'var(--coral)' } : null}><Icon name="clock" size={12} />{fmtMinutes(task.tracked_minutes)}</span>
          )}
          {task.recurrence && <span className="stat" title={`Repeats ${task.recurrence}`}><Icon name="repeat" size={12} /></span>}
        </span>
        <span className="spacer" />
        <AvatarStack ids={task.assignee_ids} size={22} />
      </div>
      {showProject && project && (
        <div className="foot" style={{ marginTop: -2 }}>
          <span className="proj"><i className="dot" style={{ background: project.color }} />{project.name}</span>
          <span className="spacer" />
          <span className="id">#{task.id}</span>
        </div>
      )}
    </div>
  );
}

export function FilterBar({ filters, setFilters, children, hide = [] }) {
  const { userList, projectList, labelList } = useStore();
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value || undefined });
  const active = ['assignee', 'project', 'priority', 'label', 'due', 'q'].filter((k) => filters[k] && !hide.includes(k)).length;
  return (
    <div className="filterbar">
      <input className="input sm" placeholder="Filter tasks…" value={filters.q || ''} onChange={set('q')} />
      {!hide.includes('assignee') && (
        <select className="select sm" value={filters.assignee || ''} onChange={set('assignee')} aria-label="Assignee">
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {userList.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      )}
      {!hide.includes('project') && (
        <select className="select sm" value={filters.project || ''} onChange={set('project')} aria-label="Project">
          <option value="">All projects</option>
          <option value="none">No project</option>
          {projectList.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <select className="select sm" value={filters.priority || ''} onChange={set('priority')} aria-label="Priority">
        <option value="">Any priority</option>
        {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
      {labelList.length > 0 && (
        <select className="select sm" value={filters.label || ''} onChange={set('label')} aria-label="Label">
          <option value="">Any label</option>
          {labelList.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      )}
      <select className="select sm" value={filters.due || ''} onChange={set('due')} aria-label="Due date">
        <option value="">Any due date</option>
        <option value="overdue">Overdue</option>
        <option value="week">Due within 7 days</option>
        <option value="none">No due date</option>
      </select>
      {active > 0 && <button className="btn ghost sm" onClick={() => setFilters({ hideDone: filters.hideDone, view: filters.view })}>Clear ({active})</button>}
      <span style={{ flex: 1 }} />
      {children}
    </div>
  );
}
