// Moving from another tool: recognise exports from Trello, Asana, Jira, ClickUp, Todoist, Notion, monday.com and
// Linear, and turn their rows into Agram tasks. Everything runs in the browser; the server gets plain rows
// ({ title, description, assignee, due, start, priority, status, project, labels, estimate }) with Agram's own
// status and priority words and YYYY-MM-DD dates.

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, commas/semicolons, CRLF). */
export function parseCsv(text) {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export const SOURCES = {
  trello: 'Trello', asana: 'Asana', jira: 'Jira', clickup: 'ClickUp', todoist: 'Todoist', notion: 'Notion', monday: 'monday.com', linear: 'Linear',
};

const low = (s) => String(s ?? '').trim().toLowerCase();
const norm = (s) => low(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Which tool a CSV came from, by its header row; null for an ordinary spreadsheet. */
export function detectSource(head) {
  const h = new Set(head.map(low));
  const has = (...names) => names.every((n) => h.has(n));
  if (has('card name') || has('card id', 'list name')) return 'trello';
  if (has('task id', 'name', 'section/column') || has('name', 'assignee email', 'completed at')) return 'asana';
  if (has('summary', 'issue key') || has('summary', 'issue type')) return 'jira';
  if (has('task name', 'task content') || has('task id', 'task name', 'list name')) return 'clickup';
  if (has('type', 'content', 'priority', 'indent')) return 'todoist';
  if (has('title', 'status', 'priority') && (h.has('team') || h.has('cycle')) && (h.has('id') || h.has('identifier'))) return 'linear';
  if (has('name', 'person', 'status') || has('item', 'person', 'status') || has('name', 'owner', 'timeline')) return 'monday';
  return null;
}

// ---- Values ---------------------------------------------------------------------------------------
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const monthNo = (w) => MONTHS[low(w).slice(0, 4)] || MONTHS[low(w).slice(0, 3)] || null;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => {
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1970 && y <= 2200)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** A date from what these tools write, as YYYY-MM-DD. `monthFirst` reads 03/04/2025 as 4 March (US exports). */
export function parseDate(v, { monthFirst = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ymd(m[1], m[2], m[3]);
  if (/^\d{12,14}$/.test(s)) { const t = new Date(Number(s)); return isNaN(t) ? null : t.toISOString().slice(0, 10); } // ClickUp: Unix milliseconds
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    // A number over 12 settles it; otherwise follow the tool's habit.
    const monthIsFirst = a > 12 ? false : b > 12 ? true : monthFirst;
    return monthIsFirst ? ymd(m[3], a, b) : ymd(m[3], b, a);
  }
  // Jira: 15/Mar/25 10:00 AM · "15 Mar 2025"
  if ((m = s.match(/^(\d{1,2})[/ -]([A-Za-z]{3,9})\.?[/ ,-]+(\d{2,4})\b/))) return monthNo(m[2]) ? ymd(m[3], monthNo(m[2]), m[1]) : null;
  // Notion and ClickUp: "March 15, 2025", "Friday, March 15th 2025", "Mar 15 2025"
  if ((m = s.match(/(?:^|,\s*|\s)([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/))) {
    return monthNo(m[1]) ? ymd(m[3], monthNo(m[1]), m[2]) : null;
  }
  return null;
}

const STATUS_WORDS = [
  ['done', /^(done|complete|completed|closed|resolved|finished|shipped|released|fixed|archived|canceled|cancelled|won't do|wont do|concluido|feito)$/],
  ['review', /(review|qa|testing|verify|verification|approval|feedback)/],
  ['in_progress', /(progress|doing|working on it|started|active|ongoing|development|in dev|building|stuck|blocked)/],
  ['backlog', /(backlog|icebox|someday|later|ideas?|triage|parking)/],
  ['todo', /(to ?do|todo|open|new|planned|next|ready|not started|selected|up next|unstarted)/],
];
/** Agram's status for a tool's status word, or null when it says nothing clear. */
export function mapStatus(v) {
  const s = norm(v);
  if (!s) return null;
  if (/^(not started|unstarted|not begun)$/.test(s)) return 'todo';
  for (const [st, re] of STATUS_WORDS) if (re.test(s)) return st;
  return null;
}
const PRIORITY_WORDS = { highest: 'urgent', urgent: 'urgent', critical: 'urgent', blocker: 'urgent', p0: 'urgent', p1: 'urgent', high: 'high', p2: 'high', major: 'high', medium: 'medium', normal: 'medium', p3: 'medium', moderate: 'medium', low: 'low', lowest: 'low', minor: 'low', trivial: 'low', p4: 'low', 'no priority': null, none: null };
export function mapPriority(v, source) {
  const s = norm(v);
  if (!s) return null;
  if (source === 'todoist' && /^[1-4]$/.test(s)) return { 1: 'urgent', 2: 'high', 3: 'medium', 4: 'low' }[s]; // Todoist's CSV: 1 is p1, the highest
  if (source === 'linear' && /^[0-4]$/.test(s)) return { 0: null, 1: 'urgent', 2: 'high', 3: 'medium', 4: 'low' }[s];
  const first = s.split(' ')[0];
  return PRIORITY_WORDS[s] !== undefined ? PRIORITY_WORDS[s] : PRIORITY_WORDS[first] ?? null;
}

// ---- Rows -----------------------------------------------------------------------------------------
/** Every value under columns with this name (Jira repeats "Labels", "Watchers", …). */
function cols(head, row, ...names) {
  const want = names.map(low);
  const out = [];
  head.forEach((h, i) => { if (want.includes(low(h)) && String(row[i] ?? '').trim()) out.push(String(row[i]).trim()); });
  return out;
}
const one = (head, row, ...names) => { for (const n of names) { const v = cols(head, row, n)[0]; if (v) return v; } return ''; };
const list = (v) => String(v || '').replace(/^\[|\]$/g, '').split(/\s*[,;]\s*/).map((x) => x.trim()).filter(Boolean);
const joinPeople = (...vals) => [...new Set(vals.flatMap(list))].join(', ');
const MONTH_FIRST = new Set(['asana', 'notion', 'clickup', 'monday', 'linear']);

/** Agram rows from a recognised CSV export. Also returns how many rows were left out and why. */
export function rowsFromCsv(source, head, body) {
  const out = [];
  let skipped = 0;
  const date = (v) => parseDate(v, { monthFirst: MONTH_FIRST.has(source) });
  let section = ''; // Todoist sections
  for (const row of body) {
    const get = (...n) => one(head, row, ...n);
    let r;
    switch (source) {
      case 'trello':
        if (/^true$/i.test(get('archived', 'closed'))) { skipped++; continue; }
        r = { title: get('card name', 'name'), description: get('card description', 'description'), assignee: joinPeople(get('members')), due: date(get('due date', 'due')),
          status: /^true$/i.test(get('due complete')) ? 'done' : mapStatus(get('list name')), project: get('board name'), labels: list(get('labels')).map((l) => l.replace(/\s*\((?:green|yellow|orange|red|purple|blue|sky|lime|pink|black)\)$/i, '')).join(', ') };
        break;
      case 'asana':
        r = { title: get('name'), description: get('notes'), assignee: get('assignee email', 'assignee'), due: date(get('due date')), start: date(get('start date')),
          status: get('completed at') ? 'done' : mapStatus(get('section/column')), project: list(get('projects'))[0] || '', labels: get('tags'), estimate: get('estimated time') };
        if (get('parent task')) r.description = [`Part of “${get('parent task')}” in Asana.`, r.description].filter(Boolean).join('\n\n');
        break;
      case 'jira':
        r = { title: get('summary'), description: [get('description'), get('issue key') && `Jira: ${get('issue key')}`].filter(Boolean).join('\n\n'), assignee: get('assignee'),
          due: date(get('due date', 'due')), status: mapStatus(get('status')) || mapStatus(get('status category')), priority: mapPriority(get('priority')),
          project: get('project name'), labels: cols(head, row, 'labels').join(', '), estimate: (() => { const s = Number(get('original estimate')); return s ? String(Math.round((s / 3600) * 10) / 10) : ''; })() };
        break;
      case 'clickup':
        r = { title: get('task name'), description: get('task content'), assignee: joinPeople(get('assignees')), due: date(get('due date text')) || date(get('due date')), start: date(get('start date text')) || date(get('start date')),
          status: mapStatus(get('status')), priority: mapPriority(get('priority')), project: get('list name'), labels: list(get('tags')).join(', '),
          estimate: (() => { const ms = Number(get('time estimated')); return ms ? String(Math.round((ms / 3.6e6) * 10) / 10) : ''; })() };
        break;
      case 'todoist': {
        const type = low(get('type'));
        if (type === 'section') { section = get('content'); continue; }
        if (type === 'note') { const last = out.at(-1); if (last) last.description = [last.description, get('content')].filter(Boolean).join('\n\n'); continue; }
        if (type && type !== 'task') { skipped++; continue; }
        r = { title: get('content').replace(/\s@\w+/g, '').trim(), description: get('description'), assignee: get('responsible'), due: date(get('date')), priority: mapPriority(get('priority'), 'todoist'),
          labels: [...get('content').matchAll(/\s@(\w+)/g)].map((m) => m[1]).concat(section ? [section] : []).join(', ') };
        break;
      }
      case 'linear':
        r = { title: get('title'), description: [get('description'), get('id', 'identifier') && `Linear: ${get('id', 'identifier')}`].filter(Boolean).join('\n\n'), assignee: get('assignee'), due: date(get('due date')),
          status: mapStatus(get('status')), priority: mapPriority(get('priority'), 'linear'), project: get('project'), labels: get('labels'), estimate: get('estimate') };
        break;
      case 'monday': {
        const title = get('name', 'item');
        const filled = row.filter((x) => String(x ?? '').trim()).length;
        if (!title || filled === 1) { skipped += filled === 1 ? 0 : 1; continue; } // a group name on its own row
        const timeline = get('timeline');
        const [ts, te] = timeline.split(/\s+-\s+/);
        r = { title, assignee: joinPeople(get('person', 'owner', 'people')), due: date(get('date', 'due date', 'deadline')) || date(te), start: te ? date(ts) : null,
          status: mapStatus(get('status')), priority: mapPriority(get('priority')), description: get('text', 'notes', 'description') };
        break;
      }
      default:
        return { rows: [], skipped: body.length };
    }
    if (!r.title) { skipped++; continue; }
    out.push(Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== '')));
  }
  return { rows: out, skipped };
}

/** Rows from a Trello board exported as JSON (Board menu → Print, export and share → Export as JSON). */
export function rowsFromTrelloJson(board) {
  if (!board || !Array.isArray(board.cards) || !Array.isArray(board.lists)) return null;
  const lists = new Map(board.lists.map((l) => [l.id, l]));
  const labels = new Map((board.labels || []).map((l) => [l.id, l.name || l.color]));
  const members = new Map((board.members || []).map((m) => [m.id, m.fullName || m.username]));
  const checklists = new Map((board.checklists || []).map((c) => [c.id, c]));
  const rows = [];
  let skipped = 0;
  for (const c of board.cards) {
    const l = lists.get(c.idList);
    if (c.closed || l?.closed) { skipped++; continue; }
    const checks = (c.idChecklists || []).map((id) => checklists.get(id)).filter(Boolean)
      .map((cl) => `${cl.name}:\n` + (cl.checkItems || []).sort((a, b) => a.pos - b.pos).map((i) => `- [${i.state === 'complete' ? 'x' : ' '}] ${i.name}`).join('\n'));
    const r = {
      title: String(c.name || '').trim(), description: [c.desc, ...checks].filter(Boolean).join('\n\n').slice(0, 10000),
      assignee: (c.idMembers || []).map((id) => members.get(id)).filter(Boolean).join(', '), due: parseDate(c.due), start: parseDate(c.start),
      status: c.dueComplete ? 'done' : mapStatus(l?.name), project: String(board.name || '').trim(),
      labels: (c.idLabels || []).map((id) => labels.get(id)).filter(Boolean).join(', '),
    };
    if (!r.title) { skipped++; continue; }
    rows.push(Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== '')));
  }
  return { rows, skipped };
}
