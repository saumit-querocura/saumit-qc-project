import FoldlingFamily, { FoldlingChat, FoldlingNook } from '../components/FoldlingFamily.jsx';
import SmartCapture from '../components/SmartCapture.jsx';
import HomeToday from '../components/HomeToday.jsx';
import { IntegrationsPromo } from '../components/Integrations.jsx';
import './home-sunset.css';
import Art3d from '../components/Art3d.jsx';
import dawn from '../assets/sky/dawn.webp';
import dawnPhone from '../assets/sky/dawn-phone.webp';
import day from '../assets/sky/day.webp';
import dayPhone from '../assets/sky/day-phone.webp';
import dusk from '../assets/sky/dusk.webp';
import duskPhone from '../assets/sky/dusk-phone.webp';
import night from '../assets/sky/night.webp';
import nightPhone from '../assets/sky/night-phone.webp';
import './home-polish.css';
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
  const { phase: sky, pinned: skyPinned } = useSkyPhase();
  // The greeting follows the clock; a pinned preview sky (?sky=…) brings its own greeting so the two always match
  const greet = skyPinned ? { dawn: 'Good morning', day: 'Good afternoon', dusk: 'Good evening', night: 'Good evening' }[sky]
    : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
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
      <section className={`home-hero sunset-welcome sky-${sky}${motionPaused ? ' sunset-still' : ''}`} aria-labelledby="home-welcome-title">
        <SunsetLandscape still={motionPaused} phase={sky} />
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
            <button type="button" aria-label="New task" onClick={() => onQuickAdd({ assignee_ids: [me.id] })}>
              <span className="sunset-tile" aria-hidden="true"><Art3d name="task" size={52} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>New task</b><small>Plan or hand out work</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Open messages" onClick={() => setRoute({ view: 'messages' })}>
              <span className="sunset-tile" aria-hidden="true"><Art3d name="chat" size={52} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>Messages</b><small>Talk with your team</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Open notebooks" onClick={() => setRoute({ view: 'notebooks' })}>
              <span className="sunset-tile" aria-hidden="true"><Art3d name="notebook" size={52} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>Notebooks</b><small>Notes, plans and how-tos</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Schedule event" onClick={() => onEvent()}>
              <span className="sunset-tile" aria-hidden="true"><Art3d name="calendar" size={52} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>Schedule event</b><small>Meetings and reminders</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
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
                <Art3d name="task" />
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
          <IntegrationsPromo />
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

/** Which sky Home shows: dawn 5–10, day 10–16, dusk 16–20, night otherwise. */
export function skyPhase(hour = new Date().getHours()) {
  return hour >= 5 && hour < 10 ? 'dawn' : hour >= 10 && hour < 16 ? 'day' : hour >= 16 && hour < 20 ? 'dusk' : 'night';
}
/** The current sky, re-checked every minute so it changes while Agram stays open. ?sky=… or qc.homeSky pins one (for previews). */
function useSkyPhase() {
  const pinned = () => {
    try { const q = new URLSearchParams(location.search).get('sky') || localStorage.getItem('qc.homeSky'); return ['dawn', 'day', 'dusk', 'night'].includes(q) ? q : null; } catch { return null; }
  };
  const [phase, setPhase] = useState(() => pinned() || skyPhase());
  useEffect(() => {
    const t = setInterval(() => setPhase(pinned() || skyPhase()), 60e3);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.homeSky = phase;
    return () => { delete document.documentElement.dataset.homeSky; };
  }, [phase]);
  return { phase, pinned: !!pinned() };
}

const SKIES = { dawn: [dawn, dawnPhone], day: [day, dayPhone], dusk: [dusk, duskPhone], night: [night, nightPhone] };

/** The Home welcome: the sky of the moment over a valley with the Agram thread running to the light. Each sky is a
    3D render (a smaller one for phones); only the one in view is downloaded. The picture drifts slowly and the birds
    cross it; both stop with "reduce motion" or Pause motion. */
function SunsetLandscape({ still, phase = 'dusk' }) {
  const [wide, phone] = SKIES[phase] || SKIES.dusk;
  return (
    <div className={`sunset-landscape sky-${phase}${still ? ' still' : ''}`} aria-hidden="true">
      <picture key={phase}>
        <source media="(max-width: 760px)" srcSet={phone} />
        <img className="sl-view" src={wide} alt="" decoding="async" draggable="false" onError={(e) => { e.currentTarget.hidden = true; }} />
      </picture>
      {phase !== 'night' && <svg className="sl-birds" viewBox="0 0 80 40" fill="none" stroke={phase === 'day' ? '#1d3346' : '#3a1a2a'} strokeWidth="1.5" strokeLinecap="round" focusable="false">
        <path d="M26 16q6-6 12 0q6-6 12 0" /><path d="M58 6q4-4 8 0q4-4 8 0" /><path d="M4 30q4-4 8 0q4-4 8 0" />
      </svg>}
    </div>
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
