// Readable Agram updates for chat apps. A team pastes a channel's webhook address from Slack, Discord,
// Microsoft Teams or Google Chat, and Agram posts short messages there ("✅ Ravi completed Ship the deck")
// instead of the raw signed JSON that automation tools get. The format is chosen from the address.

/** Which chat app a webhook address belongs to, or 'agram' for signed JSON. */
export function detectFormat(url) {
  let u;
  try { u = new URL(url); } catch { return 'agram'; }
  const h = u.hostname.toLowerCase();
  if (h === 'hooks.slack.com') return 'slack';
  if (/(^|\.)discord(app)?\.com$/.test(h) && u.pathname.startsWith('/api/webhooks/')) return 'discord';
  if (h.endsWith('.webhook.office.com') || h.endsWith('.logic.azure.com') || h.endsWith('.api.powerplatform.com')) return 'teams';
  if (h === 'chat.googleapis.com') return 'googlechat';
  return 'agram';
}
export const FORMATS = ['agram', 'slack', 'discord', 'teams', 'googlechat'];
export const FORMAT_NAMES = { agram: 'Signed JSON', slack: 'Slack', discord: 'Discord', teams: 'Microsoft Teams', googlechat: 'Google Chat' };

const STATUS = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const PRIORITY = { urgent: 'Urgent', high: 'High priority' };
const day = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return '';
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const when = (start, end) => {
  const [sd, st] = String(start || '').split('T'), [ed, et] = String(end || '').split('T');
  if (!sd) return '';
  return `${day(sd)}${st ? `, ${st}` : ''}${et ? `–${ed && ed !== sd ? day(ed) + ' ' : ''}${et}` : ''}`;
};
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Remembers each task's last status and title so a change of status can be announced once,
// and a deleted task can still be named. Bounded so it never grows without limit.
const seen = new Map();
function remember(key, value) {
  const old = seen.get(key);
  seen.delete(key);
  seen.set(key, value);
  if (seen.size > 20000) seen.delete(seen.keys().next().value);
  return old;
}
export const _resetSeen = () => seen.clear();

/**
 * A short message for one Agram event, or null when a chat should not hear about it (an edit that did not
 * change the status, for example). `look` finds names: { user(id), project(id), task(id) }; `link(path)` builds links.
 */
export function describe(type, data, teamId, { look = {}, link = () => null } = {}) {
  const user = (id) => (id ? look.user?.(id) : null) || null;
  const d = data || {};
  switch (type) {
    case 'ping': return { title: 'Agram is connected', text: 'Updates from your Agram team will appear in this channel.', color: 0x0e8f83 };
    case 'task.created': {
      remember(`${teamId}:${d.id}`, { status: d.status, title: d.title });
      if (d.parent_id) return null; // subtasks are noise in a channel
      const facts = [d.due_date && `Due ${day(d.due_date)}`, PRIORITY[d.priority], look.project?.(d.project_id), (d.assignee_ids || []).map(user).filter(Boolean).join(', ')].filter(Boolean);
      return { title: `New task: ${clip(d.title, 150)}`, text: [user(d.creator_id) && `Added by ${user(d.creator_id)}`, facts.join(' · ')].filter(Boolean).join('\n'), url: link(`/app?task=${d.id}`), color: 0x3b82f6 };
    }
    case 'task.updated': {
      const before = remember(`${teamId}:${d.id}`, { status: d.status, title: d.title });
      // After a restart the old status is unknown; a completion is still worth announcing.
      if (!before && d.status !== 'done') return null;
      if (before && before.status === d.status) return null;
      const who = (d.assignee_ids || []).map(user).filter(Boolean).join(', ');
      if (d.status === 'done') return { title: `✅ Done: ${clip(d.title, 150)}`, text: who ? `Completed by ${who}` : '', url: link(`/app?task=${d.id}`), color: 0x16a34a };
      return { title: `${clip(d.title, 150)} → ${STATUS[d.status] || d.status}`, text: `Moved from ${STATUS[before?.status] || before?.status}${who ? ` · ${who}` : ''}`, url: link(`/app?task=${d.id}`), color: 0xf59e0b };
    }
    case 'task.deleted': {
      const before = seen.get(`${teamId}:${d.id}`);
      seen.delete(`${teamId}:${d.id}`);
      return before?.title ? { title: `Task removed: ${clip(before.title, 150)}`, text: '', color: 0x6b7280 } : null;
    }
    case 'comment.created': {
      const task = look.task?.(d.task_id);
      if (!task) return null;
      return { title: `💬 ${user(d.user_id) || 'Someone'} on ${clip(task.title, 120)}`, text: clip(d.body, 500), url: link(`/app?task=${d.task_id}`), color: 0x8b5cf6 };
    }
    case 'event.created':
    case 'event.updated': {
      if (!d.title) return null;
      return { title: `📅 ${type === 'event.created' ? 'New event' : 'Event changed'}: ${clip(d.title, 150)}`, text: [when(d.starts_at, d.ends_at), d.location && clip(d.location, 120)].filter(Boolean).join(' · '), url: link('/app?view=calendar'), color: 0x0ea5e9 };
    }
    default: return null; // project changes and event removals are left to signed JSON hooks
  }
}

// ---- One message, four chat apps ---------------------------------------------------------------
const slackEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plainTitle = (m) => m.title;

/** The request body a chat app expects for one message. */
export function render(format, m) {
  const fallback = [m.title, m.text, m.url].filter(Boolean).join('\n');
  switch (format) {
    case 'slack': {
      const head = m.url ? `*<${m.url}|${slackEscape(m.title)}>*` : `*${slackEscape(m.title)}*`;
      return { text: fallback, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: [head, m.text && slackEscape(m.text)].filter(Boolean).join('\n') } }], unfurl_links: false };
    }
    case 'discord':
      return { username: 'Agram', allowed_mentions: { parse: [] }, embeds: [{ title: plainTitle(m).slice(0, 256), ...(m.url ? { url: m.url } : {}), ...(m.text ? { description: m.text.slice(0, 4000) } : {}), color: m.color ?? 0x0e8f83 }] };
    case 'teams':
      return {
        type: 'message',
        attachments: [{
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
            body: [{ type: 'TextBlock', text: m.title, weight: 'Bolder', wrap: true }, ...(m.text ? [{ type: 'TextBlock', text: m.text, wrap: true, isSubtle: true }] : [])],
            ...(m.url ? { actions: [{ type: 'Action.OpenUrl', title: 'Open in Agram', url: m.url }] } : {}),
          },
        }],
      };
    case 'googlechat':
      return { text: [m.url ? `*<${m.url}|${m.title.replace(/[<>|]/g, '')}>*` : `*${m.title}*`, m.text].filter(Boolean).join('\n') };
    default:
      return null;
  }
}
