import { Router } from 'express';
import { db, now, currentTeamId, setTeamNext, teamTimeZone, zonedTime } from '../db.js';
import { broadcast } from '../realtime.js';
import { notify } from '../services.js';

const router = Router();
const realDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const dateTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
const realDateTime = (value) => dateTime.test(value || '') && !Number.isNaN(Date.parse(`${value}:00Z`)) && new Date(`${value}:00Z`).toISOString().slice(0, 16) === value;
const validTeamTime = (value) => {
  const instant = new Date(zonedTime(value.slice(0, 10), value.slice(11, 16)));
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: teamTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant).map((p) => [p.type, p.value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}` === value;
};
export const EVENT_REMINDERS = [1440, 240, 60, 30, 15, 5, 0];
const cleanReminders = (value) => [...new Set(value || [])].map(Number).sort((a, b) => b - a);
const read = (id) => {
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  if (!event) return null;
  return { ...event, reminder_minutes: JSON.parse(event.reminder_minutes || '[]'), attendee_ids: db.prepare('SELECT user_id FROM event_attendees WHERE event_id = ?').all(id).map((r) => r.user_id), attendee_statuses: db.prepare('SELECT user_id, status FROM event_attendees WHERE event_id = ?').all(id) };
};
const validate = (body) => {
  if (!String(body.title || '').trim() || String(body.title).length > 200) return 'Give the event a title under 200 characters';
  if (!realDateTime(body.starts_at) || !realDateTime(body.ends_at) || body.starts_at >= body.ends_at) return 'Choose a valid start and end time';
  if (!validTeamTime(body.starts_at) || !validTeamTime(body.ends_at)) return 'That time does not exist in the team timezone';
  if (String(body.description || '').length > 4000 || String(body.location || '').length > 300) return 'Event details are too long';
  if (!Array.isArray(body.reminder_minutes || []) || (body.reminder_minutes || []).length > EVENT_REMINDERS.length || (body.reminder_minutes || []).some((m) => !Number.isInteger(m) || !EVENT_REMINDERS.includes(m))) return 'Choose valid event reminders';
  if (!Array.isArray(body.attendee_ids) || body.attendee_ids.length > 500 || body.attendee_ids.some((id) => !Number.isInteger(id))) return 'Choose valid attendees';
  const valid = db.prepare(`SELECT id FROM users WHERE active = 1 AND id IN (${body.attendee_ids.map(() => '?').join(',') || 'NULL'})`).all(...body.attendee_ids);
  if (valid.length !== new Set(body.attendee_ids).size) return 'An attendee is not in this team';
  return null;
};

router.get('/', (req, res) => {
  const from = String(req.query.from || '').slice(0, 16);
  const to = String(req.query.to || '').slice(0, 16);
  if (from && !dateTime.test(from) || to && !dateTime.test(to)) return res.status(400).json({ error: 'Invalid date range' });
  const rows = db.prepare('SELECT id FROM events WHERE (? = \'\' OR ends_at > ?) AND (? = \'\' OR starts_at < ?) ORDER BY starts_at LIMIT 2000').all(from, from, to, to);
  res.json(rows.map((r) => read(r.id)));
});

router.get('/leave', (req, res) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  if ((from && !realDate(from)) || (to && !realDate(to))) return res.status(400).json({ error: 'Invalid date range' });
  res.json(db.prepare("SELECT id, user_id, starts_on, ends_on, label FROM calendar_leave WHERE (? = '' OR ends_on >= ?) AND (? = '' OR starts_on < ?) ORDER BY starts_on LIMIT 2000").all(from, from, to, to));
});
router.post('/leave', (req, res) => {
  const { starts_on, ends_on } = req.body || {};
  const label = String(req.body?.label || 'Out of office').trim();
  if (!realDate(starts_on) || !realDate(ends_on) || starts_on > ends_on || !label || label.length > 100) return res.status(400).json({ error: 'Choose valid leave dates and a short label' });
  const info = db.prepare('INSERT INTO calendar_leave (user_id, starts_on, ends_on, label) VALUES (?, ?, ?, ?)').run(req.user.id, starts_on, ends_on, label);
  const leave = db.prepare('SELECT id, user_id, starts_on, ends_on, label FROM calendar_leave WHERE id = ?').get(info.lastInsertRowid);
  broadcast('event:leave-created', leave);
  res.status(201).json(leave);
});
router.delete('/leave/:id', (req, res) => {
  const leave = db.prepare('SELECT * FROM calendar_leave WHERE id = ?').get(Number(req.params.id));
  if (!leave) return res.status(404).json({ error: 'Leave not found' });
  if (leave.user_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only the owner or a team manager can remove this leave' });
  db.prepare('DELETE FROM calendar_leave WHERE id = ?').run(leave.id);
  broadcast('event:leave-deleted', { id: leave.id });
  res.json({ ok: true });
});
router.patch('/:id/response', (req, res) => {
  const id = Number(req.params.id);
  if (!['accepted', 'declined'].includes(req.body?.status)) return res.status(400).json({ error: 'Choose accept or decline' });
  const changed = db.prepare('UPDATE event_attendees SET status = ? WHERE event_id = ? AND user_id = ?').run(req.body.status, id, req.user.id);
  if (!changed.changes) return res.status(403).json({ error: 'You are not invited to this event' });
  const event = read(id);
  broadcast('event:updated', event);
  res.json(event);
});

router.get('/:id', (req, res) => {
  const event = read(Number(req.params.id));
  if (!event) return res.status(404).json({ error: 'Event not found' });
  res.json(event);
});

router.post('/', (req, res) => {
  const body = req.body || {};
  const error = validate(body);
  if (error) return res.status(400).json({ error });
  const info = db.prepare('INSERT INTO events (title, description, starts_at, ends_at, location, creator_id, reminder_minutes) VALUES (?, ?, ?, ?, ?, ?, ?)').run(String(body.title).trim(), body.description || '', body.starts_at, body.ends_at, body.location || '', req.user.id, JSON.stringify(cleanReminders(body.reminder_minutes)));
  const id = Number(info.lastInsertRowid);
  for (const uid of new Set(body.attendee_ids)) db.prepare('INSERT INTO event_attendees (event_id, user_id) VALUES (?, ?)').run(id, uid);
  const event = read(id);
  notify(event.attendee_ids, { actorId: req.user.id, taskId: null, type: 'event', message: `${req.user.name} invited you to “${event.title}” on ${event.starts_at.replace('T', ' at ')}`, link: `event:${id}` });
  broadcast('event:created', event);
  setTeamNext('reminder', currentTeamId(), 0);
  res.status(201).json(event);
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const old = read(id);
  if (!old) return res.status(404).json({ error: 'Event not found' });
  if (old.creator_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only the creator or a team manager can edit this event' });
  const body = { ...old, ...req.body };
  const error = validate(body);
  if (error) return res.status(400).json({ error });
  db.prepare('UPDATE events SET title = ?, description = ?, starts_at = ?, ends_at = ?, location = ?, reminder_minutes = ?, updated_at = ? WHERE id = ?').run(String(body.title).trim(), body.description || '', body.starts_at, body.ends_at, body.location || '', JSON.stringify(cleanReminders(body.reminder_minutes)), now(), id);
  if (body.attendee_ids.length) db.prepare(`DELETE FROM event_attendees WHERE event_id = ? AND user_id NOT IN (${body.attendee_ids.map(() => '?').join(',')})`).run(id, ...body.attendee_ids);
  else db.prepare('DELETE FROM event_attendees WHERE event_id = ?').run(id);
  for (const uid of new Set(body.attendee_ids)) db.prepare('INSERT OR IGNORE INTO event_attendees (event_id, user_id) VALUES (?, ?)').run(id, uid);
  const event = read(id);
  notify(event.attendee_ids.filter((uid) => !old.attendee_ids.includes(uid)), { actorId: req.user.id, taskId: null, type: 'event', message: `${req.user.name} invited you to “${event.title}” on ${event.starts_at.replace('T', ' at ')}`, link: `event:${id}` });
  broadcast('event:updated', event);
  setTeamNext('reminder', currentTeamId(), 0);
  res.json(event);
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const old = read(id);
  if (!old) return res.status(404).json({ error: 'Event not found' });
  if (old.creator_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only the creator or a team manager can delete this event' });
  db.prepare('DELETE FROM events WHERE id = ?').run(id);
  setTeamNext('reminder', currentTeamId(), 0);
  broadcast('event:deleted', { id });
  res.json({ ok: true });
});

export default router;
