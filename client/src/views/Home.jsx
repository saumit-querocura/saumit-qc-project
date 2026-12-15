import FoldlingFamily, { FoldlingChat, FoldlingNook } from '../components/FoldlingFamily.jsx';
import SmartCapture from '../components/SmartCapture.jsx';
import HomeToday from '../components/HomeToday.jsx';
import { IntegrationsPromo } from '../components/Integrations.jsx';
import './home-sunset.css';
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
              <span className="sunset-tile" aria-hidden="true"><Icon name="checklist" size={20} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>New task</b><small>Plan or hand out work</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Open messages" onClick={() => setRoute({ view: 'messages' })}>
              <span className="sunset-tile" aria-hidden="true"><Icon name="chat" size={20} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>Messages</b><small>Talk with your team</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Open notebooks" onClick={() => setRoute({ view: 'notebooks' })}>
              <span className="sunset-tile" aria-hidden="true"><Icon name="book" size={20} /></span>
              <span className="sunset-action-text" aria-hidden="true"><b>Notebooks</b><small>Notes, plans and how-tos</small></span>
              <svg className="sunset-go" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
            </button>
            <button type="button" aria-label="Schedule event" onClick={() => onEvent()}>
              <span className="sunset-tile" aria-hidden="true"><Icon name="calendar" size={20} /></span>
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

/* Colours for each time of day: sky stops, light (sun or moon), five hill layers (top, bottom), rim light and mist. */
const SKIES = {
  dawn: { sky: ['#2b2140', '#6b3a5c', '#d0707a', '#f4a98a', '#ffd9a8'], light: [905, 214, 30], bloom: ['#fff3da', '#ffc9a0', '#ff9c8a'], sun: ['#fffdf6', '#ffe8c8', '#ffbf94'],
    hills: [['#c98a8a', '#9b6574'], ['#8e6478', '#6a4c63'], ['#5d536b', '#43405a'], ['#3a3a52', '#2a2b40'], ['#22233a', '#171828']], rim: '#ffd2b8', mist: '#ffe2dc', birds: true, rays: true },
  day: { sky: ['#1d4f8a', '#2f78b8', '#5fa8d8', '#a7d4ec', '#e6f2ee'], light: [760, 92, 26], bloom: ['#ffffff', '#fff6d6', '#cfe9ff'], sun: ['#ffffff', '#fffbe8', '#fff0b8'],
    hills: [['#8fb0a4', '#6f978c'], ['#6f9a6e', '#557f58'], ['#4f7f4c', '#3c6640'], ['#36603a', '#2a4c30'], ['#1f3d26', '#15291b']], rim: '#f4ffe8', mist: '#eaf6ff', birds: true, rays: false },
  dusk: { sky: ['#1b1220', '#4a2228', '#a9482a', '#ee8e3c', '#ffc867'], light: [822, 186, 31], bloom: ['#fff1c2', '#ffd06a', '#ff9a3c'], sun: ['#fffdf2', '#ffe9a6', '#ffc158'],
    hills: [['#c8743f', '#8a4f33'], ['#93603a', '#5b4430'], ['#5f5d39', '#3b412f'], ['#334030', '#222c24'], ['#1a251e', '#0f1612']], rim: '#ffe2a0', mist: '#ffd9a0', birds: true, rays: true },
  night: { sky: ['#05070f', '#0b1430', '#18275a', '#2c3f7a', '#4b5f96'], light: [860, 96, 22], bloom: ['#f2f6ff', '#c9d6ff', '#8aa2e8'], sun: ['#fbfcff', '#e6ecff', '#c4d0f2'],
    hills: [['#2f3d6a', '#243058'], ['#25325a', '#1b2647'], ['#1c2747', '#141d37'], ['#141d36', '#0e1528'], ['#0b111f', '#070b15']], rim: '#b9c9ff', mist: '#a9bcf0', birds: false, rays: false, stars: true },
};
const STARS = [[60, 40, 1.1], [140, 90, .8], [210, 30, 1.3], [300, 70, .9], [380, 22, 1], [460, 110, .7], [520, 50, 1.2], [600, 26, .8], [660, 84, 1], [720, 40, .9], [940, 36, 1.2], [1000, 100, .8], [1060, 54, 1], [980, 150, .7], [560, 140, .9], [250, 130, .7], [120, 150, .9], [1040, 18, .8], [700, 130, .7], [430, 160, .8]];

/** The Home welcome: the sky of the moment behind layered hills, with haze, mist, rim light, birds or stars.
    Pure SVG (no images), crisp at any size; motion is slow and stops with "reduce motion" or Pause motion. */
function SunsetLandscape({ still, phase = 'dusk' }) {
  const P = SKIES[phase] || SKIES.dusk;
  const [lx, ly, lr] = P.light;
  const ridges = [
    'M0 232C120 206 200 224 300 210S480 184 560 198 720 178 800 190 960 162 1100 174',
    'M0 252C110 234 210 252 330 238S520 216 640 234 840 208 940 222 1060 206 1100 210',
    'M0 274C140 254 250 278 380 264S600 246 720 268 940 242 1100 252',
    'M0 302C160 278 300 312 460 294S720 302 860 286 1020 290 1100 282',
    'M0 332C180 308 330 348 520 326S800 342 960 320 1060 322 1100 316',
  ];
  const rimOpacity = [1, .8, .55, .35, 0];
  return (
    <svg className={`sunset-landscape sky-${phase}${still ? ' still' : ''}`} viewBox="0 0 1100 380" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sl-sky" x1="0" y1="0" x2="0" y2="1">
          {P.sky.map((c, k) => <stop key={k} offset={[0, .32, .55, .7, .84][k]} stopColor={c} />)}
        </linearGradient>
        <radialGradient id="sl-bloom" cx={lx} cy={ly} r="330" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={P.bloom[0]} stopOpacity=".95" />
          <stop offset=".12" stopColor={P.bloom[1]} stopOpacity=".7" />
          <stop offset=".35" stopColor={P.bloom[2]} stopOpacity=".32" />
          <stop offset="1" stopColor={P.bloom[2]} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sl-sun" cx=".5" cy=".42" r=".6">
          <stop offset="0" stopColor={P.sun[0]} /><stop offset=".55" stopColor={P.sun[1]} /><stop offset="1" stopColor={P.sun[2]} />
        </radialGradient>
        {P.hills.map(([a, b], k) => (
          <linearGradient key={k} id={`sl-h${k + 1}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        ))}
        <linearGradient id="sl-rim" x1="0" y1="0" x2="1100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={P.rim} stopOpacity=".1" />
          <stop offset={Math.max(.05, lx / 1100 - .2)} stopColor={P.rim} stopOpacity=".5" />
          <stop offset={lx / 1100} stopColor={P.rim} stopOpacity=".95" />
          <stop offset="1" stopColor={P.rim} stopOpacity=".2" />
        </linearGradient>
        <filter id="sl-soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="14" /></filter>
        <filter id="sl-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        <filter id="sl-grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch" /><feColorMatrix values="0 0 0 0 1  0 0 0 0 .9  0 0 0 0 .8  0 0 0 .55 0" /></filter>
      </defs>
      <rect width="1100" height="380" fill="url(#sl-sky)" />
      {P.stars && <g className="sl-stars" fill="#f4f6ff">{STARS.map(([x, y, r], k) => <circle key={k} cx={x} cy={y} r={r} style={{ animationDelay: `${(k % 7) * .7}s` }} />)}</g>}
      <g className="sl-light" style={{ transformOrigin: `${lx}px ${ly}px`, '--dx': `${1046 - lx}px`, '--dy': `${70 - ly}px` }}>
        <g className="sl-bloom" style={{ transformOrigin: `${lx}px ${ly}px` }}><circle cx={lx} cy={ly} r="330" fill="url(#sl-bloom)" /></g>
        {P.rays && <g className="sl-rays" opacity=".13" filter="url(#sl-soft)">
          <path d={`M${lx} ${ly} ${lx - 300} 0h70Z`} fill={P.bloom[1]} /><path d={`M${lx} ${ly} ${lx - 122} 0h46Z`} fill={P.bloom[1]} />
          <path d={`M${lx} ${ly} ${lx + 78} 0h60Z`} fill={P.bloom[1]} /><path d={`M${lx} ${ly} ${lx + 258} 0h70Z`} fill={P.bloom[1]} />
        </g>}
        <circle cx={lx} cy={ly} r={lr + 13} fill={P.bloom[1]} opacity=".55" filter="url(#sl-glow)" />
        <circle className="sl-sun" cx={lx} cy={ly} r={lr} fill="url(#sl-sun)" style={{ transformOrigin: `${lx}px ${ly}px` }} />
        {phase === 'night' && <g fill="#aebbe0" opacity=".35"><circle cx={lx - 7} cy={ly - 5} r="4" /><circle cx={lx + 6} cy={ly + 6} r="3" /><circle cx={lx + 3} cy={ly - 9} r="2" /></g>}
        {P.birds && <g className="sl-birds" fill="none" stroke={phase === 'day' ? '#1d3346' : '#2a1612'} strokeWidth="1.6" strokeLinecap="round" opacity=".55">
          <path d={`M${lx - 146} ${ly - 74}q6-6 12 0q6-6 12 0`} /><path d={`M${lx - 114} ${ly - 88}q4-4 8 0q4-4 8 0`} /><path d={`M${lx - 172} ${ly - 58}q4-4 8 0q4-4 8 0`} />
        </g>}
      </g>
      {ridges.map((d, k) => (
        <g key={k}>
          <path d={`${d}V380H0Z`} fill={`url(#sl-h${k + 1})`} />
          {rimOpacity[k] > 0 && <path d={d} fill="none" stroke="url(#sl-rim)" strokeWidth={1.6 - k * .2} opacity={rimOpacity[k]} />}
          {k === 0 && <ellipse className="sl-mist" cx={lx - 60} cy="228" rx="420" ry="20" fill={P.mist} opacity=".28" filter="url(#sl-soft)" />}
          {k === 1 && <ellipse className="sl-mist two" cx="560" cy="262" rx="520" ry="18" fill={P.mist} opacity=".2" filter="url(#sl-soft)" />}
        </g>
      ))}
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
