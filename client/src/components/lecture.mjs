// Agram Live lecture engine.
// Turns a whole lecture (captions, transcript rows, slide text or speech) into
// a structured model: clean sentences, topic sections, key points, terms,
// formulas, examples, emphasis, questions and course admin. Everything is
// extractive and runs locally. No lecture text leaves the device here.
import { classify, cause, subjectOf, clean, prepare, captions } from './notes.mjs'
import { rewrite, organise, chains } from './noteform.mjs'
import { hinglishNote, hindiShare, segmentHindi, makeVocab, englishPhrase } from './hinglish.mjs'

// Note form of one sentence, or its cleaned text when no rewrite applies.
export function noted(s, subject) {
  const r = rewrite(s.text, { subject })
  return r && (r.text || r.term) ? r : null
}

// ---------------------------------------------------------------- vocabulary
const STOP = new Set(
  (
    'a an the and or but if then else so of to in on at by for with from into onto over under about above below ' +
    'between through during before after up down out off again further once here there when where why how what which ' +
    'who whom whose this that these those am is are was were be been being have has had having do does did doing ' +
    'i me my mine myself we us our ours ourselves you your yours yourself yourselves he him his himself she her hers ' +
    'herself it its itself they them their theirs themselves not no nor only own same than too very can will just ' +
    'should would could might must shall may also all any both each few more most other some such every either ' +
    'neither one ones s t don doesn didn isn aren wasn weren won wouldn couldn shouldn ll re ve d m ' +
    'okay ok alright right yeah yes yep well like really actually basically literally just now today going gonna ' +
    'wanna gotta get got getting go goes went come comes came say says said saying see sees seen saw look looking ' +
    'looks want wants wanted know knows knew think thinks thought let lets make makes made thing things stuff kind ' +
    'sort lot lots little bit way ways mean means meant talk talking talked tell told guess sure maybe probably ' +
    'something anything everything nothing somebody everybody anybody someone everyone anyone good great nice ' +
    'fine kinda sorta um uh er ah hmm oh hey hi hello thank thanks please question questions answer course ' +
    'class lecture lectures today time times first second third next last much many even still already ' +
    'another put take takes took give gives gave call called use using used need needs try trying ' +
    'start started point points case cases example examples fact part whole simply exactly us back end able ' +
    'sense idea ideas obviously certainly honestly happen happens happened mind remember notice ' +
    "it's that's there's what's here's let's i'm you're we're they're i've we've you've don't doesn't can't won't isn't i'll we'll you'll " +
    'because though although however whether while unless since oh ah wow yeah ' +
    'zero two three four five six seven eight nine ten hundred thousand million half minus plus equals equal times over ' +
    'gotta yep nope sir ma'
  ).split(/\s+/),
)
const WORD = /[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu
const lower = (s) => s.toLowerCase().replace(/’/g, "'")
export function stem(w) {
  w = lower(w).replace(/'s$/, '')
  if (w.length <= 3 || /\d/.test(w)) return w
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y'
  if (/(sses|xes|ches|shes)$/.test(w)) return w.slice(0, -2)
  if (/[^su]s$/.test(w) && !/(ss|is|us|ics)$/.test(w)) w = w.slice(0, -1)
  if (/ing$/.test(w) && w.length > 5) w = w.slice(0, -3).replace(/(.)\1$/, '$1')
  else if (/ed$/.test(w) && w.length > 4 && !/eed$/.test(w)) w = w.slice(0, -2).replace(/(.)\1$/, '$1')
  return w
}
const tokens = (s) => s.match(WORD) || []
const contentTerms = (s) =>
  tokens(s)
    .map(lower)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(stem)

// ---------------------------------------------------------------- clock
export function clock(seconds) {
  const t = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    s = t % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s)
}
export function duration(seconds) {
  const m = Math.round(seconds / 60)
  if (m < 1) return 'under a minute'
  if (m < 60) return m + ' min'
  return Math.floor(m / 60) + ' h ' + (m % 60 ? (m % 60) + ' min' : '')
}

// ---------------------------------------------------------------- speech cleanup
const BOILERPLATE =
  /creative commons license|support will help mit opencourseware|make a donation|ocw\.mit\.edu|(like|hit) (and|the) subscribe|subscribe to (my|our|the) channel|smash (that|the) like|link in the description|sponsored by|this video is brought to you/i
const SPEAKER = /^(?:>>\s*)?(?:\[?(PROFESSOR|INSTRUCTOR|LECTURER|TEACHER|AUDIENCE|STUDENT|STUDENTS|SPEAKER(?: \d+)?|NARRATOR|MAN|WOMAN|[A-Z][A-Z .'-]{1,24}?)\]?)\s*:\s*/
const AUDIENCE = /^(AUDIENCE|STUDENT|STUDENTS)/
export function polish(raw) {
  let s = ' ' + raw + ' '
  s = s
    .replace(/\[(?:[^\]]{0,30})\]|\((?:laughter|laughs|applause|music|inaudible|crosstalk|coughs?|silence|chuckles?)\)|[♪♫]+/gi, ' ')
    .replace(/(^|\s)>>\s*/g, ' ')
    .replace(/\s*--+\s*/g, ' — ')
    .replace(/(^|[\s,])(?:u+m+|u+h+m*|e+r+m*|a+h+|h+m+|m+h*m+)(?=[\s,.!?])[,]?/gi, '$1')
    .replace(/,?\s*\byou know\b,?(?=\s)/gi, (m, o, all) => (/^\s*,|,\s*$/.test(m) ? ',' : ' '))
    .replace(/,\s*\bI mean\b,/gi, ',')
    .replace(/,\s*\blike\b,/gi, ',')
    .replace(/\b(\w+)-\s+(?=\1)/gi, '')
    .replace(/\b([\p{L}']+)(?:,?\s+\1\b)+/giu, '$1')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/^[\s,;:.-]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return s
}
// Turn a spoken sentence into a written note. Returns {text, stressed}.
const LEAD_STRESS = [
  /^(?:and |so |now |okay |but )*(?:what )?(?:i|we) (?:really )?(?:want|would like|'d like|need)(?: you)? to (?:remember|understand|emphasi[sz]e|stress|point out|notice|take away|keep in mind|know)(?: here)?(?: is)?,?(?: that)?\s+/i,
  /^(?:and |so |now |but )*(?:the |a )?(?:key|main|most important|important|crucial|big|central|essential) (?:point|thing|idea|takeaway|message|lesson|concept|fact)(?: here| to remember| for you| of (?:this|today))? is,?(?: that)?\s+/i,
  /^(?:and |so |now )*(?:remember|don't forget|do not forget|never forget|keep in mind|note|always remember)(?: this)?,(?: that)?\s+(?=\w+ \w+ \w+)/i,
  /^(?:and |so |now )*(?:don't forget|do not forget|never forget|keep in mind|always remember|note that|remember that)\s+(?=\w+ \w+ \w+)/i,
  /^(?:and |so |now )*this is (?:really |very |super |extremely )?(?:important|crucial|key|essential)[:,.;]?\s*(?:that )?(?=\w+ \w+ \w+)/i,
]
const LEAD_DROP = [
  /^(?:(?:and|so|but|now|okay|ok|alright|all right|well|right|yeah|yes|then|also|anyway|oh|um|uh)\b[,]?\s+)+/i,
  /^(?:it )?turns out,?(?: that)?\s+/i,
  /^(?:as )?(?:you|we) (?:can|could|will) (?:see|notice|show|check|find)(?: here)?,?(?: that)?\s+(?=\w+ \w+ \w+ \w+)/i,
  /^as (?:you|we) (?:can see|know|remember|recall|saw|discussed|said)(?: (?:last time|before|earlier|already))?,?\s+/i,
  /^(?:in other words|basically|essentially|of course|actually|in fact|so to speak|you see|you know|i mean|i guess),?\s+/i,
  /^let me (?:just )?(?:say|remind you|point out|tell you|mention|repeat)(?: (?:again|once more))?,?(?: that)?\s+/i,
  /^(?:you'll|you will|you may|you might|you) (?:remember|recall)(?: from (?:last time|before|earlier|the last lecture|[\w ]{3,30}?))?,?(?: that)?\s+/i,
  /^remember,\s+/i,
  /^(?:i (?:just )?want to|let me|i'm going to|i'll) (?:make sure|be clear)(?: that)?,?\s+/i,
]
const STRESS_WORDS =
  /\b(?:(?:this|that|it) is (?:really |very |super |extremely )?(?:important|crucial|essential|key)\b(?! (?:molecule|enzyme|reaction|for many))|important (?:point|thing|idea|concept|result|lesson|to (?:remember|note|know|understand|realize|see))|key (?:point|idea|thing|concept|result|takeaway)|(?:you|we) (?:should|need to|must|have to|want to) (?:remember|know|memori[sz]e|understand|realize)|don't forget|do not forget|never forget|keep in mind|pay attention|make sure (?:you|that you)|common (?:mistake|error|misconception)|be careful|the (?:main|whole|big) point (?:is|here)|takeaway|on the (?:exam|test|final|midterm|quiz)|in the exam|exam question|will be (?:tested|on the)|must know)\b/i
export function condense(sentence) {
  let s = sentence.trim(),
    stressed = STRESS_WORDS.test(s)
  for (let pass = 0; pass < 3; pass++) {
    const before = s
    for (const rule of LEAD_STRESS) if (rule.test(s)) {
      s = s.replace(rule, '')
      stressed = true
    }
    for (const rule of LEAD_DROP) s = s.replace(rule, '')
    if (s === before) break
  }
  s = s
    .replace(/(^|[\s,])(?:basically|actually|really|literally|obviously|certainly|honestly|effectively|if you will|sort of|kind of|you know|I mean),?(?=\s)/gi, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/^[,\s]+/, '')
    .replace(/,?\s*\b(?:right|okay|ok|yeah|you know|you see|all right|isn't it|correct|yes)\s*\?$/i, '.')
    .replace(/,\s*(?:so|and|but)\s*[.!]?$/i, '.')
    .replace(/\s+(?:so|and|but|or)\s*([.!?])?$/i, '$1')
    .trim()
  if (!s) return { text: '', stressed }
  s = s.charAt(0).toUpperCase() + s.slice(1)
  if (!/[.!?।:"')\]]$/.test(s)) s += '.'
  return { text: s, stressed }
}

// ---------------------------------------------------------------- sentence segmentation
// Auto captions rarely carry punctuation. We place sentence breaks at pauses,
// discourse markers and natural lengths so notes read as sentences, not runs.
const STARTERS = new Map(
  Object.entries({
    so: 2.2, now: 2, okay: 2.4, ok: 2.4, alright: 2.4, well: 1.2, first: 1.4, firstly: 1.8, second: 1.4, secondly: 1.8,
    third: 1.4, next: 1.6, finally: 2, lastly: 2, then: 0.6, "let's": 1.8, remember: 1.4, notice: 1.4, today: 1.6,
    here: 1, this: 0.9, these: 0.8, "that's": 0.8, what: 1.1, why: 1.3, how: 1.1, if: 0.8, when: 0.6, we: 1, i: 1,
    you: 0.8, it: 0.6, there: 0.7, the: 0.4, but: 1, however: 1.8, therefore: 1.6, thus: 1.4, hence: 1.4,
    because: 0.2, suppose: 1.6, imagine: 1.6, consider: 1.4, again: 0.5, actually: 0.6, in: 0.3, for: 0.3,
    one: 0.5, another: 1, its: 0.3, they: 0.7, and: 0.25,
  }),
)
const PAIRS = /^(for example|for instance|in other words|in fact|in general|in particular|on the other hand|as a result|in this case|that is|let me|let us|all right|the reason|the idea|the key|the point|the question|the answer|the first|the second|the next|the last)$/
const ENDERS = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'or', 'but', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'is', 'are', 'was', 'were', 'be', 'that', 'which', 'this', 'my', 'your', 'our', 'their', 'its', 'his', 'her', 'very', 'so', 'as', 'than', 'if', 'we', 'i', 'you', 'they', 'it', 'can', 'will', 'would', 'should', 'has', 'have', 'had', 'do', 'does', 'not', 'no'])
function punctuated(words) {
  if (words.length < 30) return /[.!?।]$/.test(words.at(-1)?.w || '')
  const ends = words.filter((t) => /[.!?।]["')\]]?$/.test(t.w)).length
  return ends / words.length >= 1 / 45
}
function splitWords(words) {
  const out = []
  if (!words.length) return out
  if (punctuated(words)) {
    let cur = []
    for (let i = 0; i < words.length; i++) {
      const t = words[i]
      cur.push(t)
      const end = /[.!?।]["')\]]?$/.test(t.w) && !/^(?:e\.g\.|i\.e\.|etc\.|vs\.|dr\.|mr\.|mrs\.|ms\.|prof\.|fig\.|eq\.|no\.|approx\.|[a-z]\.)$/i.test(t.w)
      const next = words[i + 1]
      if ((end && (!next || !/^[a-z]/.test(next.w) || /[!?।]$/.test(t.w))) || cur.length >= 70) {
        out.push(cur)
        cur = []
      }
    }
    if (cur.length) out.push(cur)
    // Very long punctuated sentences are usually spoken run-ons. Split them softly.
    return out.flatMap((s) => (s.length > 55 ? softSplit(s, 22, 50) : [s]))
  }
  return softSplit(words, 7, 30)
}
// Optional learned boundary model (training/boundary.py). Without it the
// rule-based splitter below is used.
let boundary = null
export function setBoundaryModel(model) {
  boundary = model && model.weights ? model : null
  shipped = null
}
// English words the boundary model knows (its vocabulary of spoken English).
let shipped = null
function englishWords() {
  if (shipped) return shipped
  shipped = []
  if (boundary) for (const k of Object.keys(boundary.weights)) if (k.startsWith('n:') && /^[a-z]{3,}$/.test(k.slice(2))) shipped.push(k.slice(2))
  return shipped
}
const normWord = (w) => {
  const v = (lower(w).match(/[\p{L}\p{M}\p{N}_']+/gu) || []).join('')
  return /^\d+(?:[.,]\d+)?$/.test(v) ? '<num>' : v
}
const BUCKETS = [2, 4, 6, 9, 13, 18, 25, 35]
// Spoken topic changes always start a sentence, even in unpunctuated captions.
const STRONG_TRANSITION =
  /^(?:(?:okay|ok|alright|all right|so|and|right)\s+)*(?:now\s+)?(?:(?:let's|let us)\s+(?:now\s+)?(?:move on|turn|switch|talk|look|start|begin|go on|get)|(?:we(?:'ll| will)|i(?:'ll| will)|we're going to|i'm going to)\s+(?:now\s+)?(?:move on|turn|switch)|moving on|(?:the\s+)?next topic|on to the next)\b/i
function transitionAt(ws, i) {
  if (!/^(?:okay|ok|alright|all|so|and|right|now|let's|let|we'll|we|i'll|i|i'm|we're|moving|the|next|on)$/.test(ws[i])) return false
  return STRONG_TRANSITION.test(ws.slice(i, i + 7).join(' '))
}
export function learnedSplit(words, model = boundary, { timing = true, bias = 0.6, min = 4 } = {}) {
  const ws = words.map((t) => normWord(t.w) || '-')
  const W = model.weights
  const max = model.maxLength || 45
  // Word-context score for a break before word i, without the length term.
  const z = ws.map((n1, i) => {
    if (!i) return -Infinity
    const p1 = ws[i - 1],
      p2 = i >= 2 ? ws[i - 2] : '<s>',
      n2 = i + 1 < ws.length ? ws[i + 1] : '</s>'
    let v =
      (W.b || 0) + (W['p:' + p1] || 0) + (W['n:' + n1] || 0) + (W['p2:' + p2] || 0) + (W['n2:' + n2] || 0) +
      (W['pn:' + p1 + ' ' + n1] || 0) + (W['pp:' + p2 + ' ' + p1] || 0) + (W['nn:' + n1 + ' ' + n2] || 0)
    if (timing) {
      const t = words[i]
      if (t.gap >= 1.2) v += 2
      else if (t.gap >= 0.6) v += 0.8
      if (/[.!?।]["')\]]?$/.test(words[i - 1].w)) v += 3
    }
    // Break before "okay so now let's move on to..." but not inside it.
    if (transitionAt(ws, i) && !transitionAt(ws, i - 1) && !(i >= 2 && transitionAt(ws, i - 2))) v += 5
    return v
  })
  const cuts = []
  let start = 0
  for (let i = 1; i < words.length; i++) {
    const since = i - start
    let b = BUCKETS.findIndex((e) => since <= e)
    if (b < 0) b = 9
    if (since >= min && z[i] + (W['L:' + b] || 0) > model.threshold + bias) {
      cuts.push(i)
      start = i
    } else if (since >= max) {
      let best = start + min
      for (let j = start + min; j <= i; j++) if (z[j] > z[best]) best = j
      cuts.push(best)
      start = best
    }
  }
  const out = []
  let prev = 0
  for (const c of [...cuts, words.length]) {
    if (c > prev) out.push(words.slice(prev, c))
    prev = c
  }
  return out
}
export function softSplit(words, min, max) {
  if (boundary && words.length) return learnedSplit(words)
  const out = []
  let cur = []
  for (let i = 0; i < words.length; i++) {
    const t = words[i]
    if (cur.length >= min) {
      const w = lower(t.w).replace(/[^\p{L}']/gu, '')
      const pair = lower(t.w + ' ' + (words[i + 1]?.w || '')).replace(/[^\p{L}' ]/gu, '')
      const prev = lower(cur.at(-1).w).replace(/[^\p{L}']/gu, '')
      const after = lower(words[i + 1]?.w || '').replace(/[^\p{L}']/gu, '')
      let score = (STARTERS.get(w) || 0) + (PAIRS.test(pair) ? 2 : 0)
      if ((w === 'and' || w === 'but') && /^(?:so|then|now|that's|this|these|we|i|you|if|here|there|we're|i'm|it's|what|when)$/.test(after)) score += 2.2
      if (w === 'so' && /^(?:much|many|far|that|called|on|long|well|forth|to|big|small|important|fast|slow|good|bad)$/.test(after)) score -= 2.4
      if (w === 'so' && (prev === 'and' || prev === 'but')) score -= 3
      if (transitionAt(words.map((x) => lower(x.w).replace(/[^\p{L}']/gu, '')), i)) score += 4
      if (t.gap >= 1.2) score += 2.5
      else if (t.gap >= 0.6) score += 1
      if (t.cueStart) score += 0.5
      if (/[,;:]$/.test(cur.at(-1).w)) score += 0.6
      if (/^[A-Z]/.test(t.w) && t.w !== 'I' && !/^[A-Z]{2,}/.test(t.w)) score += 0.4
      if (ENDERS.has(prev)) score -= 3
      const threshold = 2.7 - (2.5 * (cur.length - min)) / (max - min)
      if (score >= threshold || cur.length >= max) {
        out.push(cur)
        cur = []
      }
    }
    cur.push(t)
  }
  if (cur.length) {
    if (out.length && cur.length < 4) out.at(-1).push(...cur)
    else out.push(cur)
  }
  return out
}
const ACRONYMS = new Set('dna rna mrna trna rrna atp adp amp gtp gdp gmp imp utp ctp nad nadh nadp nadph fad fadh fadh2 co2 h2o o2 h2 ph pcr cpu gpu ram rom api sql html css http https url usb ai ml nlp llm cnn rnn gdp gnp usa uk eu un who nasa mit ucla uc ibm cd ii iii iv vi vii viii ix xi xii pde ode fft svd pca dft cmos led lcd ac dc emf rms mri ct ecg eeg hiv aids covid'.split(' '))
function fixCase(s, wasLower) {
  if (!wasLower) return s
  return s
    .replace(/\b[a-z][a-z0-9]{1,5}\b/g, (w) => (ACRONYMS.has(w) ? w.toUpperCase().replace(/^(M|T|R)RNA$/, (m) => m[0].toLowerCase() + 'RNA') : w))
    .replace(/\bi\b(?=[\s',.!?]|$)/g, 'I')
    .replace(/\bi'(m|ll|ve|d)\b/g, "I'$1")
}

// Remove rolling-caption overlap (each caption repeats the tail of the previous).
function unroll(cues) {
  const out = []
  const last = new Map()
  for (const cue of cues) {
    if (!cue || typeof cue.text !== 'string' || !cue.text.trim()) continue
    if (cue.slide) {
      out.push(cue)
      continue
    }
    const key = cue.source || ''
    const previous = last.get(key) || []
    const words = cue.text.trim().split(/\s+/)
    let n = Math.min(previous.length, words.length)
    while (n && previous.slice(-n).join(' ') !== words.slice(0, n).join(' ')) n--
    last.set(key, words)
    const text = words.slice(n).join(' ')
    if (text) out.push({ ...cue, text })
  }
  return out
}

// ---------------------------------------------------------------- sentences
// One vocabulary (with its reading caches) per lecture, so a live session that
// re-reads the lecture every few seconds only does new work for new speech.
let vocabCache = null
function sharedVocab(slides, speech) {
  const board = slides.flatMap((sl) => sl.text.match(/[A-Za-z][A-Za-z-]{1,}/g) || [])
  const heard = speech.flatMap((c) => c.text.match(/[A-Za-z][A-Za-z-]{2,}/g) || []).filter((w) => !hindiShare([w]))
  const key = speech[0]?.text + '|' + speech[0]?.time
  if (!vocabCache || vocabCache.key !== key || vocabCache.general !== englishWords()) {
    vocabCache = { key, general: englishWords(), seen: new Set(), vocab: makeVocab({ general: englishWords() }) }
  }
  // New board or English words join the existing vocabulary.
  let added = false
  for (const w of [...board, ...heard])
    if (!vocabCache.seen.has(w)) {
      vocabCache.seen.add(w)
      vocabCache.vocab.add(w, 2)
      added = true
    }
  // A new word can change how Devanagari words read: start those caches again.
  if (added) {
    vocabCache.vocab.words.clear()
    vocabCache.vocab.scores.clear()
  }
  return vocabCache.vocab
}
export function sentencesOf(cues, { mixed = false } = {}) {
  const sorted = cues
    .filter((c) => c && typeof c.text === 'string')
    .map((c, i) => ({ ...c, time: Number.isFinite(c.time) ? c.time : 0, i }))
    .sort((a, b) => a.time - b.time || a.i - b.i)
  const speech = unroll(sorted.filter((c) => !c.slide))
  const slides = sorted.filter((c) => c.slide)
  // Hindi is handled below, sentence by sentence; here only small talk is removed.
  const { ready } = prepare(speech, true)
  let skipped = 0
  // Words for recovering English loanwords spoken in Hindi: the board first, then
  // English heard in this lecture, then the English vocabulary we ship.
  const vocab = sharedVocab(slides, speech)
  void makeVocab({
    board: slides.flatMap((sl) => sl.text.match(/[A-Za-z][A-Za-z-]{1,}/g) || []),
    heard: speech.flatMap((c) => c.text.match(/[A-Za-z][A-Za-z-]{2,}/g) || []).filter((w) => !hindiShare([w])),
    general: englishWords(),
  })
  const lowerCase = ready.length > 0 && ready.every((c) => c.text === c.text.toLowerCase())
  // Token stream with interpolated times.
  const words = []
  let speaker = ''
  ready.forEach((cue, k) => {
    const next = ready[k + 1]
    for (const [li, line] of cue.text.split('\n').entries()) {
      let text = line
      const label = text.match(SPEAKER)
      if (label && (/^[A-Z]/.test(label[1]) || label[1] === label[1].toUpperCase())) {
        speaker = label[1].toUpperCase()
        text = text.slice(label[0].length)
      }
      // Speaker labels can appear anywhere in a caption line ("... PROFESSOR: So ...").
      const parts = []
      const turnAt = new Map()
      for (const w of text.trim().split(/\s+/).filter(Boolean)) {
        if (/^[A-Z][A-Z'.-]{1,20}:$/.test(w)) turnAt.set(parts.length, w.slice(0, -1))
        else parts.push(w)
      }
      const span =
        next && next.time > cue.time ? Math.min(next.time - cue.time, parts.length * 0.6 + 0.5) : parts.length * 0.4
      const prevEnd = words.length ? words.at(-1).end : cue.time
      parts.forEach((w, j) => {
        let turnHere = j === 0 && !!label
        if (turnAt.has(j)) {
          speaker = turnAt.get(j).toUpperCase()
          turnHere = true
        }
        const time = cue.time + (span * j) / Math.max(1, parts.length)
        words.push({
          w,
          time,
          end: cue.time + (span * (j + 1)) / Math.max(1, parts.length),
          gap: j === 0 ? Math.max(0, cue.time - prevEnd) : 0,
          cueStart: j === 0 || li > 0,
          source: cue.source || '',
          experimental: !!cue.experimental,
          speaker,
          // A speaker change is always a sentence boundary.
          turn: turnHere,
        })
      })
    }
  })
  // Split into turns first, then into sentences.
  const turns = []
  for (const t of words) {
    if (!turns.length || t.turn) turns.push([])
    turns.at(-1).push(t)
  }
  // An audience turn rarely runs long. Hand the rest back to the lecturer.
  for (let k = 0; k < turns.length; k++) {
    const turn = turns[k]
    if (AUDIENCE.test(turn[0].speaker || '') && turn.length > 60) {
      const rest = turn.splice(60)
      for (const t of rest) t.speaker = 'LECTURER'
      rest[0].turn = true
      turns.splice(k + 1, 0, rest)
    }
  }
  const out = []
  for (const turn of turns) {
    const hindiTurn = !mixed && hindiShare(turn.map((t) => t.w)) >= 0.25
    for (const group of hindiTurn ? segmentHindi(turn, vocab) : splitWords(turn)) {
      const raw = fixCase(group.map((t) => t.w).join(' '), lowerCase)
      if (BOILERPLATE.test(raw)) continue
      // Hindi or Hinglish speech: write it as an English note, or keep it in the transcript only.
      if (hindiTurn || (!mixed && hindiShare(group.map((t) => t.w)) >= 0.3)) {
        const said = raw.replace(/\s+/g, ' ').trim()
        const h = hinglishNote(said, vocab) || {}
        const base = {
          time: group[0].time,
          end: group.at(-1).end,
          source: group[0].source,
          experimental: group.some((t) => t.experimental),
          audience: AUDIENCE.test(group[0].speaker || ''),
        }
        if (h.text) {
          out.push({ ...base, text: h.text, spoken: said, stressed: h.stressed, hindi: true, hkind: h.kind, term: h.term, from: h.from, to: h.to, announce: h.announce, transition: h.transition })
        } else if (h.stressed && out.at(-1)?.hindi && out.at(-1).text) {
          // "yeh important hai, exam mein aata hai" points back at the last note.
          out.at(-1).stressed = true
          out.at(-1).spoken += ' ' + said
        } else if (h.announce || h.transition) {
          // An announced topic opens a new part even when it carries no note.
          out.push({ ...base, text: '', spoken: said, hindi: true, announce: h.announce, transition: true, silent: true })
        } else {
          skipped++
          const prev = out.at(-1)
          if (prev && prev.hindi) prev.spoken += ' ' + said
          else out.push({ ...base, text: '', spoken: said, hindi: true, silent: true })
        }
        continue
      }
      const said = clean(polish(raw))
      if (!said || !/[\p{L}\p{N}]/u.test(said)) continue
      const { text, stressed } = condense(said)
      if (!text) continue
      const spoken = said.charAt(0).toUpperCase() + said.slice(1) + (/[.!?।]$/.test(said) ? '' : '.')
      out.push({
        text,
        spoken,
        time: group[0].time,
        end: group.at(-1).end,
        source: group[0].source,
        experimental: group.some((t) => t.experimental),
        audience: AUDIENCE.test(group[0].speaker || ''),
        stressed,
      })
    }
  }
  const slideCues = []
  let lastSlide = ''
  for (const s of slides) {
    const text = s.text.trim()
    if (!text || text === lastSlide) continue
    lastSlide = text
    slideCues.push({ time: s.time, text, source: s.source || 'Slide', scan: s.source === 'Slide scan' })
  }
  // Slides only (no speech or captions): the slide lines are the lecture.
  if (out.reduce((a, s) => a + s.text.split(/\s+/).length, 0) < 20 && slideCues.length) {
    const seen = new Set()
    for (const slide of slideCues)
      for (const line of slide.text.split(/\n+/).map((l) => l.trim())) {
        if (!/[\p{L}]{2}/u.test(line) || seen.has(line)) continue
        seen.add(line)
        const text = /[.!?:]$/.test(line) ? line : line + '.'
        out.push({ text, spoken: text, time: slide.time, end: slide.time + 2, source: slide.source, experimental: false, audience: false, stressed: false, slide: true, scan: slide.scan })
      }
    out.sort((a, b) => a.time - b.time)
  }
  return { sentences: out, slides: slideCues, skipped, timed: new Set(sorted.map((c) => c.time)).size > 1 }
}

// ---------------------------------------------------------------- features
const LOGISTICS =
  /\b(homework|problem sets?|p-?sets?|assignment|due (?:on|next|this|by|date)|deadline|office hours|recitation|midterm|final exam|quiz (?:on|next|this)|syllabus|grading|grades?|reading for|read chapter|chapter \d+ (?:for|before)|lab report|submit|canvas|piazza|stellar|next (?:week|lecture|class|time) we|last (?:time|lecture|class) we|announcement)\b/i
const QUESTION_START = /^(?:what|why|how|which|when|where|who|is|are|does|do|can|could|would|should|will)\b/i
const TRANSITION =
  /^(?:(?:so|okay|ok|alright|all right|now|and)[, ]+)*(?:let's|let us|we(?:'ll| will| are going to|'re going to| want to)|i(?:'ll| will| want to|'d like to| am going to|'m going to)) (?:now )?(?:move on|turn|switch|go on|go back|talk|look|start|begin|discuss|consider|get|focus|come|introduce|define|derive|prove|review|continue)\b|^(?:(?:so|okay|now)[, ]+)*(?:the )?next (?:topic|thing|section|part|question|example|idea|concept|step)\b|^(?:moving on|part (?:two|three|four|\d)|the (?:first|second|third|last|final) (?:topic|part|thing|section|question))\b/i
const EXAMPLE_START = /^(?:for (?:example|instance)|suppose|imagine|consider|let's say|let us say|say we|take (?:a|the|an) |as an example|here's an example|e\.g\.)/i
function featurize(sentences) {
  for (const s of sentences) {
    s.terms = contentTerms(s.text)
    s.words = tokens(s.text).length
    s.kind = classify(s.text)
    s.question =
      (/\?$/.test(s.spoken) && QUESTION_START.test(s.text)) ||
      /^(?:(?:so|and|now|okay|once [\w ]{3,30}?)\s+)?(?:where|what|how|why|which|who) (?:does|do|is|are|can|could|would|did|will|should|happens)\b/i.test(s.text) ||
      /^(?:can|could|do|does|is|are|should|would|will) (?:we|you|it|they|this|that|there)\b/i.test(s.text) ||
      /\b(?:where|what|how|why) (?:does|do|is|are|can) (?:it|this|that|they|we) (?:go|do|work|happen|mean|look like)\.$/i.test(s.text)
    s.logistics = LOGISTICS.test(s.text) && s.words < 45
    if (s.question || /^(?:what|how|why|which)\b/i.test(s.text)) s.stressed = false
    s.transition = s.transition || TRANSITION.test(s.spoken.replace(/^[^\p{L}]+/u, ''))
    s.example = EXAMPLE_START.test(s.text) || s.kind === 'Examples'
    s.definition = s.hkind === 'definition' && s.term ? { term: s.term, meaning: s.text } : s.hindi ? null : definitionOf(s.text)
    s.formula = formulaOf(s.text)
  }
}
const BAD_TERM = /^(?:it|this|that|these|those|there|here|what|which|who|he|she|they|we|you|i|one|something|everything|the (?:thing|idea|point|answer|question|reason|first|second|other|same|next|last|way|problem|goal|result))\b/i
function goodTerm(term) {
  if (!term) return null
  const abbreviation = term.match(/^([A-Z][A-Z0-9-]{1,7}),? (?:for|or|short for|which stands for) (.+)$/)
  if (abbreviation) term = abbreviation[1] + ' (' + abbreviation[2] + ')'
  term = term.replace(/^(?:a|an|the|so|and|now|basically|essentially|well|then)\s+/i, '').replace(/[,:;]$/, '').trim()
  if (/[,;:!?"“”]|\b(?:oh|ah|um|uh|yeah|okay|ok|sorry|well|think|say|said|next step|first step|last step|thing)\b/i.test(term)) return null
  const n = tokens(term).length
  if (n < 1 || n > (/\(/.test(term) ? 8 : 4) || term.length > 60 || BAD_TERM.test(term) || /^\d+$/.test(term)) return null
  if (!contentTerms(term).length) return null
  return term
}
function definitionOf(s) {
  let m = s.match(/^(.{2,60}?),? (?:is defined as|is called|refers to|means|is known as|stands for|is what we call|is the name for) (.{6,})$/i)
  if (m && goodTerm(m[1])) return { term: goodTerm(m[1]), meaning: m[2].replace(/[.!]$/, '') }
  m = s.match(/^(?:we |people |physicists |chemists |biologists |mathematicians )?(?:call|define|name) (?:this|that|it|these|them)(?: thing| quantity| process)? (?:as )?(?:the |a |an )?["“']?([^,."”']{2,40})["”']?(?:[,.]|$)/i)
  if (m && goodTerm(m[1])) return { term: goodTerm(m[1]), meaning: null }
  m = s.match(/^(.{6,140}?),? (?:which |and this |this |that )?(?:is |are )?(?:called|known as|termed) (?:the |a |an )?["“']?([^,."”']{2,40}?)["”']?[.,]?$/i)
  if (m && goodTerm(m[2])) return { term: goodTerm(m[2]), meaning: m[1] }
  m = s.match(/^(?:an? |the )?([\p{L}][\p{L} -]{1,38}?) (?:is|are) (?:a|an|the) (?:kind|type|form|measure|set|process|property|quantity|way|unit|rate|number|function|state|method|group|class|collection|region|molecule|protein|particle|force|law|principle|theorem|study|branch|ratio|sum|product) (?:of|in|for|that|which|where|by|with) .{6,}$/iu)
  if (m && goodTerm(m[1])) return { term: goodTerm(m[1]), meaning: s.replace(/[.!]$/, '').slice(m[0].indexOf(' ' + (s.match(/ (?:is|are) /)?.[0].trim() || 'is') + ' ')) }
  // General "An X is a Y of/that ..." definitions with a short subject.
  m = s.match(/^(?:an? |the )?([\p{L}][\p{L}-]*(?: [\p{L}][\p{L}-]*){0,2}) (?:is|are) (?:a|an) ((?:[\p{L}-]+ ){1,3})(?:of|that|which|where|in|for|used|with|by|whose|made)\b.{6,}$/iu)
  if (
    m &&
    tokens(s).length <= 32 &&
    goodTerm(m[1]) &&
    !/^(?:good|great|bad|big|little|nice|very|really|lot|bit|way|example|kind|sort|thing|problem|question|reason|case|point|part|number of)\b/i.test(m[2])
  )
    return { term: goodTerm(m[1]), meaning: s.replace(/[.!]$/, '') }
  const subject = subjectOf(s)
  if (subject && goodTerm(subject) && /(?:means|is defined as|refers to)/i.test(s)) return { term: goodTerm(subject), meaning: null }
  return null
}
// Spoken formulas run into the next clause ("p = pa then pa = p0 right").
const trimFormula = (f) => f.split(/ (?:then|which|right|so|and then|where|because|okay|ok|that's|this is|and that)\b/i)[0].trim()
function formulaOf(s) {
  const NUMBER_WORD = /^(?:to )?(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|a half|half)$/i
  if (/[=≈≤≥∝∫∑∂]/u.test(s)) {
    const m = s.match(/((?:[^,;:?!.]|\.(?=\d))(?:[^,;:?!.]|\.(?=\S)){0,48}?[=≈≤≥∝](?:[^,;?!.]|\.(?=\S)){1,80})/u)
    if (m && /[\p{L}\d]/u.test(m[1])) {
      const [l, r] = m[1].split(/[=≈≤≥∝]/)
      if (tokens(l).length <= 6 && r && r.trim() && !NUMBER_WORD.test(r.trim())) return trimFormula(m[1])
    }
  }
  const m = s.match(/(?:^|\s)((?:[A-Za-zΔΣαβγδεθλμνπρστφωΩ][\w₀-₉]{0,2}|delta [A-Za-z]\w{0,2}|d\w{1,4}\/d\w{1,3}) (?:equals|is equal to|is proportional to) (?:[^,;?!.]|\.(?=\S)){1,60})/)
  if (!m) return null
  const rhs = m[1].split(/ (?:equals|is equal to|is proportional to) /)[1] || ''
  if (NUMBER_WORD.test(rhs.trim()) || /^(?:the|a|an|that|this|it)\b/i.test(rhs.trim()) || tokens(rhs).length > 12) return null
  if (/^(?:a|I|is|in|on|at|to|we|so|or|as|if|it)$/i.test(m[1].split(' ')[0])) return null
  return trimFormula(m[1])
    .replace(/ is proportional to /g, ' ∝ ')
    .replace(/ (?:equals|is equal to) /g, ' = ')
    .replace(/ squared\b/g, '²')
    .replace(/ cubed\b/g, '³')
    .replace(/ times /g, ' × ')
    .replace(/ divided by /g, ' / ')
    .replace(/[.]$/, '')
}

// ---------------------------------------------------------------- vectors
function idfOf(docs) {
  const df = new Map()
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1)
  const n = docs.length
  return (t) => Math.log(1 + n / (df.get(t) || 1))
}
function vec(terms, idf) {
  const v = new Map()
  for (const t of terms) v.set(t, (v.get(t) || 0) + 1)
  if (idf) for (const [t, n] of v) v.set(t, n * idf(t))
  return v
}
function cos(a, b) {
  if (!a.size || !b.size) return 0
  let dot = 0,
    na = 0,
    nb = 0
  for (const [t, x] of a) {
    na += x * x
    const y = b.get(t)
    if (y) dot += x * y
  }
  for (const y of b.values()) nb += y * y
  return dot / Math.sqrt(na * nb)
}
function addInto(v, terms, sign = 1) {
  for (const t of terms) {
    const n = (v.get(t) || 0) + sign
    if (n) v.set(t, n)
    else v.delete(t)
  }
}

// ---------------------------------------------------------------- topic segmentation
// TextTiling-style lexical cohesion with transition and slide cues. Section
// size adapts to the lecture so a 5 minute clip and a 3 hour class both read well.
export function segment(sentences, { targetWords = 800, slides = [], minWords } = {}) {
  const n = sentences.length
  const total = sentences.reduce((a, s) => a + s.words, 0)
  if (n < 12 || total < targetWords * 1.4) return [[0, n]]
  const window = Math.max(80, Math.min(220, targetWords / 4))
  minWords = minWords ?? Math.max(220, targetWords * 0.45)
  const depthAt = new Array(n).fill(0)
  const sim = new Array(n).fill(0)
  // Sliding windows by word count.
  for (let g = 1; g < n; g++) {
    const left = new Map(),
      right = new Map()
    for (let i = g - 1, w = 0; i >= 0 && w < window; i--) {
      addInto(left, sentences[i].terms)
      w += sentences[i].words
    }
    for (let i = g, w = 0; i < n && w < window; i++) {
      addInto(right, sentences[i].terms)
      w += sentences[i].words
    }
    sim[g] = cos(left, right)
  }
  const smooth = sim.map((_, g) => (g ? (sim[Math.max(1, g - 1)] + sim[g] * 2 + sim[Math.min(n - 1, g + 1)]) / 4 : 0))
  for (let g = 1; g < n; g++) {
    let l = smooth[g],
      r = smooth[g]
    for (let i = g - 1; i >= 1 && smooth[i] >= l; i--) l = smooth[i]
    for (let i = g + 1; i < n && smooth[i] >= r; i++) r = smooth[i]
    depthAt[g] = l - smooth[g] + (r - smooth[g])
  }
  const slideTimes = slides.map((s) => s.time)
  for (let g = 1; g < n; g++) {
    const s = sentences[g]
    if (s.transition) depthAt[g] += 0.22
    if (sentences[g - 1].question === false && s.question && /^(?:so |now )?(?:what|how|why) (?:is|are|do|does|happens)/i.test(s.text)) depthAt[g] += 0.05
    if (slideTimes.some((t) => t > sentences[g - 1].time && t <= s.time + 2)) depthAt[g] += 0.12
    if (s.time - sentences[g - 1].end > 20) depthAt[g] += 0.3
  }
  const cum = [0]
  for (const s of sentences) cum.push(cum.at(-1) + s.words)
  const want = Math.max(1, Math.round(total / targetWords)) - 1
  const order = [...depthAt.keys()].filter((g) => g > 0).sort((a, b) => depthAt[b] - depthAt[a])
  const mean = depthAt.reduce((a, b) => a + b, 0) / n
  const chosen = []
  for (const g of order) {
    if (chosen.length >= want) break
    if (depthAt[g] < mean * 0.6) break
    if (cum[g] < minWords || total - cum[g] < minWords) continue
    if (chosen.some((c) => Math.abs(cum[c] - cum[g]) < minWords)) continue
    chosen.push(g)
  }
  // Announced topic changes get their own section when there is room.
  for (let g = 1; g < n; g++) {
    if (!sentences[g].transition || chosen.includes(g)) continue
    if (cum[g] < minWords * 0.8 || total - cum[g] < minWords * 0.8) continue
    if (chosen.some((c) => Math.abs(cum[c] - cum[g]) < minWords * 0.8)) continue
    if (depthAt[g] < mean) continue
    chosen.push(g)
  }
  chosen.sort((a, b) => a - b)
  // Never leave a section much longer than the target.
  let bounds = [0, ...chosen, n]
  for (let pass = 0; pass < 6; pass++) {
    let changed = false
    const next = [bounds[0]]
    for (let k = 1; k < bounds.length; k++) {
      const a = bounds[k - 1],
        b = bounds[k]
      if (cum[b] - cum[a] > targetWords * 2.2) {
        let best = -1
        for (let g = a + 1; g < b; g++) {
          if (cum[g] - cum[a] < minWords || cum[b] - cum[g] < minWords) continue
          if (best < 0 || depthAt[g] > depthAt[best]) best = g
        }
        if (best > 0) {
          next.push(best)
          changed = true
        }
      }
      next.push(b)
    }
    bounds = next
    if (!changed) break
  }
  // A spoken transition ("now let's move on to...") opens the new topic.
  bounds = bounds.map((b, k) => {
    if (k === 0 || k === bounds.length - 1) return b
    for (const d of [0, -1, 1, -2, 2]) {
      const g = b + d
      if (g > bounds[k - 1] && g < bounds[k + 1] && sentences[g]?.transition) return g
    }
    return b
  })
  const out = []
  for (let k = 1; k < bounds.length; k++) if (bounds[k] > bounds[k - 1]) out.push([bounds[k - 1], bounds[k]])
  return out
}

// ---------------------------------------------------------------- phrases
const INNER_STOP = new Set('and or but is are was were that which we you i this these those it its they them he she his her our your my their not be been has have had do does did can will would should so very there here what who'.split(' '))
function phrasesOf(sentences) {
  // Candidate n-grams (1-3 words) bounded by content words.
  const counts = new Map()
  const surface = new Map()
  sentences.forEach((s, si) => {
    if (s.audience) return
    const ws = tokens(s.text)
    for (let i = 0; i < ws.length; i++) {
      for (let len = 1; len <= 3 && i + len <= ws.length; len++) {
        const part = ws.slice(i, i + len)
        const first = lower(part[0]),
          last = lower(part.at(-1))
        if (STOP.has(first) || STOP.has(last) || first.length < 3 || last.length < 3) continue
        if (part.some((w) => /^\d+$/.test(w))) continue
        if (len > 1 && part.slice(1, -1).some((w) => INNER_STOP.has(lower(w)))) continue
        const key = part.map(stem).join(' ')
        const c = counts.get(key) || { n: 0, sentences: new Set(), len }
        c.n++
        c.sentences.add(si)
        counts.set(key, c)
        const label = part.join(' ')
        const forms = surface.get(key) || new Map()
        forms.set(label, (forms.get(label) || 0) + 1)
        surface.set(key, forms)
      }
    }
  })
  const label = (key) => {
    const forms = [...surface.get(key).entries()].sort((a, b) => b[1] - a[1])
    // Prefer a lower-case reading unless the term is always capitalised.
    const lowerForm = forms.find(([f]) => f === f.toLowerCase())
    return (lowerForm && lowerForm[1] * 3 >= forms[0][1] ? lowerForm : forms[0])[0]
  }
  return { counts, label }
}
function topPhrases(sentences, idf, limit = 10, minCount = 2) {
  const { counts, label } = phrasesOf(sentences)
  const scored = []
  for (const [key, c] of counts) {
    if (c.n < (c.len === 1 ? minCount + 1 : minCount)) continue
    const parts = key.split(' ')
    const weight = parts.reduce((a, p) => a + (idf ? idf(p) : 1), 0) / parts.length
    scored.push({ key, n: c.n, score: c.n * (1 + 0.6 * (c.len - 1)) * weight, len: c.len, label: label(key) })
  }
  scored.sort((a, b) => b.score - a.score)
  const out = []
  for (const p of scored) {
    if (out.length >= limit) break
    // Skip phrases contained in, or containing, a stronger chosen phrase.
    if (out.some((q) => (' ' + q.key + ' ').includes(' ' + p.key + ' ') && q.n >= p.n * 0.6)) continue
    const absorbed = out.findIndex((q) => (' ' + p.key + ' ').includes(' ' + q.key + ' ') && p.n >= q.n * 0.6)
    if (absorbed >= 0) out.splice(absorbed, 1)
    out.push(p)
  }
  return out
}
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'in', 'on', 'to', 'for', 'with', 'vs', 'at', 'by'])
export function titleCase(s) {
  return s
    .split(' ')
    .map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

// ---------------------------------------------------------------- titles
const ANNOUNCE_VERB =
  '(?:talking|talk|looking|look|discussing|discuss|learning|learn|studying|study|covering|cover|introducing|introduce|focusing|focus|thinking|think|working|work|defining|define|deriving|derive|reviewing|review|exploring|explore|examining|examine)'
const ANNOUNCE = new RegExp(
  "(?:^|\\b)(?:today|now|next|this (?:lecture|class|video|session|time)|in this (?:lecture|class|video|session))?[, ]*" +
    "(?:we(?:'re| are)? (?:going to|gonna|will|'ll)|we want to|i(?:'m| am)? (?:going to|gonna|will|'ll)|i want to|i'd like to|let's|let us|we need to|(?<=\\b(?:today|lecture|class|video|session),? )we)(?: now)?(?: briefly| quickly)? " +
    '(?:(?:start|begin|continue|go on|move on|turn|switch|get|come|go back|jump)(?: (?:on|to|onto|with|by|over|back|into))?(?: (?:to|with))?(?: ' + ANNOUNCE_VERB + '(?: (?:about|at|on|over|through|into|to|with))?)?' +
    '|' + ANNOUNCE_VERB + '(?: (?:about|at|on|over|through|into|to|with))?) ' +
    "(?:a (?:little )?bit (?:about|more about) |some |the (?:topic|idea|concept|notion|subject) of |what we call |something called |)(.{4,240})$",
  'i',
)
function cutTitle(s) {
  let t = s
    .replace(/[.!?]$/, '')
    .split(/,| (?:and (?:then|how|why|what|see|show|try|look|talk)|which|because|so that|so we|where we|in order|that we|and we|but|as well as|if we|when we|before we|after we)\b/i)[0]
    .replace(/^(?:first|now|next|then|briefly|quickly|a little|a bit|more|also|just)\s+(?:about\s+)?/i, '')
    .replace(/^(?:about|at|on|over|through|into)\s+/i, '')
    .replace(/^(?:a|an|the|this|these|our|some|all the|all of the)\s+/i, '')
  // Captions without punctuation run straight into the next sentence. Stop where a
  // new clause starts: a repeated word, or a determiner or pronoun after a noun.
  const ws = t.split(' ')
  for (let i = 1; i < ws.length; i++) {
    const w = ws[i].toLowerCase(),
      prev = ws[i - 1].toLowerCase()
    const joins = /^(?:of|in|on|for|and|to|with|between|from|by|at|into|about|vs|versus|or)$/.test(prev)
    const earlier = ws.slice(0, i).findIndex((x) => x.toLowerCase() === w && contentTerms(w).length)
    if (earlier >= 0) {
      t = ws.slice(0, earlier + 1).join(' ')
      break
    }
    if (w === prev || (!joins && /^(?:a|an|the|this|these|those|it|we|i|you|they|so|now|okay|ok|which|is|are|was|were|there|here|let's)$/.test(w))) {
      t = ws.slice(0, i).join(' ')
      break
    }
  }
  t = t.replace(/\s+(?:you'll see|we'll see|you will see|we will see|for you|with you|today|now|here|again|first|next|a little|a bit|then|in detail|in more detail)$/i, '').trim()
  const words = t.split(' ')
  if (words.length > 8) t = words.slice(0, 8).join(' ')
  if (!contentTerms(t).length || /^(?:it|this|that|them|you|something|things)\b/i.test(t)) return null
  if (/^(?:what|how|why)\b/i.test(t) && tokens(t).length < 3) return null
  if (tokens(t).length === 1 && /ing$/i.test(t)) return null
  if (tokens(t).length < 1 || t.length < 4) return null
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const SPOKEN_MATH = /\b(?:squared|cubed|bar|hat|dot|prime|sub|root|sqrt|plus|minus|times|over|equals|halves|th power|inverse)\b/i
const ADMIN_TITLE = /\b(?:problem sets?|homework|exam|quiz|midterm|lecture|break|office hours|recitation|syllabus|grade|deadline)\b/i
function recurs(title, sentences, min = 3) {
  const keys = contentTerms(title)
  if (!keys.length) return false
  const counts = new Map()
  for (const s of sentences) for (const t of s.terms || contentTerms(s.text)) counts.set(t, (counts.get(t) || 0) + 1)
  return keys.some((k) => (counts.get(k) || 0) >= min)
}
function announcedTitle(sentences, limit = 12, { today = false } = {}) {
  // Hindi announcements were already read: "aaj ka topic hai X", "ab hum X padhenge".
  for (const s of sentences.slice(0, today ? limit : 4)) {
    if (!s.announce || s.audience) continue
    if (today && s.transition && !/\b(?:aaj|aj|आज)\b/i.test(s.spoken)) continue
    const t = s.announce.replace(/^(?:the|a|an)\s+/i, '')
    if (t.split(' ').length <= 8) return titleCase(t)
  }
  // An explicit "now let's move on to X" near the start names the section.
  if (!today)
    for (const s of sentences.slice(0, 4)) {
      if (!s.transition || s.audience) continue
      const m = s.spoken.match(ANNOUNCE)
      const t = m && cutTitle(m[1])
      if (t && !ADMIN_TITLE.test(t)) return t
    }
  for (const [i, s] of sentences.slice(0, limit).entries()) {
    if (s.audience) continue
    // A transition that opens the section names its topic even if the word is rare.
    const opener = i < 2 && s.transition
    if (today && !/\b(?:today|this (?:lecture|class|video|session|course)|in this (?:lecture|class|video|session))\b/i.test(s.spoken)) continue
    const m = s.spoken.match(ANNOUNCE)
    if (m) {
      const t = cutTitle(m[1])
      if (t && !ADMIN_TITLE.test(t) && (opener || recurs(t, sentences))) return t
    }
    const q = s.spoken.match(/^(?:(?:so|now|okay)[, ]+)*(?:what is|what are|what's|what do we mean by) (?:a |an |the )?([^?]{3,50})\?$/i)
    if (q && goodTerm(q[1]) && recurs(q[1], sentences, 4)) return 'What ' + (/ are$|s$/i.test(q[1]) ? 'are ' : 'is ') + q[1] + '?'
  }
  return null
}
function slideTitle(slide) {
  const line = slide.text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /[\p{L}]{3}/u.test(l))
  if (!line) return null
  const n = tokens(line).length
  if (n < 1 || n > 10 || line.length > 70) return null
  return line.replace(/[.:]$/, '')
}

// ---------------------------------------------------------------- per-section analysis
function score(sec, idf) {
  const pool = sec.sentences.filter((s) => !s.audience && !s.logistics)
  const centroid = new Map()
  for (const s of pool) for (const [t, x] of vec(s.terms, idf)) centroid.set(t, (centroid.get(t) || 0) + x)
  const phraseKeys = new Set(sec.phrases.slice(0, 5).flatMap((p) => p.key.split(' ')))
  for (const s of sec.sentences) {
    const v = vec(s.terms, idf)
    let value = cos(v, centroid)
    value += 0.05 * Math.min(4, s.terms.filter((t) => phraseKeys.has(t)).length)
    if (s.definition) value += 0.3
    if (s.formula) value += 0.18
    if (s.stressed) value += 0.35
    if (s.kind === 'Causes & effects') value += 0.1
    if (s.kind === 'Exceptions & cautions') value += 0.06
    value += quality(s)
    if (/^(?:it|this|that|they|these|those|he|she|which)\b/i.test(s.text) && s.words < 14) value -= 0.12
    if (/\b(?:I don't know|anyway|whatever|blah|let me see|where was I|can you see|is that clear|any questions)\b/i.test(s.text)) value -= 0.4
    if (/^(?:let's|let me|we'll|we will|I'll|I will|we're going to|I'm going to)\b/i.test(s.text)) value -= 0.18
    if (s.audience || s.logistics) value = -9
    s.score = value
  }
}
const DEIXIS = /\b(?:here|over there|right there|this (?:one|guy|thing|picture|diagram|plot|graph|drawing|figure|side|part)|these (?:guys|ones)|look at|looking at|draw|drew|drawn|drawing|board|blackboard|erase|eraser|slide|this way|like this|like that)\b/gi
const HEDGE = /\b(?:I think|I guess|I suppose|maybe|perhaps|kind of|sort of|stupid|honestly|whatever|anyway|I don't know|I don't remember|sorry|oops|let me see|where was I|can you (?:all )?(?:see|hear|read)|is that clear|any questions|does that make sense|makes sense)\b/gi
const FRAGMENT_START = /^(?:to|of|with|from|for|by|that|which|than|as|or|and|but|because|whereas|while|then|into|onto|at|in|on|is|are|was|were|it's|its|so)\b/i
export function quality(s) {
  let q = 0
  const n = s.words
  if (n < 6) q -= 0.5
  else if (n < 9) q -= 0.15
  else if (n <= 30) q += 0.08
  else if (n <= 40) q -= 0.08
  else q -= 0.3
  q -= Math.min(0.45, 0.13 * (s.text.match(DEIXIS) || []).length)
  q -= Math.min(0.45, 0.16 * (s.text.match(HEDGE) || []).length)
  if ((s.text.match(/\b(?:I|my|me|I'm|I've|I'll)\b/g) || []).length >= 2) q -= 0.15
  if (/^(?:when I was|my (?:students|wife|husband|kids|son|daughter|friend)|when he was|he was|she was)\b/i.test(s.text)) q -= 0.3
  if (FRAGMENT_START.test(s.text)) q -= 0.3
  if (/\b(?:the|a|an|of|to|and|is|are|in|for|with|that|which|this|so|we)\.$/i.test(s.text)) q -= 0.3
  if (/ — /.test(s.text)) q -= 0.08
  if (/\b(?:talk about|talked about|talking about|going to (?:talk|discuss|look|cover|show)|we will (?:talk|discuss|look)|remind you|I'd like to|let me|we'll see|next time|last time|today)\b/i.test(s.text)) q -= 0.25
  if (s.question) q -= 0.35
  if (/^[\p{Lu}][\p{L}\s-]{2,40} (?:is|are|was|were|has|have|can|will|requires?|produces?|depends?|equals?|means|causes?) /u.test(s.text) && !/^(?:It|This|That|These|Those|There|He|She|They|We|You|I)\b/.test(s.text)) q += 0.1
  return q
}
function pick(sentences, k, idf, key = 'score') {
  const pool = sentences.filter((s) => s[key] > -1).sort((a, b) => b[key] - a[key])
  const chosen = []
  const vecs = new Map(pool.map((s) => [s, vec(s.terms, idf)]))
  while (chosen.length < k && pool.length) {
    let best = null,
      bestValue = -Infinity
    for (const s of pool.slice(0, 60)) {
      const redundancy = chosen.reduce((m, c) => Math.max(m, cos(vecs.get(s), vecs.get(c))), 0)
      if (redundancy > 0.75) continue
      const value = 0.72 * s[key] - 0.5 * redundancy
      if (value > bestValue) {
        bestValue = value
        best = s
      }
    }
    if (!best || best[key] < -0.2) break
    chosen.push(best)
    pool.splice(pool.indexOf(best), 1)
  }
  return chosen.sort((a, b) => a.time - b.time)
}
// A cause or effect worth drawing: a real clause about the subject, not talk about the lecture.
function goodClause(c) {
  const t = c.trim()
  if (tokens(t).length < 2 || tokens(t).length > 18) return false
  if (/^(?:i|we|you|it's|that's|this|that|so|and|but|one|let's)\b/i.test(t)) return false
  if (/\b(?:talk|remind|lecture|today|discuss|simple to understand|I'd|I'll|let me|you know|kind of)\b/i.test(t)) return false
  return contentTerms(t).length >= 1
}
// The meaning of a defined term, in note form: "Photosynthesis: plants convert light → chemical energy".
function definitionNote(s) {
  const r = s.note || rewrite(s.text)
  if (r?.kind === 'definition' && r.text && !r.weak) return r.text
  if (r?.kind === 'property' && r.text.includes(' — ')) return r.text.split(' — ').slice(1).join(' — ')
  return r?.text || s.text.replace(/[.!]$/, '')
}
function strongDefinition(s) {
  if (s.words > 45 || s.words < 6) return false
  if (/\b(?:this|that|these|those) (?!is\b|are\b)\w+/i.test(s.text) && /\b(?:called|known as|termed|name)\b/i.test(s.text)) return false
  if (/^(?:that|this|it|which|these|those|here|so)\b/i.test(s.text)) return false
  if ((s.text.match(DEIXIS) || []).length) return false
  const rest = contentTerms(s.text).filter((t) => !contentTerms(s.definition.term).includes(t))
  return rest.length >= 3
}
// Clean OCR or slide-text lines into a title and bullets.
function slideLines(text) {
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^[\s•·▪◦*–—-]+|^\d{1,2}[.)]\s+/u, '').replace(/\s{2,}/g, ' ').trim())
    .filter((l) => (l.match(/\p{L}/gu) || []).length >= 3 && l.length <= 160)
  return { title: lines[0] || '', bullets: lines.slice(1, 9) }
}
function slideOutline(sec, idf) {
  const out = []
  const slides = []
  for (const sl of sec.slides) {
    const { title, bullets } = slideLines(sl.text)
    if (!title) continue
    // A slide that builds up line by line replaces its previous state.
    const prev = slides.at(-1)
    if (prev && prev.title === title) {
      if (bullets.length >= prev.bullets.length) Object.assign(prev, { bullets, scan: sl.scan })
      continue
    }
    slides.push({ title, bullets, time: sl.time, scan: sl.scan })
  }
  if (!slides.length) return out
  const notes = sec.notes.map((n) => ({ n, v: vec(contentTerms(n.text), idf) }))
  const used = new Set()
  slides.forEach((sl, i) => {
    const until = slides[i + 1]?.time ?? Infinity
    const bullets = (sl.bullets.length ? sl.bullets : [sl.title]).map((text) => ({ text, notes: [], v: vec(contentTerms(text), idf) }))
    for (const { n, v } of notes) {
      if (n.sentence?.slide) continue
      if (used.has(n) || n.time < sl.time - 5 || n.time > until + 20) continue
      let best = null,
        score = 0.18
      for (const b of bullets) {
        const c = cos(v, b.v)
        if (c > score) {
          score = c
          best = b
        }
      }
      if (best && best.notes.length < 3) {
        best.notes.push(n)
        used.add(n)
      }
    }
    out.push({ title: sl.title, time: sl.time, scan: sl.scan, bullets: sl.bullets.length ? bullets.map(({ v, ...b }) => b) : [], notes: sl.bullets.length ? [] : bullets[0].notes })
    if (!sl.bullets.length) for (const n of bullets[0].notes) out.at(-1).bullets.push({ text: null, notes: [n] })
  })
  return out
}
function examplesOf(sentences, limit = 2) {
  const out = []
  for (let i = 0; i < sentences.length && out.length < limit; i++) {
    const s = sentences[i]
    if (!EXAMPLE_START.test(s.text) || s.audience || s.words < 6) continue
    const body = [s]
    for (let j = i + 1; j < sentences.length && body.length < 3; j++) {
      const t = sentences[j]
      if (t.transition || t.audience || EXAMPLE_START.test(t.text) || t.question) break
      body.push(t)
    }
    out.push(body)
    i += body.length - 1
  }
  return out
}
function stepsOf(sentences) {
  const marks = sentences.filter((s) => /^(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|next|then|after that|finally|lastly|step (?:one|two|three|\d))\b/i.test(s.text) && s.words >= 5)
  if (marks.length < 3) return []
  // Keep the longest run that starts with "first".
  const start = marks.findIndex((s) => /^first/i.test(s.text))
  const run = start >= 0 ? marks.slice(start) : marks
  return run.slice(0, 8)
}
function askedOf(sentences, idf) {
  const out = []
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]
    if (!s.question || s.audience || s.words < 4 || s.words > 26) continue
    if ((s.text.match(DEIXIS) || []).length || /\b(?:well|right|okay|anybody|anyone|everybody|you guys)\b/i.test(s.text)) continue
    const qv = vec(s.terms, idf)
    const answer = []
    for (let j = i + 1; j < sentences.length && answer.length < 2; j++) {
      const t = sentences[j]
      if (t.question || t.transition) break
      if (t.audience) continue
      answer.push(t)
    }
    if (!answer.length) continue
    const overlap = cos(qv, vec(answer.flatMap((a) => a.terms), idf))
    if (overlap < 0.2 || answer.reduce((a, b) => a + b.words, 0) < 7) continue
    if (/^(?:if|because|for example|for instance|and|but|so)\b/i.test(answer[0].text)) continue
    out.push({ q: s.text.replace(/\.$/, '?'), a: answer.map((a) => a.text).join(' '), brief: answer.map((a) => (a.note || noted(a))?.text || a.text).join('; '), time: s.time })
  }
  return out
}
function paragraphs(sentences) {
  const out = []
  let cur = []
  for (const s of sentences) {
    if (cur.length && (cur.length >= 6 || s.time - cur[0].time > 75 || s.transition || s.audience !== cur.at(-1).audience)) {
      out.push(cur)
      cur = []
    }
    cur.push(s)
  }
  if (cur.length) out.push(cur)
  return out.map((p) => ({ time: p[0].time, audience: p[0].audience, text: p.map((s) => s.spoken).join(' ') }))
}

function analyzeSection(sentences, slides, idf, lectureVocab) {
  const sec = { sentences, start: sentences[0].time, end: sentences.at(-1).end }
  sec.words = sentences.reduce((a, s) => a + s.words, 0)
  sec.slides = slides.filter((s) => s.time >= sec.start - 3 && s.time < sec.end + 1)
  sec.phrases = topPhrases(sentences, idf, 6, 2)
  score(sec, idf)
  const k = Math.max(3, Math.min(7, Math.round(sec.words / 150)))
  // A very short section keeps everything that was said.
  const spoken = sentences.filter((s) => !s.audience && !s.logistics && s.words >= 2)
  sec.points = spoken.length <= 6 ? spoken : pick(sentences, k, idf)
  // Notes: the important statements, rewritten. Pronouns resolve against everything said.
  const kNotes = Math.max(3, Math.min(10, Math.round(sec.words / 110)))
  let subject = null
  for (const s of sentences) {
    if (s.audience) continue
    s.note = s.hindi ? (s.text ? { kind: s.hkind || 'point', text: s.text, term: s.term, from: s.from, to: s.to } : null) : noted(s, subject)
    if (s.note?.subject && s.note.subject.split(' ').length <= 5) subject = s.note.subject
  }
  // Choose what to write down by importance and by how well it reads as a note.
  const candidates = spoken.filter((s) => s.note?.text && !(s.note.kind === 'definition' && s.note.weak))
  for (const s of candidates) {
    const t = s.note.text
    const n = t.split(/\s+/).length
    s.noteScore =
      s.score +
      (/\b(?:you|we|us|our|your)\b/i.test(t) ? -0.3 : 0) +
      (n > 30 ? -0.25 : n > 22 ? -0.1 : n < 4 ? -0.3 : 0.05) +
      (['definition', 'cause', 'reason', 'property', 'formula'].includes(s.note.kind) ? 0.12 : 0) +
      (/[→⇒↑↓≈=><∝]/.test(t) ? 0.05 : 0)
  }
  const chosen = new Set(candidates.length <= 6 ? candidates : pick(candidates, kNotes, idf, 'noteScore'))
  // Notes read from Hindi speech are already short and structured: keep every
  // definition, cause, reason and equation among them.
  for (const s of candidates)
    if (chosen.size < 14 && s.hindi && (['definition', 'cause', 'reason'].includes(s.note.kind) || /[=:⇒→]/.test(s.note.text))) chosen.add(s)
  const notes = []
  for (const s of sentences)
    if (chosen.has(s)) notes.push({ ...s.note, time: s.time, stressed: s.stressed, score: s.noteScore ?? s.score, sentence: s })
  sec.notes = unique(notes.map((n) => ({ ...n, terms: n.sentence.terms })))
  sec.definitions = sentences
    .filter((s) => s.definition && !s.audience)
    .map((s) => ({ term: s.definition.term, meaning: s.text, note: definitionNote(s), time: s.time, strong: strongDefinition(s) }))
    .filter((d, i, all) => all.findIndex((x) => x.term.toLowerCase() === d.term.toLowerCase()) === i)
  sec.formulas = []
  for (const s of sentences)
    if (s.formula && !s.audience && !sec.formulas.some((f) => f.text.replace(/\s+/g, '') === s.formula.replace(/\s+/g, '')))
      sec.formulas.push({ text: s.formula, said: s.text, time: s.time })
  sec.examples = examplesOf(sentences)
  sec.steps = stepsOf(sentences)
  sec.flows = sentences
    .filter((s) => !s.audience && s.score > -0.3 && s.words <= 32)
    .map((s) => cause(s.text))
    .filter((pair) => pair && pair.every(goodClause))
    .slice(0, 2)
  sec.chains = chains(sec.notes.filter((n) => n.kind === 'cause' && n.from && n.to))
  // A clean, short cause → effect note is worth drawing.
  sec.diagrams = sec.notes
    .filter((n) => n.kind === 'cause' && n.from && n.to && [n.from, n.to].every((c) => c.split(/\s+/).length >= 2 && c.split(/\s+/).length <= 9 && !/\b(?:may|might|maybe|some|bit|you|we)\b/i.test(c) && !/^(?:it|it's|its|they|those|these|this|that|there|see|think|look|one)\b/i.test(c.trim())))
    .slice(0, 2)
  sec.cautions = unique(sentences).filter(
    (s) =>
      !s.audience &&
      !s.question &&
      /\b(?:mistake|careful|be aware|watch out|pitfall|common error|misconception|trap|confuse|confusing|don't (?:forget|confuse|mix|assume|think)|do not (?:forget|confuse|mix|assume)|never (?:assume|forget|use|divide|mix)|avoid|is not the same as|isn't the same as|doesn't mean|does not mean)\b/i.test(s.text) &&
      s.words >= 6 &&
      s.words <= 40,
  )
  sec.asked = askedOf(sentences, idf)
  sec.stressed = unique(sentences.filter((s) => s.stressed && !s.audience && s.words >= 5 && s.words <= 45))
  sec.logistics = sentences.filter((s) => s.logistics && !s.audience)
  sec.audience = sentences.filter((s) => s.audience)
  sec.transcript = paragraphs(sentences)
  const fromSlide = sec.slides.map(slideTitle).find(Boolean)
  const announced = announcedTitle(sentences)
  const defined = sec.definitions[0]?.term
  const titled = sec.phrases.filter((p) => !ADMIN_TITLE.test(p.label) && !SPOKEN_MATH.test(p.label))
  const phrase = titled.find((p) => p.len > 1 && p.n >= 3) || titled[0]
  sec.title = announced || fromSlide || (phrase && titleCase(phrase.label)) || (defined && titleCase(defined)) || 'Discussion'
  sec.titleFrom = announced ? 'announced' : fromSlide ? 'slide' : phrase ? 'phrase' : defined ? 'definition' : 'none'
  sec.keywords = sec.phrases.slice(0, 4).map((p) => p.label)
  sec.emphasis = sec.stressed.length + sec.definitions.length * 0.5 + sec.formulas.length * 0.3
  // Slides shown in this topic become the outline; explanations go under their bullets.
  sec.slideOutline = slideOutline(sec, idf)
  const attached = new Set(sec.slideOutline.flatMap((sl) => sl.bullets.flatMap((b) => b.notes)))
  // Group notes under the concepts they are about.
  const concepts = [...sec.phrases.filter((p) => p.len > 1).map((p) => p.label), ...sec.definitions.map((d) => d.term), ...sec.phrases.filter((p) => p.len === 1).map((p) => p.label)]
  // When slides are the outline, their own lines are not repeated as notes.
  const fromSlides = (n) => sec.slideOutline.length && n.sentence?.slide
  sec.outline = organise(sec.notes.filter((n) => !attached.has(n) && !fromSlides(n)), [...new Set(concepts)])
  // One line that says what this topic is about.
  const gist = [...sec.notes]
    .filter((n) => ['property', 'definition', 'point', 'cause', 'reason'].includes(n.kind) && n.text.split(' ').length <= 22 && !/^(?:it|it's|they|those|these|this|that|there|one|think|see|look)\b/i.test(n.text) && !/\b(?:you|we)\b/i.test(n.text))
    .sort((a, b) => b.score - a.score)[0]
  sec.gist = gist ? (gist.kind === 'definition' ? gist.term + ': ' + gist.text : gist.text) : null
  void lectureVocab
  return sec
}

// ---------------------------------------------------------------- lecture
export function analyze(cues, { mixed = false, targetWords, link, pageTitle, screenTitle } = {}) {
  const { sentences, slides, skipped, timed } = sentencesOf(cues, { mixed })
  featurize(sentences)
  return build(sentences, slides, { skipped, timed, targetWords, link, cues, pageTitle, screenTitle })
}

export function build(sentences, slides, { skipped = 0, timed = true, targetWords, link, cues = [], pageTitle, screenTitle } = {}) {
  const words = sentences.reduce((a, s) => a + s.words, 0)
  const span = sentences.length ? sentences.at(-1).end - sentences[0].time : 0
  // About five minutes of speech per section, never fewer than ~500 words.
  const target = targetWords || Math.max(520, Math.min(1100, words / 14 > 900 ? 900 : 780))
  const ranges = segment(sentences, { targetWords: target, slides })
  const docs = ranges.map(([a, b]) => sentences.slice(a, b).flatMap((s) => s.terms))
  // Treat every ~250 words as a document so short lectures still get useful IDF.
  const chunks = []
  for (let i = 0; i < sentences.length; i += 12) chunks.push(sentences.slice(i, i + 12).flatMap((s) => s.terms))
  const idf = idfOf(chunks.length > docs.length ? chunks : docs)
  const sections = ranges
    .filter(([a, b]) => b > a)
    .map(([a, b]) => analyzeSection(sentences.slice(a, b), slides, idf))
  return finish({ sentences, slides, sections, idf, skipped, timed, span, words, link, cues })
}

// Drop sentences that repeat an earlier one almost word for word.
function unique(list) {
  const out = []
  for (const s of list) {
    const v = new Set(s.terms || contentTerms(s.text))
    if (out.some((o) => {
      const w = new Set(o.terms || contentTerms(o.text))
      let shared = 0
      for (const t of v) if (w.has(t)) shared++
      // Short notes need a near-identical match to count as a repeat.
      if (Math.min(v.size, w.size) < 3) return shared === v.size && shared === w.size
      return shared / Math.max(1, Math.min(v.size, w.size)) > 0.8
    }))
      continue
    out.push(s)
  }
  return out
}
function finish(model) {
  const { sentences, slides, sections, idf } = model
  const glossary = new Map()
  for (const sec of sections)
    for (const d of sec.definitions) {
      const key = contentTerms(d.term).join(' ')
      if (!key) continue
      const old = glossary.get(key)
      const good = (x) => (x.strong ? 2 : 0) + (x.meaning.length >= 40 && x.meaning.length <= 260 ? 1 : 0)
      if (!old || good(d) > good(old)) glossary.set(key, { ...d, key })
    }
  model.glossary = [...glossary.values()].sort((a, b) => a.time - b.time).slice(0, 40)
  const formulas = new Map()
  for (const sec of sections)
    for (const f of sec.formulas) {
      const key = f.text.replace(/\s+/g, '').toLowerCase()
      if (!formulas.has(key)) formulas.set(key, f)
    }
  model.formulas = [...formulas.values()].sort((a, b) => a.time - b.time).slice(0, 30)
  model.stressed = unique(sections.flatMap((s) => s.stressed)).slice(0, 14)
  const admin = new Map()
  for (const s of sections.flatMap((sec) => sec.logistics)) admin.set(s.text, s)
  model.logistics = [...admin.values()].slice(0, 10)
  model.concepts = topPhrases(sentences.filter((s) => !s.audience), idf, 12, 3).map((p) => p.label)
  // Lecture title: an announced topic, the first slide, or the phrase that runs
  // through the most sections (multi-word phrases preferred).
  const firstSlide = slides.map(slideTitle).find(Boolean)
  const opening = sentences.filter((s) => s.time <= (sentences[0]?.time || 0) + 300)
  const announced = opening.length ? announcedTitle(opening, 40, { today: true }) : null
  let spanning = null
  {
    const { counts, label } = phrasesOf(sentences.filter((s) => !s.audience))
    const sectionOf = []
    sections.forEach((sec, k) => sec.sentences.forEach(() => sectionOf.push(k)))
    let best = 0
    for (const [key, c] of counts) {
      if (c.len < 2 || c.n < 4) continue
      const spread = new Set([...c.sentences].map((i) => sectionOf[i])).size
      const value = c.n * Math.log(1 + spread) * (c.len === 2 ? 1.2 : 1)
      if (value > best && !ADMIN_TITLE.test(label(key))) {
        best = value
        spanning = titleCase(label(key))
      }
    }
  }
  // What the lecture is about, as word stems, to check title candidates against.
  const terms = new Set()
  {
    const counts = new Map()
    for (const s of sentences) for (const t of s.terms || []) counts.set(t, (counts.get(t) || 0) + 1)
    for (const [t, n] of counts) if (n >= 2) terms.add(t)
    for (const sl of slides) for (const t of contentTerms(sl.text)) terms.add(t)
  }
  model.title =
    lectureName({
      pageTitle: model.pageTitle,
      screenTitle: model.screenTitle,
      slideTitle: firstSlide,
      announced,
      phrase: spanning || (model.concepts.length ? titleCase(model.concepts.filter((c) => !ADMIN_TITLE.test(c)).slice(0, 2).join(' and ')) : ''),
      terms,
    }) || 'Lecture notes'
  // At a glance: the strongest point of each important section.
  const glance = []
  for (const sec of sections) {
    const best = [...sec.points].sort((a, b) => b.score - a.score)[0]
    if (best) glance.push({ sec, point: best, weight: best.score + Math.log(1 + sec.words / 400) * 0.3 + sec.emphasis * 0.05 })
  }
  const limit = Math.max(3, Math.min(8, sections.length))
  model.glance = glance
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .sort((a, b) => a.point.time - b.point.time)
  model.questions = reviewQuestions(model)
  model.sources = [...new Set(sentences.map((s) => s.source).concat(slides.map((s) => s.source)).filter(Boolean))]
  model.experimental = sentences.some((s) => s.experimental)
  model.scanned = slides.some((s) => s.scan)
  return model
}

function cloze(point, phrases, glossary) {
  if (point.words > 24 || point.question || quality(point) < 0.05) return null
  if (/^(?:if|we|i|you|there|one|first|so|and|but|where|what|how|why|it|this|that|let's|let|here|next|the next)\b/i.test(point.text)) return null
  const terms = new Set(glossary.map((g) => g.term.toLowerCase()))
  const usable = phrases.filter((p) => p.len > 1 || terms.has(p.label.toLowerCase()))
  for (const p of usable) {
    const re = new RegExp('(?<![\\p{L}\\p{N}])(' + p.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![\\p{L}\\p{N}])', 'iu')
    if (re.test(point.text) && point.text.length - p.label.length > 25) return { q: point.text.replace(re, '_____'), a: p.label }
  }
  return null
}
function reviewQuestions(model) {
  const out = []
  const seen = new Set()
  const add = (q, a, time, kind) => {
    const key = q.toLowerCase()
    if (seen.has(key) || !a) return
    seen.add(key)
    out.push({ q, a, time, kind })
  }
  for (const sec of model.sections) {
    const before = out.length
    const budget = Math.max(1, Math.min(4, Math.round(sec.words / 350)))
    for (const d of sec.definitions.filter((d) => d.strong).slice(0, 2)) {
      const term = /^[A-Z]{2}/.test(d.term) ? d.term : d.term.toLowerCase()
      add((/[^s]s$|ions$|ies$/i.test(term.split(' ').at(-1)) ? 'What are ' : 'What is ') + term + '?', d.note || d.meaning, d.time, 'definition')
    }
    for (const a of sec.asked.slice(0, 2)) if (out.length - before < budget) add(a.q, a.brief || a.a, a.time, 'asked')
    for (const f of sec.formulas.slice(0, 1)) {
      const lhs = f.text.split(/\s*[=≈∝]\s*/)[0]
      if (lhs && lhs.length < 30 && out.length - before < budget) add('Write the relation for ' + lhs.trim() + '.', f.text, f.time, 'formula')
    }
    let clozes = 0
    for (const p of sec.points) {
      if (out.length - before >= budget || clozes >= 1) break
      const c = cloze(p, sec.phrases, model.glossary)
      if (c) {
        add(c.q, c.a, p.time, 'cloze')
        clozes++
      }
    }
    for (const s of sec.sentences) {
      if (out.length - before >= budget) break
      const r = s.text.match(/^(.{8,90}?),? because (.{8,140})$/i)
      if (!r || s.audience || s.question) continue
      const [claim, reason] = [r[1].replace(/[.,]$/, ''), r[2]]
      if (tokens(claim).length < 5 || tokens(reason).length < 5) continue
      if (!/\b(?:is|are|was|were|has|have|had|can|cannot|can't|will|does|do|did|doesn't|don't|must|should|would|could|\w+(?:es|ed))\b/i.test(claim)) continue
      if (/^(?:it|it's|this|that|that's|we|we're|you|I|I'm|they|there|so|and|why|which|however|but|also)\b/i.test(claim)) continue
      if (/\b(?:we|I|you|us|our|me|my|your)\b/i.test(claim)) continue
      if (/^(?:of (?:this|that|it)|it's|this|that|then|so)\b/i.test(reason) || (claim.match(DEIXIS) || []).length) continue
      add('Explain why ' + claim.charAt(0).toLowerCase() + claim.slice(1) + '.', 'Because ' + reason, s.time, 'why')
    }
  }
  return out.slice(0, 40)
}

// ---------------------------------------------------------------- live sessions
// A live session keeps every sentence and commits a topic only once enough
// lecture has followed it to be sure the topic changed.
export function createLecture({ mixed = false } = {}) {
  const cues = []
  let committed = -Infinity // start time of the first sentence not yet written
  const sections = []
  return {
    cues,
    sections,
    add(cue) {
      cues.push(cue)
    },
    // Returns sections that are now final. Pass final=true when the lecture ends.
    take(final = false) {
      const { sentences, slides } = sentencesOf(cues, { mixed })
      featurize(sentences)
      const tail = sentences.filter((s) => s.time > committed)
      if (!tail.length) return []
      const words = tail.reduce((a, s) => a + s.words, 0)
      const ready = []
      if (final) ready.push(tail)
      else if (words > 900) {
        const ranges = segment(tail, { targetWords: 780, slides })
        // Keep the last range open; it may still be growing.
        for (const [a, b] of ranges.slice(0, -1)) ready.push(tail.slice(a, b))
        // A very long open range is committed at its best internal break.
        if (!ready.length && words > 2400) {
          const [first] = segment(tail, { targetWords: 700, slides, minWords: 300 })
          if (first[1] < tail.length) ready.push(tail.slice(first[0], first[1]))
        }
      }
      if (!ready.length) return []
      const idf = idfOf(chunked(sentences))
      const out = []
      for (const group of ready) {
        committed = group.at(-1).time
        const sec = analyzeSection(group, slides, idf)
        sections.push(sec)
        out.push(sec)
      }
      return out
    },
    // A rough view of the topic in progress, for the live preview.
    draft() {
      const { sentences, slides } = sentencesOf(cues, { mixed })
      const tail = sentences.filter((s) => s.time > committed)
      if (!tail.length) return null
      featurize(tail)
      const sec = analyzeSection(tail.slice(-120), slides, idfOf(chunked(sentences)))
      return {
        title: sec.titleFrom === 'none' ? null : sec.title,
        points: sec.points.slice(-4),
        start: tail[0].time,
        words: tail.reduce((a, s) => a + s.words, 0),
      }
    },
    // The open (not yet final) part of the lecture, for previews.
    pending() {
      const { sentences } = sentencesOf(cues, { mixed })
      return sentences.filter((s) => s.time > committed)
    },
    // Whole-lecture model for the overview, built from committed sections.
    model(link, { pageTitle, screenTitle } = {}) {
      const { sentences, slides, skipped, timed } = sentencesOf(cues, { mixed })
      featurize(sentences)
      const idf = idfOf(chunked(sentences))
      const words = sentences.reduce((a, s) => a + s.words, 0)
      const span = sentences.length ? sentences.at(-1).end - sentences[0].time : 0
      return finish({ sentences, slides, sections: [...sections], idf, skipped, timed, span, words, link, cues, pageTitle, screenTitle })
    },
  }
}
function chunked(sentences) {
  const chunks = []
  for (let i = 0; i < sentences.length; i += 12) chunks.push(sentences.slice(i, i + 12).flatMap((s) => s.terms))
  return chunks.length ? chunks : [[]]
}

// Transcripts copied from video sites often look like "0:00\ntext" or "12:04 text".
export function parseTranscript(data) {
  const value = data.replace(/\r/g, '').trim()
  if (/^WEBVTT|-->/m.test(value)) return captions(value)
  const lines = value.split('\n').map((l) => l.trim()).filter(Boolean)
  const stampRe = /^(?:\[)?(\d{1,2}(?::\d{2}){1,2})(?:\])?(?:\s+[-–—]?\s*(.*))?$/
  const toSeconds = (t) => t.split(':').reduce((n, v) => n * 60 + Number(v), 0)
  const cues = []
  let pending = null
  for (const line of lines) {
    const m = line.match(stampRe)
    if (m) {
      pending = toSeconds(m[1])
      if (m[2]) {
        cues.push({ time: pending, text: m[2] })
        pending = null
      }
      continue
    }
    if (pending !== null) {
      cues.push({ time: pending, text: line })
      pending = null
    } else if (cues.length && cues.at(-1).time > 0 && !/^\d/.test(line)) cues.at(-1).text += ' ' + line
    else cues.push({ time: 0, text: line })
  }
  const timed = cues.some((c) => c.time > 0)
  return timed ? cues.sort((a, b) => a.time - b.time) : cues.map((c) => ({ ...c, time: 0 }))
}

// ---------------------------------------------------------------- lecture name
// Video titles carry a lot besides the lecture's name: channel, class, "one shot",
// "Hindi", lecture numbers, hashtags. Split on separators and keep the part that
// is about what was actually taught.
const TITLE_JUNK =
  /\b(?:lecture|lec|class|part|episode|ep|session|video|chapter|ch|unit|module|week|day|l)\s*[-#.:]?\s*\d+[a-z]?\b|\b(?:one\s*shot|full\s*(?:course|chapter|lecture|video)|crash\s*course|complete\s*(?:chapter|course)|marathon|revision|live|hindi|english|hinglish|in\s+hindi|in\s+english|ncert|cbse|icse|jee(?:\s*mains?|\s*advanced)?|neet|upsc|gate|ssc|board\s*exams?|class\s*\d+(?:th)?|\d+(?:th|st|nd|rd)\s*class|by\s+[\p{Lu}][\p{L}.]+(?:\s+[\p{Lu}][\p{L}.]+)?|sir|ma'?am|physics\s*wallah|pw|unacademy|vedantu|byju'?s|khan\s*academy|mit\s*ocw|opencourseware|nptel|coursera|edx|udemy|youtube|tricks?|shortcuts?|best|free|new|20\d\d|19\d\d|#\S+)\b/giu
export function cleanTitle(raw, terms = new Set()) {
  if (!raw) return null
  let t = raw
    .replace(/\s+[-–—|]\s+(?:YouTube|Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Opera)\s*$/i, '')
    .replace(/^\(\d+\)\s*/, '') // "(3) " unread-notification prefix
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[【\[(][^\])】]{0,40}[\])】]/g, (m) => (/\b(?:hindi|english|full|lecture|part|live|class|hd|\d+)\b/i.test(m) ? ' ' : m))
  const parts = t
    .split(/\s*(?:\|\||[|｜•·]|\s[-–—]\s|:\s|::)\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
  let best = null,
    bestScore = -Infinity
  for (const part of parts) {
    let cleaned = part.replace(TITLE_JUNK, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s,&+-]+|[\s,&+-]+$/g, '').trim()
    // ALL CAPS reads as shouting; Hindi titles are read in English.
    const caps = cleaned.split(' ').filter((w) => /^[A-Z]{3,}$/.test(w)).length
    if (caps && caps >= cleaned.split(' ').length / 2) cleaned = cleaned.toLowerCase()
    if (hindiShare(cleaned.split(/\s+/)) >= 0.25) cleaned = englishPhrase(cleaned) || cleaned
    // A bare subject name ("Science", "Physics") adds nothing next to a real topic.
    const subjectless = cleaned.replace(/\b(?:science|physics|chemistry|biology|maths?|mathematics|economics|history|geography)\b/gi, ' ').replace(/\s{2,}/g, ' ').trim()
    if (subjectless && contentTerms(subjectless).length) cleaned = subjectless
    const ws = cleaned.split(' ').filter(Boolean)
    if (!ws.length || !/\p{L}{3}/u.test(cleaned)) continue
    const keys = contentTerms(cleaned)
    if (!keys.length) continue
    const overlap = terms.size ? keys.filter((k) => terms.has(k)).length / keys.length : 0
    // Prefer the part about the lecture's content, of a sensible length, early in the title.
    const value = overlap * 3 + (ws.length >= 2 && ws.length <= 8 ? 1 : ws.length > 12 ? -1.5 : 0) - 0.15 * parts.indexOf(part) - (part.length - cleaned.length > part.length * 0.5 ? 0.5 : 0)
    if (value > bestScore) {
      bestScore = value
      best = cleaned
    }
  }
  if (!best) return null
  return /[\p{Lu}]/u.test(best.slice(1)) ? best.charAt(0).toUpperCase() + best.slice(1) : titleCase(best)
}
// Pick the lecture's name from everything that might carry it, weighing how
// reliable each source is and how well it matches what was taught.
export function lectureName({ pageTitle, screenTitle, slideTitle, announced, phrase, terms = new Set() }) {
  const candidates = [
    [cleanTitle(pageTitle, terms), 3],
    [cleanTitle(screenTitle, terms), 2.4],
    [announced, 2.2],
    [slideTitle, 2],
    [phrase, 1],
  ].filter(([t]) => t && t.length >= 3 && t.split(' ').length <= 12)
  let best = null,
    score = -Infinity
  const keysOf = candidates.map(([t]) => contentTerms(t))
  for (const [i, [t, prior]] of candidates.entries()) {
    const keys = keysOf[i]
    const overlap = terms.size && keys.length ? keys.filter((k) => terms.has(k)).length / keys.length : 0.5
    // "Cell cycle" is more specific than "Cell": prefer the title that contains another.
    const covers = keysOf.some((o, j) => j !== i && o.length && o.length < keys.length && o.every((k) => keys.includes(k)))
    const value = prior + 2.5 * overlap - (t.split(' ').length > 9 ? 1 : 0) + (covers ? 0.4 : 0)
    if (value > score) {
      score = value
      best = t
    }
  }
  return best
}
