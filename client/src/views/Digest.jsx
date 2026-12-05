import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { fmtMinutes } from '../lib.js';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip } from '../components/tasks.jsx';
import { Avatar, Icon, PriorityBadge, StatusPill } from '../components/ui.jsx';

const PERIODS = [['today', 'Today'], ['yesterday', 'Last workday'], ['week', 'This week'], ['7d', 'Last 7 days']];

/** Team digest + standup notes. All summaries are generated on the team server; no data leaves it. */
export default function Digest() {
  const { api, me, users, subscribe, toast, team } = useStore();
  const [period, setPeriod] = useState(() => { try { return localStorage.getItem('qc.digest.period') || 'today'; } catch { return 'today'; } });
  const [d, setD] = useState(null);
  const [standupFor, setStandupFor] = useState(me.id);
  const [su, setSu] = useState(null);

  const load = useCallback(() => {
    api(`/digest?period=${period}`).then(setD).catch(() => {});
  }, [api, period]);
  const loadStandup = useCallback(() => {
    api(`/digest/standup?user=${standupFor}`).then(setSu).catch(() => {});
  }, [api, standupFor]);

  useEffect(() => { setD(null); load(); try { localStorage.setItem('qc.digest.period', period); } catch { /* ignore */ } }, [load, period]);
  useEffect(() => { loadStandup(); }, [loadStandup]);
  useEffect(() => {
    let t;
    const off = subscribe((m) => { if (m.type.startsWith('task:') || m.type === 'comment:created') { clearTimeout(t); t = setTimeout(() => { load(); loadStandup(); }, 800); } });
    return () => { off(); clearTimeout(t); };
  }, [subscribe, load, loadStandup]);

  const copy = (text, what) => {
    navigator.clipboard?.writeText(text).then(() => toast(`${what} copied`, 'success'), () => toast('Could not copy', 'error'));
  };
  const digestText = d && [
    `${team.name}: ${d.label}`,
    '',
    ...d.summary.map((l) => `• ${l}`),
    ...(d.completed.length ? ['', 'Completed:', ...d.completed.slice(0, 15).map((t) => `✓ #${t.id} ${t.title}${t.assignee_ids.length ? ` (${t.assignee_ids.map((u) => users[u]?.name.split(' ')[0]).join(', ')})` : ''}`)] : []),
    ...(d.overdue.length ? ['', 'Overdue:', ...d.overdue.map((t) => `! #${t.id} ${t.title}, due ${t.due_date}`)] : []),
  ].join('\n');

  return (
    <div className="content">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
        <div className="seg">
          {PERIODS.map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}
        </div>
        <span className="hint"><Icon name="lock" size={12} /> Generated on your team server. Nothing is sent outside.</span>
        <span style={{ flex: 1 }} />
        {d && <button className="btn sm" onClick={() => copy(digestText, 'Digest')}><Icon name="checklist" size={13} /> Copy digest</button>}
      </div>

      {!d ? <div className="skeleton-list" style={{ maxWidth: 'none' }}>{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: i ? 260 : 200 }} />)}</div> : (
        <>
          <div className="panel digest-hero">
            <div className="digest-hero-text">
              <small>{d.label}</small>
              <h2>{d.headline}</h2>
              <ul>{d.summary.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
            <div className="digest-kpis">
              <Kpi label="Completed" value={d.counts.completed} color="var(--teal)" />
              <Kpi label="New" value={d.counts.created} color="var(--violet)" />
              <Kpi label="To review" value={d.counts.to_review} color="var(--st-review)" />
              <Kpi label="Overdue" value={d.counts.overdue} color={d.counts.overdue ? 'var(--coral)' : undefined} />
              <Kpi label="Comments" value={d.counts.comments} />
              <Kpi label="Tracked" value={fmtMinutes(d.counts.minutes)} />
            </div>
          </div>

          <div className="grid-2">
            <TaskListPanel title="Completed" icon="check" tasks={d.completed} empty="Nothing completed in this period yet." showDone />
            <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
              <TaskListPanel title="Needs attention" icon="flag" tasks={[...d.overdue, ...d.at_risk.filter((t) => !d.overdue.some((o) => o.id === t.id))]} tone="var(--coral)" empty="Nothing is overdue or at risk." badge={(t) => (d.overdue.some((o) => o.id === t.id) ? 'Overdue' : 'At risk')} />
              <TaskListPanel title="Blocked or stalled" icon="lock" tasks={[...d.blocked, ...d.stale.filter((t) => !d.blocked.some((b) => b.id === t.id))]} empty="Nothing is blocked or stalled."
                badge={(t) => { const s = d.stale.find((x) => x.id === t.id); return d.blocked.some((b) => b.id === t.id) ? 'Blocked' : s ? `Idle ${s.idle_days}d` : null; }} />
              {d.unassigned.length > 0 && <TaskListPanel title="Nobody assigned" icon="user" tasks={d.unassigned} empty="" />}
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-h">
                <h3>Standup notes</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select className="select sm" value={standupFor} onChange={(e) => setStandupFor(Number(e.target.value))} aria-label="Standup for">
                    {Object.values(users).filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name)).map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === me.id ? ' (you)' : ''}</option>)}
                  </select>
                  {su && <button className="btn sm primary" onClick={() => copy(su.text, 'Standup')}>Copy</button>}
                </div>
              </div>
              <div className="panel-b">{su ? <Standup su={su} /> : <div className="hint">Loading…</div>}</div>
            </div>
            <div className="panel">
              <div className="panel-h"><h2 className="h3">By person</h2><span className="hint">{d.label.toLowerCase()}</span></div>
              <div className="panel-b" style={{ display: 'grid', gap: 2 }}>
                {d.people.map((p) => users[p.user_id] && (
                  <button key={p.user_id} className="person-row" onClick={() => setStandupFor(p.user_id)} title="Show standup notes">
                    <Avatar user={users[p.user_id]} size={28} showPresence />
                    <span className="nm">{users[p.user_id].name}</span>
                    <span className="chip" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>✓ {p.completed.length}</span>
                    <span className="chip">{p.in_progress.length} active</span>
                    {p.overdue.length > 0 && <span className="chip overdue">{p.overdue.length} overdue</span>}
                    {p.blocked.length > 0 && <span className="chip blocked">{p.blocked.length} blocked</span>}
                    <span className="hint" style={{ marginLeft: 'auto' }}>{p.minutes ? fmtMinutes(p.minutes) : ''}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, color }) {
  return <div className="kpi"><b style={color ? { color } : null}>{value}</b><small>{label}</small></div>;
}

function TaskListPanel({ title, icon, tasks, empty, tone, badge, showDone }) {
  const { setOpenTaskId, users } = useStore();
  return (
    <div className="panel">
      <div className="panel-h"><h3 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Icon name={icon} size={15} style={tone ? { color: tone } : null} />{title}</h3><span className="hint">{tasks.length}</span></div>
      <div className="panel-b" style={{ paddingTop: 4, paddingBottom: 4, maxHeight: 340, overflowY: 'auto' }}>
        {tasks.map((t) => (
          <div key={t.id} className="mini-task" onClick={() => setOpenTaskId(t.id)}>
            <PriorityBadge priority={t.priority} showLabel={false} />
            <span className="t" style={showDone ? { color: 'var(--ink)' } : null}>{t.title}</span>
            {badge && badge(t) && <span className={`chip ${/Overdue|Blocked/.test(badge(t)) ? 'overdue' : 'soon'}`}>{badge(t)}</span>}
            {!showDone && <DueChip task={t} />} <TaskRiskBadge task={t} />
            <span className="avatar-stack">{t.assignee_ids.slice(0, 2).map((u) => <Avatar key={u} user={users[u]} size={20} />)}</span>
          </div>
        ))}
        {!tasks.length && empty && <div className="hint" style={{ padding: '12px 0' }}>{empty}</div>}
      </div>
    </div>
  );
}

function Standup({ su }) {
  const { setOpenTaskId } = useStore();
  const Row = ({ t, prefix }) => (
    <li><button className="link-btn" onClick={() => setOpenTaskId(t.id)}>{prefix} #{t.id} {t.title}</button> {t.status !== 'done' && <StatusPill status={t.status} />} <DueChip task={t} /> <TaskRiskBadge task={t} /></li>
  );
  return (
    <div className="standup">
      <h4>{su.previous_label}{su.minutes ? ` · ${fmtMinutes(su.minutes)} tracked` : ''}</h4>
      <ul>
        {su.yesterday.completed.map((t) => <Row key={t.id} t={t} prefix="✓" />)}
        {su.yesterday.progressed.slice(0, 6).map((t) => <Row key={t.id} t={t} prefix="↻" />)}
        {!su.yesterday.completed.length && !su.yesterday.progressed.length && <li className="hint">No tracked activity</li>}
      </ul>
      {su.done_today.length > 0 && <><h4>Done so far today</h4><ul>{su.done_today.map((t) => <Row key={t.id} t={t} prefix="✓" />)}</ul></>}
      <h4>Today</h4>
      <ul>
        {su.today.map((t) => <Row key={t.id} t={t} prefix="→" />)}
        {!su.today.length && <li className="hint">Nothing planned. Pick something from the backlog.</li>}
      </ul>
      <h4>Blockers</h4>
      <ul>
        {su.blockers.map((t) => <Row key={t.id} t={t} prefix="⛔" />)}
        {!su.blockers.length && <li className="hint">None</li>}
      </ul>
    </div>
  );
}
