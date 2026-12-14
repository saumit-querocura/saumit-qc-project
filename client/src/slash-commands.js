// Slash commands in the composer: when the menu opens, how commands are ranked as you type, and small helpers
// for the cards commands post. Pure functions, so they're tested without a browser.

const COMMAND = /^\/([a-z][a-z0-9_-]{0,31})(?=\s|$)\s*([\s\S]*)$/i;

/** "/task Fix login" → { name: 'task', rest: 'Fix login' }. "//text" and "/a/b" are messages, not commands. */
export function splitCommand(text) {
  const m = COMMAND.exec(String(text || '').trimStart());
  return m ? { name: m[1].toLowerCase(), rest: m[2].trim() } : null;
}

/** "//shrug" sends the text "/shrug" as a normal message. */
export const escapedText = (text) => (/^\/\//.test(String(text || '').trimStart()) ? String(text).trimStart().slice(1) : null);

/** The word being typed after "/" while the caret is still in the command's name, or null. */
export function slashQuery(text, caret = String(text || '').length) {
  const before = String(text || '').slice(0, caret);
  const m = /^\/([a-z0-9_-]{0,32})$/i.exec(before);
  return m ? m[1].toLowerCase() : null;
}

/** The command a text runs (by name or alias), or null. */
export function commandFor(text, commands = []) {
  const cmd = splitCommand(text);
  if (!cmd) return null;
  return commands.find((c) => c.name === cmd.name || (c.aliases || []).includes(cmd.name)) || null;
}

// How well a word fits a query: lower is better, null means no fit.
function fit(word, q) {
  if (word === q) return 0;
  if (word.startsWith(q)) return 1 + (word.length - q.length) / 100;
  const at = word.indexOf(q);
  if (at > 0) return 3 + at / 100;
  // the letters in order ("mtk" → mytasks)
  let i = 0, gaps = 0, last = -1;
  for (const ch of word) {
    if (ch === q[i]) { if (last >= 0) gaps += 0; i++; last = i; } else if (i > 0) gaps++;
    if (i === q.length) break;
  }
  return i === q.length && q.length >= 2 ? 5 + gaps / 50 : null;
}

/**
 * Commands for the menu, best first. With nothing typed: the ones this person uses most, then everything by group.
 * Matches names, aliases and the words of each summary ("/remember" finds /remind, "/vote" finds /poll).
 */
export function rankCommands(commands = [], query = '', recent = []) {
  const q = String(query || '').toLowerCase();
  const recentRank = new Map(recent.map((n, i) => [n, i]));
  if (!q) {
    const used = commands.filter((c) => recentRank.has(c.name)).sort((a, b) => recentRank.get(a.name) - recentRank.get(b.name));
    return [...used, ...commands.filter((c) => !recentRank.has(c.name))];
  }
  const scored = [];
  for (const c of commands) {
    const names = [c.name, ...(c.aliases || [])];
    let best = null;
    for (const [i, n] of names.entries()) {
      const f = fit(n, q);
      if (f != null && (best == null || f + (i ? 0.5 : 0) < best)) best = f + (i ? 0.5 : 0);
    }
    if (best == null && q.length >= 3) {
      const words = `${c.summary || ''} ${c.source?.name || ''}`.toLowerCase().split(/[^a-z0-9]+/);
      if (words.some((w) => w.startsWith(q) || (q.length >= 4 && w.startsWith(q.slice(0, 4))))) best = 8;
    }
    if (best == null) continue;
    if (recentRank.has(c.name)) best -= 0.4 - recentRank.get(c.name) * 0.05;
    scored.push([best, c]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, c]) => c);
}

/** Commands grouped for the menu, keeping the given order inside each group, with "Recent" first. */
export function groupCommands(list = [], recent = [], query = '') {
  if (query) return [{ group: 'Matches', items: list }];
  const out = [];
  const seen = new Set();
  const used = list.filter((c) => recent.includes(c.name)).slice(0, 4);
  if (used.length) { out.push({ group: 'Recent', items: used }); used.forEach((c) => seen.add(c.name)); }
  const groups = new Map();
  for (const c of list) if (!seen.has(c.name)) (groups.get(c.group || 'Other') || groups.set(c.group || 'Other', []).get(c.group || 'Other')).push(c);
  for (const [group, items] of groups) out.push({ group, items });
  return out;
}

/** What is still to type, from the command's usage: "/task title [@person] …" after "/task Fix" → "[@person] …". */
export function argHint(command, rest = '') {
  if (!command?.usage) return '';
  const parts = command.usage.replace(/^\/\S+\s*/, '').match(/\[[^\]]*\]|"[^"]*"|\S+/g) || [];
  if (!rest.trim()) return parts.join(' ');
  const typed = rest.trim().split(/\s+/).length;
  return parts.slice(Math.min(typed, parts.length)).filter((p) => p.startsWith('[')).join(' ');
}

/** A poll's totals for drawing it: counts, shares, the leader and what I picked. */
export function pollView(poll, meId) {
  const options = poll?.options || [];
  const voters = new Set(options.flatMap((o) => o.votes || []));
  const total = options.reduce((n, o) => n + (o.votes || []).length, 0);
  const top = Math.max(0, ...options.map((o) => (o.votes || []).length));
  return {
    voters: voters.size, total, closed: !!poll?.closed, multi: !!poll?.multi,
    options: options.map((o, i) => {
      const count = (o.votes || []).length;
      return { index: i, label: o.label, count, votes: o.votes || [], share: total ? Math.round((count / total) * 100) : 0, mine: (o.votes || []).includes(meId), leading: count > 0 && count === top };
    }),
  };
}

/** Where a card's link points: { kind: 'task'|'page'|'event'|'chat', id }. */
export function cardLink(link) {
  const m = /^(task|page|event|chat):(\d+)$/.exec(String(link || ''));
  return m ? { kind: m[1], id: Number(m[2]) } : null;
}

/** Open http(s) links only. */
export const safeUrl = (url) => (/^https:\/\/[^\s]+$/i.test(String(url || '')) ? url : null);
