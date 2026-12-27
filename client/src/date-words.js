// Everyday date words the date reader doesn't know by itself: "day after tomorrow" with a time after it,
// and Hindi in Devanagari or typed in English letters ("कल शाम 5 बजे", "kal shaam 5 baje").
// Everything here turns words into plain English for the reader. Nothing is saved or shown from here.

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const plusDays = (from, n) => { const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + n); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };

const DAY_AFTER = /\b(?:the\s+)?day\s+after\s+(?:tomorrow|tmrw|tmr)\b/gi;
/** "day after tomorrow 3-4pm" → "December 29, 2026 3-4pm". On its own, the reader stops at "tomorrow". */
export const expandDayAfter = (text, referenceDate) => text.replace(DAY_AFTER, plusDays(referenceDate, 2));

/** Teams in the United States write 5/1 for May 1; nearly everyone else means 5 January. The team's time zone says which. */
const US_ZONES = /^(?:US\/|America\/(?:New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Indiana\/|Indianapolis|Kentucky\/|Louisville|North_Dakota\/|Puerto_Rico)|Pacific\/(?:Honolulu|Guam)|Asia\/Manila)/;
export const monthFirst = (timeZone) => US_ZONES.test(String(timeZone || ''));

// ---- Hindi --------------------------------------------------------------------------------------
const DAYS = {
  'आज': 0, aaj: 0, 'कल': 1, kal: 1, 'परसों': 2, 'परसो': 2, parson: 2, parso: 2,
};
const WEEK = {
  'सोमवार': 'Monday', somvar: 'Monday', somwar: 'Monday', 'मंगलवार': 'Tuesday', mangalvar: 'Tuesday', mangalwar: 'Tuesday',
  'बुधवार': 'Wednesday', budhvar: 'Wednesday', budhwar: 'Wednesday', 'गुरुवार': 'Thursday', 'गुरूवार': 'Thursday', 'बृहस्पतिवार': 'Thursday', guruvar: 'Thursday', guruwar: 'Thursday',
  'शुक्रवार': 'Friday', shukravar: 'Friday', shukrawar: 'Friday', 'शनिवार': 'Saturday', shanivar: 'Saturday', shaniwar: 'Saturday',
  'रविवार': 'Sunday', 'इतवार': 'Sunday', ravivar: 'Sunday', raviwar: 'Sunday', itwar: 'Sunday',
};
const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const MONTH = { 'फरवरी': 1, 'सितम्बर': 8, 'अक्तूबर': 9, 'नवम्बर': 10, 'दिसम्बर': 11, ...Object.fromEntries(HI_MONTHS.map((m, i) => [m.normalize('NFC'), i])) };
const PART = {
  'सुबह': 'am', 'सवेरे': 'am', subah: 'am', 'दोपहर': 'noon', dopahar: 'noon', dopeher: 'noon', 'शाम': 'pm', shaam: 'pm', sham: 'pm', 'रात': 'night', raat: 'night',
};
const PART_TIME = { am: '10:00', noon: '15:00', pm: '18:00', night: '20:00' };
const NUM = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12 };
const words = (o) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const START = '(?<![\\p{L}\\p{M}\\p{N}@#])', END = '(?![\\p{L}\\p{M}\\p{N}])';
const N = `(?:\\d{1,2}|${words(NUM)})`;
const CLOCK = `(?:(?<frac>साढ़े|साढे|सवा|पौने|saadhe|sadhe|sava|paune)\\s+)?(?<hour>${N})(?::(?<min>[0-5]\\d))?\\s*(?:बजे|baje)`;
const TIME = `(?:(?<part>${words(PART)})(?:\\s+(?:को|में|ko|mein))?(?:\\s+${CLOCK})?|${CLOCK.replace(/<(frac|hour|min)>/g, '<$12>')}(?:\\s+(?<after>${words(PART)}))?)`;
const DAY = `(?:(?<day>${words(DAYS)})|(?:(?<next>अगले|अगली|इस|agle|is)\\s+)?(?<week>${words(WEEK)})|(?<date>\\d{1,2})\\s+(?<month>${words(MONTH)})(?:\\s+(?<year>\\d{4}))?|(?<count>${N})\\s*(?<unit>दिन|दिनों|हफ़्ते|हफ्ते|हफ़्तों|हफ्तों|सप्ताह|महीने|महीनों|din|hafte|mahine)\\s+(?:में|बाद|mein|baad))`;
const LINK = '(?:\\s+(?:को|ko|के\\s+दिन))?';
const DEADLINE = '(?:\\s+(?:तक|से\\s+पहले|को|tak|se\\s+pehle|ko))?';
// "कल की मीटिंग के नोट्स" is about tomorrow's meeting, not a deadline
const NOT_OF = '(?!\\s+(?:की|का|के|वाली|वाला|वाले|ki|ka|ke|wali|wala|wale)(?![\\p{L}\\p{M}]))';
const HINDI = new RegExp(`${START}(?:${DAY}${LINK}(?:[\\s,]+${TIME})?|${TIME.replace(/<(\w+)>/g, '<$1T>')})${END}${DEADLINE}${END}${NOT_OF}`, 'gu');
const MARKS = /[\u0900-\u097F]|\b(?:baje|kal|aaj|parson?|din|hafte|mahine|subah|shaam|\w+[vw]ar)\b/;

const digits = (s) => s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
const num = (w) => (/^\d+$/.test(w) ? Number(w) : NUM[w]);

function readClock(g, s = '') {
  const part = g[`part${s}`] || g[`after${s}`];
  const hourWord = g[`hour${s}`] || g[`hour2${s}`];
  const kind = part ? PART[part] : null;
  if (!hourWord) return kind ? PART_TIME[kind] : null;
  let h = num(hourWord), m = Number(g[`min${s}`] || g[`min2${s}`] || 0);
  const frac = g[`frac${s}`] || g[`frac2${s}`];
  if (h > 23 || h < 1) return null;
  if (h < 13) {
    // Without "morning" or "evening", 1 to 7 o'clock at work means the afternoon
    const afternoon = kind ? (kind === 'noon' ? h < 6 || h === 12 : kind === 'pm' ? h !== 12 : kind === 'night' ? h >= 7 && h !== 12 : false) : h <= 7 || h === 12;
    h = (h % 12) + (afternoon ? 12 : 0);
  }
  if (/^(?:सा|sa+dhe)/.test(frac || '')) m = 30;
  else if (/^(?:सवा|sava)/.test(frac || '')) m = 15;
  else if (frac) { h = (h + 23) % 24; m = 45; }
  return `${pad(h)}:${pad(m)}`;
}

/**
 * The date written in Hindi, if there is one: { index, text, rest, english }. `rest` is the sentence without it and
 * `english` is the same date in words the reader knows. Null when there's nothing, or when it's only a time of day.
 */
export function hindiWhen(input, referenceDate) {
  const text = digits(String(input || ''));
  if (!MARKS.test(text)) return null;
  for (const m of text.matchAll(HINDI)) {
    const g = m.groups;
    const time = readClock(g) || readClock(g, 'T');
    let day = null;
    if (g.day) day = plusDays(referenceDate, DAYS[g.day]);
    else if (g.week) day = `${/^(?:अ|agle)/.test(g.next || '') ? 'next ' : ''}${WEEK[g.week]}`;
    else if (g.month) day = `${MONTHS[MONTH[g.month]]} ${g.date}${g.year ? `, ${g.year}` : ''}`;
    else if (g.count) {
      const n = num(g.count);
      if (/^(?:मही|mah)/.test(g.unit)) { const d = new Date(referenceDate); d.setMonth(d.getMonth() + n); day = plusDays(d, 0); }
      else day = plusDays(referenceDate, n * (/^(?:दिन|din)/.test(g.unit) ? 1 : 7));
    } else if (!(g.hourT || g.hour2T)) continue; // "शाम" on its own is a greeting or a description, not a time
    if (!day && !time) continue;
    const rest = `${input.slice(0, m.index)} ${input.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
    return { index: m.index, text: input.slice(m.index, m.index + m[0].length), rest, english: [day, time && `at ${time}`].filter(Boolean).join(' ') };
  }
  return null;
}

const EVERY = new RegExp(`${START}(?:हर|प्रति|har)\\s+(?:(?<week>${words(WEEK)})|(?<unit>दिन|रोज़|रोज|हफ़्ते|हफ्ते|सप्ताह|महीने|साल|din|roz|hafte|mahine|saal))${END}(?:\\s+(?:को|ko)${END})?`, 'u');
/** "हर सोमवार रिपोर्ट भेजना" → "रिपोर्ट भेजना every Monday", so repeats are read the same way as in English. */
export function expandHindiRepeat(text) {
  const m = EVERY.exec(text);
  if (!m) return text;
  const { week, unit } = m.groups;
  const every = week ? WEEK[week] : /^(?:दिन|रो|din|roz)/.test(unit) ? 'day' : /^(?:मही|mah)/.test(unit) ? 'month' : /^(?:साल|saal)/.test(unit) ? 'year' : 'week';
  return `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)} every ${every}`.replace(/\s+/g, ' ').trim();
}
