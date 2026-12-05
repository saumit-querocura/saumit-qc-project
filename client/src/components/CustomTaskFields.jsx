import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import './custom-task-fields.css';

const types = { text: 'Text', number: 'Number', date: 'Date', checkbox: 'Yes / No', select: 'Pick list' };
const definitionPath = '/task-fields/definitions';

function DefinitionForm({ definition, run, busy, onDone }) {
  const [name, setName] = useState(definition?.name || '');
  const [type, setType] = useState(definition?.type || 'text');
  const [options, setOptions] = useState(definition?.options.join('\n') || '');
  return (
    <form className="custom-fields-form" onSubmit={async e => {
      e.preventDefault();
      const ok = await run(() => ({
        path: definition ? `${definitionPath}/${definition.id}` : definitionPath,
        method: definition ? 'PATCH' : 'POST',
        body: { name, type, options: type === 'select' ? options.split('\n').map(v => v.trim()).filter(Boolean) : [] },
      }));
      if (ok) onDone();
    }}>
      <label>Field name<input value={name} onChange={e => setName(e.target.value)} maxLength={80} required placeholder="e.g. Client reference" /></label>
      {definition ? <p>Field type: {types[type]}</p> :
        <label>Field type<select value={type} onChange={e => setType(e.target.value)}>{Object.entries(types).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>}
      {type === 'select' && <label>Options (one per line)<textarea value={options} onChange={e => setOptions(e.target.value)} rows={4} required />
        {definition && <small>Keep existing options to preserve saved values. Add new ones on their own line.</small>}
      </label>}
      <div className="custom-fields-actions">
        <button className="btn sm" type="submit" disabled={busy}>{definition ? 'Save field' : 'Add field'}</button>
        <button className="btn ghost sm" type="button" onClick={onDone} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function FieldValue({ field, value, canEdit, busy, save }) {
  const id = useId();
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => { setDraft(value ?? ''); }, [value]);
  const edit = canEdit && !field.archived;
  const next = field.type === 'checkbox'
    ? ((draft === '' || draft == null) ? null : (draft === true || draft === 'true'))
    : draft === '' ? null : field.type === 'number' ? Number(draft) : draft;
  return (
    <form className="custom-fields-row" onSubmit={e => { e.preventDefault(); if (edit && next !== (value ?? null)) save(field.id, next); }}>
      <label htmlFor={id}>{field.name}{field.archived && <small>Archived</small>}</label>
      {!edit
        ? <output id={id}>{value == null ? 'Not set' : typeof value === 'boolean' ? value ? 'Yes' : 'No' : value}</output>
        : <div className="custom-fields-actions">
          {field.type === 'select' || field.type === 'checkbox'
            ? <select id={id} value={String(draft)} onChange={e => setDraft(e.target.value)} disabled={busy}>
              <option value="">Not set</option>
              {field.type === 'checkbox' ? <><option value="true">Yes</option><option value="false">No</option></>
                : field.options.map(option => <option key={option}>{option}</option>)}
            </select>
            : <input id={id} type={field.type} step={field.type === 'number' ? 'any' : undefined} maxLength={field.type === 'text' ? 2000 : undefined} value={draft} onChange={e => setDraft(e.target.value)} disabled={busy} />}
          <button className="btn ghost sm" type="submit" disabled={busy || next === (value ?? null)} aria-label={`Save ${field.name}`}>Save</button>
        </div>}
    </form>
  );
}

/** Key by workspace and task in the drawer: switching teams drops drafts and never re-targets writes. */
export default function CustomTaskFields({ taskId, offline }) {
  const { me, teamId, subscribe } = useStore();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [editError, setEditError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState(null);
  const path = `/task-fields/tasks/${taskId}`;
  const requestSequence = useRef(0);
  const load = useCallback(() => {
    const sequence = ++requestSequence.current;
    setLoadError('');
    return api(path, { teamId }).then(next => {
      if (sequence === requestSequence.current) setData(next);
    }, e => {
      if (sequence !== requestSequence.current) return;
      if (e.reason === 'plan_required') setData(null);
      setLoadError(e.message);
    });
  }, [path, teamId]);
  useEffect(() => {
    if (!offline) load();
    return () => { requestSequence.current += 1; };
  }, [load, offline]);
  useEffect(() => subscribe(message => {
    const taskChange = ['task-fields:values', 'task:updated'].includes(message.type) && message.payload?.id === taskId;
    if (!offline && (message.type === 'task-fields:definitions' || taskChange)) load();
  }), [load, offline, subscribe, taskId]);

  const run = async (request) => {
    setBusy(true);
    setEditError('');
    try {
      const { path, ...options } = request();
      await api(path, { ...options, teamId, retries: 0 });
      await load();
      return true;
    } catch (e) {
      setEditError(e.message);
      return false;
    } finally { setBusy(false); }
  };

  const visible = data?.definitions.filter(field => !field.archived || Object.hasOwn(data.values, field.id)) || [];
  if (data && !visible.length && me.role !== 'admin' && !loadError && !editError) return null;
  return (
    <section className="custom-fields" aria-label="Custom fields">
      <header>
        <div><strong>Custom fields</strong><p>Keep the details your team tracks in one place.</p></div>
        {data && me.role === 'admin' && !offline && <button className="btn ghost sm" type="button" aria-expanded={manage} onClick={() => { setManage(!manage); setEditing(null); setEditError(''); }}>{manage ? 'Done managing' : 'Manage fields'}</button>}
      </header>
      {offline ? <p role="status">Connect to view or edit the latest custom fields.</p> : loadError ?
        <p role="alert">{loadError} <button className="btn ghost sm" onClick={load}>Retry</button></p> : !data ?
          <p role="status">Loading fields…</p> : <>
            {editError && <p className="custom-fields-error" role="alert">{editError}</p>}
            {manage ? <div className="custom-fields-management">
              <p>Fields apply to all tasks in this workspace. Archiving a field keeps its saved values.</p>
              {!!data.definitions.length && <ul>{data.definitions.map(field => <li key={field.id}>
                <div><strong>{field.name}</strong><small>{types[field.type]}{field.archived ? ' · Archived' : ''}</small></div>
                <div className="custom-fields-actions">
                  <button className="btn ghost sm" type="button" aria-label={`Edit field ${field.name}`} disabled={busy} onClick={() => setEditing(field)}>Edit</button>
                  <button className="btn ghost sm" type="button" aria-label={`${field.archived ? 'Restore' : 'Archive'} ${field.name}`} disabled={busy}
                    onClick={() => run(() => ({ path: `${definitionPath}/${field.id}`, method: 'PATCH', body: { archived: !field.archived } }))}>{field.archived ? 'Restore' : 'Archive'}</button>
                </div>
              </li>)}</ul>}
              {editing ? <DefinitionForm key={editing.id || 'new'} definition={editing.id ? editing : null} run={run} busy={busy} onDone={() => setEditing(null)} /> :
                <button className="btn sm" type="button" onClick={() => setEditing({})}>New field</button>}
            </div> : (visible.length ?
              <div className="custom-fields-values">{visible.map(field => <FieldValue key={field.id} field={field} value={data.values[field.id]} canEdit={data.can_edit} busy={busy}
                save={(id, value) => run(() => ({ path: `${path}/${id}`, method: 'PUT', body: { value } }))} />)}</div>
              : <p>No fields yet. Use Manage fields to add one.</p>)}
          </>}
    </section>
  );
}
