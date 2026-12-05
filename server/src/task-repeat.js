// Date-only arithmetic avoids daylight-saving changes to scheduled local times.
const DAY = 86400000;
export const validWeekInterval = value => Number.isInteger(value) && value >= 2 && value <= 52;
const calendarDate = value => {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === value ? date : null;
};
const shift = (date, days) => {
  if (!date) return null;
  const next = new Date(+date + days * DAY).toISOString();
  return next.length === 24 ? next.slice(0, 10) : null;
};

export function nextWeeklyRepeat(task, fallbackDay) {
  if (!validWeekInterval(task.repeat_weeks)) return null;
  const start = calendarDate(task.start_date);
  const due = calendarDate(task.due_date);
  if ((task.start_date && !start) || (task.due_date && !due) || (start && due && +start > +due)) return null;
  const days = task.repeat_weeks * 7;
  const startDate = shift(start, days);
  const dueDate = shift(due || start || calendarDate(fallbackDay), days);
  return dueDate && (!start || startDate) ? { startDate, dueDate } : null;
}
