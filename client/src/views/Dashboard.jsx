import FoldlingDock from '../components/FoldlingDock.jsx';
import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { fmtMinutes, STATUSES, timeAgo } from '../lib.js';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip } from '../components/tasks.jsx';
import { describeActivity } from '../components/TaskDrawer.jsx';
import { Avatar, Icon, PriorityBadge } from '../components/ui.jsx';
import WorkloadCapacity from '../components/WorkloadCapacity.jsx';
import PersonalInsights from '../components/PersonalInsights.jsx';
import InsightsMore from './InsightsMore.jsx';


export default function Dashboard({ onQuickAdd }) {
  const { api, me, users, tasks, projects, setOpenTaskId, setRoute, activity, loadActivity, subscribe, workspacePlan } = useStore();
  const [d, setD] = useState(null);
  useEffect(() => {
    let t;
    const load = () => api('/dashboard').then(setD).catch(() => {});
    load();
    loadActivity().catch(() => {});
    const off = subscribe((m) => { if (m.type.startsWith('task:')) { clearTimeout(t); t = setTimeout(load, 600); } });
    return () => { off(); clearTimeout(t); };
  }, [api, loadActivity, subscribe]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  if (!d) return <div className="content insights-page"><div className="skeleton-list" style={{ maxWidth: 'none' }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: i ? 220 : 110 }} />)}</div></div>;
  const total = Object.values(d.byStatus).reduce((a, b) => a + b, 0);
  const open = total - (d.byStatus.done || 0);
  const maxTrend = Math.max(1, ...d.trend.map((x) => Math.max(x.completed, x.created)));
  const myTasks = Object.values(tasks).filter((t) => t.assignee_ids.includes(me.id) && t.status !== 'done')
    .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')).slice(0, 7);
  const maxLoad = Math.max(1, ...d.workload.map((w) => w.open));

  return (
    <div className="content insights-page">
      {workspacePlan?.kind === 'personal' && workspacePlan.capabilities?.personal_insights && <PersonalInsights key={workspacePlan.id} teamId={workspacePlan.id} />}
      <div className="stats">
        <Tile label="Open team tasks" value={open} sub={`${total} total`} onClick={() => setRoute({ view: 'all' })} />
        <Tile label="In progress" value={d.byStatus.in_progress || 0} sub={`${d.byStatus.review || 0} in review`} onClick={() => setRoute({ view: 'all' })} />
        <Tile label="Overdue" value={d.overdue.length} sub={d.overdue.length ? 'Needs attention' : 'All on track'} color={d.overdue.length ? 'var(--coral)' : undefined} onClick={() => setRoute({ view: 'all' })} />
        <Tile label="Completed (14 days)" value={d.trend.reduce((a, x) => a + x.completed, 0)} sub={`${d.trend.reduce((a, x) => a + x.created, 0)} created`} />
      </div>

      <InsightsMore taskList={Object.values(tasks)} users={users} projects={projects} onOpenTask={setOpenTaskId} onOpenProject={(id) => setRoute({ view: 'project', id })} />

      <div className="grid-2">
        <div className="panel">
          <div className="panel-h"><h2 className="h3">My focus</h2><button className="btn ghost sm" onClick={() => setRoute({ view: 'my' })}>View all <Icon name="chevron" size={13} /></button></div>
          <div className="panel-b" style={{ paddingTop: 4, paddingBottom: 4 }}>
            {myTasks.length ? myTasks.map((t) => (
              <button type="button" key={t.id} className="mini-task insights-focus-task" onClick={() => setOpenTaskId(t.id)}>
                <PriorityBadge priority={t.priority} showLabel={false} />
                <span className="insights-focus-copy"><span className="t">{t.title}</span>
                  <span className="insights-focus-meta">
                    {projects[t.project_id] && <span className="hint">{projects[t.project_id].name}</span>}
                    <DueChip task={t} /> <TaskRiskBadge task={t} />
                  </span>
                </span>
                <Icon name="chevron" size={14} />
              </button>
            )) : <div className="empty"><b>You're all caught up</b>Nothing is assigned to you right now.</div>}
          </div>
        </div>
        <div className="panel">
          <div className="panel-h"><h2 className="h3">Status breakdown</h2><span className="hint">{total} tasks</span></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <div className="bar" style={{ height: 14 }}>
              {STATUSES.map((s) => <i key={s.id} title={`${s.label}: ${d.byStatus[s.id] || 0}`} style={{ width: `${((d.byStatus[s.id] || 0) / Math.max(total, 1)) * 100}%`, background: s.color }} />)}
            </div>
            <div className="legend">{STATUSES.map((s) => <span key={s.id}><i className="dot" style={{ background: s.color }} />{s.label} <b style={{ color: 'var(--text)' }}>{d.byStatus[s.id] || 0}</b></span>)}</div>
            <h4 style={{ fontSize: 13, marginTop: 6 }}>Last 14 days</h4>
            <Trend trend={d.trend} max={maxTrend} />
            <div className="legend"><span><i className="dot" style={{ background: 'var(--teal)' }} />Completed</span><span><i className="dot" style={{ background: 'var(--violet)' }} />Created</span></div>
          </div>
        </div>
      </div>

      <FoldlingDock id="insights-between-cards" />
      <div className="grid-2">
        <div className="panel">
          <div className="panel-h"><h2 className="h3">Team workload</h2><span className="hint">open tasks per person</span></div>
          <div className="panel-b">
            {d.workload.sort((a, b) => b.open - a.open).map((w) => users[w.user_id] && (
              <div key={w.user_id} className="workload-row" onClick={() => setRoute({ view: 'person', id: w.user_id })}>
                <span className="who"><Avatar user={users[w.user_id]} size={24} showPresence /><span>{users[w.user_id].name}</span></span>
                <div className="bar" title={`${w.open} open · ${w.in_progress} in progress · ${w.overdue} overdue`}>
                  <i style={{ width: `${(w.overdue / maxLoad) * 100}%`, background: 'var(--coral)' }} />
                  <i style={{ width: `${(w.in_progress / maxLoad) * 100}%`, background: 'var(--amber)' }} />
                  <i style={{ width: `${((w.open - w.in_progress - w.overdue) / maxLoad) * 100}%`, background: 'var(--mint-2)' }} />
                </div>
                <span className="hint" style={{ textAlign: 'right' }}>{w.open} open</span>
              </div>
            ))}
            <div className="legend" style={{ marginTop: 8 }}><span><i className="dot" style={{ background: 'var(--coral)' }} />Overdue</span><span><i className="dot" style={{ background: 'var(--amber)' }} />In progress</span><span><i className="dot" style={{ background: 'var(--mint-2)' }} />Other open</span></div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-h"><h2 className="h3" id="insights-activity-h">Team activity</h2></div>
          <div className="panel-b" style={{ maxHeight: 360, overflowY: 'auto' }} tabIndex={0} role="region" aria-labelledby="insights-activity-h">
            {activity.slice(0, 30).map((a) => (
              <div key={a.id} className="activity-row" style={{ cursor: a.task_id ? 'pointer' : 'default' }} onClick={() => a.task_id && tasks[a.task_id] && setOpenTaskId(a.task_id)}>
                <Avatar user={users[a.user_id]} size={20} />
                <span><b>{users[a.user_id]?.name.split(' ')[0] || 'Someone'}</b> {describeActivity(a, users, projects).replace('this task', 'a task')} {(tasks[a.task_id]?.title || a.task_title) && <>on <b>{tasks[a.task_id]?.title || a.task_title}</b></>} · {timeAgo(a.created_at)}</span>
              </div>
            ))}
            {!activity.length && <div className="hint">No activity yet.</div>}
          </div>
        </div>
      </div>

      {workspacePlan?.capabilities?.workload_capacity && <WorkloadCapacity key={workspacePlan.id} />}

      {d.projects.length > 0 && (
        <div className="panel">
          <div className="panel-h"><h2 className="h3">Projects</h2></div>
          <div className="panel-b" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
            {d.projects.map((p) => projects[p.id] && (
              <button key={p.id} className="panel" style={{ padding: 14, textAlign: 'left', display: 'grid', gap: 8 }} onClick={() => setRoute({ view: 'project', id: p.id })}>
                <b style={{ display: 'flex', gap: 8, alignItems: 'center' }}><i className="dot" style={{ background: projects[p.id].color }} />{projects[p.id].name}</b>
                <div className="progress"><i style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%`, background: projects[p.id].color }} /></div>
                <span className="hint">{p.done || 0} of {p.total} done</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, color, onClick }) {
  const Element = onClick ? 'button' : 'div';
  return (
    <Element className="panel stat-tile" onClick={onClick} style={onClick ? null : { cursor: 'default' }}>
      <small>{label}</small>
      <b style={color ? { color } : null}>{value}</b>
      <span className="sub">{sub}</span>
    </Element>
  );
}

function Trend({ trend, max }) {
  const W = 420, H = 110, pad = 4;
  const bw = (W - pad * 2) / trend.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Tasks created and completed per day">
      {trend.map((x, i) => {
        const hc = (x.completed / max) * H, hn = (x.created / max) * H;
        const xx = pad + i * bw;
        return (
          <g key={x.date}>
            <title>{`${x.date}: ${x.completed} completed, ${x.created} created`}</title>
            <rect x={xx + bw * 0.12} y={H - hn} width={bw * 0.36} height={Math.max(hn, 1)} rx={2} fill="var(--violet)" opacity={0.75} />
            <rect x={xx + bw * 0.52} y={H - hc} width={bw * 0.36} height={Math.max(hc, 1)} rx={2} fill="var(--teal)" />
            {i % 2 === 0 && <text x={xx + bw / 2} y={H + 13} fontSize="9" textAnchor="middle" fill="var(--muted)">{x.date.slice(8)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
