import './task-attachments.css';
import { createPortal } from 'react-dom';
import { VoiceButton, addSpoken } from './Voice.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, getTeamId, getToken, newKey, uploadFile } from '../api.js';
import { parseQuickAdd, PRIORITY, STATUS, STATUSES, dueInfo } from '../lib.js';
import { Avatar, Icon, LabelChip, Modal, Picker, PriorityBadge, StatusPill, Swatches, useUserOptions, priorityOptions } from './ui.jsx';
import { confirmDelete } from './ConfirmDelete.jsx';
import { DueReminders, ScheduleEditor } from './Schedule.jsx';
import { interpretSchedule, resolveTaskSchedule, teamReferenceDate, toTeamInstant } from '../smart-schedule.js';

/** New-task dialog with smart syntax: @person #label !priority ^due +project ~estimate */
export function QuickAdd({ preset = {}, onClose, onEvent }) {
  const { userList, labelList, projectList, users, projects, createTask, setOpenTaskId, me, team, templateList, useTemplate: createFromTemplate, toast } = useStore();
  const [tpl, setTpl] = useState(null);
  const [text, setText] = useState('');
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState(null);
  const userOptions = useUserOptions();
  const [status, setStatus] = useState(preset.status || 'todo');
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [createdTask, setCreatedTask] = useState(null);
  const [formError, setFormError] = useState('');
  const fileInput = useRef(null);
  const submitting = useRef(false);
  const draft = useRef(null);
  const [more, setMore] = useState(false);
  const [prio, setPrio] = useState(preset.priority || null);
  const [when, setWhen] = useState({ start_date: preset.start_date || null, start_time: null, due_date: preset.due_date || null, due_time: null });
  const [remind, setRemind] = useState([]);
  const parsed = useMemo(() => parseQuickAdd(text, { users: userList, labels: labelList, projects: projectList }), [text, userList, labelList, projectList]);
  const natural = useMemo(() => interpretSchedule(parsed.title, { referenceDate: teamReferenceDate(team.timezone) }), [parsed.title, team.timezone]);
  const timing = resolveTaskSchedule({ natural, shortcutDueDate: parsed.due_date, when });
  const reminderDate = timing.due_date;
  const reminderTime = timing.due_time;
  const reminderInstant = reminderDate && reminderTime ? toTeamInstant(reminderDate, reminderTime, team.timezone) : null;
  const startInstant = timing.start_date && timing.start_time ? toTeamInstant(timing.start_date, timing.start_time, team.timezone) : null;
  const timeValid = (!reminderDate || !reminderTime || Boolean(reminderInstant)) && (!timing.start_date || !timing.start_time || Boolean(startInstant));
  const reminderValid = natural.kind !== 'reminder' || (reminderInstant && reminderInstant.getTime() > Date.now());
  const data = {
    ...parsed,
    title: natural.title,
    project_id: parsed.project_id ?? preset.project_id ?? null,
    ...timing,
    due_reminders: timing.due_date ? remind : [], // only with a deadline
    assignee_ids: [...new Set([...(picked ?? preset.assignee_ids ?? (natural.kind === 'reminder' ? [me.id] : [])), ...parsed.assignee_ids])],
    priority: prio || parsed.priority || 'medium',
    status,
    description: desc,
    assign_note: note.trim() || undefined,
  };
  const othersAssigned = data.assignee_ids.filter((u) => u !== me.id);
  const addFiles = (files) => {
    setFormError(files.some((file) => !file.size) ? 'Empty files weren’t added.' : '');
    const selected = files.filter((file) => file.size).map((file) => ({ file, key: newKey() }));
    setAttachments((current) => [...current, ...selected]);
  };
  const finish = (t, keepOpen) => {
    if (keepOpen) {
      draft.current = null;
      setCreatedTask(null);
      setAttachments([]);
      setFormError('');
      setText(''); setDesc(''); setNote(''); setPicked(null); setPrio(preset.priority || null);
      setWhen({ start_date: null, start_time: null, due_date: preset.due_date || null, due_time: null, touched: false });
    } else {
      onClose();
      if (more || createdTask) setOpenTaskId(t.id);
    }
  };
  const submit = async (keepOpen) => {
    if (submitting.current) return;
    if (!createdTask && natural.kind === 'event') {
      if (!attachments.length) onEvent?.(text);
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
          ? await createFromTemplate(tpl.id, { title: data.title.trim() || undefined, assignee_ids: data.assignee_ids, project_id: data.project_id ?? undefined, due_date: data.due_date || undefined, client_key: key }, teamId)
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
      <section className="qa-docs" aria-label="Task documents" aria-busy={busy}>
        <div className="qa-docs-header">
          <div><strong>Documents</strong><div className="hint">{natural.kind === 'event' && !createdTask && attachments.length ? 'Remove the documents before continuing as an event.' : 'Add files to this task.'}</div></div>
          <button className="btn sm" type="button" disabled={busy || (!createdTask && natural.kind === 'event')} onClick={() => fileInput.current?.click()}>
            <Icon name="paperclip" size={15} /> Attach files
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
    <Modal title={createdTask ? 'Task created' : 'New task'} onClose={() => { if (!submitting.current) onClose(); }} wide
      footer={createdTask ? <>
        <button className="btn" disabled={busy} onClick={() => { onClose(); setOpenTaskId(createdTask.id); }}>Open task</button>
        <button className="btn primary" disabled={busy || !attachments.some((item) => !item.saved)} onClick={() => submit(false)}>{busy ? 'Uploading…' : 'Retry files'}</button>
      </> : <>
        <span className="hint" style={{ marginRight: 'auto', alignSelf: 'center' }}>Enter to create · Shift+Enter to create another</span>
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={(!data.title.trim() && !tpl && natural.kind !== 'event') || busy || !reminderValid || !timeValid || (natural.kind === 'event' && attachments.length > 0)} onClick={() => submit(false)}>{busy ? 'Creating…' : natural.kind === 'event' ? 'Continue as event' : tpl ? `Create from “${tpl.name}”` : natural.kind === 'reminder' ? 'Create reminder' : 'Create task'}</button>
      </>}>
      {formError && <p className="qa-docs-error" role="alert">{formError}</p>}
      {createdTask ? <><strong>{createdTask.title}</strong>{documents}</> : <fieldset className="qa-form" disabled={busy}>
      {templateList.length > 0 && (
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
      <input autoFocus className="input" aria-label="Task title" style={{ fontSize: 16, padding: '12px 14px' }} placeholder={tpl ? `Title (leave empty for “${tpl.data.title || tpl.name}”)  e.g. Onboard Ana @maria ^fri` : 'Try “Finish report tomorrow at 6pm” or “Remind me to call Ana at 7pm”'}
        value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(e.shiftKey); } }} />
        <VoiceButton label="Say the task" onText={(t) => setText((x) => addSpoken(x, t))} />
      </div>
      <div className="qa-preview">
        {(natural.kind !== 'task' || natural.title !== parsed.title) && <span className="chip"><Icon name={natural.kind === 'event' ? 'calendar' : natural.kind === 'reminder' ? 'clock' : 'check'} size={11} /> {natural.kind === 'event' ? 'Event' : natural.kind === 'reminder' ? 'Reminder' : 'Task'}{natural.title && natural.title !== parsed.title ? `: “${natural.title}”` : ''}</span>}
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
      </div>
      {documents}
      <div className="syntax adv">
        <span><code>@name</code> assign</span><span><code>#label</code></span><span><code>!high</code> / <code>!urgent</code></span>
        <span><code>^today</code> <code>^fri</code> <code>^3d</code> <code>^2026-12-24</code></span><span><code>+project</code></span><span><code>~2h</code> estimate</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select className="select sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <Picker multi options={userOptions} value={data.assignee_ids} onChange={(v) => setPicked(v.filter((u) => !parsed.assignee_ids.includes(u)))} placeholder="Assign to…"
          renderButton={() => <button className="btn sm tinted"><Icon name="user" size={13} /> {data.assignee_ids.length ? `Assigned (${data.assignee_ids.length})` : 'Assign to…'}</button>} />
        {!data.assignee_ids.includes(me.id) && <button className="btn sm" onClick={() => setPicked([...(picked ?? preset.assignee_ids ?? []), me.id])}>Assign to me</button>}
        <button className="btn ghost sm" onClick={() => setMore(!more)}>{more ? 'Hide description' : 'Add description'}</button>
      </div>
      <div className="urgency-row">
        <span>Urgency</span>
        <Picker options={priorityOptions} value={data.priority} onChange={(v) => setPrio(v)}
          renderButton={() => <button className="btn sm tinted" title="How urgent is this?"><PriorityBadge priority={data.priority} /> <Icon name="chevron" size={11} style={{ transform: 'rotate(90deg)' }} /></button>} />
        <span className="hint" style={{ fontWeight: 400 }}>{{ urgent: 'Drop everything: it needs doing now', high: 'Important, soon', medium: 'Normal priority', low: 'Whenever there is time' }[data.priority]}</span>
      </div>
      {natural.kind !== 'event' && <ScheduleEditor key={when.touched ? 'w' : `p-${data.start_date || ''}-${data.start_time || ''}-${data.due_date || ''}-${data.due_time || ''}`} value={{ ...when, start_date: data.start_date, start_time: data.start_time, due_date: data.due_date, due_time: data.due_time }} onChange={(v) => setWhen({ ...v, touched: true })} />}
      <DueReminders value={remind} dueDate={data.due_date} dueTime={data.due_time} onChange={setRemind} />
      {more && <textarea className="textarea" placeholder="Details…" value={desc} onChange={(e) => setDesc(e.target.value)} />}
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
  const { taskList, setOpenTaskId, set