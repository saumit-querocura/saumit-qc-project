// Before the assistant reads a sentence: Hindi script to Roman letters, Hinglish word order to plain commands,
// and the usual ways a speech model mishears Indian English ("Shadyul" for schedule, "86 pm" for at 6 pm).
// Only phrasing changes here; names, task titles and message text are kept as said.

// ---- Devanagari → Roman (simple, readable; enough for names and Hinglish words) -----------------------------
const V = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o' };
const M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y' };
const DIGITS = '०१२३४५६७८९';
export function romanize(text) {
  const s = String(text || '').normalize('NFC');
  if (!/[ऀ-ॿ]/.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], next = s[i + 1];
    if (C[ch] !== undefined || (ch + (next || '')) in C) {
      const pair = ch + (next || '');
      const cons = C[pair] !== undefined && next === '़' ? (i++, C[pair]) : C[ch];
      const after = s[i + 1];
      if (after === '्') { out += cons; i++; }
      else if (M[after] !== undefined) { out += cons + M[after]; i++; }
      else {
        // An inherent "a", except at the end of a word (Hindi drops it: "kal", not "kala").
        const end = !after || /[\s,.!?।]/.test(after);
        out += cons + (end ? '' : 'a');
      }
    } else if (V[ch]) out += V[ch];
    else if (ch === 'ं' || ch === 'ँ') out += 'n';
    else if (ch === 'ः') out += 'h';
    else if (ch === '।') out += '.';
    else if (DIGITS.includes(ch)) out += String(DIGITS.indexOf(ch));
    else if (M[ch] !== undefined) out += M[ch];
    else if (ch !== '़' && ch !== '्') out += ch;
  }
  return out;
}

const NUM = { nava: 9, nao: 9, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, chhar: 4, paanch: 5, panch: 5, pach: 5, paach: 5, chhe: 6, chhah: 6, che: 6, saat: 7, sat: 7,
  aath: 8, ath: 8, nau: 9, no: 9, das: 10, dus: 10, gyarah: 11, gyara: 11, barah: 12, bara: 12 };
const NUMWORD = Object.keys(NUM).sort((a, b) => b.length - a.length).join('|');
const DAYS = { somvar: 'Monday', somvaar: 'Monday', mangalvar: 'Tuesday', mangalvaar: 'Tuesday', budhvar: 'Wednesday', budhvaar: 'Wednesday', guruvar: 'Thursday', guruvaar: 'Thursday', veervar: 'Thursday',
  shukravar: 'Friday', shukravaar: 'Friday', shukrvar: 'Friday', shukruvar: 'Friday', shukrivar: 'Friday', shanivar: 'Saturday', shanivaar: 'Saturday', ravivar: 'Sunday', ravivaar: 'Sunday', itvaar: 'Sunday', itvar: 'Sunday' };
const BAJE = '(?:baje|bajey|bajay|bajai|bhaje|bhajai|bhajay|bajhe|bhajhe|bje|bajegi|baj|bhaj|bajeh|b\\.?\\s?j\\.?|b\\.?\\s?c\\.?|b\\.(?=\\s|$)|v?a\\s?ji)';
const SATH = '(?:ke\\s+)?(?:saath|sath|saathe)';
const DO = '(?:karo|kar\\s*do|kardo|krdo|kariye|kijiye|karna|karoop|karu|karo\\s+na)';
const SEND = '(?:bhejo|bhej\\s*do|bhejdo|bhejw|bhijao|bhijaok|bhiejo|bhijo|bhijeok|bhiejo|veyo|bhejo\\s*na|bhej\\s*dena|bhejiye|send\\s*karo|kar\\s*do|karo|bhejna)';
const TELL = '(?:bholo|bolo|bol\\s*do|boldo|bholu|batao|bata\\s*do|batado|keh\\s*do|kehdo|kaho|bataiye|boliye|bolna)';
const KO = '(?:ko|co|kau|kow|kao|koh)';
const KI = '(?:ki|ke|k|kee|that)';

/** Indian-English mishearings and Hinglish phrasing → the plain English the assistant understands.
 *  `isName(word)` (optional) says whether a word is a teammate's name, for Hindi word order ("Kavita ke saath…"). */
export function normalizeSpeech(input, { isName = () => false, isExact = () => false } = {}) {
  let s = romanize(input).replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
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
    .replace(/^schedule\s+a[\s,]+(?!call|meeting|sync|review|demo)(?=\p{Lu})/u, 'schedule a call with ');
  s = s.replace(/\b(?:sh|s)[aeiy]{1,2}d+[iuyo]*[lr](?:e|a)?(?:karu|karo|kardo|karoop|kar)\b/gi, 'schedule karo')
    .replace(/\bkal(?=sh[aeiy]d)/gi, 'kal ')
    .replace(/\b(?:sh|s|ch)[aeiy]{1,2}d+[iuyo]*o?u?[lr](?:e|a)?\b|\bshidura\b|\bshr[ae]d[uy]*le?\b|\bsheryl\b|\bkajula\b/gi, 'schedule')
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
  // ---- Hinglish: times, days, then sentence shapes --------------------------------------------------------
  s = s.replace(/\bmuj[aeih]*k?(?=kal)/gi, 'mujhe ').replace(/\bkall?[\s,]*subh?a+h?a?n?\b/gi, 'kal subah')
    .replace(/\bkall?[\s,]*sh?(?:aa|a|y)a?m\b/gi, 'kal shaam').replace(/\bkall?sh(?:aa|a)m\b/gi, 'kal shaam')
    .replace(/\bkall?\s*subh?a?h?n?\b/gi, 'kal subah').replace(/\bsubaha?no\b/gi, 'subah nau').replace(/\bsh(?:aa|a)m(paanch|panch|pach|paath|pa+ch)\b/gi, 'shaam paanch')
    .replace(new RegExp(`(\\d{1,2}:\\d{2})\\s*${BAJE}(?=\\W|$)`, 'gi'), 'at $1')
    .replace(new RegExp(`\\b(?:saadhe|sadhe|saarhe|sarhe|sarha|sarh|saade|sade)\\s*(\\d{1,2}|${NUMWORD})(?:\\s*${BAJE})?(?=\\W|$)`, 'gi'), (_, n) => `at ${NUM[n.toLowerCase()] ?? n}:30`)
    .replace(new RegExp(`\\bsawa\\s*(\\d{1,2}|${NUMWORD})(?:\\s*${BAJE})?(?=\\W|$)`, 'gi'), (_, n) => `at ${NUM[n.toLowerCase()] ?? n}:15`)
    .replace(new RegExp(`\\bpaune\\s*(\\d{1,2}|${NUMWORD})(?:\\s*${BAJE})?(?=\\W|$)`, 'gi'), (_, n) => `at ${(NUM[n.toLowerCase()] ?? Number(n)) - 1}:45`)
    .replace(new RegExp(`\\bdedh\\s*${BAJE}`, 'gi'), 'at 1:30').replace(new RegExp(`\\bdhai\\s*${BAJE}`, 'gi'), 'at 2:30')
    .replace(new RegExp(`\\b(\\d{1,2}|${NUMWORD})(?:st|nd|rd|th)?\\s*${BAJE}(?=\\W|$)`, 'gi'), (_, n) => `at ${NUM[n.toLowerCase()] ?? n}`);
  // Part of the day decides am/pm for "at 5".
  const part = /\b(?:shaam|sham|shyam|raat|rat)\b/i.test(s) ? 'pm' : /\b(?:dopahar|dopehar|dupahar)\b/i.test(s) ? 'pm' : /\b(?:subah|subha|subhah|suba|savere)\b/i.test(s) ? 'am' : null;
  if (part) s = s.replace(/\bat (\d{1,2})(:\d{2})?(?!\s*(?:am|pm|:))/gi, (_, h, m) => `at ${h}${m || ''} ${part}`);
  s = s.replace(/\b(?:shaam|sham|shyam|subah|subha|subhah|suba|savere|dopahar|dopehar|raat)\s*(?:ko)?\b/gi, ' ')
    .replace(/\b(?:aaj|aj)\b/gi, 'today').replace(/\bparso[n]?\b/gi, 'in 2 days').replace(/\bagle\s+hafte\b/gi, 'next week').replace(/\bis\s+hafte\b/gi, 'this week')
    .replace(/\bkall?\b(?![\s,]*(?:karo|kar|schedule|rakho|fix))/gi, 'tomorrow')
    .replace(/\b(som|mangal|budh|guru|veer|shukr[aiu]?|shani|ravi)\s*[vbw]aa?r\b/gi, (_, d) => DAYS[`${d.toLowerCase().replace(/^shukr[aiu]?$/, 'shukra')}var`] || _);
  for (const [hi, en] of Object.entries(DAYS)) s = s.replace(new RegExp(`\\b${hi}\\b`, 'gi'), en);
  s = s.replace(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today)\s*,?\s*tak\b/gi, 'by $1');

  // Sentence shapes (Hindi puts the verb last). Commas and hyphens a model sprinkles in don't matter here.
  const flat = s.replace(/(\p{L})-(\p{L})/gu, '$1 $2').replace(/\s*[,;]\s*/g, ' ').replace(/[.?!।]+$/, '').replace(/\s+/g, ' ').trim();
  const tidy = (x) => x.replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '').trim();
  let m;
  if (/^(?:today|tomorrow)\s+(?:ky?a+|what)(?:\s+ky?a+)?\s+(?:ba+[kg]h?[ie]+|bacha|pending|hai|due|kaam|is the rest)/i.test(flat) || /^today what is (?:the )?rest/i.test(flat))
    return `what's due ${/^tomorrow/i.test(flat) ? 'tomorrow' : 'today'}`;
  if (/^(?:but|bat|vat|wat|bhat)\s+did\s+i\s+miss/i.test(flat)) return 'what did I miss';
  if (/\b(?:ky?a+\s+miss|miss\s+(?:kiya|hua)|koi\s+naya\s+(?:message|update))/i.test(flat)) return 'what did I miss';
  // "X ke saath (kal 5 baje) call schedule karo"
  const CALL = '(call|kaur|kaul|kall|kol|cal|kal|meeting|meet|sync|review|baat)';
  m = flat.match(new RegExp(`^(.*?)\\b(\\p{L}+(?:\\s+\\p{L}+)?)\\s+${SATH}\\b(.*?)\\b${CALL}?\\s*(?:schedule|fix|set|book|rakho|rakh\\s*do|lagao)\\s*${DO}?$`, 'iu'));
  if (m) {
    const kind = /meeting|meet|review/i.test(m[4] || '') ? 'meeting' : 'call';
    let [lead, name] = [m[1], m[2]];
    if (name.includes(' ') && !isName(name)) { const [a, b] = name.split(' '); lead += ` ${a}`; name = b; }
    return tidy(`schedule a ${kind} with ${name} ${lead} ${m[3]}`);
  }
  // "kal 5 baje Kavita call schedule karo" — no "with"; find the teammate's name.
  m = flat.match(new RegExp(`^(.+?)\\s*\\b${CALL}?\\s*schedule\\s*${DO}?$`, 'i'));
  if (m && /\bwith\s+\p{L}/iu.test(m[1])) return tidy(`schedule a ${/meeting|meet|review/i.test(m[2] || '') ? 'meeting' : 'call'} ${m[1]}`);
  if (m && !/\bwith\b/i.test(m[1])) {
    const words = m[1].split(' ');
    const at = words.findIndex((w) => /^\p{Lu}/u.test(w) && isName(w));
    if (at >= 0) {
      const two = at + 1 < words.length && /^\p{Lu}/u.test(words[at + 1]) && isName(`${words[at]} ${words[at + 1]}`) ? 2 : 1;
      const name = words.slice(at, at + two).join(' ');
      const rest = [...words.slice(0, at), ...words.slice(at + two)].join(' ');
      const kind = /meeting|meet|review/i.test(m[2] || '') ? 'meeting' : 'call';
      return tidy(`schedule a ${kind} with ${name} ${rest}`);
    }
  }
  // Named event, verb last: "kal shaam 4:30 baje design review schedule karo".
  m = flat.match(/^(.+?)\s+(?:schedule|book|fix)\s+(?:karo|kar\s*do|kardo|kijiye)$/i);
  if (m && /\b(?:review|workshop|demo|call|meeting|sync|interview|event)\b/i.test(m[1])) {
    const title = m[1].replace(/^(?:(?:today|tomorrow|in 2 days)\s+)?(?:at\s+\d{1,2}(?::\d{2})?(?:\s+[ap]m)?\s+)?/i, '');
    const timing = m[1].slice(0, m[1].length - title.length).trim();
    if (title) return tidy('schedule ' + title + ' ' + timing);
  }
  // "mujhe ... yaad dilana" → remind me
  m = flat.match(/^(.+?)\s*(?:yaa?d|yad)\s*(?:dil+a+n+a+|dila+\s*de+na+|dila+o|dila+\s*do|dila+iye|karwa+na+|karwa+\s*dena)(?:\s*hai)?$/i)
    || flat.match(/^(.+?)\s*yaa?dil+a+n+a+$/i);
  if (m) {
    const what = tidy(m[1].replace(/^(?:mujhe?k?o?|mujhko|muj[ae]?k?|mujh)\b\s*/i, ''));
    return what ? `remind me to ${what}` : 'remind me';
  }
  // "X ko message bhejo (ki ...)"
  const MSG = '(?:message|msg|messe|messaise|massage|text|whatsapp)';
  m = flat.match(new RegExp(`^(.+?)\\s+${KO}\\s+${MSG}\\s*${SEND}?\\s*(?:${KI}\\s+(.+))?$`, 'i'))
    || flat.match(new RegExp(`^(\\p{L}+(?:\\s+\\p{L}+)?)\\s+${MSG}\\s+${SEND}\\s*(?:${KI}\\s+(.+))?$`, 'iu'));
  if (m) {
    const body = tidy((m[2] || '').replace(/^(?:ki|ke|k)\s+/i, ''));
    return body ? `send a message to ${m[1]} saying ${body}` : `send a message to ${m[1]}`;
  }
  // "X ko bolo/batao (ki ...)"
  m = flat.match(new RegExp(`^(.+?)\\s+${KO}\\s+${TELL}\\s*(?:${KI}\\s+)?(.*)$`, 'i'));
  if (m) return m[2] ? `tell ${m[1]} that ${m[2]}` : `send a message to ${m[1]}`;
  // "X ke liye task banao (, ki) ..."
  m = flat.match(/^(?:(.+?)\s+(?:ke\s*liye|kiliye|kiliya|ke\s*liya|kalege|keliye)\s+)(?:ek\s+)?(?:task|kaam|todo|to do)\s*(?:banao|banau|bana\s*do|add\s*karo|daalo|likho|create\s*karo)?\s*(?:ki|ke|:)?\s*(.*)$/i)
    || flat.match(/^()(?:ek\s+)?(?:task|kaam|todo)\s+(?:banao|banau|bana\s*do|add\s*karo|daalo|likho|create\s*karo)\s*(?:ki|ke|:)?\s*(.*)$/i);
  if (m) {
    // "by Friday invoice bhejna hai" → "invoice bhejna hai by Friday", so the due date is read.
    const what = tidy((m[2] || '').replace(/^((?:by|on)\s+\S+)\s+(.+)$/i, '$2 $1'));
    if (m[1]) return what ? `ask ${m[1]} to ${what}` : `add a task for ${m[1]}`;
    return what ? `add a task to ${what}` : 'add a task';
  }
  m = flat.match(new RegExp(`^(.+?)\\s+${KO}\\s+(?:task|kaam)\\s+(?:do|de\\s*do|dedo|assign\\s*karo)\\s*(?:${KI}\\s+)?(.+)$`, 'i'));
  if (m) return `ask ${m[1]} to ${m[2]}`;
  // "X ho gaya" / "X done kar do" → mark done; "X cancel karo" → cancel
  m = flat.match(/^(.+?)\s+(?:ho\s*gaya|ho\s*gayi|hogaya|done\s*(?:kar\s*do|karo)|complete\s*(?:kar\s*do|karo)|khatam)$/i);
  if (m && !/^(?:ky?a+|what)\b/i.test(m[1])) return `mark ${m[1]} as done`;
  m = flat.match(/^(.+?)\s+(?:cancel|radd)\s*(?:kar\s*do|karo|kardo)$/i);
  if (m) return `cancel ${m[1]}`;
  return s;
}

/** Yes / no in Hinglish too. */
export const HI_YES = /^(?:haan|haa|ha|haanji|ji|ji\s+haan|theek\s+hai|thik\s+hai|bilkul|bhej\s*do|kar\s*do|chalega|sahi)\b/i;
export const HI_NO = /^(?:nahi|nahin|na|mat|mat\s+karo|rehne\s+do|rahne\s+do|chhodo|cancel\s+karo)\b/i;
