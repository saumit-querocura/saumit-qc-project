// Wires integrations into the server: OAuth + MCP for AI assistants, API tokens, webhooks, incoming hooks,
// the calendar feed and the OpenAPI description. See also tokens.js, oauth.js, mcp.js and webhooks.js.
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { accounts, db, inTeam, now, currentTeamId, teamTimeZone, zonedTime } from '../db.js';
import { issueToken, listTokens, revokeToken, normaliseScopes, findToken, hashToken } from './tokens.js';
import { oauthRouter, oauthApprovalRoutes, baseUrl, onConnectionsChanged } from './oauth.js';
import { sendToUser } from '../realtime.js';
import { mountMcp } from './mcp.js';
import { destinationProblem, sendTest, PUBLIC_EVENTS, incomingHandler, detectFormat, FORMATS } from './webhooks.js';
import { openApiDocument } from './openapi.js';
import { mountCalendarRoutes } from './ical-import.js';

const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const sessionOnly = (req, res, next) => (req.apiToken ? bad(res, 'Manage integrations in the Agram app', 403) : next());

/** Routes that must see the raw request body (before the JSON parser): incoming webhooks. */
export function mountBeforeJson(app, { postAppMessage }) {
  const handle = incomingHandler({ inTeam, postAppMessage });
  app.post('/hooks/:token', express.raw({ type: '*/*', limit: '256kb' }), (req, res, next) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    req.rawBody = raw;
    const type = String(req.headers['content-type'] || '');
    try {
      if (/json/.test(type) || /^\s*[{[]/.test(raw)) req.body = raw ? JSON.parse(raw) : {};
      else if (/x-www-form-urlencoded/.test(type)) { const p = new URLSearchParams(raw); req.body = p.has('payload') ? JSON.parse(p.get('payload')) : Object.fromEntries(p); }
      else req.body = raw;
    } catch { return bad(res, 'That is not valid JSON'); }
    next();
  }, handle);
}

onConnectionsChanged((userId) => sendToUser(userId, 'integrations:changed', {}));

/** Public routes: OAuth, discovery documents, MCP, the calendar feed and API docs. */
export function mountPublic(app) {
  const open = cors({ origin: '*', exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'], allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'Mcp-Protocol-Version', 'Mcp-Session-Id', 'Last-Event-ID'] });
  app.use(['/mcp', '/oauth', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/openid-configuration'], open);
  app.use(oauthRouter());
  mountMcp(app);
  app.get('/api/v1/openapi.json', (req, res) => res.set('Cache-Control', 'public, max-age=3600').json(openApiDocument(baseUrl(req))));
  app.get('/calendar/:token.ics', (req, res) => {
    const row = findToken(req.params.token, ['calendar']);
    if (!row || !row.team_id) return res.status(404).type('text/plain').send('This calendar link is no longer valid.');
    accounts.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(now(), row.id);
    try {
      res.set('Content-Type', 'text/calendar; charset=utf-8').set('Cache-Control', 'private, max-age=900')
        .send(inTeam(row.team_id, () => calendarFeed(row.user_id)));
    } catch { res.status(404).type('text/plain').send('This calendar is no longer available.'); }
  });
}

// ---- iCalendar feed: your tasks with due dates and the events you attend -------------------------
const icsEscape = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
const icsFold = (line) => { const out = []; let s = line; while (Buffer.byteLength(s) > 74) { let i = 74; while (Buffer.byteLength(s.slice(0, i)) > 74) i--; out.push(s.slice(0, i)); s = ' ' + s.slice(i); } out.push(s); return out.join('\r\n'); };
const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
export function calendarFeed(userId) {
  const tz = teamTimeZone();
  const team = accounts.prepare('SELECT name FROM teams WHERE id = ?').get(currentTeamId());
  const stamp = icsUtc(Date.now());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QueroCura//Agram//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(`Agram · ${team?.name || 'Team'}`)}`, `X-WR-TIMEZONE:${tz}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const tasks = db.prepare(`SELECT t.* FROM tasks t JOIN task_assignees a ON a.task_id = t.id WHERE a.user_id = ? AND t.due_date IS NOT NULL
    AND t.archived_at IS NULL AND t.due_date >= date('now', '-60 days') ORDER BY t.due_date LIMIT 1000`).all(userId);
  for (const t of tasks) {
    lines.push('BEGIN:VEVENT', `UID:task-${t.id}@agram.work`, `DTSTAMP:${stamp}`);
    if (t.due_time) {
      const end = zonedTime(t.due_date, t.due_time, tz);
      lines.push(`DTSTART:${icsUtc(end - 30 * 60e3)}`, `DTEND:${icsUtc(end)}`);
    } else {
      const next = new Date(`${t.due_date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${t.due_date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, '')}`);
    }
    lines.push(`SUMMARY:${icsEscape((t.status === 'done' ? '✓ ' : '') + t.title)}`, `DESCRIPTION:${icsEscape(`Due in Agram${t.description ? '\n\n' + String(t.description).slice(0, 1500) : ''}`)}`,
      `STATUS:${t.status === 'done' ? 'CANCELLED' : 'CONFIRMED'}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  const events = db.prepare(`SELECT e.* FROM events e WHERE (e.creator_id = ? OR EXISTS (SELECT 1 FROM event_attendees x WHERE x.event_id = e.id AND x.user_id = ?))
    AND e.ends_at >= strftime('%Y-%m-%dT%H:%M', 'now', '-60 days') ORDER BY e.starts_at LIMIT 1000`).all(userId, userId);
  for (const e of events) {
    const [sd, st] = e.starts_at.split('T'), [ed, et] = e.ends_at.split('T');
    lines.push('BEGIN:VEVENT', `UID:event-${e.id}@agram.work`, `DTSTAMP:${stamp}`, `DTSTART:${icsUtc(zonedTime(sd, st, tz))}`, `DTEND:${icsUtc(zonedTime(ed, et, tz))}`,
      `SUMMARY:${icsEscape(e.title)}`, ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []), ...(e.description ? [`DESCRIPTION:${icsEscape(String(e.description).slice(0, 1500))}`] : []), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

/** Signed-in, account-level routes (after requireAuth, before a team is chosen). */
export function mountAccountRoutes(app, { teamsOf }) {
  oauthApprovalRoutes(app, { teamsOf });
  app.get('/api/integrations/tokens', sessionOnly, (req, res) => res.json(listTokens(req.account.id)));
  app.post('/api/integrations/tokens', sessionOnly, (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) return bad(res, 'Give the token a name, such as the tool you will use it with');
    const teamId = req.body?.team_id == null || req.body.team_id === '' ? null : Number(req.body.team_id);
    if (teamId !== null && !teamsOf(req.account.id).some((t) => t.id === teamId)) return bad(res, 'Choose one of your teams', 403);
    const live = accounts.prepare("SELECT COUNT(*) n FROM api_tokens WHERE user_id = ? AND kind = 'personal' AND revoked_at IS NULL").get(req.account.id).n;
    if (live >= 25) return bad(res, 'You have 25 tokens. Revoke one you no longer use first.');
    const days = Number(req.body?.expires_in_days) || null;
    const { token, row } = issueToken({ userId: req.account.id, kind: 'personal', name, scopes: normaliseScopes(req.body?.write ? 'read write' : 'read'), teamId, ttlSeconds: days ? Math.min(days, 366) * 86400 : null });
    res.status(201).json({ token, id: row.id, name: row.name, scopes: row.scopes.split(' '), team_id: row.team_id, expires_at: row.expires_at });
  });
  app.delete('/api/integrations/tokens/:id', sessionOnly, (req, res) => {
    if (!revokeToken(req.account.id, Number(req.params.id))) return bad(res, 'Token not found', 404);
    res.json({ ok: true });
  });
}

/** Writes made through an API token or a connected app go into the team's audit log. */
export function auditApiWrites(audit) {
  return (req, res, next) => {
    if (!req.apiToken || req.method === 'GET' || req.method === 'HEAD') return next();
    const teamId = currentTeamId();
    const via = req.apiToken.kind === 'oauth_access'
      ? (accounts.prepare('SELECT client_name FROM oauth_clients WHERE client_id = ?').get(req.apiToken.client_id)?.client_name || 'Connected app')
      : `API token “${req.apiToken.name}”`;
    res.on('finish', () => {
      if (res.statusCode >= 400 || !teamId) return;
      try { inTeam(teamId, () => audit(req, 'integration.change', { via, method: req.method, path: req.originalUrl.split('?')[0].slice(0, 200), mcp: req.headers['x-agram-via'] === 'mcp' })); } catch { /* best effort */ }
    });
    next();
  };
}

/** Team-level routes (after teamScope): webhooks (admins), incoming hooks, calendar feed. */
export function mountTeamRoutes(app) {
  // Your other calendars (Google, Outlook, Apple…), shown only to you
  mountCalendarRoutes(app, { teamId: currentTeamId, tz: teamTimeZone, sessionOnly });
  const admin = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Only team admins can manage webhooks', 403));
  const hookOut = (h, withDeliveries = false) => ({
    id: h.id, url: h.url, format: h.format || 'agram', events: h.events === '*' ? ['*'] : h.events.split(','), description: h.description, active: !!h.active,
    created_at: h.created_at, last_delivery_at: h.last_delivery_at, last_status: h.last_status, consecutive_failures: h.consecutive_failures,
    ...(withDeliveries ? { deliveries: accounts.prepare('SELECT event, attempt, status, ok, error, duration_ms, at FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT 20').all(h.id) } : {}),
  });
  const cleanEvents = (list) => {
    const arr = Array.isArray(list) ? list.map(String) : ['*'];
    if (!arr.length || arr.includes('*')) return '*';
    if (arr.some((e) => !PUBLIC_EVENTS.includes(e))) return null;
    return [...new Set(arr)].join(',');
  };

  app.get('/api/integrations/overview', sessionOnly, (req, res) => {
    const base = baseUrl(req);
    res.json({ mcp_url: `${base}/mcp`, api_base: `${base}/api`, openapi_url: `${base}/api/v1/openapi.json`, events: PUBLIC_EVENTS, is_admin: req.user.role === 'admin' });
  });

  // Outgoing webhooks (team admins)
  app.get('/api/integrations/webhooks', sessionOnly, admin, (req, res) => {
    res.json(accounts.prepare('SELECT * FROM webhooks WHERE team_id = ? ORDER BY id DESC').all(currentTeamId()).map((h) => hookOut(h, true)));
  });
  app.post('/api/integrations/webhooks', sessionOnly, admin, (req, res) => {
    const url = String(req.body?.url || '').trim();
    const problem = destinationProblem(url);
    if (problem) return bad(res, problem);
    const events = cleanEvents(req.body?.events);
    if (!events) return bad(res, 'Choose events from the list');
    if (accounts.prepare('SELECT COUNT(*) n FROM webhooks WHERE team_id = ?').get(currentTeamId()).n >= 20) return bad(res, 'A team can have up to 20 webhooks');
    const secret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
    const format = FORMATS.includes(req.body?.format) ? req.body.format : detectFormat(url);
    const info = accounts.prepare('INSERT INTO webhooks (team_id, url, secret, events, description, created_by, created_at, format) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(currentTeamId(), url, secret, events, String(req.body?.description || '').slice(0, 120), req.user.id, now(), format);
    const hook = hookOut(accounts.prepare('SELECT * FROM webhooks WHERE id = ?').get(Number(info.lastInsertRowid)));
    // A chat app reads messages, not signatures, so it has no secret to show.
    res.status(201).json(format === 'agram' ? { ...hook, secret } : hook);
  });
  app.patch('/api/integrations/webhooks/:id', sessionOnly, admin, (req, res) => {
    const h = accounts.prepare('SELECT * FROM webhooks WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!h) return bad(res, 'Webhook not found', 404);
    const b = req.body || {};
    if ('url' in b) { const p = destinationProblem(String(b.url)); if (p) return bad(res, p); }
    const events = 'events' in b ? cleanEvents(b.events) : h.events;
    if (!events) return bad(res, 'Choose events from the list');
    const url = 'url' in b ? String(b.url).trim() : h.url;
    accounts.prepare('UPDATE webhooks SET url = ?, format = ?, events = ?, description = ?, active = ?, consecutive_failures = CASE WHEN ? = 1 THEN 0 ELSE consecutive_failures END WHERE id = ?')
      .run(url, FORMATS.includes(b.format) ? b.format : 'url' in b ? detectFormat(url) : h.format || 'agram', events, 'description' in b ? String(b.description).slice(0, 120) : h.description, 'active' in b ? (b.active ? 1 : 0) : h.active, b.active ? 1 : 0, h.id);
    res.json(hookOut(accounts.prepare('SELECT * FROM webhooks WHERE id = ?').get(h.id), true));
  });
  app.delete('/api/integrations/webhooks/:id', sessionOnly, admin, (req, res) => {
    accounts.prepare('DELETE FROM webhooks WHERE id = ? AND team_id = ?').run(Number(req.params.id), currentTeamId());
    res.json({ ok: true });
  });
  app.post('/api/integrations/webhooks/:id/test', sessionOnly, admin, async (req, res) => {
    const h = accounts.prepare('SELECT * FROM webhooks WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!h) return bad(res, 'Webhook not found', 404);
    const r = await sendTest(h, accounts.prepare('SELECT id, name FROM teams WHERE id = ?').get(currentTeamId()));
    res.json({ ok: r.ok, status: r.status, error: r.error || null });
  });

  // Incoming webhooks: anyone can connect a chat they are in; admins see all of the team's
  const isAdmin = (req) => req.user.role === 'admin';
  const incomingOut = (h, base) => ({ id: h.id, name: h.name, kind: h.kind, conversation_id: h.conversation_id, hint: h.hint, created_by: h.created_by, created_at: h.created_at, last_used_at: h.last_used_at, url_hint: `${base}/hooks/agram_hook_…${h.hint}` });
  app.get('/api/integrations/incoming', sessionOnly, (req, res) => {
    const rows = accounts.prepare(`SELECT * FROM incoming_hooks WHERE team_id = ? AND revoked_at IS NULL ${isAdmin(req) ? '' : 'AND created_by = ?'} ORDER BY id DESC`).all(...[currentTeamId(), ...(isAdmin(req) ? [] : [req.user.id])]);
    res.json(rows.map((h) => incomingOut(h, baseUrl(req))));
  });
  app.post('/api/integrations/incoming', sessionOnly, (req, res) => {
    const convId = Number(req.body?.conversation_id);
    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
    const member = conv && (conv.kind === 'team' || db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.user.id));
    if (!member) return bad(res, 'Choose a chat you are in', 403);
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) return bad(res, 'Give it a name, such as GitHub or Uptime alerts');
    const kind = ['github', 'gitlab'].includes(req.body?.kind) ? req.body.kind : 'generic';
    if (accounts.prepare('SELECT COUNT(*) n FROM incoming_hooks WHERE team_id = ? AND revoked_at IS NULL').get(currentTeamId()).n >= 100) return bad(res, 'A team can have up to 100 incoming webhooks');
    const token = 'agram_hook_' + crypto.randomBytes(30).toString('base64url');
    const signing = kind === 'generic' ? null : crypto.randomBytes(24).toString('hex');
    accounts.prepare('INSERT INTO incoming_hooks (team_id, conversation_id, name, kind, token_hash, hint, signing_secret, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(currentTeamId(), convId, name, kind, hashToken(token), token.slice(-4), signing, req.user.id, now());
    res.status(201).json({ url: `${baseUrl(req)}/hooks/${token}`, ...(signing ? { secret: signing } : {}) });
  });
  app.delete('/api/integrations/incoming/:id', sessionOnly, (req, res) => {
    const h = accounts.prepare('SELECT * FROM incoming_hooks WHERE id = ? AND team_id = ?').get(Number(req.params.id), currentTeamId());
    if (!h || (h.created_by !== req.user.id && !isAdmin(req))) return bad(res, 'Webhook not found', 404);
    accounts.prepare('UPDATE incoming_hooks SET revoked_at = ? WHERE id = ?').run(now(), h.id);
    res.json({ ok: true });
  });

  // Calendar feed (one secret link per person per team)
  app.get('/api/integrations/calendar', sessionOnly, (req, res) => {
    const row = accounts.prepare("SELECT id, created_at, last_used_at, hint FROM api_tokens WHERE user_id = ? AND team_id = ? AND kind = 'calendar' AND revoked_at IS NULL").get(req.user.id, currentTeamId());
    res.json({ active: !!row, created_at: row?.created_at || null, last_used_at: row?.last_used_at || null });
  });
  app.post('/api/integrations/calendar', sessionOnly, (req, res) => {
    accounts.prepare("UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND team_id = ? AND kind = 'calendar' AND revoked_at IS NULL").run(now(), req.user.id, currentTeamId());
    const { token } = issueToken({ userId: req.user.id, kind: 'calendar', name: 'Calendar feed', teamId: currentTeamId() });
    const url = `${baseUrl(req)}/calendar/${token}.ics`;
    res.status(201).json({ url, webcal: url.replace(/^https?:/, 'webcal:') });
  });
  app.delete('/api/integrations/calendar', sessionOnly, (req, res) => {
    accounts.prepare("UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND team_id = ? AND kind = 'calendar' AND revoked_at IS NULL").run(now(), req.user.id, currentTeamId());
    res.json({ ok: true });
  });
}
