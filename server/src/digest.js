// Summaries & digests: everything here is computed on this server from the
// team's own data with rules and templates. Nothing is sent to outside services.
import { descriptionPoints, tidyDescription } from './describe.js';
import { db, getSetting, setSetting, forEachTeam, teamTimeZone, tzOffsetMinutes, currentTeamId, teamsDue, setTeamNext } from './db.js';
import { hydrate, notify, riskOf } from './services.js';
import { visibleSql, canSeeTask } from './task-access.js';

const STATUS_LABEL = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', review: 'In review', done: 'Done' };
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const DAY = 864e5;
const STALE_DAYS = 5;

// ---- date helpers (in the current team's time zone) --------------------------
// "Wall clock" = the team's local time expressed with UTC fields, so getUTC* reads local values.
const wall = (d) => new Date(d.getTime() + tzOffsetMinutes(d) * 60000);
const fromWall = (w) => { const guess = new Date(w.getTime() - tzOffsetMinutes(w) * 60000); return new Date(w.getTime() - tzOffsetMinutes(guess) * 60000); };
const startOfDay = (d) => { const w = wall(d); return fromWall(new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()))); };
const addDays = (d, n) => { const w = wall(d); return fromWall(new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + n))); };
const ymd = (d) => wall(d).toISOString().slice(0, 10);
const weekday = (d) => wall(d).getUTCDay();
const localHour = (d) => wall(d).getUTCHours();
const isWeekend = (d) => weekday(d) === 0 || weekday(d) === 6;
/** The previous working day window: on Monday that is Fri 00:00 → Mon 00:00. */
function prevLabel(start, today) {
  return daysBetween(start, today) === 1 ? 'Yesterday' : `Since ${start.toLocaleDateString('en-GB', { weekday: 'long', timeZone: teamTimeZone() })}`;
}
function previousWorkWindow(today) {
  let start = addDays(today, -1);
  while (isWeekend(start)) start = addDays(start, -1);
  return { start, end: today };
}

export function periodRange(period, now = new Date()) {
  const today = startOfDay(now);
  switch (period) {
    case 'yesterday': { const w = previousWorkWindow(today); return { ...w, label: prevLabel(w.start, today) }; }
    case 'week': { const monday = addDays(today, -((weekday(today) + 6) % 7)); return { start: monday, end: addDays(today, 1), label: 'This week' }; }
    case '7d': return { start: addDays(today, -6), end: addDays(today, 1), label: 'Last 7 days' };
    case 'today':
    default: return { start: today, end: addDays(today, 1), label: 'Today' };
  }
}

const users = () => Object.fromEntries(db.prepare('SELECT id, name, active FROM users').all().map((u) => [u.id, u]));
const first = (name = '') => name.split(' ')[0];
const plural = (n, word, pl = word + 's') => `${n} ${n === 1 ? word : pl}`;
const joinNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const fmtMinutes = (m) => { m = Math.round(m); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);

const slim = (t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, due_date: t.due_date, assignee_ids: t.assignee_ids, project_id: t.project_id, is_blocked: t.is_blocked, completed_at: t.completed_at, updated_at: t.updated_at });

/** When did each task enter its current status? Uses the activity log, falling back to created_at. */
function statusSince(taskIds) {
  if (!taskIds.length) return {};
  const rows = db.prepare(`SELECT task_id, MAX(created_at) at FROM activity WHERE type = 'changed' AND json_extract(data, '$.field') = 'status' AND task_id IN (${taskIds.map(() => '?').join(',')}) GROUP BY task_id`).all(...taskIds);
  return Object.fromEntries(rows.map((r) => [r.task_id, r.at]));
}


// ---- team digest ---------------------------------------------------------------
/** The team's digest as `viewerId` sees it: tasks they can't see (others' private tasks) aren't counted or named. */
export function teamDigest(period = 'today', now = new Date(), viewerId = null) {
  const vis = viewerId == null ? '1' : visibleSql('t', viewerId);
  const { start, end, label } = periodRange(period, now);
  const s = start.toISOString(), e = end.toISOString();
  const today = startOfDay(now);
  const todayStr = ymd(today), soonStr = ymd(addDays(today, 2));
  const U = users();

  const all = hydrate(db.prepare(`SELECT * FROM tasks t WHERE ${vis}`).all());
  const seenIds = new Set(all.map((t) => t.id));
  const top = all.filter((t) => !t.parent_id);
  const completed = all.filter((t) => t.completed_at && t.completed_at >= s && t.completed_at < e);
  const created = top.filter((t) => t.created_at >= s && t.created_at < e);
  const open = top.filter((t) => t.status !== 'done');
  const overdue = open.filter((t) => riskOf(t, todayStr, soonStr) === 'overdue');
  const atRisk = open.filter((t) => riskOf(t, todayStr, soonStr) === 'at_risk');
  const blocked = open.filter((t) => t.is_blocked);
  const unassigned = open.filter((t) => !t.assignee_ids.length && t.status !== 'backlog');
  const stale = open.filter((t) => (t.status === 'in_progress' || t.status === 'review') && daysBetween(new Date(t.updated_at), now) >= STALE_DAYS);
  const toReview = db.prepare(`SELECT DISTINCT task_id FROM activity WHERE type = 'changed' AND json_extract(data, '$.field') = 'status' AND json_extract(data, '$.to') = 'review' AND created_at >= ? AND created_at < ?`).all(s, e).map((r) => r.task_id).filter((id) => seenIds.has(id));
  const comments = db.prepare(`SELECT COUNT(*) c FROM comments c JOIN tasks t ON t.id = c.task_id WHERE c.created_at >= ? AND c.created_at < ? AND ${vis}`).get(s, e).c;
  const minutesByUser = Object.fromEntries(db.prepare(`SELECT user_id, SUM((julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 1440) m FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.started_at >= ? AND e.started_at < ? AND ${vis} GROUP BY e.user_id`).all(now.toISOString(), s, e).map((r) => [r.user_id, r.m]));

  // per-person rollup
  const people = Object.values(U).filter((u) => u.active).map((u) => {
    const mine = (list) => list.filter((t) => t.assignee_ids.includes(u.id));
    return {
      user_id: u.id,
      completed: mine(completed).map(slim),
      in_progress: mine(open.filter((t) => t.status === 'in_progress')).map(slim),
      overdue: mine(overdue).map(slim),
      blocked: mine(blocked).map(slim),
      open: mine(open).length,
      minutes: Math.round(minutesByUser[u.id] || 0),
    };
  }).sort((a, b) => b.completed.length - a.completed.length || b.minutes - a.minutes);

  // narrative: short sentences built from templates
  const lines = [];
  const doers = people.filter((p) => p.completed.length);
  if (completed.length) {
    lines.push(`The team completed ${plural(completed.length, 'task')}${doers.length ? `; ${joinNames(doers.slice(0, 3).map((p) => `${first(U[p.user_id].name)} (${p.completed.length})`))}${doers.length > 3 ? ' and others' : ''} closed the most` : ''}.`);
    const big = completed.filter((t) => t.priority === 'urgent' || t.priority === 'high');
    if (big.length) lines.push(`High-priority wins: ${big.slice(0, 3).map((t) => `“${t.title}”`).join(', ')}${big.length > 3 ? ` and ${big.length - 3} more` : ''}.`);
  } else {
    lines.push(`No tasks were completed ${label === 'Today' ? 'yet today' : `in this period (${label.toLowerCase()})`}.`);
  }
  if (created.length) lines.push(`${plural(created.length, 'new task')} came in${toReview.length ? ` and ${plural(toReview.length, 'task')} moved to review` : ''}.`);
  else if (toReview.length) lines.push(`${plural(toReview.length, 'task')} moved to review and ${toReview.length === 1 ? 'is' : 'are'} waiting for sign-off.`);
  if (overdue.length) lines.push(`${plural(overdue.length, 'task is', 'tasks are')} overdue${overdue.length <= 3 ? `: ${overdue.map((t) => `“${t.title}”`).join(', ')}` : ''}.`);
  if (atRisk.length) lines.push(`${plural(atRisk.length, 'task is', 'tasks are')} behind the planned pace (60%+ schedule risk)${atRisk.length <= 3 ? ` (${atRisk.map((t) => `“${t.title}”`).join(', ')})` : ''}.`);
  if (blocked.length) lines.push(`${plural(blocked.length, 'task is', 'tasks are')} waiting on other work.`);
  if (stale.length) lines.push(`${plural(stale.length, 'task has', 'tasks have')} had no movement for ${STALE_DAYS}+ days.`);
  if (unassigned.length) lines.push(`${plural(unassigned.length, 'open task has', 'open tasks have')} nobody assigned.`);
  const busiest = [...people].sort((a, b) => b.open - a.open)[0];
  const avgOpen = people.length ? people.reduce((a, p) => a + p.open, 0) / people.length : 0;
  if (busiest && busiest.open >= 4 && busiest.open >= avgOpen * 1.75) lines.push(`${first(U[busiest.user_id].name)} is carrying the heaviest load (${busiest.open} open, team average ${avgOpen.toFixed(1)}); consider rebalancing.`);
  if (!overdue.length && !atRisk.length && !blocked.length && completed.length) lines.push('Nothing is overdue or at risk, so the team is on track.');

  const headline = overdue.length ? `${label}: ${plural(completed.length, 'task')} done, ${overdue.length} overdue`
    : `${label}: ${plural(completed.length, 'task')} done, ${plural(open.length, 'open task')}`;

  return {
    period, label, start: s, end: e, headline, summary: lines,
    counts: { completed: completed.length, created: created.length, to_review: toReview.length, comments, overdue: overdue.length, at_risk: atRisk.length, blocked: blocked.length, stale: stale.length, unassigned: unassigned.length, open: open.length, minutes: Math.round(Object.values(minutesByUser).reduce((a, b) => a + b, 0)) },
    completed: completed.sort((a, b) => b.completed_at.localeCompare(a.completed_at)).map(slim),
    overdue: overdue.sort((a, b) => a.due_date.localeCompare(b.due_date)).map(slim),
    at_risk: atRisk.sort((a, b) => a.due_date.localeCompare(b.due_date)).map(slim),
    blocked: blocked.map(slim),
    stale: stale.map((t) => ({ ...slim(t), idle_days: daysBetween(new Date(t.updated_at), now) })),
    unassigned: unassigned.map(slim),
    people,
  };
}

// ---- standup notes -----------------------------------------------------------------
/** One person's standup, as `viewerId` sees it (by default, as they see it themselves). */
export function standup(userId, now = new Date(), viewerId = userId) {
  const vis = visibleSql('t', viewerId);
  const today = startOfDay(now);
  const { start, end } = previousWorkWindow(today);
  const s = start.toISOString(), e = end.toISOString();
  const todayStr = ymd(today);
  const U = users();
  const mine = hydrate(db.prepare(`SELECT t.* FROM tasks t JOIN task_assignees a ON a.task_id = t.id WHERE a.user_id = ? AND ${vis}`).all(userId));

  const done = mine.filter((t) => t.completed_at && t.completed_at >= s && t.completed_at < e);
  const doneToday = mine.filter((t) => t.completed_at && t.completed_at >= today.toISOString());
  // other things this person moved forward (status changes / comments) in the window
  const touchedIds = db.prepare(`SELECT DISTINCT task_id FROM activity WHERE user_id = ? AND created_at >= ? AND created_at < ? AND task_id IS NOT NULL AND type IN ('changed','time_logged')`).all(userId, s, e).map((r) => r.task_id);
  const commentedIds = db.prepare('SELECT DISTINCT task_id FROM comments WHERE user_id = ? AND created_at >= ? AND created_at < ?').all(userId, s, e).map((r) => r.task_id);
  const timedIds = db.prepare('SELECT DISTINCT task_id FROM time_entries WHERE user_id = ? AND started_at >= ? AND started_at < ?').all(userId, s, e).map((r) => r.task_id);
  const progressedIds = [...new Set([...touchedIds, ...commentedIds, ...timedIds])].filter((id) => !done.some((d) => d.id === id));
  const progressed = progressedIds.length ? hydrate(db.prepare(`SELECT * FROM tasks t WHERE id IN (${progressedIds.map(() => '?').join(',')}) AND status <> 'done' AND ${vis}`).all(...progressedIds)) : [];
  const minutes = db.prepare(`SELECT COALESCE(SUM((julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 1440), 0) m FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.user_id = ? AND e.started_at >= ? AND e.started_at < ? AND ${vis}`).get(now.toISOString(), userId, s, e).m;

  const open = mine.filter((t) => t.status !== 'done');
  const score = (t) => (t.due_date && t.due_date < todayStr ? 0 : t.due_date === todayStr ? 1 : t.status === 'in_progress' ? 2 : 3) * 10 + PRIORITY_RANK[t.priority];
  const todayPlan = open.filter((t) => !t.is_blocked && t.status !== 'backlog' && (t.status === 'in_progress' || t.status === 'review' || (t.due_date && t.due_date <= todayStr) || t.priority === 'urgent'))
    .sort((a, b) => score(a) - score(b));
  // fill up with the next most important to-dos so there's always a plan
  if (todayPlan.length < 3) {
    open.filter((t) => t.status === 'todo' && !t.is_blocked && !todayPlan.includes(t)).sort((a, b) => score(a) - score(b) || (a.due_date || '9').localeCompare(b.due_date || '9'))
      .slice(0, 3 - todayPlan.length).forEach((t) => todayPlan.push(t));
  }
  const blockers = open.filter((t) => t.is_blocked);
  const waitingReview = open.filter((t) => t.status === 'review');

  const annotate = (t) => {
    const bits = [];
    if (t.due_date && t.due_date < todayStr) bits.push(`overdue since ${t.due_date}`);
    else if (t.due_date === todayStr) bits.push('due today');
    if (t.priority === 'urgent') bits.push('urgent');
    if (t.checklist_total) bits.push(`${t.checklist_done}/${t.checklist_total} checklist`);
    return bits.length ? ` (${bits.join(', ')})` : '';
  };
  const blockerText = (t) => {
    const ids = t.blocked_by.filter((b) => !b.done).map((b) => b.id);
    const rows = ids.length ? db.prepare(`SELECT t.id, t.title, (SELECT GROUP_CONCAT(user_id) FROM task_assignees WHERE task_id = t.id) who FROM tasks t WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) : [];
    return rows.map((r) => (!canSeeTask(r.id, viewerId) ? 'a task you can’t see'
      : `#${r.id} “${r.title}”${r.who ? ` (${r.who.split(',').map((w) => first(U[w]?.name)).join(', ')})` : ''}`)).join(', ');
  };

  const prevTitle = prevLabel(start, today);
  const yesterdayLines = [
    ...done.map((t) => `Completed #${t.id} ${t.title}`),
    ...progressed.slice(0, 6).map((t) => `Worked on #${t.id} ${t.title}: now ${STATUS_LABEL[t.status]}`),
  ];
  if (!yesterdayLines.length) yesterdayLines.push('No tracked activity');
  const todayLines = todayPlan.slice(0, 6).map((t) => `${t.status === 'review' ? 'Follow up on review of' : t.status === 'in_progress' ? 'Continue' : 'Start'} #${t.id} ${t.title}${annotate(t)}`);
  if (!todayLines.length) todayLines.push('No assigned work is planned; pick something from the backlog or ask for a task');
  const blockerLines = blockers.map((t) => `#${t.id} ${t.title} is waiting on ${blockerText(t) || 'another task'}`);

  const text = [
    `Standup: ${U[userId]?.name}, ${today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: teamTimeZone() })}`,
    '',
    `${prevTitle}${minutes >= 1 ? ` (${fmtMinutes(minutes)} tracked)` : ''}:`,
    ...yesterdayLines.map((l) => `• ${l}`),
    '',
    'Today:',
    ...todayLines.map((l) => `• ${l}`),
    '',
    'Blockers:',
    ...(blockerLines.length ? blockerLines.map((l) => `• ${l}`) : ['• None']),
  ].join('\n');

  return {
    user_id: userId, date: ymd(today), previous_label: prevTitle, minutes: Math.round(minutes),
    yesterday: { completed: done.map(slim), progressed: progressed.map(slim) },
    done_today: doneToday.map(slim),
    today: todayPlan.slice(0, 6).map(slim),
    blockers: blockers.map(slim),
    waiting_review: waitingReview.map(slim),
    text,
  };
}

// ---- task catch-up summary ---------------------------------------------------------
export function taskSummary(taskId, now = new Date(), viewerId = null) {
  const [t] = hydrate(db.prepare('SELECT * FROM tasks WHERE id = ?').all(taskId));
  if (!t) return null;
  const U = users();
  const name = (id) => U[id]?.name || 'someone';
  const today = startOfDay(now);
  const todayStr = ymd(today);
  const lines = [];

  // lifecycle
  const age = daysBetween(new Date(t.created_at), now);
  const sinceAt = statusSince([t.id])[t.id] || t.created_at;
  const inStatus = daysBetween(new Date(sinceAt), now);
  lines.push(`${age === 0 ? 'Opened today' : `Opened ${plural(age, 'day')} ago`} by ${name(t.creator_id)}. ${t.status === 'done' ? `Completed ${t.completed_at ? (daysBetween(new Date(t.completed_at), now) === 0 ? 'today' : `${plural(daysBetween(new Date(t.completed_at), now), 'day')} ago`) : ''}` : `${STATUS_LABEL[t.status]} for ${inStatus === 0 ? 'less than a day' : plural(inStatus, 'day')}`}.`);

  // ownership & dates
  if (!t.assignee_ids.length && t.status !== 'done') lines.push('Nobody is assigned yet.');
  else if (t.assignee_ids.length) lines.push(`Assigned to ${joinNames(t.assignee_ids.map(name))}.`);
  if (t.due_date && t.status !== 'done') {
    const d = daysBetween(today, new Date(t.due_date + 'T00:00:00'));
    lines.push(d < 0 ? `Overdue by ${plural(-d, 'day')}.` : d === 0 ? 'Due today.' : `Due in ${plural(d, 'day')} (${t.due_date}).`);
  }

  // progress
  const prog = [];
  if (t.subtask_total) prog.push(`${t.subtask_done}/${t.subtask_total} subtasks`);
  if (t.checklist_total) prog.push(`${t.checklist_done}/${t.checklist_total} checklist items`);
  if (t.estimate_hours && !t.tracked_minutes) prog.push(`estimated at ${t.estimate_hours}h, no time tracked yet`);
  else if (t.estimate_hours) prog.push(`${fmtMinutes(t.tracked_minutes)} of ${t.estimate_hours}h estimate used${t.tracked_minutes / 60 > t.estimate_hours ? ' (over estimate)' : ''}`);
  else if (t.tracked_minutes) prog.push(`${fmtMinutes(t.tracked_minutes)} tracked`);
  if (prog.length) lines.push(`Progress: ${prog.join(', ')}.`);

  // blockers
  if (t.is_blocked) {
    const open = db.prepare(`SELECT t.id, t.title FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id WHERE d.task_id = ? AND t.status <> 'done'`).all(t.id);
    lines.push(`Blocked by ${open.map((b) => (viewerId == null || canSeeTask(b.id, viewerId) ? `#${b.id} “${b.title}”` : 'a task you can’t see')).join(', ')}.`);
  }
  const blocking = db.prepare(`SELECT COUNT(*) c FROM task_dependencies d JOIN tasks x ON x.id = d.task_id WHERE d.blocked_by_id = ? AND x.status <> 'done'`).get(t.id).c;
  if (blocking && t.status !== 'done') lines.push(`${plural(blocking, 'other task is', 'other tasks are')} waiting on this one.`);

  // discussion
  const comments = db.prepare('SELECT * FROM comments WHERE task_id = ? ORDER BY created_at').all(t.id);
  const stripMentions = (b) => b.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
  const excerpt = (b, n = 140) => { const x = stripMentions(b).replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x; };
  const openQuestions = comments.filter((c, i) => /\?\s*($|\n)|\?\s/.test(c.body) && !comments.slice(i + 1).some((r) => r.user_id !== c.user_id))
    .map((c) => ({ id: c.id, user_id: c.user_id, text: excerpt(c.body), created_at: c.created_at }));
  const pendingMentions = [];
  comments.forEach((c, i) => {
    for (const m of c.body.matchAll(/@\[[^\]]+\]\((\d+)\)/g)) {
      const uid = Number(m[1]);
      if (uid !== c.user_id && !comments.slice(i + 1).some((r) => r.user_id === uid)) pendingMentions.push(uid);
    }
  });
  if (comments.length) {
    const people = [...new Set(comments.map((c) => c.user_id))];
    lines.push(`${plural(comments.length, 'comment')} from ${joinNames(people.map((p) => first(name(p))))}.`);
  }
  if (openQuestions.length) lines.push(`${plural(openQuestions.length, 'question looks', 'questions look')} unanswered.`);
  const pend = [...new Set(pendingMentions)];
  if (pend.length) lines.push(`Waiting for a reply from ${joinNames(pend.map((p) => first(name(p))))}.`);

  // recent changes
  const recent = db.prepare(`SELECT * FROM activity WHERE task_id = ? AND type <> 'created' ORDER BY created_at DESC, id DESC LIMIT 4`).all(t.id).map((a) => ({ ...a, data: JSON.parse(a.data) }));
  const last = comments.at(-1);

  // suggested next step (rule based)
  let next = null;
  if (t.status !== 'done') {
    if (t.is_blocked) next = 'Chase the blocking task first.';
    else if (!t.assignee_ids.length) next = 'Assign an owner.';
    else if (openQuestions.length) next = `Answer ${first(name(openQuestions[0].user_id))}'s question.`;
    else if (t.status === 'review') next = 'Review it and mark it done, or send it back with feedback.';
    else if (t.checklist_total && t.checklist_done === t.checklist_total && (!t.subtask_total || t.subtask_done === t.subtask_total)) next = 'All checklist items are done, so it can probably move to review or done.';
    else if (t.due_date && t.due_date < todayStr) next = 'Agree a new due date or escalate it.';
    else if (['todo', 'backlog'].includes(t.status) && t.due_date && daysBetween(today, new Date(t.due_date + 'T00:00:00')) <= 2) next = 'Start it soon: it is due within 2 days.';
    else if (inStatus >= STALE_DAYS && t.status === 'in_progress') next = `No status change for ${inStatus} days: check in with ${first(name(t.assignee_ids[0]))}.`;
  }

  // the description: its points (and which are already on the checklist), plus a tidier version to offer
  const points = descriptionPoints(t.description);
  // A point counts as on the checklist even after it was reworded a little there ("Call the caterer" → "Call the caterer today")
  const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const items = db.prepare('SELECT text FROM checklist_items WHERE task_id = ?').all(t.id).map((c) => norm(c.text));
  const onList = { has: (k) => { const n = norm(k); return !!n && items.some((i) => i === n || (n.length >= 6 && i.includes(n)) || (i.length >= 6 && n.includes(i))); } };
  const description = t.description?.trim() ? {
    points: points.map((p) => ({ ...p, on_checklist: onList.has(p.text.toLowerCase()) })),
    tidy: tidyDescription(t.description),
    gist: (() => {
      // The opening line or sentence, not the list under it
      const first = t.description.split('\n').map((l) => l.trim()).find((l) => l && !/^([-*•·–]|\d{1,3}[.)]|\[[ xX]?\])\s/.test(l)) || points[0]?.text || '';
      const g = first.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').split(/(?<=[.!?])\s/)[0].replace(/:$/, '');
      return g.length > 160 ? `${g.slice(0, 159)}…` : g;
    })(),
  } : null;
  if (points.length) {
    const left = points.filter((p) => !onList.has(p.text.toLowerCase())).length;
    lines.splice(1, 0, `The description lists ${plural(points.length, 'point')}${left === 0 ? ', all on the checklist' : left < points.length ? `; ${left} not on the checklist yet` : ''}.`);
  }

  return {
    task_id: t.id, lines, next, description,
    open_questions: openQuestions,
    pending_replies: pend,
    last_comment: last ? { user_id: last.user_id, text: excerpt(last.body, 220), created_at: last.created_at } : null,
    recent_activity: recent,
    in_status_days: inStatus,
    age_days: age,
  };
}

// ---- morning brief notifications ----------------------------------------------------
/** The day in one line, or null when there's nothing to say. */
export function morningBrief(userId, now = new Date()) {
  const su = standup(userId, now);
  const todayStr = su.date;
  const overdue = su.today.filter((t) => t.due_date && t.due_date < todayStr).length;
  const dueToday = su.today.filter((t) => t.due_date === todayStr).length;
  const parts = [];
  if (su.today.length) parts.push(`${plural(su.today.length, 'item')} on your plan`);
  if (dueToday) parts.push(`${dueToday} due today`);
  if (overdue) parts.push(`${overdue} overdue`);
  if (su.blockers.length) parts.push(`${su.blockers.length} blocked`);
  const pending = db.prepare("SELECT COUNT(*) c FROM task_assignees a JOIN tasks t ON t.id = a.task_id WHERE a.user_id = ? AND a.state = 'pending' AND t.status <> 'done'").get(userId).c;
  if (pending) parts.unshift(`${plural(pending, 'new assignment')} waiting for you to accept`);
  const top = su.today[0];
  if (!parts.length) return null; // an empty day needs no message
  return `Good morning! ${parts.join(', ')}.${top ? ` Start with “${top.title}”.` : ''}`;
}

export function digestSettings() {
  return {
    enabled: getSetting('digest_enabled', '1') === '1',
    hour: Number(getSetting('digest_hour', '9')),
    weekdays_only: getSetting('digest_weekdays', '1') === '1',
  };
}
export function saveDigestSettings({ enabled, hour, weekdays_only }) {
  digestChanged(currentTeamId());
  if (enabled !== undefined) setSetting('digest_enabled', enabled ? '1' : '0');
  if (hour !== undefined && Number.isInteger(Number(hour)) && hour >= 0 && hour <= 23) setSetting('digest_hour', String(hour));
  if (weekdays_only !== undefined) setSetting('digest_weekdays', weekdays_only ? '1' : '0');
  return digestSettings();
}

/**
 * Checks once a minute, but each team only when its brief could be due: every team remembers the next
 * moment worth checking (its brief hour, or the start of its next day), so thousands of teams stay cheap.
 */
export const digestChanged = (teamId) => setTeamNext('digest', teamId, 0);
const msUntilLocal = (now, hour) => {
  const w = wall(now);
  const target = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), hour, 0, 0);
  const diff = target - w.getTime();
  return diff > 0 ? diff : diff + 864e5;
};
export function startDigestScheduler() {
  const tickTeam = (teamId) => {
    const cfg = digestSettings();
    const now = new Date();
    const key = ymd(now);
    if (!getSetting('digest_last_sent') && localHour(now) >= cfg.hour) setSetting('digest_last_sent', key); // brand-new team after the hour
    const sentToday = getSetting('digest_last_sent') === key;
    if (cfg.enabled && !sentToday && localHour(now) >= cfg.hour && !(cfg.weekdays_only && isWeekend(now))) {
      setSetting('digest_last_sent', key);
      const active = db.prepare('SELECT id FROM users WHERE active = 1').all();
      for (const u of active) {
        // Yesterday's brief is out of date by now: the inbox holds only today's
        db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'digest'").run(u.id);
        const message = morningBrief(u.id, now);
        if (message) notify([u.id], { actorId: null, taskId: null, type: 'digest', message });
      }
    }
    // Next time this team needs a look: its brief hour (tomorrow if today's is done or passed)
    setTeamNext('digest', teamId, Date.now() + Math.max(60e3, msUntilLocal(now, cfg.hour)));
  };
  const tick = () => {
    const due = new Set(teamsDue('digest'));
    forEachTeam(null, (id) => due.has(id), tickTeam);
  };
  tick();
  return setInterval(tick, 60 * 1000);
}
