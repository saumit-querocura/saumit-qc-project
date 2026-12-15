// Notebook databases: a page whose rows are pages too. The database page keeps the schema (properties and saved
// views); each row page keeps its own property values. Everything is checked here so a stored database is always
// well formed, whatever a client sends.
import { db } from './db.js';

export const PROP_TYPES = ['text', 'number', 'select', 'multi_select', 'status', 'date', 'person', 'checkbox', 'url', 'email', 'phone',
  'created_time', 'edited_time', 'created_by', 'edited_by'];
export const COMPUTED = new Set(['created_time', 'edited_time', 'created_by', 'edited_by']);
export const VIEW_TYPES = ['table', 'board', 'list', 'gallery', 'calendar'];
export const COLORS = ['grey', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const OPS = ['is', 'is_not', 'contains', 'not_contains', 'empty', 'not_empty', 'gt', 'lt', 'before', 'after', 'checked', 'unchecked', 'this_week', 'past', 'future'];
const SUMMARIES = ['none', 'count', 'filled', 'empty', 'percent_filled', 'unique', 'sum', 'avg', 'min', 'max', 'checked'];
const MAX_PROPS = 40, MAX_OPTIONS = 100, MAX_VIEWS = 20, MAX_SCHEMA = 60_000;

const id = (v, fallback) => (/^[A-Za-z0-9_-]{1,24}$/.test(String(v ?? '')) ? String(v) : fallback);
const name = (v, max = 60, fallback = '') => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) || fallback;
const day = (v) => (/^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(String(v ?? '')) ? String(v) : null);

export function defaultSchema() {
  return {
    props: [
      { id: 'status', name: 'Status', type: 'status', options: [
        { id: 'todo', name: 'Not started', color: 'grey' }, { id: 'doing', name: 'In progress', color: 'blue' }, { id: 'done', name: 'Done', color: 'green' }] },
      { id: 'owner', name: 'Owner', type: 'person' },
      { id: 'due', name: 'Due', type: 'date' },
      { id: 'tags', name: 'Tags', type: 'multi_select', options: [] },
    ],
    views: [
      { id: 'table', name: 'Table', type: 'table', filters: [], sorts: [], hidden: [] },
      { id: 'board', name: 'Board', type: 'board', group_by: 'status', filters: [], sorts: [], hidden: [] },
    ],
  };
}

/** A clean schema from anything a client sends (keeps ids stable, drops what doesn't fit). */
export function cleanSchema(input) {
  const s = input && typeof input === 'object' ? input : {};
  const seen = new Set();
  const props = (Array.isArray(s.props) ? s.props : []).slice(0, MAX_PROPS).map((p, i) => {
    const type = PROP_TYPES.includes(p?.type) ? p.type : 'text';
    let pid = id(p?.id, `p${i + 1}`);
    while (seen.has(pid)) pid = `${pid}x`.slice(-24);
    seen.add(pid);
    const out = { id: pid, name: name(p?.name, 60, 'Property'), type };
    if (['select', 'multi_select', 'status'].includes(type)) {
      const oseen = new Set();
      out.options = (Array.isArray(p?.options) ? p.options : []).slice(0, MAX_OPTIONS).map((o, j) => {
        let oid = id(o?.id, `o${j + 1}`);
        while (oseen.has(oid)) oid = `${oid}x`.slice(-24);
        oseen.add(oid);
        return { id: oid, name: name(o?.name, 60, 'Option'), color: COLORS.includes(o?.color) ? o.color : 'grey' };
      });
    }
    if (type === 'number' && ['plain', 'currency', 'percent'].includes(p?.format)) out.format = p.format;
    if (p?.width && Number.isFinite(Number(p.width))) out.width = Math.max(80, Math.min(600, Math.round(Number(p.width))));
    return out;
  });
  const known = new Set(props.map((p) => p.id).concat(['title']));
  const vseen = new Set();
  const views = (Array.isArray(s.views) ? s.views : []).slice(0, MAX_VIEWS).map((v, i) => {
    let vid = id(v?.id, `v${i + 1}`);
    while (vseen.has(vid)) vid = `${vid}x`.slice(-24);
    vseen.add(vid);
    const type = VIEW_TYPES.includes(v?.type) ? v.type : 'table';
    const out = {
      id: vid, name: name(v?.name, 40, type[0].toUpperCase() + type.slice(1)), type,
      filters: (Array.isArray(v?.filters) ? v.filters : []).slice(0, 20).filter((f) => known.has(f?.prop) && OPS.includes(f?.op))
        .map((f) => ({ prop: f.prop, op: f.op, ...(f.value !== undefined ? { value: typeof f.value === 'object' ? JSON.parse(JSON.stringify(f.value)) : String(f.value).slice(0, 200) } : {}) })),
      filter_mode: v?.filter_mode === 'or' ? 'or' : 'and',
      sorts: (Array.isArray(v?.sorts) ? v.sorts : []).slice(0, 5).filter((x) => known.has(x?.prop)).map((x) => ({ prop: x.prop, dir: x.dir === 'desc' ? 'desc' : 'asc' })),
      hidden: (Array.isArray(v?.hidden) ? v.hidden : []).filter((h) => known.has(h)).slice(0, MAX_PROPS),
    };
    if (v?.group_by && known.has(v.group_by)) out.group_by = v.group_by;
    if (v?.date_prop && known.has(v.date_prop)) out.date_prop = v.date_prop;
    if (v?.card_size && ['s', 'm', 'l'].includes(v.card_size)) out.card_size = v.card_size;
    if (v?.wrap) out.wrap = true;
    if (v?.summaries && typeof v.summaries === 'object') {
      const sums = Object.fromEntries(Object.entries(v.summaries).filter(([k, how]) => known.has(k) && SUMMARIES.includes(how) && how !== 'none'));
      if (Object.keys(sums).length) out.summaries = sums;
    }
    return out;
  });
  if (!views.length) views.push({ id: 'table', name: 'Table', type: 'table', filters: [], filter_mode: 'and', sorts: [], hidden: [] });
  const schema = { props, views };
  if (JSON.stringify(schema).length > MAX_SCHEMA) throw Object.assign(new Error('That database has too many settings'), { status: 400 });
  return schema;
}

/** Clean property values against a schema; `prev` keeps values the client didn't send. */
export function cleanProps(input, schema, prev = {}) {
  const v = input && typeof input === 'object' ? input : {};
  const out = { ...prev };
  const active = new Set(db.prepare('SELECT id FROM users WHERE active = 1').all().map((u) => u.id));
  for (const p of schema.props || []) {
    if (COMPUTED.has(p.type) || !(p.id in v)) continue;
    const x = v[p.id];
    const optionIds = new Set((p.options || []).map((o) => o.id));
    let val = null;
    switch (p.type) {
      case 'text': val = x == null ? null : String(x).slice(0, 2000); break;
      case 'number': val = x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x); break;
      case 'select': case 'status': val = optionIds.has(x) ? x : null; break;
      case 'multi_select': val = [...new Set((Array.isArray(x) ? x : []).filter((o) => optionIds.has(o)))]; break;
      case 'date': val = day(x); break;
      case 'person': val = [...new Set((Array.isArray(x) ? x : x == null ? [] : [x]).map(Number).filter((u) => active.has(u)))].slice(0, 20); break;
      case 'checkbox': val = !!x; break;
      case 'url': val = x ? String(x).trim().slice(0, 500) : null; if (val && !/^(https?:\/\/|mailto:)/i.test(val)) val = `https://${val}`; break;
      case 'email': case 'phone': val = x ? String(x).trim().slice(0, 200) : null; break;
      default: break;
    }
    if (val === null || (Array.isArray(val) && !val.length) || val === '') delete out[p.id];
    else out[p.id] = val;
  }
  // Values of properties that no longer exist are dropped
  const keep = new Set((schema.props || []).map((p) => p.id));
  for (const k of Object.keys(out)) if (!keep.has(k)) delete out[k];
  return out;
}

/** Plain text of a row's values, so rows are found by search. */
export function propsText(values, schema) {
  const parts = [];
  for (const p of schema.props || []) {
    const x = values[p.id];
    if (x == null) continue;
    if (['select', 'status'].includes(p.type)) parts.push(p.options?.find((o) => o.id === x)?.name || '');
    else if (p.type === 'multi_select') parts.push(...x.map((o) => p.options?.find((y) => y.id === o)?.name || ''));
    else if (['text', 'url', 'email', 'phone', 'number', 'date'].includes(p.type)) parts.push(String(x));
  }
  return parts.filter(Boolean).join(' ');
}
