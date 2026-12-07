// The usual ways a speech model mishears Indian English, put right before the assistant reads the sentence:
// "Shadyul" / "should you" for schedule, "24PM" for "to 4 pm", "86 pm" for "at 6 pm". English only; names,
// task titles and message text are kept as said.

/** Fix common mishearings. `isExact(word)` says whether a word is exactly a teammate's name. */
export function normalizeSpeech(input, { isExact = () => false } = {}) {
  let s = String(input || '').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
  // Things speech models invent in silence.
  s = s.replace(/\b(?:thank you|thanks) for watching\b\.?|\bplease subscribe\b\.?|\bsubtitles? by\b.*$/gi, ' ').replace(/\s+/g, ' ').trim();
  // ---- Indian-English mishearings ---------------------------------------------------------------------------
  // "Shed-yool" comes out as "should you", "Shetty will", "Shadula", "Shannul", "Shady ul", "Shredu", even
  // "Shreya will"… When a sentence opens with a "sh" sound like that and a call or meeting follows, it was "schedule".
  const CALLISH = String.raw`(?:a\s+|an\s+|her\s+|is\s+|and\s+|have\s+)?(?:call\w*|recall|meet\w*|kal\w*|kol\w*|col\w*|cor\w*|akal|akkal|akol|akar|amit\w*|i'?m\s+meeting|look\s+all|a\s+call)\b`;
  s = s.replace(new RegExp(String.raw`^(?:(?:hey|hi|he|okay|ok)[\s,]+\p{L}+[\s,]+)?((?:sh|ch|sch|j)[\p{L}'-]*)((?:[\s,]+(?:you'?ll|you|your|yule|will|who will|ul|ule|ula|al|the will|is))*)[\s,]+(?=${CALLISH})`, 'iu'),
    (all, word, tail) => {
      if (/^sch?edule$/i.test(word)) return all;
      // A teammate's name ("Shreya, call…") stays, unless "will"/"you'll" follows: "Shreya will call with Arjun".
      if (isExact(word.replace(/[^\p{L}]/gu, '')) && !/will|you|ul/i.test(tail)) return all;
      return 'schedule ';
    })
    .replace(/^schedule\s+(?:a\s+|an\s+|and\s+|have\s+)?(?:look\s+all|recall|call\w+|calls|kal\w*|kol\w*|col\w*|cor\w*|akal|akkal|akol|akar)\b/i, 'schedule a call')
    .replace(/^schedule\s+(?:i'?m\s+meeting|amit\w*|meetin|meet\w*)\b/i, 'schedule a meeting')
    .replace(/^schedule\s+(?:her|is)\s+(?=call|meeting)/i, 'schedule a ')
    .replace(/^schedule\s+a[\s,]+(\p{Lu}[\p{L}'-]*)/u, (all, w) => (/^(?:call|meeting|meet|sync|review|demo|catch|chat|session|discussion|presentation|workshop|lunch|coffee|quick)$/i.test(w) ? all : `schedule a call with ${w}`));
  s = s.replace(/\b(?:sh|s|ch)[aeiy]{1,2}d+[iuyo]*o?u?[lr](?:e|a)?\b|\bshidura\b|\bshr[ae]d[uy]*le?\b|\bsheryl\b|\bkajula\b/gi, 'schedule')
    .replace(/\b(?:akkal|akal|a\s+kall|a\s+kaul)\b/gi, 'a call')
    .replace(/\b(?:ved|vid|vidh|vith|wid|vidu)\s+(?=\p{Lu})/gu, 'with ')
    .replace(/^(?:till|teal)\s+/i, 'Tell ')
    .replace(/^(?:this|the|same|thus)(?:\s*end)?,?\s+(?:is\s+)?a\s+message\s+to\b/i, 'Send a message to')
    .replace(/\b(\d{1,2})\s*p\s*[,.]?\s*m\b\.?/gi, '$1 pm').replace(/\b(\d{1,2})\s*a\s*[,.]?\s*m\b\.?/gi, '$1 am')
    .replace(/\bp\s*,\s*m\b\.?/gi, 'pm')
    .replace(/\b8[\/.]?([1-9])0?\s*(?:[mn]|p\.?[mn]\.?)(?=\W|$)/gi, 'at $1 pm').replace(/\b8([1-9]|1[0-2])\s*(pm|am|p\.?n)\b/gi, 'at $1 $2').replace(/\b8([1-9])\s*pn\b/gi, 'at $1 pm').replace(/\bpn\b/gi, 'pm')
    .replace(/\b(?:ad|et)\s+(?=\d)/gi, 'at ')
    // "to 4 pm" heard as "24PM", "240m", "2.4 pm"
    .replace(/(\p{L})\s+2\s*([1-9]|1[0-2])\s*(?:(pm|am)\b|0?\s*[mn]\b|om\b)/giu, (_, a, h, ap) => `${a} to ${h} ${(ap || 'pm').toLowerCase()}`)
    .replace(/(\p{L})\s+2\.([1-9])\s*(pm|am)\b/giu, '$1 to $2 $3')
    .replace(/^schedule,\s*/i, 'schedule ');
  // "schedule tomorrow with Kavya at 6" — a call.
  s = s.replace(/^schedule\s+(?!(?:a|an|the|my|our)\b|(?:call|meeting|sync|review|demo|interview|standup|lunch|coffee)\b)(?=.*\bwith\b)/i, 'schedule a call ');
  s = s.replace(/^(?:but|bat|vat|wat|bhat|bartid?)\s+did\s+i\.?\s+miss\b/i, 'What did I miss');
  // Times said in words, or written run together: "at six", "half past four", "at 430", "10-30 am".
  const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const NW = Object.keys(N).join('|');
  s = s.replace(new RegExp(`\\bhalf\\s+past\\s+(${NW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${N[h.toLowerCase()] ?? h}:30`)
    .replace(new RegExp(`\\bquarter\\s+past\\s+(${NW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${N[h.toLowerCase()] ?? h}:15`)
    .replace(new RegExp(`\\bquarter\\s+to\\s+(${NW}|\\d{1,2})\\b`, 'gi'), (_, h) => `${(N[h.toLowerCase()] ?? Number(h)) - 1}:45`)
    .replace(new RegExp(`\\b(at|by|to|till|until|from|around|after|before)\\s+(${NW})(?:\\s+(thirty|fifteen|forty[- ]five|o'?\\s?clock))?\\b`, 'gi'),
      (_, w, h, m) => `${w} ${N[h.toLowerCase()]}${m ? { thirty: ':30', fifteen: ':15' }[m.toLowerCase()] || (/forty/i.test(m) ? ':45' : '') : ''}`)
    .replace(/\b(at|by|to|till|until|from)\s+([1-9]|1[0-2])[-.\s]?([0-5]\d)\b(?!\s*(?:minutes|mins|hours|days))/gi, '$1 $2:$3')
    .replace(/\b([1-9]|1[0-2])-([0-5]\d)\s*(am|pm)\b/gi, '$1:$2 $3');
  // Small slips: "a meet with" (meeting), "add a test" (task), "send a reminder" (set), a dropped "Send a message".
  s = s.replace(/\b(a|the)\s+meet(?:-?in)?\b(?=\s+(?:with|on|at|tomorrow|today|next|for)\b)/gi, '$1 meeting')
    .replace(/^add\s+(?:a|the)\s+(?:test|taft|tusk|tax|desk|tas|tusks?)\b/i, 'Add a task')
    .replace(/^send\s+(?:a|the)\s+reminder\b/i, 'Set a reminder')
    .replace(/^(?:council|cancer|kansal|consul)\s+(?=the\s|my\s)/i, 'Cancel ')
    .replace(/^marks?\s+(?:and\s+|an\s+|in\s+)?(.+?)\s+(?:is|as|are|has been)\s+done\b/i, 'Mark $1 as done')
    .replace(/^(?:[Tt]o\s+)?(\p{Lu}[\p{L}]+)(?:'s)?,?\s+saying\s+/u, 'Send a message to $1 saying ');
  return s.replace(/\s+/g, ' ').trim();
}

/** Clean what the speech model wrote: drop a sentence or phrase it repeated ("Send it to Arjun. Send it to
 *  Arjun. Send it…"), and anything it copied from the hint instead of hearing. */
export function tidyTranscript(text, hint = '') {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s || /^\[.*\]$|^\(.*\)$/.test(s)) return '';
  // The same sentence twice or more in a row → once.
  const parts = s.split(/(?<=[.!?])\s+/);
  const kept = [];
  for (const p of parts) {
    const k = p.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k || kept.some((q) => q.k === k)) continue;
    kept.push({ p, k });
  }
  s = kept.map((x) => x.p).join(' ');
  // A run of words repeated back to back ("at 6 pm at 6 pm at 6 pm") → once.
  for (let n = 6; n >= 1; n--) {
    const re = new RegExp(`\\b((?:[\\w'’]+[\\s,]+){${n - 1}}[\\w'’]+)(?:[\\s,.]+\\1\\b)+`, 'gi');
    s = s.replace(re, '$1');
  }
  // Text that is only (part of) the hint was not heard: "Priya Sharma, Udantika Dhar."
  const flat = (x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const h = flat(hint), f = flat(s);
  if (f && h && f.split(' ').length >= 2 && h.includes(f) && !/^hey agram$/.test(f)) return '';
  return s.trim();
}
