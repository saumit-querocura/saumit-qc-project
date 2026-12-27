import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VoiceButton, addSpoken } from './Voice.jsx';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { isNetworkError, kvGet, kvSet, queue } from '../offline.js';
import { dueInfo, fmtMinutes, renderMentions, STATUS, PRIORITY, timeAgo } from '../lib.js';
import { Avatar, Check, Icon, LabelChip, Picker, PriorityBadge, StatusPill, priorityOptions, statusOptions, MoreMenu, useUserOptions } from './ui.jsx';
import { NudgeButton, PendingBanner } from './assign.jsx';
import { RemindButton, SaveTemplateModal } from './organize.jsx';
import { todayStr } from '../lib.js';
import { linkParts } from '../shared-chat-lib.js';
import { confirmDelete } from './ConfirmDelete.jsx';
import { DeadlineModal, Documents, DeadlineHistory, ProgressBlock, TransferModal } from './TaskExtras.jsx';
import CustomTaskFields from './CustomTaskFields.jsx';
import TaskRiskBadge, { riskReason } from './TaskRiskBadge.jsx';
import { VisibilityPicker, visibilityFor, visibilityLabel } from './TaskVisibility.jsx';
import TaskRepeat from './TaskRepeat.jsx';
import { DueReminders, ScheduleEditor } from './Schedule.jsx';
import { offDay } from '../holidays.js';
import { allowsWorkspaceFeature } from '../plan-access.js';

const FIELD_LABEL = { title: 'title', status: 'status', priority: 'priority', due_date: 'due date', project_id: 'project', estimate_hours: 'estimate', recurrence: 'repeat', repeat_weeks: 'repeat interval', description: 'description' };

export default function TaskDrawer({ id, onClose }) {
  const store = useStore();
  const { tasks, users, labels, projects, labelList, projectList, me, updateTask, deleteTask, createTask, createLabel, setOpenTaskId, setFocusTaskId, addToMyDay, subscribe, timer, startTimer, stopTimer, canManage, toast, team, copyLink } = store;
  const task = tasks[id];
  const canTrackTime = allowsWorkspaceFeature(store, 'time_tracking');
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('comments');
  const [show, setShow] = useState({});
  const [savingTpl, setSavingTpl] = useState(false);
  const [deadline, setDeadline] = useState(null);
  const [transfer, setTransfer] = useState(false);
  const [showWhen, setShowWhen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [nearbyEvents, setNearbyEvents] = useState([]);
  const userOptions = useUserOptions();

  const [offline, setOffline] = useState(false);
  // Offline: show the copy of this task kept on the device (or an empty one for a task created offline)
  const load = useCallback(() => {
    if (id < 0) { setDetail({ checklist: [], comments: [], subtasks: [], attachments: [], activity: [], blocked_by_tasks: [], blocking: [] }); setOffline(true); return Promise.resolve(); }
    return api(`/tasks/${id}`).then((d) => { setDetail(d); setOffline(false); kvSet(`task:${id}`, d).catch(() => {}); }).catch(async (e) => {
      if (isNetworkError(e)) { const cached = await kvGet(`task:${id}`); setDetail(cached || { checklist: [], comments: [], subtasks: [], attachments: [], activity: [], blocked_by_tasks: [], blocking: [] }); setOffline(true); return; }
      toast(e.message, 'error'); onClose();
    });
  }, [id, onClose, toast]);
  /** Do something to this task; offline, show it straight away and send it when the connection is back. */
  const act = async (path, opts, optimistic, label) => {
    try { await api(path, { ...opts, retries: 0 }); await load(); } catch (e) {
      if (!isNetworkError(e)) { toast(e.message, 'error'); return; }
      if (optimistic) setDetail((d) => { const n = optimistic(d || {}); kvSet(`task:${id}`, n).catch(() => {}); return n; });
      if (id > 0) await queue({ team: store.teamId, method: opts.method, path, body: opts.body, kind: 'drawer', ref: id, label });
      store.savedOffline();
    }
  };
  useEffect(() => { setDetail(null); setSummary(null); setPointsOpen(false); load(); }, [id, load]);
  useEffect(() => { if (detail) api(`/tasks/${id}/summary`).then(setSummary).catch(() => {}); }, [id, detail]);
  useEffect(() => {
    if (!task?.due_date) { setNearbyEvents([]); return; }
    const from = task.start_date || task.due_date;
    const next = new Date(`${task.due_date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    api(`/events?from=${from}T00:00&to=${next.toISOString().slice(0, 10)}T00:00`).then(setNearbyEvents).catch(() => setNearbyEvents([]));
  }, [task?.due_date, task?.start_date]);
  // Refresh details when anything about this task changes on the server
  useEffect(() => subscribe((m) => {
    const p = m.payload || {};
    if ((m.type === 'task:updated' && (p.id === id || p.parent_id === id)) || (m.type === 'task:created' && p.parent_id === id) || ((m.type === 'comment:created' || m.type === 'comment:deleted') && p.task_id === id) || (m.type === 'activity' && p.task_id === id)) load();
    if (m.type === 'task:deleted' && p.id === id) onClose();
  }), [subscribe, id, load, onClose]);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.popover, [data-agram-modal]')) onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  if (!task) return null;
  const t = { ...detail, ...task };
  const range = t.due_date && (t.start_date || t.start_time) ? { start: `${t.start_date || t.due_date}T${t.start_time || '00:00'}`, end: `${t.due_date}T${t.due_time || '23:59'}` } : null;
  const conflicts = range ? [
    ...Object.values(tasks).filter((other) => other.id !== id && !other.archived_at && other.status !== 'done' && other.due_date && (other.start_date || other.start_time) && range.start < `${other.due_date}T${other.due_time || '23:59'}` && `${other.start_date || other.due_date}T${other.start_time || '00:00'}` < range.end).map((other) => other.title),
    ...nearbyEvents.filter((event) => range.start < event.ends_at && event.starts_at < range.end).map((event) => event.title),
  ] : [];
  const set = (changes) => updateTask(id, changes).catch(() => {});
  const isMaker = t.creator_id === me.id;
  const seen = t.visibility || 'team';
  // Who can see it: only whoever made the task chooses; a subtask follows its main task.
  const canChooseViewers = isMaker && !t.parent_id && team?.kind !== 'personal' && id > 0;
  const setOwners = (assignee_ids) => {
    const next = visibilityFor(seen, assignee_ids, me.id);
    if (next !== seen && isMaker) { set({ visibility: next, assignee_ids }); toast('Only you and the people assigned can see this task now.', 'success'); }
    else set({ assignee_ids });
  };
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
      <div className="drawer task-detail-drawer" role="dialog" aria-label={`Task ${t.title}`}>
        <div className="drawer-h">
          <div className="drawer-context">
            <div className="crumbs">
              {projects[t.project_id] && <><i className="dot" style={{ background: projects[t.project_id].color }} />{projects[t.project_id].name}<Icon name="chevron" size={12} /></>}
              {detail?.parent && <><button className="btn ghost sm" onClick={() => setOpenTaskId(detail.parent.id)}>{detail.parent.title}</button><Icon name="chevron" size={12} /></>}
              <span className="task-record-number">Task #{t.id}</span>
            </div>
            <button className="icon-btn task-close" title="Close (Esc)" aria-label="Close task" onClick={onClose}><Icon name="close" /></button>
          </div>
          <div className="drawer-actions" role="group" aria-label="Task actions">
            {t.status !== 'done' && <button className="btn sm focus-btn" onClick={() => setFocusTaskId(id)} title="Work on this in focus mode (F)"><Icon name="bolt" size={13} /> Focus</button>}
            {(canTrackTime || running) && <button className={`icon-btn ${running ? 'live' : ''}`} onClick={() => (running ? stopTimer() : startTimer(id))} title={running ? 'Stop timer' : 'Start timer'}>
              <Icon name={running ? 'stop' : 'clock'} size={16} />
            </button>}
            {t.status !== 'done' && <button className="btn ghost sm" title="Add to My Day" onClick={() => addToMyDay(id, todayStr()).catch(() => {})}><Icon name="sun" size={14} /> My Day</button>}
            <RemindButton task={t} />
            <NudgeButton task={t} className="btn ghost sm" />
            <MoreMenu items={[
              ...(canTransfer ? [{ label: 'Transfer to someone else…', icon: 'transfer', run: () => setTransfer(true) }] : []),
              { label: t.archived_at ? 'Restore task' : 'Archive task', icon: 'archive', run: () => updateTask(id, { archived_at: !t.archived_at }).then(() => { if (!t.archived_at) onClose(); }).catch((e) => toast(e.message, 'error')) },
              { label: 'Save as template', icon: 'copy', run: () => setSavingTpl(true) },
              { label: 'Copy link', icon: 'link', run: () => copyLink(undefined, id) },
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
          </div>
        </div>

        <div className="drawer-b">
          <div className="drawer-main">
            <div className="title-row">
              <Check round size={26} on={t.status === 'done'} title={t.status === 'done' ? 'Reopen' : 'Mark complete'} onClick={() => set({ status: t.status === 'done' ? 'todo' : 'done' })} />
              <h2 className="sr-only">{t.title}</h2>
              <TitleEditor value={t.title} onSave={(title) => title !== t.title && set({ title })} />
            </div>

            <div className="prop-strip task-facts" role="group" aria-label="Task essentials">
              <div className="task-fact"><span className="task-fact-label">Owner</span>
              <Picker multi options={userOptions} value={t.assignee_ids} onChange={setOwners} placeholder="Assign to…"
                renderButton={() => (
                  <button className="strip-btn" title="Assignees">
                    {t.assignee_ids.length ? t.assignee_ids.map((u) => {
                      const st = t.assignments?.find((a) => a.user_id === u)?.state;
                      return (
                        <span key={u} className="assignee-chip" title={st === 'pending' ? `${users[u]?.name}: waiting to accept` : users[u]?.name}>
                          <Avatar user={users[u]} size={22} showPresence /><span>{users[u]?.name || 'Former teammate'}</span>
                          {st === 'pending' && <i className="waiting-dot" aria-label="waiting to accept" />}
                        </span>
                      );
                    }) : <span className="ph"><Icon name="user" size={13} /> Assign</span>}
                  </button>
                )} />
              </div>
              <div className="task-fact"><span className="task-fact-label">Schedule</span>
              <button className={`strip-btn date ${dueInfo(t)?.overdue ? 'overdue' : ''} ${showWhen ? 'on' : ''}`} title="When: due by a date, or from → to" aria-expanded={showWhen} onClick={() => setShowWhen(!showWhen)}>
                <Icon name="calendar" size={13} />
                <span>{t.due_date ? `${t.start_date ? '' : 'Due '}${dueInfo(t).text}` : 'Set a date'}</span>
              </button>
              </div>
              <div className="task-fact"><span className="task-fact-label">Status</span>
              <Picker options={statusOptions} value={t.status} onChange={(status) => set({ status })} renderButton={() => <button className="strip-btn"><StatusPill status={t.status} /></button>} />
              </div>
              <div className="task-fact"><span className="task-fact-label">Priority</span>
              <Picker options={priorityOptions} value={t.priority} onChange={(priority) => set({ priority })} renderButton={() => <button className="strip-btn"><PriorityBadge priority={t.priority} /></button>} />
              </div>
              <div className="task-fact"><span className="task-fact-label">Project</span>
              <label className="strip-btn pick" title="Project">
                <i className="dot" style={{ background: projects[t.project_id]?.color || 'var(--line-strong)' }} />
                <span>{projects[t.project_id]?.name || 'No project'}</span>
                <select value={t.project_id || ''} onChange={(e) => set({ project_id: e.target.value ? Number(e.target.value) : null })} aria-label="Project">
                  <option value="">No project</option>
                  {projectList.filter((p) => !p.archived || p.id === t.project_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              </div>
              {(canChooseViewers || seen !== 'team') && <div className="task-fact"><span className="task-fact-label">Who can see</span>
                {canChooseViewers
                  ? <VisibilityPicker compact value={seen} onChange={(visibility) => set({ visibility: visibilityFor(visibility, t.assignee_ids, me.id) })} />
                  : <span className="strip-btn visibility-read" title="Only the person who made this task can change who sees it"><Icon name="lock" size={13} /> {visibilityLabel(seen, isMaker)}</span>}
              </div>}
              <div className="task-fact-actions">
                {!t.assignee_ids.includes(me.id) && <button className="btn ghost sm" onClick={() => set({ assignee_ids: [...t.assignee_ids, me.id] })}>Assign to me</button>}
                {canTransfer && <button className="btn ghost sm" onClick={() => setTransfer(true)} title="Hand this task to someone else"><Icon name="transfer" size={13} /> Transfer</button>}
              </div>
            </div>
            {t.due_date && t.status !== 'done' && offDay(store.calendar, t.due_date) && <div className="offday-note">This deadline falls on a team day off: {offDay(store.calendar, t.due_date)}.</div>}
            {t.due_date && t.status !== 'done' && conflicts.length > 0 && <div className="events-warning" role="status"><b>Time clash:</b> This task overlaps {conflicts.slice(0, 3).join(', ')}{conflicts.length > 3 ? ` and ${conflicts.length - 3} more` : ''}.</div>}
            {showWhen && <ScheduleEditor compact value={{ start_date: t.start_date, start_time: t.start_time, due_date: t.due_date, due_time: t.due_time }} onChange={changeWhen} />}
            {t.due_date && t.status !== 'done' && <DueReminders compact value={t.due_reminders || []} dueDate={t.due_date} dueTime={t.due_time} onChange={(due_reminders) => set({ due_reminders })} />}
            <PendingBanner task={t} />
            {t.is_blocked && (
              <div className="blocked-note"><Icon name="lock" size={13} /> Blocked by {t.blocked_by.filter((b) => !b.done).map((b) => `#${b.id}`).join(', ')}. It can be completed once those are done.</div>
            )}
            {offline && <div className="offline-note">📴 You're offline. Showing what was saved on this device; changes you make here are sent when you're back online.</div>}
            <section className="task-brief" aria-label="Description">
            <Description value={t.description || ''} onSave={(description) => set({ description })} />
            </section>
            <div className="task-risk-detail"><TaskRiskBadge task={t} />{riskReason(t) && <span className="hint">{riskReason(t)}</span>}</div>
            <ProgressBlock task={t} onSet={(progress) => set({ progress })} />
            <DeadlineHistory detail={detail} users={users} />
            {id > 0 && store.workspacePlan?.capabilities?.custom_task_fields && <CustomTaskFields key={`${store.teamId}:${id}`} taskId={id} offline={offline} />}

            <CatchUp s={summary} onTidy={(description) => set({ description })} onPoints={() => setPointsOpen(true)} />
            {summary?.description?.points?.some((p) => !p.on_checklist) && !pointsOpen && (
              <button className="add-chip desc-points-chip" onClick={() => setPointsOpen(true)}>
                <Icon name="checklist" size={12} /> {(() => { const n = summary.description.points.filter((p) => !p.on_checklist).length; return n === 1 ? 'Add the remaining point to the checklist' : `Turn the ${n} points into a checklist`; })()}
              </button>
            )}
            {pointsOpen && summary?.description && (
              <PointsToChecklist points={summary.description.points.filter((p) => !p.on_checklist)} onCancel={() => setPointsOpen(false)}
                onAdd={(items) => api(`/tasks/${id}/checklist`, { method: 'POST', body: { items } }).then(() => { setPointsOpen(false); toast(`Added ${items.length} checklist ${items.length === 1 ? 'item' : 'items'}`); load(); }).catch((e) => toast(e.message, 'error'))} />
            )}

            {(t.subtask_total > 0 || show.sub) && (
              <div className="section">
                <div className="section-h"><Icon name="sub" size={15} /><h3 className="h4">Subtasks</h3><span className="n">{t.subtask_done}/{t.subtask_total}</span></div>
                {(detail?.subtasks || []).map((s) => (
                  <div key={s.id} className={`sub-row ${s.status === 'done' ? 'done' : ''}`} onClick={() => setOpenTaskId(s.id)}>
                    <Check round on={s.status === 'done'} onClick={() => updateTask(s.id, { status: s.status === 'done' ? 'todo' : 'done' }).catch(() => {})} />
                    <span className="txt">{s.title}</span>
                    <TaskRiskBadge task={s} compact />
                    <PriorityBadge priority={s.priority} showLabel={false} />
                    {s.assignee_ids.map((u) => <Avatar key={u} user={users[u]} size={20} />)}
                  </div>
                ))}
                <InlineAdd autoFocus={show.sub && !t.subtask_total} placeholder="Add a subtask and press Enter" onAdd={(title) => createTask({ title, parent_id: id, project_id: t.project_id, assignee_ids: t.assignee_ids }).then(load)} />
              </div>
            )}

            {(t.checklist_total > 0 || show.check) && (
              <div className="section">
                <div className="section-h"><Icon name="checklist" size={15} /><h3 className="h4">Checklist</h3><span className="n">{t.checklist_done}/{t.checklist_total}</span></div>
                {t.checklist_total > 0 && <div className="progress" style={{ marginBottom: 8 }}><i style={{ width: `${(t.checklist_done / t.checklist_total) * 100}%` }} /></div>}
                {(detail?.checklist || []).map((c) => (
                  <div key={c.id} className={`check-row ${c.done ? 'done' : ''}`}>
                    <Check on={c.done} onClick={() => act(`/tasks/${id}/checklist/${c.id}`, { method: 'PATCH', body: { done: !c.done } }, (d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, done: c.done ? 0 : 1 } : x)) }), `ticked “${c.text}”`)} />
                    <EditableText value={c.text} onSave={(text) => act(`/tasks/${id}/checklist/${c.id}`, { method: 'PATCH', body: { text } }, (d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, text } : x)) }), 'checklist item')} />
                    <button className="icon-btn" title="Remove" onClick={() => api(`/tasks/${id}/checklist/${c.id}`, { method: 'DELETE' }).then(load)}><Icon name="close" size={13} /></button>
                  </div>
                ))}
                <InlineAdd autoFocus={show.check && !t.checklist_total} placeholder="Add a checklist item" onAdd={(text) => act(`/tasks/${id}/checklist`, { method: 'POST', body: { text } }, (d) => ({ ...d, checklist: [...(d.checklist || []), { id: -Date.now(), text, done: 0 }] }), `checklist item “${text}”`)} />
              </div>
            )}

            {(t.blocked_by.length > 0 || (detail?.blocking || []).length > 0 || show.dep) && <Dependencies task={t} detail={detail} reload={load} />}
            <Documents task={t} detail={detail} reload={load} />

            {(!t.subtask_total && !show.sub) || (!t.checklist_total && !show.check) || (!t.blocked_by.length && !(detail?.blocking || []).length && !show.dep) ? (
              <div className="add-sections">
                {!t.subtask_total && !show.sub && <button className="add-chip" onClick={() => setShow({ ...show, sub: true })}><Icon name="plus" size={12} /> Subtasks</button>}
                {!t.checklist_total && !show.check && <button className="add-chip" onClick={() => setShow({ ...show, check: true })}><Icon name="plus" size={12} /> Checklist</button>}
                {!t.blocked_by.length && !(detail?.blocking || []).length && !show.dep && <button className="add-chip adv" onClick={() => setShow({ ...show, dep: true })}><Icon name="plus" size={12} /> Blocked by…</button>}
              </div>
            ) : null}

            <div className="section">
              <div className="tabs">
                <button className={tab === 'comments' ? 'on' : ''} onClick={() => setTab('comments')}>Comments {detail?.comments.length ? `· ${detail.comments.length}` : ''}</button>
                <button className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>Activity</button>
                <button className={`${tab === 'time' ? 'on' : ''} adv`} onClick={() => setTab('time')}>Time {t.tracked_minutes ? `· ${fmtMinutes(t.tracked_minutes)}` : ''}</button>
              </div>
              {tab === 'comments' && <Comments id={id} detail={detail} reload={load} onOffline={(body, parent_id) => act(`/tasks/${id}/comments`, { method: 'POST', body: { body, parent_id } }, (d) => ({ ...d, comments: [...(d.comments || []), { id: -Date.now(), user_id: me.id, body, parent_id: parent_id || null, created_at: new Date().toISOString(), reactions: {}, pending: true }] }), 'comment')} />}
              {tab === 'activity' && <Activity detail={detail} />}
              {tab === 'time' && <TimeLog id={id} detail={detail} task={t} reload={load} />}
            </div>
          </div>

          <div className="drawer-side">
            <h3 className="side-title">Task settings</h3>
            <div className="prow top">
              <span>Labels</span>
              <Picker multi options={labelList.map((l) => ({ value: l.id, label: l.name, icon: <i className="dot" style={{ background: l.color }} /> }))}
                value={t.label_ids} onChange={(label_ids) => set({ label_ids })} placeholder="Find or create label" align="right"
                onCreate={(name) => createLabel(name).then((l) => set({ label_ids: [...t.label_ids, l.id] }))} createLabel="Create label"
                renderButton={() => <button className="picker-btn">{t.label_ids.length ? t.label_ids.map((l) => <LabelChip key={l} label={labels[l]} />) : <span className="ph">Add</span>}</button>} />
            </div>
            <div className="prow adv">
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
            <TaskRepeat key={id} task={t} enabled={store.workspacePlan?.id === store.team?.id && store.workspacePlan?.capabilities?.advanced_repeat === true}
              onChange={changes => updateTask(id, changes)} />
            <div className="side-meta">
              <span><Avatar user={users[t.creator_id]} size={18} /> Created by {users[t.creator_id]?.name.split(' ')[0] || 'someone'} · {timeAgo(t.created_at)}</span>
              <span>Updated {timeAgo(t.updated_at)}</span>
            </div>
          </div>
        </div>
      </div>
      {deadline && <DeadlineModal task={t} change={deadline} needReason={!!delegatedByOther && deadline.to > deadline.from} onClose={() => setDeadline(null)} onSave={(reason) => { updateTask(id, { ...(deadline.patch || {}), due_date: deadline.to, due_reason: reason }).then(() => setDeadline(null)).catch(() => {}); }} />}
      {transfer && <TransferModal task={t} onClose={() => setTransfer(false)} />}
      {savingTpl && <SaveTemplateModal task={t} onClose={() => setSavingTpl(false)} />}
    </>
  );
}

/** Rule-based catch-up summary generated by the team server (no outside services). */
function CatchUp({ s, onTidy, onPoints }) {
  const { users } = useStore();
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('qc.catchup') === '1'; } catch { return false; } });
  const [tidy, setTidy] = useState(null); // the suggested description, being fine-tuned before it is saved
  useEffect(() => setTidy(null), [s?.task_id]);
  const toggle = () => { setOpen(!open); try { localStorage.setItem('qc.catchup', open ? '0' : '1'); } catch { /* ignore */ } };
  if (!s) return null;
  const d = s.description;
  const left = d?.points?.filter((p) => !p.on_checklist) || [];
  return (
    <div className="catchup">
      <button className="catchup-h" onClick={toggle} aria-expanded={open}>
        <Icon name="activity" size={14} /> Catch-up summary
        {s.next && !open && <span className="catchup-next-inline">{s.next}</span>}
        <Icon name={open ? 'down' : 'chevron'} size={13} style={{ marginLeft: 'auto' }} />
      </button>
      {open && (
        <div className="catchup-b">
          {d && (
            <div className="catchup-desc">
              <b>What it's about:</b> {d.gist}
              {d.points.length > 0 && (
                <ul className="catchup-points">
                  {d.points.slice(0, 5).map((p, i) => <li key={i} className={p.on_checklist ? 'on' : ''}>{p.on_checklist && <Icon name="check" size={11} />}{p.text}</li>)}
                  {d.points.length > 5 && <li className="hint">and {d.points.length - 5} more</li>}
                </ul>
              )}
              <div className="catchup-tools">
                {left.length > 0 && <button className="btn sm" onClick={onPoints}><Icon name="checklist" size={13} /> Make {left.length === 1 ? 'it a checklist item' : `${left.length} checklist items`}</button>}
                {d.tidy && tidy == null && <button className="btn sm" onClick={() => setTidy(d.tidy)}><Icon name="sparkle" size={13} /> Tidy up the description</button>}
              </div>
              {tidy != null && (
                <div className="tidy-box">
                  <div className="hint">Suggested tidy-up: capitals, full stops, spacing, list markers and common typos. Change anything you like, then save it.</div>
                  <textarea className="textarea" rows={Math.min(12, Math.max(4, tidy.split('\n').length + 1))} value={tidy} onChange={(e) => setTidy(e.target.value)} aria-label="Tidied description" />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn primary sm" onClick={() => { onTidy(tidy); setTidy(null); }}>Use this description</button>
                    <button className="btn sm" onClick={() => setTidy(null)}>Keep mine</button>
                  </div>
                </div>
              )}
            </div>
          )}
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

/** Points found in the description, as an editable list to add to the checklist. */
function PointsToChecklist({ points, onAdd, onCancel }) {
  const [items, setItems] = useState(() => points.map((p) => ({ text: p.text, done: !!p.done, keep: true })));
  const [busy, setBusy] = useState(false);
  const up = (i, ch) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...ch } : x)));
  const chosen = items.filter((x) => x.keep && x.text.trim());
  return (
    <div className="section points-box">
      <div className="section-h"><Icon name="checklist" size={15} /><h3 className="h4">New checklist items</h3><span className="hint" style={{ marginLeft: 8 }}>from the description; edit, untick or add before saving</span></div>
      {items.map((x, i) => (
        <div key={i} className={`check-row ${x.keep ? '' : 'skipped'}`}>
          <input type="checkbox" checked={x.keep} onChange={(e) => up(i, { keep: e.target.checked })} aria-label={`Include item ${i + 1}`} />
          <input className="input sm" style={{ flex: 1 }} value={x.text} onChange={(e) => up(i, { text: e.target.value })} aria-label={`Checklist item ${i + 1}`} />
          <button className="icon-btn" title="Remove" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}><Icon name="close" size={13} /></button>
        </div>
      ))}
      <button className="add-chip" onClick={() => setItems((l) => [...l, { text: '', done: false, keep: true }])}><Icon name="plus" size={12} /> Another item</button>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button className="btn primary sm" disabled={!chosen.length || busy} onClick={() => { setBusy(true); Promise.resolve(onAdd(chosen.map(({ text, done }) => ({ text: text.trim(), done })))).finally(() => setBusy(false)); }}>
          Add {chosen.length} to the checklist
        </button>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/** Text that turns into an input when clicked (Enter saves, Escape cancels). */
function EditableText({ value, onSave }) {
  const [v, setV] = useState(null);
  if (v == null) return <span className="txt editable" title="Click to edit" onClick={() => setV(value)}>{value}</span>;
  const done = () => { const x = v.trim(); setV(null); if (x && x !== value) onSave(x); };
  return <input autoFocus className="input sm" style={{ flex: 1 }} value={v} onChange={(e) => setV(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setV(null); }} aria-label="Edit checklist item" />;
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
  return <button type="button" className={`desc-view ${value ? '' : 'placeholder'}`} onClick={() => setEditing(true)}>{value || 'Add a description…'}</button>;
}

function InlineAdd({ placeholder, onAdd, autoFocus }) {
  const [v, setV] = useState('');
  return (
    <input autoFocus={autoFocus} className="input sm" style={{ width: '100%', marginTop: 4 }} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) { onAdd(v.trim()); setV(''); } }} />
  );
}

function Dependencies({ task, detail, reload }) {
  const store = useStore();
  const { taskList, setOpenTaskId, toast, setRoute } = store;
  const canAdd = allowsWorkspaceFeature(store, 'task_dependencies');
  const options = useMemo(() => taskList.filter((x) => x.id !== task.id && !task.blocked_by.some((b) => b.id === x.id))
    .map((x) => ({ value: x.id, label: `#${x.id} ${x.title}`, icon: <i className="dot" style={{ background: STATUS[x.status].color, borderRadius: '50%' }} /> })), [taskList, task]);
  const add = (bid) => api(`/tasks/${task.id}/dependencies`, { method: 'POST', body: { blocked_by_id: bid } }).then(reload).catch((e) => toast(e.message, 'error'));
  const remove = (bid) => api(`/tasks/${task.id}/dependencies/${bid}`, { method: 'DELETE' }).then(reload);
  const blockedBy = detail?.blocked_by_tasks || [];
  const blocking = detail?.blocking || [];
  return (
    <div className="section">
      <div className="section-h">
        <Icon name="link" size={15} /><h3 className="h4">Dependencies</h3><span className="spacer" />
        {canAdd ? <Picker options={options} value={null} onChange={add} placeholder="Search tasks…" align="right" renderButton={() => <button className="btn ghost sm"><Icon name="plus" size={13} /> Blocked by…</button>} /> : <button className="btn ghost sm" onClick={() => { setOpenTaskId(null); setRoute({view:'plans'}); }}>Compare plans</button>}
      </div>
      {!canAdd && <p className="hint">Adding dependencies is available on Personal Premium and verified Student plans.</p>}
      {canAdd && !blockedBy.length && !blocking.length && <div className="hint">No dependencies. Add tasks that must be finished before this one.</div>}
      {blockedBy.map((b) => (
        <div key={b.id} className={`sub-row ${b.status === 'done' ? 'done' : ''}`} onClick={() => !b.hidden && setOpenTaskId(b.id)}>
          <Icon name="lock" size={13} style={{ color: b.status === 'done' ? 'var(--teal)' : 'var(--coral)' }} />
          <span className="hint">Blocked by</span><span className="txt">{b.hidden ? 'A task you can’t see' : `#${b.id} ${b.title}`}</span><StatusPill status={b.status} />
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

const COMMENT_EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅', '🙏', '😮'];

function Comments({ id, detail, reload, onOffline }) {
  const { users, me, isAdmin, toast } = useStore();
  const [replyTo, setReplyTo] = useState(null); // top-level comment id
  const send = (body, parent_id) => api(`/tasks/${id}/comments`, { method: 'POST', body: { body, parent_id } }).then(() => { setReplyTo(null); reload(); }).catch(async (e) => {
    // Offline: the comment shows as "waiting to send" and goes when the connection is back
    if (isNetworkError(e) && id > 0 && onOffline) { await onOffline(body, parent_id); setReplyTo(null); return; }
    toast(e.message, 'error'); throw e;
  });
  const react = (c, emoji) => api(`/tasks/${id}/comments/${c.id}/reactions`, { method: 'POST', body: { emoji } }).then(reload).catch((e) => toast(e.message, 'error'));
  const all = detail?.comments || [];
  const top = all.filter((c) => !c.parent_id);
  const repliesOf = (cid) => all.filter((c) => c.parent_id === cid);
  const one = (c, isReply) => (
    <div key={c.id} className={`comment ${isReply ? 'reply' : ''}`}>
      <Avatar user={users[c.user_id]} size={isReply ? 24 : 30} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="bubble">
          <header>
            <b>{users[c.user_id]?.name || 'Former member'}</b><span>{c.pending ? '⏳ waiting to send' : timeAgo(c.created_at)}</span>
            {(c.user_id === me.id || isAdmin) && <button onClick={async () => { if (await confirmDelete({ title: isReply ? 'Delete this reply?' : 'Delete this comment?', what: `${c.body.length > 120 ? `${c.body.slice(0, 120)}…` : c.body}${!isReply && repliesOf(c.id).length ? ` (and its ${repliesOf(c.id).length} ${repliesOf(c.id).length === 1 ? 'reply' : 'replies'})` : ''}` })) api(`/tasks/${id}/comments/${c.id}`, { method: 'DELETE' }).then(reload); }}>Delete</button>}
          </header>
          <p>{renderMentions(c.body, users).map((p, i) => (typeof p === 'string' ? linkParts(p).map((l, j) => (l.link ? <a key={`${i}.${j}`} href={l.link} target="_blank" rel="noopener noreferrer nofollow">{l.link}</a> : l.text)) : <span key={i} className="mention">@{p.mention}</span>))}</p>
        </div>
        <div className="comment-actions">
          {Object.entries(c.reactions || {}).map(([e, who]) => (
            <button key={e} className={`react-chip ${who.includes(me.id) ? 'mine' : ''}`} onClick={() => react(c, e)} title={who.map((u) => users[u]?.name || 'Someone').join(', ')}>{e} {who.length}</button>
          ))}
          <ReactPicker onPick={(e) => react(c, e)} />
          <button className="link-btn" onClick={() => setReplyTo(isReply ? c.parent_id : c.id)}><Icon name="reply" size={12} /> Reply</button>
        </div>
      </div>
    </div>
  );
  return (
    <div>
      {!detail ? <div className="hint">Loading…</div> : top.map((c) => (
        <div key={c.id} className="thread">
          {one(c, false)}
          {(repliesOf(c.id).length > 0 || replyTo === c.id) && (
            <div className="replies">
              {repliesOf(c.id).map((r) => one(r, true))}
              {replyTo === c.id && <CommentBox small autoFocus placeholder={`Reply to ${users[c.user_id]?.name.split(' ')[0] || 'this'}…`} button="Reply" onSend={(b) => send(b, c.id)} onCancel={() => setReplyTo(null)} />}
            </div>
          )}
        </div>
      ))}
      <CommentBox placeholder="Write a comment… type @ to mention a teammate" button="Comment" onSend={(b) => send(b)} />
    </div>
  );
}

function ReactPicker({ onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="react-wrap">
      <button className="link-btn" title="React" aria-label="Add a reaction" onClick={() => setOpen(!open)}>😊+</button>
      {open && <span className="react-pick" onMouseLeave={() => setOpen(false)}>{COMMENT_EMOJI.map((e) => <button key={e} onClick={() => { onPick(e); setOpen(false); }}>{e}</button>)}</span>}
    </span>
  );
}

function CommentBox({ placeholder, button, onSend, onCancel, small, autoFocus }) {
  const { me, userList } = useStore();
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
    setV(v.slice(0, mention.start) + `@[${u.name}](${u.id}) ` + v.slice(caret));
    setMention(null);
    setTimeout(() => ref.current?.focus(), 0);
  };
  const send = () => { if (v.trim()) onSend(v).then(() => setV('')).catch(() => {}); };
  return (
    <div className={`comment ${small ? 'reply' : ''}`}>
      <Avatar user={me} size={small ? 24 : 30} />
      <div style={{ flex: 1, position: 'relative' }}>
        <textarea ref={ref} autoFocus={autoFocus} className="textarea" rows={small ? 2 : 3} placeholder={placeholder} value={v} onChange={onChange}
          onKeyDown={(e) => {
            if (mention && matches.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pick(matches[0]); return; }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
            if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel(); }
          }} />
        {mention && matches.length > 0 && (
          <div className="popover" style={{ top: 'auto', bottom: 'calc(100% + 4px)' }}>
            {matches.map((u) => <button key={u.id} className="opt" onClick={() => pick(u)}><Avatar user={u} size={20} />{u.name}</button>)}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
          <button className="btn primary sm" onClick={send} disabled={!v.trim()}>{button}</button>
          <VoiceButton label="Say your comment" onText={(t) => setV((x) => addSpoken(x, t))} />
          {onCancel && <button className="btn sm" onClick={onCancel}>Cancel</button>}
          <span className="hint">Ctrl+Enter to send</span>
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
    case 'repeat_paused': return d.reason === 'plan' ? 'completed this task without creating a repeat because the plan does not support custom intervals' : 'completed this task without creating a repeat because the next date is outside the supported range';
    case 'workflow_rule': {
      const effects = [d.priority && `set priority to ${PRIORITY[d.priority.to]?.label || d.priority.to}`, d.label && `added “${d.label}”`].filter(Boolean);
      return `triggered a workflow that ${effects.join(' and ')}`;
    }
    case 'file_removed': return `removed the document “${d.name}”`;
    case 'changed': {
      const f = FIELD_LABEL[d.field] || d.field;
      if (d.field === 'description') return 'updated the description';
      const fmt = (v) => {
        if (v == null || v === '') return 'none';
        if (d.field === 'status') return STATUS[v]?.label;
        if (d.field === 'priority') return PRIORITY[v]?.label;
        if (d.field === 'repeat_weeks') return `every ${v} weeks`;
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
  const store = useStore();
  const { users, toast, me } = store;
  const canLog = allowsWorkspaceFeature(store, 'time_tracking');
  const [mins, setMins] = useState('');
  if (!detail) return <div className="hint">Loading…</div>;
  const log = () => {
    const m = Math.round(parseFloat(mins) * (/h/i.test(mins) ? 60 : 1));
    api(`/tasks/${id}/time`, { method: 'POST', body: { minutes: m } }).then(() => { setMins(''); reload(); }).catch((e) => toast(e.message, 'error'));
  };
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {canLog ? <>
          <input className="input sm" placeholder="e.g. 45 or 1.5h" value={mins} onChange={(e) => setMins(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && log()} />
          <button className="btn sm" onClick={log} disabled={!parseFloat(mins)}>Log time</button>
        </> : <span className="hint">Time tracking is available on Personal Premium and verified Student plans.</span>}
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
      {!detail.time_entries.length && <div className="hint">{canLog ? 'No time logged yet. Start the timer or log time manually.' : 'No prior time entries.'}</div>}
    </div>
  );
}
