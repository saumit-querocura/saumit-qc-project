// The team's working days and holidays (Settings → Working days & holidays). Used by the calendar,
// the due-date picker and Home, so nobody plans a deadline on Diwali or a Sunday by accident.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (i) => DAYS[i];

/** Why a date isn't a working day ("Republic Day", "Sunday"), or null. */
export function offDay(calendar, dateStr) {
  if (!calendar || !dateStr) return null;
  const h = calendar.holidays?.find((x) => x.date === dateStr);
  if (h) return h.name;
  const dow = new Date(`${dateStr}T00:00:00`).getDay();
  return calendar.work_days?.includes(dow) ? null : DAYS[dow];
}
export const holidayOn = (calendar, dateStr) => calendar?.holidays?.find((x) => x.date === dateStr) || null;
/** The next holiday from today (for Home), or null. */
export function nextHoliday(calendar, today) {
  return calendar?.holidays?.find((h) => h.date >= today) || null;
}

// India's fixed-date national holidays: certain every year.
export const NATIONAL = [['01-26', 'Republic Day'], ['08-15', 'Independence Day'], ['10-02', 'Gandhi Jayanti']];
// Other widely observed days. Festival dates follow the lunar calendar and differ by state, so these are
// offered as suggestions that an admin checks against the official holiday list before saving.
export const SUGGESTED = {
  2026: [['2026-01-14', 'Makar Sankranti / Pongal'], ['2026-03-04', 'Holi'], ['2026-03-21', 'Id-ul-Fitr'], ['2026-04-03', 'Good Friday'], ['2026-04-14', 'Ambedkar Jayanti'],
    ['2026-05-01', 'Labour Day / Maharashtra Day'], ['2026-08-28', 'Raksha Bandhan'], ['2026-09-04', 'Janmashtami'], ['2026-09-14', 'Ganesh Chaturthi'], ['2026-10-20', 'Dussehra'],
    ['2026-11-08', 'Diwali'], ['2026-11-24', 'Guru Nanak Jayanti'], ['2026-12-25', 'Christmas']],
  2027: [['2027-01-14', 'Makar Sankranti / Pongal'], ['2027-03-22', 'Holi'], ['2027-03-26', 'Good Friday'], ['2027-04-14', 'Ambedkar Jayanti'], ['2027-05-01', 'Labour Day / Maharashtra Day'], ['2027-12-25', 'Christmas']],
};
