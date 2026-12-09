// Insights that answer real questions: are we delivering on time, getting faster or slower, is work piling up,
// who is overloaded, what is stuck, and which projects need attention. Worked out from the tasks already in
// the app, so it's instant and works offline.
import { useMemo } from 'react';
import { Avatar, Icon } from '../components/ui.jsx';

import { DAY, computeInsights, day, days, highlights, pct } from '../insights.js';

function Trend({ now, before, unit = '', better = 'up' }) {
  if (now == null || before == null || now === before) return null;
  const up = now > before;
  const good = better === 'up' ? up : !up;
  return <span className={`ins-trend ${good ? 'good' : 'bad'}`}>{up ? '▲' : '▼'} {Math.abs(Math.round((now - before) * 10) / 10)}{unit}</span>;
}

export default function InsightsMore({ taskList, users, projects, onOpenTask, onOpenProject }) {
  const x = useMemo(() => computeInsights(taskList), [taskList]);
  const notes = useMemo(() => highlights(x, users), [x, users]);
  const maxWeek = Math.max(1, ...x.weeks.map((w) => Math.max(w.done, w.created)));
  const prioTotal = Math.max(1, Object.values(x.priorities).reduce((a, b) => a + b, 0));
  return (
    <section className="ins" aria-labelledby="ins-title">
      <header className="ins-head">
        <h2 id="ins-title" className="h3">How the team is doing</h2>
        <span className="hint">Last 30 days, compared with the 30 days before</span>
      </header>

      <div className="ins-stand">
        <h3><Icon name="sparkle" size={15} /> What stands out</h3>
        <ul>{notes.map(([tone, text], i) => <li key={i} className={tone}>{text}</li>)}</ul>
      </div>

      <div className="ins-kpis">
        <div className="ins-kpi"><span>Finished</span><b>{x.done30}</b><Trend now={x.done30} before={x.donePrev} /><small>tasks done in 30 days</small></div>
        <div className="ins-kpi"><span>On time</span><b>{x.onTime.rate == null ? '–' : `${x.onTime.rate}%`}</b><Trend now={x.onTime.rate} before={x.onTimePrev.rate} unit=" pts" /><small>{x.onTime.n ? `of ${x.onTime.n} with a deadline` : 'no deadlines yet'}</small></div>
        <div className="ins-kpi"><span>Time to finish</span><b>{days(x.cycle)}</b><Trend now={x.cycle} before={x.cyclePrev} unit=" d" better="down" /><small>median, created → done</small></div>
        <div className="ins-kpi"><span>Flow</span><b>{x.created30 - x.done30 > 0 ? `+${x.created30 - x.done30}` : x.created30 - x.done30}</b><small>{x.created30} added · {x.done30} finished</small></div>
        <div className="ins-kpi"><span>Due this week</span><b>{x.dueWeek.length}</b><small>{x.overdue.length} already overdue</small></div>
      </div>

      <div className="ins-grid">
        <div className="panel ins-weeks">
          <div className="panel-h"><h3 className="h3">Finished and added, by week</h3><span className="ins-legend"><i className="done" /> finished <i className="created" /> added</span></div>
          <div className="panel-b">
            <div className="ins-bars" role="img" aria-label={`Tasks finished per week over 8 weeks: ${x.weeks.map((w) => w.done).join(', ')}`}>
              {x.weeks.map((w) => <div key={w.label} className="ins-bar"><div className="ins-bar-stack"><i className="created" style={{ height: `${(w.created / maxWeek) * 100}%` }} /><i className="done" style={{ height: `${(w.done / maxWeek) * 100}%` }} /></div><small>{w.label}</small><b>{w.done}</b></div>)}
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-h"><h3 className="h3">Open work by urgency</h3><span className="hint">{x.openCount} open</span></div>
          <div className="panel-b ins-prio">
            {[['urgent', 'Urgent'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].map(([k, l]) => <div key={k} className={`ins-prio-row ${k}`}><span>{l}</span><div><i style={{ width: `${(x.priorities[k] / prioTotal) * 100}%` }} /></div><b>{x.priorities[k]}</b></div>)}
          </div>
        </div>

        <div className="panel ins-people">
          <div className="panel-h"><h3 className="h3">People</h3><span className="hint">open now · finished in 30 days · on time</span></div>
          <div className="panel-b">
            {!x.team.length && <p className="hint">Assign tasks to see each person’s load.</p>}
            <table className="ins-table"><tbody>
              {x.team.slice(0, 10).map((p) => <tr key={p.id}>
                <td><Avatar user={users[p.id]} size={24} /> <span>{users[p.id]?.name || 'Former member'}</span></td>
                <td><b>{p.open}</b> open{p.overdue ? <span className="ins-chip warn">{p.overdue} overdue</span> : null}{x.avgOpen >= 2 && p.open >= x.avgOpen * 1.8 ? <span className="ins-chip warn">heavy</span> : null}</td>
                <td>{p.done30} done</td>
                <td>{p.onTimeDue ? `${pct(p.onTimeHit, p.onTimeDue)}%` : '–'}</td>
              </tr>)}
            </tbody></table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-h"><h3 className="h3">Stuck for a week</h3><span className="hint">no changes in 7+ days</span></div>
          <div className="panel-b ins-list">
            {!x.stuck.length && <p className="hint">Nothing is stuck. Good flow.</p>}
            {x.stuck.slice(0, 6).map((t) => <button key={t.id} type="button" onClick={() => onOpenTask(t.id)}><span>{t.title}</span><small>{Math.floor((Date.now() - day(t.updated_at || t.created_at)) / DAY)} days · {t.assignee_ids?.map((id) => users[id]?.name?.split(' ')[0]).filter(Boolean).join(', ') || 'no owner'}</small></button>)}
          </div>
        </div>

        <div className="panel ins-projects">
          <div className="panel-h"><h3 className="h3">Project health</h3></div>
          <div className="panel-b">
            {!x.projects.length && <p className="hint">Group tasks into projects to see their progress here.</p>}
            {x.projects.sort((a, b) => b.overdue - a.overdue || b.open - a.open).slice(0, 8).map((p) => {
              const proj = projects[p.id];
              const share = pct(p.done, p.total) || 0;
              return <button key={p.id} type="button" className="ins-proj" onClick={() => onOpenProject(p.id)}>
                <span className="ins-proj-name"><i style={{ background: proj?.color }} />{proj?.name || 'Project'}</span>
                <span className="ins-proj-bar"><i style={{ width: `${share}%` }} /></span>
                <small>{share}% done · {p.open} open{p.overdue ? ` · ${p.overdue} overdue` : ''}</small>
              </button>;
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
