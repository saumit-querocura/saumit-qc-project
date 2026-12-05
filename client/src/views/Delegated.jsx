import FoldlingDock from '../components/FoldlingDock.jsx';
import { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { dueInfo, sortTasks, timeAgo } from '../lib.js';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip } from '../components/tasks.jsx';
import { Avatar, Icon, PriorityBadge, StatusPill } from '../components/ui.jsx';
import { NudgeButton, useWorkload } from '../components/assign.jsx';

/** Everything you handed to other people, so nothing you delegated gets lost. */
export default function Delegated({ onQuickAdd }) {
  const { me, taskList, users, setOpenTaskId } = useStore();
  const [show, setShow] = useState('open');
  const workload = useWorkload();

  const { groups, counts } = useMemo(() => {
    const rows = [];
    for (const t of taskList) {
      for (const a of t.assignments || []) {
        if (a.assigned_by === me.id && a.user_id !== me.id) rows.push({ t, a });
      }
    }
    const counts = {
      waiting: rows.filter((r) => r.a.state === 'pending' && r.t.status !== 'done').length,
      active: rows.filter((r) => r.a.state === 'accepted' && r.t.status !== 'done').length,
      overdue: rows.filter((r) => dueInfo(r.t)?.overdue).length,
      done: rows.filter((r) => r.t.status === 'done').length,
    };
    const visible = rows.filter((r) => (show === 'done' ? r.t.status === 'done' : r.t.status !== 'done'));
    const by = new Map();
    for (const r of visible) { if (!by.has(r.a.user_id)) by.set(r.a.user_id, []); by.get(r.a.user_id).push(r); }
    const groups = [...by.entries()].map(([uid, list]) => ({
      uid, list: sortTasks(list.map((r) => r.t), 'smart').map((t) => list.find((r) => r.t.id === t.id)),
    })).sort((x, y) => (users[x.uid]?.name || '').localeCompare(users[y.uid]?.name || ''));
    return { groups, counts };
  }, [taskList, me.id, show, users]);

  return (
    <div className="content">
      <div className="deleg-stats">
        <Stat n={counts.waiting} label="Waiting to accept" tone="warn" />
        <Stat n={counts.active} label="Accepted & open" tone="accent" />
        <Stat n={counts.overdue} label="Overdue" tone={counts.overdue ? 'danger' : ''} />
        <Stat n={counts.done} label="Completed" tone="done" />
        <span style={{ flex: 1 }} />
        <div className="seg">
          <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>Open</button>
          <button className={show === 'done' ? 'on' : ''} onClick={() => setShow('done')}>Completed</button>
        </div>
        <button className="btn primary" onClick={() => onQuickAdd({})}><Icon name="plus" size={14} /> Assign a task</button>
      </div>

      {groups.length === 0 && (
        <div className="soft-panel empty-art">
          <Icon name="sub" size={34} />
          <b>{show === 'open' ? 'Nothing delegated right now' : 'Nothing completed yet'}</b>
          <span>When you assign a task to a teammate it appears here, so you can see who accepted it and how it's going.</span>
        </div>
      )}

      <FoldlingDock id="delegated-corner" />
      <div className="deleg-groups">
        {groups.map(({ uid, list }) => (
          <section key={uid} className="soft-panel">
            <header className="soft-h" style={{ alignItems: 'center' }}>
              <Avatar user={users[uid]} size={34} showPresence />
              <div>
                <h2 style={{ fontSize: 16 }}>{users[uid]?.name || 'Former member'}</h2>
                <span className="muted small">{workload[uid]?.open || 0} open in total{workload[uid]?.overdue ? ` · ${workload[uid].overdue} overdue` : ''}</span>
              </div>
              <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => onQuickAdd({ assignee_ids: [uid] })}><Icon name="plus" size={13} /> Assign more</button>
            </header>
            <ul className="deleg-list">
              {list.map(({ t, a }) => (
                <li key={t.id} onClick={() => setOpenTaskId(t.id)}>
                  <PriorityBadge priority={t.priority} showLabel={false} />
                  <div className="dl-body">
                    <span className="dl-title">{t.title}</span>
                    <span className="dl-meta">
                      {a.state === 'pending' && t.status !== 'done' ? <span className="tag warn">Waiting to accept · sent {timeAgo(a.assigned_at)}</span> : <StatusPill status={t.status} />}
                      {t.is_blocked && <span className="tag danger"><Icon name="lock" size={11} /> Blocked</span>}
                      <DueChip task={t} /> <TaskRiskBadge task={t} />
                      {t.deadline_changes > 0 && t.status !== 'done' && <span className="moved-badge" title="Open the task to see who moved it and why"><Icon name="calendar" size={10} />deadline moved{t.deadline_changes > 1 ? ` ×${t.deadline_changes}` : ''}</span>}
                    </span>
                    {t.status !== 'done' && t.progress_pct > 0 && <span className="plan-progress" title={`${t.progress_pct}% done`}><i style={{ width: `${t.progress_pct}%` }} /></span>}
                  </div>
                  {t.status !== 'done' && <span className="dl-pct">{t.progress_pct}%</span>}
                  <NudgeButton task={t} className="btn ghost sm" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Stat({ n, label, tone }) {
  return <div className={`deleg-stat ${tone}`}><b>{n}</b><span>{label}</span></div>;
}
