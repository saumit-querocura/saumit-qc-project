import FoldlingFamily, { FoldlingChat, FoldlingNook } from '../components/FoldlingFamily.jsx';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setEase } from '../ease.js';
import { DEFAULT_LOGO, logoOf } from '../brand.js';
import { useEase } from '../components/Ease.jsx';
import { nextHoliday, offDay } from '../holidays.js';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { addDays, dueInfo, PRIORITY, sortTasks, timeAgo, toDateStr, todayStr } from '../lib.js';
import { Avatar, Check, Icon } from '../components/ui.jsx';
import { DeclineModal } from '../components/assign.jsx';
import { LaunchChecklist } from '../components/Launch.jsx';
import { GettingStarted } from '../components/Onboarding.jsx';
import { chime, personalStats } from '../achievements.js';
import { celebrate } from '../celebrate.js';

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

function WelcomeOrbit({ paused }) {
  const scene = useRef(null);
  useEffect(() => {
    const el = scene.current;
    let inView = typeof IntersectionObserver !== 'function';
    const refresh = () => { el.dataset.active = String(inView && !document.hidden); };
    const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      refresh();
    });
    observer?.observe?.(el);
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      observer?.disconnect?.();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return (
    <div className="welcome-scene" ref={scene} data-paused={paused} aria-hidden="true">
      <div className="welcome-haze welcome-haze-cyan" />
      <div className="welcome-haze welcome-haze-violet" />
      <svg className="welcome-orbit" viewBox="0 0 660 450" fill="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="welcome-orbit-colour" x1="157" y1="364" x2="609" y2="64" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--welcome-hi)" stopOpacity=".01" />
            <stop offset=".52" stopColor="var(--welcome-hi)" stopOpacity=".75" />
            <stop offset="1" stopColor="var(--hero-petal)" stopOpacity=".88" />
          </linearGradient>
        </defs>
        <g transform="rotate(-27 404 214)">
          <ellipse className="welcome-orbit-core" cx="404" cy="214" rx="242" ry="131" stroke="url(#welcome-orbit-colour)" strokeWidth="25" />
          <ellipse cx="404" cy="214" rx="275" ry="165" stroke="var(--welcome-hi)" strokeOpacity=".28" />
          <ellipse cx="404" cy="214" rx="198" ry="96" stroke="var(--welcome-hi)" strokeOpacity=".30" strokeDasharray="3 7" />
          <ellipse className="welcome-trail" cx="404" cy="214" rx="242" ry="131" pathLength="100" stroke="var(--welcome-hi)" strokeWidth="3" strokeLinecap="round" strokeDasharray="11 89" />
          <ellipse className="welcome-trail welcome-trail-outer" cx="404" cy="214" rx="275" ry="165" pathLength="100" stroke="var(--welcome-hi)" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 97" />
          <circle cx="644" cy="218" r="5" fill="var(--welcome-hi)" />
          <circle cx="173" cy="121" r="4" fill="var(--welcome-hi)" fillOpacity=".7" />
        </g>
      </svg>
    </div>
  );
}

/** The personal home: today's progress, what to do next, and the team's wins. */
export default function Home({ onQuickAdd, foldlingsSuspended }) {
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
    const weekDone = mine.filter((t) => t.completed_at && localDay(t.completed_at) >= weekStart).length;
    const teamWins = taskList.filter((t) => t.completed_at && !t.parent_id).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, 6);
    const accepted = ordered.filter((t) => !pending.includes(t));
    return { mine, doneToday, upNext: accepted.slice(0, 5), later: accepted.slice(5), streak, weekDone, teamWins, pending };
  }, [taskList, me.id, today, progress]);
  const { tasks } = useStore();
  // Today's goal: make progress on 3 tasks (finishing counts, so does any real step forward)
  const movedIds = [...new Set([...(progress?.days?.[progress?.today || today] || []), ...doneToday.map((t) => t.id)])];
  const moved = movedIds.map((i) => tasks[i]).filter(Boolean).sort((a, b) => (b.status === 'done') - (a.status === 'done'));

  // The welcome banner uses a dark gradient in every theme.
  const welcomeLogo = logoOf(team?.brand, true);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const n = moved.length;
  const { toast: say } = useStore();
  useEffect(() => {
    if (n < DAILY_GOAL) return;
    const k = `qc.goal.${me.id}.${today}`;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
    celebrate(); chime('achievement');
    say(`🎯 Daily goal reached: ${n} tasks moved forward today!`, 'success');
  }, [n, me.id, today, say]);
  const goal = Math.max(DAILY_GOAL, n);
  const activeTasks = [...upNext, ...later];
  const overdue = activeTasks.filter((t) => dueInfo(t)?.overdue).length;
  const dueToday = activeTasks.filter((t) => t.due_date === today).length;
  const atRisk = activeTasks.filter((t) => t.risk === 'at_risk').length;
  const mood = overdue ? `Start with ${overdue === 1 ? 'the overdue task' : `${overdue} overdue tasks`} below.`
    : atRisk ? `${atRisk} ${atRisk === 1 ? 'task is' : 'tasks are'} behind schedule.`
    : n >= DAILY_GOAL ? 'You reached your daily goal.'
    : dueToday ? `${dueToday} ${dueToday === 1 ? 'task is' : 'tasks are'} due today.`
    : upNext.length ? 'Nothing due today. Pick up where you left off.' : 'Nothing due today.';

  const ease = useEase();
  const [easeAsked, setEaseAsked] = useState(() => { try { return localStorage.getItem(`qc.easeAsked.${me.id}`) === '1'; } catch { return true; } });
  const doneAsking = () => { setEaseAsked(true); try { localStorage.setItem(`qc.easeAsked.${me.id}`, '1'); } catch { /* ignore */ } };
  return (
    <FoldlingFamily hasDue={dueToday > 0} hasProgress={n > 0} paused={motionPaused} suspended={foldlingsSuspended || !!declining}
      moment={follingMoment}>
      <section className="home-hero" aria-labelledby="home-welcome-title">
        <WelcomeOrbit paused={motionPaused} />
        <div className="home-hero-copy">
          <div className="welcome-meta">
            <img key={welcomeLogo} className="welcome-brand-mark" src={welcomeLogo} alt="" width={56} height={42}
              onError={(event) => {
                if (event.currentTarget.getAttribute('src') !== DEFAULT_LOGO) event.currentTarget.src = DEFAULT_LOGO;
              }} />
            <p className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}{team?.brand?.tagline && <span className="hero-tagline"> · {team.brand.tagline}</span>}</p>
            <button className="welcome-motion-toggle" type="button" onClick={toggleMotion}>
              {motionPaused ? <Icon name="play" size={13} /> : <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 4v8m4-8v8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>}
              <span>{motionPaused ? 'Resume background motion' : 'Pause background motion'}</span>
            </button>
          </div>
          <div className="home-folling-line"><h1 id="home-welcome-title"><span className="welcome-greeting">{greet}</span><span className="welcome-name">{me.name.split(' ')[0]}.</span></h1><FoldlingNook id="greeting" /></div>
          <FoldlingChat id="greeting" />
          <p className="lede">{mood}</p>
          {(() => {
            const today = todayStr();
            const off = offDay(calendar, today);
            const next = nextHoliday(calendar, today);
            const inDays = next ? Math.round((new Date(`${next.date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400e3) : null;
            if (off) return <p className="tip holiday-tip">Team day off · {off}</p>;
            if (next && inDays <= 21) return <p className="tip holiday-tip">{`Next holiday: ${next.name}, ${new Date(`${next.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} (${inDays === 1 ? 'tomorrow' : `in ${inDays} days`})`}</p>;
            return null;
          })()}
          <div className="home-actions">
            <button className="btn primary lg" onClick={() => setRoute({ view: 'myday' })}><Icon name="sun" size={16} /> Plan my day</button>
            <button className="btn lg" onClick={() => onQuickAdd({ assignee_ids: [me.id] })}><Icon name="plus" size={16} /> Add a task</button>
            {upNext[0] && <button className="btn lg" onClick={() => setFocusTaskId(upNext[0].id)} title={upNext[0].title}><Icon name="bolt" size={14} /> Focus on next task</button>}
          </div>
        </div>
        <div className="welcome-progress">
          <div className="welcome-progress-top">
            <div className="welcome-progress-label"><span className="welcome-progress-icon"><Icon name="bolt" size={16} /></span><span>Today's momentum</span></div>
            {n >= DAILY_GOAL && <span className="welcome-goal"><Icon name="check" size={15} />Goal reached</span>}
          </div>
          <div className="welcome-count"><strong>{Math.min(n, DAILY_GOAL)}<small>/{DAILY_GOAL}</small></strong><span>tasks moved forward</span></div>
          <div className="welcome-meter" role="progressbar" aria-label="Daily progress" aria-valuemin={0} aria-valuemax={DAILY_GOAL} aria-valuenow={Math.min(n, DAILY_GOAL)}>
            {Array.from({ length: DAILY_GOAL }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}
          </div>
        </div>
      </section>
      <section className="home-glance" aria-labelledby="home-glance-title">
        <div className="home-folling-line"><h2 id="home-glance-title">At a glance</h2><FoldlingNook id="glance" /></div>
        <FoldlingChat id="glance" />
        <div className="home-glance-links">
          <button className="glance-link" onClick={() => setRoute({ view: 'myday' })}>
            <span className="glance-icon"><Icon name="calendar" size={18} /></span>
            <span className="glance-copy"><strong>{dueToday} due today</strong><small>{overdue ? `${overdue} overdue` : 'Your daily plan'}</small></span>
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

      <div className="home-folling-line"><div className="home-board-heading"><h2>Your workspace</h2><span>Priorities and progress</span></div><FoldlingNook id="workspace" /></div>
      <FoldlingChat id="workspace" />
      <div className="home-grid">
        <div className="home-work">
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
                        <button className="focus-title task-link" onClick={(e) => { e.stopPropagation(); setOpenTaskId(t.id); }}>{t.title}</button>
                        <span className="focus-meta">
                          {t.is_blocked && <span className="tag danger"><Icon name="lock" size={11} /> Blocked</span>}
                          {d && <span className={`tag ${d.overdue ? 'danger' : d.soon ? 'warn' : ''}`}>{d.overdue ? `Overdue · ${d.text}` : d.text}</span>}
                          <TaskRiskBadge task={t} />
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
                <span>Open the team board to see what’s in motion.</span>
                <button className="btn sm" onClick={() => setRoute({ view: 'all' })}>Open team board</button>
              </div>
            )}
            {later.length > 0 && <p className="muted small" style={{ margin: '10px 4px 0' }}>+ {later.length} more after these</p>}
          </section>
          {!easeAsked && !ease.simple && ease.size === 'normal' && (
            <section className="ease-offer" aria-label="Make Agram easier to use">
              <span className="ease-offer-ico" aria-hidden="true">🌱</span>
              <div><b>Want it simpler or bigger?</b><span className="hint">Simple mode shows only the essentials. You can also make the text bigger. Change it any time in Settings → Easier to use.</span></div>
              <div className="ease-offer-actions">
                <button className="btn sm primary" onClick={() => { setEase({ simple: true }); doneAsking(); }}>Simple mode</button>
                <button className="btn sm" onClick={() => { setEase({ size: 'large' }); doneAsking(); }}>Bigger text</button>
                <button className="btn sm ghost" onClick={doneAsking}>No thanks</button>
              </div>
            </section>
          )}

          {team.kind !== 'personal' && <LaunchChecklist />}
          <GettingStarted onQuickAdd={onQuickAdd} />
        </div>

        <aside className="home-side">
          {journey && <section className="soft-panel home-journey">
            <header className="soft-h"><h2>Your journey</h2><span>Level {journey.level}</span></header>
            <div className="home-journey-rank"><strong>{journey.rank}</strong><span>{journey.xp} XP</span></div>
            <div className="journey-track"><div style={{ width: `${journey.progress_pct}%` }} /></div>
            <p>{journey.to_next} XP to your next level · {journey.achievements.filter((a) => a.unlocked_at).length} badges earned</p>
            <button className="btn sm" onClick={() => setRoute({ view: 'achievements' })}>See achievements <Icon name="chevron" size={13} /></button>
          </section>}
          <section className="soft-panel">
            <header className="soft-h home-folling-line"><h2>Daily summary</h2><FoldlingNook id="summary" /></header>
            <FoldlingChat id="summary" />
            <dl className="day-totals">
              <div><dt>moved forward</dt><dd>{n}<small>/{goal}</small></dd></div>
              <div><dt>day streak</dt><dd>{streak}</dd></div>
              <div><dt>this week</dt><dd>{weekDone}</dd></div>
            </dl>
          </section>
          <section className="soft-panel">
            <header className="soft-h"><h2>Progress today</h2><span className="muted">{n}</span></header>
            {n ? (
              <ul className="done-list">
                {moved.map((t) => <li key={t.id} onClick={() => setOpenTaskId(t.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenTaskId(t.id); } }} tabIndex={0} role="button" className={t.status === 'done' ? '' : 'moved'}><Icon name={t.status === 'done' ? 'check' : 'flag'} size={14} /> <span>{t.title}</span><TaskRiskBadge task={t} compact /><small className="muted">{t.status === 'done' ? 'done' : `${t.progress_pct}%`}</small></li>)}
              </ul>
            ) : <p className="muted small" style={{ margin: 0 }}>Every task you move forward today shows up here: a ticked step, updated progress, time logged or a finished task.</p>}
          </section>

          <YourWeek />
          <section className="soft-panel">
            <header className="soft-h"><h2>Team wins</h2><FoldlingNook id="wins" /><button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setRoute({ view: 'digest' })}>Digest <Icon name="chevron" size={13} /></button></header>
            <FoldlingChat id="wins" />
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

    </FoldlingFamily>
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
