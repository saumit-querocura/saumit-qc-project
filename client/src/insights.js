// Team insights worked out from tasks: on-time rate, time to finish, flow, stuck work, people and projects.
export const DAY = 86400e3;
export const day = (s) => (s ? new Date(String(s).length === 10 ? `${s}T23:59:59` : s).getTime() : null);
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const days = (n) => (n == null ? '–' : n < 1 ? '< 1 day' : `${Math.round(n * 10) / 10} days`);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function computeInsights(taskList, now = Date.now()) {
  const tasks = taskList.filter((t) => !t.parent_id);
  const done = tasks.filter((t) => t.status === 'done' && t.completed_at);
  const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'declined');
  const inWindow = (t, from, to) => { const c = day(t.completed_at); return c != null && c > from && c <= to; };
  const last30 = done.filter((t) => inWindow(t, now - 30 * DAY, now));
  const prev30 = done.filter((t) => inWindow(t, now - 60 * DAY, now - 30 * DAY));
  const created30 = tasks.filter((t) => day(t.created_at) > now - 30 * DAY).length;
  const onTime = (list) => { const due = list.filter((t) => t.due_date); return { rate: pct(due.filter((t) => day(t.completed_at) <= day(t.due_date)).length, due.length), n: due.length }; };
  const cycle = (list) => median(list.map((t) => (day(t.completed_at) - day(t.created_at)) / DAY).filter((x) => x >= 0));
  const overdue = open.filter((t) => t.due_date && day(t.due_date) < now);
  const dueWeek = open.filter((t) => t.due_date && day(t.due_date) >= now && day(t.due_date) < now + 7 * DAY);
  const stuck = open.filter((t) => ['in_progress', 'review'].includes(t.status) && day(t.updated_at || t.created_at) < now - 7 * DAY)
    .sort((a, b) => day(a.updated_at || a.created_at) - day(b.updated_at || b.created_at));
  // Completed per week, last 8 weeks (oldest first)
  const weeks = Array.from({ length: 8 }, (_, i) => { const to = now - (7 - i) * 7 * DAY, from = to - 7 * DAY; return { label: new Date(to).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), done: done.filter((t) => inWindow(t, from, to)).length, created: tasks.filter((t) => { const c = day(t.created_at); return c > from && c <= to; }).length }; });
  const byWeekday = Array(7).fill(0); last30.forEach((t) => byWeekday[new Date(day(t.completed_at)).getDay()]++);
  const bestDay = byWeekday.some(Boolean) ? WEEKDAYS[byWeekday.indexOf(Math.max(...byWeekday))] : null;
  // People
  const people = {};
  const person = (id) => (people[id] ||= { id, open: 0, overdue: 0, done30: 0, onTimeDue: 0, onTimeHit: 0 });
  open.forEach((t) => t.assignee_ids?.forEach((id) => { person(id).open++; if (overdue.includes(t)) person(id).overdue++; }));
  last30.forEach((t) => t.assignee_ids?.forEach((id) => { const p = person(id); p.done30++; if (t.due_date) { p.onTimeDue++; if (day(t.completed_at) <= day(t.due_date)) p.onTimeHit++; } }));
  const team = Object.values(people).sort((a, b) => b.open - a.open);
  const avgOpen = team.length ? team.reduce((a, p) => a + p.open, 0) / team.length : 0;
  // Projects
  const projects = {};
  tasks.forEach((t) => { if (!t.project_id) return; const p = (projects[t.project_id] ||= { id: t.project_id, total: 0, done: 0, overdue: 0, open: 0 }); p.total++; if (t.status === 'done') p.done++; else { p.open++; if (overdue.includes(t)) p.overdue++; } });
  const priorities = { urgent: 0, high: 0, medium: 0, low: 0 };
  open.forEach((t) => { priorities[t.priority in priorities ? t.priority : (t.priority === 'normal' ? 'medium' : 'medium')]++; });
  return {
    done30: last30.length, donePrev: prev30.length, created30,
    onTime: onTime(last30), onTimePrev: onTime(prev30),
    cycle: cycle(last30), cyclePrev: cycle(prev30),
    overdue, dueWeek, stuck, weeks, bestDay, team, avgOpen, projects: Object.values(projects), priorities, openCount: open.length,
  };
}

/** Plain sentences about what changed or needs attention, most important first. */
export function highlights(x, users) {
  const out = [];
  const name = (id) => users[id]?.name?.split(' ')[0] || 'Someone';
  if (x.onTime.rate != null && x.onTimePrev.rate != null && Math.abs(x.onTime.rate - x.onTimePrev.rate) >= 5) {
    out.push([x.onTime.rate > x.onTimePrev.rate ? 'good' : 'warn', `On-time delivery ${x.onTime.rate > x.onTimePrev.rate ? 'improved' : 'slipped'} from ${x.onTimePrev.rate}% to ${x.onTime.rate}% compared with the 30 days before.`]);
  }
  const heavy = x.team.find((p) => x.avgOpen >= 2 && p.open >= x.avgOpen * 1.8);
  if (heavy) out.push(['warn', `${name(heavy.id)} has ${heavy.open} open tasks, about ${Math.round(heavy.open / x.avgOpen * 10) / 10}× the team average. Consider moving some work.`]);
  if (x.stuck.length) out.push(['warn', `${x.stuck.length} task${x.stuck.length === 1 ? ' has' : 's have'} been in progress or review for over a week without changes.`]);
  if (x.created30 > x.done30 * 1.3 && x.created30 - x.done30 >= 5) out.push(['warn', `Work is piling up: ${x.created30} tasks were added in 30 days and ${x.done30} finished.`]);
  else if (x.done30 > x.created30 && x.done30 >= 3) out.push(['good', `The backlog is shrinking: ${x.done30} tasks finished and ${x.created30} added in 30 days.`]);
  if (x.cycle != null && x.cyclePrev != null && x.cyclePrev > 0 && Math.abs(x.cycle - x.cyclePrev) / x.cyclePrev >= .2) {
    out.push([x.cycle < x.cyclePrev ? 'good' : 'warn', `Tasks now take ${days(x.cycle)} from creation to done, ${x.cycle < x.cyclePrev ? 'faster' : 'slower'} than ${days(x.cyclePrev)} before.`]);
  }
  if (x.bestDay && x.done30 >= 5) out.push(['info', `${x.bestDay} is when your team finishes the most work.`]);
  if (!out.length) out.push(['info', x.done30 ? `Steady month: ${x.done30} tasks finished, nothing unusual stands out.` : 'Finish a few tasks and Agram will show what stands out here.']);
  return out.slice(0, 4);
}

