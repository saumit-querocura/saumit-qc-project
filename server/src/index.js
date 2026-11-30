import express from 'express';
import cors from 'cors';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { db, getSetting, setSetting, now, localDay, tx, DB_PATH, purgeWal } from './db.js';
import { signToken, publicUser, requireAuth, requireRole } from './auth.js';
import { attachRealtime, broadcast, onlineUserIds, closeRealtime } from './realtime.js';
import { hydrate, broadcastTask } from './services.js';
import tasksRouter from './routes/tasks.js';
import organizeRouter, { deliverDueReminders } from './routes/organize.js';
import { createBackup, listBackups, startBackupSchedule, integrityOk, BACKUP_DIR, copyStatus, setCopyDir, purgeBackups } from './backup.js';
import { notify } from './services.js';
import { teamDigest, standup, taskSummary, digestSettings, saveDigestSettings, startDigestScheduler } from './digest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4300);
const VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')).version;
const PALETTE = ['#0e8f83', '#7c6fdb', '#2f8fd1', '#f0765a', '#e0a52c', '#5fc9bd', '#c0508a', '#3e7d4f'];

const app = express();
// Behind a tunnel or reverse proxy on this machine (Cloudflare Tunnel, Caddy, nginx), trust the
// forwarded client address from the local proxy only, so per-person rate limits keep working.
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// Simple in-memory rate limit for auth endpoints
const attempts = new Map();
function clientIp(req) {
  // Cloudflare sends the visitor's address; only believe it when the request came through the local tunnel.
  const viaLocal = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  return (viaLocal && req.headers['cf-connecting-ip']) || req.ip;
}
function rateLimit(req, res, next) {
  const key = `${clientIp(req)}|${String(req.body?.email || '').toLowerCase().slice(0, 120)}`;
  const t = Date.now();
  if (attempts.size > 5000) for (const [k, v] of attempts) if (!v.some((x) => t - x < 10 * 60 * 1000)) attempts.delete(k);
  const list = (attempts.get(key) || []).filter((x) => t - x < 10 * 60 * 1000);
  if (list.length >= 30) return bad(res, 'Too many attempts, try again in a few minutes', 429);
  list.push(t);
  attempts.set(key, list);
  next();
}

// ---- public ---------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  const users = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  res.json({ ok: true, app: 'x-factor', version: VERSION, team: getSetting('team_name'), team_id: getSetting('team_id'), needs_setup: users === 0 });
});

app.post('/api/auth/register', rateLimit, (req, res) => {
  const { name, email, password, invite_code } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) return bad(res, 'Name, email and password are required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 'Enter a valid email');
  if (password.length < 8) return bad(res, 'Password must be at least 8 characters');
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const isFirst = count === 0;
  if (!isFirst && String(invite_code || '').trim().toUpperCase() !== getSetting('invite_code').toUpperCase()) {
    return bad(res, 'That team invite code is not valid. Ask an admin for the current code.', 403);
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.trim())) return bad(res, 'An account with that email already exists', 409);
  const info = db.prepare('INSERT INTO users (email, name, password_hash, role, color) VALUES (?, ?, ?, ?, ?)').run(
    email.trim(), name.trim(), bcrypt.hashSync(password, 10), isFirst ? 'admin' : 'member', PALETTE[count % PALETTE.length]
  );
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('user:updated', publicUser(user));
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

app.post('/api/auth/login', rateLimit, (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) return bad(res, 'Wrong email or password', 401);
  if (!user.active) return bad(res, 'This account has been deactivated. Contact an admin.', 403);
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
});

// ---- everything below requires a signed-in team member --------------------
app.use('/api', requireAuth);

app.get('/api/me', (req, res) => res.json(publicUser(req.user)));

app.patch('/api/me', (req, res) => {
  const { name, title, color, current_password, new_password, avatar } = req.body || {};
  const u = req.user;
  if (avatar !== undefined) {
    if (avatar !== null && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(avatar))) return bad(res, 'The photo must be a JPEG, PNG or WebP image');
    if (avatar && avatar.length > 300_000) return bad(res, 'That photo is too large; please choose a smaller one');
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, u.id);
  }
  if (new_password) {
    if (!bcrypt.compareSync(String(current_password || ''), u.password_hash)) return bad(res, 'Current password is incorrect', 403);
    if (new_password.length < 8) return bad(res, 'New password must be at least 8 characters');
    db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(bcrypt.hashSync(new_password, 10), u.id);
  }
  db.prepare('UPDATE users SET name = ?, title = ?, color = ? WHERE id = ?').run(name?.trim() || u.name, title ?? u.title, color || u.color, u.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
  const updated = publicUser(fresh);
  broadcast('user:updated', updated);
  // A new password signs out other devices; give this device a fresh session.
  res.json(new_password ? { ...updated, token: signToken(fresh) } : updated);
});

app.get('/api/bootstrap', (req, res) => {
  const isAdmin = req.user.role === 'admin';
  res.json({
    me: publicUser(req.user),
    team: { name: getSetting('team_name'), ...(isAdmin ? { invite_code: getSetting('invite_code') } : {}) },
    users: db.prepare('SELECT * FROM users ORDER BY name').all().map(publicUser),
    projects: db.prepare('SELECT * FROM projects ORDER BY archived, name').all(),
    labels: db.prepare('SELECT * FROM labels ORDER BY name').all(),
    online: onlineUserIds(),
    timer: db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').get(req.user.id) || null,
    unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c,
    templates: db.prepare('SELECT * FROM templates ORDER BY name').all().map((t) => ({ ...t, data: JSON.parse(t.data) })),
    views: db.prepare('SELECT * FROM saved_views WHERE user_id = ? OR shared = 1 ORDER BY position, id').all(req.user.id).map((v) => ({ ...v, shared: !!v.shared, config: JSON.parse(v.config) })),
  });
});

// ---- team & users (admin) -------------------------------------------------
app.patch('/api/team', requireRole('admin'), (req, res) => {
  if (req.body?.name?.trim()) setSetting('team_name', req.body.name.trim());
  if (req.body?.regenerate_invite) setSetting('invite_code', crypto.randomBytes(4).toString('hex').toUpperCase());
  const team = { name: getSetting('team_name'), invite_code: getSetting('invite_code') };
  broadcast('team:updated', { name: team.name });
  res.json(team);
});

app.patch('/api/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return bad(res, 'User not found', 404);
  const { role, active, title } = req.body || {};
  if (id === req.user.id && (role && role !== 'admin' || active === false)) return bad(res, 'You cannot demote or deactivate yourself');
  if (role && !['admin', 'manager', 'member'].includes(role)) return bad(res, 'Unknown role');
  db.prepare('UPDATE users SET role = ?, active = ?, title = ?, token_version = token_version + ? WHERE id = ?').run(role || u.role, active === undefined ? u.active : active ? 1 : 0, title ?? u.title, active === false ? 1 : 0, id);
  const updated = publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  broadcast('user:updated', updated);
  res.json(updated);
});

/** Permanently remove a person's account. Their tasks stay (unassigned from them); optionally their comments go too. */
app.delete('/api/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return bad(res, 'You cannot delete your own account');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return bad(res, 'User not found', 404);
  if (u.role === 'admin' && db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1").get().c <= 1) return bad(res, 'The team needs at least one admin');
  const withComments = ['1', 'true'].includes(String(req.query.delete_comments));
  const touched = db.prepare('SELECT DISTINCT task_id FROM task_assignees WHERE user_id = ?').all(id).map((r) => r.task_id);
  tx(() => {
    if (withComments) db.prepare('DELETE FROM comments WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  });
  purgeWal();
  broadcast('user:deleted', { id });
  touched.forEach((tid) => broadcastTask(tid));
  res.json({ ok: true });
});

app.post('/api/users/:id/reset-password', requireRole('admin'), (req, res) => {
  const temp = crypto.randomBytes(6).toString('base64url');
  const info = db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(bcrypt.hashSync(temp, 10), Number(req.params.id));
  if (!info.changes) return bad(res, 'User not found', 404);
  res.json({ temporary_password: temp });
});

// ---- projects -------------------------------------------------------------
app.post('/api/projects', requireRole('admin', 'manager'), (req, res) => {
  const { name, description, color } = req.body || {};
  if (!name?.trim()) return bad(res, 'Project needs a name');
  const info = db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)').run(name.trim(), description || '', color || '#0e8f83', req.user.id);
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('project:updated', p);
  res.status(201).json(p);
});

app.patch('/api/projects/:id', requireRole('admin', 'manager'), (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(req.params.id));
  if (!p) return bad(res, 'Project not found', 404);
  const { name, description, color, archived } = req.body || {};
  db.prepare('UPDATE projects SET name = ?, description = ?, color = ?, archived = ? WHERE id = ?').run(
    name?.trim() || p.name, description ?? p.description, color || p.color, archived === undefined ? p.archived : archived ? 1 : 0, p.id
  );
  const np = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  broadcast('project:updated', np);
  res.json(np);
});

app.delete('/api/projects/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(id)) return bad(res, 'Project not found', 404);
  const withTasks = ['1', 'true'].includes(String(req.query.with_tasks));
  const taskIds = withTasks ? db.prepare('SELECT id FROM tasks WHERE project_id = ?').all(id).map((t) => t.id) : [];
  tx(() => {
    if (withTasks) db.prepare('DELETE FROM tasks WHERE project_id = ?').run(id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  });
  purgeWal();
  taskIds.forEach((tid) => broadcast('task:deleted', { id: tid }));
  broadcast('project:deleted', { id });
  res.json({ ok: true, deleted_tasks: taskIds.length });
});

// ---- labels ---------------------------------------------------------------
app.post('/api/labels', (req, res) => {
  const { name, color } = req.body || {};
  if (!name?.trim()) return bad(res, 'Label needs a name');
  const existing = db.prepare('SELECT * FROM labels WHERE name = ?').get(name.trim());
  if (existing) return res.json(existing);
  const info = db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(name.trim(), color || '#7c6fdb');
  const l = db.prepare('SELECT * FROM labels WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcast('label:updated', l);
  res.status(201).json(l);
});

app.delete('/api/labels/:id', requireRole('admin', 'manager'), (req, res) => {
  db.prepare('DELETE FROM labels WHERE id = ?').run(Number(req.params.id));
  purgeWal();
  broadcast('label:deleted', { id: Number(req.params.id) });
  res.json({ ok: true });
});

// ---- summaries & digest (computed locally, nothing leaves the server) ------
app.get('/api/digest', (req, res) => {
  const period = ['today', 'yesterday', 'week', '7d'].includes(req.query.period) ? req.query.period : 'today';
  res.json(teamDigest(period));
});
app.get('/api/digest/standup', (req, res) => {
  const id = Number(req.query.user) || req.user.id;
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return bad(res, 'User not found', 404);
  res.json(standup(id));
});
app.get('/api/digest/settings', (_req, res) => res.json(digestSettings()));
app.patch('/api/digest/settings', requireRole('admin'), (req, res) => res.json(saveDigestSettings(req.body || {})));
app.get('/api/tasks/:id/summary', (req, res) => {
  const s = taskSummary(Number(req.params.id));
  if (!s) return bad(res, 'Task not found', 404);
  res.json(s);
});

// ---- tasks ----------------------------------------------------------------
app.use('/api/tasks', tasksRouter);
app.use('/api', organizeRouter);

app.get('/api/timer', (req, res) => {
  res.json(db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').get(req.user.id) || null);
});

app.post('/api/timer/stop', (req, res) => {
  const running = db.prepare('SELECT * FROM time_entries WHERE user_id = ? AND ended_at IS NULL').all(req.user.id);
  running.forEach((e) => {
    db.prepare('UPDATE time_entries SET ended_at = ? WHERE id = ?').run(now(), e.id);
    broadcastTask(e.task_id);
  });
  res.json({ ok: true });
});

// ---- notifications --------------------------------------------------------
app.get('/api/notifications', (req, res) => {
  res.json(db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(req.user.id));
});
app.post('/api/notifications/read', (req, res) => {
  const ids = req.body?.ids;
  if (Array.isArray(ids) && ids.length) {
    db.prepare(`UPDATE notifications SET read = 1 WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`).run(req.user.id, ...ids.map(Number));
  } else {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  }
  res.json({ unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c });
});

app.delete('/api/notifications/:id', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  purgeWal();
  res.json({ unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c });
});
app.delete('/api/notifications', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE user_id = ?').run(req.user.id);
  purgeWal();
  res.json({ unread: 0 });
});

app.post('/api/notifications/test', (req, res) => {
  notify([req.user.id], { actorId: null, taskId: null, type: 'test', message: 'Desktop notifications are working. You will be told when someone assigns you a task, mentions you or nudges you.' });
  res.json({ ok: true });
});

// ---- admin: backups & health --------------------------------------------
app.get('/api/admin/status', requireRole('admin'), (_req, res) => {
  res.json({ database: DB_PATH, integrity_ok: integrityOk(), backup_dir: BACKUP_DIR, backup_copy: copyStatus(), backups: listBackups().slice(0, 20), uptime_s: Math.round(process.uptime()), version: VERSION });
});
app.patch('/api/admin/backup-copy', requireRole('admin'), (req, res) => {
  const dir = String(req.body?.dir || '').trim();
  if (dir && !path.isAbsolute(dir)) return bad(res, 'Choose a full folder path, for example C:\\Users\\you\\OneDrive\\X-factor backups');
  setCopyDir(dir);
  if (dir) { try { createBackup('auto'); } catch (e) { return bad(res, e.message); } }
  res.json(copyStatus());
});

// ---- import from a spreadsheet (CSV parsed in the app) --------------------
app.post('/api/import', requireRole('admin', 'manager'), (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 2000) : null;
  if (!rows?.length) return bad(res, 'Nothing to import');
  const users = db.prepare('SELECT id, name, email FROM users WHERE active = 1').all();
  const findUser = (v) => {
    const k = String(v || '').trim().toLowerCase();
    if (!k) return null;
    return users.find((u) => u.email.toLowerCase() === k || u.name.toLowerCase() === k || u.name.toLowerCase().split(' ')[0] === k)?.id || null;
  };
  const projects = Object.fromEntries(db.prepare('SELECT id, name FROM projects').all().map((p) => [p.name.toLowerCase(), p.id]));
  const labelId = (name) => {
    const n = String(name).trim();
    const ex = db.prepare('SELECT id FROM labels WHERE name = ?').get(n);
    return ex ? ex.id : Number(db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(n, '#7c6fdb').lastInsertRowid);
  };
  // Accept English and Portuguese values, with or without accents.
  const norm = (v) => String(v || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]+/g, '_');
  const prio = (v) => ({ urgent: 'urgent', urgente: 'urgent', high: 'high', alta: 'high', alto: 'high', medium: 'medium', normal: 'medium', media: 'medium', medio: 'medium', low: 'low', baixa: 'low', baixo: 'low' })[norm(v)] || 'medium';
  const status = (v) => ({
    backlog: 'backlog', todo: 'todo', to_do: 'todo', open: 'todo', a_fazer: 'todo', pendente: 'todo', aberto: 'todo', aberta: 'todo',
    in_progress: 'in_progress', doing: 'in_progress', started: 'in_progress', em_andamento: 'in_progress', fazendo: 'in_progress', em_progresso: 'in_progress',
    review: 'review', in_review: 'review', em_revisao: 'review', revisao: 'review',
    done: 'done', complete: 'done', completed: 'done', closed: 'done', concluido: 'done', concluida: 'done', feito: 'done', feita: 'done', finalizado: 'done',
  })[norm(v)] || 'todo';
  const date = (v) => {
    const t = String(v || '').trim();
    if (!t) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); // DD/MM/YYYY (Brazil/Europe)
    if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    return null;
  };
  const skipped = [];
  let created = 0;
  const newIds = [];
  tx(() => {
    rows.forEach((r, i) => {
      const title = String(r.title || '').trim();
      if (!title) { skipped.push({ row: i + 2, reason: 'no title' }); return; }
      let projectId = null;
      if (r.project) {
        const key = String(r.project).trim().toLowerCase();
        projectId = projects[key] || (projects[key] = Number(db.prepare('INSERT INTO projects (name, owner_id) VALUES (?, ?)').run(String(r.project).trim(), req.user.id).lastInsertRowid));
      }
      const st = status(r.status);
      const info = db.prepare(`INSERT INTO tasks (title, description, status, priority, project_id, creator_id, due_date, start_date, estimate_hours, position, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(title.slice(0, 300), String(r.description || '').slice(0, 10000), st, prio(r.priority), projectId, req.user.id,
        date(r.due), date(r.start), Number(r.estimate) || null, (i + 1) * 1024, st === 'done' ? now() : null);
      const id = Number(info.lastInsertRowid);
      const assignees = String(r.assignee || '').split(/[;,]/).map(findUser).filter(Boolean);
      // Imported work is treated as already agreed, so it doesn't flood people with acceptance requests.
      assignees.forEach((u) => db.prepare("INSERT OR IGNORE INTO task_assignees (task_id, user_id, assigned_by, state) VALUES (?, ?, ?, 'accepted')").run(id, u, req.user.id));
      String(r.labels || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean).forEach((l) => db.prepare('INSERT OR IGNORE INTO task_labels (task_id, label_id) VALUES (?, ?)').run(id, labelId(l)));
      if (r.assignee && !assignees.length) skipped.push({ row: i + 2, reason: `no team member matches “${r.assignee}” (task imported unassigned)` });
      newIds.push(id);
      created++;
    });
  });
  broadcast('import:done', { count: created });
  res.status(201).json({ created, skipped });
});
app.post('/api/admin/backup', requireRole('admin'), (_req, res) => {
  const file = createBackup('manual');
  res.json({ ok: true, file: path.basename(file), backups: listBackups().slice(0, 20) });
});
/** Old backups still hold deleted items. This replaces every backup (and the offsite copies) with one fresh one. */
app.post('/api/admin/backups/purge', requireRole('admin'), (_req, res) => {
  const removed = purgeBackups();
  const file = createBackup('auto');
  res.json({ ok: true, removed, file: path.basename(file), backups: listBackups().slice(0, 20) });
});
app.get('/api/admin/backup/download', requireRole('admin'), (_req, res) => {
  const file = createBackup('download');
  res.download(file, path.basename(file), (err) => { if (!err) fs.rmSync(file, { force: true }); });
});

// ---- activity feed & dashboard -------------------------------------------
app.get('/api/activity', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = db.prepare(`SELECT a.*, t.title task_title FROM activity a LEFT JOIN tasks t ON t.id = a.task_id ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(limit);
  res.json(rows.map((a) => ({ ...a, data: JSON.parse(a.data) })));
});

app.get('/api/dashboard', (req, res) => {
  const today = localDay();
  const in7 = localDay(7);
  const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM tasks WHERE parent_id IS NULL GROUP BY status').all().map((r) => [r.status, r.c]));
  const overdue = hydrate(db.prepare(`SELECT * FROM tasks WHERE due_date < ? AND status <> 'done' ORDER BY due_date LIMIT 50`).all(today));
  const dueSoon = hydrate(db.prepare(`SELECT * FROM tasks WHERE due_date BETWEEN ? AND ? AND status <> 'done' ORDER BY due_date LIMIT 50`).all(today, in7));
  const workload = db.prepare(`
    SELECT u.id user_id,
      SUM(CASE WHEN t.status <> 'done' THEN 1 ELSE 0 END) open,
      SUM(CASE WHEN t.status = 'in_progress' THEN 1 ELSE 0 END) in_progress,
      SUM(CASE WHEN t.status <> 'done' AND t.due_date < ? THEN 1 ELSE 0 END) overdue,
      SUM(CASE WHEN t.status = 'done' AND t.completed_at >= ? THEN 1 ELSE 0 END) done_30d,
      COALESCE(SUM(CASE WHEN t.status <> 'done' THEN t.estimate_hours END), 0) est_hours
    FROM users u LEFT JOIN task_assignees a ON a.user_id = u.id LEFT JOIN tasks t ON t.id = a.task_id
    WHERE u.active = 1 GROUP BY u.id`).all(today, new Date(Date.now() - 30 * 864e5).toISOString());
  const days = 14;
  const since = localDay(-(days - 1));
  const doneRows = Object.fromEntries(db.prepare(`SELECT date(completed_at, 'localtime') d, COUNT(*) c FROM tasks WHERE date(completed_at, 'localtime') >= ? GROUP BY d`).all(since).map((r) => [r.d, r.c]));
  const createdRows = Object.fromEntries(db.prepare(`SELECT date(created_at, 'localtime') d, COUNT(*) c FROM tasks WHERE date(created_at, 'localtime') >= ? GROUP BY d`).all(since).map((r) => [r.d, r.c]));
  const trend = Array.from({ length: days }, (_, i) => {
    const d = localDay(-(days - 1 - i));
    return { date: d, completed: doneRows[d] || 0, created: createdRows[d] || 0 };
  });
  const myOpen = db.prepare(`SELECT COUNT(*) c FROM tasks t JOIN task_assignees a ON a.task_id = t.id WHERE a.user_id = ? AND t.status <> 'done'`).get(req.user.id).c;
  const myWeekMinutes = db.prepare(`SELECT COALESCE(SUM((julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 1440), 0) m FROM time_entries WHERE user_id = ? AND started_at >= ?`)
    .get(now(), req.user.id, new Date(Date.now() - 7 * 864e5).toISOString()).m;
  const projects = db.prepare(`SELECT p.id, COUNT(t.id) total, SUM(t.status = 'done') done FROM projects p LEFT JOIN tasks t ON t.project_id = p.id AND t.parent_id IS NULL WHERE p.archived = 0 GROUP BY p.id`).all();
  res.json({ byStatus, overdue, dueSoon, workload, trend, myOpen, myWeekMinutes: Math.round(myWeekMinutes), projects });
});

app.get('/api/export.csv', (req, res) => {
  const users = Object.fromEntries(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const projects = Object.fromEntries(db.prepare('SELECT id, name FROM projects').all().map((p) => [p.id, p.name]));
  const rows = hydrate(db.prepare('SELECT * FROM tasks ORDER BY id').all());
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['ID', 'Title', 'Status', 'Priority', 'Project', 'Assignees', 'Due', 'Estimate (h)', 'Tracked (h)', 'Created', 'Completed'];
  const lines = rows.map((t) => [t.id, t.title, t.status, t.priority, projects[t.project_id], t.assignee_ids.map((i) => users[i]).join('; '), t.due_date,
    t.estimate_hours, (t.tracked_minutes / 60).toFixed(2), t.created_at, t.completed_at].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="querocura-tasks.csv"');
  res.send([header.map(esc).join(','), ...lines].join('\n'));
});

app.use('/api', (_req, res) => bad(res, 'Not found', 404));

// ---- serve the web client (same UI as the desktop app) --------------------
const clientDist = process.env.QC_CLIENT_DIR || path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  express.static.mime.define({ 'application/manifest+json': ['webmanifest'] });
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

process.on('unhandledRejection', (e) => console.error('Unhandled promise rejection', e));

const server = http.createServer(app);
attachRealtime(server);
const timers = [];
if (process.env.QC_DIGEST !== 'off') timers.push(startDigestScheduler());
if (process.env.QC_BACKUPS !== 'off') timers.push(startBackupSchedule());
timers.push(setInterval(() => { try { deliverDueReminders(); } catch (e) { console.error('Reminder delivery failed', e); } }, Number(process.env.QC_REMINDER_INTERVAL_MS) || 30e3));

// Graceful shutdown: finish in-flight requests and close the database cleanly.
let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down…`);
  timers.forEach(clearInterval);
  closeRealtime();
  const done = () => { try { db.close(); } catch { /* already closed */ } };
  // Inside the desktop app (host mode) the app decides when to exit; standalone we exit ourselves.
  const embedded = !!process.versions.electron;
  return new Promise((resolve) => {
    server.close(() => { done(); resolve(); if (!embedded) process.exit(0); });
    server.closeAllConnections?.();
    setTimeout(() => { done(); resolve(); if (!embedded) process.exit(0); }, 3000).unref();
  });
}
export const stop = () => shutdown('stop');
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
export const ready = new Promise((resolve, reject) => {
  server.once('listening', () => resolve({ port: PORT }));
  server.once('error', reject);
});
server.listen(PORT, () => {
  console.log(`X-factor server running on http://localhost:${PORT}`);
  console.log(`Database: ${DB_PATH}`);
  const users = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (users === 0) console.log('No accounts yet: the first person to register becomes the team admin.');
  else console.log(`Team invite code: ${getSetting('invite_code')}`);
});
