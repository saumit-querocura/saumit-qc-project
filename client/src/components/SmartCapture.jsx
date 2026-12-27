import { useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { newKey } from '../api.js';
import { parseQuickAdd, dueInfo } from '../lib.js';
import { interpretSchedule, resolveTaskSchedule, teamReferenceDate, toTeamInstant } from '../smart-schedule.js';
import { looksLikeMeeting, readIntent, REPEAT_LABEL } from '../smart-intent.js';
import { similarTasks } from '../smart-find.js';
import { Avatar, Icon, PriorityBadge } from './ui.jsx';
import { VoiceButton, addSpoken } from './Voice.jsx';
import './smart-capture.css';

const clock = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };

const EXAMPLES = [
  'Ask Rohan to send the GST invoice by Friday 5pm',
  'Call with the design team tomorrow 3–4pm',
  'Remind me to pay rent every month on the 1st',
  'Urgent: renew the domain today',
];

/**
 * One line that understands plain words. Enter creates a task straight away; events and alarms continue in their
 * own dialog with everything already filled in. Shift+Enter opens the full task dialog.
 */
export default function SmartCapture({ onQuickAdd, onEvent }) {
  const { userList, labelList, projectList, users, projects, me, team, createTask, setOpenTaskId, toast, taskList } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [example] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]);
  const input = useRef(null);

  const draft = useMemo(() => {
    const raw = text.trim();
    if (!raw) return null;
    const parsed = parseQuickAdd(raw, { users: userList, labels: labelList, projects: projectList });
    const intent = readIntent(parsed.title, { users: userList, me });
    let natural = interpretSchedule(intent.text, { referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    if (natural.kind === 'task' && natural.time && looksLikeMeeting(intent.text)) {
      const asEvent = interpretSchedule(intent.text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
      if (asEvent.kind === 'event' && asEvent.date && asEvent.time) natural = asEvent;
    }
    const timing = resolveTaskSchedule({ natural, shortcutDueDate: parsed.due_date });
    const titleText = natural.title || intent.text;
    const title = titleText ? titleText[0].toLocaleUpperCase() + titleText.slice(1) : '';
    const assignee_ids = [...new Set([...parsed.assignee_ids, ...intent.assignee_ids])];
    const eventGuests = natural.kind === 'event' ? readIntent(parsed.title, { users: userList, me, mode: 'event' }).attendee_ids : [];
    return {
      kind: natural.kind, natural, eventGuests,
      data: {
        ...parsed, title, ...timing,
        assignee_ids: assignee_ids.length ? assignee_ids : [me.id],
        priority: parsed.priority || intent.priority || 'medium',
        ...(intent.recurrence ? { recurrence: intent.recurrence } : {}),
        status: 'todo', description: '', due_reminders: [],
      },
    };
  }, [text, userList, labelList, projectList, me, team.timezone]);

  const valid = draft && draft.data.title.trim() && (!draft.data.due_date || !draft.data.due_time || toTeamInstant(draft.data.due_date, draft.data.due_time, team.timezone));
  const submit = async (full) => {
    if (!draft || busy) return;
    if (full || draft.kind === 'reminder') { onQuickAdd({ text, assignee_ids: [me.id] }); setText(''); return; }
    if (draft.kind === 'event') { onEvent(text, null, { attendee_ids: draft.eventGuests }); setText(''); return; }
    if (!valid) return;
    setBusy(true);
    try {
      const task = await createTask(draft.data, { clientKey: newKey() });
      setText('');
      toast(`Added “${task.title}”`, 'success', { label: 'Open', run: () => setOpenTaskId(task.id) });
      input.current?.focus();
    } catch { /* the store already explains what went wrong */ }
    finally { setBusy(false); }
  };

  const d = draft?.data;
  const twin = useMemo(() => draft?.kind === 'task' && d.title.length > 6 ? similarTasks(d.title, taskList, { limit: 1 })[0] : null, [draft, d, taskList]);
  const due = d?.due_date && dueInfo({ ...d, status: 'todo' });
  const kindLabel = { task: 'Task', event: 'Event', reminder: 'Alarm' }[draft?.kind] || 'Task';
  return (
    <div className="smart-capture" data-kind={draft?.kind || 'idle'}>
      <div className="smart-capture-field">
        <Icon name={draft?.kind === 'event' ? 'calendar' : draft?.kind === 'reminder' ? 'clock' : 'plus'} size={18} />
        <input ref={input} className="smart-capture-input" aria-label="Add a task, event or reminder" disabled={busy}
          placeholder={`Add anything… “${example}”`} value={text} onChange={(e) => setText(e.target.value)}
          aria-describedby="smart-capture-read"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(e.shiftKey); } if (e.key === 'Escape' && text) { e.stopPropagation(); setText(''); } }} />
        <VoiceButton label="Say it" onText={(t) => setText((x) => addSpoken(x, t))} />
        <button className="btn primary sm smart-capture-go" type="button" disabled={!draft || busy || (draft.kind === 'task' && !valid)} onClick={() => submit(false)}>
          {busy ? 'Adding…' : draft?.kind === 'event' ? 'Schedule' : draft?.kind === 'reminder' ? 'Set alarm' : 'Add'}
        </button>
      </div>
      <div className="smart-capture-read" id="smart-capture-read" aria-live="polite">
        {draft ? <>
          <span className="sc-kind"><b>{kindLabel}</b>{d.title ? ` · ${d.title}` : ''}</span>
          {draft.kind === 'task' && d.assignee_ids.filter((id) => id !== me.id || d.assignee_ids.length > 1).map((id) => <span key={id} className="sc-chip"><Avatar user={users[id]} size={14} /> {users[id]?.name.split(' ')[0]}</span>)}
          {draft.kind === 'event' && draft.eventGuests.map((id) => <span key={id} className="sc-chip"><Avatar user={users[id]} size={14} /> {users[id]?.name.split(' ')[0]}</span>)}
          {draft.kind === 'event' && draft.natural.date && <span className="sc-chip"><Icon name="calendar" size={11} /> {dueInfo({ due_date: draft.natural.date, status: 'todo' })?.text}{draft.natural.time ? ` ${clock(draft.natural.time)}` : ''}{draft.natural.end ? `–${clock(draft.natural.end.slice(11))}` : ''}</span>}
          {draft.kind !== 'event' && due && <span className="sc-chip"><Icon name="calendar" size={11} /> {due.text}</span>}
          {d.priority !== 'medium' && <PriorityBadge priority={d.priority} />}
          {d.recurrence && <span className="sc-chip"><Icon name="repeat" size={11} /> {REPEAT_LABEL[d.recurrence]}</span>}
          {d.project_id && <span className="sc-chip"><i className="dot" style={{ background: projects[d.project_id]?.color }} /> {projects[d.project_id]?.name}</span>}
          {twin && <button type="button" className="sc-chip sc-twin" onClick={() => setOpenTaskId(twin.id)} title="Open the existing task">
            <Icon name="copy" size={11} /> Already open: {twin.title.length > 34 ? `${twin.title.slice(0, 34)}…` : twin.title}</button>}
          <span className="sc-hint">{draft.kind === 'task' ? 'Enter to add · Shift+Enter for more options' : 'Enter to continue'}</span>
        </> : <span className="sc-hint">Write it the way you’d say it. Names, dates, “urgent” and “every Monday” are understood.</span>}
      </div>
    </div>
  );
}
