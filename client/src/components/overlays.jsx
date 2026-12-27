import './task-attachments.css';
import { VoiceButton, addSpoken } from './Voice.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, getTeamId, getToken, newKey, uploadFile } from '../api.js';
import { parseQuickAdd, PRIORITY, STATUS, STATUSES, dueInfo } from '../lib.js';
import { Avatar, Icon, LabelChip, Modal, Picker, PriorityBadge, StatusPill, Swatches, useUserOptions, priorityOptions } from './ui.jsx';
import { MessageSourceNotice } from './MessageSource.jsx';
import { VisibilityPicker, visibilityFor } from './TaskVisibility.jsx';
import { confirmDelete } from './ConfirmDelete.jsx';
import { DueReminders, ScheduleEditor } from './Schedule.jsx';
import { interpretSchedule, resolveTaskSchedule, teamReferenceDate, toTeamInstant } from '../smart-schedule.js';
import { looksLikeMeeting, readIntent, REPEAT_LABEL } from '../smart-intent.js';
import { readQuery, similarTasks } from '../smart-find.js';

/** New-task dialog with smart syntax: @person #label !priority ^due +project ~estimate */
export function QuickAdd({ preset = {}, onClose, onEvent }) {
  const { userList, labelList, projectList, users, projects, createTask, setOpenTaskId, me, team, templateList, useTemplate: createFromTemplate, toast, taskList } = useStore();
  const { source } = preset;
  const smart = source?.smart;
  const [tpl, setTpl] = useState(null);
  // From a message, the draft is already read: a clean title, owner, date and urgency. In a private chat the
  // full message is never copied in; the short title is.
  const [text, setText] = useState(() => smart ? smart.title.slice(0, 300) : source && !source.restricted ? source.headline.slice(0, 300) : preset.text || '');
  const [desc, setDesc] = useState(() => source && !source.restricted ? source.description : '');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState(() => smart?.assignee_ids?.length ? smart.assignee_ids : null);
  const userOptions = useUserOptions();
  const [status, setStatus] = useState(preset.status || 'todo');
  const [seeChoice, setSeeChoice] = useState(preset.visibility || 'team');
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [createdTask, setCreatedTask] = useState(null);
  const [formError, setFormError] = useState('');
  const fileInput = useRef(null);
  const submitting = useRef(false);
  const draft = useRef(null);
  const [more, setMore] = useState(Boolean(source && !source.restricted));
  const [prio, setPrio] = useState(preset.priority || smart?.priority || null);
  const [when, setWhen] = useState(() => smart?.due_date
    ? { start_date: null, start_time: null, due_date: smart.due_date, due_time: smart.due_time || null, touched: true }
    : { start_date: preset.start_date || null, start_time: null, due_date: preset.due_date || null, due_time: null });
  const [repeat, setRepeat] = useState(smart?.recurrence ?? undefined); // undefined: read it from the words
  const createButton = useRef(null);
  useEffect(() => { if (smart && smart.title) createButton.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [remind, setRemind] = useState([]);
  const parsed = useMemo(() => {
    if (!source) return parseQuickAdd(text, { users: userList, labels: labelList, projects: projectList });
    const names = smart?.label_names || [];
    const known = names.map((n) => labelList.find((l) => l.name.toLowerCase() === n.toLowerCase())).filter(Boolean);
    return { title: text, assignee_ids: [], label_ids: known.map((l) => l.id), label_names: names.filter((n) => !known.some((l) => l.name.toLowerCase() === n.toLowerCase())) };
  }, [source, smart, text, userList, labelList, projectList]);
  // Plain words carry meaning too: "Ask Rohan to…", "urgent", "every Monday".
  const intent = useMemo(() => source ? { text: parsed.title, assignee_ids: [], priority: null, recurrence: null } : readIntent(parsed.title, { users: userList, me }), [source, parsed.title, userList, me]);
  const natural = useMemo(() => {
    if (source) return { kind: 'task', title: parsed.title };
    let n = interpretSchedule(intent.text, { referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
    if (n.kind === 'task' && n.time && looksLikeMeeting(intent.text)) {
      const asEvent = interpretSchedule(intent.text, { mode: 'event', referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone });
      if (asEvent.kind === 'event' && asEvent.date && asEvent.time) n = asEvent;
    }
    return { ...n, title: n.title && intent.text !== parsed.title ? n.title[0].toLocaleUpperCase() + n.title.slice(1) : n.title };
  }, [source, parsed.title, intent.text, team.timezone]);
  const recurrence = repeat !== undefined ? repeat : intent.recurrence;
  const timing = resolveTaskSchedule({ natural, shortcutDueDate: parsed.due_date, when });
  // A date picked below (or a ^shortcut) wins over words in the title, so those words stay in the title
  const title = natural.kind === 'task' && (when.touched || parsed.due_date) && !source ? (intent.text !== parsed.title ? intent.text[0]?.toLocaleUpperCase() + intent.text.slice(1) : parsed.title) : natural.title;
  const reminderDate = timing.due_date;
  const reminderTime = timing.due_time;
  const reminderInstant = reminderDate && reminderTime ? toTeamInstant(reminderDate, reminderTime, team.timezone) : null;
  const startInstant = timing.start_date && timing.start_time ? toTeamInstant(timing.start_date, timing.start_time, team.timezone) : null;
  const timeValid = (!reminderDate || !reminderTime || Boolean(reminderInstant)) && (!timing.start_date || !timing.start_time || Boolean(startInstant));
  const reminderValid = natural.kind !== 'reminder' || (reminderInstant && reminderInstant.getTime() > Date.now());
  const data = {
    ...parsed,
    title,
    project_id: parsed.project_id ?? preset.project_id ?? null,
    ...timing,
    due_reminders: timing.due_date ? remind : [], // only with a deadline
    assignee_ids: [...new Set([...(picked ?? preset.assignee_ids ?? (natural.kind === 'reminder' ? [me.id] : [])), ...parsed.assignee_ids, ...intent.assignee_ids])],
    priority: prio || parsed.priority || intent.priority || 'medium',
    ...(recurrence ? { recurrence } : {}),
    status,
    description: desc,
    assign_note: note.trim() || undefined,
  };
  const othersAssigned = data.assignee_ids.filter((u) => u !== me.id);
  // A private task can't have other owners, so choosing people keeps it between you and them.
  const sharedSpace = team?.kind !== 'personal';
  if (sharedSpace) data.visibility = visibilityFor(seeChoice, data.assignee_ids, me.id);
  const twins = useMemo(() => natural.kind === 'task' && !createdTask && title.trim().length > 6 ? similarTasks(title, taskList) : [], [natural.kind, createdTask, title, taskList]);
  const addFiles = (files) => {
    setFormError(files.some((file) => !file.size) ? 'Empty files weren’t added.' : '');
    const selected = files.filter((file) => file.size).map((file) => ({ file, key: newKey() }));
    setAttachments((current) => [...current, ...selected]);
  };
  const finish = (t, keepOpen) => {
    if (keepOpen && !source) {
      draft.current = null;
      setCreatedTask(null);
      setAttachments([]);
      setFormError('');
      setText(''); setDesc(''); setNote(''); setPicked(null); setPrio(preset.priority || null); setRepeat(undefined);
      setWhen({ start_date: null, start_time: null, due_date: preset.due_date || null, due_time: null, touched: false });
    } else {
      onClose();
      if (source || more || createdTask) setOpenTaskId(t.id);
    }
  };
  const submit = async (keepOpen) => {
    if (submitting.current) return;
    if (!createdTask && natural.kind === 'event') {
      if (!attachments.length) onEvent?.(text, null, { attendee_ids: readIntent(parsed.title, { users: userList, me, mode: 'event' }).attendee_ids });
      return;
    }
    if (!createdTask && ((!data.title.trim() && !tpl) || !reminderValid || !timeValid)) return;
    if (!createdTask && attachments.length && navigator.onLine === false) {
      setFormError('Reconnect to create this task with documents, or remove them to create the task offline.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setFormError('');
    const session = getToken();
    const teamId = getTeamId();
    const ownsTask = () => getTeamId() === teamId && getToken() === session;
    try {
      let t = createdTask;
      if (!t) {
        const key = draft.current ??= newKey();
        t = tpl
          ? await createFromTemplate(tpl.id, { title: data.title.trim() || undefined, assignee_ids: data.assignee_ids, project_id: data.project_id ?? undefined, due_date: data.due_date || undefined, visibility: data.visibility, client_key: key }, teamId)
          : await createTask(data, { clientKey: key, onlineOnly: attachments.length > 0, teamId });
        if (!ownsTask()) return;
        if (attachments.length) setCreatedTask(t);
        if (natural.kind === 'reminder') {
          try { await api('/reminders', { method: 'POST', teamId, body: { task_id: t.id, remind_at: reminderInstant.toISOString() } }); }
          catch (error) { toast(`Task created, but its alarm could not be set: ${error.message}`, 'error'); }
        }
      }
      const pending = attachments.filter((item) => !item.saved);
      let failures = 0;
      const mark = (key, patch) => setAttachments((items) => items.map((item) => item.key === key ? { ...item, ...patch } : item));
      for (const item of pending) {
        if (!ownsTask()) return;
        mark(item.key, { error: '', progress: 0 });
        try {
          await uploadFile(`/tasks/${t.id}/attachments`, item.file, (progress) => mark(item.key, { progress }), { clientKey: item.key, teamId });
          mark(item.key, { saved: true, progress: null });
        } catch (error) {
          failures += 1;
          mark(item.key, { error: error.message, progress: null });
        }
      }
      if (!ownsTask()) return;
      if (failures) {
        setFormError('The task was created. Retry the documents that didn’t upload, or open the task now.');
      } else {
        if (pending.length) toast(pending.length === 1 ? 'Document attached' : `${pending.length} documents attached`, 'success');
        finish(t, keepOpen);
      }
    } catch (error) {
      // Task creation failures also have the usual toast. Keep the draft and any selected files.
      setFormError(error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const due = data.due_date && dueInfo({ ...data, status: 'todo' });
  const documents = (
      <section className="qa-docs" aria-label="Task documents" aria-busy={busy} data-empty={attachments.length ? undefined : ''}>
        <div className="qa-docs-header">
          <div><strong>Documents</strong><div className="hint">{natural.kind === 'event' && !createdTask && attachments.length ? 'Remove the documents before continuing as an event.' : 'Add files to this task.'}</div></div>
          <button className="btn sm" type="button" disabled={busy || (!createdTask && natural.kind === 'event')} onClick={() => fileInput.current?.click()}>
            <Icon name="attach" size={15} /> Attach files
          </button>
          <input ref={fileInput} aria-label="Task document files" type="file" multiple hidden disabled={busy}
            onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
        </div>
        {attachments.length > 0 && <ul className="qa-docs-list">
          {attachments.map(({ key, file, saved, progress, error }) => <li key={key}>
            <Icon name={saved ? 'check' : 'paperclip'} size={15} />
            <span><b>{file.name}</b><small className={error ? 'qa-docs-error' : 'hint'}>{error || (saved ? 'Attached' : progress != null ? `Uploading ${Math.round(progress * 100)}%` : 'Ready to attach')}</small></span>
            {!saved && <button className="icon-btn" type="button" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => setAttachments((items) => items.filter((item) => item.key !== key))}><Icon name="close" size={14} /></button>}
          </li>)}
        </ul>}
      </section>
  );
  return (
    <Modal title={createdTask ? 'Task created' : source ? 'New task from message' : 'New task'} onClose={() => { if (!submitting.current) onClose(); }} wide trapFocus
      footer={createdTask ? <>
        <button className="btn" disabled={busy} onClick={() => { onClose(); setOpenTaskId(createdTask.id); }}>Open task</button>
        <button className="btn primary" disabled={busy || !attachments.some((item) => !item.saved)} onClick={() => submit(false)}>{busy ? 'Uploading…' : 'Retry files'}</button>
      </> : <>
        <span className="hint" style={{ marginRight: 'auto', alignSelf: 'center' }}>{source ? (data.assignee_ids.length ? 'Check the details, then press Enter to create.' : 'Choose who should own this task, then create it.') : 'Enter to create · Shift+Enter to create another'}</span>
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button ref={createButton} className="btn primary" disabled={(!data.title.trim() && !tpl && natural.kind !== 'event') || busy || !reminderValid || !timeValid || (natural.kind === 'event' && attachments.length > 0)} onClick={() => submit(false)}>{busy ? 'Creating…' : natural.kind === 'event' ? 'Continue as event' : tpl ? `Create from “${tpl.name}”` : natural.kind === 'reminder' ? 'Create reminder' : 'Create task'}</button>
      </>}>
      {formError && <p className="qa-docs-error" role="alert">{formError}</p>}
      {createdTask ? <><strong>{createdTask.title}</strong>{documents}</> : <fieldset className="qa-form" disabled={busy}>
      {source && <MessageSourceNotice source={source} found={smart?.found} onCopy={source.restricted && !desc ? () => {
        if (!text) setText(source.headline.slice(0, 300));
        setDesc(source.description); setMore(true);
      } : null} />}
      {!source && templateList.length > 0 && (
        <div className="tpl-row">
          <span className="muted small">From a template:</span>
          {templateList.slice(0, 6).map((t) => (
            <button key={t.id} type="button" className={`tpl-chip ${tpl?.id === t.id ? 'on' : ''}`} onClick={() => setTpl(tpl?.id === t.id ? null : t)}>
              <Icon name="copy" size={12} /> {t.name}
              {t.data.checklist?.length ? <small>{t.data.checklist.length} steps</small> : null}
            </button>
          ))}
        </div>
      )}
      <div className="qa-title-row">
      <input autoFocus={!source} className="input" aria-label="Task title" style={{ fontSize: 16, padding: '12px 14px' }} placeholder={tpl ? `Title (leave empty for “${tpl.data.title || tpl.name}”)  e.g. Onboard Ana @maria ^fri` : 'Try “Finish report tomorrow at 6pm” or “Remind me to call Ana at 7pm”'}
        maxLength={source ? 300 : undefined} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(e.shiftKey); } }} />
        <VoiceButton label="Say the task" onText={(t) => setText((x) => addSpoken(x, t))} />
      </div>
      <div className="qa-preview">
        {(natural.kind !== 'task' || title !== parsed.title) && <span className="chip"><Icon name={natural.kind === 'event' ? 'calendar' : natural.kind === 'reminder' ? 'clock' : 'check'} size={11} /> {natural.kind === 'event' ? 'Event' : natural.kind === 'reminder' ? 'Reminder' : 'Task'}{title && title !== parsed.title ? `: “${title}”` : ''}</span>}
        <StatusPill status={status} />
        <PriorityBadge priority={data.priority} />
        {data.assignee_ids.map((id) => <span key={id} className="chip"><Avatar user={users[id]} size={16} /> {users[id]?.name}</span>)}
        {data.label_ids.map((id) => <LabelChip key={id} label={labelList.find((l) => l.id === id)} />)}
        {data.label_names.map((n) => <span key={n} className="chip">+ new label “{n}”</span>)}
        {due && <span className="chip"><Icon name="calendar" size={11} /> {due.text}</span>}
        {natural.kind === 'reminder' && <span className="chip"><Icon name="clock" size={11} /> {reminderValid ? `Alarm ${reminderDate} ${reminderTime}` : 'Choose a future reminder time'}</span>}
        {!timeValid && <span className="chip" role="alert">That time does not exist in {team.timezone || 'UTC'}</span>}
        {natural.kind === 'event' && <span className="chip"><Icon name="calendar" size={11} /> Event {natural.date && natural.time ? `${natural.date} ${natural.time}${natural.end ? `–${natural.end.slice(11)}` : ''}` : 'Choose a time range'}</span>}
        {data.project_id && <span className="chip"><i className="dot" style={{ background: projects[data.project_id]?.color }} /> {projects[data.project_id]?.name}</span>}
        {data.estimate_hours && <span className="chip"><Icon name="clock" size={11} /> {data.estimate_hours}h</span>}
        {recurrence && <span className="chip qa-repeat-chip"><Icon name="repeat" size={11} /> Repeats {REPEAT_LABEL[recurrence]}
          <button type="button" className="chip-x" aria-label="Don’t repeat" onClick={() => setRepeat('')}><Icon name="close" size={10} /></button></span>}
      </div>
      {twins.length > 0 && <div className="qa-twins" role="note">
        <Icon name="copy" size={14} />
        <span>{twins.length === 1 ? 'A similar open task already exists:' : 'Similar open tasks already exist:'}</span>
        {twins.map((t) => <button key={t.id} type="button" className="qa-twin" onClick={() => { onClose(); setOpenTaskId(t.id); }}>
          {t.title}{t.assignee_ids?.length ? <small> · {t.assignee_ids.map((id) => users[id]?.name.split(' ')[0]).filter(Boolean).join(', ')}</small> : null}</button>)}
      </div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select className="select sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <Picker multi options={userOptions} value={data.assignee_ids} onChange={(v) => setPicked(v.filter((u) => !parsed.assignee_ids.includes(u)))} placeholder="Assign to…"
          renderButton={() => <button className="btn sm tinted"><Icon name="user" size={13} /> {data.assignee_ids.length ? `Assigned (${data.assignee_ids.length})` : 'Assign to…'}</button>} />
        {!data.assignee_ids.includes(me.id) && <button className="btn sm" onClick={() => setPicked([...(picked ?? preset.assignee_ids ?? []), me.id])}>Assign to me</button>}
        <button className="btn ghost sm" onClick={() => setMore(!more)}>{more ? 'Hide description' : 'Add description'}</button>
        {sharedSpace && !source && <VisibilityPicker value={data.visibility} onChange={setSeeChoice} />}
      </div>
      {sharedSpace && seeChoice === 'private' && othersAssigned.length > 0 && <p className="hint visibility-note" role="status">Only you and the people assigned will see it.</p>}
      {documents}
      {!source && <details className="syntax-help adv">
        <summary>Typing shortcuts</summary>
        <div className="syntax">
          <span><code>@name</code> assign</span><span><code>#label</code></span><span><code>!high</code> / <code>!urgent</code></span>
          <span><code>^today</code> <code>^fri</code> <code>^3d</code> <code>^2026-12-24</code></span><span><code>+project</code></span><span><code>~2h</code> estimate</span>
        </div>
      </details>}
      <div className="urgency-row">
        <span>Urgency</span>
        <Picker options={priorityOptions} value={data.priority} onChange={(v) => setPrio(v)}
          renderButton={() => <button className="btn sm tinted" title="How urgent is this?"><PriorityBadge priority={data.priority} /> <Icon name="chevron" size={11} style={{ transform: 'rotate(90deg)' }} /></button>} />
        <span className="hint" style={{ fontWeight: 400 }}>{{ urgent: 'Drop everything: it needs doing now', high: 'Important, soon', medium: 'Normal priority', low: 'Whenever there is time' }[data.priority]}</span>
      </div>
      {natural.kind !== 'event' && <ScheduleEditor key={when.touched ? 'w' : `p-${data.start_date || ''}-${data.start_time || ''}-${data.due_date || ''}-${data.due_time || ''}`} value={{ ...when, start_date: data.start_date, start_time: data.start_time, due_date: data.due_date, due_time: data.due_time }} onChange={(v) => setWhen({ ...v, touched: true })} />}
      <DueReminders value={remind} dueDate={data.due_date} dueTime={data.due_time} onChange={setRemind} />
      {more && <textarea className="textarea" aria-label="Task details" placeholder="Details…" value={desc} onChange={(e) => setDesc(e.target.value)} />}
      {othersAssigned.length > 0 && (
        <label className="field">Message for {othersAssigned.map((u) => users[u]?.name.split(' ')[0]).join(', ')} <span className="hint" style={{ fontWeight: 500 }}>(optional, sent with the notification)</span>
          <input className="input" placeholder="e.g. Can you have this ready before Friday's meeting?" value={note} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(e.shiftKey); } }} />
        </label>
      )}
      </fieldset>}
    </Modal>
  );
}

/** Ctrl+K command palette: jump to any task, view or action. */
export function CommandPalette({ onClose, onQuickAdd, toggleTheme }) {
  const { taskList, setOpenTaskId, setRoute, projectList, userList, users, teamId, me, copyLink } = useStore();
  const [q, setQ] = useState('');
  const [hl, setHl] = useState(0);
  // Messages, documents and task descriptions are searched on the server as you type
  const [response, setResponse] = useState(null);
  const trimmed = q.trim();
  const remote = response?.query === trimmed && response.teamId === teamId ? response.data : null;
  const searching = trimmed.length >= 2 && (response?.query !== trimmed || response.teamId !== teamId);
  const failed = !searching && trimmed.length >= 2 && response?.error;
  const [retry, setRetry] = useState(0);
  const input = useRef(null);
  const optionList = useRef(null);
  useEffect(() => {
    if (trimmed.length < 2) return;
    let active = true;
    const timer = setTimeout(() => api(`/search?q=${encodeURIComponent(trimmed)}`, {teamId,retries:0}).then(data => {
      if (active) setResponse({query:trimmed,teamId,data});
    }).catch(() => { if (active) setResponse({query:trimmed,teamId,error:true}); }), 200);
    return () => { active=false; clearTimeout(timer); };
  }, [trimmed,teamId,retry]);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const nav = [
      { group: 'Actions', label: 'Create new task', icon: 'plus', run: () => onQuickAdd({}) },
      { group: 'Actions', label: 'Toggle light / dark theme', icon: 'moon', run: toggleTheme },
      { group: 'Actions', label: 'Copy link to this screen', icon: 'link', run: () => copyLink() },
      { group: 'Go to', label: 'Home', icon: 'home', run: () => setRoute({ view: 'home' }) },
      { group: 'Go to', label: 'My Day: plan today', icon: 'sun', run: () => setRoute({ view: 'myday' }) },
      { group: 'Go to', label: 'My work', icon: 'user', run: () => setRoute({ view: 'my' }) },
      { group: 'Go to', label: 'Team board', icon: 'board', run: () => setRoute({ view: 'all' }) },
      { group: 'Go to', label: 'Insights', icon: 'flag', run: () => setRoute({ view: 'dashboard' }) },
      { group: 'Go to', label: 'Inbox', icon: 'inbox', run: () => setRoute({ view: 'inbox' }) },
      { group: 'Go to', label: 'Messages', icon: 'chat', run: () => setRoute({ view: 'messages' }) },
      { group: 'Go to', label: 'Notebooks', icon: 'book', run: () => setRoute({ view: 'notebooks' }) },
      { group: 'Go to', label: 'Files: every shared document', icon: 'paperclip', run: () => setRoute({ view: 'files' }) },
      { group: 'Go to', label: 'Delegated: work I assigned', icon: 'sub', run: () => setRoute({ view: 'delegated' }) },
      { group: 'Go to', label: 'Digest & standup notes', icon: 'activity', run: () => setRoute({ view: 'digest' }) },
      { group: 'Go to', label: 'People', icon: 'team', run: () => setRoute({ view: 'team' }) },
      { group: 'Go to', label: 'Settings', icon: 'settings', run: () => setRoute({ view: 'settings' }) },
      { group: 'Go to', label: 'Help: how do I…?', icon: 'help', run: () => window.dispatchEvent(new Event('qc:help')) },
      ...projectList.filter((p) => !p.archived).map((p) => ({ group: 'Projects', label: p.name, dot: p.color, run: () => setRoute({ view: 'project', id: p.id }) })),
      ...userList.filter((u) => u.active).map((u) => ({ group: 'People', label: `${u.name}'s tasks`, user: u, run: () => setRoute({ view: 'person', id: u.id }) })),
    ].filter((i) => !s || i.label.toLowerCase().includes(s));
    // "Rohan's overdue tasks", "urgent this week": understood as filters, not just words in a title.
    const asked = readQuery(q, { users: userList, me, projects: projectList });
    const tasks = taskList
      .filter((t) => !s || (asked ? asked.test(t) : t.title.toLowerCase().includes(s) || `#${t.id}` === s || String(t.id) === s))
      .sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.updated_at.localeCompare(a.updated_at))
      .slice(0, s ? 30 : 8)
      .map((t) => ({ group: asked ? `Tasks · ${asked.label}` : 'Tasks', label: t.title, task: t, run: () => setOpenTaskId(t.id) }));
    const seen = new Set(tasks.map((t) => t.task.id));
    const more = (remote?.tasks || []).filter((t) => !seen.has(t.id)).map((t) => ({ group: 'Tasks', label: t.title, task: t, hint: 'matched in the description', run: () => setOpenTaskId(t.id) }));
    const msgs = (remote?.messages || []).map((m) => ({ group: 'Messages', icon: 'chat', label: `${users[m.user_id]?.name?.split(' ')[0] || 'Someone'}: ${m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1')}`, run: () => setRoute({ view: 'messages', id: m.conversation_id }) }));
    const files = (remote?.files || []).map((f) => ({ group: 'Files', icon: 'paperclip', label: f.name, hint: f.task_title ? `on “${f.task_title}”` : 'in a chat', run: () => (f.task_id ? setOpenTaskId(f.task_id) : setRoute({ view: 'messages', id: f.conversation_id })) }));
    const pages = (remote?.pages || []).map((p) => ({ group: 'Notebook pages', icon: 'book', label: `${p.icon || '📄'} ${p.title || 'Untitled'}`, hint: `${p.nb_icon} ${p.nb_title}`, run: () => setRoute({ view: 'notebooks', id: p.notebook_id, page: p.id }) }));
    // Every result with filters (who, where, when, status) on the full search page
    const everything = s.length >= 2 ? [{ group: 'Search', icon: 'search', label: `Search everything for “${q.trim()}”`, hint: 'With filters for who, where and when', run: () => setRoute({ view: 'search', q: q.trim() }) }] : [];
    return s ? [...tasks, ...more, ...pages, ...msgs, ...files, ...everything, ...nav] : [...nav.slice(0, 8), ...tasks];
  }, [q, taskList, projectList, userList, onQuickAdd, setRoute, setOpenTaskId, toggleTheme, remote, users, me]);

  const index = Math.min(hl, Math.max(0, items.length - 1));
  useEffect(() => {
    optionList.current?.querySelector('[data-current]')?.scrollIntoView({block:'nearest'});
  }, [index,q,remote]);
  const changeQuery = value => { setHl(0); setQ(value); };
  const go = item => { onClose(false); item.run(); };
  let lastGroup = null;
  return (
    <Modal title="Command palette" onClose={() => onClose()} className="search-palette-sheet" trapFocus wide>
      <div className="palette-query">
        <Icon name="search" size={20} />
        <input ref={input} autoFocus className="input" aria-label="Search the workspace" type="search" maxLength={100}
          placeholder="Tasks, messages, files, people…" value={q} onChange={e=>changeQuery(e.target.value)}
          onKeyDown={e => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (items.length) setHl(Math.max(0,Math.min(items.length-1,index+(e.key==='ArrowDown' ? 1 : -1))));
            }
            if (e.key === 'Enter' && items[index]) { e.preventDefault(); go(items[index]); }
          }} />
        {q && <button className="icon-btn" type="button" aria-label="Clear workspace search" onClick={()=>{changeQuery(''); input.current?.focus();}}><Icon name="close" size={16} /></button>}
      </div>
      <div ref={optionList} className="palette-results" aria-label="Workspace results">
        {!searching && !failed && remote && !items.some((x) => !['Search', 'Go to'].includes(x.group)) && <p className="palette-status" role="status">No results for “{q}”.
          {remote.suggest && <> Did you mean <button type="button" className="btn sm" onClick={() => { changeQuery(remote.suggest); input.current?.focus(); }}>{remote.suggest}</button></>}</p>}
        {items.map((item,idx)=>{
          const header = item.group !== lastGroup ? <h3>{item.group}</h3> : null;
          lastGroup = item.group;
          return <div key={idx}>{header}
            <button type="button" className={`opt ${idx===index ? 'hl' : ''}`} data-current={idx===index ? '' : undefined}
              onMouseEnter={()=>setHl(idx)} onFocus={()=>setHl(idx)} onClick={()=>go(item)}>
              {item.icon && <Icon name={item.icon} size={16} />}
              {item.dot && <i className="dot" style={{background:item.dot}} />}
              {item.user && <Avatar user={item.user} size={20} />}
              {item.task && <i className="dot" style={{background:STATUS[item.task.status].color}} />}
              <span className="palette-result-copy"><span>{item.label}</span>
                {(item.hint || item.task) && <small>{item.hint || `#${item.task.id}`}</small>}</span>
              <Icon name="chevron" size={14} />
            </button>
          </div>;
        })}
        {searching && <p className="palette-status" role="status">Searching workspace…</p>}
        {failed && <div className="palette-status"><span role="status">Couldn’t search the server. Local results are still available.</span>
          <button type="button" className="btn sm" onClick={()=>{setResponse(null);setRetry(n=>n+1);input.current?.focus();}}>Retry</button></div>}

      </div>
    </Modal>
  );
}

export function ProjectModal({ project, onClose }) {
  const { saveProject, deleteProject, isAdmin, setRoute, tasks } = useStore();
  const [p, setP] = useState(project || { name: '', description: '', color: '#0e8f83' });
  const save = async () => {
    if (!p.name.trim()) return;
    const out = await saveProject(p).catch(() => null);
    if (out) { onClose(); if (!project) setRoute({ view: 'project', id: out.id }); }
  };
  return (
    <Modal trapFocus title={project ? 'Edit project' : 'New project'} onClose={onClose}
      footer={<>
        {project && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => saveProject({ ...project, archived: !project.archived }).then(onClose)}><Icon name="archive" size={14} />{project.archived ? 'Restore' : 'Archive'}</button>}
        {project && isAdmin && <button className="btn danger" onClick={async () => {
          const count = Object.values(tasks).filter((t) => t.project_id === project.id).length;
          const choice = await confirmDelete({
            title: 'Delete this project permanently?',
            what: project.name,
            options: [
              { value: 'keep', label: `Keep its ${count} task${count === 1 ? '' : 's'}`, hint: 'They stay in All tasks, without a project', removes: ['The project, its description and notes'] },
              { value: 'all', label: `Delete its ${count} task${count === 1 ? '' : 's'} too`, hint: 'Everything in the project is erased', removes: ['The project, its description and notes', count === 1 ? 'Its task, with subtasks, comments, checklist and time' : `All ${count} tasks, with their subtasks, comments, checklists and time`] },
            ],
          });
          if (choice) deleteProject(project.id, choice === 'all').then(() => { onClose(); setRoute({ view: 'all' }, 'replace'); }).catch(() => {});
        }}>Delete</button>}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save} disabled={!p.name.trim()}>{project ? 'Save' : 'Create project'}</button>
      </>}>
      <label className="field">Name<input autoFocus className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="e.g. Patient onboarding" /></label>
      <label className="field">Description<textarea className="textarea" value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} placeholder="What is this project about?" /></label>
      <div className="field">Colour<Swatches value={p.color} onChange={(color) => setP({ ...p, color })} /></div>
    </Modal>
  );
}

