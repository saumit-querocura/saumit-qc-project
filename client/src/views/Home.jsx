import { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { logoOf } from '../brand.js';
import { addDays, dueInfo, PRIORITY, sortTasks, timeAgo, toDateStr, todayStr } from '../lib.js';
import { Avatar, Check, Icon } from '../components/ui.jsx';
import { DeclineModal } from '../components/assign.jsx';
import { LaunchChecklist } from '../components/Launch.jsx';
import { personalStats, tipOfTheDay } from '../achievements.js';

const DAILY_GOAL = 3;
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

/** The personal home: today's progress, what to do next, and the team's wins. */
export default function Home({ onQuickAdd }) {
  const { me, taskList, users, projects, setOpenTaskId, setFocusTaskId, updateTask, setRoute, acceptTask, team } = useStore();
  const [declining, setDeclining] = useState(null);
  const today = todayStr();

  const { mine, doneToday, upNext, later, streak, weekDone, teamWins, pending } = useMemo(() => {
    const mine = taskList.filter((t) => t.assignee_ids.includes(me.id));
    const pending = mine.filter((t) => t.status !== 'done' && t.assignments?.find((a) => a.user_id === me.id)?.state === 'pending');
    const localDay = (iso) => toDateStr(new Date(iso));
    const doneToday = mine.filter((t) => t.completed_at && localDay(t.completed_at) === today);
    const open = mine.filter((t) => t.status !== 'done');
    const rank = (t) => {
      const d = dueInfo(t);
      if (d?.overdue) return 0;
      if (t.due_date === today) return 1;
      if (t.status === 'in_progress') return 2;
      if (t.priority === 'urgent') return 3;
      if (t.status === 'review') return 4;
      return 5;
    };
    const ordered = sortTasks(open.filter((t) => t.status !== 'backlog'), 'smart').sort((a, b) => rank(a) - rank(b) || PRIORITY[a.priority].rank - PRIORITY[b.priority].rank);
    // Streak: consecutive working days (ending today or the last workday) with at least one completion
    const days = new Set(mine.filter((t) => t.completed_at).map((t) => localDay(t.completed_at)));
    let streak = 0;
    let d = new Date();
    if (!days.has(today)) d.setDate(d.getDate() - 1);
    for (let i = 0; i < 365; i++) {
      if (isWeekend(d)) { d.setDate(d.getDate() - 1); continue; }
      if (!days.has(toDateStr(d))) break;
      streak++;
      d.setDate(d.getDate() - 1);
    }
    const weekStart = addDays(today, -6);
    const weekDone = mine.filter((t) => t.completed_at && localDay(t.completed_at) >= weekStart).length;
    const teamWins = taskList.filter((t) => t.completed_at && !t.parent_id).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, 6);
    const accepted = ordered.filter((t) => !pending.includes(t));
    return { mine, doneToday, upNext: accepted.slice(0, 5), later: accepted.slice(5), streak, weekDone, teamWins, pending };
  }, [taskList, me.id, today]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const goal = Math.max(DAILY_GOAL, doneToday.length);
  const pct = Math.min(1, doneToday.length / DAILY_GOAL);
  const overdue = upNext.filter((t) => dueInfo(t)?.overdue).length;
  const mood = doneToday.length >= DAILY_GOAL ? 'Daily goal reached. Brilliant work!'
    : doneToday.length ? `${DAILY_GOAL - doneToday.length} more to hit your daily goal.`
    : upNext.length ? 'Pick one thing and get it moving.' : 'Your plate is clear.';

  return (
    <div className="content home">
      <section className="home-hero">
        <img className="hero-mark" src={logoOf(team?.brand)} alt="" />
        <div className="home-hero-copy">
          <p className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{greet}, <span>{me.name.split(' ')[0]}</span>.</h1>
          <p className="lede">{mood}{overdue ? ` ${overdue} ${overdue === 1 ? 'thing is' : 'things are'} overdue; start there.` : ''}</p>
          <p className="tip"><Icon name="bolt" size={13} /> {tipOfTheDay()}</p>
          <div className="home-actions">
            <button className="btn primary lg" onClick={() => setRoute({ view: 'myday' })}><Icon name="sun" size={16} /> Plan my day</button>
            <button className="btn lg glass" onClick={() => onQuickAdd({ assignee_ids: [me.id] })}><Icon name="plus" size={16} /> Add a task</button>
            {upNext[0] && <button className="btn lg glass" onClick={() => setFocusTaskId(upNext[0].id)} title="Open in focus mode"><Icon name="bolt" size={14} /> Focus on “{upNext[0].title.length > 32 ? upNext[0].title.slice(0, 31) + '…' : upNext[0].title}”</button>}
          </div>
        </div>
        <div className="home-stats">
          <Ring pct={pct} label={`${doneToday.length}/${goal}`} sub="done today" />
          <div className="home-stat"><b>{streak}</b><span>{streak === 1 ? 'day streak' : 'day streak'}</span><i className="flame" aria-hidden="true">{streak >= 3 ? '🔥' : '✨'}</i></div>
          <div className="home-stat"><b>{weekDone}</b><span>this week</span></div>
        </div>
      </section>

      <LaunchChecklist />
      {pending.length > 0 && (
        <section className="soft-panel incoming">
          <header className="soft-h"><h2>New for you</h2><span className="muted">{pending.length} waiting for your answer</span></header>
          <ul className="incoming-list">
            {pending.map((t) => {
              const a = t.assignments.find((x) => x.user_id === me.id);
              return (
                <li key={t.id}>
                  <Avatar user={users[a.assigned_by]} size={32} />
                  <div className="in-body" onClick={() => setOpenTaskId(t.id)}>
                    <span className="in-title">{t.title}</span>
                    <span className="muted small">from {users[a.assigned_by]?.name.split(' ')[0] || 'someone'} · {timeAgo(a.assigned_at)}{t.due_date ? ` · due ${dueInfo(t).text}` : ''}{t.priority === 'urgent' || t.priority === 'high' ? ` · ${PRIORITY[t.priority].label} priority` : ''}</span>
                  </div>
                  <button className="btn sm" onClick={() => setDeclining(t)}>Decline</button>
                  <button className="btn sm primary" onClick={() => acceptTask(t.id).catch(() => {})}><Icon name="check" size={13} /> Accept</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {declining && <DeclineModal task={declining} onClose={() => setDeclining(null)} />}

      <div className="home-grid">
        <section className="soft-panel">
          <header className="soft-h">
            <h2>Up next</h2>
            <span className="muted">{mine.filter((t) => t.status !== 'done').length} open</span>
            <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setRoute({ view: 'my' })}>All my work <Icon name="chevron" size={13} /></button>
          </header>
          {upNext.length ? (
            <ul className="focus-list">
              {upNext.map((t, i) => {
                const d = dueInfo(t);
                return (
                  <li key={t.id} className={`focus-item ${i === 0 ? 'first' : ''}`} onClick={() => setOpenTaskId(t.id)} style={{ '--p': PRIORITY[t.priority].color }}>
                    <Check round size={22} title="Mark done" on={false} onClick={() => updateTask(t.id, { status: 'done' }).catch(() => {})} />
                    <div className="focus-body">
                      <span className="focus-title">{t.title}</span>
                      <span className="focus-meta">
                        {t.is_blocked && <span className="tag danger"><Icon name="lock" size={11} /> Blocked</span>}
                        {d && <span className={`tag ${d.overdue ? 'danger' : d.soon ? 'warn' : ''}`}>{d.overdue ? `Overdue · ${d.text}` : d.text}</span>}
                        {t.status === 'in_progress' && <span className="tag accent">In progress</span>}
                        {t.status === 'review' && <span className="tag violet">In review</span>}
                        {projects[t.project_id] && <span className="tag plain"><i className="dot" style={{ background: projects[t.project_id].color }} />{projects[t.project_id].name}</span>}
                      </span>
                    </div>
                    {(t.priority === 'urgent' || t.priority === 'high') && <span className="prio-pill">{PRIORITY[t.priority].label}</span>}
                    <button className="focus-mini" title="Focus on this" onClick={(e) => { e.stopPropagation(); setFocusTaskId(t.id); }}><Icon name="bolt" size={14} /></button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty-art">
              <Sunrise />
              <b>Nothing waiting on you</b>
              <span>Enjoy the calm, or grab something from the team board.</span>
              <button className="btn sm" onClick={() => setRoute({ view: 'all' })}>Open team board</button>
            </div>
          )}
          {later.length > 0 && <p className="muted small" style={{ margin: '10px 4px 0' }}>+ {later.length} more after these</p>}
        </section>

        <aside className="home-side">
          <YourWeek />
          <section className="soft-panel">
            <header className="soft-h"><h2>Done today</h2><span className="muted">{doneToday.length}</span></header>
            {doneToday.length ? (
              <ul className="done-list">
                {doneToday.map((t) => <li key={t.id} onClick={() => setOpenTaskId(t.id)}><Icon name="check" size={14} /> <span>{t.title}</span></li>)}
              </ul>
            ) : <p className="muted small" style={{ margin: 0 }}>Your finished tasks will collect here. The first one is the hardest.</p>}
          </section>

          <section className="soft-panel">
            <header className="soft-h"><h2>Team wins</h2><button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setRoute({ view: 'digest' })}>Digest <Icon name="chevron" size={13} /></button></header>
            {teamWins.length ? (
              <ul className="wins">
                {teamWins.map((t) => (
                  <li key={t.id} onClick={() => setOpenTaskId(t.id)}>
                    <Avatar user={users[t.assignee_ids[0]] || users[t.creator_id]} size={26} />
                    <div><b>{(users[t.assignee_ids[0]] || users[t.creator_id])?.name.split(' ')[0] || 'Someone'}</b> finished <span className="win-title">{t.title}</span><small>{timeAgo(t.completed_at)}</small></div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small" style={{ margin: 0 }}>When teammates finish tasks they show up here.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Ring({ pct, label, sub }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className="ring">
      <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="8" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="url(#ringGrad)" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 40 40)" style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(.2,.8,.2,1)' }} />
        <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7ee0d4" /><stop offset="1" stopColor="#2f8fd1" /></linearGradient></defs>
      </svg>
      <div className="ring-label"><b>{label}</b><span>{sub}</span></div>
    </div>
  );
}

export function Sunrise() {
  return (
    <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
      <circle cx="60" cy="58" r="26" fill="#7ee0d4" opacity="0.35" />
      <circle cx="60" cy="58" r="16" fill="#0e8f83" opacity="0.85" />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = Math.PI + (i + 1) * (Math.PI / 6);
        return <line key={i} x1={60 + Math.cos(a) * 24} y1={58 + Math.sin(a) * 24} x2={60 + Math.cos(a) * 34} y2={58 + Math.sin(a) * 34} stroke="#e0a52c" strokeWidth="3" strokeLinecap="round" />;
      })}
      <rect x="10" y="58" width="100" height="3" rx="1.5" fill="#f0765a" opacity="0.7" />
    </svg>
  );
}

function YourWeek() {
  const { taskList, me, projects } = useStore();
  const st = useMemo(() => personalStats(taskList, me.id), [taskList, me.id]);
  const diff = st.thisWeek - st.lastWeek;
  const line = st.thisWeek === 0 ? 'A fresh week. Your first win is one click away.'
    : diff > 0 ? `${diff} more than this time last week. Keep it up!`
    : diff === 0 ? 'Same pace as last week, steady and reliable.'
    : 'A calmer week so far, and that is fine. Pick one thing to finish today.';
  return (
    <section className="soft-panel your-week">
      <header className="soft-h"><h2>Your week</h2></header>
      <div className="yw-main">
        <b>{st.thisWeek}</b>
        <span>tasks done{st.lastWeek || st.thisWeek ? <em className={diff > 0 ? 'up' : diff < 0 ? 'down' : ''}>{diff > 0 ? `▲ ${diff}` : diff < 0 ? `▼ ${-diff}` : '='} vs last week</em> : null}</span>
      </div>
      <p className="muted small" style={{ margin: '6px 0 10px' }}>{line}</p>
      <div className="yw-facts">
        <span>🔥 <b>{st.streak}</b> day streak</span>
        {st.bestDay && <span>⭐ Best day: <b>{new Date(st.bestDay.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'long' })}</b> ({st.bestDay.n})</span>}
        {st.topProject && projects[st.topProject] && <span><i className="dot" style={{ background: projects[st.topProject].color }} /> Most on <b>{projects[st.topProject].name}</b></span>}
      </div>
    </section>
  );
}
