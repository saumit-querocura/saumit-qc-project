import { Router } from 'express';
import { db, now } from '../db.js';
import { broadcast } from '../realtime.js';
import { notify } from '../services.js';

const router = Router();
const dateTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
const realDateTime = (value) => dateTime.test(value || '') && !Number.isNaN(Date.parse(`${value}:00Z`)) && new Date(`${value}:00Z`).toISOString().slice(0, 16) === value;
const read = (id) => {
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  if (!event) return null;
  return { ...event, attendee_ids: db.prepare('SELECT user_id FROM event_attendees WHERE event_id = ?').all(id).map((r) => r.user_id) };
};
const validate = (body) => {
  if (!String(body.title || '').trim() || String(body.title).length > 200) return 'Give the event a title under 200 characters';
  if (!realDateTime(body.starts_at) || !realDateTime(body.ends_at) || body.starts_at >= body.ends_at) return 'Choose a valid start and end time';
  if (String(body.description || '').length > 4000 || String(body.location || '').length > 300) return 'Event details are too long';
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

router.post('/', (req, res) => {
  const body = req.body || {};
  const error = validate(body);
  if (error) return res.status(400).json({ error });
  const info = db.prepare('INSERT INTO events (title, description, starts_at, ends_at, location, creator_id) VALUES (?, ?, ?, ?, ?, ?)').run(String(body.title).trim(), body.description || '', body.starts_at, body.ends_at, body.location || '', req.user.id);
  const id = Number(info.lastInsertRowid);
  for (const uid of new Set(body.attendee_ids)) db.prepare('INSERT INTO event_attendees (event_id, user_id) VALUES (?, ?)').run(id, uid);
  const event = read(id);
  notify(event.attendee_ids, { actorId: req.user.id, taskId: null, type: 'event', message: `${req.user.name} invited you to “${event.title}” on ${event.starts_at.replace('T', ' at ')}`, link: `event:${id}` });
  broadcast('event:created', event);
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
  db.prepare('UPDATE events SET title = ?, description = ?, starts_at = ?, ends_at = ?, location = ?, updated_at = ? WHERE id = ?').run(String(body.title).trim(), body.description || '', body.starts_at, body.ends_at, body.location || '', now(), id);
  db.prepare('DELETE FROM event_attendees WHERE event_id = ?').run(id);
  for (const uid of new Set(body.attendee_ids)) db.prepare('INSERT INTO event_attendees (event_id, user_id) VALUES (?, ?)').run(id, uid);
  const event = read(id);
  notify(event.attendee_ids.filter((uid) => !old.attendee_ids.includes(uid)), { actorId: req.user.id, taskId: null, type: 'event', message: `${req.user.name} invited you to “${event.title}” on ${event.starts_at.replace('T', ' at ')}`, link: `event:${id}` });
  broadcast('event:updated', event);
  res.json(event);
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const old = read(id);
  if (!old) return res.status(404).json({ error: 'Event not found' });
  if (old.creator_id !== req.user.id && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only the creator or a team manager can delete this event' });
  db.prepare('DELETE FROM events WHERE id = ?').run(id);
  broadcast('event:deleted', { id });
  res.json({ ok: true });
});

export default router;
