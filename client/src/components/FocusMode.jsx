import OrbitBuddy from './OrbitBuddy.jsx';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { fmtMinutes } from '../lib.js';
import { Check, Icon } from './ui.jsx';
import { chime, setFlag } from '../achievements.js';
import { logoOf } from '../brand.js';
import FocusMusic from './FocusMusic.jsx';

import { allowsWorkspaceFeature } from '../plan-access.js';

const SESSIONS = [25, 50];

/** Full-screen, distraction-free focus session on one task. Time is tracked on the task. */
import FocusScene, { ScenePicker, savedScene } from './FocusScene.jsx';

export default function FocusMode({ id, onClose }) {
  const [scene, setScene] = useState(savedScene);
  const store = useStore();
  const { tasks, projects, timer, startTimer, stopTimer, updateTask, setOpenTaskId, me, announceAchievements, team } = store;
  const canTrack = allowsWorkspaceFeature(store, 'time_tracking');
  const stopTaskTimer = () => { if (canTrack || timer?.task_id === id) return stopTimer().catch(() => {}); };
  const task = tasks[id];
  const [minutes, setMinutes] = useState(() => { try { return Number(localStorage.getItem('qc.focusMinutes')) || 25; } catch { return 25; } });
  const [endsAt, setEndsAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [finished, setFinished] = useState(false);
  const [checklist, setChecklist] = useState([]);
  const started = useRef(false);
  const focusRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  const entered = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = focusRef.current;
    let alive = true;
    const change = () => {
      if (!alive) return;
      const active = document.fullscreenElement === el;
      setFullscreen(active);
      if (active) entered.current = true;
      else if (entered.current) closeRef.current();
    };
    document.addEventListener('fullscreenchange', change);
    // When focus mode opens again straight after closing, the closed screen can still be leaving full screen
    // (its element is gone but the browser hasn't finished). Going full screen now lets that late exit land
    // afterwards, which reads as the person leaving and closes this screen. So wait until it has left.
    const enter = () => { if (alive) el?.requestFullscreen?.().catch(() => {}); };
    const leaving = document.fullscreenElement && document.fullscreenElement !== el && !document.fullscreenElement.isConnected ? document.fullscreenElement : null;
    let waitTimer = 0;
    const settled = (force) => {
      if (force !== true && document.fullscreenElement === leaving) return;
      document.removeEventListener('fullscreenchange', settled);
      clearTimeout(waitTimer);
      enter();
    };
    if (leaving) {
      document.addEventListener('fullscreenchange', settled);
      waitTimer = setTimeout(() => settled(true), 1500);
    } else enter();
    return () => {
      alive = false;
      clearTimeout(waitTimer);
      document.removeEventListener('fullscreenchange', settled);
      document.removeEventListener('fullscreenchange', change);
      if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  const loadChecklist = () => api(`/tasks/${id}`).then((d) => setChecklist(d.checklist || [])).catch(() => {});
  useEffect(() => { loadChecklist(); }, [id]);

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!endsAt || finished || now < endsAt) return;
    setFinished(true);
    stopTaskTimer();
    chime('achievement');
    setFlag(me.id, 'focus');
    announceAchievements();
    try {
      if (window.qcDesktop?.notify) window.qcDesktop.notify({ title: 'Focus session complete', body: `Nice! ${minutes} minutes on “${task?.title}”. Take a short break.`, taskId: id });
      else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Focus session complete', { body: `${minutes} minutes on “${task?.title}”. Take a short break.` });
    } catch { /* ignore */ }
  }, [now, endsAt, finished, minutes, task, id, stopTimer, canTrack, timer?.task_id]);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') exit(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  });

  if (!task) return null;
  const running = !!endsAt && !finished;
  const total = minutes * 60e3;
  const left = running ? Math.max(0, endsAt - now) : finished ? 0 : total;
  const pct = 1 - left / total;
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);

  const start = () => {
    setFinished(false);
    setEndsAt(Date.now() + total);
    if (canTrack && timer?.task_id !== id) startTimer(id).catch(() => {});
    started.current = true;
  };
  const pause = () => { setEndsAt(null); stopTaskTimer(); };
  // Leave full screen before closing, so the task behind is back in a normal window and a quick reopen starts clean
  const leaveFullscreen = () => (document.fullscreenElement === focusRef.current ? document.exitFullscreen?.().catch(() => {}) : null);
  const exit = async () => { if (running) stopTaskTimer(); await leaveFullscreen(); onClose(); };
  const done = async () => {
    if (running || timer?.task_id === id) await stopTaskTimer();
    await updateTask(id, { status: 'done' }).catch(() => {});
    await leaveFullscreen();
    onClose();
  };
  const toggleItem = (c) => api(`/tasks/${id}/checklist/${c.id}`, { method: 'PATCH', body: { done: !c.done } }).then(loadChecklist);
  const r = 120, circ = 2 * Math.PI * r;

  return (
    <div className={`fm fm-scened ${running ? 'is-running' : ''}`} role="dialog" aria-modal="true" aria-label="Focus mode" ref={focusRef}>
      <FocusScene scene={scene} running={running} />
      <div className="fm-top">
        <span className="fm-brand"><img src={logoOf(team.brand, true)} alt="" /> Focus mode</span>
        <ScenePicker value={scene} onChange={setScene} />
        {!fullscreen && <button className="btn glass sm" onClick={() => focusRef.current?.requestFullscreen?.().catch(() => {})}><Icon name="expand" size={13} /> Enter full screen</button>}
        <button className="btn glass sm" onClick={exit}><Icon name="close" size={13} /> Exit <span className="kbd dark-on">Esc</span></button>
      </div>

      <div className="fm-body">
        {projects[task.project_id] && <span className="fm-proj"><i className="dot" style={{ background: projects[task.project_id].color }} />{projects[task.project_id].name}</span>}
        <h1 className="fm-title">{task.title}</h1>

        <div className="fm-ring">
          <svg viewBox="0 0 280 280" width="280" height="280" aria-hidden="true">
            <circle cx="140" cy="140" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
            <circle cx="140" cy="140" r={r} fill="none" stroke="url(#focusGrad)" strokeWidth="12" strokeLinecap="round"
              strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)} transform="rotate(-90 140 140)" style={{ transition: 'stroke-dashoffset 0.5s linear' }} />
            <defs><linearGradient id="focusGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--studio-teal)" /><stop offset="1" stopColor="var(--studio-sun)" /></linearGradient></defs>
          </svg>
          <div className="fm-time">
            {finished ? <><OrbitBuddy kind="done" className="orbit-buddy-mobile focus-buddy" /><b>Done!</b><span>Take a 5-minute break</span></> : <><b>{String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}</b><span>{running ? 'Stay with it' : 'Ready when you are'}</span></>}
          </div>
        </div>

        <div className="fm-controls">
          {!running && !finished && <div className="fm-sessions" role="group" aria-label="Session length">{SESSIONS.map((m) => (
            <button key={m} className={`btn glass sm ${minutes === m ? 'on' : ''}`} aria-pressed={minutes === m} onClick={() => { setMinutes(m); try { localStorage.setItem('qc.focusMinutes', String(m)); } catch { /* ignore */ } }}>{m} min</button>
          ))}</div>}
          {running ? <button className="btn lg glass" onClick={pause}><Icon name="stop" size={14} /> Pause</button>
            : <button className="btn lg primary" onClick={start}><Icon name="play" size={14} /> {finished ? 'Another session' : endsAt === null && started.current ? 'Resume' : 'Start focusing'}</button>}
          <button className="btn lg glass" onClick={done}><Icon name="check" size={15} /> Mark done</button>
        </div>
        <FocusMusic sessionFinished={finished} />
        <p className="fm-hint">{fmtMinutes(task.tracked_minutes)} tracked on this task so far. Time in focus mode is added automatically.</p>

        {checklist.length > 0 && (
          <div className="fm-checklist">
            {checklist.map((c) => (
              <label key={c.id} className={c.done ? 'done' : ''}><Check on={c.done} onClick={() => toggleItem(c)} /><span>{c.text}</span></label>
            ))}
          </div>
        )}
        {task.description && <p className="fm-desc">{task.description.slice(0, 400)}</p>}
        <button className="btn ghost sm fm-open" onClick={() => { exit(); setOpenTaskId(id); }}>Open full task</button>
      </div>
    </div>
  );
}
