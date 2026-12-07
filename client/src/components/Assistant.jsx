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
const DEFAULTS = { voice: false, speak: true, best: false, smart: true };
const read = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTING) || '{}') }; } catch { return { ...DEFAULTS }; } };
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

// What the smarter model needs to understand a request: who is on the team, your open work and coming events.
function smartContext(ctx, tz) {
  const now = new Date(ctx.now);
  const people = (ctx.users || []).filter((u) => u.active !== false).map((u) => (u.id === ctx.me?.id ? `${u.name} (you)` : u.name));
  const tasks = (ctx.tasks || []).filter((t) => t.status !== 'done' && !t.archived_at && (t.assignee_ids?.includes(ctx.me?.id) || t.created_by === ctx.me?.id))
    .slice(0, 40).map((t) => `${t.title}${t.due_date ? ` (due ${t.due_date}${t.due_time ? ` ${t.due_time}` : ''})` : ''}`);
  const events = (ctx.events || []).slice(0, 30).map((e) => `${e.title} (${e.starts_at.replace('T', ' ')})`);
  const last = ctx.last ? `${ctx.last.kind}: ${ctx.last.label || ''}` : '';
  return { now: `${now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} (${tz || 'UTC'})`,
    me: ctx.me?.name || '', people, tasks, events, last };
}

/** "Hey Agram": an optional assistant that listens on this device while the app is open, or can be typed to. */
// What the speech model should expect: teammates' names, then the command words. Telling it "schedule" is coming
// stops an Indian "shed-yool" being written as "should you" or "Shetty will". (The end of the hint is kept when
// it's long, so the commands go last.)
const hintFor = (users) => `${[...new Set(users.filter((u) => u.active !== false).map((u) => u.name.trim()))].slice(0, 24).join(', ')}. `
  + 'Hey Agram, schedule a call. Schedule a meeting. Remind me. Send a message.';

export default function Assistant({ startOpen = false }) {
  const store = useStore();
  const { me, userList, conversationList, taskList, team, createTask, updateTask, setRoute, setOpenTaskId, teamId, unread, chatUnread, users, transferTask } = store;
  const [prefs, setPrefs] = useState(read);
  const [open, setOpen] = useState(startOpen);
  const [mode, setMode] = useState('off');
  const [progress, setProgress] = useState(null);
  const [log, setLog] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [thinking, setThinking] = useState(false);
  // Smarter understanding (Claude, on the server) for requests the quick rules aren't sure about.
  const [smartReady, setSmartReady] = useState(false);
  useEffect(() => { api('/assistant').then((x) => setSmartReady(!!x?.available)).catch(() => setSmartReady(false)); }, [teamId]);
  const queue = useRef([]); // further commands from one sentence ("…and tell Arjun")
  const state = useRef(null);
  const last = useRef(null); // what Agram just did, so "undo", "move it to 5" and "invite Arjun too" work
  const [events, setEvents] = useState([]);
  const refreshEvents = useCallback(() => {
    const d = new Date(); const day = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const to = new Date(d); to.setDate(to.getDate() + 21);
    api(`/events?from=${day(d)}T00:00&to=${day(to)}T23:59`).then((l) => setEvents(Array.isArray(l) ? l : [])).catch(() => {});
  }, []);
  useEffect(() => { if (open || prefs.voice) refreshEvents(); }, [open, prefs.voice, teamId, refreshEvents]);
  const ear = useRef(null);
  const box = useRef(null);
  const ctxRef = useRef(null);
  ctxRef.current = { users: userList, me, conversations: conversationList || [], tasks: taskList, events, last: last.current, now: teamReferenceDate(team.timezone) };
  // Names (first and last) so Whisper spells them the team's way; changes when people join.
  useEffect(() => { ear.current?.configure({ hint: hintFor(userList), size: prefs.best ? 'small' : 'base' }); }, [userList, prefs.best]);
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
    const remember = (x) => { last.current = { ...x, at: Date.now() }; };
    if (action.type === 'open') { setRoute({ view: action.view }); return null; }
    if (action.type === 'task') {
      const t = await createTask(action.task, { clientKey: newKey() });
      remember({ kind: 'task', id: t.id, label: t.title, assignee_ids: t.assignee_ids, created: true });
      return { link: () => setOpenTaskId(t.id), label: 'Open task', taskId: t.id };
    }
    if (action.type === 'reminder') {
      const t = await createTask({ title: action.title, assignee_ids: [me.id], due_date: action.date, due_time: action.time, priority: 'medium', status: 'todo', description: '', label_ids: [], label_names: [], due_reminders: [] }, { clientKey: newKey() });
      const at = toTeamInstant(action.date, action.time, tz);
      const r = at ? await api('/reminders', { method: 'POST', body: { task_id: t.id, remind_at: at.toISOString() } }) : null;
      remember({ kind: 'reminder', id: t.id, label: t.title, reminderId: r?.id, assignee_ids: [me.id], created: true });
      return { link: () => setOpenTaskId(t.id), label: 'Open', taskId: t.id };
    }
    if (action.type === 'event') {
      const e = await api('/events', { method: 'POST', body: action.event });
      remember({ kind: 'event', id: e.id, label: e.title, starts_at: e.starts_at, attendee_ids: e.attendee_ids,
        minutes: Math.round((new Date(`${e.ends_at}:00`) - new Date(`${e.starts_at}:00`)) / 60000) || 60, created: true });
      refreshEvents();
      return { link: () => setRoute({ view: 'events', id: e.id }), label: 'Open event', view: 'events' };
    }
    if (action.type === 'message') {
      const c = action.to.conversation || await api('/conversations', { method: 'POST', body: { user_ids: [action.to.user.id] } });
      const m = await api(`/conversations/${c.id}/messages`, { method: 'POST', body: { body: action.body, client_key: newKey() } });
      remember({ kind: 'message', created: true, id: m?.id, label: `the message to ${action.to.user ? action.to.user.name.split(' ')[0] : action.to.label}` });
      return { link: () => setRoute({ view: 'messages', id: c.id }), label: 'Open chat', view: 'messages' };
    }
    if (action.type === 'done') {
      await updateTask(action.task.id, { status: 'done' });
      remember({ kind: 'done', id: action.task.id, label: action.task.title, was: action.task.status });
      return null;
    }
    if (action.type === 'undo') {
      // Undo reverses only the last thing Agram did: a change is put back; something it created is removed.
      const l = action.last;
      if (l.prev) {
        if (l.kind === 'event') { await api(`/events/${l.id}`, { method: 'PATCH', body: l.prev }); refreshEvents(); }
        else await updateTask(l.id, l.prev);
      } else if (l.kind === 'done') await updateTask(l.id, { status: l.was || 'todo' });
      else if (l.created && (l.kind === 'task' || l.kind === 'reminder')) await api(`/tasks/${l.id}`, { method: 'DELETE' });
      else if (l.created && l.kind === 'event') { await api(`/events/${l.id}`, { method: 'DELETE' }); refreshEvents(); }
      else if (l.created && l.kind === 'message' && l.id) await api(`/messages/${l.id}`, { method: 'DELETE' });
      last.current = null;
      return null;
    }
    if (action.type === 'edit') {
      const l = action.last;
      if (l.kind === 'event') {
        const before = events.find((e) => e.id === l.id);
        await api(`/events/${l.id}`, { method: 'PATCH', body: action.changes });
        refreshEvents();
        const prev = before ? Object.fromEntries(Object.keys(action.changes).map((k) => [k, before[k]])) : null;
        remember({ ...l, ...(action.changes.starts_at ? { starts_at: action.changes.starts_at } : {}), ...(action.changes.attendee_ids ? { attendee_ids: action.changes.attendee_ids } : {}), prev });
        return { link: () => setRoute({ view: 'events', id: l.id }), label: 'Open event', view: 'events' };
      }
      const was = taskList.find((t) => t.id === l.id);
      const prev = was ? Object.fromEntries(Object.keys(action.changes).map((k) => [k, was[k] ?? null])) : null;
      await updateTask(l.id, action.changes);
      // A reminder that moves takes its alarm along.
      if (l.kind === 'reminder' && action.changes.due_time) {
        if (l.reminderId) await api(`/reminders/${l.reminderId}`, { method: 'DELETE' }).catch(() => {});
        const at = toTeamInstant(action.changes.due_date, action.changes.due_time, tz);
        const r = at ? await api('/reminders', { method: 'POST', body: { task_id: l.id, remind_at: at.toISOString() } }) : null;
        remember({ ...l, reminderId: r?.id, prev });
      } else remember({ ...l, prev });
      return { link: () => setOpenTaskId(l.id), label: 'Open', taskId: l.id };
    }
    if (action.type === 'assign') {
      const from = action.task.assignee_ids?.[0];
      await transferTask(action.task.id, action.user.id, '', from);
      return { link: () => setOpenTaskId(action.task.id), label: 'Open task', taskId: action.task.id };
    }
    if (action.type === 'delete-event') { await api(`/events/${action.id}`, { method: 'DELETE' }); refreshEvents(); return null; }
    if (action.type === 'delete-task') { await api(`/tasks/${action.id}`, { method: 'DELETE' }); return null; }
    if (action.type === 'show') return action.tasks.length ? { tasks: action.tasks } : null;
    if (action.type === 'catchup') {
      if (action.from || action.heard) {
        const who = action.from;
        if (!who) return { say: `I couldn’t find “${action.heard}” in your team.` };
        const chat = (conversationList || []).find((c) => c.kind === 'direct' && c.member_ids?.includes(who.id));
        if (!chat) return { say: `No messages from ${who.name.split(' ')[0]} yet.` };
        const list = (await api(`/conversations/${chat.id}/messages?limit=20`)).filter((m) => m.user_id === who.id && m.kind === 'text');
        const recent = list.slice(-Math.max(1, Math.min(3, chat.unread || 1)));
        const name = who.name.split(' ')[0];
        return { say: recent.length ? `${chat.unread ? `${chat.unread} new from ${name}` : `Latest from ${name}`}: ${recent.map((m) => `“${m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '$1').slice(0, 160)}”`).join(' ')}` : `Nothing from ${name} yet.`,
          link: () => setRoute({ view: 'messages', id: chat.id }), label: 'Open chat', view: 'messages' };
      }
      const chats = (conversationList || []).filter((c) => c.unread > 0);
      const names = chats.slice(0, 3).map((c) => c.kind === 'team' ? 'everyone' : c.kind === 'group' ? c.name : users[c.member_ids?.find((id) => id !== me.id)]?.name.split(' ')[0]).filter(Boolean);
      const today = new Date().toISOString().slice(0, 10);
      const due = taskList.filter((t) => t.status !== 'done' && !t.archived_at && t.assignee_ids?.includes(me.id) && t.due_date && t.due_date <= today);
      const parts = [];
      if (chatUnread) parts.push(`${chatUnread} unread ${chatUnread === 1 ? 'message' : 'messages'}${names.length ? ` (from ${names.join(', ')})` : ''}`);
      if (unread) parts.push(`${unread} ${unread === 1 ? 'update' : 'updates'} in your inbox`);
      if (due.length) parts.push(`${due.length} ${due.length === 1 ? 'task' : 'tasks'} due today or overdue`);
      return { say: parts.length ? `You have ${parts.join(', ')}.` : 'You’re all caught up.', link: chatUnread ? () => setRoute({ view: 'messages' }) : unread ? () => setRoute({ view: 'inbox' }) : null, label: chatUnread ? 'Open messages' : 'Open inbox' };
    }
    if (action.type === 'events') {
      const d = new Date(ctxRef.current.now); d.setDate(d.getDate() + action.day);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const list = (await api(`/events?from=${day}T00:00&to=${day}T23:59`)).filter((e) => e.starts_at.slice(0, 10) === day);
      const when = action.day ? 'tomorrow' : 'today';
      const say = list.length ? `You have ${list.length === 1 ? 'one event' : `${list.length} events`} ${when}: ${list.slice(0, 3).map((e) => `${e.title} at ${clock(e.starts_at.slice(11, 16))}`).join('; ')}.` : `No events ${when}.`;
      return { say };
    }
    return null;
  }, [createTask, me.id, setOpenTaskId, setRoute, team.timezone, updateTask, events, refreshEvents, conversationList, users, taskList, chatUnread, unread, transferTask, store]);

  const handle = useCallback(async (text, { voice = false, chained = false } = {}) => {
    if (!text.trim()) return;
    if (!chained) { add('you', text, { voice }); if (!state.current) queue.current = []; }
    let r = respond(text, state.current, ctxRef.current);
    // Not sure what was meant: ask the smarter model to put it in plain words, then carry that out as usual.
    if (r.unsure && !chained && prefs.smart && smartReady) {
      setThinking(true);
      const out = await api('/assistant/understand', { method: 'POST', body: { text, context: smartContext(ctxRef.current, team.timezone) } }).catch(() => null);
      setThinking(false);
      const [next, ...rest] = out?.commands || [];
      const again = next ? respond(next, state.current, ctxRef.current) : null;
      if (again && !again.unsure) { r = again; queue.current = rest; }
      else if (out?.reply && !r.state) r = { say: out.reply, state: null };
    }
    state.current = r.state;
    let say = r.say, extra = {}, target = {};
    if (r.action) {
      try {
        const out = await perform(r.action);
        if (out?.say) say = out.say;
        if (out?.link) extra = { link: out.link, linkLabel: out.label };
        if (out?.say && out?.link) extra = { link: out.link, linkLabel: out.label };
        target = { view: out?.view, taskId: out?.taskId };
        if (out?.tasks) extra = { tasks: out.tasks };
      } catch (e) { say = `That didn’t work: ${e.message || 'please try again'}.`; state.current = null; }
    }
    if (say) add('agram', say, extra);
    if (r.then && !state.current) { await speak(say); return handleRef.current(r.then, { voice, chained: true }); }
    // Working in another app: the answer (or question) also arrives as a notification.
    if (say && voice && away()) tell(say, target);
    await speak(say);
    // More from the same sentence: do it next.
    if (!state.current && queue.current.length) return handleRef.current(queue.current.shift(), { voice, chained: true });
    // A question was asked: listen for the answer without needing "Hey Agram" again.
    if (state.current && ear.current?.mode !== 'off') ear.current.listen(10);
    else ear.current?.idle();
  }, [perform, speak, prefs.smart, smartReady, team.timezone]);
  const handleRef = useRef(handle); handleRef.current = handle;

  // ---- the microphone -------------------------------------------------------------------------------------
  useEffect(() => {
    if (!prefs.voice) { ear.current?.stop(); return; }
    const e = createEar({
      onState: setMode,
      // For checking speed: localStorage "qc.voiceDebug" = "1" logs how long each hearing took.
      onTiming: (d) => { try { if (localStorage.getItem('qc.voiceDebug') === '1') console.info('[agram] heard', d.ms, 'ms', d.threads, 'threads:', d.text); } catch { /* storage blocked */ } },
      onProgress: (p) => { setProgress(p.done ? null : p); if (p.done) setError(''); },
      onError: (m) => setError(/^Agram/.test(m) ? m : `The voice model couldn’t download (${m}). Agram will keep trying by itself.`),
      onWake: () => { setOpen(true); chime(); if (away()) tell('Listening…'); },
      // Whatever goes wrong while handling a request, Agram says so and goes back to listening.
      onHeard: (t) => {
        setOpen(true);
        Promise.resolve().then(() => handleRef.current(t, { voice: true })).catch(() => {
          state.current = null; queue.current = [];
          add('agram', 'Sorry, something went wrong there. Please say that again.');
          ear.current?.idle();
        });
      },
    });
    ear.current = e;
    try { if (localStorage.getItem('qc.voiceDebug') === '1') window.__agramEar = e; } catch { /* storage blocked */ }
    e.configure({ hint: hintFor(userList), size: prefs.best ? 'small' : 'base' });
    e.start().catch((err) => {
      setError(err?.name === 'NotAllowedError' ? 'Allow the microphone to use “Hey Agram” (click the lock in the address bar).' : `The microphone couldn’t start: ${err?.message || err}`);
      update({ voice: false });
    });
    return () => { e.stop(); ear.current = null; };
  }, [prefs.voice, teamId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [log, open]);
  // The header button (AssistantButton) opens this panel and shows whether Agram is listening.
  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    window.addEventListener('agram:assistant', toggle);
    return () => window.removeEventListener('agram:assistant', toggle);
  }, []);
  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  const status = { off: 'Type a request', waiting: 'Say “Hey Agram”', listening: 'Listening…', busy: 'Thinking…', muted: 'Speaking…' }[mode] || '';
  const loading = progress && progress.total ? Math.round((progress.loaded / progress.total) * 100) : null;
  const orbState = prefs.voice ? (loading != null ? 'loading' : mode) : 'off';
  useEffect(() => { window.dispatchEvent(new CustomEvent('agram:assistant-state', { detail: { state: orbState, open, voice: prefs.voice } })); }, [orbState, open, prefs.voice]);
  return <>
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
        {thinking && <div className="aa-msg agram aa-thinking"><p>Thinking…</p></div>}
      </div>
      {error && <p className="aa-error" role="alert">{error}</p>}
      <form className="aa-input" onSubmit={(e) => { e.preventDefault(); const t = draft; setDraft(''); handle(t).catch(() => { state.current = null; add('agram', 'Sorry, something went wrong there. Please try again.'); }); }}>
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
        {prefs.voice && <>
          <label><input type="checkbox" checked={prefs.best} onChange={(e) => update({ best: e.target.checked })} /> Best accuracy (bigger voice model, about 250 MB; slower on older computers)</label>
        </>}
        {smartReady && <label><input type="checkbox" checked={prefs.smart} onChange={(e) => update({ smart: e.target.checked })} /> Smarter understanding: when Agram isn’t sure what you meant, the words (never your voice) are read by Claude AI</label>}
        <small>Works while Agram is open, including minimised or in the tray{desktop ? '' : ' (keep this tab open)'}; replies also arrive as notifications. Your voice is turned into words on this device and never recorded or sent anywhere. The first time, the voice model (about 80 MB) downloads once.</small>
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

