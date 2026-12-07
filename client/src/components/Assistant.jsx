import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, desktop, newKey } from '../api.js';
import { respond, HELP } from '../assistant/brain.js';
import { createEar } from '../assistant/ear.js';
import { teamReferenceDate, toTeamInstant } from '../smart-schedule.js';
import { Icon } from './ui.jsx';
import { DictateGlyph } from './ComposerGlyph.jsx';
import './assistant.css';

const SETTING = 'qc.assistant';
const read = () => { try { return { voice: false, speak: true, ...JSON.parse(localStorage.getItem(SETTING) || '{}') }; } catch { return { voice: false, speak: true }; } };
const save = (s) => { try { localStorage.setItem(SETTING, JSON.stringify(s)); } catch { /* private window */ } };
// Agram isn't the window in front (another app, minimised, in the tray, or a background tab).
const away = () => typeof document !== 'undefined' && (document.hidden || !document.hasFocus());
function tell(body, { view, taskId } = {}) {
  if (desktop?.notify) { desktop.notify({ title: 'Agram', body, view, taskId }); return; }
  try {
    if (window.Notification?.permission === 'granted') {
      const n = new Notification('Agram', { body, icon: './logo.png', tag: 'agram-assistant', renotify: true });
      n.onclick = () => { window.focus(); n.close(); };
    }
  } catch { /* notifications unavailable */ }
}
const clock = (wall) => new Date(`2000-01-01T${wall}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** "Hey Agram": an optional assistant that listens on this device while the app is open, or can be typed to. */
export default function Assistant() {
  const store = useStore();
  const { me, userList, conversationList, taskList, team, createTask, updateTask, setRoute, setOpenTaskId, toast, teamId } = store;
  const [prefs, setPrefs] = useState(read);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('off');
  const [progress, setProgress] = useState(null);
  const [log, setLog] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const state = useRef(null);
  const ear = useRef(null);
  const box = useRef(null);
  const ctxRef = useRef(null);
  ctxRef.current = { users: userList, me, conversations: conversationList || [], tasks: taskList, now: teamReferenceDate(team.timezone) };
  const update = (patch) => setPrefs((p) => { const n = { ...p, ...patch }; save(n); return n; });
  const add = (who, text, extra) => setLog((l) => [...l.slice(-30), { who, text, key: Math.random(), ...extra }]);

  const speak = useCallback((text) => new Promise((resolve) => {
    if (!prefs.speak || !text || !window.speechSynthesis) return resolve();
    ear.current?.mute(true);
    const u = new SpeechSynthesisUtterance(text.replace(/[“”]/g, ''));
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => /en-IN/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
    u.rate = 1.04;
    let over = false;
    const done = () => { if (over) return; over = true; clearTimeout(guard); ear.current?.mute(false); resolve(); };
    const guard = setTimeout(done, 1500 + text.length * 90); // some voices never report the end
    u.onend = done; u.onerror = done;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }), [prefs.speak]);

  // ---- carry out what the brain decided -------------------------------------------------------------------
  const perform = useCallback(async (action) => {
    const tz = team.timezone || 'UTC';
    if (action.type === 'open') { setRoute({ view: action.view }); return null; }
    if (action.type === 'task') { const t = await createTask(action.task, { clientKey: newKey() }); return { link: () => setOpenTaskId(t.id), label: 'Open task', taskId: t.id }; }
    if (action.type === 'reminder') {
      const t = await createTask({ title: action.title, assignee_ids: [me.id], due_date: action.date, due_time: action.time, priority: 'medium', status: 'todo', description: '', label_ids: [], label_names: [], due_reminders: [] }, { clientKey: newKey() });
      const at = toTeamInstant(action.date, action.time, tz);
      if (at) await api('/reminders', { method: 'POST', body: { task_id: t.id, remind_at: at.toISOString() } });
      return { link: () => setOpenTaskId(t.id), label: 'Open', taskId: t.id };
    }
    if (action.type === 'event') {
      const e = await api('/events', { method: 'POST', body: action.event });
      return { link: () => setRoute({ view: 'events', id: e.id }), label: 'Open event', view: 'events' };
    }
    if (action.type === 'message') {
      const c = action.to.conversation || await api('/conversations', { method: 'POST', body: { user_ids: [action.to.user.id] } });
      await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { body: action.body, client_key: newKey() } });
      return { link: () => setRoute({ view: 'messages', id: c.id }), label: 'Open chat', view: 'messages' };
    }
    if (action.type === 'done') { await updateTask(action.task.id, { status: 'done' }); return null; }
    if (action.type === 'show') return action.tasks.length ? { tasks: action.tasks } : null;
    if (action.type === 'events') {
      const d = new Date(ctxRef.current.now); d.setDate(d.getDate() + action.day);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const list = (await api(`/events?from=${day}T00:00&to=${day}T23:59`)).filter((e) => e.starts_at.slice(0, 10) === day);
      const when = action.day ? 'tomorrow' : 'today';
      const say = list.length ? `You have ${list.length === 1 ? 'one event' : `${list.length} events`} ${when}: ${list.slice(0, 3).map((e) => `${e.title} at ${clock(e.starts_at.slice(11, 16))}`).join('; ')}.` : `No events ${when}.`;
      return { say };
    }
    return null;
  }, [createTask, me.id, setOpenTaskId, setRoute, team.timezone, updateTask]);

  const handle = useCallback(async (text, { voice = false } = {}) => {
    if (!text.trim()) return;
    add('you', text, { voice });
    const r = respond(text, state.current, ctxRef.current);
    state.current = r.state;
    let say = r.say, extra = {}, target = {};
    if (r.action) {
      try {
        const out = await perform(r.action);
        if (out?.say) say = out.say;
        if (out?.link) extra = { link: out.link, linkLabel: out.label };
        target = { view: out?.view, taskId: out?.taskId };
        if (out?.tasks) extra = { tasks: out.tasks };
      } catch (e) { say = `That didn’t work: ${e.message || 'please try again'}.`; state.current = null; }
    }
    if (say) add('agram', say, extra);
    // Working in another app: the answer (or question) also arrives as a notification.
    if (say && voice && away()) tell(say, target);
    await speak(say);
    // A question was asked: listen for the answer without needing "Hey Agram" again.
    if (state.current && ear.current?.mode !== 'off') ear.current.listen(10);
    else ear.current?.idle();
  }, [perform, speak]);
  const handleRef = useRef(handle); handleRef.current = handle;

  // ---- the microphone -------------------------------------------------------------------------------------
  useEffect(() => {
    if (!prefs.voice) { ear.current?.stop(); return; }
    const e = createEar({
      onState: setMode,
      onProgress: (p) => setProgress(p.done ? null : p),
      onError: (m) => setError(`The speech model couldn’t load (${m}). Check your internet connection and try again.`),
      onWake: () => { setOpen(true); chime(); if (away()) tell('Listening…'); },
      onHeard: (t) => { setOpen(true); handleRef.current(t, { voice: true }); },
      language: () => 'en', // English and Hinglish both transcribe well as English; Hindi commands come later
    });
    ear.current = e;
    e.start().catch((err) => {
      setError(err?.name === 'NotAllowedError' ? 'Allow the microphone to use “Hey Agram” (click the lock in the address bar).' : `The microphone couldn’t start: ${err?.message || err}`);
      update({ voice: false });
    });
    return () => { e.stop(); ear.current = null; };
  }, [prefs.voice, teamId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [log, open]);
  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  const status = { off: 'Type a request', waiting: 'Say “Hey Agram”', listening: 'Listening…', busy: 'Thinking…', muted: 'Speaking…' }[mode] || '';
  const loading = progress && progress.total ? Math.round((progress.loaded / progress.total) * 100) : null;
  const orbState = prefs.voice ? (loading != null ? 'loading' : mode) : 'off';
  return <>
    <button type="button" className="agram-orb" data-state={orbState} onClick={() => setOpen((o) => !o)} aria-expanded={open}
      aria-label={open ? 'Close the assistant' : 'Open the Agram assistant'} title="Agram assistant (Ctrl+Shift+A)">
      <span className="agram-orb-core" aria-hidden="true" />
      {prefs.voice && <span className="agram-orb-dot" aria-hidden="true" />}
    </button>
    {open && <section className="agram-assistant" role="dialog" aria-label="Agram assistant">
      <header className="aa-head">
        <span className="aa-mark" aria-hidden="true" />
        <div><b>Agram</b><small role="status">{loading != null ? `Getting voice ready… ${loading}%` : prefs.voice ? status : 'Ask in words, or turn on “Hey Agram”'}</small></div>
        <button className="icon-btn" type="button" aria-label="Close" onClick={() => setOpen(false)}><Icon name="close" size={16} /></button>
      </header>
      <div className="aa-log" ref={box}>
        {!log.length && <div className="aa-empty"><p>{HELP}</p></div>}
        {log.map((m) => <div key={m.key} className={`aa-msg ${m.who}`}>
          <p>{m.voice && <DictateGlyph />}{m.text}</p>
          {m.tasks && <ul>{m.tasks.map((t) => <li key={t.id}><button type="button" onClick={() => setOpenTaskId(t.id)}>{t.title}</button></li>)}</ul>}
          {m.link && <button type="button" className="aa-link" onClick={m.link}>{m.linkLabel} <Icon name="chevron" size={12} /></button>}
        </div>)}
      </div>
      {error && <p className="aa-error" role="alert">{error}</p>}
      <form className="aa-input" onSubmit={(e) => { e.preventDefault(); const t = draft; setDraft(''); handle(t); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={state.current?.ask || 'e.g. Schedule a call with Kavya at 4'} aria-label="Ask Agram" autoFocus />
        {prefs.voice && <button type="button" className={`icon-btn aa-mic ${mode === 'listening' ? 'on' : ''}`} aria-label="Speak now" title="Speak now (no wake words needed)" onClick={() => { ear.current?.listen(10); chime(); }}><DictateGlyph listening={mode === 'listening'} /></button>}
        <button className="btn primary sm" type="submit" disabled={!draft.trim()}>Ask</button>
      </form>
      <footer className="aa-foot">
        <label><input type="checkbox" checked={prefs.voice} onChange={(e) => {
          setError(''); update({ voice: e.target.checked });
          if (e.target.checked && !desktop && window.Notification?.permission === 'default') Notification.requestPermission().catch(() => {});
        }} /> “Hey Agram”, even while you’re in other apps</label>
        <label><input type="checkbox" checked={prefs.speak} onChange={(e) => update({ speak: e.target.checked })} /> Speak replies</label>
        <small>Works while Agram is open, including minimised or in the tray{desktop ? '' : ' (keep this tab open)'}; replies also arrive as notifications. Speech is understood on this device. Nothing you say is recorded or sent anywhere. The first time, the voice model (about 80 MB) downloads once.</small>
      </footer>
    </section>}
  </>;
}

// A soft two-note chime when Agram starts listening.
function chime() {
  try {
    const a = new AudioContext(); const t = a.currentTime;
    for (const [f, d] of [[660, 0], [990, 0.09]]) {
      const o = a.createOscillator(), g = a.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.08, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
      o.connect(g).connect(a.destination); o.start(t + d); o.stop(t + d + 0.3);
    }
    setTimeout(() => a.close(), 600);
  } catch { /* no audio output */ }
}
