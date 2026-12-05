import { db, getSetting, localDay, teamTimeZone, zonedTime } from './db.js';
import { journeyEnabled } from './plans.js';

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

const localDate = (iso) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: teamTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const field = (name) => parts.find((p) => p.type === name).value;
  return `${field('year')}-${field('month')}-${field('day')}`;
};
const award = (userId, key, kind, amount, sourceId = null, detail = {}) => journeyEnabled() && db.prepare('INSERT OR IGNORE INTO xp_events (user_id, award_key, kind, source_id, amount, detail) VALUES (?, ?, ?, ?, ?, ?)').run(userId, key, kind, sourceId, amount, JSON.stringify(detail)).changes > 0;
function unlock(userId, id) {
  if (!journeyEnabled()) return false;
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

// These markers represent ineligibility, never an award or a completed milestone.
export function recordPausedCompletion(taskId) {
  if (journeyEnabled()) return false;
  db.prepare('INSERT OR IGNORE INTO journey_paused_tasks (task_id) VALUES (?)').run(taskId);
  return true;
}

export function recordPausedFocus(entryId) {
  if (!journeyEnabled()) db.prepare('INSERT OR IGNORE INTO journey_paused_focus (entry_id) VALUES (?)').run(entryId);
}

/** Called inside the task update transaction; a completion in a paused tier stays non-rewardable. */
export function awardTaskCompletion(task, userId, preRisk = 0) {
  if (recordPausedCompletion(task.id) || db.prepare('SELECT 1 FROM journey_paused_tasks WHERE task_id = ?').get(task.id)) return;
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
  if (!journeyEnabled()) return;
  for (const { user_id: userId, day } of db.prepare('SELECT DISTINCT user_id, day FROM my_day WHERE task_id = ? AND day = ?').all(taskId, localDay())) {
    const counts = db.prepare("SELECT COUNT(*) total, SUM(t.status = 'done') done FROM my_day m JOIN tasks t ON t.id = m.task_id WHERE m.user_id = ? AND m.day = ? AND NOT EXISTS (SELECT 1 FROM journey_paused_tasks p WHERE p.task_id = m.task_id)").get(userId, day);
    if (counts.total >= 2 && counts.done === counts.total && award(userId, `plan:${day}`, 'daily_plan', 20, null, { day })) unlock(userId, 'plan');
  }
}
export function awardFocusSession(userId, entryId) {
  if (!journeyEnabled() || db.prepare('SELECT 1 FROM journey_paused_focus WHERE entry_id = ?').get(entryId)) return false;
  const entry = db.prepare('SELECT * FROM time_entries WHERE id = ? AND user_id = ? AND ended_at IS NOT NULL').get(entryId, userId);
  if (!entry || Date.parse(entry.ended_at) - Date.parse(entry.started_at) < 25 * 60_000) return false;
  if (!award(userId, `focus:${entry.id}`, 'focus_session', 10, entry.id, { minutes: Math.floor((Date.parse(entry.ended_at) - Date.parse(entry.started_at)) / 60_000) })) return true;
  unlock(userId, 'focus');
  const sessions = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(json_extract(detail, '$.minutes')), 0) minutes FROM xp_events WHERE user_id = ? AND kind = 'focus_session'").get(userId);
  if (sessions.n >= 10) unlock(userId, 'in_zone');
  if (sessions.minutes >= 1500) unlock(userId, 'flow_state');
  return true;
}

export function journeyFor(userId) {
  if (!journeyEnabled()) return { enabled: false };
  const xp = db.prepare('SELECT COALESCE(SUM(amount), 0) xp FROM xp_events WHERE user_id = ?').get(userId).xp;
  const completions = db.prepare("SELECT detail, created_at FROM xp_events WHERE user_id = ? AND kind = 'task_complete' ORDER BY id").all(userId).map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
  const unlocked = Object.fromEntries(db.prepare('SELECT achievement_id, unlocked_at FROM achievement_unlocks WHERE user_id = ?').all(userId).map((e) => [e.achievement_id, e.unlocked_at]));
  const earned = ACHIEVEMENTS.filter((a) => !a.secret || unlocked[a.id]).map((a) => ({ ...a, unlocked_at: unlocked[a.id] || null }));
  const onTime = completions.filter((e) => e.detail.on_time).length;
  return { enabled: true, xp, ...levelForXp(xp), tasks_done: completions.length, on_time: onTime, on_time_rate: completions.length ? Math.round(onTime / completions.length * 100) : 0, streak: workdayStreak(userId, completions).streak, achievements: earned, recent: db.prepare('SELECT kind, amount, created_at, detail FROM xp_events WHERE user_id = ? ORDER BY id DESC LIMIT 12').all(userId).map((e) => ({ ...e, detail: JSON.parse(e.detail) })) };
}
