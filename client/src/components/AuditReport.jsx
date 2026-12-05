import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import './audit-report.css';

const EMPTY = { from: '', to: '', action: '', actor: '' };
const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const queryString = (fields) => new URLSearchParams(Object.entries(fields).filter(([, value]) => value !== '' && value != null)).toString();

export default function AuditReport({ teamId }) {
  const { api } = useStore();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [search, setSearch] = useState({ filters: EMPTY, pages: [null], through: null });
  const [data, setData] = useState(null);
  const [actions, setActions] = useState([]);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setData(null); setError(''); setExportError(''); setConfirmation('');
    const params = queryString({ ...search.filters, before: search.pages.at(-1), through: search.through });
    api('/admin/audit-report?' + params, { teamId }).then((result) => {
      if (!alive) return;
      setData(result); setActions(result.actions);
    }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [api, open, search, teamId]);

  const apply = (filters) => setSearch({ filters, pages: [null], through: null });
  const go = (pages) => setSearch({ ...search, pages, through: data.through });
  const field = (name) => ({ value: draft[name], onChange: (e) => setDraft({ ...draft, [name]: e.target.value }) });

  async function download() {
    setExportBusy(true); setExportError(''); setConfirmation('');
    try {
      const params = queryString({ ...search.filters, through: data.through });
      const response = await api('/admin/audit-report/export.csv?' + params, { raw: true, teamId, retries: 0 });
      if (!response.ok) {
        const message = await response.json().catch(() => ({}));
        throw new Error(message.error || `Download failed (${response.status})`);
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = url; a.download = 'agram-audit-report.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setConfirmation('Audit CSV ready.');
    } catch (e) { setExportError(e.message); }
    finally { setExportBusy(false); }
  }

  return <section className="audit-report" aria-labelledby="audit-report-title">
    <div className="audit-report-header">
      <div><h3 className="sec-sub" id="audit-report-title">Advanced audit report</h3>
      <p className="hint">Filter workspace security events or download the matching records.</p></div>
      <button type="button" className="btn sm" aria-expanded={open} aria-controls="audit-report-controls" onClick={() => setOpen(!open)}>{open ? 'Close report' : 'Open report'}</button>
    </div>
    {open && <div id="audit-report-controls" className="audit-report-body">
      <form className="audit-report-filters" onSubmit={(e) => { e.preventDefault(); apply({ ...draft, actor: draft.actor.trim() }); }}>
        <label>From (UTC)<input type="date" {...field('from')} max={draft.to || undefined} /></label>
        <label>To (UTC)<input type="date" {...field('to')} min={draft.from || undefined} /></label>
        <label>Actor name or ID<input type="search" placeholder="All actors" maxLength={100} {...field('actor')} /></label>
        <label>Action<select aria-label="Action" {...field('action')}><option value="">All included actions</option>
          {actions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="audit-report-actions">
          <button className="btn primary sm">Apply filters</button>
          <button type="button" className="btn ghost sm" onClick={() => { setDraft(EMPTY); apply(EMPTY); }}>Reset</button>
        </div>
      </form>
      <div className="audit-report-status">
        <span role="status" className="hint">{confirmation || (!data && !error ? 'Loading audit report…' : data ? `${data.records.length} ${data.records.length === 1 ? 'event' : 'events'} on this page` : '')}</span>
        <button type="button" className="btn sm" disabled={!data?.records.length || exportBusy} onClick={download}><Icon name="download" size={14} /> {exportBusy ? 'Preparing CSV…' : 'Download matching CSV'}</button>
      </div>
      {(error || exportError) && <div role="alert">{error || exportError}</div>}
      {data && (data.records.length ? <ul className="audit-report-events" aria-label="Audit events">
        {data.records.map((event) => <li key={event.id}>
          <time dateTime={event.at}>{format.format(new Date(event.at))} UTC</time>
          <span>{event.actor_name || 'System / unknown'}{event.actor_id != null && <small className="hint"> · ID {event.actor_id}</small>}</span>
          <b>{data.actions.find((a) => a.value === event.action)?.label || event.action}</b>
        </li>)}
      </ul> : <p className="hint">No security events match these filters.</p>)}
      {data && (search.pages.length > 1 || data.next_before != null) && <div className="audit-report-actions" role="group" aria-label="Audit pages">
        <button type="button" className="btn sm ghost" disabled={search.pages.length === 1} onClick={() => go(search.pages.slice(0, -1))}>Newer</button>
        <span className="hint">Page {search.pages.length}</span>
        <button type="button" className="btn sm ghost" disabled={data.next_before == null} onClick={() => go([...search.pages, data.next_before])}>Older</button>
      </div>}
      <p className="hint">Downloads include all matching pages, with up to 10,000 events per file. This report includes security event metadata, not event details, IP addresses or message content.</p>
    </div>}
  </section>;
}
