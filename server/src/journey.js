import { db, getSetting, localDay, teamTimeZone, tx, zonedTime } from './db.js';

export const XP_BY_PRIORITY = { low: 10, medium: 20, high: 35, urgent: 50 };
export const RARITY_XP = { common: 25, uncommon: 50, rare: 100, epic: 150, legendary: 250 };
export const RANKS = [[1, 'Seedling'], [5, 'Explorer'], [10, 'Achiever'], [15, 'Specialist'], [20, 'Strategist'], [30, 'Architect'], [40, 'Vanguard'], [50, 'Luminary'], [75, 'Titan'], [100, 'Legend']];
export const ACHIEVEMENTS = [
  ['first', 'First Step', 'Complete your first task', 'common'],
  ['ten', 'Getting Going', 'Complete 10 tasks', 'common'],
  ['fifty', 'Reliable', 'Complete 50 tasks', 'uncommon'],
  ['hundred', 'Centurion', 'Complete 100 tasks', 'rare'],
  ['goal', 'On Target', 'Finish 3 tasks in one day', 'common'],
  ['streak3', 'On a Roll', 'Maintain a 3-workday streak', 'common'],
  ['streak5', 'Full Week', 'Maintain a 5-workday streak', 'uncommon'],
  ['streak20', 'Unstoppable', 'Maintain a 20-workday streak', 'epic'],
  ['team', 'Team Player', 'Assign a task to a teammate', 'common'],
  ['focus', 'Deep Work', 'Finish a focus session', 'common'],
  ['plan', 'Planner', 'Finish a daily plan', 'common'],
  ['quickdraw', 'Quickdraw', 'Finish within 10% of the allocated time', 'uncommon'],
  ['ahead', 'Ahead of Time', 'Finish 10 tasks before their deadlines', 'uncommon'],
  ['precision', 'Precision', 'Finish 20 consecutive tasks on time', 'rare'],
  ['clutch', 'Clutch', 'Finish a critical-risk task before its deadline', 'rare'],
  ['deadline_master', 'Deadline Master', 'Finish 50 tasks on time', 'epic'],
  ['momentum', 'Momentum', 'Complete 250 tasks', 'epic'],
  ['legacy', 'Legacy', 'Complete 1,000 tasks', 'legendary'],
  ['streak30', 'Inferno', 'Maintain a 30-workday streak', 'epic'],
  ['in_zone', 'In the Zone', 'Finish 10 focus sessions', 'uncommon'],
  ['flow_state', 'Flow State', 'Log 25 hours in verified focus sessions', 'rare'],
  ['helping_hand', 'Helping Hand', 'Complete 10 delegated tasks', 'uncommon'],
  ['missing_piece', 'Missing Piece', 'Finish a task that unblocks another', 'uncommon'],
  ['phoenix', 'Phoenix', 'Complete a task that was overdue', 'rare', true],
].map(([id, title, description, rarity, secret = false]) => ({ id, title, description, rarity, secret }));

export const xpForLevel = (level) => 25 * level * (level - 1);
export function levelForXp(xp) {
  const level = Math.max(1, Math.floor((1 + Math.sqrt(1 + 4 * Math.max(0, xp) / 25)) / 2));
  const floor = xpForLevel(level), ceiling = xpForLevel(level + 1);
  return { level, rank: [...RANKS].reverse().find(([n]) => level >= n)?.[1] || 'Seedling', threshold: floor, next_threshold: ceiling, to_next: Math.max(0, ceiling - xp), progress_pct: Math.round(((xp - floor) / (ceiling - floor)) * 1000) / 10 };
}

const dayReaders = new Map();
const localDate = (iso, tz = teamTimeZone()) => {
  if (!dayReaders.has(tz)) dayReaders.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  const parts = dayReaders.get(tz).formatToParts(new Date(iso));
  const field = (name) => parts.find((p) => p.type === name).value;
  return `${field('year')}-${field('month')}-${field('day')}`;
};
const award = (userId, key, kind, amount, sourceId = null, detail = {}) => db.prepare('INSERT OR IGNORE INTO xp_events (user_id, award_key, kind, source_id, amount, detail) VALUES (?, ?, ?, ?, ?, ?)').run(userId, key, kind, sourceId, amount, JSON.stringify(detail)).changes > 0;
function unlock(userId, id) {
  const achievement = ACHIEVEMENTS.find((item) => item.id === id);
  if (!achievement || !db.prepare('INSERT OR IGNORE INTO achievement_unlocks (user_id, achievement_id) VALUES (?, ?)').run(userId, id).changes) return false;
  award(userId, `achievement:${id}`, 'achievement', RARITY_XP[achievement.rarity], null, { achievement_id: id });
  return true;
}

function workdayStreak(userId, completions) {
  let days;
  try { days = JSON.parse(getSetting('work_days', '[1,2,3,4,5]')); } catch { days = [1, 2, 3, 4, 5]; }
  let holidays;
  try { holidays = JSON.parse(getSetting('holidays', '[]')); } catch { holidays = []; }
  const off = new Set(holidays.map((h) => h.date));
  const leave = db.prepare('SELECT starts_on, ends_on FROM calendar_leave WHERE user_id = ?').all(userId);
  const worked = new Set(completions.map((e) => localDate(e.created_at)));
  let day = localDay(), streak = 0, started = null, skippedCurrent = false;
  for (let i = 0; i < 400; i++) {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const away = !days.includes(dow) || off.has(day) || leave.some((l) => l.starts_on <= day && l.ends_on >= day);
    if (!away) {
      if (!worked.has(day)) {
        if (streak || skippedCurrent) break;
        skippedCurrent = true;
      }
      else { streak++; started = day; }
    }
    const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); day = d.toISOString().slice(0, 10);
  }
  return { streak, started };
}

function completionMilestones(userId) {
  const completions = db.prepare("SELECT detail, created_at FROM xp_events WHERE user_id = ? AND kind = 'task_complete' ORDER BY id").all(userId).map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
  const total = completions.length;
  for (const [id, n] of [['first', 1], ['ten', 10], ['fifty', 50], ['hundred', 100], ['momentum', 250], ['legacy', 1000]]) if (total >= n) unlock(userId, id);
  const onTime = completions.filter((e) => e.detail.on_time).length;
  if (onTime >= 10) unlock(userId, 'ahead');
  if (onTime >= 50) unlock(userId, 'deadline_master');
  if (total >= 20 && completions.slice(-20).every((e) => e.detail.on_time)) unlock(userId, 'precision');
  if (completions.filter((e) => e.detail.delegated).length >= 10) unlock(userId, 'helping_hand');
  const todayCount = completions.filter((e) => localDate(e.created_at) === localDay()).length;
  if (todayCount >= 3) unlock(userId, 'goal');
  const { streak, started } = workdayStreak(userId, completions);
  for (const [id, n] of [['streak3', 3], ['streak5', 5], ['streak20', 20], ['streak30', 30]]) if (streak >= n) unlock(userId, id);
  if (streak >= 5 && started) award(userId, `streak:${started}:${Math.floor(streak / 5)}`, 'streak', 50);
}

/** Called inside the task update transaction; first completion is the only rewarded one. */
export function awardTaskCompletion(task, userId, preRisk = 0) {
  const eligible = db.prepare("SELECT 1 FROM task_assignees WHERE task_id = ? AND user_id = ? AND state = 'accepted'").get(task.id, userId);
  const hasAssignees = db.prepare('SELECT 1 FROM task_assignees WHERE task_id = ? LIMIT 1').get(task.id);
  if (!eligible && (hasAssignees || task.creator_id !== userId)) return;
  const deadline = task.due_date ? zonedTime(task.due_date, task.due_time || '18:00') : null;
  const onTime = deadline != null && Date.now() <= deadline;
  const delegated = task.creator_id !== userId;
  if (!award(userId, `task:${task.id}:complete`, 'task_complete', XP_BY_PRIORITY[task.priority] || 20, task.id, { priority: task.priority, on_time: onTime, delegated })) return;
  if (onTime) award(userId, `task:${task.id}:on_time`, 'on_time', 10, task.id);
  if (task.start_date && deadline) {
    const start = zonedTime(task.start_date, task.start_time || '09:00');
    if (deadline > start && Date.now() >= start && Date.now() - start <= (deadline - start) * 0.1) unlock(userId, 'quickdraw');
  }
  if (preRisk >= 80 && onTime) unlock(userId, 'clutch');
  if (deadline && !onTime) unlock(userId, 'phoenix');
  if (db.prepare('SELECT 1 FROM task_dependencies WHERE blocked_by_id = ?').get(task.id)) { award(userId, `task:${task.id}:unblock`, 'unblock', 15, task.id); unlock(userId, 'missing_piece'); }
  completionMilestones(userId);
}

export function awardTeamPlayer(userId, addedIds) { if (addedIds.some((id) => id !== userId)) unlock(userId, 'team'); }
export function awardDailyPlan(taskId) {
  for (const { user_id: userId, day } of db.prepare('SELECT DISTINCT user_id, day FROM my_day WHERE task_id = ? AND day = ?').all(taskId, localDay())) {
    const counts = db.prepare("SELECT COUNT(*) total, SUM(t.status = 'done') done FROM my_day m JOIN tasks t ON t.id = m.task_id WHERE m.user_id = ? AND m.day = ?").get(userId, day);
    if (counts.total >= 2 && counts.done === counts.total && award(userId, `plan:${day}`, 'daily_plan', 20, null, { day })) unlock(userId, 'plan');
  }
}
export function awardFocusSession(userId, entryId) {
  const entry = db.prepare('SELECT * FROM time_entries WHERE id = ? AND user_id = ? AND ended_at IS NOT NULL').get(entryId, userId);
  if (!entry || Date.parse(entry.ended_at) - Date.parse(entry.started_at) < 25 * 60_000) return false;
  if (!award(userId, `focus:${entry.id}`, 'focus_session', 10, entry.id, { minutes: Math.floor((Date.parse(entry.ended_at) - Date.parse(entry.started_at)) / 60_000) })) return true;
  unlock(userId, 'focus');
  const sessions = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(json_extract(detail, '$.minutes')), 0) minutes FROM xp_events WHERE user_id = ? AND kind = 'focus_session'").get(userId);
  if (sessions.n >= 10) unlock(userId, 'in_zone');
  if (sessions.minutes >= 1500) unlock(userId, 'flow_state');
  return true;
}

const QUEST_XP = 40;
const WEEKLY_QUESTS = [
  { id: 'steady_steps', title: 'Steady Steps', description: 'Finish a task on 2 different days this week.', target: 2, icon: '🌱', route: 'myday' },
  { id: 'focus_pair', title: 'Find Your Flow', description: 'Finish 2 verified Focus sessions this week.', target: 2, icon: '🎧', route: 'myday' },
  { id: 'clear_plan', title: 'Clear the Runway', description: 'Finish a My Day plan with at least 2 tasks.', target: 1, icon: '🛫', route: 'myday' },
];

export function journeyWeek(at = Date.now(), tz = teamTimeZone()) {
  const day = localDate(at, tz);
  const monday = new Date(`${day}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const weekOf = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() + 7);
  const nextWeek = monday.toISOString().slice(0, 10);
  return {
    week_of: weekOf,
    starts_at: new Date(zonedTime(weekOf, '00:00', tz)).toISOString(),
    resets_at: new Date(zonedTime(nextWeek, '00:00', tz)).toISOString(),
    timezone: tz,
  };
}

export function weeklyJourney(userId, at = Date.now()) {
  const week = journeyWeek(at);
  const xpEvents = db.prepare(`SELECT kind, created_at FROM xp_events WHERE user_id = ? AND created_at >= ?
    AND created_at < ? AND kind IN ('task_complete', 'focus_session', 'daily_plan')`).all(userId, week.starts_at, week.resets_at);
  const counts = {
    steady_steps: new Set(xpEvents.filter(e => e.kind === 'task_complete').map(e => localDate(e.created_at, week.timezone))).size,
    focus_pair: xpEvents.filter(e => e.kind === 'focus_session').length,
    clear_plan: xpEvents.filter(e => e.kind === 'daily_plan').length,
  };
  const selected = db.prepare('SELECT quest_id FROM journey_weekly_picks WHERE user_id = ? AND week_of = ?').get(userId, week.week_of)?.quest_id || null;
  const claimed = db.prepare("SELECT json_extract(detail, '$.quest_id') quest_id FROM xp_events WHERE user_id = ? AND award_key = ?").get(userId, `weekly:${week.week_of}`)?.quest_id || null;
  return { ...week, bonus_xp: QUEST_XP, selected_id: claimed || selected, claimed_id: claimed,
    quests: WEEKLY_QUESTS.map(q => ({ ...q, progress: Math.min(counts[q.id], q.target) })) };
}

export function selectWeeklyQuest(userId, weekOf, questId) {
  const week = weeklyJourney(userId);
  if (week.week_of !== weekOf) return { code: 409, error: 'A new Journey week has started. Refresh and choose a quest.' };
  if (!week.quests.some(q => q.id === questId)) return { code: 400, error: 'Choose a quest from this week’s list.' };
  if (week.claimed_id) return { code: 409, error: 'You already claimed this week’s bonus.' };
  db.prepare(`INSERT INTO journey_weekly_picks(user_id, week_of, quest_id) VALUES (?, ?, ?)
    ON CONFLICT(user_id, week_of) DO UPDATE SET quest_id = excluded.quest_id`).run(userId, weekOf, questId);
  return {};
}

export function claimWeeklyQuest(userId, weekOf, questId) {
  return tx(() => {
    const week = weeklyJourney(userId);
    if (week.week_of !== weekOf) return { code: 409, error: 'A new Journey week has started.' };
    if (week.claimed_id === questId && week.claimed_id) return { awarded: false };
    if (week.claimed_id) return { code: 409, error: 'You already claimed this week’s bonus.' };
    if (!questId || questId !== week.selected_id) return { code: 409, error: 'Choose this quest before claiming it.' };
    const quest = week.quests.find(q => q.id === questId);
    if (!quest || quest.progress < quest.target) return { code: 409, error: 'Finish the quest before claiming its XP.' };
    return { awarded: award(userId, `weekly:${weekOf}`, 'weekly_quest', QUEST_XP, null, { week_of: weekOf, quest_id: questId }) };
  });
}

export function journeyFor(userId) {
  const xp = db.prepare('SELECT COALESCE(SUM(amount), 0) xp FROM xp_events WHERE user_id = ?').get(userId).xp;
  const completions = db.prepare("SELECT detail, created_at FROM xp_events WHERE user_id = ? AND kind = 'task_complete' ORDER BY id").all(userId).map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
  const unlocked = Object.fromEntries(db.prepare('SELECT achievement_id, unlocked_at FROM achievement_unlocks WHERE user_id = ?').all(userId).map((e) => [e.achievement_id, e.unlocked_at]));
  const onTime = completions.filter((e) => e.detail.on_time).length;
  const streak = workdayStreak(userId, completions).streak;
  const progressCounters = {
    first: [completions.length, 1], ten: [completions.length, 10], fifty: [completions.length, 50],
    hundred: [completions.length, 100], momentum: [completions.length, 250], legacy: [completions.length, 1000],
    ahead: [onTime, 10], deadline_master: [onTime, 50],
    streak3: [streak, 3], streak5: [streak, 5], streak20: [streak, 20], streak30: [streak, 30],
  };
  const earned = ACHIEVEMENTS.filter(a => !a.secret || unlocked[a.id]).map(a => {
    const counter = progressCounters[a.id];
    const unlocked_at = unlocked[a.id] || null;
    return { ...a, xp: RARITY_XP[a.rarity], unlocked_at, ...(counter ? {
      progress: { value: unlocked_at ? counter[1] : Math.min(...counter), target: counter[1] },
    } : {}) };
  });
  return { xp, ...levelForXp(xp), weekly: weeklyJourney(userId), tasks_done: completions.length, on_time: onTime, on_time_rate: completions.length ? Math.round(onTime / completions.length * 100) : 0, streak, achievements: earned, recent: db.prepare('SELECT kind, amount, created_at, detail FROM xp_events WHERE user_id = ? ORDER BY id DESC LIMIT 12').all(userId).map((e) => ({ ...e, detail: JSON.parse(e.detail) })) };
}
