import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { desktop } from '../api.js';
import './reminder-alarm.css';

// Original, repeating four-note alarm. Stop all oscillators immediately by closing the context.
function useAlarmSound(key, muted) {
  const [blocked, setBlocked] = useState(false);
  const resume = useRef(null);
  useEffect(() => {
    setBlocked(false);
    if (!key || muted) return;
    let ctx, interval, cutoff, stopped = false;
    function stop() {
      stopped = true;
      clearInterval(interval);
      clearTimeout(cutoff);
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    }
    function phrase() {
      if (stopped || ctx?.state !== 'running') return;
      const t = ctx.currentTime;
      [659.25, 880, 1046.5, 880].forEach((freq, i) => {
        const o = ctx.createOscillator(), gain = ctx.createGain();
        const start = t + i * .28;
        o.type = 'sine'; o.frequency.value = freq;
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.exponentialRampToValueAtTime(.12, start + .035);
        gain.gain.exponentialRampToValueAtTime(.0001, start + .24);
        o.connect(gain).connect(ctx.destination);
        o.start(start); o.stop(start + .26);
      });
    }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) { setBlocked(true); return; }
      ctx = new Audio();
      const begin = () => {
        if (stopped || interval || ctx.state !== 'running') return;
        setBlocked(false); phrase(); interval = setInterval(phrase, 2600);
        cutoff = setTimeout(stop, 120_000); // bounded sound; the alarm remains visible until action
      };
      resume.current = () => { if (!stopped) ctx.resume().then(begin).catch(() => setBlocked(true)); };
      if (ctx.state === 'running') begin();
      else {
        setBlocked(true);
        resume.current();
      }
      const changed = () => { if (ctx.state === 'running') begin(); };
      ctx.addEventListener('statechange', changed);
      return () => { ctx.removeEventListener('statechange', changed); resume.current = null; stop(); };
    } catch { setBlocked(true); stop(); }
  }, [key, muted]);
  return { blocked, enable: () => resume.current?.() };
}

function AlarmFace({ alarm, pending, onDismiss, onSnooze, onOpen }) {
  const dialog = useRef(null);
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(Date.now);
  const sound = useAlarmSound(alarm.key, muted);
  useEffect(() => {
    const el = dialog.current;
    const prior = document.activeElement;
    if (el && !el.open) el.showModal();
    desktop?.showAlarm?.();
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(iv); if (el?.open) el.close();
      desktop?.quietAlarm?.();
      if (prior?.isConnected) prior.focus?.({ preventScroll: true });
    };
  }, []);
  const time = new Date(now).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const date = new Date(now).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const message = String(alarm.message || 'You have a task reminder.');
  const title = message.match(/“([^”]+)”/)?.[1] || (alarm.test ? 'Your alarm is ready' : 'Time to refocus');
  return (
    <dialog ref={dialog} className="agram-alarm-dialog" aria-labelledby="alarm-title" aria-describedby="alarm-message" onCancel={e => { e.preventDefault(); onDismiss(); }}>
      <div className="agram-alarm-top"><span className="agram-alarm-brand"><img src="./logo.png" alt="" /> Agram <span aria-hidden="true">/</span> Alarm</span><button type="button" className="agram-alarm-sound" onClick={() => setMuted(v => !v)} aria-pressed={muted}>{muted ? 'Unmute' : 'Silence'}</button></div>
      <div className="agram-alarm-clock" aria-hidden="true"><div className="alarm-orbit"><div className="alarm-dial"><svg viewBox="0 0 80 80" fill="none"><circle cx="40" cy="40" r="29" stroke="currentColor" strokeWidth="2"/><path d="M40 19v21l14 8M17 9 8 20M63 9l9 11M21 65l-6 8m44-8 6 8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg></div></div></div>
      <div className="agram-alarm-time">{time}</div><p className="agram-alarm-date">{date}</p>
      <div className="agram-alarm-detail"><span className="agram-alarm-kicker">{alarm.test ? 'Alarm preview' : 'Task reminder'}{alarm.team_name ? ' · ' + alarm.team_name : ''}</span><h2 id="alarm-title">{title}</h2><p id="alarm-message">{message}</p>{pending > 1 && <p className="agram-alarm-more">{pending - 1} more reminder{pending === 2 ? '' : 's'} queued</p>}</div>
      {sound.blocked && !muted && <button type="button" className="agram-alarm-enable" onClick={sound.enable}>Enable alarm sound</button>}
      <div className="agram-alarm-actions"><button type="button" className="agram-alarm-snooze" onClick={onSnooze}>Snooze <span>5 minutes</span></button><button type="button" className="agram-alarm-dismiss" autoFocus onClick={onDismiss}>Dismiss <span>Stop alarm</span></button></div>
      {alarm.task_id && <button type="button" className="agram-alarm-open" onClick={onOpen}>Open task <span aria-hidden="true">↗</span></button>}
      <p className="agram-alarm-note">Snooze rings again on this device while Agram stays open.</p>
    </dialog>
  );
}

export default function ReminderAlarm() {
  const { activeAlarm, alarmCount, dismissAlarm, snoozeAlarm, openAlarmTask } = useStore();
  if (!activeAlarm) return null;
  return <AlarmFace key={activeAlarm.key} alarm={activeAlarm} pending={alarmCount} onDismiss={() => dismissAlarm(activeAlarm.key)} onSnooze={() => snoozeAlarm(activeAlarm.key)} onOpen={() => openAlarmTask(activeAlarm)} />;
}
