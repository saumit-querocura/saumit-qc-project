import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { dueInfo, fmtMinutes, sortTasks, STATUSES, todayStr, addDays } from '../lib.js';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip } from '../components/tasks.jsx';
import { Avatar, Icon, PriorityBadge } from '../components/ui.jsx';

/** A project's home: progress, what's next, who's involved and shared notes. */
export default function ProjectOverview({ project, onQuickAdd }) {
  const { taskList, users, setOpenTaskId, canManage, saveProjectNotes, toast } = useStore();
  const tasks = useMemo(() => taskList.filter((t) => t.project_id === project.id && !t.parent_id), [taskList, project.id]);
  const done = tasks.filter((t) => t.status === 'done').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const today = todayStr();
  const open = tasks.filter((t) => t.status !== 'done');
  const overdue = open.filter((t) => dueInfo(t)?.overdue);
  const next = sortTasks(open.filter((t) => t.due_date && t.due_date <= addDays(today, 14)), 'due').slice(0, 6);
  const people = useMemo(() => {
    const m = {};
    for (const t of tasks) for (const u of t.assignee_ids) { const p = (m[u] ||= { open: 0, done: 0 }); t.status === 'done' ? p.done++ : p.open++; }
    return Object.entries(m).map(([id, v]) => ({ id: Number(id), ...v })).sort((a, b) => b.open - a.open);
  }, [tasks]);
  const minutes = tasks.reduce((a, t) => a + t.tracked_minutes, 0);
  const est = open.reduce((a, t) => a + (t.estimate_hours || 0), 0);
  const [notes, setNotes] = useState(project.notes || '');
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setNotes(project.notes || ''); }, [project.notes, editing]);
  const r = 46, c = 2 * Math.PI * r;

  return (
    <div className="content project-ov">
      <div className="ov-top">
        <section className="soft-panel ov-progress">
          <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
            <circle cx="60" cy="60" r={r} fill="none" stroke="var(--sunken)" strokeWidth="12" />
            <circle cx="60" cy="60" r={r} fill="none" stroke={project.color} strokeWidth="12" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform="rotate(-90 60 60)" />
            <text x="60" y="66" textAnchor="middle" fontSize="24" fontWeight="700" fill="var(--text)" fontFamily="Space Grotesk">{pct}%</text>
          </svg>
          <div>
            <h3>{done} of {tasks.length} tasks done</h3>
            <div className="ov-status">
              {STATUSES.map((s) => { const n = tasks.filter((t) => t.status === s.id).length; return n ? <span key={s.id}><i className="dot" style={{ background: s.color }} />{s.label} <b>{n}</b></span> : null; })}
            </div>
            <div className="muted small" style={{ marginTop: 8 }}>{fmtMinutes(minutes)} tracked · {est ? `${+est.toFixed(1)}h estimated left` : 'no estimates left'}{overdue.length ? ` · ` : ''}{overdue.length ? <b style={{ color: 'var(--coral)' }}>{overdue.length} overdue</b> : null}</div>
          </div>
          <button className="btn primary" style={{ marginLeft: 'auto', alignSelf: 'flex-start' }} onClick={() => onQuickAdd({ project_id: project.id })}><Icon name="plus" size={14} /> Add task</button>
        </section>
      </div>

      <div className="ov-grid">
        <section className="soft-panel">
          <header className="soft-h"><h2>Coming up</h2><span className="muted">next 14 days</span></header>
          {next.length ? next.map((t) => (
            <div key={t.id} className="mini-task" onClick={() => setOpenTaskId(t.id)}>
              <PriorityBadge priority={t.priority} showLabel={false} />
              <span className="t">{t.title}</span>
              {t.assignee_ids[0] && <Avatar user={users[t.assignee_ids[0]]} size={22} />}
              <DueChip task={t} /> <TaskRiskBadge task={t} />
            </div>
          )) : <p className="muted small" style={{ margin: 0 }}>Nothing due in the next two weeks.</p>}
          {overdue.length > 0 && (
            <>
              <h4 className="ov-sub">Overdue</h4>
              {overdue.map((t) => (
                <div key={t.id} className="mini-task" onClick={() => setOpenTaskId(t.id)}>
                  <PriorityBadge priority={t.priority} showLabel={false} /><span className="t">{t.title}</span><DueChip task={t} /> <TaskRiskBadge task={t} />
                </div>
              ))}
            </>
          )}
        </section>

        <section className="soft-panel">
          <header className="soft-h"><h2>People</h2></header>
          {people.length ? people.map((p) => users[p.id] && (
            <div key={p.id} className="ov-person">
              <Avatar user={users[p.id]} size={30} showPresence />
              <span className="nm">{users[p.id].name}</span>
              <span className="muted small">{p.open} open · {p.done} done</span>
            </div>
          )) : <p className="muted small" style={{ margin: 0 }}>Nobody is assigned to this project's tasks yet.</p>}
        </section>

        <section className="soft-panel ov-notes">
          <header className="soft-h">
            <h2>Project notes</h2>
            {canManage && !editing && <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setEditing(true)}><Icon name="edit" size={13} /> Edit</button>}
          </header>
          {editing ? (
            <>
              <textarea autoFocus className="textarea" rows={10} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Goals, key links, decisions, contacts…" />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button className="btn primary sm" onClick={() => saveProjectNotes(project.id, notes).then(() => { setEditing(false); toast('Notes saved', 'success'); }).catch(() => {})}>Save</button>
                <button className="btn sm" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </>
          ) : project.notes ? <div className="notes-view">{project.notes}</div>
            : <p className="muted small" style={{ margin: 0 }}>{canManage ? 'Add goals, key links, decisions and contacts so everyone has the context.' : 'No notes yet.'}</p>}
        </section>
      </div>
    </div>
  );
}
