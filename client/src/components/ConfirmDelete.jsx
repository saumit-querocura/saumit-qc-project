import { useEffect, useState } from 'react';
import { Icon, Modal } from './ui.jsx';

let open = null;

/**
 * Ask before permanently deleting something. Resolves to the chosen option value (or true),
 * or false if cancelled. Usage:
 *   const ok = await confirmDelete({ title: 'Delete task?', what: '“Plan launch”', removes: ['3 subtasks', 'comments'] });
 */
export function confirmDelete(opts) {
  return new Promise((resolve) => {
    if (!open) { resolve(window.confirm(`${opts.title}\n\nThis cannot be undone.`) && (opts.options?.[0]?.value ?? true)); return; }
    open({ ...opts, resolve });
  });
}

export function ConfirmDeleteHost() {
  const [req, setReq] = useState(null);
  const [choice, setChoice] = useState(null);
  useEffect(() => {
    open = (r) => { setChoice(r.options?.[0]?.value ?? null); setReq(r); };
    return () => { open = null; };
  }, []);
  if (!req) return null;
  const finish = (v) => { req.resolve(v); setReq(null); };
  const removes = (req.options?.find((o) => o.value === choice)?.removes) || req.removes || [];
  return (
    <Modal trapFocus title={req.title} onClose={() => finish(false)} footer={<>
      <button className="btn ghost" onClick={() => finish(false)} autoFocus>Cancel</button>
      <button className="btn danger solid" onClick={() => finish(choice ?? true)}><Icon name="trash" size={13} /> {req.confirmLabel || 'Delete permanently'}</button>
    </>}>
      {req.what && <p className="cd-what">{req.what}</p>}
      {req.options && (
        <div className="cd-options">
          {req.options.map((o) => (
            <label key={String(o.value)} className={`cd-option ${choice === o.value ? 'on' : ''}`}>
              <input type="radio" name="cd" checked={choice === o.value} onChange={() => setChoice(o.value)} />
              <span><b>{o.label}</b>{o.hint && <small>{o.hint}</small>}</span>
            </label>
          ))}
        </div>
      )}
      {removes.length > 0 && (
        <div className="cd-list">
          <span>This removes, for everyone:</span>
          <ul>{removes.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      <p className="cd-warn"><Icon name="trash" size={13} /> It is erased completely and cannot be undone or recovered.{req.backupNote !== false && ' Older backups can be cleared by an admin in Settings → Data safety.'}</p>
    </Modal>
  );
}
