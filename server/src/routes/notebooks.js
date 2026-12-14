// Notebooks: pages of rich notes that are private, shared with chosen people, or open to the whole team.
import { Router } from 'express';
import fs from 'node:fs';
import { db, now, tx, purgeWal } from '../db.js';
import { sendToUserInTeam } from '../realtime.js';
import { notify } from '../services.js';
import { workspacePlan } from '../plans.js';
import { saveUpload, upload, filePath } from './collab.js';
import { cleanSchema, cleanProps, defaultSchema, propsText } from '../notebook-databases.js';

const r = Router();
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const COVERS = ['aurora', 'sunset', 'ocean', 'forest', 'candy', 'peach', 'midnight', 'lemon', 'grape', 'mint', 'paper', 'none'];
const MAX_CONTENT = 2_000_000; // characters of page JSON (images are stored as files, not inside)
const VERSION_EVERY_MS = 10 * 60e3;
const KEEP_VERSIONS = 60;
const EXTRA_HISTORY_BYTES = 12 * 1024 * 1024;

const historyPlan = () => {
  const { notebook_checkpoints, notebook_history_limit } = workspacePlan().capabilities;
  return { checkpoints: !!notebook_checkpoints, limit: notebook_history_limit || KEEP_VERSIONS };
};

/** Preserve the existing free history and bound the additional paid snapshots. A
 * plan change does not delete anything. An older history rolls forward at its
 * previous length; new extra slots require an eligible plan. */
function keepVersion(p, userId, plan = historyPlan()) {
  const n = db.prepare('SELECT COUNT(*) n FROM notebook_page_versions WHERE page_id = ?').get(p.id).n;
  const id = Number(db.prepare('INSERT INTO notebook_page_versions (page_id,title,content,user_id) VALUES (?,?,?,?)')
    .run(p.id, p.title, p.content, userId).lastInsertRowid);
  const count = Math.min(180, Math.max(plan.limit, n));
  const allowance = db.prepare(`SELECT id, LENGTH(CAST(content AS BLOB)) AS bytes
    FROM notebook_page_versions WHERE page_id=? ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(p.id, Math.max(0, count - KEEP_VERSIONS), KEEP_VERSIONS);
  let bytes = 0, retained = KEEP_VERSIONS;
  for (const entry of allowance) { bytes += entry.bytes; if (bytes > EXTRA_HISTORY_BYTES) break; retained++; }
  db.prepare('DELETE FROM notebook_page_versions WHERE page_id = ? AND id NOT IN (SELECT id FROM notebook_page_versions WHERE page_id = ? ORDER BY id DESC LIMIT ?)')
    .run(p.id, p.id, retained);
  return id;
}

const isAdmin = (u) => u.role === 'admin';
const cleanIcon = (v, fallback) => { const s = String(v ?? '').trim(); return s && [...s].length <= 4 && s.length <= 16 ? s : fallback; };
const cleanTitle = (v, fallback = '') => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 140) || fallback;

/** This person's access to a notebook: 'owner' | 'edit' | 'view' | null. */
export function notebookAccess(nb, userId, user = null) {
  if (!nb) return null;
  if (nb.owner_id === userId) return 'owner';
  const m = db.prepare('SELECT role FROM notebook_members WHERE notebook_id = ? AND user_id = ?').get(nb.id, userId);
  if (nb.visibility === 'people' && m) return m.role;
  if (nb.visibility === 'team') {
    if (m?.role === 'edit' || nb.team_role === 'edit') return 'edit';
    // Admins look after team notebooks (and ones whose owner has left)
    return user && isAdmin(user) ? 'edit' : 'view';
  }
  // A shared notebook whose owner left the team is looked after by admins
  if (nb.visibility === 'people' && !nb.owner_id && user && isAdmin(user)) return 'edit';
  return null;
}
const getNb = (id) => db.prepare('SELECT * FROM notebooks WHERE id = ?').get(Number(id));
/** Access to the notebook that holds a page, or null. */
export function pageAccess(pageId, userId) {
  const p = db.prepare('SELECT notebook_id FROM notebook_pages WHERE id = ?').get(Number(pageId));
  if (!p) return null;
  const u = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId);
  return notebookAccess(getNb(p.notebook_id), userId, u);
}
const canEdit = (a) => a === 'owner' || a === 'edit';
const canManage = (a, nb, user) => a === 'owner' || (isAdmin(user) && (nb.visibility === 'team' || !nb.owner_id));

/** Everyone who can open the notebook (for live updates). */
function audience(nb) {
  if (nb.visibility === 'team') return db.prepare('SELECT id FROM users WHERE active = 1').all().map((u) => u.id);
  const ids = db.prepare('SELECT user_id FROM notebook_members WHERE notebook_id = ?').all(nb.id).map((m) => m.user_id);
  if (nb.owner_id) ids.push(nb.owner_id);
  if (nb.visibility === 'people' && !nb.owner_id) ids.push(...db.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1").all().map((u) => u.id));
  return [...new Set(ids)];
}
function tell(nb, type, payload, except = null) {
  for (const u of audience(nb)) if (u !== except) sendToUserInTeam(u, type, payload);
}

const membersOf = (id) => db.prepare('SELECT user_id, role FROM notebook_members WHERE notebook_id = ? ORDER BY rowid').all(id);
function nbOut(nb, userId, user) {
  const stats = db.prepare('SELECT COUNT(*) n, MAX(updated_at) last FROM notebook_pages WHERE notebook_id = ?').get(nb.id);
  const recent = db.prepare('SELECT id, title, icon FROM notebook_pages WHERE notebook_id = ? ORDER BY updated_at DESC LIMIT 3').all(nb.id);
  return { ...nb, members: membersOf(nb.id), access: notebookAccess(nb, userId, user), page_count: stats.n, last_edit: stats.last || nb.updated_at, recent };
}
const pageMeta = (p) => ({ id: p.id, notebook_id: p.notebook_id, parent_id: p.parent_id, title: p.title, icon: p.icon, position: p.position, updated_at: p.updated_at, updated_by: p.updated_by, created_by: p.created_by, words: p.text ? p.text.split(/\s+/).filter(Boolean).length : 0, locked: !!p.locked, kind: p.kind || 'page', row_of: p.row_of || null });
const schemaOf = (p) => (p?.db_schema ? JSON.parse(p.db_schema) : null);
const rowOut = (p) => ({ id: p.id, title: p.title, icon: p.icon, position: p.position, props: JSON.parse(p.props || '{}'), created_at: p.created_at, updated_at: p.updated_at, created_by: p.created_by, updated_by: p.updated_by, words: p.text ? p.text.split(/\s+/).filter(Boolean).length : 0 });
const rowsOf = (dbId) => db.prepare('SELECT * FROM notebook_pages WHERE row_of = ? ORDER BY position, id').all(dbId).map(rowOut);
const pageOut = (p, userId) => ({ ...pageMeta(p), props: JSON.parse(p.props || '{}'), ...(p.kind === 'database' ? { schema: schemaOf(p) } : {}), cover: p.cover, content: JSON.parse(p.content), lock: p.locked ? JSON.parse(p.locked) : null, version: p.version, created_at: p.created_at, favourite: !!db.prepare('SELECT 1 FROM notebook_favourites WHERE user_id = ? AND page_id = ?').get(userId, p.id) });

function setMembers(nbId, list, ownerId) {
  db.prepare('DELETE FROM notebook_members WHERE notebook_id = ?').run(nbId);
  const ins = db.prepare('INSERT OR REPLACE INTO notebook_members (notebook_id, user_id, role) VALUES (?, ?, ?)');
  const active = new Set(db.prepare('SELECT id FROM users WHERE active = 1').all().map((u) => u.id));
  for (const m of (Array.isArray(list) ? list : []).slice(0, 200)) {
    const uid = Number(m?.user_id ?? m);
    if (!active.has(uid) || uid === ownerId) continue;
    ins.run(nbId, uid, m?.role === 'view' ? 'view' : 'edit');
  }
}

/** People mentioned in a page (TipTap mention nodes). */
function mentionsIn(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'mention' && node.attrs?.id != null) out.add(Number(node.attrs.id));
  if (Array.isArray(node.content)) for (const c of node.content) mentionsIn(c, out);
  return out;
}
/** Attachment ids used by image nodes, so unused uploads can be tidied away. */
function imagesIn(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'image' && node.attrs?.attachment) out.add(Number(node.attrs.attachment));
  if (Array.isArray(node.content)) for (const c of node.content) imagesIn(c, out);
  return out;
}
/** Plain text of a page, for search and word counts. */
function textOf(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'text' && node.text) out.push(node.text);
  if (node.type === 'mention' && node.attrs?.label) out.push(`@${node.attrs.label}`);
  if (Array.isArray(node.content)) { for (const c of node.content) textOf(c, out); if (node.type !== 'text') out.push(' '); }
  return out;
}
const plain = (doc) => textOf(doc).join('').replace(/\s+/g, ' ').trim().slice(0, 200_000);

/** Drop empty text nodes (the editor refuses to open a page that has them). */
function tidyNode(n) {
  if (!n || typeof n !== 'object') return null;
  if (n.type === 'text' && !n.text) return null;
  if (Array.isArray(n.content)) n.content = n.content.map(tidyNode).filter(Boolean);
  return n;
}
function validDoc(content) {
  if (!content || typeof content !== 'object' || content.type !== 'doc') return null;
  const s = JSON.stringify(tidyNode(JSON.parse(JSON.stringify(content))));
  return s.length > MAX_CONTENT ? null : s;
}

/** Remember which pages a page links to ([[page]] links), for backlinks. Links stay inside one notebook. */
function saveLinks(pageId, notebookId, doc) {
  const ids = new Set();
  const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.type === 'pageLink' && Number(n.attrs?.id)) ids.add(Number(n.attrs.id)); (n.content || []).forEach(walk); };
  try { walk(typeof doc === 'string' ? JSON.parse(doc) : doc); } catch { /* not a document */ }
  ids.delete(pageId);
  db.prepare('DELETE FROM notebook_page_links WHERE from_id = ?').run(pageId);
  const add = db.prepare('INSERT OR IGNORE INTO notebook_page_links (from_id, to_id) SELECT ?, id FROM notebook_pages WHERE id = ? AND notebook_id = ?');
  for (const id of [...ids].slice(0, 500)) add.run(pageId, id, notebookId);
}
const backlinksOf = (pageId) => db.prepare(`SELECT p.id, p.title, p.icon, p.row_of FROM notebook_page_links l JOIN notebook_pages p ON p.id = l.from_id
  WHERE l.to_id = ? AND p.locked IS NULL ORDER BY p.updated_at DESC LIMIT 50`).all(pageId);

function removePageFiles(pageIds) {
  if (!pageIds.length) return;
  const rows = db.prepare(`SELECT stored FROM attachments WHERE page_id IN (${pageIds.map(() => '?').join(',')})`).all(...pageIds);
  for (const a of rows) fs.rmSync(filePath(a.stored), { force: true });
}
const pageTreeIds = (id) => db.prepare('WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT p.id FROM notebook_pages p JOIN t ON p.parent_id = t.id) SELECT id FROM t').all(id).map((x) => x.id);

// ---- notebooks --------------------------------------------------------------
r.get('/notebooks', (req, res) => {
  // Private notebooks of people who left go with them
  db.prepare("DELETE FROM notebooks WHERE visibility = 'private' AND owner_id IS NULL").run();
  const rows = db.prepare(`SELECT * FROM notebooks n WHERE n.owner_id = ? OR n.visibility = 'team'
    OR (n.visibility = 'people' AND (EXISTS (SELECT 1 FROM notebook_members m WHERE m.notebook_id = n.id AND m.user_id = ?) OR (n.owner_id IS NULL AND ?)))
    ORDER BY n.updated_at DESC`).all(req.user.id, req.user.id, isAdmin(req.user) ? 1 : 0);
  const favourites = db.prepare(`SELECT p.id, p.title, p.icon, p.notebook_id FROM notebook_favourites f JOIN notebook_pages p ON p.id = f.page_id WHERE f.user_id = ? ORDER BY f.rowid DESC`).all(req.user.id)
    .filter((p) => pageAccess(p.id, req.user.id));
  res.json({ notebooks: rows.map((nb) => nbOut(nb, req.user.id, req.user)), favourites });
});

r.post('/notebooks', (req, res) => {
  const b = req.body || {};
  const visibility = ['private', 'people', 'team'].includes(b.visibility) ? b.visibility : 'private';
  const out = tx(() => {
    const info = db.prepare('INSERT INTO notebooks (title, icon, cover, visibility, team_role, owner_id) VALUES (?, ?, ?, ?, ?, ?)').run(
      cleanTitle(b.title, 'Untitled notebook'), cleanIcon(b.icon, '📓'), COVERS.includes(b.cover) ? b.cover : 'aurora', visibility, b.team_role === 'view' ? 'view' : 'edit', req.user.id);
    const id = Number(info.lastInsertRowid);
    if (visibility !== 'private') setMembers(id, b.members, req.user.id);
    // Every notebook starts with a first page (optionally from a template)
    const doc = validDoc(b.first_page?.content) || '{"type":"doc","content":[{"type":"paragraph"}]}';
    const p = db.prepare('INSERT INTO notebook_pages (notebook_id, title, icon, content, text, position, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(
      id, cleanTitle(b.first_page?.title, 'Getting started'), b.first_page?.icon ? cleanIcon(b.first_page.icon, null) : null, doc, plain(JSON.parse(doc)), req.user.id, req.user.id);
    return { id, first_page_id: Number(p.lastInsertRowid) };
  });
  const nb = getNb(out.id);
  if (visibility !== 'private') {
    const who = visibility === 'team' ? [] : membersOf(nb.id).map((m) => m.user_id);
    if (who.length) notify(who, { actorId: req.user.id, taskId: null, type: 'notebook', message: `${req.user.name} shared the notebook “${nb.title}” with you`, link: `page:${out.first_page_id}` });
    tell(nb, 'notebook:changed', { id: nb.id }, req.user.id);
  }
  res.status(201).json({ ...nbOut(nb, req.user.id, req.user), first_page_id: out.first_page_id });
});

r.get('/notebooks/:id', (req, res) => {
  const nb = getNb(req.params.id);
  const a = notebookAccess(nb, req.user.id, req.user);
  if (!a) return bad(res, 'Notebook not found', 404);
  const pages = db.prepare('SELECT * FROM notebook_pages WHERE notebook_id = ? ORDER BY position, id').all(nb.id).map(pageMeta);
  res.json({ ...nbOut(nb, req.user.id, req.user), pages, can_manage: canManage(a, nb, req.user) });
});

r.patch('/notebooks/:id', (req, res) => {
  const nb = getNb(req.params.id);
  const a = notebookAccess(nb, req.user.id, req.user);
  if (!a) return bad(res, 'Notebook not found', 404);
  if (!canEdit(a)) return bad(res, 'You can view this notebook but not change it', 403);
  const b = req.body || {};
  const sharing = 'visibility' in b || 'members' in b || 'team_role' in b;
  if (sharing && !canManage(a, nb, req.user)) return bad(res, 'Only the owner can change who can see this notebook', 403);
  const before = new Set(audience(nb));
  const prevMembers = new Set(membersOf(nb.id).map((m) => m.user_id));
  tx(() => {
    db.prepare('UPDATE notebooks SET title = ?, icon = ?, cover = ?, visibility = ?, team_role = ?, updated_at = ? WHERE id = ?').run(
      'title' in b ? cleanTitle(b.title, nb.title) : nb.title, 'icon' in b ? cleanIcon(b.icon, nb.icon) : nb.icon,
      COVERS.includes(b.cover) ? b.cover : nb.cover, ['private', 'people', 'team'].includes(b.visibility) ? b.visibility : nb.visibility,
      ['edit', 'view'].includes(b.team_role) ? b.team_role : nb.team_role, now(), nb.id);
    if ('members' in b) setMembers(nb.id, b.members, nb.owner_id);
    if (b.visibility === 'private') db.prepare('DELETE FROM notebook_members WHERE notebook_id = ?').run(nb.id);
  });
  const next = getNb(nb.id);
  const added = next.visibility === 'people' ? membersOf(nb.id).map((m) => m.user_id).filter((u) => !prevMembers.has(u)) : [];
  const first = db.prepare('SELECT id FROM notebook_pages WHERE notebook_id = ? ORDER BY position, id LIMIT 1').get(nb.id);
  if (added.length) notify(added, { actorId: req.user.id, taskId: null, type: 'notebook', message: `${req.user.name} shared the notebook “${next.title}” with you`, link: first ? `page:${first.id}` : null });
  // Tell everyone who could see it before or can see it now
  for (const u of new Set([...before, ...audience(next)])) if (u !== req.user.id) sendToUserInTeam(u, 'notebook:changed', { id: nb.id });
  res.json(nbOut(next, req.user.id, req.user));
});

/** Delete a notebook for good: its pages, history and images. */
r.delete('/notebooks/:id', (req, res) => {
  const nb = getNb(req.params.id);
  const a = notebookAccess(nb, req.user.id, req.user);
  if (!a) return bad(res, 'Notebook not found', 404);
  if (!canManage(a, nb, req.user)) return bad(res, 'Only the owner can delete this notebook', 403);
  const who = audience(nb);
  removePageFiles(db.prepare('SELECT id FROM notebook_pages WHERE notebook_id = ?').all(nb.id).map((p) => p.id));
  db.prepare('DELETE FROM notebooks WHERE id = ?').run(nb.id);
  purgeWal();
  for (const u of who) if (u !== req.user.id) sendToUserInTeam(u, 'notebook:changed', { id: nb.id, deleted: true });
  res.json({ ok: true });
});

// ---- pages ------------------------------------------------------------------
function loadPage(req, res, needEdit = false) {
  const p = db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(Number(req.params.id));
  const nb = p && getNb(p.notebook_id);
  const a = notebookAccess(nb, req.user.id, req.user);
  if (!a) { bad(res, 'Page not found', 404); return null; }
  if (needEdit && !canEdit(a)) { bad(res, 'You can view this notebook but not change it', 403); return null; }
  return { p, nb, a };
}
const touch = (nbId) => db.prepare('UPDATE notebooks SET updated_at = ? WHERE id = ?').run(now(), nbId);

r.post('/notebooks/:id/pages', (req, res) => {
  const nb = getNb(req.params.id);
  const a = notebookAccess(nb, req.user.id, req.user);
  if (!a) return bad(res, 'Notebook not found', 404);
  if (!canEdit(a)) return bad(res, 'You can view this notebook but not change it', 403);
  const b = req.body || {};
  const parent = b.parent_id ? db.prepare('SELECT id FROM notebook_pages WHERE id = ? AND notebook_id = ?').get(Number(b.parent_id), nb.id) : null;
  if (b.parent_id && !parent) return bad(res, 'That parent page is not in this notebook');
  if (db.prepare('SELECT COUNT(*) c FROM notebook_pages WHERE notebook_id = ?').get(nb.id).c >= 2000) return bad(res, 'A notebook can have up to 2,000 pages');
  const doc = b.content ? validDoc(b.content) : '{"type":"doc","content":[{"type":"paragraph"}]}';
  if (!doc) return bad(res, 'That page is too large');
  const pos = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM notebook_pages WHERE notebook_id = ? AND parent_id IS ?').get(nb.id, parent?.id ?? null).p;
  const isDb = b.kind === 'database';
  let schema = null;
  try { schema = isDb ? JSON.stringify(cleanSchema(b.schema || defaultSchema())) : null; } catch (e) { return bad(res, e.message); }
  const id = tx(() => {
    const info = db.prepare('INSERT INTO notebook_pages (notebook_id, parent_id, title, icon, cover, content, text, position, created_by, updated_by, kind, db_schema) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      nb.id, parent?.id ?? null, cleanTitle(b.title), b.icon ? cleanIcon(b.icon, null) : null, COVERS.includes(b.cover) ? b.cover : null, doc, plain(JSON.parse(doc)), pos, req.user.id, req.user.id,
      isDb ? 'database' : 'page', schema);
    const dbId = Number(info.lastInsertRowid);
    // A new database can come with starter rows (from a template)
    if (isDb && Array.isArray(b.rows)) {
      const sc = JSON.parse(schema);
      b.rows.slice(0, 50).forEach((row, i) => insertRow(nb, dbId, sc, row, req.user.id, i + 1));
    }
    return dbId;
  });
  touch(nb.id);
  saveLinks(id, nb.id, doc);
  const p = db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(id);
  tell(nb, 'notebook:changed', { id: nb.id }, req.user.id);
  res.status(201).json(pageOut(p, req.user.id));
});

r.get('/pages/:id', (req, res) => {
  const x = loadPage(req, res);
  if (!x) return;
  const dbPage = x.p.row_of ? db.prepare('SELECT id, title, icon, db_schema FROM notebook_pages WHERE id = ?').get(x.p.row_of) : null;
  res.json({
    ...pageOut(x.p, req.user.id), access: x.a, notebook: { id: x.nb.id, title: x.nb.title, icon: x.nb.icon, cover: x.nb.cover, visibility: x.nb.visibility },
    ...(x.p.kind === 'database' ? { rows: rowsOf(x.p.id) } : {}),
    backlinks: backlinksOf(x.p.id),
    ...(dbPage ? { database: { id: dbPage.id, title: dbPage.title, icon: dbPage.icon, schema: schemaOf(dbPage) } } : {}),
  });
});

/**
 * Save a page. Sends base_version: if someone else saved in between, answers 409 with their version,
 * so nobody's words are silently overwritten.
 */
r.patch('/pages/:id', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  const b = req.body || {};
  // Locked pages: the browser encrypts the page with a passphrase; the server only ever stores the sealed copy
  let lock = p.locked;
  if ('locked' in b) {
    if (b.locked === null) {
      if (!('content' in b)) return bad(res, 'Send the unlocked page to remove the lock');
      lock = null;
    } else {
      const L = b.locked || {};
      const b64 = (v, max) => typeof v === 'string' && v.length <= max && /^[A-Za-z0-9+/=]+$/.test(v);
      if (L.v !== 1 || !b64(L.salt, 64) || !b64(L.iv, 32) || !b64(L.data, 2_800_000) || !Number.isInteger(L.iter) || L.iter < 100_000 || L.iter > 5_000_000 || (L.hint && String(L.hint).length > 100)) return bad(res, 'That locked page is not valid');
      lock = JSON.stringify({ v: 1, salt: L.salt, iv: L.iv, data: L.data, iter: L.iter, hint: L.hint ? String(L.hint).slice(0, 100) : '' });
      b.content = { type: 'doc', content: [] };
    }
  }
  if (('content' in b || 'locked' in b) && b.base_version != null && Number(b.base_version) !== p.version && p.updated_by !== req.user.id) {
    return res.status(409).json({ error: 'Someone else changed this page while you were editing', page: pageOut(p, req.user.id) });
  }
  let doc = p.content;
  if ('content' in b) { doc = validDoc(b.content); if (!doc) return bad(res, 'That page is too large to save'); }
  const title = 'title' in b ? cleanTitle(b.title) : p.title;
  const changed = doc !== p.content || title !== p.title || lock !== p.locked;
  // Locking a page removes its readable history too
  if (lock && !p.locked) db.prepare('DELETE FROM notebook_page_versions WHERE page_id = ?').run(p.id);
  // Keep a version for history: when someone else edits, or every 10 minutes of editing
  const lastV = db.prepare('SELECT * FROM notebook_page_versions WHERE page_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
  if (changed && !lock && p.text.trim() && (!lastV || lastV.user_id !== p.updated_by || Date.now() - Date.parse(lastV.created_at) > VERSION_EVERY_MS)) {
    keepVersion(p, p.updated_by);
  }
  // A database's properties and views, or a row's values
  let schemaJson = p.db_schema, propsJson = p.props || '{}';
  if ('schema' in b) {
    if (p.kind !== 'database') return bad(res, 'Only a database has properties and views');
    try { schemaJson = JSON.stringify(cleanSchema(b.schema)); } catch (e) { return bad(res, e.message); }
  }
  const rowSchema = p.row_of ? schemaOf(db.prepare('SELECT db_schema FROM notebook_pages WHERE id = ?').get(p.row_of)) : null;
  if ('props' in b) {
    if (!rowSchema) return bad(res, 'Only a database row has property values');
    propsJson = JSON.stringify(cleanProps(b.props, rowSchema, JSON.parse(p.props || '{}')));
  }
  const propsChanged = propsJson !== (p.props || '{}') || schemaJson !== p.db_schema;
  db.prepare('UPDATE notebook_pages SET db_schema = ?, props = ? WHERE id = ?').run(schemaJson, propsJson, p.id);
  if (propsChanged && !changed) db.prepare('UPDATE notebook_pages SET updated_by = ?, updated_at = ? WHERE id = ?').run(req.user.id, now(), p.id);
  db.prepare('UPDATE notebook_pages SET title = ?, icon = ?, cover = ?, content = ?, text = ?, locked = ?, version = version + ?, updated_by = ?, updated_at = ? WHERE id = ?').run(
    title, 'icon' in b ? (b.icon ? cleanIcon(b.icon, p.icon) : null) : p.icon, 'cover' in b ? (COVERS.includes(b.cover) ? b.cover : null) : p.cover,
    doc, lock ? '' : doc === p.content ? p.text : plain(JSON.parse(doc)), lock, changed ? 1 : 0, req.user.id, now(), p.id);
  // A locked page's links are not kept: they would show what it is about
  if (lock) db.prepare('DELETE FROM notebook_page_links WHERE from_id = ?').run(p.id);
  else if (doc !== p.content) saveLinks(p.id, nb.id, doc);
  touch(nb.id);
  const next = db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(p.id);
  // New @mentions get a notification (only people who can open the notebook)
  if (doc !== p.content && !lock && !p.locked) {
    const before = mentionsIn(JSON.parse(p.content));
    const fresh = [...mentionsIn(JSON.parse(doc))].filter((u) => !before.has(u) && u !== req.user.id && pageAccess(p.id, u));
    if (fresh.length) notify(fresh, { actorId: req.user.id, taskId: null, type: 'mention', message: `${req.user.name} mentioned you in “${next.title || 'Untitled'}” (${nb.title})`, link: `page:${p.id}` });
    // Images taken out of the page are deleted from storage (history keeps text, not removed pictures)
    const used = imagesIn(JSON.parse(doc));
    for (const v of db.prepare('SELECT content FROM notebook_page_versions WHERE page_id = ?').all(p.id)) imagesIn(JSON.parse(v.content), used);
    const gone = db.prepare('SELECT * FROM attachments WHERE page_id = ? AND created_at < ?').all(p.id, new Date(Date.now() - 60e3).toISOString()).filter((a) => !used.has(a.id));
    for (const a of gone) { db.prepare('DELETE FROM attachments WHERE id = ?').run(a.id); fs.rmSync(filePath(a.stored), { force: true }); }
  }
  if (rowSchema) db.prepare('UPDATE notebook_pages SET text = ? WHERE id = ?').run(`${lock ? '' : plain(JSON.parse(next.content))} ${propsText(JSON.parse(next.props || '{}'), rowSchema)}`.trim(), p.id);
  tell(nb, 'notebook:page', { id: p.id, notebook_id: nb.id, version: next.version, by: req.user.id, title: next.title, icon: next.icon, row_of: next.row_of || null }, req.user.id);
  if (p.row_of || p.kind === 'database') tell(nb, 'notebook:db', { id: p.row_of || p.id, notebook_id: nb.id, by: req.user.id }, req.user.id);
  res.json(pageOut(next, req.user.id));
});

/** Move a page: new parent and/or position (within the same notebook), or to another notebook you can edit. */
r.post('/pages/:id/move', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  const b = req.body || {};
  let target = nb;
  if (b.notebook_id && Number(b.notebook_id) !== nb.id) {
    target = getNb(b.notebook_id);
    if (!canEdit(notebookAccess(target, req.user.id, req.user))) return bad(res, "You can't add pages to that notebook", 403);
  }
  const parentId = b.parent_id ? Number(b.parent_id) : null;
  if (parentId) {
    const par = db.prepare('SELECT id FROM notebook_pages WHERE id = ? AND notebook_id = ?').get(parentId, target.id);
    if (!par) return bad(res, 'That parent page is not in this notebook');
    if (pageTreeIds(p.id).includes(parentId)) return bad(res, "A page can't go inside itself");
  }
  const ids = pageTreeIds(p.id);
  tx(() => {
    const pos = Number.isFinite(Number(b.position)) ? Number(b.position) : db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM notebook_pages WHERE notebook_id = ? AND parent_id IS ?').get(target.id, parentId).p;
    db.prepare('UPDATE notebook_pages SET parent_id = ?, position = ?, notebook_id = ? WHERE id = ?').run(parentId, pos, target.id, p.id);
    if (target.id !== nb.id) db.prepare(`UPDATE notebook_pages SET notebook_id = ? WHERE id IN (${ids.map(() => '?').join(',')})`).run(target.id, ...ids);
  });
  touch(target.id);
  tell(nb, 'notebook:changed', { id: nb.id }, req.user.id);
  if (target.id !== nb.id) tell(target, 'notebook:changed', { id: target.id }, req.user.id);
  res.json({ ok: true });
});

/** Add a row (a page with property values) to a database page. */
function insertRow(nb, dbId, schema, b, userId, position = null) {
  const pos = position ?? db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM notebook_pages WHERE row_of = ?').get(dbId).p;
  const values = JSON.stringify(cleanProps(b?.props || {}, schema));
  const doc = b?.content ? validDoc(b.content) : '{"type":"doc","content":[{"type":"paragraph"}]}';
  const info = db.prepare('INSERT INTO notebook_pages (notebook_id, parent_id, row_of, title, icon, content, text, props, position, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    nb.id, dbId, dbId, cleanTitle(b?.title), b?.icon ? cleanIcon(b.icon, null) : null, doc || '{"type":"doc","content":[{"type":"paragraph"}]}',
    propsText(JSON.parse(values), schema), values, pos, userId, userId);
  return Number(info.lastInsertRowid);
}
r.post('/pages/:id/rows', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  if (p.kind !== 'database') return bad(res, 'Rows can only be added to a database');
  if (db.prepare('SELECT COUNT(*) c FROM notebook_pages WHERE notebook_id = ?').get(nb.id).c >= 2000) return bad(res, 'A notebook can have up to 2,000 pages and rows');
  const b = req.body || {};
  let position = null;
  if (b.after_id) { const after = db.prepare('SELECT position FROM notebook_pages WHERE id = ? AND row_of = ?').get(Number(b.after_id), p.id); if (after) position = after.position + 0.5; }
  const rowId = insertRow(nb, p.id, schemaOf(p), b, req.user.id, position);
  touch(nb.id);
  db.prepare('UPDATE notebook_pages SET updated_at = ?, updated_by = ? WHERE id = ?').run(now(), req.user.id, p.id);
  tell(nb, 'notebook:db', { id: p.id, notebook_id: nb.id, by: req.user.id }, req.user.id);
  res.status(201).json(rowOut(db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(rowId)));
});
/** Reorder rows (drag in a table or between board columns): positions for the given ids, in order. */
r.post('/pages/:id/rows/order', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  if (p.kind !== 'database') return bad(res, 'Only a database has rows');
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).slice(0, 2000);
  tx(() => ids.forEach((rid, i) => db.prepare('UPDATE notebook_pages SET position = ? WHERE id = ? AND row_of = ?').run(i + 1, rid, p.id)));
  tell(nb, 'notebook:db', { id: p.id, notebook_id: nb.id, by: req.user.id }, req.user.id);
  res.json({ ok: true });
});

r.post('/pages/:id/duplicate', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  const info = db.prepare('INSERT INTO notebook_pages (notebook_id, parent_id, title, icon, cover, content, text, locked, position, created_by, updated_by, kind, db_schema, row_of, props) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    nb.id, p.parent_id, `${p.title || 'Untitled'} (copy)`.slice(0, 140), p.icon, p.cover, p.content, p.text, p.locked, p.position + 0.5, req.user.id, req.user.id,
    p.kind || 'page', p.db_schema, p.row_of, p.props || '{}');
  // A copied database brings its rows
  if (p.kind === 'database') {
    const copyId = Number(info.lastInsertRowid);
    for (const row of db.prepare('SELECT * FROM notebook_pages WHERE row_of = ? ORDER BY position').all(p.id)) {
      db.prepare('INSERT INTO notebook_pages (notebook_id, parent_id, row_of, title, icon, content, text, props, position, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(nb.id, copyId, copyId, row.title, row.icon, row.content, row.text, row.props, row.position, req.user.id, req.user.id);
    }
  }
  touch(nb.id);
  tell(nb, 'notebook:changed', { id: nb.id }, req.user.id);
  if (!p.locked) saveLinks(Number(info.lastInsertRowid), nb.id, p.content);
  res.status(201).json(pageOut(db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(Number(info.lastInsertRowid)), req.user.id));
});

/** Delete a page and the pages inside it, for good. */
r.delete('/pages/:id', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  if (db.prepare('SELECT COUNT(*) c FROM notebook_pages WHERE notebook_id = ?').get(nb.id).c <= pageTreeIds(p.id).length) return bad(res, 'A notebook needs at least one page. Delete the notebook instead.');
  removePageFiles(pageTreeIds(p.id));
  db.prepare('DELETE FROM notebook_pages WHERE id = ?').run(p.id);
  purgeWal();
  touch(nb.id);
  tell(nb, 'notebook:changed', { id: nb.id, deleted_page: p.id }, req.user.id);
  res.json({ ok: true });
});

r.post('/pages/:id/favourite', (req, res) => {
  const x = loadPage(req, res);
  if (!x) return;
  const had = db.prepare('SELECT 1 FROM notebook_favourites WHERE user_id = ? AND page_id = ?').get(req.user.id, x.p.id);
  if (had) db.prepare('DELETE FROM notebook_favourites WHERE user_id = ? AND page_id = ?').run(req.user.id, x.p.id);
  else db.prepare('INSERT INTO notebook_favourites (user_id, page_id) VALUES (?, ?)').run(req.user.id, x.p.id);
  res.json({ favourite: !had });
});

// ---- history ----------------------------------------------------------------
r.get('/pages/:id/history-options', (req, res) => {
  const x = loadPage(req, res);
  if (!x) return;
  const plan = historyPlan();
  res.json({ ...plan, checkpoints: plan.checkpoints && canEdit(x.a) && !x.p.locked });
});
r.post('/pages/:id/versions', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p } = x, plan = historyPlan();
  if (p.locked) return bad(res, 'Unlock this page permanently before keeping readable history', 409);
  if (!plan.checkpoints) return bad(res, 'Manual checkpoints require an advanced notebook plan', 403);
  if (!Number.isInteger(req.body?.base_version) || req.body.base_version !== p.version) {
    return bad(res, 'This page changed. Reopen history before capturing it.', 409);
  }
  if (!p.title.trim() && !p.text.trim() && !imagesIn(JSON.parse(p.content)).size) {
    return bad(res, 'Add something to the page before saving a checkpoint');
  }
  const last = db.prepare('SELECT id,title,content FROM notebook_page_versions WHERE page_id=? ORDER BY id DESC LIMIT 1').get(p.id);
  if (last?.title === p.title && last.content === p.content) return res.json({ id:last.id, reused:true });
  const id = tx(() => keepVersion(p, req.user.id, plan));
  res.status(201).json({ id, reused:false });
});

r.get('/pages/:id/versions', (req, res) => {
  const x = loadPage(req, res);
  if (!x) return;
  if (x.p.locked) return res.json([]);
  const rows = db.prepare('SELECT id, title, user_id, created_at, LENGTH(content) size FROM notebook_page_versions WHERE page_id = ? ORDER BY id DESC').all(x.p.id);
  res.json(rows);
});
r.get('/pages/:id/versions/:vid', (req, res) => {
  const x = loadPage(req, res);
  if (!x) return;
  if (x.p.locked) return bad(res, 'Readable history is not available for locked pages', 404);
  const v = db.prepare('SELECT * FROM notebook_page_versions WHERE id = ? AND page_id = ?').get(Number(req.params.vid), x.p.id);
  if (!v) return bad(res, 'Version not found', 404);
  res.json({ ...v, content: JSON.parse(v.content) });
});
r.post('/pages/:id/versions/:vid/restore', (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  const { p, nb } = x;
  const v = db.prepare('SELECT * FROM notebook_page_versions WHERE id = ? AND page_id = ?').get(Number(req.params.vid), p.id);
  if (!v) return bad(res, 'Version not found', 404);
  if (p.locked) return bad(res, 'Locked pages cannot restore readable history', 409);
  if (req.body?.base_version != null && req.body.base_version !== p.version) {
    return bad(res, 'This page changed. Reopen history before restoring.', 409);
  }
  // Save the current page and restore atomically so the change can be undone.
  tx(() => {
    keepVersion(p, p.updated_by);
    db.prepare('UPDATE notebook_pages SET title = ?, content = ?, text = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?').run(v.title, v.content, plain(JSON.parse(v.content)), req.user.id, now(), p.id);
    saveLinks(p.id, nb.id, v.content);
    touch(nb.id);
  });
  const next = db.prepare('SELECT * FROM notebook_pages WHERE id = ?').get(p.id);
  tell(nb, 'notebook:page', { id: p.id, notebook_id: nb.id, version: next.version, by: req.user.id, title: next.title, icon: next.icon }, req.user.id);
  res.json(pageOut(next, req.user.id));
});

// ---- images -----------------------------------------------------------------
// (upload is looked up per request: collab.js and this file import each other)
r.post('/pages/:id/images', (req, res, next) => upload(req, res, next), (req, res) => {
  const x = loadPage(req, res, true);
  if (!x) return;
  if (!/^image\/(png|jpeg|gif|webp)$/.test(String(req.headers['x-file-type'] || ''))) return bad(res, 'Choose a PNG, JPG, GIF or WebP image');
  const f = saveUpload(req);
  if (f.error) return bad(res, f.error, f.code);
  const info = db.prepare('INSERT INTO attachments (page_id, user_id, name, mime, size, stored) VALUES (?, ?, ?, ?, ?, ?)').run(x.p.id, req.user.id, f.name, f.mime, f.size, f.stored);
  res.status(201).json({ id: Number(info.lastInsertRowid), name: f.name });
});

// ---- search (used by Ctrl K) ------------------------------------------------
export function searchPages(q, user) {
  const L = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  return db.prepare(`SELECT p.id, p.title, p.icon, p.notebook_id, p.text, p.updated_at, n.title nb_title, n.icon nb_icon FROM notebook_pages p JOIN notebooks n ON n.id = p.notebook_id
    WHERE (p.title LIKE ? ESCAPE '\\' OR p.text LIKE ? ESCAPE '\\' OR n.title LIKE ? ESCAPE '\\') ORDER BY p.updated_at DESC LIMIT 60`).all(L, L, L)
    .filter((p) => notebookAccess(getNb(p.notebook_id), user.id, user)).slice(0, 10)
    .map(({ text, ...p }) => {
      const i = text.toLowerCase().indexOf(q.toLowerCase());
      return { ...p, snippet: i < 0 ? text.slice(0, 120) : `${i > 40 ? '…' : ''}${text.slice(Math.max(0, i - 40), i + 80)}` };
    });
}

export default r;
