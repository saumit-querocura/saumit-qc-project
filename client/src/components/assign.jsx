import { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { todayStr } from '../lib.js';
import { Avatar, Icon, Modal } from './ui.jsx';

/** Open / overdue counts per person, used to assign work fairly. */
export function useWorkload() {
  const { taskList } = useStore();
  return useMemo(() => {
    const today = todayStr();
    const m = {};
    for (const t of taskList) {
      if (t.status === 'done') continue;
      for (const uid of t.assignee_ids) {
        const w = (m[uid] ||= { open: 0, overdue: 0, pending: 0 });
        w.open++;
        if (t.due_date && t.due_date < today) w.overdue++;
        if (t.assignments?.find((a) => a.user_id === uid)?.state === 'pending') w.pending++;
      }
    }
    return m;
  }, [taskList]);
}

export const myAssignment = (task, meId) => task.assignments?.find((a) => a.user_id === meId);

/** Shown in the task panel when someone else assigned this task to you and you haven't answered yet. */
export function PendingBanner({ task }) {
  const { me, users, acceptTask } = useStore();
  const [declining, setDeclining] = useState(false);
  const a = myAssignment(task, me.id);
  if (!a || a.state !== 'pending' || task.status === 'done') return null;
  const by = users[a.assigned_by];
  return (
    <div className="pending-banner">
      <Avatar user={by} size={30} />
      <div className="pb-text"><b>{by?.name.split(' ')[0] || 'Someone'} assigned this to you</b><span>Accept it to add it to your plan, or decline it and say why.</span></div>
      <button className="btn sm" onClick={() => setDeclining(true)}>Decline</button>
      <button className="btn sm primary" onClick={() => acceptTask(task.id).catch(() => {})}><Icon name="check" size={13} /> Accept</button>
      {declining && <DeclineModal task={task} onClose={() => setDeclining(false)} />}
    </div>
  );
}

export function DeclineModal({ task, onClose }) {
  const { declineTask, users, me } = useStore();
  const [reason, setReason] = useState('');
  const by = users[myAssignment(task, me.id)?.assigned_by];
  const quick = ['I’m at capacity this week', 'This isn’t my area', 'I’m on leave then', 'The due date doesn’t work for me'];
  const submit = () => reason.trim() && declineTask(task.id, reason.trim()).then(onClose).catch(() => {});
  return (
    <Modal title="Decline this task?" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger solid" disabled={!reason.trim()} onClick={submit}>Decline task</button></>}>
      <p style={{ margin: 0 }} className="muted">“{task.title}” goes back to {by?.name || 'the person who assigned it'}, together with your reason, so they can find someone else.</p>
      <div className="quick-reasons">{quick.map((q) => <button key={q} className="chip" onClick={() => setReason(q)}>{q}</button>)}</div>
      <textarea autoFocus className="textarea" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }} />
    </Modal>
  );
}

export function NudgeButton({ task, className = 'btn sm' }) {
  const { nudge, me } = useStore();
  const others = task.assignee_ids.filter((u) => u !== me.id);
  const [sent, setSent] = useState(false);
  if (!others.length || task.status === 'done') return null;
  return (
    <button className={className} disabled={sent} title="Send the assignees a reminder notification"
      onClick={(e) => { e.stopPropagation(); nudge(task.id).then(() => setSent(true)).catch(() => {}); }}>
      <Icon name="bolt" size={13} /> {sent ? 'Nudged' : 'Nudge'}
    </button>
  );
}

export function StateChip({ state }) {
  if (state === 'pending') return <span className="tag warn" title="Waiting for them to accept">Waiting</span>;
  return null;
}
