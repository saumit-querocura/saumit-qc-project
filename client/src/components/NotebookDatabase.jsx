// A notebook database: rows are pages with properties, seen as a table, board, list, gallery or calendar.
// Each view keeps its own filters, sorts, grouping and hidden properties. Edits save as you go and show up
// for everyone with the notebook open.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { Avatar, Icon } from './ui.jsx';
import {
  COLORS, COMPUTED, GROUPABLE, HAS_OPTIONS, OP_LABELS, PROP_TYPES, SUMMARIES, SUMMARY_LABELS, VIEW_TYPES,
  dayKey, defaultsFor, formatDay, groupRows, monthGrid, moveValue, needsValue, newId, opsFor, propById, rawValue,
  summarise, textOf, typeInfo, viewRows,
} from '../notebook-db.js';
import './notebook-database.css';

const viewKey = (id) => `qc.ndb.view.${id}`;
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/** Save a database's schema: optimistic, batched, and the server's cleaned copy wins. */
function useDatabase(page) {
  const { subscribe, toast, me } = useStore();
  const [schema, setSchemaState] = useState(page.schema);
  const [rows, setRows] = useState(page.rows || []);
  const pendingSchema = useRef(null);
  const timer = useRef(null);
  const busy = useRef(0);
  const reload = useCallback(() => api(`/pages/${page.id}`).then((p) => {
    if (pendingSchema.current) return;
    setSchemaState(p.schema); setRows(p.rows || []);
  }).catch(() => {}), [page.id]);
  const flushSchema = useCallback(async () => {
    clearTimeout(timer.current);
    const next = pendingSchema.current;
    if (!next) return;
    pendingSchema.current = null;
    busy.current++;
    try { const out = await api(`/pages/${page.id}`, { method: 'PATCH', body: { schema: next } }); if (!pendingSchema.current) setSchemaState(out.schema); } catch (e) { toast(e.message, 'error'); reload(); } finally { busy.current--; }
  }, [page.id, toast, reload]);
  const saveSchema = useCallback((next) => {
    setSchemaState(next);
    pendingSchema.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flushSchema, 450);
  }, [flushSchema]);
  useEffect(() => () => { flushSchema(); }, [flushSchema]);
  // Someone else changed a row or the schema
  useEffect(() => {
    let t;
    const off = subscribe((m) => {
      const hit = (m.type === 'notebook:db' && m.payload?.id === page.id) || (m.type === 'notebook:page' && m.payload?.row_of === page.id);
      if (!hit || m.payload?.by === me?.id || busy.current) return;
      clearTimeout(t); t = setTimeout(reload, 300);
    });
    return () => { off(); clearTimeout(t); };
  }, [subscribe, page.id, me?.id, reload]);
  const patchRow = useCallback(async (row, body) => {
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, ...(body.title !== undefined ? { title: body.title } : {}), ...(body.icon !== undefined ? { icon: body.icon } : {}), props: body.props ? { ...r.props, ...body.props } : r.props } : r)));
    busy.current++;
    try {
      const out = await api(`/pages/${row.id}`, { method: 'PATCH', body });
      setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, props: out.props, title: out.title, icon: out.icon, updated_at: out.updated_at, updated_by: out.updated_by } : r)));
    } catch (e) { toast(e.message, 'error'); reload(); } finally { busy.current--; }
  }, [toast, reload]);
  const addRow = useCallback(async (body = {}) => {
    busy.current++;
    try {
      const r = await api(`/pages/${page.id}/rows`, { method: 'POST', body });
      setRows((rs) => {
        if (!body.after_id) return [...rs, r];
        const i = rs.findIndex((x) => x.id === body.after_id);
        return [...rs.slice(0, i + 1), r, ...rs.slice(i + 1)];
      });
      return r;
    } catch (e) { toast(e.message, 'error'); return null; } finally { busy.current--; }
  }, [page.id, toast]);
  const removeRow = useCallback(async (row) => {
    setRows((rs) => rs.filter((r) => r.id !== row.id));
    busy.current++;
    try { await api(`/pages/${row.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, 'error'); reload(); } finally { busy.current--; }
  }, [toast, reload]);
  const reorder = useCallback(async (ids) => {
    const pos = new Map(ids.map((id, i) => [id, i + 1]));
    setRows((rs) => rs.map((r) => (pos.has(r.id) ? { ...r, position: pos.get(r.id) } : r)).sort((a, b) => a.position - b.position));
    busy.current++;
    try { await api(`/pages/${page.id}/rows/order`, { method: 'POST', body: { ids } }); } catch (e) { toast(e.message, 'error'); } finally { busy.current--; }
  }, [page.id, toast]);
  return { schema, rows, saveSchema, patchRow, addRow, removeRow, reorder, reload };
}

// ---- small pieces used everywhere ------------------------------------------------------------

/** A floating panel next to an element; closes on Escape or a click outside. */
export function Pop({ anchor, onClose, children, className = '', width = 280, align = 'start' }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor?.getBoundingClientRect?.();
      if (!r) return;
      const h = ref.current?.offsetHeight || 200;
      const w = Math.min(width, window.innerWidth - 16);
      let left = align === 'end' ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let top = r.bottom + 4;
      if (top + h > window.innerHeight - 8 && r.top - h - 4 > 8) top = r.top - h - 4;
      setPos({ left, top: Math.max(8, Math.min(top, window.innerHeight - Math.min(h, window.innerHeight - 16) - 8)), width: w });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { ro.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [anchor, width, align]);
  useEffect(() => {
    const down = (e) => { if (ref.current && !ref.current.contains(e.target) && !anchor?.contains?.(e.target) && !e.target.closest?.('.ndb-pop')) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); anchor?.focus?.(); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className={`ndb-pop ${className}`} role="dialog" style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: 'hidden', left: 0, top: 0, width }}>{children}</div>,
    document.body,
  );
}

export function OptionChip({ option, onRemove }) {
  if (!option) return null;
  return <span className={`ndb-chip c-${option.color || 'grey'}`}>{option.name}{onRemove && <button type="button" aria-label={`Remove ${option.name}`} onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button>}</span>;
}

function PersonChips({ ids, users }) {
  return <span className="ndb-people">{ids.map((u) => users[u] ? <span key={u} className="ndb-person"><Avatar user={users[u]} size={18} />{users[u].name.split(' ')[0]}</span> : null)}</span>;
}

/** A property value as read-only text and chips (cards, lists, calendar). */
export function ValueView({ row, prop, users, compact }) {
  const v = rawValue(row, prop);
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (prop.type) {
    case 'select': case 'status': return <OptionChip option={prop.options?.find((o) => o.id === v)} />;
    case 'multi_select': return <span className="ndb-chips">{v.map((o) => <OptionChip key={o} option={prop.options?.find((x) => x.id === o)} />)}</span>;
    case 'person': case 'created_by': case 'edited_by': return <PersonChips ids={Array.isArray(v) ? v : [v]} users={users} />;
    case 'checkbox': return v ? <span className="ndb-check-on" aria-label={`${prop.name}: yes`}>✓ {compact ? prop.name : ''}</span> : null;
    case 'url': return <a className="ndb-link" href={v} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>{String(v).replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)}</a>;
    case 'email': return <a className="ndb-link" href={`mailto:${v}`} onClick={(e) => e.stopPropagation()}>{v}</a>;
    case 'phone': return <a className="ndb-link" href={`tel:${v}`} onClick={(e) => e.stopPropagation()}>{v}</a>;
    default: return <span className="ndb-text">{textOf(row, prop, users)}</span>;
  }
}

/** Pick options for a select, status or multi-select; type to find or make a new option. */
function OptionPicker({ prop, value, onChange, onAddOption, canEditSchema }) {
  const [q, setQ] = useState('');
  const multi = prop.type === 'multi_select';
  const chosen = multi ? (value || []) : value ? [value] : [];
  const list = (prop.options || []).filter((o) => o.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  const exact = (prop.options || []).some((o) => o.name.toLocaleLowerCase() === q.trim().toLocaleLowerCase());
  const pick = (id) => {
    if (multi) onChange(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
    else onChange(chosen[0] === id ? null : id);
  };
  const create = () => {
    const name = q.trim();
    if (!name || exact || !canEditSchema) return;
    const o = { id: newId('o'), name, color: COLORS[((prop.options || []).length + 3) % COLORS.length] };
    onAddOption(o);
    pick(o.id);
    setQ('');
  };
  return (
    <div className="ndb-picker">
      <div className="ndb-picker-chosen">
        {chosen.map((id) => <OptionChip key={id} option={prop.options?.find((o) => o.id === id)} onRemove={() => pick(id)} />)}
        <input autoFocus className="ndb-picker-input" placeholder={canEditSchema ? 'Find or make an option…' : 'Find an option…'} value={q}
          onChange={(e) => setQ(e.target.value)} aria-label={`${prop.name} options`}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list.length && (exact || !canEditSchema || list.length === 1 && q)) pick(list.find((o) => o.name.toLocaleLowerCase() === q.trim().toLocaleLowerCase())?.id || list[0].id); else create(); } }} />
      </div>
      <div className="ndb-picker-list" role="listbox" aria-multiselectable={multi}>
        {list.map((o) => (
          <button key={o.id} type="button" role="option" aria-selected={chosen.includes(o.id)} className={chosen.includes(o.id) ? 'on' : ''} onClick={() => pick(o.id)}>
            <OptionChip option={o} />{chosen.includes(o.id) && <Icon name="check" size={13} />}
          </button>
        ))}
        {q.trim() && !exact && canEditSchema && <button type="button" className="ndb-picker-new" onClick={create}>Make <OptionChip option={{ name: q.trim(), color: COLORS[((prop.options || []).length + 3) % COLORS.length] }} /></button>}
        {!list.length && !q.trim() && <p className="hint">No options yet. Type to make one.</p>}
      </div>
    </div>
  );
}

function PersonPicker({ value, onChange }) {
  const { userList, users } = useStore();
  const [q, setQ] = useState('');
  const chosen = (Array.isArray(value) ? value : value ? [value] : []).map(Number);
  const list = userList.filter((u) => u.active && u.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  return (
    <div className="ndb-picker">
      <div className="ndb-picker-chosen">
        {chosen.map((u) => users[u] && <span key={u} className="ndb-person"><Avatar user={users[u]} size={18} />{users[u].name.split(' ')[0]}<button type="button" aria-label={`Remove ${users[u].name}`} onClick={() => onChange(chosen.filter((x) => x !== u))}>×</button></span>)}
        <input autoFocus className="ndb-picker-input" placeholder="Find a person…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a person" />
      </div>
      <div className="ndb-picker-list" role="listbox" aria-multiselectable>
        {list.map((u) => (
          <button key={u.id} type="button" role="option" aria-selected={chosen.includes(u.id)} className={chosen.includes(u.id) ? 'on' : ''}
            onClick={() => onChange(chosen.includes(u.id) ? chosen.filter((x) => x !== u.id) : [...chosen, u.id])}>
            <Avatar user={u} size={20} /><span>{u.name}</span>{chosen.includes(u.id) && <Icon name="check" size={13} />}
          </button>
        ))}
        {!list.length && <p className="hint">Nobody matches.</p>}
      </div>
    </div>
  );
}

function DatePicker({ value, onChange }) {
  const [withTime, setWithTime] = useState(String(value || '').includes('T'));
  const day = String(value || '').slice(0, 10);
  const time = String(value || '').slice(11, 16);
  const today = dayKey(new Date());
  const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayKey(d); };
  return (
    <div className="ndb-datepick">
      <input type="date" className="input sm" autoFocus value={day} onChange={(e) => onChange(e.target.value ? `${e.target.value}${withTime && time ? `T${time}` : ''}` : null)} aria-label="Date" />
      {withTime && <input type="time" className="input sm" value={time} onChange={(e) => onChange(`${day || today}${e.target.value ? `T${e.target.value}` : ''}`)} aria-label="Time" />}
      <div className="ndb-datepick-quick">
        <button type="button" onClick={() => onChange(today)}>Today</button>
        <button type="button" onClick={() => onChange(shift(1))}>Tomorrow</button>
        <button type="button" onClick={() => onChange(shift(7))}>Next week</button>
      </div>
      <label className="ndb-check-row"><input type="checkbox" checked={withTime} onChange={(e) => { setWithTime(e.target.checked); if (!e.target.checked && day) onChange(day); }} /> Include a time</label>
      {value && <button type="button" className="btn sm ghost" onClick={() => onChange(null)}>Clear date</button>}
    </div>
  );
}

/**
 * One editable value: plain inputs for text-like values, a picker in a pop-up for the rest.
 * Used in table cells and in a row page's property list.
 */
export function ValueEdit({ row, prop, canEdit, onSet, onAddOption, canEditSchema, users, cell }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const v = rawValue(row, prop);
  const [draft, setDraft] = useState(v ?? '');
  useEffect(() => { setDraft(v ?? ''); }, [v]);
  if (COMPUTED.has(prop.type) || !canEdit) {
    return <span className={`ndb-value ro ${cell ? 'cell' : ''}`}>{prop.type === 'checkbox' ? <input type="checkbox" checked={!!v} disabled aria-label={prop.name} /> : <ValueView row={row} prop={prop} users={users} />}</span>;
  }
  if (prop.type === 'checkbox') {
    return <span className={`ndb-value ${cell ? 'cell' : ''}`}><input type="checkbox" className="ndb-checkbox" checked={!!v} onChange={(e) => onSet(e.target.checked)} aria-label={prop.name} /></span>;
  }
  if (['text', 'number', 'url', 'email', 'phone'].includes(prop.type)) {
    const commit = () => { const next = prop.type === 'number' ? (draft === '' ? null : Number(draft)) : String(draft).trim() || null; if (next !== (v ?? null)) onSet(next); };
    return (
      <span className={`ndb-value text ${cell ? 'cell' : ''}`}>
        <input className="ndb-input" type={prop.type === 'number' ? 'number' : prop.type === 'email' ? 'email' : prop.type === 'url' ? 'url' : prop.type === 'phone' ? 'tel' : 'text'}
          value={draft} placeholder={cell ? '' : 'Empty'} aria-label={prop.name}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { setDraft(v ?? ''); e.currentTarget.blur(); } }} />
        {v && ['url', 'email', 'phone'].includes(prop.type) && <a className="ndb-open-link" href={prop.type === 'url' ? v : prop.type === 'email' ? `mailto:${v}` : `tel:${v}`} target="_blank" rel="noreferrer noopener" aria-label={`Open ${prop.name}`} title="Open"><Icon name="link" size={12} /></a>}
      </span>
    );
  }
  return (
    <>
      <button ref={btn} type="button" className={`ndb-value pick ${cell ? 'cell' : ''} ${v == null || (Array.isArray(v) && !v.length) ? 'empty' : ''}`} onClick={() => setOpen(true)} aria-label={`${prop.name}: ${textOf(row, prop, users) || 'empty'}`} aria-haspopup="dialog">
        {v == null || (Array.isArray(v) && !v.length) ? (cell ? '' : <span className="ndb-empty">Empty</span>) : <ValueView row={row} prop={prop} users={users} />}
      </button>
      {open && (
        <Pop anchor={btn.current} onClose={() => setOpen(false)} width={prop.type === 'date' ? 260 : 290}>
          {prop.type === 'person' ? <PersonPicker value={v} onChange={onSet} />
            : prop.type === 'date' ? <DatePicker value={v} onChange={(x) => { onSet(x); }} />
              : <OptionPicker prop={prop} value={v} canEditSchema={canEditSchema} onAddOption={onAddOption} onChange={(x) => { onSet(x); if (prop.type !== 'multi_select') setOpen(false); }} />}
        </Pop>
      )}
    </>
  );
}

// ---- editing properties ----------------------------------------------------------------------

function OptionsEditor({ prop, onChange }) {
  const opts = prop.options || [];
  const set = (i, patch) => onChange(opts.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const [dragging, setDragging] = useState(null);
  return (
    <div className="ndb-options-edit">
      <div className="ndb-sub">Options</div>
      {opts.map((o, i) => (
        <div key={o.id} className="ndb-option-row" draggable onDragStart={() => setDragging(i)} onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (dragging == null || dragging === i) return; const next = [...opts]; const [x] = next.splice(dragging, 1); next.splice(i, 0, x); onChange(next); setDragging(null); }}>
          <span className="ndb-grip" aria-hidden="true"><Icon name="grip" size={12} /></span>
          <input className="ndb-input" value={o.name} aria-label="Option name" onChange={(e) => set(i, { name: e.target.value })} />
          <span className="ndb-swatches" role="radiogroup" aria-label={`${o.name} colour`}>
            {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={o.color === c} aria-label={c} title={c} className={`ndb-swatch c-${c} ${o.color === c ? 'on' : ''}`} onClick={() => set(i, { color: c })} />)}
          </span>
          <button type="button" className="icon-btn" aria-label={`Delete ${o.name}`} onClick={() => onChange(opts.filter((_, j) => j !== i))}><Icon name="trash" size={13} /></button>
        </div>
      ))}
      <button type="button" className="btn sm ghost" onClick={() => onChange([...opts, { id: newId('o'), name: `Option ${opts.length + 1}`, color: COLORS[(opts.length + 3) % COLORS.length] }])}><Icon name="plus" size={12} /> Add an option</button>
    </div>
  );
}

/** Everything about one property: name, type, options, and quick actions for the current view. */
function PropMenu({ prop, schema, view, saveSchema, updateView, onClose, onFilter }) {
  const isTitle = prop.id === 'title';
  const [name, setName] = useState(prop.name);
  const setProp = (patch) => saveSchema({ ...schema, props: schema.props.map((p) => (p.id === prop.id ? { ...p, ...patch } : p)) });
  const changeType = (type) => {
    const patch = { type };
    if (HAS_OPTIONS.has(type) && !prop.options) patch.options = [];
    setProp(patch);
  };
  return (
    <div className="ndb-propmenu">
      {!isTitle && <>
        <input className="input sm" autoFocus value={name} aria-label="Property name" maxLength={60}
          onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== prop.name && setProp({ name: name.trim() })}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <label className="ndb-field">Type
          <select className="select sm" value={prop.type} onChange={(e) => changeType(e.target.value)}>
            {PROP_TYPES.map((t) => <option key={t.type} value={t.type}>{t.icon} {t.label}</option>)}
          </select>
        </label>
        {prop.type === 'number' && <label className="ndb-field">Show as
          <select className="select sm" value={prop.format || 'plain'} onChange={(e) => setProp({ format: e.target.value })}>
            <option value="plain">Number</option><option value="currency">Money</option><option value="percent">Percent</option>
          </select></label>}
        {HAS_OPTIONS.has(prop.type) && <OptionsEditor prop={prop} onChange={(options) => setProp({ options })} />}
        <hr />
      </>}
      <button type="button" className="ndb-menu-item" onClick={() => { updateView({ sorts: [{ prop: prop.id, dir: 'asc' }] }); onClose(); }}>↑ Sort ascending</button>
      <button type="button" className="ndb-menu-item" onClick={() => { updateView({ sorts: [{ prop: prop.id, dir: 'desc' }] }); onClose(); }}>↓ Sort descending</button>
      <button type="button" className="ndb-menu-item" onClick={() => { onClose(); onFilter(prop.id); }}><Icon name="search" size={13} /> Filter by this</button>
      {!isTitle && <>
        <button type="button" className="ndb-menu-item" onClick={() => { updateView({ hidden: [...new Set([...(view.hidden || []), prop.id])] }); onClose(); }}><Icon name="close" size={13} /> Hide in this view</button>
        <button type="button" className="ndb-menu-item" onClick={() => {
          const copy = { ...structuredClone(prop), id: newId('p'), name: `${prop.name} copy` };
          const i = schema.props.findIndex((p) => p.id === prop.id);
          saveSchema({ ...schema, props: [...schema.props.slice(0, i + 1), copy, ...schema.props.slice(i + 1)] }); onClose();
        }}><Icon name="copy" size={13} /> Duplicate property</button>
        <button type="button" className="ndb-menu-item danger" onClick={() => {
          if (!window.confirm(`Delete the property “${prop.name}”? Its values in every row are removed.`)) return;
          saveSchema({ ...schema, props: schema.props.filter((p) => p.id !== prop.id) }); onClose();
        }}><Icon name="trash" size={13} /> Delete property</button>
      </>}
    </div>
  );
}

function NewPropMenu({ schema, saveSchema, onClose, view, updateView }) {
  const [name, setName] = useState('');
  const add = (type) => {
    const p = { id: newId('p'), name: name.trim() || typeInfo(type).label, type, ...(HAS_OPTIONS.has(type) ? { options: type === 'status' ? [{ id: 'todo', name: 'Not started', color: 'grey' }, { id: 'doing', name: 'In progress', color: 'blue' }, { id: 'done', name: 'Done', color: 'green' }] : [] } : {}) };
    saveSchema({ ...schema, props: [...schema.props, p] });
    if (view?.hidden?.includes(p.id)) updateView({ hidden: view.hidden.filter((h) => h !== p.id) });
    onClose();
  };
  return (
    <div className="ndb-propmenu">
      <input className="input sm" autoFocus placeholder="Property name" value={name} onChange={(e) => setName(e.target.value)} aria-label="New property name" maxLength={60} />
      <div className="ndb-sub">Type</div>
      <div className="ndb-type-grid">
        {PROP_TYPES.map((t) => <button key={t.type} type="button" onClick={() => add(t.type)}><span aria-hidden="true">{t.icon}</span>{t.label}</button>)}
      </div>
    </div>
  );
}

// ---- view settings: filter, sort, group, properties --------------------------------------------

function FilterValue({ prop, rule, onChange }) {
  const { userList } = useStore();
  if (!needsValue(rule.op)) return null;
  if (HAS_OPTIONS.has(prop.type)) {
    return <select className="select sm" value={rule.value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Value">
      <option value="">Choose…</option>{(prop.options || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>;
  }
  if (['person', 'created_by', 'edited_by'].includes(prop.type)) {
    return <select className="select sm" value={rule.value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Value">
      <option value="">Choose…</option><option value="me">Me (whoever is looking)</option>
      {userList.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </select>;
  }
  if (['date', 'created_time', 'edited_time'].includes(prop.type)) return <input type="date" className="input sm" value={rule.value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Value" />;
  return <input className="input sm" type={prop.type === 'number' ? 'number' : 'text'} value={rule.value ?? ''} placeholder="Value" onChange={(e) => onChange(e.target.value)} aria-label="Value" />;
}

function FilterMenu({ schema, view, updateView }) {
  const props = [propById(schema, 'title'), ...schema.props];
  const rules = view.filters || [];
  const set = (filters) => updateView({ filters });
  const add = () => { const p = props[1] || props[0]; set([...rules, { prop: p.id, op: opsFor(p.type)[0] }]); };
  return (
    <div className="ndb-rules">
      <div className="ndb-sub">Show rows where…</div>
      {rules.map((r, i) => {
        const p = propById(schema, r.prop);
        if (!p) return null;
        return (
          <div className="ndb-rule" key={i}>
            {i === 0 ? <span className="ndb-rule-join">Where</span> : i === 1
              ? <select className="select sm ndb-rule-join" value={view.filter_mode || 'and'} onChange={(e) => updateView({ filter_mode: e.target.value })} aria-label="Match all or any"><option value="and">And</option><option value="or">Or</option></select>
              : <span className="ndb-rule-join">{view.filter_mode === 'or' ? 'Or' : 'And'}</span>}
            <select className="select sm" value={r.prop} aria-label="Property" onChange={(e) => { const np = propById(schema, e.target.value); set(rules.map((x, j) => (j === i ? { prop: np.id, op: opsFor(np.type)[0] } : x))); }}>
              {props.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <select className="select sm" value={r.op} aria-label="Condition" onChange={(e) => set(rules.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))}>
              {opsFor(p.type === 'title' ? 'text' : p.type).map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
            </select>
            <FilterValue prop={p} rule={r} onChange={(value) => set(rules.map((x, j) => (j === i ? { ...x, value } : x)))} />
            <button type="button" className="icon-btn" aria-label="Remove this filter" onClick={() => set(rules.filter((_, j) => j !== i))}><Icon name="close" size={12} /></button>
          </div>
        );
      })}
      {!rules.length && <p className="hint">No filters: every row shows.</p>}
      <button type="button" className="btn sm ghost" onClick={add}><Icon name="plus" size={12} /> Add a filter</button>
    </div>
  );
}

function SortMenu({ schema, view, updateView }) {
  const props = [propById(schema, 'title'), ...schema.props];
  const sorts = view.sorts || [];
  const set = (s) => updateView({ sorts: s });
  return (
    <div className="ndb-rules">
      <div className="ndb-sub">Sort by</div>
      {sorts.map((s, i) => (
        <div className="ndb-rule" key={i}>
          <select className="select sm" value={s.prop} aria-label="Property" onChange={(e) => set(sorts.map((x, j) => (j === i ? { ...x, prop: e.target.value } : x)))}>
            {props.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <select className="select sm" value={s.dir} aria-label="Direction" onChange={(e) => set(sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value } : x)))}>
            <option value="asc">Ascending</option><option value="desc">Descending</option>
          </select>
          <button type="button" className="icon-btn" aria-label="Remove this sort" onClick={() => set(sorts.filter((_, j) => j !== i))}><Icon name="close" size={12} /></button>
        </div>
      ))}
      {!sorts.length && <p className="hint">Rows are in your own order. Drag them to rearrange.</p>}
      {sorts.length < 5 && <button type="button" className="btn sm ghost" onClick={() => set([...sorts, { prop: props.find((p) => !sorts.some((s) => s.prop === p.id))?.id || 'title', dir: 'asc' }])}><Icon name="plus" size={12} /> Add a sort</button>}
    </div>
  );
}

function PropsMenu({ schema, view, updateView, saveSchema, onNewProp }) {
  const hidden = new Set(view.hidden || []);
  const [dragging, setDragging] = useState(null);
  return (
    <div className="ndb-rules">
      <div className="ndb-sub">Properties in this view</div>
      {schema.props.map((p, i) => (
        <label key={p.id} className="ndb-prop-toggle" draggable onDragStart={() => setDragging(i)} onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (dragging == null || dragging === i) return; const next = [...schema.props]; const [x] = next.splice(dragging, 1); next.splice(i, 0, x); saveSchema({ ...schema, props: next }); setDragging(null); }}>
          <span className="ndb-grip" aria-hidden="true"><Icon name="grip" size={12} /></span>
          <span className="ndb-type-ico" aria-hidden="true">{typeInfo(p.type).icon}</span>
          <span className="grow">{p.name}</span>
          <input type="checkbox" role="switch" checked={!hidden.has(p.id)} aria-label={`Show ${p.name}`}
            onChange={(e) => updateView({ hidden: e.target.checked ? [...hidden].filter((h) => h !== p.id) : [...hidden, p.id] })} />
        </label>
      ))}
      <div className="ndb-row-btns">
        <button type="button" className="btn sm ghost" onClick={() => updateView({ hidden: [] })}>Show all</button>
        <button type="button" className="btn sm ghost" onClick={() => updateView({ hidden: schema.props.map((p) => p.id) })}>Hide all</button>
        <button type="button" className="btn sm" onClick={onNewProp}><Icon name="plus" size={12} /> New property</button>
      </div>
    </div>
  );
}

function ViewMenu({ schema, view, saveSchema, updateView, onClose, setViewId }) {
  const [name, setName] = useState(view.name);
  const dateProps = schema.props.filter((p) => ['date', 'created_time', 'edited_time'].includes(p.type));
  const groupProps = schema.props.filter((p) => GROUPABLE.has(p.type));
  return (
    <div className="ndb-propmenu">
      <input className="input sm" autoFocus value={name} aria-label="View name" maxLength={40} onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name !== view.name && updateView({ name: name.trim() })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <div className="ndb-sub">Layout</div>
      <div className="ndb-layouts">
        {VIEW_TYPES.map((t) => <button key={t.type} type="button" className={view.type === t.type ? 'on' : ''} aria-pressed={view.type === t.type}
          onClick={() => updateView({ type: t.type, ...(t.type === 'board' && !view.group_by && groupProps[0] ? { group_by: groupProps[0].id } : {}), ...(t.type === 'calendar' && !view.date_prop && dateProps[0] ? { date_prop: dateProps[0].id } : {}) })}>
          <span aria-hidden="true">{t.icon}</span>{t.label}</button>)}
      </div>
      {(view.type === 'board' || view.type === 'table' || view.type === 'list') && <label className="ndb-field">Group by
        <select className="select sm" value={view.group_by || ''} onChange={(e) => updateView({ group_by: e.target.value || undefined })}>
          {view.type !== 'board' && <option value="">No grouping</option>}
          {groupProps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>}
      {view.type === 'calendar' && <label className="ndb-field">Show on dates from
        <select className="select sm" value={view.date_prop || ''} onChange={(e) => updateView({ date_prop: e.target.value })}>
          {dateProps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>}
      {(view.type === 'gallery' || view.type === 'board') && <label className="ndb-field">Card size
        <select className="select sm" value={view.card_size || 'm'} onChange={(e) => updateView({ card_size: e.target.value })}>
          <option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option>
        </select></label>}
      {view.type === 'table' && <label className="ndb-check-row"><input type="checkbox" checked={!!view.wrap} onChange={(e) => updateView({ wrap: e.target.checked })} /> Wrap long text</label>}
      <hr />
      <button type="button" className="ndb-menu-item" onClick={() => {
        const copy = { ...structuredClone(view), id: newId('v'), name: `${view.name} copy` };
        saveSchema({ ...schema, views: [...schema.views, copy] }); setViewId(copy.id); onClose();
      }}><Icon name="copy" size={13} /> Duplicate view</button>
      {schema.views.length > 1 && <button type="button" className="ndb-menu-item danger" onClick={() => {
        saveSchema({ ...schema, views: schema.views.filter((v) => v.id !== view.id) }); setViewId(schema.views.find((v) => v.id !== view.id).id); onClose();
      }}><Icon name="trash" size={13} /> Delete view</button>}
    </div>
  );
}

// ---- the database ----------------------------------------------------------------------------

export default function DatabaseView({ page, canEdit, openRow }) {
  const { users, me } = useStore();
  const { schema, rows, saveSchema, patchRow, addRow, removeRow, reorder } = useDatabase(page);
  const [viewId, setViewIdState] = useState(() => recall(viewKey(page.id)) || page.schema.views[0]?.id);
  const view = schema.views.find((v) => v.id === viewId) || schema.views[0];
  const setViewId = (id) => { setViewIdState(id); remember(viewKey(page.id), id); };
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [menu, setMenu] = useState(null); // { kind, anchor, prop? }
  const close = useCallback(() => setMenu(null), []);
  const at = (kind, extra = {}) => (e) => setMenu({ kind, anchor: e.currentTarget, ...extra });
  const updateView = (patch) => saveSchema({ ...schema, views: schema.views.map((v) => (v.id === view.id ? { ...v, ...patch } : v)) });
  const addOption = (prop) => (o) => saveSchema({ ...schema, props: schema.props.map((p) => (p.id === prop.id ? { ...p, options: [...(p.options || []), o] } : p)) });
  const shown = useMemo(() => viewRows(rows, view, schema, { me: me?.id, users, search }), [rows, view, schema, me?.id, users, search]);
  const visible = schema.props.filter((p) => !(view.hidden || []).includes(p.id));
  const setValue = (row, prop, value) => patchRow(row, { props: { [prop.id]: value } });
  const newRow = async ({ group, after, title = '', open = false, extra = {} } = {}) => {
    const r = await addRow({ title, props: { ...defaultsFor(view, schema, group, me?.id), ...extra }, ...(after ? { after_id: after } : {}) });
    if (r && open) openRow(r.id);
    return r;
  };
  const addView = (type) => {
    const dateProp = schema.props.find((p) => p.type === 'date');
    const groupProp = schema.props.find((p) => p.type === 'status') || schema.props.find((p) => GROUPABLE.has(p.type));
    const v = { id: newId('v'), name: VIEW_TYPES.find((t) => t.type === type).label, type, filters: [], sorts: [], hidden: [],
      ...(type === 'board' && groupProp ? { group_by: groupProp.id } : {}), ...(type === 'calendar' && dateProp ? { date_prop: dateProp.id } : {}) };
    saveSchema({ ...schema, views: [...schema.views, v] });
    setViewId(v.id); close();
  };
  const ctx = { schema, view, rows: shown, allRows: rows, users, canEdit, setValue, patchRow, removeRow, reorder, newRow, openRow, saveSchema, updateView, addOption, visible, at, menu, setMenu, me };
  const filterCount = (view.filters || []).length;
  const Body = { table: TableView, board: BoardView, list: ListView, gallery: GalleryView, calendar: CalendarView }[view.type] || TableView;
  return (
    <section className="ndb" aria-label={`${page.title || 'Database'} database`}>
      <div className="ndb-bar">
        <div className="ndb-tabs" role="tablist" aria-label="Views">
          {schema.views.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={v.id === view.id} className={`ndb-tab ${v.id === view.id ? 'on' : ''}`}
              onClick={(e) => { if (v.id === view.id && canEdit) at('view')(e); else setViewId(v.id); }}
              onDoubleClick={(e) => canEdit && at('view')(e)}>
              <span aria-hidden="true">{VIEW_TYPES.find((t) => t.type === v.type)?.icon}</span>{v.name}
              {v.id === view.id && canEdit && <Icon name="down" size={10} />}
            </button>
          ))}
          {canEdit && <button type="button" className="ndb-tab add" aria-label="Add a view" title="Add a view" onClick={at('addview')}><Icon name="plus" size={13} /></button>}
        </div>
        <div className="ndb-tools">
          {searchOpen || search ? <input className="input sm ndb-search" autoFocus placeholder="Search rows…" value={search} aria-label="Search rows"
            onChange={(e) => setSearch(e.target.value)} onBlur={() => !search && setSearchOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape') { setSearch(''); setSearchOpen(false); } }} />
            : <button type="button" className="ndb-tool" onClick={() => setSearchOpen(true)} aria-label="Search rows" title="Search"><Icon name="search" size={15} /></button>}
          <button type="button" className={`ndb-tool ${filterCount ? 'active' : ''}`} onClick={at('filter')} aria-label={`Filter${filterCount ? ` (${filterCount})` : ''}`}>
            <Icon name="flag" size={14} /><span>Filter{filterCount ? ` · ${filterCount}` : ''}</span></button>
          <button type="button" className={`ndb-tool ${(view.sorts || []).length ? 'active' : ''}`} onClick={at('sort')} aria-label="Sort"><span aria-hidden="true">⇅</span><span>Sort{(view.sorts || []).length ? ` · ${view.sorts.length}` : ''}</span></button>
          <button type="button" className="ndb-tool" onClick={at('props')} aria-label="Properties"><Icon name="list" size={14} /><span>Properties</span></button>
          {canEdit && <button type="button" className="btn sm primary ndb-new" onClick={() => newRow({ open: true })}><Icon name="plus" size={13} /> New</button>}
        </div>
      </div>
      {filterCount > 0 && (
        <div className="ndb-active-filters">
          {view.filters.map((r, i) => {
            const p = propById(schema, r.prop);
            if (!p) return null;
            const val = !needsValue(r.op) ? '' : HAS_OPTIONS.has(p.type) ? p.options?.find((o) => o.id === r.value)?.name : r.value === 'me' ? 'me' : ['person', 'created_by', 'edited_by'].includes(p.type) ? users[r.value]?.name : ['date', 'created_time', 'edited_time'].includes(p.type) ? formatDay(r.value) : r.value;
            return <button key={i} type="button" className="ndb-filter-chip" onClick={at('filter')}>{p.name} {OP_LABELS[r.op]} {val ? <b>{val}</b> : null}</button>;
          })}
          {canEdit && <button type="button" className="ndb-filter-clear" onClick={() => updateView({ filters: [] })}>Clear</button>}
        </div>
      )}
      <div className={`ndb-body ndb-${view.type}`}>
        <Body {...ctx} />
      </div>
      <p className="ndb-count" aria-live="polite">{shown.length === rows.length ? `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}` : `${shown.length} of ${rows.length} rows`}</p>

      {menu?.kind === 'filter' && <Pop anchor={menu.anchor} onClose={close} width={520}>{canEdit ? <FilterMenu schema={schema} view={view} updateView={updateView} /> : <p className="hint">Only people who can edit this notebook can change filters.</p>}</Pop>}
      {menu?.kind === 'sort' && <Pop anchor={menu.anchor} onClose={close} width={380}>{canEdit ? <SortMenu schema={schema} view={view} updateView={updateView} /> : <p className="hint">Only people who can edit this notebook can change sorting.</p>}</Pop>}
      {menu?.kind === 'props' && <Pop anchor={menu.anchor} onClose={close} width={300} align="end">{canEdit
        ? <PropsMenu schema={schema} view={view} updateView={updateView} saveSchema={saveSchema} onNewProp={() => setMenu({ kind: 'newprop', anchor: menu.anchor })} />
        : <p className="hint">Only people who can edit this notebook can change properties.</p>}</Pop>}
      {menu?.kind === 'newprop' && <Pop anchor={menu.anchor} onClose={close} width={300} align="end"><NewPropMenu schema={schema} saveSchema={saveSchema} onClose={close} view={view} updateView={updateView} /></Pop>}
      {menu?.kind === 'prop' && <Pop anchor={menu.anchor} onClose={close} width={330}>
        <PropMenu prop={menu.prop.id === 'title' ? menu.prop : schema.props.find((p) => p.id === menu.prop.id) || menu.prop} schema={schema} view={view} saveSchema={saveSchema} updateView={updateView} onClose={close}
          onFilter={(pid) => { const p = propById(schema, pid); updateView({ filters: [...(view.filters || []), { prop: pid, op: opsFor(p.type === 'title' ? 'text' : p.type)[0] }] }); setMenu({ kind: 'filter', anchor: menu.anchor }); }} />
      </Pop>}
      {menu?.kind === 'view' && <Pop anchor={menu.anchor} onClose={close} width={300}><ViewMenu schema={schema} view={view} saveSchema={saveSchema} updateView={updateView} onClose={close} setViewId={setViewId} /></Pop>}
      {menu?.kind === 'addview' && <Pop anchor={menu.anchor} onClose={close} width={300}>
        <div className="ndb-sub">Add a view</div>
        <div className="ndb-view-types">{VIEW_TYPES.map((t) => <button key={t.type} type="button" onClick={() => addView(t.type)}><span aria-hidden="true">{t.icon}</span><b>{t.label}</b><small>{t.hint}</small></button>)}</div>
      </Pop>}
    </section>
  );
}

// ---- table -------------------------------------------------------------------------------------

function TitleCell({ row, canEdit, patchRow, openRow, autoFocus, onEnter }) {
  const [t, setT] = useState(row.title || '');
  useEffect(() => { setT(row.title || ''); }, [row.title]);
  return (
    <div className="ndb-title-cell">
      <span className="ndb-row-icon" aria-hidden="true">{row.icon || '📄'}</span>
      {canEdit ? <input className="ndb-input title" value={t} placeholder="Untitled" aria-label="Name" autoFocus={autoFocus}
        onChange={(e) => setT(e.target.value)} onBlur={() => t !== (row.title || '') && patchRow(row, { title: t })}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); onEnter?.(); } }} />
        : <span className="ndb-text">{row.title || 'Untitled'}</span>}
      <button type="button" className="ndb-open" onClick={() => openRow(row.id)} aria-label={`Open ${row.title || 'Untitled'}`}><Icon name="expand" size={12} /> Open</button>
    </div>
  );
}

function TableRows({ rows, ctx, group }) {
  const { visible, canEdit, setValue, patchRow, openRow, users, addOption, removeRow, view, reorder, allRows, newRow } = ctx;
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const sorted = (view.sorts || []).length > 0;
  return (
    <>
      {rows.map((r) => (
        <div key={r.id} role="row" className={`ndb-tr ${over === r.id ? 'drop' : ''}`}
          onDragOver={(e) => { if (drag != null) { e.preventDefault(); setOver(r.id); } }} onDragLeave={() => setOver(null)}
          onDrop={() => {
            setOver(null);
            if (drag == null || drag === r.id) return;
            const ids = allRows.map((x) => x.id).filter((x) => x !== drag);
            ids.splice(ids.indexOf(r.id), 0, drag);
            reorder(ids); setDrag(null);
          }}>
          <div className="ndb-td handle" role="cell">
            {canEdit && !sorted && <span className="ndb-grip" draggable onDragStart={(e) => { setDrag(r.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)} title="Drag to move" aria-hidden="true"><Icon name="grip" size={12} /></span>}
            {canEdit && <button type="button" className="ndb-row-del" aria-label={`Delete ${r.title || 'Untitled'}`} title="Delete row" onClick={() => removeRow(r)}><Icon name="trash" size={12} /></button>}
          </div>
          <div className="ndb-td title" role="cell"><TitleCell row={r} canEdit={canEdit} patchRow={patchRow} openRow={openRow} autoFocus={focusId === r.id}
            onEnter={async () => { if (sorted) return; const n = await newRow({ group, after: r.id }); if (n) setFocusId(n.id); }} /></div>
          {visible.map((p) => (
            <div key={p.id} role="cell" data-col={p.id} className={`ndb-td t-${p.type}`}>
              <ValueEdit cell row={r} prop={p} canEdit={canEdit} users={users} canEditSchema={canEdit} onAddOption={addOption(p)} onSet={(v) => setValue(r, p, v)} />
            </div>
          ))}
          <div className="ndb-td filler" role="cell" />
        </div>
      ))}
      {canEdit && <button type="button" className="ndb-add-row" onClick={async () => { const n = await newRow({ group }); if (n) setFocusId(n.id); }}><Icon name="plus" size={13} /> New</button>}
      {!rows.length && !canEdit && <p className="hint ndb-none">Nothing here.</p>}
    </>
  );
}

function ColumnHeads({ ctx }) {
  const { visible, at, canEdit, schema, saveSchema } = ctx;
  const resize = (p) => (e) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.parentElement;
    const table = th.closest('.ndb-table');
    const start = e.clientX, w0 = th.offsetWidth;
    let w = w0;
    const move = (ev) => { w = Math.max(80, Math.min(600, Math.round(w0 + ev.clientX - start))); table?.style.setProperty('--ndb-cols', columnsFor(visible, { [p.id]: w })); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (w !== w0) saveSchema({ ...schema, props: schema.props.map((x) => (x.id === p.id ? { ...x, width: w } : x)) }); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div role="row" className="ndb-tr head">
      <div className="ndb-th handle" role="columnheader" aria-label="Row actions" />
      <div className="ndb-th title" role="columnheader">
        <button type="button" onClick={at('prop', { prop: propById(schema, 'title') })}><span className="ndb-type-ico" aria-hidden="true">Aa</span>Name</button>
      </div>
      {visible.map((p) => (
        <div key={p.id} role="columnheader" data-col={p.id} className={`ndb-th t-${p.type}`}>
          <button type="button" onClick={canEdit ? at('prop', { prop: p }) : undefined} title={typeInfo(p.type).label}><span className="ndb-type-ico" aria-hidden="true">{typeInfo(p.type).icon}</span>{p.name}</button>
          {canEdit && <span className="ndb-resize" onPointerDown={resize(p)} aria-hidden="true" />}
        </div>
      ))}
      <div className="ndb-th filler" role="columnheader">{canEdit && <button type="button" aria-label="Add a property" title="Add a property" onClick={at('newprop')}><Icon name="plus" size={13} /></button>}</div>
    </div>
  );
}

function Summaries({ rows, ctx }) {
  const { visible, view, updateView, canEdit, users } = ctx;
  const [open, setOpen] = useState(null);
  const sums = view.summaries || {};
  const cells = [{ id: 'title', name: 'Name', type: 'title' }, ...visible];
  if (!canEdit && !Object.keys(sums).length) return null;
  return (
    <div role="row" className="ndb-tr foot">
      <div className="ndb-td handle" role="cell" />
      {cells.map((p) => {
        const how = sums[p.id];
        return (
          <div key={p.id} role="cell" data-col={p.id} className={`ndb-td ${p.id === 'title' ? 'title' : `t-${p.type}`}`}>
            <button type="button" className={`ndb-sum ${how ? 'on' : ''}`} disabled={!canEdit} onClick={(e) => setOpen({ p, anchor: e.currentTarget })}>
              {how ? <><small>{SUMMARY_LABELS[how]}</small> {summarise(rows, p, how, users)}</> : <small>Calculate</small>}
            </button>
          </div>
        );
      })}
      <div className="ndb-td filler" role="cell" />
      {open && <Pop anchor={open.anchor} onClose={() => setOpen(null)} width={200}>
        {SUMMARIES(open.p.type).map((h) => <button key={h} type="button" className={`ndb-menu-item ${(sums[open.p.id] || 'none') === h ? 'on' : ''}`}
          onClick={() => { const next = { ...sums }; if (h === 'none') delete next[open.p.id]; else next[open.p.id] = h; updateView({ summaries: next }); setOpen(null); }}>{SUMMARY_LABELS[h]}</button>)}
      </Pop>}
    </div>
  );
}

function GroupHead({ g, open, toggle, count }) {
  return (
    <button type="button" className="ndb-group-head" aria-expanded={open} onClick={toggle}>
      <Icon name={open ? 'down' : 'chevron'} size={11} />
      {g.user ? <span className="ndb-person">{g.label}</span> : <OptionChip option={{ name: g.label, color: g.color }} />}
      <span className="ndb-group-count">{count}</span>
    </button>
  );
}

const WIDTHS = { title: 280, checkbox: 110, number: 130, date: 160, created_time: 160, edited_time: 160 };
/** The shared grid template for a table: handle, name, each visible property, then a filler. */
export const columnsFor = (visible, override = {}) => ['48px', `${WIDTHS.title}px`, ...visible.map((p) => `${override[p.id] || p.width || WIDTHS[p.type] || 190}px`), 'minmax(44px, 1fr)'].join(' ');

function TableView(ctx) {
  const { rows, view, schema, users, visible } = ctx;
  const groupProp = view.group_by ? propById(schema, view.group_by) : null;
  const [closed, setClosed] = useState({});
  const groups = groupProp ? groupRows(rows, groupProp, users) : null;
  return (
    <div className={`ndb-table-wrap ${view.wrap ? 'wrap' : ''}`}>
      <div className="ndb-table" role="table" aria-label={view.name} style={{ '--ndb-cols': columnsFor(visible) }}>
        <ColumnHeads ctx={ctx} />
        {groups ? groups.map((g) => (
          <div key={g.key} className="ndb-group" role="rowgroup">
            <GroupHead g={g} open={!closed[g.key]} count={g.rows.length} toggle={() => setClosed((c) => ({ ...c, [g.key]: !c[g.key] }))} />
            {!closed[g.key] && <TableRows rows={g.rows} ctx={ctx} group={{ prop: groupProp, key: g.key }} />}
          </div>
        )) : <TableRows rows={rows} ctx={ctx} />}
        <Summaries rows={rows} ctx={ctx} />
      </div>
    </div>
  );
}

// ---- board ------------------------------------------------------------------------------------

function Card({ row, ctx, size = 'm', drag }) {
  const { visible, users, openRow } = ctx;
  const shown = visible.filter((p) => { const v = rawValue(row, p); return !(v == null || v === '' || v === false || (Array.isArray(v) && !v.length)); });
  return (
    <div className={`ndb-card size-${size}`} role="button" tabIndex={0} draggable={!!drag} onDragStart={drag} aria-label={`Open ${row.title || 'Untitled'}`}
      onClick={() => openRow(row.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRow(row.id); } }}>
      <div className="ndb-card-title">{row.icon && <span aria-hidden="true">{row.icon}</span>}<b>{row.title || 'Untitled'}</b></div>
      {shown.length > 0 && <div className="ndb-card-props">{shown.map((p) => <div key={p.id} className="ndb-card-prop" title={p.name}><ValueView row={row} prop={p} users={users} compact /></div>)}</div>}
    </div>
  );
}

function BoardView(ctx) {
  const { rows, view, schema, users, canEdit, setValue, newRow, saveSchema, allRows, reorder } = ctx;
  const groupProp = propById(schema, view.group_by) || schema.props.find((p) => GROUPABLE.has(p.type));
  const [over, setOver] = useState(null);
  const dragging = useRef(null);
  const [adding, setAdding] = useState(null);
  const [newGroup, setNewGroup] = useState('');
  if (!groupProp) {
    return <div className="ndb-empty-state"><b>A board needs something to group by.</b><span>Add a Status or Select property, then pick it here.</span>
      {canEdit && <button type="button" className="btn sm primary" onClick={() => {
        const p = { id: newId('p'), name: 'Status', type: 'status', options: [{ id: 'todo', name: 'Not started', color: 'grey' }, { id: 'doing', name: 'In progress', color: 'blue' }, { id: 'done', name: 'Done', color: 'green' }] };
        saveSchema({ ...schema, props: [...schema.props, p], views: schema.views.map((v) => (v.id === view.id ? { ...v, group_by: p.id } : v)) });
      }}>Add a Status property</button>}</div>;
  }
  const groups = groupRows(rows, groupProp, users);
  const sumProp = Object.keys(view.summaries || {}).map((id) => propById(schema, id)).find(Boolean);
  const dropOn = (g) => (e) => {
    e.preventDefault(); setOver(null);
    const d = dragging.current; dragging.current = null;
    if (!d) return;
    const row = allRows.find((r) => r.id === d.id);
    if (!row) return;
    if (d.from !== g.key) setValue(row, groupProp, moveValue(row, groupProp, d.from, g.key));
    // Dropped on a card: place it just before that card
    const target = e.target.closest?.('[data-row]')?.getAttribute('data-row');
    if (target && Number(target) !== d.id && !(view.sorts || []).length) {
      const ids = allRows.map((r) => r.id).filter((x) => x !== d.id);
      ids.splice(ids.indexOf(Number(target)), 0, d.id);
      reorder(ids);
    }
  };
  return (
    <div className="ndb-board" role="list" aria-label={`Board grouped by ${groupProp.name}`}>
      {groups.map((g) => (
        <section key={g.key} role="listitem" className={`ndb-col ${over === g.key ? 'drop' : ''} c-${g.color || 'grey'}`} aria-label={`${g.label}: ${g.rows.length}`}
          onDragOver={(e) => { if (canEdit && dragging.current) { e.preventDefault(); setOver(g.key); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }} onDrop={dropOn(g)}>
          <header className="ndb-col-head">
            {g.user ? <span className="ndb-person"><Avatar user={users[g.user]} size={18} />{g.label}</span> : <OptionChip option={{ name: g.label, color: g.color }} />}
            <span className="ndb-group-count">{g.rows.length}</span>
            {sumProp && <span className="ndb-col-sum" title={`${SUMMARY_LABELS[view.summaries[sumProp.id]]} of ${sumProp.name}`}>{summarise(g.rows, sumProp, view.summaries[sumProp.id], users)}</span>}
            {canEdit && <button type="button" className="icon-btn" aria-label={`Add to ${g.label}`} onClick={() => setAdding(g.key)}><Icon name="plus" size={12} /></button>}
          </header>
          <div className="ndb-col-cards">
            {g.rows.map((r) => <div key={r.id} data-row={r.id}><Card row={r} ctx={ctx} size={view.card_size} drag={canEdit ? (e) => { dragging.current = { id: r.id, from: g.key }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(r.id)); } : null} /></div>)}
            {adding === g.key && <input className="input sm ndb-quick-add" autoFocus placeholder="Name, then Enter" aria-label={`New in ${g.label}`}
              onBlur={() => setAdding(null)} onKeyDown={async (e) => { if (e.key === 'Escape') setAdding(null); if (e.key === 'Enter') { const t = e.currentTarget.value; e.currentTarget.value = ''; await newRow({ group: { prop: groupProp, key: g.key }, title: t }); } }} />}
            {canEdit && adding !== g.key && <button type="button" className="ndb-add-card" onClick={() => setAdding(g.key)}><Icon name="plus" size={12} /> New</button>}
          </div>
        </section>
      ))}
      {canEdit && HAS_OPTIONS.has(groupProp.type) && (
        <div className="ndb-col add">
          <input className="input sm" placeholder="+ Add a group" value={newGroup} aria-label="Add a group" onChange={(e) => setNewGroup(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !newGroup.trim()) return;
              const o = { id: newId('o'), name: newGroup.trim(), color: COLORS[((groupProp.options || []).length + 3) % COLORS.length] };
              saveSchema({ ...schema, props: schema.props.map((p) => (p.id === groupProp.id ? { ...p, options: [...(p.options || []), o] } : p)) });
              setNewGroup('');
            }} />
        </div>
      )}
    </div>
  );
}

// ---- list and gallery -----------------------------------------------------------------------------

function ListView(ctx) {
  const { rows, view, schema, users, visible, openRow, canEdit, newRow } = ctx;
  const groupProp = view.group_by ? propById(schema, view.group_by) : null;
  const [closed, setClosed] = useState({});
  const groups = groupProp ? groupRows(rows, groupProp, users) : [{ key: 'all', rows }];
  return (
    <div className="ndb-list">
      {groups.map((g) => (
        <div key={g.key} className="ndb-group">
          {groupProp && <GroupHead g={g} open={!closed[g.key]} count={g.rows.length} toggle={() => setClosed((c) => ({ ...c, [g.key]: !c[g.key] }))} />}
          {!closed[g.key] && g.rows.map((r) => (
            <button key={r.id} type="button" className="ndb-list-row" onClick={() => openRow(r.id)}>
              <span className="ndb-row-icon" aria-hidden="true">{r.icon || '📄'}</span>
              <b>{r.title || 'Untitled'}</b>
              <span className="ndb-list-props">{visible.map((p) => <ValueView key={p.id} row={r} prop={p} users={users} compact />)}</span>
            </button>
          ))}
          {canEdit && !closed[g.key] && <button type="button" className="ndb-add-row" onClick={() => newRow({ group: groupProp ? { prop: groupProp, key: g.key } : undefined, open: true })}><Icon name="plus" size={13} /> New</button>}
        </div>
      ))}
      {!rows.length && <p className="hint ndb-none">No rows match.</p>}
    </div>
  );
}

function GalleryView(ctx) {
  const { rows, view, canEdit, newRow } = ctx;
  return (
    <div className={`ndb-gallery size-${view.card_size || 'm'}`}>
      {rows.map((r) => (
        <div key={r.id} className="ndb-gallery-card">
          <div className="ndb-gallery-art" aria-hidden="true" data-hue={(r.id * 47) % 360} style={{ '--hue': (r.id * 47) % 360 }}><span>{r.icon || (r.title || '?').trim().charAt(0).toUpperCase() || '📄'}</span></div>
          <Card row={r} ctx={ctx} size={view.card_size} />
        </div>
      ))}
      {canEdit && <button type="button" className="ndb-gallery-new" onClick={() => newRow({ open: true })}><Icon name="plus" size={16} /> New</button>}
    </div>
  );
}

// ---- calendar ----------------------------------------------------------------------------------

function CalendarView(ctx) {
  const { rows, view, schema, canEdit, setValue, newRow, openRow, saveSchema, allRows } = ctx;
  const dateProp = propById(schema, view.date_prop) || schema.props.find((p) => p.type === 'date');
  const [month, setMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [over, setOver] = useState(null);
  const dragging = useRef(null);
  const [undatedOpen, setUndatedOpen] = useState(false);
  if (!dateProp) {
    return <div className="ndb-empty-state"><b>A calendar needs a date.</b><span>Add a Date property to put rows on the calendar.</span>
      {canEdit && <button type="button" className="btn sm primary" onClick={() => {
        const p = { id: newId('p'), name: 'Date', type: 'date' };
        saveSchema({ ...schema, props: [...schema.props, p], views: schema.views.map((v) => (v.id === view.id ? { ...v, date_prop: p.id } : v)) });
      }}>Add a Date property</button>}</div>;
  }
  const editable = canEdit && dateProp.type === 'date';
  const byDay = new Map();
  const undated = [];
  for (const r of rows) {
    const v = rawValue(r, dateProp);
    if (!v) { undated.push(r); continue; }
    const k = String(v).slice(0, 10);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(r);
  }
  const weeks = monthGrid(month.y, month.m);
  const today = dayKey(new Date());
  const label = new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const shift = (n) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const weekdays = weeks[0].map((d) => d.toLocaleDateString(undefined, { weekday: 'short' }));
  const drop = (k) => (e) => {
    e.preventDefault(); setOver(null);
    const id = dragging.current; dragging.current = null;
    const row = allRows.find((r) => r.id === id);
    if (row) { const old = String(rawValue(row, dateProp) || ''); setValue(row, dateProp, old.includes('T') ? `${k}${old.slice(10)}` : k); }
  };
  return (
    <div className="ndb-cal">
      <div className="ndb-cal-head">
        <b>{label}</b>
        <span className="spacer" />
        <button type="button" className="btn sm ghost" onClick={() => { const d = new Date(); setMonth({ y: d.getFullYear(), m: d.getMonth() }); }}>Today</button>
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="left" size={14} /></button>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="chevron" size={14} /></button>
        {undated.length > 0 && <button type="button" className="btn sm" aria-expanded={undatedOpen} onClick={() => setUndatedOpen(!undatedOpen)}>No date · {undated.length}</button>}
      </div>
      <div className="ndb-cal-grid" role="grid" aria-label={label}>
        <div className="ndb-cal-row wd" role="row">{weekdays.map((w, i) => <div key={i} role="columnheader">{w}</div>)}</div>
        {weeks.map((w, i) => (
          <div key={i} className="ndb-cal-row" role="row">
            {w.map((d) => {
              const k = dayKey(d);
              const items = byDay.get(k) || [];
              return (
                <div key={k} role="gridcell" className={`ndb-day ${d.getMonth() !== month.m ? 'out' : ''} ${k === today ? 'today' : ''} ${over === k ? 'drop' : ''}`}
                  onDragOver={(e) => { if (editable && dragging.current) { e.preventDefault(); setOver(k); } }} onDragLeave={() => setOver(null)} onDrop={drop(k)}>
                  <span className="ndb-day-n">{d.getDate()}</span>
                  {editable && <button type="button" className="ndb-day-add" aria-label={`New on ${formatDay(k)}`} onClick={() => newRow({ extra: { [dateProp.id]: k }, open: true })}><Icon name="plus" size={11} /></button>}
                  {items.slice(0, 4).map((r) => (
                    <button key={r.id} type="button" className="ndb-cal-item" draggable={editable} onDragStart={(e) => { dragging.current = r.id; e.dataTransfer.effectAllowed = 'move'; }}
                      onClick={() => openRow(r.id)}>{r.icon && <span aria-hidden="true">{r.icon}</span>}{r.title || 'Untitled'}</button>
                  ))}
                  {items.length > 4 && <span className="ndb-more">+{items.length - 4} more</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {undatedOpen && undated.length > 0 && (
        <div className="ndb-undated" aria-label="Rows without a date">
          {undated.map((r) => <button key={r.id} type="button" className="ndb-cal-item" draggable={editable} onDragStart={() => { dragging.current = r.id; }} onClick={() => openRow(r.id)}>{r.title || 'Untitled'}</button>)}
          <small className="hint">{editable ? 'Drag onto a day to give it a date.' : ''}</small>
        </div>
      )}
    </div>
  );
}

// ---- a row page: its properties above the writing ----------------------------------------------

export function RowProperties({ page, database, canEdit, onOpenDatabase }) {
  const { users, toast } = useStore();
  const [schema, setSchema] = useState(database.schema);
  const [row, setRow] = useState({ ...page, props: page.props || {} });
  const [adding, setAdding] = useState(null);
  const [showEmpty, setShowEmpty] = useState(true);
  useEffect(() => { setRow((r) => ({ ...r, ...page, props: page.props || {} })); }, [page]);
  const set = async (prop, value) => {
    setRow((r) => ({ ...r, props: { ...r.props, [prop.id]: value } }));
    try { const out = await api(`/pages/${page.id}`, { method: 'PATCH', body: { props: { [prop.id]: value } } }); setRow((r) => ({ ...r, props: out.props, updated_at: out.updated_at, updated_by: out.updated_by })); } catch (e) { toast(e.message, 'error'); }
  };
  const saveSchema = async (next) => {
    setSchema(next);
    try { const out = await api(`/pages/${database.id}`, { method: 'PATCH', body: { schema: next } }); setSchema(out.schema); } catch (e) { toast(e.message, 'error'); }
  };
  const addOption = (prop) => (o) => saveSchema({ ...schema, props: schema.props.map((p) => (p.id === prop.id ? { ...p, options: [...(p.options || []), o] } : p)) });
  const empty = (p) => { const v = rawValue(row, p); return v == null || v === '' || (Array.isArray(v) && !v.length); };
  const list = schema.props.filter((p) => showEmpty || !empty(p));
  const emptyCount = schema.props.filter(empty).length;
  return (
    <div className="ndb-rowprops" aria-label="Properties">
      <button type="button" className="ndb-rowprops-db" onClick={onOpenDatabase}><span aria-hidden="true">{database.icon || '🗂️'}</span> {database.title || 'Untitled database'}</button>
      {list.map((p) => (
        <div key={p.id} className="ndb-rowprop">
          <span className="ndb-rowprop-name" title={typeInfo(p.type).label}><span className="ndb-type-ico" aria-hidden="true">{typeInfo(p.type).icon}</span>{p.name}</span>
          <ValueEdit row={row} prop={p} canEdit={canEdit} users={users} canEditSchema={canEdit} onAddOption={addOption(p)} onSet={(v) => set(p, v)} />
        </div>
      ))}
      <div className="ndb-row-btns">
        {canEdit && <button type="button" className="btn sm ghost" onClick={(e) => setAdding(e.currentTarget)}><Icon name="plus" size={12} /> Add a property</button>}
        {emptyCount > 0 && <button type="button" className="btn sm ghost" onClick={() => setShowEmpty(!showEmpty)}>{showEmpty ? 'Hide empty' : `Show ${emptyCount} empty`}</button>}
      </div>
      {adding && <Pop anchor={adding} onClose={() => setAdding(null)} width={300}><NewPropMenu schema={schema} saveSchema={saveSchema} onClose={() => setAdding(null)} /></Pop>}
    </div>
  );
}
