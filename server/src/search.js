// Search with filters, across messages (and thread replies), tasks, notebook pages, files and people.
// Every word must appear (in any order). Filters: who, where, when, task status. The person only ever sees
// what they could open: chats they're in, notebooks shared with them.
import { Router } from 'express';
import { db, zonedTime } from './db.js';
import { hydrate } from './services.js';
import { visibleSql } from './task-access.js';
import { myConversationIds } from './routes/collab.js';
import { notebookAccess } from './routes/notebooks.js';

export const SEARCH_TYPES = ['messages', 'tasks', 'pages', 'files', 'people'];
const int = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const esc = (w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

/** Every word in at least one of these columns: "(a LIKE w1 OR b LIKE w1) AND (a LIKE w2 OR b LIKE w2)". */
function wordsClause(words, cols) {
  if (!words.length) return { sql: '1', args: [] };
  return {
    sql: words.map(() => `(${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`).join(' AND '),
    args: words.flatMap((w) => cols.map(() => esc(w))),
  };
}
const snippet = (text, words) => {
  const t = String(text || '').replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').replace(/\s+/g, ' ').trim();
  const lower = t.toLowerCase();
  const at = words.map((w) => lower.indexOf(w.toLowerCase())).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 50);
  return `${start > 0 ? '…' : ''}${t.slice(start, start + 220)}${start + 220 < t.length ? '…' : ''}`;
};

export function readFilters(q) {
  const words = String(q.q || '').trim().slice(0, 200).split(/\s+/).filter((w) => w.length >= 1).slice(0, 8);
  const after = day(q.after), before = day(q.before);
  return {
    words, type: SEARCH_TYPES.includes(q.type) ? q.type : 'all',
    from: int(q.from), chat: int(q.chat), project: int(q.project), status: ['open', 'done'].includes(q.status) ? q.status : null,
    after: after ? new Date(zonedTime(after, '00:00')).toISOString() : null,
    before: before ? new Date(zonedTime(nextDay(before), '00:00')).toISOString() : null,
    offset: Math.max(0, Math.min(Number(q.offset) || 0, 5000)), limit: Math.max(1, Math.min(Number(q.limit) || 20, 50)),
  };
}

function searchMessages(f, user, { count = false } = {}) {
  const convs = myConversationIds(user.id);
  if (!convs.length || f.project || f.status) return count ? 0 : [];
  const where = (alias, bodyCol, convCol, userCol, timeCol) => {
    const w = wordsClause(f.words, [bodyCol]);
    const parts = [w.sql, `${convCol} IN (${convs.map(() => '?').join(',')})`];
    const args = [...w.args, ...convs];
    if (f.chat) { parts.push(`${convCol} = ?`); args.push(f.chat); }
    if (f.from) { parts.push(`${userCol} = ?`); args.push(f.from); }
    if (f.after) { parts.push(`${timeCol} >= ?`); args.push(f.after); }
    if (f.before) { parts.push(`${timeCol} < ?`); args.push(f.before); }
    return { sql: parts.join(' AND '), args };
  };
  const a = where('m', 'm.body', 'm.conversation_id', 'm.user_id', 'm.created_at');
  const b = where('r', 'r.body', 'm.conversation_id', 'r.user_id', 'r.created_at');
  const union = `SELECT 'message' src, m.id, m.id root_id, m.conversation_id, m.user_id, m.body, m.created_at FROM messages m WHERE m.kind = 'text' AND ${a.sql}
    UNION ALL SELECT 'reply' src, r.id, r.root_id, m.conversation_id, r.user_id, r.body, r.created_at FROM chat_thread_replies r JOIN messages m ON m.id = r.root_id WHERE ${b.sql}`;
  if (count) return db.prepare(`SELECT COUNT(*) n FROM (${union})`).get(...a.args, ...b.args).n;
  return db.prepare(`${union} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...a.args, ...b.args, f.limit, f.offset)
    .map((m) => ({ type: 'message', id: `${m.src}-${m.id}`, message_id: m.root_id, thread_reply: m.src === 'reply', conversation_id: m.conversation_id, user_id: m.user_id, created_at: m.created_at, text: snippet(m.body, f.words) }));
}

function searchTasks(f, user, { count = false } = {}) {
  if (f.chat) return count ? 0 : [];
  const w = wordsClause(f.words, ['t.title', 't.description']);
  const parts = [w.sql, 't.archived_at IS NULL', visibleSql('t', user.id)];
  const args = [...w.args];
  if (f.words.length === 1 && /^#?\d+$/.test(f.words[0])) { parts[0] = `(${parts[0]} OR t.id = ?)`; args.push(Number(f.words[0].replace('#', ''))); }
  if (f.project) { parts.push('t.project_id = ?'); args.push(f.project); }
  if (f.status === 'open') parts.push("t.status <> 'done'");
  if (f.status === 'done') parts.push("t.status = 'done'");
  if (f.from) { parts.push('(t.creator_id = ? OR EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ?))'); args.push(f.from, f.from); }
  if (f.after) { parts.push('t.updated_at >= ?'); args.push(f.after); }
  if (f.before) { parts.push('t.updated_at < ?'); args.push(f.before); }
  const sql = parts.join(' AND ');
  if (count) return db.prepare(`SELECT COUNT(*) n FROM tasks t WHERE ${sql}`).get(...args).n;
  const rows = db.prepare(`SELECT t.* FROM tasks t WHERE ${sql} ORDER BY (t.status = 'done'), t.updated_at DESC LIMIT ? OFFSET ?`).all(...args, f.limit, f.offset);
  return hydrate(rows).map((t) => ({ type: 'task', id: `task-${t.id}`, task_id: t.id, title: t.title, status: t.status, priority: t.priority, project_id: t.project_id, assignee_ids: t.assignee_ids, due_date: t.due_date, created_at: t.updated_at, text: t.description ? snippet(t.description, f.words) : '' }));
}

function pageRows(f, user) {
  if (f.chat || f.status) return [];
  const w = wordsClause(f.words, ['p.title', 'p.text', 'n.title']);
  const parts = [w.sql]; const args = [...w.args];
  if (f.from) { parts.push('(p.updated_by = ? OR p.created_by = ?)'); args.push(f.from, f.from); }
  if (f.after) { parts.push('p.updated_at >= ?'); args.push(f.after); }
  if (f.before) { parts.push('p.updated_at < ?'); args.push(f.before); }
  const nbCache = new Map();
  const canRead = (id) => {
    if (!nbCache.has(id)) nbCache.set(id, !!notebookAccess(db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id), user.id, user));
    return nbCache.get(id);
  };
  return db.prepare(`SELECT p.id, p.title, p.icon, p.notebook_id, p.text, p.updated_at, p.updated_by, n.title nb_title, n.icon nb_icon FROM notebook_pages p JOIN notebooks n ON n.id = p.notebook_id
    WHERE ${parts.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 1000`).all(...args).filter((p) => canRead(p.notebook_id));
}
function searchPages(f, user, { count = false } = {}) {
  const rows = pageRows(f, user);
  if (count) return rows.length;
  return rows.slice(f.offset, f.offset + f.limit).map((p) => ({ type: 'page', id: `page-${p.id}`, page_id: p.id, notebook_id: p.notebook_id, title: p.title || 'Untitled', icon: p.icon, notebook: `${p.nb_icon || '📓'} ${p.nb_title}`, user_id: p.updated_by, created_at: p.updated_at, text: snippet(p.text, f.words) }));
}

function searchFiles(f, user, { count = false } = {}) {
  if (f.status) return count ? 0 : [];
  const convs = myConversationIds(user.id);
  const inConvs = convs.length ? `IN (${convs.map(() => '?').join(',')})` : 'IN (NULL)';
  const w = wordsClause(f.words, ['a.name']);
  const parts = [w.sql, `((a.task_id IS NOT NULL AND ${visibleSql('t', user.id)}) OR m.conversation_id ${inConvs})`];
  const args = [...w.args, ...convs];
  if (f.chat) { parts.push('m.conversation_id = ?'); args.push(f.chat); }
  if (f.project) { parts.push('t.project_id = ?'); args.push(f.project); }
  if (f.from) { parts.push('a.user_id = ?'); args.push(f.from); }
  if (f.after) { parts.push('a.created_at >= ?'); args.push(f.after); }
  if (f.before) { parts.push('a.created_at < ?'); args.push(f.before); }
  const from = 'FROM attachments a LEFT JOIN tasks t ON t.id = a.task_id LEFT JOIN messages m ON m.id = a.message_id';
  if (count) return db.prepare(`SELECT COUNT(*) n ${from} WHERE ${parts.join(' AND ')}`).get(...args).n;
  return db.prepare(`SELECT a.*, t.title task_title, m.conversation_id ${from} WHERE ${parts.join(' AND ')} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(...args, f.limit, f.offset)
    .map((a) => ({ type: 'file', id: `file-${a.id}`, file_id: a.id, name: a.name, mime: a.mime, size: a.size, task_id: a.task_id, task_title: a.task_title, conversation_id: a.conversation_id, user_id: a.user_id, created_at: a.created_at }));
}

function searchPeople(f, _user, { count = false } = {}) {
  if (f.chat || f.project || f.status || f.from || f.after || f.before || !f.words.length) return count ? 0 : [];
  const w = wordsClause(f.words, ['name', 'email', 'title']);
  if (count) return db.prepare(`SELECT COUNT(*) n FROM users WHERE active = 1 AND ${w.sql}`).get(...w.args).n;
  return db.prepare(`SELECT id, name, title FROM users WHERE active = 1 AND ${w.sql} ORDER BY name LIMIT ? OFFSET ?`).all(...w.args, f.limit, f.offset)
    .map((u) => ({ type: 'person', id: `person-${u.id}`, user_id: u.id, title: u.name, text: u.title || '' }));
}

/** Letters to add, drop, change or swap to turn one word into the other, giving up past `max`. */
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

/** Nothing matched: the same search with likely typos put right ("baner" → "banner"), using only words this person can already see. */
export function suggestSearch(q, user) {
  const typed = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!typed.some((w) => w.length >= 4)) return null;
  const convs = myConversationIds(user.id);
  const texts = [
    ...db.prepare(`SELECT t.title x FROM tasks t WHERE t.archived_at IS NULL AND ${visibleSql('t', user.id)} ORDER BY t.updated_at DESC LIMIT 2000`).all(),
    ...pageRows({ words: [] }, user).map((p) => ({ x: `${p.title} ${p.nb_title}` })),
    ...db.prepare('SELECT name x FROM users WHERE active = 1').all(), ...db.prepare('SELECT name x FROM projects').all(),
    ...(convs.length ? db.prepare(`SELECT body x FROM messages WHERE kind = 'text' AND conversation_id IN (${convs.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1000`).all(...convs) : []),
  ];
  const seen = new Map();
  for (const { x } of texts) for (const w of String(x || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) || []) seen.set(w, (seen.get(w) || 0) + 1);
  let changed = false;
  const fixed = typed.map((w) => {
    if (w.length < 4 || [...seen.keys()].some((known) => known.includes(w))) return w;
    const max = w.length >= 8 ? 2 : 1;
    let best = null;
    for (const [known, uses] of seen) {
      const d = editDistance(w, known, max);
      if (d <= max && (!best || d < best.d || (d === best.d && uses > best.uses))) best = { d, uses, known };
    }
    if (best) changed = true;
    return best ? best.known : w;
  });
  return changed ? fixed.join(' ') : null;
}

const BY_TYPE = { messages: searchMessages, tasks: searchTasks, pages: searchPages, files: searchFiles, people: searchPeople };

export function mountSearchRoutes(app) {
  const r = Router();
  r.get('/search/all', (req, res) => {
    const f = readFilters(req.query);
    const filtered = f.from || f.chat || f.project || f.status || f.after || f.before;
    const counts = Object.fromEntries(SEARCH_TYPES.map((t) => [t, 0]));
    if (!f.words.join('').length && !filtered) return res.json({ counts, results: {}, total: 0 });
    if (f.words.join('').length === 1 && !filtered) return res.json({ counts, results: {}, total: 0, hint: 'Type at least two letters' });
    for (const t of SEARCH_TYPES) counts[t] = BY_TYPE[t](f, req.user, { count: true });
    const results = {};
    if (f.type === 'all') for (const t of SEARCH_TYPES) results[t] = counts[t] ? BY_TYPE[t]({ ...f, limit: t === 'people' ? 6 : 5, offset: 0 }, req.user) : [];
    else results[f.type] = BY_TYPE[f.type](f, req.user);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    res.json({ counts, results, total, words: f.words, ...(total ? {} : { suggest: suggestSearch(req.query.q, req.user) }) });
  });
  app.use('/api', r);
}
