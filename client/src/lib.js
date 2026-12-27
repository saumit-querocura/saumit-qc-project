export const STATUSES = [
  { id: 'backlog', label: 'Backlog', color: 'var(--st-backlog)' },
  { id: 'todo', label: 'To do', color: 'var(--st-todo)' },
  { id: 'in_progress', label: 'In progress', color: 'var(--st-progress)' },
  { id: 'review', label: 'In review', color: 'var(--st-review)' },
  { id: 'done', label: 'Done', color: 'var(--st-done)' },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.id, s]));

export const PRIORITIES = [
  { id: 'urgent', label: 'Urgent', color: 'var(--coral)', rank: 0 },
  { id: 'high', label: 'High', color: 'var(--amber)', rank: 1 },
  { id: 'medium', label: 'Medium', color: 'var(--blue)', rank: 2 },
  { id: 'low', label: 'Low', color: 'var(--muted)', rank: 3 },
];
export const PRIORITY = Object.fromEntries(PRIORITIES.map((p) => [p.id, p]));

export const SWATCHES = ['#0e8f83', '#7c6fdb', '#2f8fd1', '#f0765a', '#e0a52c', '#5fc9bd', '#c0508a', '#3e7d4f', '#46435f'];

export const todayStr = () => toDateStr(new Date());
export function toDateStr(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

/** "18:00" the way this person's device writes times: "6:00 PM", "6:00 pm" or "18:00". One style everywhere. */
export function clockText(hhmm) {
  if (!/^\d{1,2}:\d{2}/.test(hhmm || '')) return hhmm || '';
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function dueInfo(task) {
  if (!task.due_date) return null;
  const t = todayStr();
  const diff = Math.round((parseDate(task.due_date) - parseDate(t)) / 864e5);
  const done = task.status === 'done';
  let text;
  if (diff === 0) text = 'Today';
  else if (diff === 1) text = 'Tomorrow';
  else if (diff === -1) text = 'Yesterday';
  else if (diff > 1 && diff < 7) text = parseDate(task.due_date).toLocaleDateString(undefined, { weekday: 'short' });
  else text = parseDate(task.due_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  // A due time today that has already passed counts as overdue
  const nowHm = new Date().toTimeString().slice(0, 5);
  const late = !done && (diff < 0 || (diff === 0 && !!task.due_time && task.due_time < nowHm));
  const st = clockText(task.start_time), dt = clockText(task.due_time);
  if (task.start_date && task.start_date !== task.due_date) {
    // Runs over several days: "11 Dec 09:00 → Fri 17:00"
    const from = parseDate(task.start_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    text = `${from}${st ? ` ${st}` : ''} → ${text}${dt ? ` ${dt}` : ''}`;
  } else if (task.start_date) {
    // One day, maybe with a time slot: "Today 14:00–16:30"
    text = `${text}${st || dt ? ` ${st || ''}${st && dt ? '–' : ''}${dt || ''}` : ''}`;
  } else if (dt) {
    text = `${text} ${dt}`; // "Fri 17:00"
  }
  return { text, overdue: late, soon: !done && !late && diff >= 0 && diff <= 1, diff };
}

export function timeAgo(iso) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function fmtMinutes(m) {
  m = Math.round(m || 0);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
}

export const initials = (name = '?') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function parseDueToken(tok) {
  const t = tok.toLowerCase();
  const today = todayStr();
  if (t === 'today' || t === 'tod') return today;
  if (t === 'tomorrow' || t === 'tom') return addDays(today, 1);
  if (t === 'nextweek') return addDays(today, 7);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const rel = t.match(/^(\d+)([dw])$/);
  if (rel) return addDays(today, Number(rel[1]) * (rel[2] === 'w' ? 7 : 1));
  const wd = WEEKDAYS.findIndex((w) => t.startsWith(w));
  if (wd >= 0) {
    const cur = new Date().getDay();
    return addDays(today, ((wd - cur + 7) % 7) || 7);
  }
  return null;
}

/**
 * Smart quick-add syntax:
 *   Fix login bug @saumit #frontend !high ^fri +website
 * @name → assignee   #label → label   !priority   ^due   +project   ~2h → estimate
 */
export function parseQuickAdd(input, { users, labels, projects }) {
  const out = { assignee_ids: [], label_names: [], label_ids: [] };
  const rest = [];
  for (const tok of input.split(/\s+/).filter(Boolean)) {
    const body = tok.slice(1).toLowerCase();
    if (tok[0] === '@' && body) {
      const u = users.find((u) => u.active && (u.name.toLowerCase().replace(/\s+/g, '') === body || u.name.toLowerCase().split(/\s+/)[0] === body || u.email.toLowerCase().split('@')[0] === body));
      if (u) { out.assignee_ids.push(u.id); continue; }
    }
    if (tok[0] === '#' && body) {
      const l = labels.find((l) => l.name.toLowerCase() === body);
      if (l) out.label_ids.push(l.id); else out.label_names.push(tok.slice(1));
      continue;
    }
    if (tok[0] === '!' && body) {
      const p = { u: 'urgent', urgent: 'urgent', h: 'high', high: 'high', m: 'medium', med: 'medium', medium: 'medium', l: 'low', low: 'low', 1: 'urgent', 2: 'high', 3: 'medium', 4: 'low' }[body];
      if (p) { out.priority = p; continue; }
    }
    if (tok[0] === '^' && body) {
      const d = parseDueToken(body);
      if (d) { out.due_date = d; continue; }
    }
    if (tok[0] === '+' && body) {
      const p = projects.find((p) => !p.archived && p.name.toLowerCase().replace(/\s+/g, '').startsWith(body));
      if (p) { out.project_id = p.id; continue; }
    }
    if (tok[0] === '~' && /^\d+(\.\d+)?h?$/.test(body)) {
      out.estimate_hours = parseFloat(body);
      continue;
    }
    rest.push(tok);
  }
  out.title = rest.join(' ');
  return out;
}

/**
 * What to do next, soonest first, with urgency pulling work forward a few days rather than to the very top:
 * something urgent due in nine days waits behind something due tomorrow. Lower comes first.
 */
export function nextRank(task) {
  const due = dueInfo(task);
  if (due?.overdue) return -100;
  if (due?.diff === 0) return -50;
  const days = due ? Math.min(due.diff, 30) : 14;
  const pull = ({ urgent: 4, high: 2 }[task.priority] || 0) + (task.risk === 'at_risk' ? 3 : 0) + ({ in_progress: 1, review: 1 }[task.status] || 0);
  return (!due && task.priority === 'urgent' ? 3 : days) - pull;
}

export function sortTasks(list, sort = 'smart') {
  const pr = (t) => PRIORITY[t.priority]?.rank ?? 9;
  const due = (t) => t.due_date || '9999-99-99';
  const cmp = {
    smart: (a, b) => (a.status === 'done') - (b.status === 'done') || due(a).localeCompare(due(b)) || pr(a) - pr(b) || a.position - b.position,
    priority: (a, b) => pr(a) - pr(b) || due(a).localeCompare(due(b)),
    due: (a, b) => due(a).localeCompare(due(b)) || pr(a) - pr(b),
    created: (a, b) => b.created_at.localeCompare(a.created_at),
    updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
    title: (a, b) => a.title.localeCompare(b.title),
    position: (a, b) => a.position - b.position || a.id - b.id,
  }[sort];
  return [...list].sort(cmp);
}

export function applyFilters(tasks, f, meId) {
  const q = (f.q || '').trim().toLowerCase();
  return tasks.filter((t) => {
    if (!f.subtasks && t.parent_id) return false;
    if (f.project && (f.project === 'none' ? t.project_id : t.project_id !== Number(f.project))) return false;
    if (f.assignee) {
      if (f.assignee === 'me' && !t.assignee_ids.includes(meId)) return false;
      if (f.assignee === 'none' && t.assignee_ids.length) return false;
      if (!['me', 'none'].includes(f.assignee) && !t.assignee_ids.includes(Number(f.assignee))) return false;
    }
    if (f.priority && t.priority !== f.priority) return false;
    if (f.label && !t.label_ids.includes(Number(f.label))) return false;
    if (f.hideDone && t.status === 'done') return false;
    if (f.due === 'overdue' && !dueInfo(t)?.overdue) return false;
    if (f.due === 'week' && !(t.due_date && t.due_date <= addDays(todayStr(), 7) && t.status !== 'done')) return false;
    if (f.due === 'none' && t.due_date) return false;
    if (q && !(t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || `#${t.id}` === q)) return false;
    return true;
  });
}

export function renderMentions(text, usersById) {
  // returns array of strings / mention objects for rendering
  const parts = [];
  let last = 0;
  for (const m of String(text).matchAll(/@\[([^\]]+)\]\((\d+)\)/g)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ mention: usersById[m[2]]?.name || m[1], id: Number(m[2]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
