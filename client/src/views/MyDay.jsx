import FoldlingDock from '../components/FoldlingDock.jsx';
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { useDailyProgress } from './Home.jsx';
import { dueInfo, fmtMinutes, PRIORITY, sortTasks, todayStr } from '../lib.js';
import TaskRiskBadge from '../components/TaskRiskBadge.jsx';
import { DueChip } from '../components/tasks.jsx';
import { Check, Icon, PriorityBadge } from '../components/ui.jsx';
import { setFlag } from '../achievements.js';
import Art3d from '../components/Art3d.jsx';

/** Plan the day: pick what you will do today, in order, and see if it fits. */
export default function MyDay() {
  const { announceAchievements, me, tasks, taskList, projects, getMyDay, addToMyDay, removeFromMyDay, orderMyDay, updateTask, setOpenTaskId, setFocusTaskId, subscribe } = useStore();
  const day = todayStr();
  const [items, setItems] = useState(null);
  const [drag, setDrag] = useState(null);
  const [q, setQ] = useState('');
  const [reordering, setReordering] = useState(false);
  const [orderPending, setOrderPending] = useState(false);
  const [orderStatus, setOrderStatus] = useState('');
  const orderLock = useRef(false);
  const suggestionsHeading = useRef(null);
  const openSuggestions = () => {
    const heading = suggestionsHeading.current;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  };

  const load = useCallback(() => getMyDay(day).then((r) => setItems(r.items)).catch(() => setItems([])), [getMyDay, day]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const layout = window.matchMedia('(max-width: 820px)');
    const resetOnWide = () => { if (!layout.matches) setReordering(false); };
    layout.addEventListener('change', resetOnWide);
    return () => layout.removeEventListener('change', resetOnWide);
  }, []);
  useEffect(() => subscribe((m) => { if (m.type === 'task:deleted') load(); }), [subscribe, load]);

  const planned = useMemo(() => (items || []).map((i) => ({ ...i, task: tasks[i.task_id] })).filter((i) => i.task), [items, tasks]);
  const plannedIds = new Set(planned.map((p) => p.task_id));
  const done = planned.filter((p) => p.task.status === 'done').length;
  const progress = useDailyProgress();
  const movedToday = new Set(progress?.days?.[progress?.today] || []);
  const moved = planned.filter((p) => p.task.status === 'done' || movedToday.has(p.task.id)).length;

  const suggestions = useMemo(() => {
    const mine = taskList.filter((t) => t.assignee_ids.includes(me.id) && t.status !== 'done' && !plannedIds.has(t.id) && !t.is_blocked);
    const why = (t) => {
      const d = dueInfo(t);
      if (d?.overdue) return 'Overdue';
      if (t.due_date === day) return 'Due today';
      if (t.status === 'in_progress') return 'In progress';
      if (t.priority === 'urgent') return 'Urgent';
      if (d && d.diff <= 2) return `Due ${d.text.toLowerCase()}`;
      if (t.priority === 'high') return 'High priority';
      return null;
    };
    return sortTasks(mine, 'smart').map((t) => ({ t, reason: why(t) })).filter((x) => x.reason).slice(0, 8);
  }, [taskList, me.id, plannedIds, day]);

  const search = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return taskList.filter((t) => t.status !== 'done' && !plannedIds.has(t.id) && t.title.toLowerCase().includes(s)).slice(0, 6);
  }, [q, taskList, plannedIds]);

  const add = (id) => addToMyDay(id, day, true).then((r) => { setItems(r.items); setFlag(me.id, 'plannedDay'); }).catch(() => {});
  const remove = (id) => removeFromMyDay(id, day).then((r) => setItems(r.items)).catch(() => {});
  const move = async (index, step) => {
    const next = index + step;
    if (orderLock.current || !reordering || next < 0 || next >= planned.length) return;
    const ids = planned.map((p) => p.task_id);
    [ids[index], ids[next]] = [ids[next], ids[index]];
    orderLock.current = true;
    setOrderPending(true);
    setOrderStatus('');
    try {
      const result = await orderMyDay(day, ids);
      setItems(result.items);
      setOrderStatus(`${planned[index].task.title} moved to position ${next + 1}.`);
    } catch {
      setOrderStatus('Order was not saved.');
    } finally {
      orderLock.current = false;
      setOrderPending(false);
    }
  };
  const drop = (targetId) => {
    if (!drag || drag === targetId || reordering || orderLock.current) return;
    const ids = planned.map((p) => p.task_id).filter((x) => x !== drag);
    ids.splice(ids.indexOf(targetId), 0, drag);
    setItems(ids.map((id) => planned.find((p) => p.task_id === id)));
    orderMyDay(day, ids).then((r) => setItems(r.items)).catch(load);
    setDrag(null);
  };
  const pct = planned.length ? (moved / planned.length) * 100 : 0;
  useEffect(() => { if (planned.length >= 2 && done === planned.length) { setFlag(me.id, 'dayCleared'); announceAchievements(); } }, [done, planned.length, me.id, announceAchievements]);

  return (
    <div className="content myday">
      <section className="myday-head soft-panel">
        <div>
          <p className="eyebrow" style={{ color: 'var(--accent)' }}>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h2>{planned.length ? (done === planned.length ? 'Everything planned is done 🎉' : `${moved} of ${planned.length} moved forward today`) : 'Plan your day'}</h2>
          {planned.length > 0 && done < planned.length && <p className="muted small" style={{ margin: '2px 0 0' }}>{done} finished · {moved >= Math.min(3, planned.length) ? 'daily goal reached 🎯' : `move ${Math.min(3, planned.length) - moved} more forward for your daily goal`}</p>}
          <p className="muted" style={{ margin: '4px 0 0' }}>{planned.length ? 'Unfinished tasks carry over to tomorrow.' : 'Pick the few things that matter today.'}</p>
        </div>
        {planned.length > 0 && <div className="myday-meters">
          <div className="meter">
            <span>Progress · {Math.round(pct)}%</span>
            <div className="progress"><i style={{ width: `${pct}%` }} /></div>
          </div>
        </div>}
      </section>

      <div className="myday-grid">
        <section className="soft-panel">
          <header className="soft-h"><h2>Today's plan</h2><span className="muted">{planned.length}</span>
            {planned.length > 1 && <button type="button" className="btn sm myday-reorder-toggle"
              aria-label="Reorder tasks" aria-pressed={reordering} aria-disabled={orderPending}
              onClick={() => { if (!orderLock.current) { setReordering(!reordering); setOrderStatus(''); } }}>
              <Icon name="grip" size={14} /> {reordering ? 'Done reordering' : 'Reorder'}
            </button>}
          </header>
          <span className="sr-only" role="status">{orderStatus}</span>
          {items === null ? <div className="skeleton-list">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div> : planned.length ? (
            <ul className="plan-list">
              {planned.map(({ task: t, carried }, i) => {
                return (
                  <li key={t.id} draggable={!reordering} className={`plan-item ${t.status === 'done' ? 'done' : ''} ${drag === t.id ? 'dragging' : ''}`} style={{ '--p': PRIORITY[t.priority].color }}
                    onDragStart={() => setDrag(t.id)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(t.id)}
                    onClick={() => setOpenTaskId(t.id)}>
                    <span className="grip" title="Drag to reorder"><Icon name="grip" size={14} stroke={3} /></span>
                    <span className="plan-n">{i + 1}</span>
                    <Check round size={22} on={t.status === 'done'} onClick={() => updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' }).catch(() => {})} />
                    <div className="plan-body">
                      <button type="button" className="plan-title task-link" onClick={(e) => { e.stopPropagation(); setOpenTaskId(t.id); }}>{t.title}</button>
                      <span className="plan-meta">
                        {carried && <span className="tag">↻ from yesterday</span>}
                        <DueChip task={t} /><TaskRiskBadge task={t} />
                        {projects[t.project_id] && <span className="tag plain"><i className="dot" style={{ background: projects[t.project_id].color }} />{projects[t.project_id].name}</span>}
                        {t.estimate_hours ? <span className="tag plain"><Icon name="clock" size={11} /> {t.estimate_hours}h{t.tracked_minutes ? ` · ${fmtMinutes(t.tracked_minutes)} done` : ''}</span> : null}
                        {t.status !== 'done' && movedToday.has(t.id) && <span className="tag accent">↑ moved forward today</span>}
                      </span>
                      {t.status !== 'done' && t.progress_pct > 0 && <span className="plan-progress" title={`${t.progress_pct}% done`}><i style={{ width: `${t.progress_pct}%` }} /></span>}
                    </div>
                    <PriorityBadge priority={t.priority} showLabel={false} />
                    {t.status !== 'done' && <button className="focus-mini" style={{ opacity: 1 }} title="Focus on this" onClick={(e) => { e.stopPropagation(); setFocusTaskId(t.id); }}><Icon name="bolt" size={14} /></button>}
                    <button className="icon-btn" disabled={orderPending} title="Remove from today" onClick={(e) => { e.stopPropagation(); if (!orderLock.current) remove(t.id); }}><Icon name="close" size={14} /></button>
                    {reordering && planned.length > 1 && (
                      <div className="myday-move-controls">
                        <button type="button" className="btn sm" aria-label={`Move ${t.title} earlier`}
                          aria-disabled={orderPending || i === 0}
                          onClick={(e) => { e.stopPropagation(); move(i, -1); }}><Icon name="chevron" size={14} /> Earlier</button>
                        <button type="button" className="btn sm" aria-label={`Move ${t.title} later`}
                          aria-disabled={orderPending || i === planned.length - 1}
                          onClick={(e) => { e.stopPropagation(); move(i, 1); }}>Later <Icon name="chevron" size={14} /></button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty-art">
              <Art3d name="sun" className="orbit-buddy-fallback" />
              <OrbitBuddy className="orbit-buddy-mobile" kind="plan" />
              <b>Nothing planned yet</b>
              <span>Pick one task from Suggestions to get started.</span>
              <button className="btn sm myday-suggestions-link" onClick={openSuggestions}>See suggestions <Icon name="chevron" size={13} /></button>
            </div>
          )}
          <FoldlingDock id="plan-bench" />
        </section>

        <aside className="soft-panel">
          <header className="soft-h"><h2 ref={suggestionsHeading} tabIndex={-1}>Suggestions</h2></header>
          <div className="search-box" style={{ marginBottom: 10 }}>
            <Icon name="search" size={14} />
            <input placeholder="Find any task to add…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <FoldlingDock id="suggestion-nook" />
          <ul className="suggest-list">
            {(q ? search.map((t) => ({ t, reason: null })) : suggestions).map(({ t, reason }) => (
              <li key={t.id}>
                <button className="add-btn" disabled={orderPending} onClick={() => { if (!orderLock.current) add(t.id); }} title={`Add ${t.title} to today`}><Icon name="plus" size={14} stroke={2.6} /></button>
                <div onClick={() => setOpenTaskId(t.id)} className="sg-body">
                  <span className="sg-title">{t.title}</span>
                  <TaskRiskBadge task={t} />
                  {reason && <span className={`sg-reason ${/Overdue|Urgent/.test(reason) ? 'hot' : ''}`}>{reason}</span>}
                </div>
                <PriorityBadge priority={t.priority} showLabel={false} />
              </li>
            ))}
            {!q && !suggestions.length && <li className="muted small" style={{ padding: 8 }}>No urgent suggestions. Search above to add anything.</li>}
            {q && !search.length && <li className="muted small" style={{ padding: 8 }}>No matching open tasks.</li>}
          </ul>
        </aside>
      </div>
    </div>
  );
}
