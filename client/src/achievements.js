// Personal stats, achievements and small delights (sound). Everything is computed on the device.
import { toDateStr, todayStr, addDays } from './lib.js';

const localDay = (iso) => toDateStr(new Date(iso));
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;

export function personalStats(tasks, meId) {
  const mine = tasks.filter((t) => t.assignee_ids.includes(meId));
  const doneDays = mine.filter((t) => t.completed_at).map((t) => localDay(t.completed_at));
  const days = new Set(doneDays);
  const today = todayStr();
  // streak of working days with at least one completion (today may still be in progress)
  let streak = 0;
  const d = new Date();
  if (!days.has(today)) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 400; i++) {
    if (isWeekend(d)) { d.setDate(d.getDate() - 1); continue; }
    if (!days.has(toDateStr(d))) break;
    streak++;
    d.setDate(d.getDate() - 1);
  }
  // this week (Mon..today) vs the same days last week
  const now = new Date();
  const monday = addDays(today, -((now.getDay() + 6) % 7));
  const span = Math.round((new Date(today) - new Date(monday)) / 864e5);
  const lastMonday = addDays(monday, -7), lastSameDay = addDays(lastMonday, span);
  const thisWeek = doneDays.filter((x) => x >= monday && x <= today).length;
  const lastWeek = doneDays.filter((x) => x >= lastMonday && x <= lastSameDay).length;
  const perDay = {};
  for (const x of doneDays.filter((x) => x >= monday)) perDay[x] = (perDay[x] || 0) + 1;
  const best = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0];
  const projectCount = {};
  for (const t of mine) if (t.completed_at && localDay(t.completed_at) >= monday && t.project_id) projectCount[t.project_id] = (projectCount[t.project_id] || 0) + 1;
  const topProject = Object.entries(projectCount).sort((a, b) => b[1] - a[1])[0]?.[0];
  const delegated = tasks.some((t) => t.assignments?.some((a) => a.assigned_by === meId && a.user_id !== meId));
  return { total: doneDays.length, streak, thisWeek, lastWeek, bestDay: best ? { day: best[0], n: best[1] } : null, topProject: topProject ? Number(topProject) : null, delegated, doneToday: perDay[today] || 0 };
}

export const ACHIEVEMENTS = [
  { id: 'first', icon: '🌱', title: 'First step', text: 'Complete your first task', test: (s) => s.total >= 1 },
  { id: 'ten', icon: '⭐', title: 'Getting going', text: 'Complete 10 tasks', test: (s) => s.total >= 10 },
  { id: 'fifty', icon: '🏅', title: 'Reliable', text: 'Complete 50 tasks', test: (s) => s.total >= 50 },
  { id: 'hundred', icon: '🏆', title: 'Centurion', text: 'Complete 100 tasks', test: (s) => s.total >= 100 },
  { id: 'goal', icon: '🎯', title: 'On target', text: 'Finish 3 tasks in one day', test: (s) => s.doneToday >= 3 },
  { id: 'streak3', icon: '🔥', title: 'On a roll', text: 'A 3-workday streak', test: (s) => s.streak >= 3 },
  { id: 'streak5', icon: '⚡', title: 'Full week', text: 'A 5-workday streak', test: (s) => s.streak >= 5 },
  { id: 'streak20', icon: '💎', title: 'Unstoppable', text: 'A 20-workday streak', test: (s) => s.streak >= 20 },
  { id: 'team', icon: '🤝', title: 'Team player', text: 'Assign a task to a teammate', test: (s) => s.delegated },
  { id: 'focus', icon: '🧘', title: 'Deep work', text: 'Finish a focus session', test: (_s, flags) => !!flags.focus },
  { id: 'plan', icon: '☀️', title: 'Planner', text: 'Finish everything on your My Day list', test: (_s, flags) => !!flags.dayCleared },
];

const key = (meId) => `qc.achievements.${meId}`;
export function unlockedIds(meId) { try { return JSON.parse(localStorage.getItem(key(meId))) || {}; } catch { return {}; } }
export function flags(meId) { try { return JSON.parse(localStorage.getItem(`qc.flags.${meId}`)) || {}; } catch { return {}; } }
export function setFlag(meId, name) { try { const f = flags(meId); f[name] = true; localStorage.setItem(`qc.flags.${meId}`, JSON.stringify(f)); } catch { /* ignore */ } }

/** Returns achievements newly earned since last check, and remembers them. */
export function checkAchievements(stats, meId) {
  const have = unlockedIds(meId);
  const first = Object.keys(have).length === 0 && !localStorage.getItem(key(meId));
  const f = flags(meId);
  const fresh = ACHIEVEMENTS.filter((a) => !have[a.id] && a.test(stats, f));
  if (!fresh.length) {
    if (first) { try { localStorage.setItem(key(meId), '{}'); } catch { /* ignore */ } }
    return [];
  }
  fresh.forEach((a) => (have[a.id] = new Date().toISOString()));
  try { localStorage.setItem(key(meId), JSON.stringify(have)); } catch { /* ignore */ }
  // On a device's very first check, record past achievements quietly instead of celebrating them all.
  return first ? [] : fresh;
}

// ---- sound -----------------------------------------------------------------
export const soundOn = () => { try { return localStorage.getItem('qc.sound') !== 'off'; } catch { return true; } };
export const setSound = (on) => { try { localStorage.setItem('qc.sound', on ? 'on' : 'off'); } catch { /* ignore */ } };
let ctx;
/** A soft two-note chime. */
export function chime(kind = 'done') {
  if (!soundOn()) return;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'achievement' ? [659.25, 783.99, 1046.5] : [783.99, 1046.5];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      const t = ctx.currentTime + i * 0.09;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.5);
    });
  } catch { /* audio not available */ }
}

export const TIPS = [
  'Press N anywhere to add a task, and type @name ^fri !high to fill it in instantly.',
  'Press F on an open task for focus mode: a calm timer that tracks time for you.',
  'Plan your morning in My Day; unfinished tasks move to tomorrow by themselves.',
  'Use the bell on a task to get a reminder exactly when you need it.',
  'Save repeat work as a template: open a task → ⋯ → Save as template.',
  'Ctrl+K finds any task, person or project in a second.',
  'Filter the board and click Save view to pin it in the sidebar.',
  'Nudge a teammate from any task you delegated; it is limited to once an hour.',
  'The Timeline view lets you drag tasks to new dates across weeks.',
  'Press ? to see every keyboard shortcut.',
];
export const tipOfTheDay = () => TIPS[Math.floor(Date.now() / 864e5) % TIPS.length];
