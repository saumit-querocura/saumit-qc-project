// Finding work the way people ask for it: "overdue", "Rohan's urgent tasks", "due this week", and noticing
// when a new task repeats one that's already open. Pure functions: callers decide what to show.
import { findPerson } from './smart-intent.js';

const STOP = new Set(['a', 'an', 'the', 'to', 'for', 'of', 'and', 'or', 'in', 'on', 'at', 'with', 'by', 'from', 'my', 'our', 'your', 'this', 'that', 'is', 'be', 'up', 'out', 'task', 'tasks']);
const words = (text) => String(text || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
  .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.replace(/(?:ing|es|s)$/, '') || w);

/** Open tasks whose titles say nearly the same thing (most meaningful words shared). Best match first. */
export function similarTasks(title, tasks, { limit = 3 } = {}) {
  const mine = new Set(words(title));
  if (mine.size < 2) return [];
  return tasks
    .filter((t) => t.status !== 'done' && !t.archived_at)
    .map((t) => {
      const theirs = new Set(words(t.title));
      let shared = 0;
      for (const w of mine) if (theirs.has(w)) shared++;
      const score = shared / Math.max(mine.size, theirs.size);
      return { task: t, score, shared };
    })
    .filter((m) => m.shared >= 2 && m.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.task);
}

const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Read a search like "Rohan's overdue tasks" or "urgent due this week". Returns null when nothing in it is a
 * filter, otherwise { label, test(task), rest } where rest is what's left to match against titles.
 */
export function readQuery(input, { users = [], me = null, projects = [], today = new Date() } = {}) {
  let q = ` ${String(input || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()} `;
  if (q.trim().length < 3) return null;
  const tests = [], labels = [];
  const take = (re, label, test) => { if (re.test(q)) { q = q.replace(re, ' '); labels.push(label); tests.push(test); return true; } return false; };
  const t0 = dayStr(today);
  const plus = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return dayStr(d); };
  const weekEnd = plus(7 - (today.getDay() || 7));
  const open = (t) => t.status !== 'done';
  take(/\b(?:overdue|late|past due|missed)\b/, 'Overdue', (t) => open(t) && t.due_date && t.due_date < t0);
  take(/\bdue today\b|\btoday'?s?\b/, 'Due today', (t) => open(t) && t.due_date === t0);
  take(/\bdue tomorrow\b|\btomorrow\b/, 'Due tomorrow', (t) => open(t) && t.due_date === plus(1));
  take(/\b(?:due )?this week\b/, 'Due this week', (t) => open(t) && t.due_date && t.due_date >= t0 && t.due_date <= weekEnd);
  take(/\b(?:due )?next week\b/, 'Due next week', (t) => open(t) && t.due_date && t.due_date > weekEnd && t.due_date <= plus(7 - (today.getDay() || 7) + 7));
  take(/\b(?:no|without(?: a)?) (?:due )?date\b|\bundated\b/, 'No due date', (t) => open(t) && !t.due_date);
  take(/\burgent\b/, 'Urgent', (t) => t.priority === 'urgent');
  take(/\bhigh(?: priority)?\b|\bimportant\b/, 'High priority', (t) => t.priority === 'high' || t.priority === 'urgent');
  take(/\bblocked\b|\bstuck\b/, 'Blocked', (t) => t.status === 'blocked' || t.blocked);
  take(/\bin review\b|\bto review\b|\breview(?:ing)?\b(?= *$)/, 'In review', (t) => t.status === 'review');
  take(/\bin progress\b|\bongoing\b|\bstarted\b/, 'In progress', (t) => t.status === 'in_progress');
  take(/\b(?:done|completed|finished)\b/, 'Done', (t) => t.status === 'done');
  take(/\bunassigned\b|\bnobody'?s\b|\bno owner\b/, 'Unassigned', (t) => !t.assignee_ids?.length);
  take(/\b(?:my|mine|assigned to me|for me)\b/, 'Mine', (t) => me && t.assignee_ids?.includes(me.id));
  // People: "rohan's", "for rohan", "assigned to rohan", "@rohan", "rohan tasks"
  const person = q.match(/\b(?:assigned to|for|by|from|@)\s*([\p{L}][\p{L}.-]+)\b|(?:^|\s)@?([\p{L}][\p{L}.-]+)'s\b/u);
  const who = person && findPerson(person[1] || person[2], users);
  if (who) { q = q.replace(person[0], ' '); labels.push(who.name.split(' ')[0]); tests.push((t) => t.assignee_ids?.includes(who.id)); }
  else {
    for (const w of q.trim().split(' ')) {
      const u = w.length > 2 && findPerson(w, users);
      if (u && labels.length) { q = q.replace(new RegExp(`\\b${w}\\b`), ' '); labels.push(u.name.split(' ')[0]); tests.push((t) => t.assignee_ids?.includes(u.id)); break; }
    }
  }
  const proj = projects.find((p) => !p.archived && q.includes(` ${p.name.toLowerCase()} `));
  if (proj && labels.length) { q = q.replace(proj.name.toLowerCase(), ' '); labels.push(proj.name); tests.push((t) => t.project_id === proj.id); }
  if (!tests.length) return null;
  const rest = q.replace(/\b(?:tasks?|work|items?|things?|show|find|all|what'?s|what is|me|is|are|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    label: labels.join(' · '),
    rest,
    test: (t) => !t.archived_at && tests.every((f) => f(t)) && (!rest || t.title.toLowerCase().includes(rest)),
  };
}
