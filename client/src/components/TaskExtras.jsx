// Task panel pieces: progress, deadline changes (with reasons), documents and transfers.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, uploadFile } from '../api.js';
import { timeAgo } from '../lib.js';
import { Avatar, Icon, Modal } from './ui.jsx';
import { confirmDelete } from './ConfirmDelete.jsx';
import { FileView, fmtSize } from '../views/Messages.jsx';

const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'no date');
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);

/** How far along the task is: a bar everyone sees, and a slider to set it by hand. */
export function ProgressBlock({ task, onSet }) {
  const [draft, setDraft] = useState(null);
  const pct = draft ?? task.progress_pct ?? 0;
  const done = task.status === 'done';
  const source = {
    done: 'Completed',
    manual: 'Set by hand',
    checklist: `From the checklist and subtasks (${(task.checklist_done || 0) + (task.subtask_done || 0)} of ${(task.checklist_total || 0) + (task.subtask_total || 0)} done)`,
    status: 'Estimated from the status. Add a checklist or set it by hand',
  }[task.progress_source] || '';
  const tone = pct >= 100 ? 'done' : pct >= 60 ? 'good' : pct > 0 ? 'mid' : 'zero';
  return (
    <div className="progress-block">
      <div className="pb-head">
        <span className="pb-label"><Icon name="flag" size={13} /> Progress</span>
        <b className={`pb-pct ${tone}`}>{pct}%</b>
        <span className="hint pb-src">{draft !== null ? 'Release to save' : source}</span>
        {task.progress_source === 'manual' && !done && (task.checklist_total + task.subtask_total > 0) && <button className="btn ghost sm" onClick={() => onSet(null)} title="Measure from the checklist again">Use checklist</button>}
      </div>
      {done && <div className={`pb-track ${tone}`}><i style={{ width: `${pct}%` }} /></div>}
      {!done && (
        <input className={`pb-slider ${tone}`} style={{ '--pct': `${pct}%` }} type="range" min={0} max={100} step={5} value={pct} aria-label="Set progress"
          onChange={(e) => setDraft(Number(e.target.value))}
          onPointerUp={() => { if (draft !== null && draft !== task.progress_pct) onSet(draft); setDraft(null); }}
          onKeyUp={(e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && draft !== null) { onSet(draft); setDraft(null); } }} />
      )}
    </div>
  );
}

/** Every time the deadline moved: who moved it, from when to when, and why. */
export function DeadlineHistory({ detail, users }) {
  const list = detail?.deadline_history?.filter((h) => h.from) || [];
  if (!list.length) return null;
  return (
    <div className="deadline-history">
      <div className="dh-head"><Icon name="calendar" size={13} /> Deadline moved {list.length} {list.length === 1 ? 'time' : 'times'}</div>
      {list.map((h) => {
        const shift = h.to ? daysBetween(h.from, h.to) : null;
        return (
          <div key={h.id} className="dh-row">
            <Avatar user={users[h.user_id]} size={22} />
            <div>
              <span><b>{users[h.user_id]?.name || 'Someone'}</b> {!h.to ? 'removed the deadline' : <>moved it <s>{fmtDate(h.from)}</s> → <b>{fmtDate(h.to)}</b>{shift ? <i className={`dh-shift ${shift > 0 ? 'later' : 'sooner'}`}>{shift > 0 ? `+${shift}` : shift} days</i> : null}</>}</span>
              <span className={`dh-reason ${h.reason ? '' : 'none'}`}>{h.reason ? `“${h.reason}”` : 'No reason given'}</span>
              <small>{timeAgo(h.at)}</small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Confirm a new deadline, with the reason the person who delegated it will see. */
export function DeadlineModal({ task, change, needReason, onClose, onSave }) {
  const [reason, setReason] = useState('');
  const { users, me } = useStore();
  const later = change.to > change.from;
  const shift = daysBetween(change.from, change.to);
  const delegators = [...new Set([...(task.assignments || []).map((a) => a.assigned_by), task.creator_id])].filter((u) => u && u !== me.id).map((u) => users[u]?.name.split(' ')[0]).filter(Boolean);
  return (
    <Modal title={later ? 'Extend the deadline?' : 'Change the deadline?'} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={needReason && !reason.trim()} onClick={() => onSave(reason.trim())}>{later ? 'Extend deadline' : 'Change deadline'}</button>
    </>}>
      <div className="dl-change">
        <span><small>Was</small><s>{fmtDate(change.from)}</s></span>
        <Icon name="chevron" size={16} />
        <span><small>New</small><b>{fmtDate(change.to)}</b></span>
        <i className={`dh-shift ${later ? 'later' : 'sooner'}`}>{shift > 0 ? `+${shift}` : shift} days</i>
      </div>
      <label className="field">Why is it {later ? 'being extended' : 'changing'}?{!needReason && <span className="hint" style={{ fontWeight: 500 }}> (optional)</span>}
        <textarea className="input" rows={3} autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={later ? 'e.g. Waiting for the supplier to send the final prices' : 'e.g. The client asked for it sooner'} />
      </label>
      {delegators.length > 0 && <span className="hint"><Icon name="bell" size={12} /> {delegators.join(', ')} will be told the new date and your reason.</span>}
    </Modal>
  );
}

/** Hand the task from one person to another. */
export function TransferModal({ task, onClose }) {
  const { users, userList, me, transferTask } = useStore();
  const [from, setFrom] = useState(task.assignee_ids.includes(me.id) ? me.id : task.assignee_ids[0]);
  const [to, setTo] = useState(null);
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const people = userList.filter((u) => u.active && u.id !== from && !task.assignee_ids.includes(u.id) && (!q || u.name.toLowerCase().includes(q.toLowerCase())));
  const go = () => { setBusy(true); transferTask(task.id, to, note, from).then(onClose).catch(() => setBusy(false)); };
  return (
    <Modal title="Transfer this task" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!to || busy} onClick={go}><Icon name="transfer" size={13} /> {to ? `Transfer to ${users[to]?.name.split(' ')[0]}` : 'Transfer'}</button>
    </>}>
      {task.assignee_ids.length > 1 && (
        <label className="field">From
          <select className="input" value={from} onChange={(e) => setFrom(Number(e.target.value))}>{task.assignee_ids.map((u) => <option key={u} value={u}>{users[u]?.name}{u === me.id ? ' (you)' : ''}</option>)}</select>
        </label>
      )}
      {task.assignee_ids.length === 1 && <div className="tr-from"><Avatar user={users[from]} size={26} /> <span>From <b>{from === me.id ? 'you' : users[from]?.name}</b></span></div>}
      <div className="field">To
        <input className="input" placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="pick-people">
          {people.map((u) => (
            <label key={u.id} className={`pp-row ${to === u.id ? 'on' : ''}`}>
              <input type="radio" name="to" checked={to === u.id} onChange={() => setTo(u.id)} />
              <Avatar user={u} size={28} showPresence /><span><b>{u.name}</b><small>{u.title || u.email}</small></span>
            </label>
          ))}
          {!people.length && <span className="hint">No one else to transfer to.</span>}
        </div>
      </div>
      <label className="field">Note for them <span className="hint" style={{ fontWeight: 500 }}>(optional)</span><textarea className="input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where it's at, and anything they need to know" /></label>
      <span className="hint">They'll be asked to accept it, and whoever assigned it is told about the change.</span>
    </Modal>
  );
}

/** Documents attached to the task: upload (button, drag and drop or paste), preview, download, delete. */
export function Documents({ task, detail, reload }) {
  const { me, canManage, toast } = useStore();
  const [uploads, setUploads] = useState([]);
  const [drag, setDrag] = useState(false);
  const input = useRef(null);
  const files = detail?.attachments || [];
  const send = async (list) => {
    for (const f of list) {
      const key = `${f.name}-${Math.random()}`;
      setUploads((u) => [...u, { key, name: f.name, size: f.size, progress: 0 }]);
      try {
        await uploadFile(`/tasks/${task.id}/attachments`, f, (p) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: p } : x))));
        setUploads((u) => u.filter((x) => x.key !== key));
      } catch (e) {
        toast(`${f.name}: ${e.message}`, 'error');
        setUploads((u) => u.filter((x) => x.key !== key));
      }
    }
    reload();
  };
  useEffect(() => {
    const paste = (e) => { if (document.querySelector('.drawer')?.contains(document.activeElement) && e.clipboardData?.files.length && !/TEXTAREA|INPUT/.test(document.activeElement.tagName)) send([...e.clipboardData.files]); };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  });
  const remove = async (f) => {
    if (!(await confirmDelete({ title: 'Delete this document?', what: `${f.name} · ${fmtSize(f.size)}`, removes: ['The file, for everyone'], backupNote: false }))) return;
    api(`/attachments/${f.id}`, { method: 'DELETE' }).then(reload).catch((e) => toast(e.message, 'error'));
  };
  return (
    <div className={`section docs ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) send([...e.dataTransfer.files]); }}>
      <div className="section-h"><Icon name="paperclip" size={15} /><h3 className="h4">Documents</h3>{files.length > 0 && <span className="n">{files.length}</span>}
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => input.current?.click()}><Icon name="plus" size={12} /> Add files</button>
        <input ref={input} type="file" multiple hidden onChange={(e) => { send([...e.target.files]); e.target.value = ''; }} />
      </div>
      {files.length === 0 && !uploads.length && <button className="docs-drop" onClick={() => input.current?.click()}>Drop files here, paste, or click to attach briefs, contracts, photos and spreadsheets (up to 25 MB each)</button>}
      <div className="docs-list">
        {files.map((f) => (
          <div key={f.id} className="doc-row">
            <FileView file={f} compact />
            <small className="hint">{timeAgo(f.created_at)}</small>
            {(f.user_id === me.id || task.creator_id === me.id || canManage) && <button className="icon-btn" title="Delete document" onClick={() => remove(f)}><Icon name="trash" size={13} /></button>}
          </div>
        ))}
        {uploads.map((u) => (
          <div key={u.key} className="doc-row uploading"><span className="file-chip"><span className="fc-ext">…</span><span className="fc-name"><b>{u.name}</b><small>Uploading {Math.round(u.progress * 100)}% · {fmtSize(u.size)}</small></span></span></div>
        ))}
      </div>
      {drag && <div className="drop-hint">Drop to attach to this task</div>}
    </div>
  );
}
