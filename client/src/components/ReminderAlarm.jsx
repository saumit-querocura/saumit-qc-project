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
        // Triangle carries more audible harmonics than the old soft sine chime.
        // Keep each note below a quarter of full scale to avoid clipping.
        o.type = 'triangle'; o.frequency.value = freq;
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.exponentialRampToValueAtTime(.24, start + .035);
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
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [expanded, setExpanded] = useState(false);
  const sound = useAlarmSound(alarm.key, muted);
  useEffect(() => {
    const el = dialog.current;
    const prior = document.activeElement;
    if (el && !el.open) el.showModal();
    const off = desktop?.onAlarmDismiss?.(() => dismissRef.current());
    const fullscreenChanged = () => setExpanded(document.fullscreenElement === el);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    desktop?.showAlarm?.();
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(iv);
      off?.();
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
      if (el?.open) el.close();
      desktop?.quietAlarm?.();
      if (prior?.isConnected) prior.focus?.({ preventScroll: true });
    };
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === dialog.current) await document.exitFullscreen();
      else await dialog.current?.requestFullscreen?.();
    } catch { /* the full-viewport alarm remains usable if the browser refuses */ }
  };
  const timeParts = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).formatToParts(now);
  const period = timeParts.find(p => p.type === 'dayPeriod')?.value;
  const time = timeParts.filter(p => p.type !== 'dayPeriod').map(p => p.value).join('').trim();
  const date = new Date(now).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const message = String(alarm.message || 'You have a task reminder.');
  const title = message.match(/“([^”]+)”/)?.[1] || (alarm.test ? 'Your alarm is ready' : 'Time to refocus');
  const detail = message.replace(/^.*?“[^”]+”\s*(?::\s*)?/, '').trim();
  const duration = detail.match(/^is due in (.+?)(?: \(|$)/)?.[1];
  // "is due in 24 minutes (at 11:31 am)": the big line already says the duration, so the line below only adds the time
  const at = duration ? detail.match(/\((at [^)]+|by the end of the day)\)\s*$/)?.[1] : null;
  const below = duration ? (at ? at[0].toUpperCase() + at.slice(1) : '') : detail || message;
  const silent = muted || sound.blocked;
  return (
    <dialog ref={dialog} className={'agram-alarm-dialog' + (desktop ? ' alarm-desktop' : ' alarm-web')} aria-labelledby="alarm-title" aria-describedby="alarm-message" onCancel={e => { e.preventDefault(); onDismiss(); }}>
      <div className="agram-alarm-stage">
        <header className="agram-alarm-top">
          <span className="agram-alarm-brand"><img src="./logo.png" alt="" /><span className="alarm-wordmark">Agram</span><span className="alarm-brand-divider" aria-hidden="true">/</span> Alarm</span>
          <div className="agram-alarm-tools">
            {!desktop && document.fullscreenEnabled && typeof Element.prototype.requestFullscreen === 'function' && <button type="button" className="agram-alarm-sound" onClick={toggleFullscreen} aria-pressed={expanded}>{expanded ? 'Exit full screen' : 'Full screen'}</button>}
            <button type="button" className="agram-alarm-sound" onClick={() => setMuted(v => !v)} aria-pressed={muted}>{muted ? 'Unmute' : 'Silence'}</button>
          </div>
        </header>
        <main className="agram-alarm-main">
          <div className="agram-alarm-face">
            <div className={'agram-alarm-clock' + (silent ? ' is-silent' : '')} aria-hidden="true">
              <div className="alarm-orbit"><div className="alarm-dial">
                <svg viewBox="0 0 160 160" fill="none">
                  <circle cx="80" cy="80" r="62" stroke="currentColor" strokeOpacity=".55" strokeWidth="1.5"/>
                  {Array.from({length:12}, (_,i) => <path key={i} d={i%3===0?'M80 24v9':'M80 25v4'} transform={'rotate('+i*30+' 80 80)'} stroke="currentColor" strokeWidth={i%3===0?2.2:1.5} strokeLinecap="round"/>)}
                  <path d="M80 80V46" transform={'rotate('+((new Date(now).getHours()%12)*30+new Date(now).getMinutes()*.5)+' 80 80)'} stroke="currentColor" strokeWidth="4" strokeLinecap="round"/>
                  <path d="M80 80V34" transform={'rotate('+(new Date(now).getMinutes()*6)+' 80 80)'} stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
                  <path d="M80 88V31" transform={'rotate('+(new Date(now).getSeconds()*6)+' 80 80)'} stroke="var(--stage-hi)" strokeWidth="1.5" strokeLinecap="round"/>
                  <circle cx="80" cy="80" r="4" fill="#fff"/>
                </svg>
              </div></div>
            </div>
            <p className="alarm-eyebrow">{alarm.test ? 'A little test of your alarm' : 'A moment to refocus'}</p>
            <div className="agram-alarm-time">{time}{period && <small>{period}</small>}</div>
            <p className="agram-alarm-date">{date}</p>
          </div>
          <section className="agram-alarm-detail">
            <div className="alarm-detail-head"><span className="agram-alarm-kicker">{alarm.test ? 'Alarm preview' : alarm.link?.startsWith('event:') ? 'Event reminder' : 'Task reminder'}</span><span className="alarm-live"><i className={silent ? 'quiet' : ''} aria-hidden="true"/>{muted ? 'Silenced' : sound.blocked ? 'Sound unavailable' : 'Alarm active'}</span></div>
            {alarm.team_name && <p className="alarm-team">{alarm.team_name}</p>}
            <h2 id="alarm-title">{title}</h2>
            {duration && <div className="alarm-due">Due in <strong>{duration}</strong></div>}
            <p id="alarm-message" className={below ? undefined : 'sr-only'}>{below || detail || message}</p>
            {pending > 1 && <p className="agram-alarm-more">{pending - 1} more reminder{pending === 2 ? '' : 's'} waiting</p>}
            {sound.blocked && !muted && <button type="button" className="agram-alarm-enable" onClick={sound.enable}>Enable alarm sound</button>}
            <div className="agram-alarm-actions">
              <button type="button" className="agram-alarm-snooze" onClick={onSnooze}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 8v4l3 2M5 4 2 7m17-3 3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><circle cx="12" cy="13" r="8" stroke="currentColor" strokeWidth="1.8"/></svg><span>Snooze<small>5 minutes</small></span></button>
              <button type="button" className="agram-alarm-dismiss" autoFocus onClick={onDismiss}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4 10-10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg><span>Dismiss<small>Stop alarm</small></span></button>
            </div>
            {(alarm.task_id || alarm.link?.startsWith('event:')) && <button type="button" className="agram-alarm-open" onClick={onOpen}>Open {alarm.task_id ? 'task' : 'event'} <span aria-hidden="true">↗</span></button>}
            <p className="agram-alarm-note">Snooze rings again while Agram is running.</p>
          </section>
        </main>
        <footer className="agram-alarm-footer"><span>Bring everything into focus.</span><span>Esc to dismiss</span></footer>
      </div>
    </dialog>
  );
}

export default function ReminderAlarm() {
  const { activeAlarm, alarmCount, dismissAlarm, snoozeAlarm, openAlarmTask } = useStore();
  if (!activeAlarm) return null;
  return <AlarmFace key={activeAlarm.key} alarm={activeAlarm} pending={alarmCount} onDismiss={() => dismissAlarm(activeAlarm.key)} onSnooze={() => snoozeAlarm(activeAlarm.key)} onOpen={() => openAlarmTask(activeAlarm)} />;
}
