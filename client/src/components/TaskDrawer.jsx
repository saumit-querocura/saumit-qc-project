import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { dueInfo, fmtMinutes, renderMentions, STATUS, PRIORITY, timeAgo } from '../lib.js';
import { Avatar, Check, Icon, LabelChip, Picker, PriorityBadge, StatusPill, priorityOptions, statusOptions, MoreMenu, useUserOptions } from './ui.jsx';
import { NudgeButton, PendingBanner } from './assign.jsx';
import { RemindButton, SaveTemplateModal } from './organize.jsx';
import { todayStr } from '../lib.js';
import { confirmDelete } from './ConfirmDelete.jsx';
import { DeadlineModal, Documents, DeadlineHistory, ProgressBlock, TransferModal } from './TaskExtras.jsx';
import { ScheduleEditor } from './Schedule.jsx';

const FIELD_LABEL = { title: 'title', status: 'status', priority: 'priority', due_date: 'due date', project_id: 'project', estimate_hours: 'estimate', recurrence: 'repeat', description: 'description' };

export default function TaskDrawer({ id, onClose }) {
  const store = useStore();
  const { tasks, users, labels, projects, labelList, projectList, me, updateTask, deleteTask, createTask, createLabel, setOpenTaskId, setFocusTaskId, addToMyDay, subscribe, timer, startTimer, stopTimer, canManage, toast } = store;
  const task = tasks[id];
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('comments');
  const [show, setShow] = useState({});
  const [savingTpl, setSavingTpl] = useState(false);
  const [deadline, setDeadline] = useState(null);
  const [transfer, setTransfer] = useState(false);
  const [showWhen, setShowWhen] = useState(false);
  const userOptions = useUserOptions();

  const load = useCallback(() => api(`/tasks/${id}`).then(setDetail).catch((e) => { toast(e.message, 'error'); onClose(); }), [id, onClose, toast]);
  useEffect(() => { setDetail(null); load(); }, [id, load]);
  // Refresh details when anything about this task changes on the server
  useEffect(() => subscribe((m) => {
    const p = m.payload || {};
    if ((m.type === 'task:updated' && (p.id === id || p.parent_id === id)) || (m.type === 'task:created' && p.parent_id === id) || ((m.type === 'comment:created' || m.type === 'comment:deleted') && p.task_id === id) || (m.type === 'activity' && p.task_id === id)) load();
    if (m.type === 'task:deleted' && p.id === id) onClose();
  }), [subscribe, id, load, onClose]);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('.popover')) onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  if (!task) return null;
  const t = { ...detail, ...task };
  const set = (changes) => updateTask(id, changes).catch(() => {});
  const running = timer?.task_id === id;
  const canDelete = t.creator_id === me.id || canManage;
  // Changing an existing deadline asks why, so whoever handed the task out knows
  const changeWhen = (v) => {
    const patch = {};
    for (const k of ['start_date', 'start_time', 'due_date', 'due_time']) if ((v[k] || null) !== (t[k] || null)) patch[k] = v[k] || null;
    if (!Object.keys(patch).length) return;
    if (patch.due_date && t.due_date && patch.due_date !== t.due_date) { setDeadline({ from: t.due_date, to: patch.due_date, patch }); return; }
    set(patch);
  };
  const delegatedByOther = (t.creator_id && t.creator_id !== me.id) || t.assignments?.some((a) => a.user_id === me.id && a.assigned_by && a.assigned_by !== me.id);
  const canTransfer = t.assignee_ids.length > 0 && (t.assignee_ids.includes(me.id) || t.creator_id === me.id || canManage || t.assignments?.some((a) => a.assigned_by === me.id));

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Task ${t.title}`}>
        <div className="drawer-h">
          <div className="crumbs">
            {projects[t.project_id] && <><i className="dot" style={{ background: projects[t.project_id].color }} />{projects[t.project_id].name}<Icon name="chevron" size={12} /></>}
            {detail?.parent && <><button className="btn ghost sm" onClick={() => setOpenTaskId(detail.parent.id)}>{detail.parent.title}</button><Icon name="chevron" size={12} /></>}
            <span>#{t.id}</span>
          </div>
          {t.status !== 'done' && <button className="btn sm focus-btn" onClick={() => setFocusTaskId(id)} title="Work on this in focus mode (F)"><Icon name="bolt" size={13} /> Focus</button>}
          <button className={`icon-btn ${running ? 'live' : ''}`} onClick={() => (running ? stopTimer() : startTimer(id))} title={running ? 'Stop timer' : 'Start timer'}>
            <Icon name={running ? 'stop' : 'clock'} size={16} />
          </button>
          {t.status !== 'done' && <button className="btn ghost sm" title="Add to My Day" onClick={() => addToMyDay(id, todayStr()).catch(() => {})}><Icon name="sun" size={14} /> My Day</button>}
          <RemindButton task={t} />
          <NudgeButton task={t} className="btn ghost sm" />
          <MoreMenu items={[
            ...(canTransfer ? [{ label: 'Transfer to someone else…', icon: 'transfer', run: () => setTransfer(true) }] : []),
            { label: 'Save as template', icon: 'copy', run: () => setSavingTpl(true) },
            { label: 'Copy task number', icon: 'link', run: () => { navigator.clipboard?.writeText(`#${t.id} ${t.title}`); toast('Copied'); } },
            ...(canDelete ? [{ label: 'Delete task', icon: 'trash', danger: true, run: async () => {
              const n = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : null);
              const removes = [
                n(detail?.subtasks?.length, 'subtask', 'subtasks'),
                n(detail?.checklist?.length, 'checklist item', 'checklist items'),
                n(detail?.comments?.length, 'comment', 'comments'),
                n(detail?.time_entries?.length, 'time entry', 'time entries'),
                'its history, reminders and notifications',
              ].filter(Boolean);
              if (await confirmDelete({ title: 'Delete this task permanently?', what: `#${t.id} ${t.title}`, removes })) deleteTask(id).then(onClose).catch(() => {});
            } }] : []),
          ]} />
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}><Icon name="close" /></button>
        </div>

        <div className="drawer-b">
          <div className="drawer-main">
            <div className="title-row">
              <Check round size={26} on={t.status === 'done'} title={t.status === 'done' ? 'Reopen' : 'Mark complete'} onClick={() => set({ status: t.status === 'done' ? 'todo' : 'done' })} />
              <TitleEditor value={t.title} onSave={(title) => title !== t.title && set({ title })} />
            </div>

            <div className="prop-strip">
              <Picker options={statusOptions} value={t.status} onChange={(status) => set({ status })} renderButton={() => <button className="strip-btn"><StatusPill status={t.status} /></button>} />
              <Picker multi options={userOptions} value={t.assignee_ids} onChange={(assignee_ids) => set({ assignee_ids })} placeholder="Assign to…"
                renderButton={() => (
                  <button className="strip-btn" title="Assignees">
                    {t.assignee_ids.length ? t.assignee_ids.map((u) => {
                      const st = t.assignments?.find((a) => a.user_id === u)?.state;
                      return (
                        <span key={u} className="assignee-chip" title={st === 'pending' ? `${users[u]?.name}: waiting to accept` : users[u]?.name}>
                          <Avatar user={users[u]} size={22} showPresence /><span>{users[u]?.name.split(' ')[0]}</span>
                          {st === 'pending' && <i className="waiting-dot" aria-label="waiting to accept" />}
                        </span>
                      );
                    }) : <span className="ph"><Icon name="user" size={13} /> Assign</span>}
                  </button>
                )} />
              <Picker options={priorityOptions} value={t.priority} onChange={(priority) => set({ priority })} renderButton={() => <button className="strip-btn"><PriorityBadge priority={t.priority} /></button>} />
              <button className={`strip-btn date ${dueInfo(t)?.overdue ? 'overdue' : ''} ${showWhen ? 'on' : ''}`} title="When: due by a date, or from → to" onClick={() => setShowWhen(!showWhen)}>
                <Icon name="calendar" size={13} />
                <span>{t.due_date ? `${t.start_date ? '' : 'Due '}${dueInfo(t).text}` : 'Set a date'}</span>
              </button>
              <label className="strip-btn pick" title="Project">
                <i className="dot" style={{ background: projects[t.project_id]?.color || 'var(--line-strong)' }} />
                <span>{projects[t.project_id]?.name || 'No project'}</span>
                <select value={t.project_id || ''} onChange={(e) => set({ project_id: e.target.value ? Number(e.target.value) : null })} aria-label="Project">
                  <option value="">No project</option>
                  {projectList.filter((p) => !p.archived || p.id === t.project_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              {!t.assignee_ids.includes(me.id) && <button className="btn ghost sm" onClick={() => set({ assignee_ids: [...t.assignee_ids, me.id] })}>Assign to me</button>}
              {canTransfer && <button className="btn ghost sm" onClick={() => setTransfer(true)} title="Hand this task to someone else"><Icon name="transfer" size={13} /> Transfer</button>}
            </div>
            {showWhen && <ScheduleEditor compact value={{ start_date: t.start_date, start_time: t.start_time, due_date: t.due_date, due_time: t.due_time }} onChange={changeWhen} />}
            <ProgressBlock task={t} onSet={(progress) => set({ progress })} />
            <DeadlineHistory detail={detail} users={users} />

            <PendingBanner task={t} />
            {t.is_blocked && (
              <div className="blocked-note"><Icon name="lock" size={13} /> Blocked by {t.blocked_by.filter((b) => !b.done).map((b) => `#${b.id}`).join(', ')}. It can be completed once those are done.</div>
            )}
            <CatchUp id={id} version={detail} />
            <Description value={t.description || ''} onSave={(description) => set({ description })} />

            {(t.subtask_total > 0 || show.sub) && (
              <div className="section">
                <div className="section-h"><Icon name="sub" size={15} /><h4>Subtasks</h4><span className="n">{t.subtask_done}/{t.subtask_total}</span></div>
                {(detail?.subtasks || []).map((s) => (
                  <div key={s.id} className={`sub-row ${s.status === 'done' ? 'done' : ''}`} onClick={() => setOpenTaskId(s.id)}>
                    <Check round on={s.status === 'done'} onClick={() => updateTask(s.id, { status: s.status === 'done' ? 'todo' : 'done' }).catch(() => {})} />
                    <span className="txt">{s.title}</span>
                    <PriorityBadge priority={s.priority} showLabel={false} />
                    {s.assignee_ids.map((u) => <Avatar key={u} user={users[u]} size={20} />)}
                  </div>
                ))}
                <InlineAdd autoFocus={show.sub && !t.subtask_total} placeholder="Add a subtask and press Enter" onAdd={(title) => createTask({ title, parent_id: id, project_id: t.project_id, assignee_ids: t.assignee_ids }).then(load)} />
              </div>
            )}

            {(t.checklist_total > 0 || show.check) && (
              <div className="section">
                <div className="section-h"><Icon name="checklist" size={15} /><h4>Checklist</h4><span className="n">{t.checklist_done}/{t.checklist_total}</span></div>
                {t.checklist_total > 0 && <div className="progress" style={{ marginBottom: 8 }}><i style={{ width: `${(t.checklist_done / t.checklist_total) * 100}%` }} /></div>}
                {(detail?.checklist || []).map((c) => (
                  <div key={c.id} className={`check-row ${c.done ? 'done' : ''}`}>
                    <Check on={c.done} onClick={() => api(`/tasks/${id}/checklist/${c.id}`, { method: 'PATCH', body: { done: !c.done } }).then(load)} />
                    <span className="txt">{c.text}</span>
                    <button className="icon-btn" title="Remove" onClick={() => api(`/tasks/${id}/checklist/${c.id}`, { method: 'DELETE' }).then(load)}><Icon name="close" size={13} /></button>
                  </div>
                ))}
                <InlineAdd autoFocus={show.check && !t.checklist_total} placeholder="Add a checklist item" onAdd={(text) => api(`/tasks/${id}/checklist`, { method: 'POST', body: { text } }).then(load)} />
              </div>
            )}

            {(t.blocked_by.length > 0 || (detail?.blocking || []).length > 0 || show.dep) && <Dependencies task={t} detail={detail} reload={load} />}
            <Documents task={t} detail={detail} reload={load} />

            {(!t.subtask_total && !show.sub) || (!t.checklist_total && !show.check) || (!t.blocked_by.length && !(detail?.blocking || []).length && !show.dep) ? (
              <div className="add-sections">
                {!t.subtask_total && !show.sub && <button className="add-chip" onClick={() => setShow({ ...show, sub: true })}><Icon name="plus" size={12} /> Subtasks</button>}
                {!t.checklist_total && !show.check && <button className="add-chip" onClick={() => setShow({ ...show, check: true })}><Icon name="plus" size={12} /> Checklist</button>}
                {!t.blocked_by.length && !(detail?.blocking || []).length && !show.dep && <button className="add-chip" onClick={() => setShow({ ...show, dep: true })}><Icon name="plus" size={12} /> Blocked by…</button>}
              </div>
            ) : null}

            <div className="section">
              <div className="tabs">
                <button className={tab === 'comments' ? 'on' : ''} onClick={() => setTab('comments')}>Comments {detail?.comments.length ? `· ${detail.comments.length}` : ''}</button>
                <button className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>Activity</button>
                <button className={tab === 'time' ? 'on' : ''} onClick={() => setTab('time')}>Time {t.tracked_minutes ? `· ${fmtMinutes(t.tracked_minutes)}` : ''}</button>
              </div>
              {tab === 'comments' && <Comments id={id} detail={detail} reload={load} />}
              {tab === 'activity' && <Activity detail={detail} />}
              {tab === 'time' && <TimeLog id={id} detail={detail} task={t} reload={load} />}
            </div>
          </div>

          <div className="drawer-side">
            <h5 className="side-title">Details</h5>
            <div className="prow">
              <span>When</span>
              <button className="bare-input" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setShowWhen(true)}>{t.due_date ? (t.start_date ? dueInfo(t).text : `Due by ${dueInfo(t).text}`) : 'No date'}</button>
            </div>
            <div className="prow top">
              <span>Labels</span>
              <Picker multi options={labelList.map((l) => ({ value: l.id, label: l.name, icon: <i className="dot" style={{ background: l.color }} /> }))}
                value={t.label_ids} onChange={(label_ids) => set({ label_ids })} placeholder="Find or create label" align="right"
                onCreate={(name) => createLabel(name).then((l) => set({ label_ids: [...t.label_ids, l.id] }))} createLabel="Create label"
                renderButton={() => <button className="picker-btn">{t.label_ids.length ? t.label_ids.map((l) => <LabelChip key={l} label={labels[l]} />) : <span className="ph">Add</span>}</button>} />
            </div>
            <div className="prow">
              <span>Estimate</span>
              <span className="est">
                <input type="number" min="0" step="0.5" className="bare-input" placeholder="–" defaultValue={t.estimate_hours ?? ''} key={`est-${t.estimate_hours}`}
                  onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== t.estimate_hours) set({ estimate_hours: v }); }} /> h
              </span>
            </div>
            {t.estimate_hours > 0 && (
              <div className="est-bar" title={`${fmtMinutes(t.tracked_minutes)} tracked of ${t.estimate_hours}h`}>
                <div className="progress"><i style={{ width: `${Math.min(100, (t.tracked_minutes / 60 / t.estimate_hours) * 100)}%`, background: t.tracked_minutes / 60 > t.estimate_hours ? 'var(--coral)' : undefined }} /></div>
                <span>{fmtMinutes(t.tracked_minutes)} of {t.estimate_hours}h</span>
              </div>
            )}
            <div className="prow">
              <span>Repeat</span>
              <select className="bare-input" value={t.recurrence || ''} onChange={(e) => set({ recurrence: e.target.value || null })}>
                <option value="">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
              </select>
            </div>
            {t.recurrence && <span className="hint">The next copy is created when this one is completed.</span>}
            <div className="side-meta">
              <span><Avatar user={users[t.creator_id]} size={18} /> Created by {users[t.creator_id]?.name.split(' ')[0] || 'someone'} · {timeAgo(t.created_at)}</span>
              <span>Updated {timeAgo(t.updated_at)}</span>
            </div>
          </div>
        </div>
      </aside>
      {deadline && <DeadlineModal task={t} change={deadline} needReason={!!delegatedByOther && deadline.to > deadline.from} onClose={() => setDeadline(null)} onSave={(reason) => { updateTask(id, { ...(deadline.patch || {}), due_date: deadline.to, due_reason: reason }).then(() => setDeadline(null)).catch(() => {}); }} />}
      {transfer && <TransferModal task={t} onClose={() => setTransfer(false)} />}
      {savingTpl && <SaveTemplateModal task={t} onClose={() => setSavingTpl(false)} />}
    </>
  );
}

/** Rule-based catch-up summary generated by the team server (no outside services). */
function CatchUp({ id, version }) {
  const { users } = useStore();
  const [s, setS] = useState(null);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('qc.catchup') !== '0'; } catch { return true; } });
  useEffect(() => { api(`/tasks/${id}/summary`).then(setS).catch(() => {}); }, [id, version]);
  const toggle = () => { setOpen(!open); try { localStorage.setItem('qc.catchup', open ? '0' : '1'); } catch { /* ignore */ } };
  if (!s) return null;
  return (
    <div className="catchup">
      <button className="catchup-h" onClick={toggle} aria-expanded={open}>
        <Icon name="activity" size={14} /> Catch-up summary
        {s.next && !open && <span className="catchup-next-inline">{s.next}</span>}
        <Icon name={open ? 'down' : 'chevron'} size={13} style={{ marginLeft: 'auto' }} />
      </button>
      {open && (
        <div className="catchup-b">
          <ul>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          {s.open_questions.length > 0 && (
            <div className="catchup-q">
              {s.open_questions.slice(-2).map((q) => <div key={q.id}><b>{users[q.user_id]?.name.split(' ')[0]} asked:</b> “{q.text}”</div>)}
            </div>
          )}
          {s.last_comment && !s.open_questions.some((q) => q.created_at === s.last_comment.created_at) && (
            <div className="catchup-last"><b>Latest comment · {users[s.last_comment.user_id]?.name.split(' ')[0]} · {timeAgo(s.last_comment.created_at)}:</b> {s.last_comment.text}</div>
          )}
          {s.next && <div className="catchup-next"><Icon name="bolt" size={13} /> Suggested next step: {s.next}</div>}
        </div>
      )}
    </div>
  );
}

function TitleEditor({ value, onSave }) {
  const [v, setV] = useState(value);
  const ref = useRef(null);
  useEffect(() => setV(value), [value]);
  useEffect(() => { if (ref.current) { ref.current.style.height = 'auto'; ref.current.style.height = ref.current.scrollHeight + 'px'; } }, [v]);
  return (
    <textarea ref={ref} rows={1} className="title-edit" value={v} onChange={(e) => setV(e.target.value)}
      onBlur={() => (v.trim() ? onSave(v.trim()) : setV(value))}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} aria-label="Task title" />
  );
}

function Description({ value, onSave }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  if (editing) {
    return (
      <div>
        <textarea autoFocus className="textarea" rows={6} value={v} onChange={(e) => setV(e.target.value)} placeholder="Add details, links, acceptance criteria…"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { onSave(v); setEditing(false); } }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn primary sm" onClick={() => { onSave(v); setEditing(false); }}>Save</button>
          <button className="btn sm" onClick={() => setEditing(false)}>Cancel</button>
          <span className="hint" style={{ alignSelf: 'center' }}>Ctrl+Enter to save</span>
        </div>
      </div>
    );
  }
  return <div className={`desc-view ${value ? '' : 'placeholder'}`} onClick={() => setEditing(true)}>{value || 'Add a description…'}</div>;
}

function InlineAdd({ placeholder, onAdd, autoFocus }) {
  const [v, setV] = useState('');
  return (
    <input autoFocus={autoFocus} className="input sm" style={{ width: '100%', marginTop: 4 }} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) { onAdd(v.trim()); setV(''); } }} />
  );
}

function Dependencies({ task, detail, reload }) {
  const { taskList, setOpenTaskId, toast } = useStore();
  const options = useMemo(() => taskList.filter((x) => x.id !== task.id && !task.blocked_by.some((b) => b.id === x.id))
    .map((x) => ({ value: x.id, label: `#${x.id} ${x.title}`, icon: <i className="dot" style={{ background: STATUS[x.status].color, borderRadius: '50%' }} /> })), [taskList, task]);
  const add = (bid) => api(`/tasks/${task.id}/dependencies`, { method: 'POST', body: { blocked_by_id: bid } }).then(reload).catch((e) => toast(e.message, 'error'));
  const remove = (bid) => api(`/tasks/${task.id}/dependencies/${bid}`, { method: 'DELETE' }).then(reload);
  const blockedBy = detail?.blocked_by_tasks || [];
  const blocking = detail?.blocking || [];
  return (
    <div className="section">
      <div className="section-h">
        <Icon name="link" size={15} /><h4>Dependencies</h4><span className="spacer" />
        <Picker options={options} value={null} onChange={add} placeholder="Search tasks…" align="right" renderButton={() => <button className="btn ghost sm"><Icon name="plus" size={13} /> Blocked by…</button>} />
      </div>
      {!blockedBy.length && !blocking.length && <div className="hint">No dependencies. Add tasks that must be finished before this one.</div>}
      {blockedBy.map((b) => (
        <div key={b.id} className={`sub-row ${b.status === 'done' ? 'done' : ''}`} onClick={() => setOpenTaskId(b.id)}>
          <Icon name="lock" size={13} style={{ color: b.status === 'done' ? 'var(--teal)' : 'var(--coral)' }} />
          <span className="hint">Blocked by</span><span className="txt">#{b.id} {b.title}</span><StatusPill status={b.status} />
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); remove(b.id); }} title="Remove"><Icon name="close" size={13} /></button>
        </div>
      ))}
      {blocking.map((b) => (
        <div key={b.id} className="sub-row" onClick={() => setOpenTaskId(b.id)}>
          <Icon name="link" size={13} /><span className="hint">Blocking</span><span className="txt">#{b.id} {b.title}</span><StatusPill status={b.status} />
        </div>
      ))}
    </div>
  );
}

function Comments({ id, detail, reload }) {
  const { users, me, userList, isAdmin } = useStore();
  const [v, setV] = useState('');
  const [mention, setMention] = useState(null); // { q, start }
  const ref = useRef(null);
  const matches = mention ? userList.filter((u) => u.active && u.name.toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6) : [];
  const onChange = (e) => {
    const val = e.target.value;
    setV(val);
    const caret = e.target.selectionStart;
    const m = val.slice(0, caret).match(/(^|\s)@([\w.-]*)$/);
    setMention(m ? { q: m[2], start: caret - m[2].length - 1 } : null);
  };
  const pick = (u) => {
    const caret = ref.current.selectionStart;
    const next = v.slice(0, mention.start) + `@[${u.name}](${u.id}) ` + v.slice(caret);
    setV(next);
    setMention(null);
    setTimeout(() => ref.current?.focus(), 0);
  };
  const send = () => {
    if (!v.trim()) return;
    api(`/tasks/${id}/comments`, { method: 'POST', body: { body: v } }).then(() => { setV(''); reload(); });
  };
  return (
    <div>
      {!detail ? <div className="hint">Loading…</div> : detail.comments.map((c) => (
        <div key={c.id} className="comment">
          <Avatar user={users[c.user_id]} size={30} />
          <div className="bubble">
            <header>
              <b>{users[c.user_id]?.name || 'Former member'}</b><span>{timeAgo(c.created_at)}</span>
              {(c.user_id === me.id || isAdmin) && <button onClick={async () => { if (await confirmDelete({ title: 'Delete this comment?', what: c.body.length > 120 ? `${c.body.slice(0, 120)}…` : c.body })) api(`/tasks/${id}/comments/${c.id}`, { method: 'DELETE' }).then(reload); }}>Delete</button>}
            </header>
            <p>{renderMentions(c.body, users).map((p, i) => (typeof p === 'string' ? p : <span key={i} className="mention">@{p.mention}</span>))}</p>
          </div>
        </div>
      ))}
      <div className="comment">
        <Avatar user={me} size={30} />
        <div style={{ flex: 1, position: 'relative' }}>
          <textarea ref={ref} className="textarea" rows={3} placeholder="Write a comment… type @ to mention a teammate" value={v} onChange={onChange}
            onKeyDown={(e) => {
              if (mention && matches.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pick(matches[0]); return; }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
            }} />
          {mention && matches.length > 0 && (
            <div className="popover" style={{ top: 'auto', bottom: 'calc(100% + 4px)' }}>
              {matches.map((u) => <button key={u.id} className="opt" onClick={() => pick(u)}><Avatar user={u} size={20} />{u.name}</button>)}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <button className="btn primary sm" onClick={send} disabled={!v.trim()}>Comment</button>
            <span className="hint">Ctrl+Enter to send</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function describe(a, users, projects) {
  const d = a.data || {};
  const names = (ids) => (ids || []).map((i) => users[i]?.name || 'someone').join(', ');
  switch (a.type) {
    case 'created': return d.recurring_from ? `created this as the next repeat of #${d.recurring_from}` : 'created this task';
    case 'assigned': return `assigned ${names(d.user_ids)}`;
    case 'unassigned': return `unassigned ${names(d.user_ids)}`;
    case 'dependency_added': return `marked this as blocked by #${d.blocked_by_id}`;
    case 'dependency_removed': return `removed blocker #${d.blocked_by_id}`;
    case 'time_logged': return `logged ${fmtMinutes(d.minutes)}`;
    case 'accepted': return 'accepted the task';
    case 'declined': return `declined the task${d.reason ? `: “${d.reason}”` : ''}`;
    case 'nudged': return `nudged ${names(d.user_ids)}`;
    case 'deadline_changed': return `${!d.from ? 'set the deadline to' : !d.to ? 'removed the deadline' : d.later ? 'extended the deadline to' : 'moved the deadline to'} ${d.to || ''}${d.from && d.to ? ` (was ${d.from})` : ''}${d.reason ? `: “${d.reason}”` : ''}`;
    case 'transferred': return `transferred it from ${names([d.from])} to ${names([d.to])}${d.note ? `: “${d.note}”` : ''}`;
    case 'progress': return d.to == null ? 'went back to measuring progress from the checklist' : `set progress to ${d.to}%`;
    case 'checklist_done': return `ticked “${d.text}”`;
    case 'file_added': return `added the document “${d.name}”`;
    case 'file_removed': return `removed the document “${d.name}”`;
    case 'changed': {
      const f = FIELD_LABEL[d.field] || d.field;
      if (d.field === 'description') return 'updated the description';
      const fmt = (v) => {
        if (v == null || v === '') return 'none';
        if (d.field === 'status') return STATUS[v]?.label;
        if (d.field === 'priority') return PRIORITY[v]?.label;
        if (d.field === 'project_id') return projects[v]?.name || 'a project';
        return String(v);
      };
      return `changed ${f} from ${fmt(d.from)} to ${fmt(d.to)}`;
    }
    default: return a.type;
  }
}
export { describe as describeActivity };

function Activity({ detail }) {
  const { users, projects } = useStore();
  if (!detail) return <div className="hint">Loading…</div>;
  return (
    <div>
      {detail.activity.map((a) => (
        <div key={a.id} className="activity-row">
          <Avatar user={users[a.user_id]} size={20} />
          <span><b>{users[a.user_id]?.name || 'Someone'}</b> {describe(a, users, projects)} · {timeAgo(a.created_at)}</span>
        </div>
      ))}
    </div>
  );
}

function TimeLog({ id, detail, task, reload }) {
  const { users, toast, me } = useStore();
  const [mins, setMins] = useState('');
  if (!detail) return <div className="hint">Loading…</div>;
  const log = () => {
    const m = Math.round(parseFloat(mins) * (/h/i.test(mins) ? 60 : 1));
    api(`/tasks/${id}/time`, { method: 'POST', body: { minutes: m } }).then(() => { setMins(''); reload(); }).catch((e) => toast(e.message, 'error'));
  };
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <input className="input sm" placeholder="e.g. 45 or 1.5h" value={mins} onChange={(e) => setMins(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && log()} />
        <button className="btn sm" onClick={log} disabled={!parseFloat(mins)}>Log time</button>
        <span className="hint" style={{ alignSelf: 'center' }}>Total {fmtMinutes(task.tracked_minutes)}</span>
      </div>
      {detail.time_entries.map((e) => {
        const m = ((e.ended_at ? new Date(e.ended_at) : new Date()) - new Date(e.started_at)) / 60000;
        return (
          <div key={e.id} className="activity-row">
            <Avatar user={users[e.user_id]} size={20} />
            <span><b>{users[e.user_id]?.name || 'Former member'}</b> · {fmtMinutes(m)} {e.ended_at ? '' : <b style={{ color: 'var(--coral)' }}>running</b>} · {new Date(e.started_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            {e.ended_at && (e.user_id === me.id || me.role === 'admin') && (
              <button className="icon-btn n-del" style={{ marginLeft: 'auto', width: 22, height: 22 }} title="Delete this time entry" aria-label="Delete this time entry"
                onClick={async () => { if (await confirmDelete({ title: 'Delete this time entry?', what: `${fmtMinutes(m)} on ${new Date(e.started_at).toLocaleDateString()}`, backupNote: false })) api(`/tasks/${id}/time/${e.id}`, { method: 'DELETE' }).then(reload).catch((err) => toast(err.message, 'error')); }}>
                <Icon name="trash" size={12} />
              </button>
            )}
          </div>
        );
      })}
      {!detail.time_entries.length && <div className="hint">No time logged yet. Start the timer or log time manually.</div>}
    </div>
  );
}
