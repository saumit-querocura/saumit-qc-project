import { createPortal } from 'react-dom';
import { VoiceButton, addSpoken } from './Voice.jsx';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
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
  const [plainTitle, setPlainTitle] = useState(false);
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState(null);
  const userOptions = useUserOptions();
  const [status, setStatus] = useState(preset.status || 'todo');
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [prio, setPrio] = useState(preset.priority || null);
  const [when, setWhen] = useState({ start_date: preset.start_date || null, start_time: null, due_date: preset.due_date || null, due_time: null });
  const [remind, setRemind] = useState([]);
  const parsed = useMemo(() => parseQuickAdd(text, { users: userList, labels: labelList, projects: projectList }), [text, userList, labelList, projectList]);
  const suggestion = useMemo(() => interpretSchedule(parsed.title, { referenceDate: teamReferenceDate(team.timezone), timeZone: team.timezone, diagnostics: true }), [parsed.title, team.timezone]);
  const natural = plainTitle ? { kind: 'task', title: parsed.title, date: null, time: null, end: null } : suggestion;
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
  const submit = async (keepOpen) => {
    if (natural.kind === 'event') { onEvent?.(text); return; }
    if ((!data.title.trim() && !tpl) || busy || !reminderValid || !timeValid) return;
    setBusy(true);
    try {
      const t = tpl
        ? await createFromTemplate(tpl.id, { title: data.title.trim() || undefined, assignee_ids: data.assignee_ids, project_id: data.project_id ?? undefined, due_date: data.due_date || undefined })
        : await createTask(data);
      if (natural.kind === 'reminder') {
        try { await api('/reminders', { method: 'POST', body: { task_id: t.id, remind_at: reminderInstant.toISOString() } }); }
        catch (error) { toast(`Task created, but its alarm could not be set: ${error.message}`, 'error'); onClose(); return; }
      }
      if (keepOpen) { setText(''); setPlainTitle(false); setDesc(''); setNote(''); setPicked(null); setPrio(preset.priority || null); setWhen({ start_date: null, start_time: null, due_date: preset.due_date || null, due_time: null, touched: false }); } else { onClose(); if (!keepOpen && more) setOpenTaskId(t.id); }
    } catch { /* toast shown */ } finally { setBusy(false); }
  };
  const due = data.due_date && dueInfo({ ...data, status: 'todo' });
  return (
    <Modal title="New task" onClose={onClose} wide
      footer={<>
        <span className="hint" style={{ marginRight: 'auto', alignSelf: 'center' }}>Enter to create · Shift+Enter to create another</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={(!data.title.trim() && !tpl && natural.kind !== 'event') || busy || !reminderValid || !timeValid} onClick={() => submit(false)}>{natural.kind === 'event' ? 'Continue as event' : tpl ? `Create from “${tpl.name}”` : natural.kind === 'reminder' ? 'Create reminder' : 'Create task'}</button>
      </>}>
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
      <input autoFocus className="input" aria-label="Task title" style={{ fontSize: 16, padding: '12px 14px' }} placeholder={tpl ? `Title (leave empty for “${tpl.data.title || tpl.name}”)  e.g. Onboard Ana @maria ^fri` : 'Try “Send deck by tmrw 6pm” or “रिपोर्ट कल शाम ६ बजे तक”'}
        value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); submit(e.shiftKey); } }} />
        <VoiceButton label="Say the task" onText={(t) => setText((x) => addSpoken(x, t))} />
      </div>
      {(suggestion.date || suggestion.kind !== 'task' || suggestion.issue) && <div className="smart-schedule-preview">
        <div role="status">
          {plainTitle ? <span>Automatic dates are off. You can still set dates below.</span> : <>
            <strong>{natural.kind === 'event' ? 'Event timing' : natural.kind === 'reminder' ? 'Reminder timing' : 'Task schedule'}</strong>
            {natural.kind === 'event' && natural.date && natural.time ? <span>{natural.date} {natural.time}{natural.end ? ` → ${natural.end.replace('T', ' ')}` : ''}</span> :
              timing.start_date || timing.due_date ? <span>{timing.start_date && `From ${timing.start_date}${timing.start_time ? ` ${timing.start_time}` : ''} · `}{timing.due_date && `Due ${timing.due_date}${timing.due_time ? ` ${timing.due_time}` : ''}`}</span> :
              <span>{natural.issue ? 'The time isn’t clear yet. Add AM/PM, a full range, or set it below.' : 'No time detected yet.'}</span>}
            {(natural.date || timing.due_date) && <small>{team.timezone || 'UTC'}</small>}
          </>}
        </div>
        <button type="button" className="btn ghost sm" onClick={() => setPlainTitle(v => !v)}>{plainTitle ? 'Use smart dates' : 'Keep as task title'}</button>
      </div>}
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
    </Modal>
  );
}

/** Ctrl+K command palette: jump to any task, view or action. */
export function CommandPalette({ onClose, onQuickAdd, toggleTheme }) {
  const { taskList, setOpenTaskId, setRoute, projectList, userList, users } = useStore();
  const [q, setQ] = useState('');
  const [hl, setHl] = useState(0);
  // Messages, documents and task descriptions are searched on the server as you type
  const [remote, setRemote] = useState(null);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setRemote(null); return undefined; }
    const t = setTimeout(() => api(`/search?q=${encodeURIComponent(s)}`).then(setRemote).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q]);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const nav = [
      { group: 'Actions', label: 'Create new task', icon: 'plus', run: () => onQuickAdd({}) },
      { group: 'Actions', label: 'Toggle light / dark theme', icon: 'moon', run: toggleTheme },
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
    const tasks = taskList
      .filter((t) => !s || t.title.toLowerCase().includes(s) || `#${t.id}` === s || String(t.id) === s)
      .sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.updated_at.localeCompare(a.updated_at))
      .slice(0, s ? 30 : 8)
      .map((t) => ({ group: 'Tasks', label: t.title, task: t, run: () => setOpenTaskId(t.id) }));
    const seen = new Set(tasks.map((t) => t.task.id));
    const more = (remote?.tasks || []).filter((t) => !seen.has(t.id)).map((t) => ({ group: 'Tasks', label: t.title, task: t, hint: 'matched in the description', run: () => setOpenTaskId(t.id) }));
    const msgs = (remote?.messages || []).map((m) => ({ group: 'Messages', icon: 'chat', label: `${users[m.user_id]?.name?.split(' ')[0] || 'Someone'}: ${m.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1')}`, run: () => setRoute({ view: 'messages', id: m.conversation_id }) }));
    const files = (remote?.files || []).map((f) => ({ group: 'Files', icon: 'paperclip', label: f.name, hint: f.task_title ? `on “${f.task_title}”` : 'in a chat', run: () => (f.task_id ? setOpenTaskId(f.task_id) : setRoute({ view: 'messages', id: f.conversation_id })) }));
    const pages = (remote?.pages || []).map((p) => ({ group: 'Notebook pages', icon: 'book', label: `${p.icon || '📄'} ${p.title || 'Untitled'}`, hint: `${p.nb_icon} ${p.nb_title}`, run: () => setRoute({ view: 'notebooks', id: p.notebook_id, page: p.id }) }));
    return s ? [...tasks, ...more, ...pages, ...msgs, ...files, ...nav] : [...nav.slice(0, 8), ...tasks];
  }, [q, taskList, projectList, userList, onQuickAdd, setRoute, setOpenTaskId, toggleTheme, remote, users]);

  useEffect(() => setHl(0), [q]);
  const go = (i) => { onClose(); i.run(); };
  let lastGroup = null;
  return (
    createPortal(
    <div className="modal-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="modal palette" role="dialog" aria-label="Command palette">
        <input autoFocus className="input" placeholder="Search tasks, notes, messages, files, people or actions…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
            if (e.key === 'Enter' && items[hl]) go(items[hl]);
          }} />
        <div className="opts">
          {items.map((i, idx) => {
            const header = i.group !== lastGroup ? <div className="group">{i.group}</div> : null;
            lastGroup = i.group;
            return (
              <div key={idx}>
                {header}
                <button className={`opt ${idx === hl ? 'hl' : ''}`} onMouseEnter={() => setHl(idx)} onClick={() => go(i)}
                  ref={(el) => idx === hl && el?.scrollIntoView({ block: 'nearest' })}>
                  {i.icon && <Icon name={i.icon} size={15} />}
                  {i.dot && <i className="dot" style={{ background: i.dot }} />}
                  {i.user && <Avatar user={i.user} size={20} />}
                  {i.task && <i className="dot" style={{ background: STATUS[i.task.status].color, borderRadius: '50%' }} />}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.label}</span>
                  {i.task && <>
                    <PriorityBadge priority={i.task.priority} showLabel={false} />
                    <span className="hint">#{i.task.id}{i.task.assignee_ids[0] ? ` · ${users[i.task.assignee_ids[0]]?.name.split(' ')[0]}` : ''}</span>
                  </>}
                  {i.hint && <span className="hint" style={{ flex: 'none' }}>{i.hint}</span>}
                </button>
              </div>
            );
          })}
          {!items.length && <div className="empty">Nothing found for “{q}”</div>}
        </div>
      </div>
    </div>,
    document.body,
    )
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
    <Modal title={project ? 'Edit project' : 'New project'} onClose={onClose}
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
          if (choice) deleteProject(project.id, choice === 'all').then(() => { onClose(); setRoute({ view: 'all' }); }).catch(() => {});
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

