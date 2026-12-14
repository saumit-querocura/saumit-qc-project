// Notebook databases: the parts that don't draw anything. Filtering, sorting, grouping and showing values,
// shared by every view (table, board, list, gallery, calendar) so they behave the same everywhere.

export const PROP_TYPES = [
  { type: 'text', label: 'Text', icon: 'Aa' },
  { type: 'number', label: 'Number', icon: '#' },
  { type: 'select', label: 'Select', icon: '◉' },
  { type: 'multi_select', label: 'Multi-select', icon: '☰' },
  { type: 'status', label: 'Status', icon: '◎' },
  { type: 'date', label: 'Date', icon: '📅' },
  { type: 'person', label: 'Person', icon: '👤' },
  { type: 'checkbox', label: 'Checkbox', icon: '☑' },
  { type: 'url', label: 'URL', icon: '🔗' },
  { type: 'email', label: 'Email', icon: '@' },
  { type: 'phone', label: 'Phone', icon: '☎' },
  { type: 'created_time', label: 'Created time', icon: '🕒' },
  { type: 'edited_time', label: 'Last edited time', icon: '🕓' },
  { type: 'created_by', label: 'Created by', icon: '👤' },
  { type: 'edited_by', label: 'Last edited by', icon: '👤' },
];
export const typeInfo = (t) => PROP_TYPES.find((x) => x.type === t) || PROP_TYPES[0];
export const COMPUTED = new Set(['created_time', 'edited_time', 'created_by', 'edited_by']);
export const HAS_OPTIONS = new Set(['select', 'multi_select', 'status']);
export const COLORS = ['grey', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
export const VIEW_TYPES = [
  { type: 'table', label: 'Table', icon: '▦', hint: 'Rows and columns, like a spreadsheet' },
  { type: 'board', label: 'Board', icon: '▥', hint: 'Cards in columns, grouped by status or a select' },
  { type: 'list', label: 'List', icon: '☰', hint: 'A tidy list of pages' },
  { type: 'gallery', label: 'Gallery', icon: '▩', hint: 'Cards with a preview' },
  { type: 'calendar', label: 'Calendar', icon: '📅', hint: 'Pages on their dates' },
];
/** Which properties a view can group by (board columns, table and list groups). */
export const GROUPABLE = new Set(['select', 'status', 'multi_select', 'person', 'checkbox', 'created_by', 'edited_by']);

const TITLE = { id: 'title', name: 'Name', type: 'title' };
export const propById = (schema, id) => (id === 'title' ? TITLE : schema.props.find((p) => p.id === id));

/** The raw value of a property for a row (computed ones come from the row itself). */
export function rawValue(row, prop) {
  if (!prop) return null;
  switch (prop.type) {
    case 'title': return row.title || '';
    case 'created_time': return row.created_at || null;
    case 'edited_time': return row.updated_at || null;
    case 'created_by': return row.created_by ? [row.created_by] : [];
    case 'edited_by': return row.updated_by ? [row.updated_by] : [];
    default: return row.props?.[prop.id] ?? null;
  }
}

const isEmpty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);
const asList = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

/** Text of a value, as shown in a cell (options by name, people by name, dates readable). */
export function textOf(row, prop, users = {}) {
  const v = rawValue(row, prop);
  if (isEmpty(v)) return '';
  switch (prop.type) {
    case 'select': case 'status': return prop.options?.find((o) => o.id === v)?.name || '';
    case 'multi_select': return asList(v).map((o) => prop.options?.find((x) => x.id === o)?.name).filter(Boolean).join(', ');
    case 'person': case 'created_by': case 'edited_by': return asList(v).map((u) => users[u]?.name || 'Someone').join(', ');
    case 'checkbox': return v ? 'Yes' : '';
    case 'date': return formatDay(v);
    case 'created_time': case 'edited_time': return formatDay(String(v).slice(0, 10));
    case 'number': return formatNumber(v, prop.format);
    default: return String(v);
  }
}

export function formatNumber(v, format) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  if (format === 'percent') return `${n}%`;
  if (format === 'currency') return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n.toLocaleString();
}

/** "2026-12-20" → "20 Dec 2026" (local, no time-zone shift); keeps a time if there is one. */
export function formatDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(v || ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const s = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return m[4] ? `${s} ${m[4]}:${m[5]}` : s;
}

export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Which filter operators make sense for a property type. */
export function opsFor(type) {
  switch (type) {
    case 'number': return ['is', 'is_not', 'gt', 'lt', 'empty', 'not_empty'];
    case 'select': case 'status': return ['is', 'is_not', 'empty', 'not_empty'];
    case 'multi_select': case 'person': case 'created_by': case 'edited_by': return ['contains', 'not_contains', 'empty', 'not_empty'];
    case 'checkbox': return ['checked', 'unchecked'];
    case 'date': case 'created_time': case 'edited_time': return ['is', 'before', 'after', 'this_week', 'past', 'future', 'empty', 'not_empty'];
    default: return ['contains', 'not_contains', 'is', 'is_not', 'empty', 'not_empty'];
  }
}
export const OP_LABELS = {
  is: 'is', is_not: 'is not', contains: 'contains', not_contains: 'does not contain', empty: 'is empty', not_empty: 'is not empty',
  gt: 'is more than', lt: 'is less than', before: 'is before', after: 'is after', checked: 'is ticked', unchecked: 'is not ticked',
  this_week: 'is this week', past: 'is in the past', future: 'is in the future',
};
export const needsValue = (op) => !['empty', 'not_empty', 'checked', 'unchecked', 'this_week', 'past', 'future'].includes(op);

function weekBounds(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(d); start.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return [dayKey(start), dayKey(end)];
}

/** Does one row pass one filter rule? */
export function matches(row, rule, schema, { me, now = new Date() } = {}) {
  const prop = propById(schema, rule.prop);
  if (!prop) return true;
  const v = rawValue(row, prop);
  const want = rule.value === 'me' && me ? me : rule.value;
  switch (rule.op) {
    case 'empty': return isEmpty(v);
    case 'not_empty': return !isEmpty(v);
    case 'checked': return !!v;
    case 'unchecked': return !v;
  }
  if (['date', 'created_time', 'edited_time'].includes(prop.type)) {
    const day = v ? String(v).slice(0, 10) : '';
    const today = dayKey(now);
    switch (rule.op) {
      case 'is': return day === String(want || '');
      case 'before': return !!day && !!want && day < want;
      case 'after': return !!day && !!want && day > want;
      case 'past': return !!day && day < today;
      case 'future': return !!day && day > today;
      case 'this_week': { const [a, b] = weekBounds(now); return !!day && day >= a && day <= b; }
      default: return true;
    }
  }
  if (prop.type === 'number') {
    const n = Number(v), w = Number(want);
    if (rule.op === 'gt') return v != null && n > w;
    if (rule.op === 'lt') return v != null && n < w;
    if (rule.op === 'is') return v != null && n === w;
    if (rule.op === 'is_not') return v == null || n !== w;
    return true;
  }
  if (Array.isArray(v) || ['multi_select', 'person', 'created_by', 'edited_by'].includes(prop.type)) {
    const list = asList(v).map(String);
    const has = list.includes(String(want));
    if (rule.op === 'contains' || rule.op === 'is') return has;
    if (rule.op === 'not_contains' || rule.op === 'is_not') return !has;
    return true;
  }
  if (prop.type === 'select' || prop.type === 'status') {
    if (rule.op === 'is') return v === want;
    if (rule.op === 'is_not') return v !== want;
    return true;
  }
  const text = String(v ?? '').toLocaleLowerCase(), w = String(want ?? '').toLocaleLowerCase();
  switch (rule.op) {
    case 'contains': return text.includes(w);
    case 'not_contains': return !text.includes(w);
    case 'is': return text === w;
    case 'is_not': return text !== w;
    default: return true;
  }
}

/** The rows a view shows: its filters (all or any), a quick search, then its sorts. */
export function viewRows(rows, view, schema, opts = {}) {
  // A rule still being written (no value picked yet) doesn't hide anything
  const rules = (view?.filters || []).filter((r) => propById(schema, r.prop) && (!needsValue(r.op) || (r.value != null && r.value !== '')));
  const any = view?.filter_mode === 'or';
  const q = (opts.search || '').trim().toLocaleLowerCase();
  let out = rows.filter((r) => {
    if (rules.length && !(any ? rules.some((x) => matches(r, x, schema, opts)) : rules.every((x) => matches(r, x, schema, opts)))) return false;
    if (q && !(`${r.title || ''} ${schema.props.map((p) => textOf(r, p, opts.users)).join(' ')}`.toLocaleLowerCase().includes(q))) return false;
    return true;
  });
  const sorts = (view?.sorts || []).filter((s) => propById(schema, s.prop));
  if (sorts.length) {
    out = [...out].sort((a, b) => {
      for (const s of sorts) {
        const c = compare(a, b, propById(schema, s.prop), opts.users);
        if (c) return s.dir === 'desc' ? -c : c;
      }
      return (a.position - b.position) || (a.id - b.id);
    });
  }
  return out;
}

/** Compare two rows by a property; empty values always go last. */
export function compare(a, b, prop, users = {}) {
  const va = rawValue(a, prop), vb = rawValue(b, prop);
  const ea = isEmpty(va), eb = isEmpty(vb);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (prop.type === 'number') return Number(va) - Number(vb);
  if (prop.type === 'checkbox') return (va ? 0 : 1) - (vb ? 0 : 1);
  if (prop.type === 'select' || prop.type === 'status') {
    const i = (x) => (prop.options || []).findIndex((o) => o.id === x);
    return i(va) - i(vb);
  }
  return textOf(a, prop, users).localeCompare(textOf(b, prop, users), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Groups for a board or a grouped table: one per option (in order), plus "No <name>" for rows without a value.
 * A row with several values (multi-select, people) shows in each of its groups.
 */
export function groupRows(rows, prop, users = {}) {
  if (!prop) return [{ key: 'all', label: '', rows }];
  let groups;
  if (HAS_OPTIONS.has(prop.type)) groups = (prop.options || []).map((o) => ({ key: o.id, label: o.name, color: o.color, rows: [] }));
  else if (prop.type === 'checkbox') groups = [{ key: 'true', label: `${prop.name}: yes`, color: 'green', rows: [] }, { key: 'false', label: `${prop.name}: no`, color: 'grey', rows: [] }];
  else {
    const ids = [...new Set(rows.flatMap((r) => asList(rawValue(r, prop))))];
    groups = ids.map((u) => ({ key: String(u), label: users[u]?.name || 'Someone', user: Number(u), rows: [] }));
  }
  const none = { key: '', label: `No ${prop.name}`, color: 'grey', rows: [] };
  const by = new Map(groups.map((g) => [g.key, g]));
  for (const r of rows) {
    const v = rawValue(r, prop);
    if (prop.type === 'checkbox') { by.get(v ? 'true' : 'false').rows.push(r); continue; }
    const keys = asList(v).map(String).filter((k) => by.has(k));
    if (!keys.length) none.rows.push(r);
    else keys.forEach((k) => by.get(k).rows.push(r));
  }
  return prop.type === 'checkbox' ? groups : [none, ...groups].filter((g) => g !== none || g.rows.length);
}

/** The values a new row starts with, so it shows in the group or filtered view it was added from. */
export function defaultsFor(view, schema, group, me) {
  const out = {};
  for (const r of view?.filters || []) {
    const p = propById(schema, r.prop);
    if (!p || COMPUTED.has(p.type) || p.type === 'title') continue;
    if (r.op === 'is' && (p.type === 'select' || p.type === 'status' || p.type === 'date' || p.type === 'text')) out[p.id] = r.value;
    if (r.op === 'contains' && (p.type === 'multi_select' || p.type === 'person')) out[p.id] = [r.value === 'me' ? me : r.value];
    if (r.op === 'checked') out[p.id] = true;
  }
  if (group?.prop && group.key !== undefined) {
    const p = group.prop;
    if (p.type === 'checkbox') out[p.id] = group.key === 'true';
    else if (group.key === '') delete out[p.id];
    else if (p.type === 'multi_select' || p.type === 'person') out[p.id] = [p.type === 'person' ? Number(group.key) : group.key];
    else if (!COMPUTED.has(p.type)) out[p.id] = group.key;
  }
  return out;
}

/** Value after a card is dragged from one group to another (keeps other tags; swaps the one it came from). */
export function moveValue(row, prop, fromKey, toKey) {
  const v = rawValue(row, prop);
  if (prop.type === 'checkbox') return toKey === 'true';
  if (prop.type === 'multi_select' || prop.type === 'person') {
    const cast = (k) => (prop.type === 'person' ? Number(k) : k);
    const list = asList(v).filter((x) => String(x) !== String(fromKey));
    return toKey === '' ? list : [...new Set([...list, cast(toKey)])];
  }
  return toKey === '' ? null : toKey;
}

/** A short random id for a new property, option or view. */
export const newId = (p = '') => p + Math.random().toString(36).slice(2, 8);

/** The weeks of a month for a calendar, Monday first: arrays of 7 Dates. */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const weeks = [];
  for (let w = 0; w < 6; w++) {
    const week = [];
    for (let d = 0; d < 7; d++) { const x = new Date(start); x.setDate(start.getDate() + w * 7 + d); week.push(x); }
    if (w >= 4 && week[0].getMonth() !== month) break;
    weeks.push(week);
  }
  return weeks;
}

/** A sum, average, count etc. for a table column footer. */
export function summarise(rows, prop, how, users) {
  if (!how || how === 'none') return '';
  const vals = rows.map((r) => rawValue(r, prop));
  const filled = vals.filter((v) => !isEmpty(v));
  switch (how) {
    case 'count': return `${rows.length}`;
    case 'filled': return `${filled.length}`;
    case 'empty': return `${rows.length - filled.length}`;
    case 'percent_filled': return rows.length ? `${Math.round((filled.length / rows.length) * 100)}%` : '0%';
    case 'checked': return `${filled.length}/${rows.length}`;
    case 'unique': return `${new Set(filled.map((v) => JSON.stringify(v))).size}`;
    case 'sum': case 'avg': case 'min': case 'max': {
      const ns = filled.map(Number).filter(Number.isFinite);
      if (!ns.length) return '';
      const n = how === 'sum' ? ns.reduce((a, b) => a + b, 0) : how === 'avg' ? ns.reduce((a, b) => a + b, 0) / ns.length : how === 'min' ? Math.min(...ns) : Math.max(...ns);
      return formatNumber(Math.round(n * 100) / 100, prop.format);
    }
    default: return textOf({ props: {} }, prop, users);
  }
}
export const SUMMARIES = (type) => (type === 'number'
  ? ['none', 'count', 'filled', 'empty', 'sum', 'avg', 'min', 'max']
  : type === 'checkbox' ? ['none', 'count', 'checked'] : ['none', 'count', 'filled', 'empty', 'percent_filled', 'unique']);
export const SUMMARY_LABELS = { none: 'None', count: 'Count all', filled: 'Count filled', empty: 'Count empty', percent_filled: 'Percent filled',
  unique: 'Count unique', sum: 'Sum', avg: 'Average', min: 'Smallest', max: 'Largest', checked: 'Ticked' };
