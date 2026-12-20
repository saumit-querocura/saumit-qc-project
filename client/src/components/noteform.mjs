// Agram Live note writer. Rewrites what was said into the short, structured
// form a good student writes: "Term: meaning", arrows for cause and effect,
// ↑/↓, e.g., vs, ≈ and digits. It drops talk about the lecture itself and
// resolves "it/this/they" to what they refer to. Rules only: no model, no
// network, deterministic, fast on a three-hour lecture.

const NUMBERS = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
}
const NUM = Object.keys(NUMBERS).join('|')
const VERBS =
  'is|are|was|were|has|have|had|can|cannot|can\'t|will|would|should|must|may|might|does|do|did|doesn\'t|don\'t|isn\'t|aren\'t|' +
  'uses|use|makes|make|gives|give|produces|produce|causes|cause|leads|lead|creates|create|takes|take|needs|need|requires|require|' +
  'contains|contain|includes|include|depends|depend|forms|form|becomes|become|stores|store|releases|release|absorbs|absorb|' +
  'converts|convert|moves|move|carries|carry|controls|control|determines|determine|allows|allow|helps|help|means|mean|' +
  'increases|increase|decreases|decrease|happens|happen|occurs|occur|works|work|acts|act|binds|bind|splits|split|breaks|break|' +
  'transfers|transfer|transports|transport|reflects|reflect|captures|capture|recycles|recycle|passes|pass|pumps|pump|yields|yield|' +
  'equals|equal|describes|describe|explains|explain|shows|show|tells|tell|measures|measure|changes|change|grows|grow|keeps|keep|'+
  'consists|consist|comes|come|goes|go|gets|get|sits|sit|lives|live|starts|start|ends|end|follows|follow|defines|define|represents|represent'
const VERB_RE = new RegExp('\\b(?:' + VERBS + ')\\b', 'i')
const lower = (s) => s.toLowerCase()
const words = (s) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const SUBSCRIPT = { CO2: 'CO₂', H2O: 'H₂O', O2: 'O₂', N2: 'N₂', H2: 'H₂', CH4: 'CH₄', NH3: 'NH₃', H2SO4: 'H₂SO₄', NaCl: 'NaCl' }

// ---------------------------------------------------------------- phrase level
const FILLER =
  /(^|[\s,(])(?:really|very|pretty|quite|just|actually|basically|essentially|simply|literally|totally|somehow|obviously|clearly|certainly|honestly|definitely|kind of|sort of|a little bit|a bit|in fact|of course|so to speak|if you will|you know|I mean|I think|I guess|I believe|I would say|it seems|in a sense|in some sense|more or less)(?=[\s,.;:)]|$),?/gi
const REWRITES = [
  [/\ba (?:little )?bit of\b/gi, 'some'],
  [/\b(?:is|are) (?:much |far |way |a lot |slightly |a little )?(?:greater|bigger|larger|higher|more) than (?:it is |they are |that )?/gi, '> '],
  [/\b(?:is|are) (?:much |far |way |a lot |slightly |a little )?(?:less|smaller|lower|fewer) than (?:it is |they are |that )?/gi, '< '],
  [/\bin order to\b/gi, 'to'],
  [/\b(?:is|are) able to\b/gi, 'can'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\b(?:a lot of|lots of|loads of|tons of|a whole bunch of|a bunch of)\b/gi, 'many'],
  [/\ba number of\b/gi, 'several'],
  [/\bthe majority of\b/gi, 'most'],
  [/\b(?:for example|for instance|such as)\b,?/gi, 'e.g.'],
  [/\b(?:that is to say|in other words)\b,?/gi, 'i.e.'],
  [/\b(?:compared to|compared with|as opposed to|versus)\b/gi, 'vs'],
  [/\b(?:and so on|and so forth|et cetera|etcetera)\b/gi, 'etc.'],
  [/\b(?:approximately|roughly|about|around|nearly|almost) (?=\d)/gi, '≈ '],
  [/(\d) ?(?:per ?cent|percent)\b/gi, '$1%'],
  [/(\d) ?degrees? (?:celsius|centigrade)\b/gi, '$1 °C'],
  [/(\d) ?degrees? kelvin\b/gi, '$1 K'],
  [/\b(?:is|are) (?:greater|bigger|larger|higher|more) than\b/gi, '>'],
  [/\b(?:is|are) (?:less|smaller|lower|fewer) than\b/gi, '<'],
  [/\b(?:is|are) (?:equal to|the same as)\b/gi, '='],
  [/\bequals\b/gi, '='],
  [/\b(?:is|are) proportional to\b/gi, '∝'],
  [/\bwithout\b/gi, 'without'],
  [/\bcarbon dioxide\b/gi, 'CO₂'],
  [/\b(CO2|H2O|O2|N2|H2|CH4|NH3|H2SO4)\b/g, (m) => SUBSCRIPT[m] || m],
  [/\bsquared\b/gi, '²'],
  [/\bcubed\b/gi, '³'],
  [/\s+²/g, '²'],
  [/\s+³/g, '³'],
]
function digits(s) {
  // "two pyruvate molecules" → "2 pyruvate molecules"; never "no one", "one of".
  return s.replace(new RegExp('\\b(' + NUM + ')(?:[- ](' + NUM + '))?\\b(?=\\s+[\\p{L}%])', 'giu'), (m, a, b) => {
    const v = NUMBERS[lower(a)] + (b ? NUMBERS[lower(b)] : 0)
    return String(v)
  })
}
// Telegraphic style: drop articles and demonstratives where meaning survives.
function telegraph(s) {
  return s
    .replace(/(^|[\s(,;:→])(?:the|The|a|an|An)\s+(?=[\p{L}\p{N}])/gu, '$1')
    .replace(/^A\s+(?=\p{Ll})/u, '')
    .replace(/(^|[\s(,;:→])(?:this|these|those|This|These|Those)\s+(?=\p{Ll})(?!is\b|are\b|was\b|were\b|means\b|one\b)/gu, '$1')
}
const META =
  /^(?:(?:so|and|now|okay|ok|alright|all right|well)[, ]+)*(?:(?:let's|let us|we(?:'ll| will| are going to|'re going to| want to)|i(?:'ll| will| am going to|'m going to| want to|'d like to))\s+(?:now\s+)?(?:start|begin|talk|look|go|move|turn|switch|show|do|try|come|get|stop|take|finish|continue|review|discuss|spend|think|write|draw|put|see|focus|switch|jump|skip|leave|end|pause|break)|(?:any|are there any) questions|(?:does|do) (?:that|this|everybody|everyone) (?:make sense|see)|can (?:you|everybody|everyone) (?:see|hear|read)|(?:that's|this is) (?:it|all) for (?:today|now)|see you|thank you|thanks|good (?:morning|afternoon|evening)|hello|hi everyone|(?:i|we) (?:don't|do not) (?:know|remember)|where was i|let me (?:see|think|check|erase|clean|find|get|grab|write|draw|just))\b/i

// ---------------------------------------------------------------- sentence level
export function rewrite(text, { subject } = {}) {
  let s = ' ' + text.trim() + ' '
  if (META.test(text.trim())) return null
  s = digits(s)
  s = s.replace(/\ba (?:little )?bit of\b/gi, 'some').replace(FILLER, '$1')
  for (const [re, by] of REWRITES) s = s.replace(re, by)
  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/,(\s*,)+/g, ',').trim()
  s = s.replace(/[.!]+$/, '')
  if (/\?$/.test(s)) return null
  // Personal framing: "we can see that X" → X; "we use X" → "Use X".
  s = s
    .replace(/^(?:and |so |but |now )*(?:we|you|I|one) (?:can|could|will|would|should|may) (?:say|see|show|note|notice|write|think of (?:it|this) as|conclude|argue|observe)(?: that)?,?\s+/i, '')
    .replace(/^(?:and |so |but |now )*(?:here |then )?(?:we|you) (?:have|get|find|obtain|end up with)\s+(?=\S+ \S+)/i, '')
    .replace(/^(?:and |so |but |now )*(?:we|you) (?:need|have|must|got) to\s+/i, 'Need to ')
    .replace(/^(?:and |so |but |now )*(?:we|you) (?:can|could) (?=use|calculate|compute|measure|find|write|apply|treat|model|think|ignore|neglect|assume|approximate|solve)/i, 'Can ')
    .replace(/^(?:and |so |but |now )*(?:we|you) (?=use|calculate|compute|measure|apply|plug|substitute|integrate|differentiate|multiply|divide|add|subtract|take|set|assume|treat|ignore|neglect|define|call|write)(\w+)/i, (m, v) => cap(v))
    .replace(/^(?:and |so |but |now |then )+/i, '')
    .replace(/^Need to (?:remember|know|understand|realize|realise|note|keep in mind)(?: that)?,?\s+/i, '')
    .replace(/^(?:because |so |and |but )?(?:you|we) (?:want|need|have|got|should) to (?:remember|know|understand|realize|see|note|keep in mind)(?: that)?,?\s+/i, '')
    .replace(/^(?:therefore|thus|hence|so|then|also|again|now|first|second|finally|next|okay|well),?\s+/i, '')
    .replace(/\b(?:you|we) (?:can|could|may|might) /gi, 'can ')
    .replace(/^(?:remember|note|notice)(?: that)?,?\s+(?=\S+ \S+ \S+)/i, '')
  // Pronoun at the start: refer back to the current subject.
  if (subject) {
    const it = s.match(/^(it|they)\s+(?=(?:is|are|was|were|has|have|can|will|does|do|also|then|now|only|always|never|still)\b|\w+s\b)/i)
    if (it) {
      const plural = /^(?:they|these|those)$/i.test(it[1])
      const ok = plural ? /s$/i.test(subject) || /\band\b/.test(subject) : !/(?<!s)s$/i.test(subject) || /ss$|is$|us$/i.test(subject)
      if (ok) s = subject + ' ' + s.slice(it[0].length)
    }
  }
  if (/^(?:it|this|that|they|these|those|he|she|which|there)\b/i.test(s) && words(s).length < 8) return null
  // The lecturer talking about themselves is not a note.
  if (/\b(?:I|I'm|I'll|I've|I'd|me|my|myself|told you|tell you|show you|remind you|ask you)\b/.test(s)) return null
  s = telegraph(s)
  s = s.replace(/\b(\p{L}[\p{L} -]{2,30}?) (increases|goes up|rises|decreases|goes down|falls|drops)\b(?=$|[,;]| then\b| because\b| so\b| and\b)/gu, (all, x, v) => x + ' ' + arrow(v))
  // Inside a clause, "you add" → "add", "it switches" → "switches".
  const clause = (c) => c.replace(/^(?:you|we|I|one|it|they)\s+(?=\w)/i, '').trim()
  // Structural rewrites.
  let m
  if ((m = s.match(/^(.{2,50}?),? (?:is defined as|means|refers to|stands for|is known as|is what we call|is the name for)\s+(.{3,})$/i)))
    return { kind: 'definition', term: tidyTerm(m[1]), text: cap(m[2]), subject: tidyTerm(m[1]) }
  if ((m = s.match(/^(.{3,80}?),? (?:which |and this |this |that )?(?:is |are )?(?:called|known as|termed|named)\s+["“']?([^,"”']{2,40}?)["”']?$/i))) {
    // "That generates this intermediate, which is called X" names X but says little about it.
    const vague = /^(?:that|this|it|which|we|you|here|so)\b/i.test(m[1]) || /\b(?:this|that) (?:\w+)$/i.test(m[1])
    return { kind: 'definition', term: tidyTerm(m[2]), text: vague ? '' : cap(m[1]), subject: tidyTerm(m[2]), weak: vague }
  }
  if ((m = s.match(/^(.{3,70}?),? (?:because|since|as a result of|due to) (.{3,90})$/i)) && words(m[1]).length <= 12 && words(m[2]).length <= 12) {
    const effect = m[1].trim(),
      subj = subjectOf(effect)
    // "X because it/they ..." or "X because X ..." reads best as "X — because ...".
    const reason = m[2]
      .replace(new RegExp('^(?:it|they|this|these|' + (subj ? subj.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : 'zzz') + ')\\s+', 'i'), '')
      .replace(/^(?:isn't|is not|aren't|are not)\s+/i, 'not ')
      .replace(/^(?:is|are|'s|'re)\s+/i, '')
      .replace(/^(?:has|have)\s+/i, '')
    if (reason !== m[2]) return { kind: 'reason', text: cap(effect) + ' — because ' + reason, subject: subj }
    return { kind: 'cause', text: cap(m[2]) + ' → ' + effect, from: m[2], to: effect, subject: subj }
  }
  if ((m = s.match(/^(.{3,70}?) (?:causes|leads to|results in|gives rise to|produces|creates|triggers|drives|generates|turns into|becomes|converts (?:it )?(?:in)?to|is converted (?:in)?to)\s+(.{2,80})$/i)) && words(m[1]).length <= 10)
    return { kind: 'cause', text: cap(m[1]) + ' → ' + m[2], from: m[1], to: m[2], subject: subjectOf(m[1]) }
  if ((m = s.match(/^(?:if|when|whenever|once) (.{3,70}?)(?:, (?:then )?| then )(.{3,90})$/i)) && VERB_RE.test(m[2] + ' is') && words(m[1]).length >= 2 && words(m[1]).length <= 12 && !/^(?:(?:you|we) )?(?:see|think|look|imagine|consider|say|remember|go|talk|ask)\b/i.test(m[1]))
    return { kind: 'cause', text: cap(clause(m[1])) + ' ⇒ ' + clause(m[2]), from: clause(m[1]), to: clause(m[2]), subject: subjectOf(m[2]) }
  if ((m = s.match(/^as (.{3,50}?) (increases|goes up|rises|grows|decreases|goes down|falls|drops),? (.{3,50}?) (increases|goes up|rises|grows|decreases|goes down|falls|drops)$/i)))
    return { kind: 'cause', text: cap(m[1]) + ' ' + arrow(m[2]) + ' → ' + m[3] + ' ' + arrow(m[4]), from: m[1], to: m[3], subject: subjectOf(m[3]) }
  s = s.replace(/\b(\p{L}[\p{L} -]{2,30}?) (increases|goes up|rises|decreases|goes down|falls|drops)\b(?=$|[,;])/gu, (all, x, v) => x + ' ' + arrow(v))
  // "X is a Y that ..." → "X — Y that ..."
  if (
    (m = s.match(/^([\p{Lu}\p{N}][\p{L}\p{N} '’-]{1,45}?) (?:is|are) (?!not\b|also\b|just\b|very\b|in\b|on\b|at\b|going\b|like\b|>|<|=)(.{3,})$/u)) &&
    words(m[1]).length <= 5 &&
    !/^(?:here|there|this|that|these|those|some|one|other|another|use|what|which|who|where|why|how|so|now|all|many|most)\b/i.test(m[1]) &&
    !/\b(?:that|which|who|where|of|to|for|with|and|or)$/i.test(m[1].trim())
  )
    return { kind: 'property', text: m[1] + ' — ' + m[2], subject: m[1].trim() }
  return { kind: /[=∝<>]/.test(s) ? 'formula' : 'point', text: cap(s), subject: subjectOf(s) }
}
const arrow = (v) => (/increases|up|rises|grows/i.test(v) ? '↑' : '↓')
function tidyTerm(t) {
  return t.replace(/^(?:the|a|an|this|that)\s+/i, '').replace(/[,:;]$/, '').trim()
}
export function subjectOf(s) {
  const ws = s.split(/\s+/)
  for (let i = 1; i < Math.min(ws.length, 7); i++) if (VERB_RE.test(ws[i]) && !/^(?:that|which|who)$/i.test(ws[i - 1])) {
    const subj = ws.slice(0, i).join(' ').replace(/[,;:]$/, '')
    if (/^(?:it|this|that|they|we|you|i|there|here|what|which|one)$/i.test(subj)) return null
    return subj
  }
  return null
}

// Long notes become a short head with sub-points at natural joints.
export function split(text) {
  const ws = words(text)
  if (ws.length <= 24) return { head: text, subs: [] }
  const parts = text.split(/;\s+|,\s+(?:but|whereas|while|so|and then|which means)\s+|\s+(?:but|whereas)\s+(?=\S+ \S+ \S+)/i)
  if (parts.length > 1 && parts.every((p) => words(p).length >= 3)) return { head: parts[0], subs: parts.slice(1).map(cap) }
  // Otherwise cut a trailing relative clause.
  const cut = text.match(/^(.{40,}?),? (?:which|where|who|that is) (.{10,})$/i)
  if (cut) return { head: cut[1], subs: [cap(cut[2])] }
  return { head: text, subs: [] }
}

// ---------------------------------------------------------------- organisation
const STOPPY = /^(?:thing|things|way|ways|lot|bit|case|cases|part|parts|point|kind|sort|time|example|question|idea|option|options|number|people|stuff|answer|problem|type|types|place|side|end|step|steps)$/i
// Group a topic's notes under the concepts they are about, in the order they come up.
export function organise(notes, concepts) {
  const usable = concepts.filter((c) => c && !STOPPY.test(c) && c.length > 2)
  const groups = new Map()
  const loose = []
  for (const n of notes) {
    const lowerText = lower(n.text)
    let best = null,
      bestAt = Infinity
    for (const c of usable) {
      const at = lowerText.search(new RegExp('(?<![\\p{L}])' + lower(c).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u'))
      if (at >= 0 && at < bestAt && at <= Math.max(12, lowerText.length * 0.45)) {
        best = c
        bestAt = at
      }
    }
    if (!best) loose.push(n)
    else {
      if (!groups.has(best)) groups.set(best, [])
      groups.get(best).push(n)
    }
  }
  const out = []
  for (const [concept, list] of groups) {
    if (list.length === 1) loose.push(list[0])
    else out.push({ concept, notes: list, time: Math.min(...list.map((n) => n.time)) })
  }
  return { groups: out.sort((a, b) => a.time - b.time), loose: loose.sort((a, b) => a.time - b.time) }
}

// Join cause→effect notes that share a middle step into one chain: A → B → C.
export function chains(causes) {
  const key = (s) => new Set(words(lower(s)).filter((w) => w.length > 3))
  const overlap = (a, b) => {
    const A = key(a),
      B = key(b)
    let n = 0
    for (const w of A) if (B.has(w)) n++
    return n / Math.max(1, Math.min(A.size, B.size))
  }
  const out = []
  const used = new Set()
  for (const c of causes) {
    if (used.has(c)) continue
    const chain = [c.from, c.to]
    used.add(c)
    let grew = true
    while (grew) {
      grew = false
      for (const d of causes) {
        if (used.has(d)) continue
        if (overlap(chain.at(-1), d.from) >= 0.5) {
          chain.push(d.to)
          used.add(d)
          grew = true
        } else if (overlap(d.to, chain[0]) >= 0.5) {
          chain.unshift(d.from)
          used.add(d)
          grew = true
        }
      }
    }
    if (chain.length >= 3) out.push(chain.map((x) => cap(x.trim())))
  }
  return out
}
