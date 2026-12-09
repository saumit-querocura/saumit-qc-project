import FoldlingFamily, { FoldlingChat, FoldlingNook } from '../components/FoldlingFamily.jsx';
import SmartCapture from '../components/SmartCapture.jsx';
import HomeToday from '../components/HomeToday.jsx';
import './home-sunset.css';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_LOGO, logoOf } from '../brand.js';
import { nextHoliday, offDay } from '../holidays.js';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { addDays, dueInfo, PRIORITY, sortTasks, timeAgo, toDateStr, todayStr } from '../lib.js';
import { Avatar, Check, Icon } from '../components/ui.jsx';
import { DeclineModal } from '../components/assign.jsx';
import { LaunchChecklist } from '../components/Launch.jsx';
import { GettingStarted } from '../components/Onboarding.jsx';
import { personalStats } from '../achievements.js';

const DAILY_GOAL = 3;
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

/**
 * Which tasks I moved forward each day (finished, ticked a checklist item, raised its %, logged time,
 * added a document, or moved it to In progress / Review). Kept fresh as I work.
 */
export function useDailyProgress() {
  const { subscribe, me } = useStore();
  const [data, setData] = useState(null);
  const load = useCallback(() => api('/progress/me?days=90').then(setData).catch(() => {}), []);
  useEffect(() => { load(); const iv = setInterval(load, 5 * 60e3); return () => clearInterval(iv); }, [load]);
  useEffect(() => {
    let t = null;
    const off = subscribe((m) => { if (m.type === 'activity' && m.payload?.user_id === me.id) { clearTimeout(t); t = setTimeout(load, 400); } });
    return () => { off(); clearTimeout(t); };
  }, [subscribe, load, me.id]);
  return data;
}

const MOTION_SETTING = 'qc.welcomeMotionPaused';

/** The personal home: today's progress, what to do next, and the team's wins. */
export default function Home({ onQuickAdd, onEvent, foldlingsSuspended, theme }) {
  const { me, taskList, users, projects, setOpenTaskId, setFocusTaskId, updateTask, setRoute, acceptTask, team, calendar, chatUnread, teamId, workspacePlan } = useStore();
  const [declining, setDeclining] = useState(null);
  const [journeyState, setJourney] = useState(null);
  const journeyEnabled = workspacePlan?.capabilities?.journey !== false;
  const journey = journeyEnabled && journeyState?.teamId === teamId ? journeyState.data : null;
  const [motionPaused, setMotionPaused] = useState(() => {
    try { return localStorage.getItem(MOTION_SETTING) === '1'; } catch { return false; }
  });
  const toggleMotion = () => {
    const pause = !motionPaused;
    setMotionPaused(pause);
    try { localStorage.setItem(MOTION_SETTING, pause ? '1' : '0'); } catch { /* private browsing */ }
  };
  useEffect(() => {
    let active = true;
    if (!journeyEnabled) return;
    api('/journey/me', { teamId }).then((data) => {
      if (active) setJourney({ teamId, data: data.enabled !== false && Array.isArray(data.achievements) ? data : null });
    }).catch(() => {});
    return () => { active = false; };
  }, [me.id, taskList, teamId, journeyEnabled]);
  const today = todayStr();
  const progress = useDailyProgress();
  const hourNow = new Date().getHours();
  // What the Follings may notice about today: the hour, and a day off or holiday name. Nothing about the work itself.
  const follingMoment = useMemo(() => ({ hour: hourNow, off: offDay(calendar, today) }), [hourNow, calendar, today]);

  const { mine, doneToday, upNext, later, streak, weekDone, teamWins, pending } = useMemo(() => {
    const mine = taskList.filter((t) => !t.archived_at && t.assignee_ids.includes(me.id));
    const pending = mine.filter((t) => t.status !== 'done' && t.assignments?.find((a) => a.user_id === me.id)?.state === 'pending');
    const localDay = (iso) => toDateStr(new Date(iso));
    const doneToday = mine.filter((t) => t.completed_at && localDay(t.completed_at) === today);
    const open = mine.filter((t) => t.status !== 'done');
    const rank = (t) => {
      const d = dueInfo(t);
      if (d?.overdue) return 0;
      if (t.due_date === today) return 1;
      if (t.priority === 'urgent' || t.risk === 'at_risk') return 2;
      if (t.status === 'in_progress') return 3;
      if (t.status === 'review') return 4;
      return 5;
    };
    const ordered = sortTasks(open.filter((t) => t.status !== 'backlog' || t.due_date && t.due_date <= today), 'smart').sort((a, b) => rank(a) - rank(b) || PRIORITY[a.priority].rank - PRIORITY[b.priority].rank);
    // Streak: consecutive working days (ending today or the last workday) on which I moved at least one task forward
    const days = new Set([...mine.filter((t) => t.completed_at).map((t) => localDay(t.completed_at)), ...Object.keys(progress?.days || {})]);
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
    const weekDone = mine.filter((t) => t.status === 'done' && t.completed_at && localDay(t.completed_at) >= weekStart).length;
    const teamWins = taskList.filter((t) => t.completed_at && t.status === 'done' && !t.parent_id && !t.archived_at).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, 6);
    const accepted = ordered.filter((t) => !pending.includes(t));
    return { mine, doneToday, upNext: accepted.slice(0, 5), later: accepted.slice(5), streak, weekDone, teamWins, pending };
  }, [taskList, me.id, today, progress]);
  const { tasks } = useStore();
  // Today's goal: make progress on 3 tasks (finishing counts, so does any real step forward)
  const movedIds = [...new Set([...(progress?.days?.[progress?.today || today] || []), ...doneToday.map((t) => t.id)])];
  const moved = movedIds.map((i) => tasks[i]).filter(Boolean).sort((a, b) => (b.status === 'done') - (a.status === 'done'));

  const welcomeLogo = logoOf(team?.brand, theme === 'dark');
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const n = moved.length;
  const activeTasks = [...upNext, ...later];
  const overdue = activeTasks.filter((t) => dueInfo(t)?.overdue).length;
  const dueToday = activeTasks.filter((t) => t.due_date === today).length;
  const atRisk = activeTasks.filter((t) => t.risk === 'at_risk').length;
  const mood = overdue ? `Start with ${overdue === 1 ? 'the overdue task' : `${overdue} overdue tasks`} below.`
    : atRisk ? `${atRisk} ${atRisk === 1 ? 'task is' : 'tasks are'} behind schedule.`
    : dueToday ? `${dueToday} ${dueToday === 1 ? 'task is' : 'tasks are'} due today.`
    : 'Nothing due today.';

  const calendarOff = offDay(calendar, today);
  const holiday = nextHoliday(calendar, today);
  const daysToHoliday = holiday ? Math.round((new Date(`${holiday.date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400e3) : null;
  const calendarNote = calendarOff ? `Team day off · ${calendarOff}` : holiday && daysToHoliday <= 21
    ? `Next holiday: ${holiday.name}, ${new Date(`${holiday.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} (${daysToHoliday === 1 ? 'tomorrow' : `in ${daysToHoliday} days`})` : '';

  return (
    <FoldlingFamily hasDue={dueToday > 0} hasProgress={n > 0} paused={motionPaused} suspended={foldlingsSuspended || !!declining}
      moment={follingMoment}>
      <section className={`home-hero sunset-welcome${motionPaused ? ' sunset-still' : ''}`} aria-labelledby="home-welcome-title">
        <SunsetLandscape still={motionPaused} />
        <div className="sunset-welcome-inner">
          <div className="welcome-meta">
            <img key={welcomeLogo} className="welcome-brand-mark" src={welcomeLogo} alt="" width={44} height={34}
              onError={(event) => {
                if (event.currentTarget.getAttribute('src') !== DEFAULT_LOGO) event.currentTarget.src = DEFAULT_LOGO;
              }} />
            <p className="eyebrow"><span className="sunset-chip-dot" aria-hidden="true" />{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <h1 id="home-welcome-title">{greet}, <span className="welcome-name">{me.name.split(' ')[0]}.</span></h1>
          <p className="lede">{mood}</p>
          {calendarNote && <p className="home-calendar-note">{calendarNote}</p>}
          <div className="sunset-shortcuts" role="group" aria-label="Quick actions">
            <span className="sunset-shortcuts-label" aria-hidden="true">Quick actions</span>
            <button type="button" onClick={() => onQuickAdd({ assignee_ids: [me.id] })}><span className="sunset-tile" aria-hidden="true"><Icon name="checklist" size={20} /></span>New task</button>
            <button type="button" onClick={() => setRoute({ view: 'messages' })}><span className="sunset-tile" aria-hidden="true"><Icon name="chat" size={20} /></span>Messages</button>
            <button type="button" onClick={() => setRoute({ view: 'notebooks' })}><span className="sunset-tile" aria-hidden="true"><Icon name="book" size={20} /></span>Notebooks</button>
            <button type="button" onClick={() => onEvent()}><span className="sunset-tile" aria-hidden="true"><Icon name="calendar" size={20} /></span>Schedule event</button>
          </div>
        </div>
      </section>
      {pending.length > 0 && (
        <section className="soft-panel incoming">
          <header className="soft-h"><h2>New for you</h2><span className="muted">{pending.length} waiting for your answer</span></header>
          <ul className="incoming-list">
            {pending.map((t) => {
              const a = t.assignments.find((x) => x.user_id === me.id);
              return (
                <li key={t.id}>
                  <Avatar user={users[a.assigned_by]} size={32} />
                  <button className="in-body task-link" onClick={() => setOpenTaskId(t.id)}>
                    <span className="in-title">{t.title}</span>
                    <TaskRiskBadge task={t} />
                    <span className="muted small">from {users[a.assigned_by]?.name.split(' ')[0] || 'someone'} · {timeAgo(a.assigned_at)}{t.due_date ? ` · due ${dueInfo(t).text}` : ''}{t.priority === 'urgent' || t.priority === 'high' ? ` · ${PRIORITY[t.priority].label} priority` : ''}</span>
                  </button>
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
        <div className="home-work">
          <section className="soft-panel home-priorities" aria-labelledby="home-priorities-title">
            <header className="soft-h">
              <h2 id="home-priorities-title">Up next</h2>
              <span className="muted">{`${mine.filter((t) => t.status !== 'done').length} open`}</span>
              <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setRoute({ view: 'my' })}>All my work <Icon name="chevron" size={13} /></button>
            </header>
            {upNext.length ? (
              <HomeTaskList items={upNext} projects={projects} setOpenTaskId={setOpenTaskId} setFocusTaskId={setFocusTaskId} updateTask={updateTask} highlightFirst />
            ) : (
              <div className="empty-art">
                <Icon name="checklist" size={26} />
                <b>Nothing waiting on you</b>
                <span>Open the team board to see what’s in motion.</span>
                <button className="btn sm" onClick={() => setRoute({ view: 'all' })}>Open team board</button>
              </div>
            )}
          </section>
          {later.length > 0 && (
            <section className="soft-panel home-task-more" aria-labelledby="home-more-title">
              <header className="soft-h">
                <h2 id="home-more-title">More tasks</h2>
                <span className="muted">{later.length}</span>
              </header>
              <HomeTaskList items={later.slice(0, 15)} projects={projects} setOpenTaskId={setOpenTaskId} setFocusTaskId={setFocusTaskId} updateTask={updateTask} />
              {later.length > 15 && <button type="button" className="btn ghost sm" onClick={() => setRoute({ view: 'my' })}>See all {later.length} remaining tasks <Icon name="chevron" size={13} /></button>}
            </section>
          )}
          <div className="home-work-tools">
            <SmartCapture onQuickAdd={onQuickAdd} onEvent={onEvent} />
            <div className="home-actions">
              <button type="button" className="btn" onClick={() => setRoute({ view: 'myday' })}><Icon name="sun" size={15} /> Plan my day</button>
              {upNext[0] && <button type="button" className="btn" onClick={() => setFocusTaskId(upNext[0].id)} title={upNext[0].title}><Icon name="bolt" size={14} /> Focus on next task</button>}
            </div>
          </div>
          <section className="home-glance" aria-labelledby="home-glance-title">
            <h2 id="home-glance-title">At a glance</h2>
            <div className="home-glance-links">
              <button className="glance-link" onClick={() => setRoute({ view: 'myday' })}>
                <span className="glance-icon"><Icon name="calendar" size={18} /></span>
                <span className="glance-copy"><strong>{dueToday ? `${dueToday} due today` : 'Nothing due today'}</strong><small>{overdue ? `${overdue} overdue` : 'Your daily plan'}</small></span>
                <Icon name="chevron" size={14} />
              </button>
              <button className="glance-link" onClick={() => setRoute({ view: 'messages' })}>
                <span className="glance-icon"><Icon name="chat" size={18} /></span>
                <span className="glance-copy"><strong>Messages</strong><small>{chatUnread ? `${chatUnread} unread` : 'You’re all caught up'}</small></span>
                <Icon name="chevron" size={14} />
              </button>
              <button className="glance-link" onClick={() => setRoute({ view: 'all' })}>
                <span className="glance-icon"><Icon name="board" size={18} /></span>
                <span className="glance-copy"><strong>Team board</strong><small>See work across this team</small></span>
                <Icon name="chevron" size={14} />
              </button>
            </div>
          </section>
          <aside className="home-companions" aria-label="Follings">
            <div className="home-folling-line">
              <FoldlingNook id="greeting" />
              <FoldlingNook id="glance" />
              <FoldlingNook id="workspace" />
              <FoldlingNook id="summary" />
              <FoldlingNook id="wins" />
              <button type="button" className="btn ghost sm home-motion-toggle" onClick={toggleMotion}>
                {motionPaused ? 'Resume motion' : 'Pause motion'}
              </button>
            </div>
            <FoldlingChat id="greeting" />
            <FoldlingChat id="glance" />
            <FoldlingChat id="workspace" />
            <FoldlingChat id="summary" />
            <FoldlingChat id="wins" />
          </aside>
          {team.kind !== 'personal' && <LaunchChecklist />}
          <GettingStarted onQuickAdd={onQuickAdd} />
        </div>

        <aside className="home-side">
          <HomeToday today={today} tasks={mine} />
          <section className="soft-panel home-activity" aria-labelledby="home-activity-title">
            <header className="soft-h"><h2 id="home-activity-title">Activity</h2></header>
            <dl className="day-totals">
              <div><dt>Moved forward</dt><dd>{n}</dd></div>
              <div><dt>Day streak</dt><dd>{streak}</dd></div>
              <div><dt>Last 7 days</dt><dd>{weekDone}</dd></div>
            </dl>
            <div className="daily-goal">
              <span>{n >= DAILY_GOAL ? <strong className="welcome-goal"><Icon name="check" size={14} /> Goal reached</strong> : 'Daily goal'}</span>
              <span>{`${Math.min(n, DAILY_GOAL)} of ${DAILY_GOAL}`}</span>
              <progress aria-label="Daily progress" max={DAILY_GOAL} value={Math.min(n, DAILY_GOAL)} />
            </div>
            {n > 0 && (
              <details className="home-activity-detail">
                <summary>Progress today <span>{n}</span></summary>
                <ul className="home-activity-list">
                  {moved.map((t) => <li key={t.id}>
                    <button type="button" onClick={() => setOpenTaskId(t.id)}>
                      <Icon name={t.status === 'done' ? 'check' : 'flag'} size={15} />
                      <strong>{t.title}</strong><span>{t.status === 'done' ? 'Done' : `${t.progress_pct}%`}</span>
                    </button>
                  </li>)}
                </ul>
              </details>
            )}
            <WeeklyActivity />
            {team.kind !== 'personal' && teamWins.length > 0 && (
              <details className="home-activity-detail">
                <summary>Recently completed by the team</summary>
                <ul className="home-activity-list">
                  {teamWins.map((t) => {
                    const person = users[t.assignee_ids[0]] || users[t.creator_id];
                    return <li key={t.id}>
                      <button type="button" onClick={() => setOpenTaskId(t.id)}>
                        <Avatar user={person} size={25} />
                        <strong>{t.title}<small>{person?.name || 'Teammate'} · {timeAgo(t.completed_at)}</small></strong>
                        <Icon name="chevron" size={13} />
                      </button>
                    </li>;
                  })}
                </ul>
              </details>
            )}
            {(journey || team.kind !== 'personal') && <div className="home-activity-links">
              {journey && <button className="btn ghost sm" onClick={() => setRoute({ view: 'achievements' })}>
                Achievements <span>{`Level ${journey.level}`}</span><Icon name="chevron" size={13} />
              </button>}
              {team.kind !== 'personal' && <button className="btn ghost sm" onClick={() => setRoute({ view: 'digest' })}>Team digest <Icon name="chevron" size={13} /></button>}
            </div>}
          </section>
        </aside>
      </div>

    </FoldlingFamily>
  );
}

/** The Home welcome: an amber sun setting behind layered hills, with haze, mist, rim light and a few birds.
    Pure SVG (no images), so it is crisp at any size; motion is slow and stops with "reduce motion" or Pause motion. */
function SunsetLandscape({ still }) {
  return (
    <svg className={`sunset-landscape${still ? ' still' : ''}`} viewBox="0 0 1100 380" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sl-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1220" />
          <stop offset=".32" stopColor="#4a2228" />
          <stop offset=".55" stopColor="#a9482a" />
          <stop offset=".7" stopColor="#ee8e3c" />
          <stop offset=".82" stopColor="#ffc867" />
        </linearGradient>
        <radialGradient id="sl-bloom" cx="822" cy="186" r="330" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff1c2" stopOpacity=".95" />
          <stop offset=".12" stopColor="#ffd06a" stopOpacity=".75" />
          <stop offset=".35" stopColor="#ff9a3c" stopOpacity=".38" />
          <stop offset="1" stopColor="#ff7a2e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sl-sun" cx=".5" cy=".42" r=".6">
          <stop offset="0" stopColor="#fffdf2" />
          <stop offset=".55" stopColor="#ffe9a6" />
          <stop offset="1" stopColor="#ffc158" />
        </radialGradient>
        <linearGradient id="sl-h1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c8743f" /><stop offset="1" stopColor="#8a4f33" /></linearGradient>
        <linearGradient id="sl-h2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#93603a" /><stop offset="1" stopColor="#5b4430" /></linearGradient>
        <linearGradient id="sl-h3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5f5d39" /><stop offset="1" stopColor="#3b412f" /></linearGradient>
        <linearGradient id="sl-h4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#334030" /><stop offset="1" stopColor="#222c24" /></linearGradient>
        <linearGradient id="sl-h5" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1a251e" /><stop offset="1" stopColor="#0f1612" /></linearGradient>
        {/* Warm light catching each ridge, strongest near the sun */}
        <linearGradient id="sl-rim" x1="0" y1="0" x2="1100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffb054" stopOpacity="0" />
          <stop offset=".55" stopColor="#ffc46a" stopOpacity=".55" />
          <stop offset=".75" stopColor="#ffe2a0" stopOpacity=".95" />
          <stop offset="1" stopColor="#ffb054" stopOpacity=".2" />
        </linearGradient>
        <filter id="sl-soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="14" /></filter>
        <filter id="sl-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        <filter id="sl-grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch" /><feColorMatrix values="0 0 0 0 1  0 0 0 0 .9  0 0 0 0 .8  0 0 0 .55 0" /></filter>
      </defs>
      <rect width="1100" height="380" fill="url(#sl-sky)" />
      <g className="sl-light">
        <g className="sl-bloom"><circle cx="822" cy="186" r="330" fill="url(#sl-bloom)" /></g>
        <g className="sl-rays" opacity=".13" filter="url(#sl-soft)">
          <path d="M822 186 520 0h70Z" fill="#ffd88a" /><path d="M822 186 700 0h46Z" fill="#ffd88a" />
          <path d="M822 186 900 0h60Z" fill="#ffd88a" /><path d="M822 186 1080 0h70Z" fill="#ffd88a" />
        </g>
        <circle cx="822" cy="186" r="44" fill="#ffd57a" opacity=".55" filter="url(#sl-glow)" />
        <circle className="sl-sun" cx="822" cy="186" r="31" fill="url(#sl-sun)" />
        <g className="sl-birds" fill="none" stroke="#2a1612" strokeWidth="1.6" strokeLinecap="round" opacity=".55">
          <path d="M676 112q6-6 12 0q6-6 12 0" /><path d="M708 98q4-4 8 0q4-4 8 0" /><path d="M650 128q4-4 8 0q4-4 8 0" />
        </g>
      </g>
      <path d="M0 232C120 206 200 224 300 210S480 184 560 198 720 178 800 190 960 162 1100 174V380H0Z" fill="url(#sl-h1)" />
      <path d="M0 232C120 206 200 224 300 210S480 184 560 198 720 178 800 190 960 162 1100 174" fill="none" stroke="url(#sl-rim)" strokeWidth="1.6" />
      <ellipse className="sl-mist" cx="760" cy="228" rx="420" ry="20" fill="#ffd9a0" opacity=".28" filter="url(#sl-soft)" />
      <path d="M0 252C110 234 210 252 330 238S520 216 640 234 840 208 940 222 1060 206 1100 210V380H0Z" fill="url(#sl-h2)" />
      <path d="M0 252C110 234 210 252 330 238S520 216 640 234 840 208 940 222 1060 206 1100 210" fill="none" stroke="url(#sl-rim)" strokeWidth="1.3" opacity=".8" />
      <ellipse className="sl-mist two" cx="560" cy="262" rx="520" ry="18" fill="#f6c48a" opacity=".2" filter="url(#sl-soft)" />
      <path d="M0 274C140 254 250 278 380 264S600 246 720 268 940 242 1100 252V380H0Z" fill="url(#sl-h3)" />
      <path d="M0 274C140 254 250 278 380 264S600 246 720 268 940 242 1100 252" fill="none" stroke="url(#sl-rim)" strokeWidth="1.1" opacity=".55" />
      <path d="M0 302C160 278 300 312 460 294S720 302 860 286 1020 290 1100 282V380H0Z" fill="url(#sl-h4)" />
      <path d="M0 302C160 278 300 312 460 294S720 302 860 286 1020 290 1100 282" fill="none" stroke="url(#sl-rim)" strokeWidth="1" opacity=".35" />
      <path d="M0 332C180 308 330 348 520 326S800 342 960 320 1060 322 1100 316V380H0Z" fill="url(#sl-h5)" />
      <rect width="1100" height="380" filter="url(#sl-grain)" opacity=".07" />
    </svg>
  );
}

function HomeTaskList({ items, highlightFirst = false, projects, setOpenTaskId, setFocusTaskId, updateTask }) {
  return (
    <ul className="focus-list">
      {items.map((t, i) => {
        const d = dueInfo(t);
        return (
          <li key={t.id} className={`focus-item ${highlightFirst && i === 0 ? 'first' : ''}`} onClick={() => setOpenTaskId(t.id)} style={{ '--p': PRIORITY[t.priority].color }}>
            <Check round size={22} title="Mark done" on={false} onClick={() => updateTask(t.id, { status: 'done' }).catch(() => {})} />
            <div className="focus-body">
              <button className="focus-title task-link" onClick={(e) => { e.stopPropagation(); setOpenTaskId(t.id); }}>{t.title}</button>
              <span className="focus-meta">
                {t.is_blocked && <span className="tag danger"><Icon name="lock" size={11} /> Blocked</span>}
                {d && <span className={`tag ${d.overdue ? 'danger' : d.soon ? 'warn' : ''}`}>{d.overdue ? `Overdue · ${d.text}` : d.text}</span>}
                {t.risk === 'at_risk' && !d?.overdue && <TaskRiskBadge task={t} />}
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
  );
}

export function Sunrise() {
  return (
    <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
      <circle cx="60" cy="58" r="26" fill="var(--studio-teal)" opacity="0.35" />
      <circle cx="60" cy="58" r="16" fill="var(--studio-teal)" opacity="0.85" />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = Math.PI + (i + 1) * (Math.PI / 6);
        return <line key={i} x1={60 + Math.cos(a) * 24} y1={58 + Math.sin(a) * 24} x2={60 + Math.cos(a) * 34} y2={58 + Math.sin(a) * 34} stroke="var(--studio-sun)" strokeWidth="3" strokeLinecap="round" />;
      })}
      <rect x="10" y="58" width="100" height="3" rx="1.5" fill="var(--studio-coral)" opacity="0.7" />
    </svg>
  );
}

function WeeklyActivity() {
  const { taskList, me, projects } = useStore();
  const st = useMemo(() => personalStats(taskList.filter((task) => !task.archived_at), me.id), [taskList, me.id]);
  if (!st.thisWeek && !st.lastWeek) return null;
  const diff = st.thisWeek - st.lastWeek;
  return (
    <details className="home-activity-detail">
      <summary>This week <span>{`${st.thisWeek} done`}</span></summary>
      <dl className="home-week-comparison">
        <div><dt>This week</dt><dd>{st.thisWeek}</dd></div>
        <div><dt>At this point last week</dt><dd>{st.lastWeek}</dd></div>
      </dl>
      <p className="muted small">{diff === 0 ? 'Same as this point last week.' : `${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than this point last week.`}</p>
      {st.topProject && projects[st.topProject] && <p className="muted small">Most completed in <strong>{projects[st.topProject].name}</strong></p>}
    </details>
  );
}
