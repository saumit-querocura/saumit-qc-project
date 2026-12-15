// Plain helpers for shared chats (chats with people from other organisations). No React here, so they are tested directly.

/** How long an organisation keeps history, in words. */
export function retentionLabel(days) {
  if (days == null) return 'Always';
  if (days % 365 === 0) return days === 365 ? '1 year' : `${days / 365} years`;
  if (days % 30 === 0 && days < 365) return days === 30 ? '30 days' : `${days / 30} months`;
  return days === 1 ? '1 day' : `${days} days`;
}

/** The choices offered for keeping history. The server accepts any 1 to 3,650 days or always. */
export const RETENTION_CHOICES = [null, 7, 30, 90, 180, 365, 730, 1825];

/** "Acme and Beta" / "Acme, Beta and 2 guests": the organisations in a chat other than yours. */
export function withWhom(organisations = [], { includeYours = false } = {}) {
  const list = organisations.filter((o) => (includeYours || !o.yours) && o.status !== 'pending');
  const teams = list.filter((o) => o.kind === 'team').map((o) => o.name);
  const guests = list.filter((o) => o.kind === 'guest').length;
  const parts = [...teams];
  if (guests) parts.push(guests === 1 ? (teams.length ? '1 guest' : list.find((o) => o.kind === 'guest').name) : `${guests} guests`);
  if (!parts.length) return 'Only your organisation so far';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** People grouped by organisation, yours first, then the host, then by name. Guests are their own group. */
export function groupMembers(members = [], organisations = []) {
  const groups = organisations.filter((o) => o.status !== 'pending').map((o) => ({ ...o, people: members.filter((m) => m.party_id === o.id) }));
  return groups.sort((a, b) => (b.yours - a.yours) || (b.host - a.host) || a.name.localeCompare(b.name));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Pull email addresses out of whatever was typed or pasted (commas, spaces, new lines, "Name <a@b.c>"). */
export function parseEmails(text) {
  const found = String(text || '').split(/[\s,;]+/).map((s) => s.replace(/^<|>$/g, '').replace(/^mailto:/i, '').trim().toLowerCase()).filter(Boolean);
  const valid = [...new Set(found.filter((e) => EMAIL.test(e)))];
  const invalid = found.filter((e) => !EMAIL.test(e) && e.includes('@'));
  return { valid, invalid };
}

/** What choosing an option on an invite does, in a few words. */
export function optionLabel(o) {
  if (o.as === 'guest') return { title: 'Just me, as a guest', note: o.outcome === 'off' ? 'This chat doesn’t allow guests' : 'Only you join. Your team isn’t involved.' };
  const note = {
    join: `${o.team_name} is already in this chat. You join its side.`,
    connect: `Connect ${o.team_name}. You can add colleagues afterwards.`,
    request: `An admin of ${o.team_name} approves this first.`,
    waiting: `Someone from ${o.team_name} already asked. An admin is reviewing it.`,
    off: `${o.team_name} has turned shared chats off.`,
    blocked: `${o.team_name} doesn’t share chats with an organisation in this one.`,
  }[o.outcome];
  if (o.outcome === 'connect' && o.trusted) return { title: `With ${o.team_name}`, note: `${o.team_name} already works with them, so you can connect it straight away.` };
  return { title: `With ${o.team_name}`, note };
}
export const optionUsable = (o) => o.outcome === 'join' || o.outcome === 'connect' || o.outcome === 'request';

/** The option to pick first: a team that is already in the chat, then one this person can connect, then any usable one. */
export function defaultOption(options = []) {
  return options.find((o) => o.as === 'team' && o.outcome === 'join') || options.find((o) => o.as === 'team' && o.outcome === 'connect')
    || options.find((o) => o.as === 'team' && o.outcome === 'request') || options.find(optionUsable) || null;
}

/** A line for the chat's history of who joined, changed settings and so on. */
export function eventText(e) {
  const who = e.actor || 'Someone';
  const org = e.org || 'an organisation';
  const d = e.detail || {};
  switch (e.action) {
    case 'chat.created': return `${who} started the chat`;
    case 'chat.renamed': return `${who} renamed the chat to “${d.name}”`;
    case 'invite.sent': return `${who} invited someone at ${d.to || 'another organisation'}`;
    case 'invite.cancelled': return `${who} cancelled an invite`;
    case 'invite.declined': return `Someone at ${d.to || 'another organisation'} declined an invite`;
    case 'org.requested': return `${who} asked to connect ${org}`;
    case 'org.joined': return `${org} joined`;
    case 'org.declined': return `${org}’s admins declined to join`;
    case 'org.left': return `${org} left the chat`;
    case 'org.removed': return `${org} was removed by ${who}`;
    case 'org.settings': {
      const bits = [];
      if ('retention_days' in d) bits.push(`keeps its history for ${retentionLabel(d.retention_days).toLowerCase()}`);
      if ('allow_files' in d) bits.push(d.allow_files ? 'allows files' : 'turned files off');
      return bits.length ? `${org} now ${bits.join(' and ')}` : `${org} changed its settings`;
    }
    case 'guest.joined': return `${who} joined as a guest`;
    case 'member.joined': return `${who} joined for ${org}`;
    case 'members.added': return `${who} added ${(d.names || []).join(', ') || 'people'}`;
    case 'member.left': return `${who} left`;
    case 'member.removed': return `${who} removed ${d.name || 'someone'}`;
    default: return `${who}: ${String(e.action || '').replace(/[._]/g, ' ')}`;
  }
}

/** The invite link for this window, used when the server has no public address set. */
export function inviteUrl(invite, origin) {
  return invite.link || `${String(origin || '').replace(/\/+$/, '')}/?shared=${encodeURIComponent(invite.token)}`;
}

/** A shared-chat invite token from this page's address (/?shared=TOKEN). */
export function sharedTokenFrom(search) {
  try {
    const t = new URLSearchParams(search).get('shared') || '';
    return /^[A-Za-z0-9_-]{20,100}$/.test(t) ? t : null;
  } catch { return null; }
}

/** The day heading above a group of messages: Today, Yesterday, a weekday this week, or a date. */
export function dayLabel(iso, now = new Date()) {
  const d = new Date(iso);
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
export const sameDay = (a, b) => !!a && !!b && new Date(a).toDateString() === new Date(b).toDateString();

/** Split text into plain parts and web links, so links can be shown as links and everything else stays text. */
export function linkParts(text) {
  const out = [];
  const re = /\bhttps?:\/\/[^\s<>"'`]+/gi;
  let last = 0, m;
  const s = String(text || '');
  while ((m = re.exec(s))) {
    let url = m[0];
    const trail = url.match(/[.,;:!?)\]]+$/);
    if (trail) url = url.slice(0, -trail[0].length);
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ link: url });
    last = m.index + url.length;
    re.lastIndex = last;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** The sides this person is on across their chats ("Acme", "Beta", "As a guest"), for filtering when there is more than one. */
export function sidesOf(chats = []) {
  const seen = new Map();
  for (const c of chats) {
    const key = c.as?.kind === 'guest' ? 'guest' : `team:${c.as?.team_id}`;
    if (!seen.has(key)) seen.set(key, { key, label: c.as?.kind === 'guest' ? 'As a guest' : c.as?.name });
  }
  return [...seen.values()];
}
export const sideKey = (c) => (c.as?.kind === 'guest' ? 'guest' : `team:${c.as?.team_id}`);

/** Chats matching a search (name, purpose, organisations) and a side; unread first, then most recent. */
export function filterChats(chats = [], { query = '', side = 'all' } = {}) {
  const q = query.trim().toLowerCase();
  return chats.filter((c) => (side === 'all' || sideKey(c) === side)
    && (!q || [c.name, c.purpose, ...(c.organisations || []).map((o) => o.name)].some((x) => String(x || '').toLowerCase().includes(q))))
    .sort((a, b) => ((b.unread > 0) - (a.unread > 0)) || String(b.last_message_at).localeCompare(String(a.last_message_at)));
}

/** The name a chat gets when you leave it blank: "Acme × Client Co & Beta" (the server makes the same one). */
export function nameFromInvites(teamName, emails = []) {
  const orgs = [...new Set(emails.map((e) => String(e || '').trim().toLowerCase().split('@')[1]).filter(Boolean)
    .map((d) => d.split('.')[0].split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')).filter(Boolean))];
  if (!orgs.length) return '';
  const shown = orgs.length > 3 ? `${orgs.slice(0, 2).join(', ')} and ${orgs.length - 2} more` : orgs.length === 3 ? `${orgs[0]}, ${orgs[1]} & ${orgs[2]}` : orgs.join(' & ');
  return `${teamName} × ${shown}`;
}
