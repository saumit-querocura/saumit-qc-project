// OAuth 2.1 for apps that act for a person, above all AI assistants connecting over MCP
// (Claude, ChatGPT, Cursor, VS Code and others). Public clients with PKCE (S256), dynamic client registration
// (RFC 7591), server metadata (RFC 8414) and protected-resource metadata (RFC 9728). The person approves inside
// the signed-in Agram app, choosing the team and whether the app may make changes.
import crypto from 'node:crypto';
import express from 'express';
import { accounts, now } from '../db.js';
import { issueToken, findToken, hashToken, normaliseScopes, revokeToken } from './tokens.js';

// Told when a person's connected apps change, so their open windows can show it (set in index.js)
let connectionsChanged = () => {};
export const onConnectionsChanged = (fn) => { connectionsChanged = fn; };

export const ACCESS_TTL = 3600;              // one hour
export const REFRESH_TTL = 60 * 24 * 3600;   // sixty days, renewed each time it is used
const CODE_TTL = 120e3, REQUEST_TTL = 15 * 60e3;

export const baseUrl = (req) => (process.env.QC_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const sha256b64url = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const oauthError = (res, code, error, description) => res.status(code).json({ error, error_description: description });

/**
 * RFC 8707: an app names the server it wants a token for. Tokens from Agram only ever work at Agram, so the named
 * resource must be this server (its MCP address or its root), reached by its public address or the one in use.
 */
export function resourceAllowed(resource, req) {
  if (resource == null || resource === '') return true;
  let u;
  try { u = new URL(String(resource)); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  const origins = new Set([baseUrl(req), `${req.protocol}://${req.get('host')}`].map((x) => { try { return new URL(x).origin; } catch { return null; } }));
  return origins.has(u.origin) && ['', '/', '/mcp', '/mcp/'].includes(u.pathname);
}

/** Allowed redirect targets: https anywhere, http only on this computer, and app links (cursor://, vscode://…). */
export function redirectAllowed(uri) {
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]{2,40}:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:', 'about:'].includes(u.protocol);
}

export function oauthMetadata(req) {
  const base = baseUrl(req);
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['read', 'write'],
    service_documentation: `${base}/integrations.html`,
  };
}
export const resourceMetadata = (req) => {
  const base = baseUrl(req);
  return { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['read', 'write'], bearer_methods_supported: ['header'], resource_name: 'Agram', resource_documentation: `${base}/integrations.html` };
};

const registrations = new Map(); // address -> recent registrations (a light flood guard)
function registrationAllowed(ip) {
  const t = Date.now(), list = (registrations.get(ip) || []).filter((x) => t - x < 3600e3);
  if (list.length >= 30) return false;
  list.push(t); registrations.set(ip, list);
  if (registrations.size > 5000) for (const [k, v] of registrations) if (!v.some((x) => t - x < 3600e3)) registrations.delete(k);
  return true;
}

/** Public OAuth routes (no Agram session needed). */
export function oauthRouter() {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false, limit: '32kb' }));
  r.use(express.json({ limit: '32kb' }));

  r.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp', '/.well-known/openid-configuration'], (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600').json(oauthMetadata(req));
  });
  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600').json(resourceMetadata(req));
  });

  // Dynamic client registration: AI apps register themselves the first time someone connects them
  r.post('/oauth/register', (req, res) => {
    if (!registrationAllowed(req.ip)) return oauthError(res, 429, 'slow_down', 'Too many registrations from this address. Try again later.');
    const b = req.body || {};
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : [];
    if (!uris.length || uris.length > 10 || !uris.every(redirectAllowed)) return oauthError(res, 400, 'invalid_redirect_uri', 'Use https redirect addresses (or http on localhost).');
    if (b.token_endpoint_auth_method && b.token_endpoint_auth_method !== 'none') return oauthError(res, 400, 'invalid_client_metadata', 'Agram supports public clients with PKCE.');
    const name = String(b.client_name || 'An app').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || 'An app';
    const clientUri = typeof b.client_uri === 'string' && /^https:\/\//.test(b.client_uri) ? b.client_uri.slice(0, 300) : null;
    const clientId = 'agc_' + crypto.randomBytes(16).toString('base64url');
    accounts.prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, client_uri, created_at) VALUES (?, ?, ?, ?, ?)').run(clientId, name, JSON.stringify(uris), clientUri, now());
    res.status(201).json({ client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
  });

  // The person approves in the Agram app; this only checks the request and hands over to it
  r.get('/oauth/authorize', (req, res) => {
    const q = req.query;
    const client = accounts.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(String(q.client_id || ''));
    const uris = client ? JSON.parse(client.redirect_uris) : [];
    const redirect = String(q.redirect_uri || (uris.length === 1 ? uris[0] : ''));
    // Without a known client and an exact redirect match there is nowhere safe to send an error
    if (!client || !uris.includes(redirect)) {
      return res.status(400).type('html').send('<!doctype html><meta charset="utf-8"><title>Agram</title><main style="font:16px system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>This connection link is not valid</h1><p>Go back to the app you were connecting and try again.</p></main>');
    }
    const back = (params) => { const u = new URL(redirect); for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v); return res.redirect(u.toString()); };
    if (q.response_type !== 'code') return back({ error: 'unsupported_response_type', state: q.state });
    if (!resourceAllowed(q.resource, req)) return back({ error: 'invalid_target', error_description: 'Agram tokens are only for this Agram server', state: q.state });
    if (!q.code_challenge || q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(String(q.code_challenge))) return back({ error: 'invalid_request', error_description: 'PKCE with S256 is required', state: q.state });
    const id = crypto.randomBytes(18).toString('base64url');
    accounts.prepare('DELETE FROM oauth_requests WHERE created_at < ?').run(new Date(Date.now() - REQUEST_TTL).toISOString());
    accounts.prepare('INSERT INTO oauth_requests (id, client_id, redirect_uri, scopes, state, code_challenge, resource, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, client.client_id, redirect, normaliseScopes(q.scope).join(' '), q.state ? String(q.state).slice(0, 500) : null, String(q.code_challenge), q.resource ? String(q.resource).slice(0, 300) : null, now());
    res.redirect(`/app?authorize=${encodeURIComponent(id)}`);
  });

  r.post('/oauth/token', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body || {};
    const client = accounts.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(String(b.client_id || ''));
    if (!client) return oauthError(res, 401, 'invalid_client', 'Unknown client');
    if (!resourceAllowed(b.resource, req)) return oauthError(res, 400, 'invalid_target', 'Agram tokens are only for this Agram server');
    if (b.grant_type === 'authorization_code') {
      const row = accounts.prepare('SELECT * FROM oauth_codes WHERE code_hash = ?').get(hashToken(String(b.code || '')));
      accounts.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').run(hashToken(String(b.code || ''))); // single use
      if (!row || row.client_id !== client.client_id || row.expires_at < new Date().toISOString()) return oauthError(res, 400, 'invalid_grant', 'The code is not valid or has expired');
      if (String(b.redirect_uri || row.redirect_uri) !== row.redirect_uri) return oauthError(res, 400, 'invalid_grant', 'The redirect address does not match');
      if (!b.code_verifier || sha256b64url(String(b.code_verifier)) !== row.code_challenge) return oauthError(res, 400, 'invalid_grant', 'PKCE check failed');
      return res.json(issuePair({ userId: row.user_id, teamId: row.team_id, scopes: row.scopes, client }));
    }
    if (b.grant_type === 'refresh_token') {
      const old = findToken(String(b.refresh_token || ''), ['oauth_refresh']);
      if (!old) refreshReplayed(String(b.refresh_token || ''), client.client_id);
      if (!old || old.client_id !== client.client_id) return oauthError(res, 400, 'invalid_grant', 'The refresh token is not valid');
      // Rotate: the old pair stops working and a new pair continues the same grant
      accounts.prepare('UPDATE api_tokens SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL').run(now(), old.grant_id);
      return res.json(issuePair({ userId: old.user_id, teamId: old.team_id, scopes: old.scopes, client, grantId: old.grant_id }));
    }
    return oauthError(res, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
  });

  r.post('/oauth/revoke', (req, res) => {
    // An app may only hold an old token by the time it disconnects: an hour-old access token, or one replaced since.
    // Any token of the connection ends the whole connection.
    const row = accounts.prepare("SELECT * FROM api_tokens WHERE token_hash = ? AND kind IN ('oauth_access','oauth_refresh')").get(hashToken(String(req.body?.token || '')));
    const other = req.body?.client_id && row && row.client_id !== String(req.body.client_id);
    if (row && !other && revokeToken(row.user_id, row.id)) connectionsChanged(row.user_id);
    res.status(200).json({}); // RFC 7009: the same answer whether or not the token existed
  });
  return r;
}

/**
 * A refresh token works once. One used again well after it was replaced may have been copied, so the whole
 * connection ends and the person approves the app again (OAuth 2.1). A repeat within a few minutes is only an app
 * retrying after a lost answer, and ends nothing.
 */
const REPLAY_GRACE = 5 * 60e3;
function refreshReplayed(token, clientId) {
  const row = accounts.prepare("SELECT * FROM api_tokens WHERE token_hash = ? AND kind = 'oauth_refresh'").get(hashToken(token));
  if (!row?.revoked_at || row.client_id !== clientId || Date.now() - Date.parse(row.revoked_at) < REPLAY_GRACE) return false;
  const ended = accounts.prepare('UPDATE api_tokens SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL').run(now(), row.grant_id).changes > 0;
  if (ended) connectionsChanged(row.user_id);
  return ended;
}

function issuePair({ userId, teamId, scopes, client, grantId = crypto.randomBytes(12).toString('base64url') }) {
  const base = { userId, teamId, scopes: String(scopes).split(' '), clientId: client.client_id, grantId, name: client.client_name };
  const access = issueToken({ ...base, kind: 'oauth_access', ttlSeconds: ACCESS_TTL });
  const refresh = issueToken({ ...base, kind: 'oauth_refresh', ttlSeconds: REFRESH_TTL });
  accounts.prepare('UPDATE oauth_clients SET last_used_at = ? WHERE client_id = ?').run(now(), client.client_id);
  connectionsChanged(userId);
  return { access_token: access.token, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh.token, scope: normaliseScopes(scopes).join(' ') };
}

/** Signed-in routes for the approval screen in the app (mounted under /api, after requireAuth). */
export function oauthApprovalRoutes(app, { teamsOf }) {
  const pending = (id) => {
    const row = accounts.prepare('SELECT q.*, c.client_name, c.client_uri FROM oauth_requests q JOIN oauth_clients c ON c.client_id = q.client_id WHERE q.id = ?').get(String(id));
    if (!row || row.created_at < new Date(Date.now() - REQUEST_TTL).toISOString()) return null;
    return row;
  };
  const sessionOnly = (req, res, next) => (req.apiToken ? res.status(403).json({ error: 'Approve connections in the Agram app' }) : next());
  app.get('/api/oauth/requests/:id', sessionOnly, (req, res) => {
    const q = pending(req.params.id);
    if (!q) return res.status(404).json({ error: 'This connection request has expired. Start again from the app you were connecting.' });
    res.json({ id: q.id, client_name: q.client_name, client_uri: q.client_uri, redirect_host: new URL(q.redirect_uri).host || q.redirect_uri.split(':')[0],
      scopes: q.scopes.split(' '), teams: teamsOf(req.account.id).map((t) => ({ id: t.id, name: t.name, kind: t.kind })) });
  });
  app.post('/api/oauth/requests/:id/approve', sessionOnly, (req, res) => {
    const q = pending(req.params.id);
    if (!q) return res.status(404).json({ error: 'This connection request has expired. Start again from the app you were connecting.' });
    const teams = teamsOf(req.account.id);
    const teamId = req.body?.team_id == null ? null : Number(req.body.team_id);
    if (teamId !== null && !teams.some((t) => t.id === teamId)) return res.status(403).json({ error: 'Choose one of your teams' });
    // The person can grant less than the app asked for, never more
    const asked = q.scopes.split(' ');
    const scopes = normaliseScopes(req.body?.write && asked.includes('write') ? 'read write' : 'read');
    const code = crypto.randomBytes(32).toString('base64url');
    accounts.prepare('INSERT INTO oauth_codes (code_hash, client_id, user_id, team_id, redirect_uri, scopes, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(hashToken(code), q.client_id, req.account.id, teamId, q.redirect_uri, scopes.join(' '), q.code_challenge, new Date(Date.now() + CODE_TTL).toISOString());
    accounts.prepare('DELETE FROM oauth_requests WHERE id = ?').run(q.id);
    const u = new URL(q.redirect_uri);
    u.searchParams.set('code', code);
    if (q.state) u.searchParams.set('state', q.state);
    u.searchParams.set('iss', baseUrl(req));
    res.json({ redirect: u.toString() });
  });
  app.post('/api/oauth/requests/:id/deny', sessionOnly, (req, res) => {
    const q = pending(req.params.id);
    if (!q) return res.json({ redirect: null });
    accounts.prepare('DELETE FROM oauth_requests WHERE id = ?').run(q.id);
    const u = new URL(q.redirect_uri);
    u.searchParams.set('error', 'access_denied');
    if (q.state) u.searchParams.set('state', q.state);
    res.json({ redirect: u.toString() });
  });
}
