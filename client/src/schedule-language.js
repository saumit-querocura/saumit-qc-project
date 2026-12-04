import * as chrono from 'chrono-node';

// Normalize scheduling words, not the title. Keep original offsets through every rewrite so names,
// quotes, and mixed-script titles aren't translated or stripped along with the date.
export function scheduleText(raw, referenceDate) {
  let text = raw;
  let starts = Array.from({ length: raw.length }, (_, i) => i);
  let ends = starts.map(i => i + 1);
  const rewrite = (pattern, replacement) => {
    const pieces = [], nextStarts = [], nextEnds = [];
    const copy = (a, b) => {
      pieces.push(text.slice(a, b));
      for (let j = a; j < b; j++) { nextStarts.push(starts[j]); nextEnds.push(ends[j]); }
    };
    let pos = 0;
    for (const hit of text.matchAll(pattern)) {
      copy(pos, hit.index);
      pos = hit.index + hit[0].length;
      const value = typeof replacement === 'function' ? replacement(...hit) : replacement;
      pieces.push(value);
      for (let j = 0; j < value.length; j++) { nextStarts.push(starts[hit.index]); nextEnds.push(ends[pos - 1]); }
    }
    copy(pos, text.length);
    text = pieces.join(''); starts = nextStarts; ends = nextEnds;
  };
  rewrite(/[०-९০-৯௦-௯౦-౯٠-٩۰-۹０-９]/gu, char => String(char.charCodeAt(0) - [0x966, 0x9e6, 0xbe6, 0xc66, 0x660, 0x6f0, 0xff10].find(zero => char.charCodeAt(0) >= zero && char.charCodeAt(0) <= zero + 9)));
  rewrite(/\bin (?:half an hour|half a hour)\b/gi, 'in 30 minutes');
  rewrite(/\bin (?:an hour|one hour)\b/gi, 'in 1 hour');
  rewrite(/\bin (?:a quarter of an hour|a quarter hour)\b/gi, 'in 15 minutes');
  rewrite(/\b(?:lasting|for)\s+(?:half an hour|half a hour)\b/gi, 'for 30 minutes');
  rewrite(/\b(for|lasting)\s+(\d+)\s*(m|h)\b/gi, (_, prefix, n, unit) => `${prefix} ${n} ${unit.toLowerCase() === 'h' ? 'hours' : 'minutes'}`);
  rewrite(/\b(?:tmrw|tmr|tomorow|tommorow)\b/gi, 'tomorrow');
  rewrite(/\b(?:day after tmrw|day after tomorrow)\b/gi, 'in 2 days');
  rewrite(/\b(?:eod|end of (?:the )?day)(?:\s+(today|tomorrow|tonight))?\b/gi, (_, day) => `${day || 'today'} at 11:59pm`);
  rewrite(/(?<![\p{L}\p{M}])(?:amanhã|amanha)(?![\p{L}\p{M}])/giu, 'tomorrow');
  rewrite(/(?<![\p{L}\p{M}])às\s+(?=\d)/giu, 'at ');
  rewrite(/\s@\s*(?=\d{1,2}(?::\d{2}|\s*[ap]\.?m\.?))/gi, ' at ');
  rewrite(/\b(?:around|about)\s+(?=\d{1,2}(?::\d{2}|\s*[ap]\.?m\.?|:\d{2}))/gi, 'at ');
  rewrite(/\b(\d{1,2}(?::[0-5]\d)?)\s*([ap])(?=\s|$|[-–—,;])/gi, (_, h, m) => `${h}${m}m`);
  const month = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  rewrite(new RegExp(`\\b(?:from\\s+)?(\\d{1,2})\\s+${month}\\s+(?:to|until|through|thru|till)\\s+(\\d{1,2})\\s+${month}\\b`, 'gi'), (_, a, m, b, n) => `${a} ${m} to ${b} ${n}`);
  rewrite(new RegExp(`\\b(?:from\\s+)?${month}\\s+(\\d{1,2})\\s+(?:to|until|through|thru|till)\\s+${month}\\s+(\\d{1,2})\\b`, 'gi'), (_, m, a, n, b) => `${a} ${m} to ${b} ${n}`);
  rewrite(new RegExp(`\\b${month}\\s+(\\d{1,2})\\s*[–—−]\\s*(\\d{1,2})\\b`, 'gi'), (_, m, a, b) => `${a}-${b} ${m}`);
  rewrite(/\b(?:starting on|starting from)\b/gi, 'from');
  rewrite(/\b(?:through|thru|till)\b/gi, 'to');
  rewrite(/\b(\d{1,2})\.(\d{2})\s*(a\.?m\.?|p\.?m\.?)\b/gi, (_, h, m, mid) => `${h}:${m}${mid}`);
  // Handle Hindi and casual Romanized Hindi, including both daypart orders and shared dayparts.
  const daypart = '(subah|savere|dopahar|dopehar|sham|shaam|raat|सुबह|सवेरे|दोपहर|शाम|रात)';
  const hour = '(\\d{1,2}(?::[0-5]\\d)?)';
  const meridiem = token => /^(?:subah|savere|सुबह|सवेरे)$/i.test(token) ? 'am' : 'pm';
  const post = '(?:baje|बजे)';
  const sep = '(?:se|से|[–—-])';
  rewrite(new RegExp(`${daypart}\\s+${hour}\\s*(?:${post}\\s*)?${sep}\\s*${hour}(?:\\s*${post})?(?:\\s*(?:tak|तक))?`, 'giu'), (_, p, a, b) => `from ${a}${meridiem(p)} to ${b}${meridiem(p)}`);
  rewrite(new RegExp(`${daypart}\\s+${hour}(?:\\s*${post})?(?![\\p{L}\\p{M}\\d])`, 'giu'), (_, p, a) => `${a}${meridiem(p)}`);
  rewrite(new RegExp(`${hour}\\s+${post}\\s+${daypart}(?![\\p{L}\\p{M}])`, 'giu'), (_, a, p) => `${a}${meridiem(p)}`);
  rewrite(new RegExp(`${hour}\\s+${post}(?![\\p{L}\\p{M}])`, 'giu'), (_, a) => `at ${a}`);
  const regionalClock = [
    ['সকাল|ভোর|সকালে', 'দুপুর|বিকেল|বিকাল|সন্ধ্যা|রাত', '(?:টা(?:য়|য়|তে)?|টায়)'],
    ['காலை', 'மதியம்|மாலை|இரவு', '(?:மணிக்கு|மணி)'],
    ['ఉదయం', 'మధ్యాహ్నం|సాయంత్రం|రాత్రి', '(?:గంటలకు|గంటకి|గంటలు)'],
  ];
  for (const [am, pm, unit] of regionalClock) {
    rewrite(new RegExp(`(?<![\\p{L}\\p{M}])(${am}|${pm})\\s+${hour}\\s*${unit}(?![\\p{L}\\p{M}])`, 'giu'), (_, p, a) => `${a}${am.split('|').includes(p) ? 'am' : 'pm'}`);
  }
  const exact = [
    [/(?:আগামীকাল|কাল|நாளை|రేపు)/gu, 'tomorrow'],
    [/(?:আজ|இன்று|ఈరోజు|ఈ రోజు)/gu, 'today'],
    [/(?:परसों|परसो|\bparso+n?\b)/giu, 'in 2 days'],
    [/(?:आज|\baaj\b)/giu, 'today'],
    [/(?:कल|\bkal\b)/giu, 'tomorrow'],
    [/(?:अगले|अगली|\bagl[ei]\b)\s+/giu, 'next '],
    [/(?:सोमवार|\bsomvaar\b|\bsomvar\b)/giu, 'Monday'],
    [/(?:मंगलवार|\bmangalvaar\b|\bmangalvar\b)/giu, 'Tuesday'],
    [/(?:बुधवार|\bbudhvar\b)/giu, 'Wednesday'],
    [/(?:गुरुवार|\bguruvar\b)/giu, 'Thursday'],
    [/(?:शुक्रवार|\bshukravar\b)/giu, 'Friday'],
    [/(?:शनिवार|\bshanivar\b)/giu, 'Saturday'],
    [/(?:रविवार|\bravivar\b)/giu, 'Sunday'],
  ];
  for (const [pattern, value] of exact) {
    rewrite(new RegExp(`(?<![\\p{L}\\p{M}])(?:${pattern.source})(?![\\p{L}\\p{M}])`, pattern.flags), value);
  }
  rewrite(/\b(\d+)\s*(?:ghante?|घंटे|घण्टे)\s*(?:mein|me|में|बाद|baad)(?![\p{L}\p{M}])/giu, (_, n) => `in ${n} hours`);
  rewrite(/\b(\d+)\s*(?:minute?s?|मिनट)\s*(?:mein|me|में|बाद|baad)(?![\p{L}\p{M}])/giu, (_, n) => `in ${n} minutes`);
  rewrite(/\btoday\s+(in\s+\d+\s+(?:hours?|minutes?))\b/gi, (_, span) => span);
  // Put spoken start/end clauses into the same chronological range grammar.
  const startWord = '(?:start(?:ing)?(?:\\s+on|\\s+at|\\s+from)?|begin(?:ning)?(?:\\s+on|\\s+at)?)';
  const endWord = '(?:due(?:\\s+on|\\s+at|\\s+by)?|end(?:ing)?(?:\\s+on|\\s+at)?|finish(?:ing)?(?:\\s+on|\\s+at|\\s+by)?)';
  const shortEndpoint = '(?:(?:next|this)\\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|\\d{1,2}(?::[0-5]\\d)?\\s*[ap]\\.?m\\.?|\\d{1,2}:[0-5]\\d)';
  rewrite(new RegExp(`\\b${startWord}\\s+(${shortEndpoint})\\s*[,;]\\s*(?:and\\s+)?${endWord}\\s+(${shortEndpoint})(?![\\p{L}\\p{M}\\d])`, 'giu'), (_, a, b) => `${a} to ${b}`);
  rewrite(new RegExp(`\\b${endWord}\\s+(${shortEndpoint})\\s*[,;]\\s*(?:and\\s+)?${startWord}\\s+(${shortEndpoint})(?![\\p{L}\\p{M}\\d])`, 'giu'), (_, b, a) => `${a} to ${b}`);
  if (referenceDate) {
    const stamp = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    // "On the 14th" means the next occurrence of that date, not the 14th of a guessed month name.
    rewrite(/\b(on|by|before|due)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:of|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi, (all, lead, day) => {
      const n = Number(day);
      if (n < 1 || n > 31) return all;
      for (let add = n < referenceDate.getDate() ? 1 : 0; add < 4; add++) {
        const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + add, n, 12);
        if (d.getDate() === n) return stamp(d.getFullYear(), d.getMonth(), n);
      }
      return all;
    });
    rewrite(/\b(today|tomorrow|in 2 days)\s+(?:se|से)\s+(today|tomorrow|in 2 days)(?:\s+(?:tak|तक))?(?![\p{L}\p{M}])/giu, (_, a, b) => {
      const day = token => {
        const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() + (token === 'today' ? 0 : token === 'tomorrow' ? 1 : 2), 12);
        return stamp(d.getFullYear(), d.getMonth(), d.getDate());
      };
      return `${day(a.toLowerCase())} to ${day(b.toLowerCase())}`;
    });
  }
  // No accidental schedule from an isolated number pair such as a version, score or ticket ID.
  const clock = '(?:\\d{1,2}(?::[0-5]\\d)?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|(?:[01]?\\d|2[0-3]):[0-5]\\d)';
  rewrite(new RegExp(`\\bbetween\\s+(${clock}|\\d{1,2})\\s+and\\s+(${clock})`, 'gi'), (_, a, b) => `from ${a} to ${b}`);
  return {
    text,
    // Recover the original span, even for a token whose spelling or length changed.
    span(index, length) { return [starts[index] ?? raw.length, ends[index + length - 1] ?? raw.length]; },
  };
}

const LOCALES = [
  [chrono.es, /\b(?:mañana|hoy|lunes|martes|miércoles|jueves|viernes|sábado|domingo|enero|febrero|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|a las|desde|hasta)\b/i],
  [chrono.fr, /\b(?:demain|aujourd'hui|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|janvier|février|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/i],
  [chrono.de, /\b(?:morgen|heute|übermorgen|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|januar|februar|märz|mai|juni|juli|oktober|dezember|uhr)\b/i],
  [chrono.pt, /\b(?:amanhã|hoje|segunda-feira|terça-feira|quarta-feira|quinta-feira|sexta-feira|janeiro|fevereiro|março|junho|julho|setembro|outubro|dezembro)\b/i],
  [chrono.it, /\b(?:domani|dopodomani|oggi|lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|gennaio|febbraio|aprile|maggio|giugno|luglio|settembre|ottobre|dicembre)(?![\p{L}])/iu],
  [chrono.nl, /\b(?:morgen|vandaag|overmorgen|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|januari|februari|oktober|uur)\b/i],
  [chrono.ja, /(?:明日|明後日|今日|来週|曜日|\d時)/u],
  [chrono.zh, /(?:明天|后天|後天|今天|下周|下週|星期|\d[点點])/u],
  [chrono.ru, /(?:завтра|сегодня|послезавтра|понедельник|вторник|сред[аыу]|четверг|пятниц[аыу]|суббот[ауы]|воскресенье)/iu],
  [chrono.ar, /(?:اليوم|غد[ًاا]?|الاثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|الأحد|الساعة)/u],
];
export function scheduleCandidates(text, referenceDate) {
  const parse = p => p.parse(text, referenceDate, { forwardDate: true });
  const groups = [parse(chrono.en.GB)];
  for (const [parser, clue] of LOCALES) if (clue.test(text)) groups.push(parse(parser));
  return groups.flat()
    .filter(r => r.text.length > 0)
    .sort((a, b) => Number(!!b.end) - Number(!!a.end) || b.text.length - a.text.length || a.index - b.index);
}
