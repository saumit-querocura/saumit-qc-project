// The address of every screen: /app#/<workspace>/<screen>/<which one>. It sits after the # so the server, the offline
// copy, and the Android and Windows apps all keep opening the same page, and it is never sent to the server.
//   #/3/project/12/overview   #/3/messages/8   #/3/notebooks/4/page-31   #/3/my/task-55 (a task open over "My work")

const PLAIN = ['home', 'myday', 'my', 'inbox', 'decisions', 'all', 'delegated', 'declined', 'archived', 'team', 'files', 'digest',
  'dashboard', 'achievements', 'integrations', 'plans'];
const WITH_ID = ['project', 'person', 'saved', 'messages', 'shared', 'events'];
const VIEWS = new Set([...PLAIN, ...WITH_ID, 'notebooks', 'workflows', 'search', 'settings']);
const num = (v) => (/^[1-9]\d{0,14}$/.test(String(v ?? '')) ? Number(v) : null);
const word = (v) => (/^[a-z][a-z0-9-]{0,30}$/.test(String(v ?? '')) ? v : null);

/** The address (starting with #) of a screen, or null when it has none. */
export function placeHash(teamId, route, taskId = null) {
  const view = route?.view;
  if (!num(teamId) || !VIEWS.has(view)) return null;
  const parts = [num(teamId), view];
  const id = num(route.id);
  if (WITH_ID.includes(view) && id) parts.push(id);
  if (view === 'project' && id && route.tab === 'overview') parts.push('overview');
  if (view === 'shared' && !id && route.tab === 'admin') parts.push('admin');
  if (view === 'settings' && word(route.tab)) parts.push(route.tab);
  if (view === 'notebooks') { if (id) parts.push(id); if (num(route.page)) parts.push(`page-${num(route.page)}`); }
  if (view === 'workflows' && num(route.form)) parts.push(`form-${num(route.form)}`);
  if (num(taskId)) parts.push(`task-${num(taskId)}`);
  const q = view === 'search' && String(route.q || '').trim().slice(0, 200);
  return `#/${parts.join('/')}${q ? `?q=${encodeURIComponent(q)}` : ''}`;
}

/** Reads an address back: { team, route, task }, or null when it isn't one of Agram's. */
export function readPlace(hash) {
  const m = /^#\/([1-9]\d{0,14})\/([a-z]+)((?:\/[a-z0-9-]+)*)\/?(?:\?(.*))?$/.exec(String(hash || ''));
  if (!m || !VIEWS.has(m[2])) return null;
  const view = m[2], rest = m[3].split('/').filter(Boolean);
  const route = { view };
  let task = null;
  for (const part of rest) {
    const [, kind, n] = /^(task|page|form)-(\d+)$/.exec(part) || [];
    if (kind && num(n)) {
      if (kind === 'task') task = num(n);
      else if (kind === 'page' && view === 'notebooks') route.page = num(n);
      else if (kind === 'form' && view === 'workflows') route.form = num(n);
    } else if (num(part) && (WITH_ID.includes(view) || view === 'notebooks')) route.id = num(part);
    else if ((view === 'project' && part === 'overview') || (view === 'shared' && part === 'admin') || (view === 'settings' && word(part))) route.tab = part;
  }
  if (['project', 'person', 'saved'].includes(view) && !route.id) return { team: num(m[1]), route: { view: 'home' }, task };
  if (view === 'search' && m[4]) { const q = new URLSearchParams(m[4]).get('q'); if (q) route.q = q.slice(0, 200); }
  return { team: num(m[1]), route, task };
}

/** The full link to share. `server` is the address people reach Agram at. */
export const placeLink = (server, teamId, route, taskId = null) => {
  const hash = placeHash(teamId, route, taskId);
  return hash && `${String(server).replace(/\/+$/, '')}/app${hash}`;
};

/** A link that points into this same Agram, or null. */
export function placeFromLink(href, server) {
  try {
    const url = new URL(href);
    return url.origin === new URL(server).origin && url.pathname === '/app' ? readPlace(url.hash) : null;
  } catch { return null; }
}
