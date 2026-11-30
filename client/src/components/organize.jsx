import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon, Modal, useOutside } from './ui.jsx';

function at(hour, addDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + addDays);
  d.setHours(hour, 0, 0, 0);
  return d;
}
const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** "Remind me" button with quick presets and a custom time. */
export function RemindButton({ task }) {
  const { addReminder, listReminders, deleteReminder } = useStore();
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState([]);
  const [custom, setCustom] = useState(local(new Date(Date.now() + 3600e3)));
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const refresh = () => listReminders().then((l) => setMine(l.filter((r) => r.task_id === task.id))).catch(() => {});
  useEffect(() => { refresh(); }, [task.id]);
  const hour = new Date().getHours();
  const presets = [
    ['In 1 hour', new Date(Date.now() + 3600e3)],
    ...(hour < 14 ? [['This afternoon (3 pm)', at(15)]] : []),
    ...(hour < 18 ? [['This evening (6 pm)', at(18)]] : []),
    ['Tomorrow morning (9 am)', at(9, 1)],
    ['Next week (Mon 9 am)', at(9, ((8 - new Date().getDay()) % 7) || 7)],
  ];
  const set = (when) => addReminder(task.id, when).then(() => { setOpen(false); refresh(); }).catch(() => {});
  return (
    <div className="picker-wrap" ref={ref}>
      <button className={`icon-btn ${mine.length ? 'on-accent' : ''}`} title={mine.length ? `${mine.length} reminder${mine.length > 1 ? 's' : ''} set` : 'Remind me'} onClick={() => setOpen(!open)}>
        <Icon name="bell" size={16} />{mine.length > 0 && <i className="tiny-badge">{mine.length}</i>}
      </button>
      {open && (
        <div className="popover right remind-pop">
          <div className="pop-title">Remind me…</div>
          {presets.map(([label, when]) => (
            <button key={label} className="opt" onClick={() => set(when)}><Icon name="bell" size={13} /><span>{label}</span></button>
          ))}
          <div className="remind-custom">
            <input type="datetime-local" className="input sm" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn sm primary" onClick={() => set(new Date(custom))}>Set</button>
          </div>
          {mine.length > 0 && (
            <>
              <div className="pop-title">Coming up</div>
              {mine.map((r) => (
                <div key={r.id} className="opt" style={{ cursor: 'default' }}>
                  <Icon name="clock" size={13} /><span>{new Date(r.remind_at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <button className="icon-btn" style={{ marginLeft: 'auto', width: 24, height: 24 }} title="Cancel reminder" onClick={() => deleteReminder(r.id).then(refresh)}><Icon name="close" size={12} /></button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function SaveTemplateModal({ task, onClose }) {
  const { saveTemplate } = useStore();
  const [name, setName] = useState(task.title);
  const save = () => name.trim() && saveTemplate(name.trim(), task.id).then(onClose).catch(() => {});
  return (
    <Modal title="Save as template" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={save}>Save template</button></>}>
      <p className="muted" style={{ margin: 0 }}>Saves this task's title, description, priority, project, labels, estimate, checklist and subtasks, so the team can create it again in one click from <b>New task → From template</b>.</p>
      <label className="field">Template name<input autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
    </Modal>
  );
}

const VIEW_ICONS = ['flag', 'star', 'bolt', 'calendar', 'user', 'tag', 'folder', 'clock'];

export function SaveViewModal({ config, onClose }) {
  const { saveView, canManage, setRoute } = useStore();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const save = () => name.trim() && saveView(name.trim(), config, shared).then((v) => { onClose(); setRoute({ view: 'saved', id: v.id }); }).catch(() => {});
  const summary = describeConfig(config);
  return (
    <Modal title="Save this view" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={save}>Save view</button></>}>
      <label className="field">Name<input autoFocus className="input" placeholder="e.g. Urgent this week" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
      <div className="muted small">Shows: {summary || 'all tasks'} · as {config.view || 'board'}</div>
      {canManage && <label className="toggle-row"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with the whole team</label>}
    </Modal>
  );
}

export function describeConfig(c = {}) {
  const bits = [];
  if (c.assignee === 'me') bits.push('assigned to me'); else if (c.assignee === 'none') bits.push('unassigned'); else if (c.assignee) bits.push('one person');
  if (c.priority) bits.push(`${c.priority} priority`);
  if (c.due === 'overdue') bits.push('overdue'); if (c.due === 'week') bits.push('due within 7 days'); if (c.due === 'none') bits.push('no due date');
  if (c.project) bits.push('one project');
  if (c.label) bits.push('one label');
  if (c.q) bits.push(`matching “${c.q}”`);
  if (c.hideDone) bits.push('open only');
  return bits.join(', ');
}

export { VIEW_ICONS };
