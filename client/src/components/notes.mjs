import { composition } from './adaptive.mjs'
import { topicCSS, topicOf, decorate, themeFor } from './topics.mjs'
import { paper, pencil } from './ink.mjs'
export const styles = ['Detailed outline', 'Cornell', 'Flashcards', 'Exam review', 'Timeline', 'Study guide']
const words = (s) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []
const stop = new Set(
  words(
    'this that these those and with are was were from have has had the for what which when then they there their about because into will here now also your you our how can all but not its just like more than example such called means',
  ),
)
const terms = (s) => words(s).filter((w) => w.length > 2 && !stop.has(w))
const text = (text) => ({ type: 'text', text })
const para = (value) => ({ type: 'paragraph', content: emphasize(value) })
const head = (level, value) => ({ type: 'heading', attrs: { level }, content: [text(value)] })
const list = (items) => ({
  type: 'bulletList',
  content: items.map((s) => ({ type: 'listItem', content: [para(s)] })),
})
function table(rows) {
  return {
    type: 'table',
    content: rows.map((row, i) => ({
      type: 'tableRow',
      content: row.map((value) => ({ type: i ? 'tableCell' : 'tableHeader', content: [para(value)] })),
    })),
  }
}
export const stamp = (seconds) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((n) => String(n).padStart(2, '0')).join(':')

const hindi = (s) => /[\u0900-\u097f]/.test(s)
export const subjectOf = (s) =>
  s.match(
    /^(.{2,55}?) (?:means|is defined as|refers to|is an?|का अर्थ|का मतलब|का तात्पर्य|का सूत्र|ka matlab|ka arth) /i,
  )?.[1]
const chatter =
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|welcome back|can you (?:all )?(?:hear|see) me|please (?:like and subscribe|subscribe|mute your mic)|thank you|thanks|okay|alright|नमस्ते|हेलो|आवाज़ आ रही है|क्या (?:मेरी )?आवाज़ आ रही है|समझ आया|ठीक है|ठीक है ना|आवाज आ रही है|चलिए|धन्यवाद|good morning bachcho|awaaz aa rahi hai|theek hai|samajh aaya)(?:[ ,]+(?:everyone|class|students|guys|friends|दोस्तों|बच्चों|sir|ma'am))?[.!?।, ]*$/i
export function clean(s) {
  const value = s.trim().replace(/\s+/g, ' ')
  if (chatter.test(value)) return ''
  const greeting =
    /^(?:(?:hi|hello|hey|good morning|how are you(?: doing)?|welcome back|good to see you|can everybody hear me)(?: (?:all|everyone|today|guys|class|friends|students))?[,.! ?]*)+$/i
  if (greeting.test(value)) return ''
  const split = value.match(/^(.+?)[,!?]\s+(.+)$/)
  if (split && greeting.test(split[1])) return clean(split[2])
  return value.replace(/^(?:okay|alright|um|uh|तो चलिए|अच्छा|ठीक है|चलिए|hello everyone)[,،]\s+/i, '')
}
export function cause(s) {
  const value = s.replace(/[.।!]$/, '')
  const reverse = value.match(/^(.{3,100}?) (?:because|क्योंकि|kyunki) (.{3,100})$/i)
  if (reverse) return [reverse[2], reverse[1]]
  const forward =
    value.match(/^(.{3,100}?)[, ]+ (?:therefore|इसलिए|isliye) (.{3,100})$/i) ||
    value.match(/^(.{3,100}?) (?:leads to|इसलिए|isliye|→) (.{3,100})$/i)
  return forward && forward.slice(1)
}
const hiLabels = {
  'Main idea': 'मुख्य विचार',
  'Terms to know': 'ज़रूरी शब्द',
  'What to remember': 'याद रखें',
  'Why it happens': 'ऐसा क्यों होता है',
  'Step by step': 'चरण दर चरण',
  'Formulas & measurements': 'सूत्र और माप',
  'Worked example': 'उदाहरण',
  'Watch out': 'ध्यान दें',
  'On the slide': 'बोर्ड पर',
  'Check your understanding': 'खुद को परखें',
}
export function emphasize(s) {
  if (/^[0-9]+:[0-9]+$/.test(s)) return [text(s)]
  const term = subjectOf(s)
  const spans = []
  if (term) spans.push([0, term.length, 'underline'])
  for (const m of s.matchAll(
    /[\d०-९]+(?:[.,][\d०-९]+)?(?:\s?(?:J\/\(mol·K\)|J\/K|kJ\/mol|mol\/L|m\/s²|m\/s|kg|kW|km|Hz|Pa|cm|°C|%|N|J|W|L|mol|मीटर|किलो|सेकंड|न्यूटन))?/gu,
  )) {
    if (m.index >= (term?.length || 0)) spans.push([m.index, m.index + m[0].length, 'highlight'])
  }
  if (!spans.length && /^[^=]{1,35}=[^=]{1,50}$/.test(s)) spans.push([0, s.length, 'highlight'])
  const content = []
  let pos = 0
  for (const [a, b, type] of spans) {
    if (pos < a) content.push(text(s.slice(pos, a)))
    content.push({
      ...text(s.slice(a, b)),
      marks: [type === 'underline' ? { type } : { type, attrs: { color: '#ffdf7880' } }],
    })
    pos = b
  }
  if (pos < s.length) content.push(text(s.slice(pos)))
  return content
}
// Conservative phrase and grammar rules. Never guess at an unknown Hindi clause.
const vocabulary = new Map(
  Object.entries({
    बल: 'force',
    'नेट बल': 'net force',
    'परिणामी बल': 'net force',
    द्रव्यमान: 'mass',
    त्वरण: 'acceleration',
    गति: 'motion',
    वेग: 'velocity',
    ऊर्जा: 'energy',
    दूरी: 'distance',
    समय: 'time',
    चाल: 'speed',
    शक्ति: 'power',
    कार्य: 'work',
    दाब: 'pressure',
    गुरुत्वाकर्षण: 'gravity',
    तापमान: 'temperature',
    जल: 'water',
    पानी: 'water',
    भाप: 'steam',
    प्रकाश: 'light',
    'प्रकाश संश्लेषण': 'photosynthesis',
    घर्षण: 'friction',
    कोशिका: 'cell',
    'विद्युत धारा': 'electric current',
    'धक्का या खिंचाव': 'a push or a pull',
    'धक्का या खींचना': 'a push or a pull',
    'वस्तु की गति में बदलाव': 'a change in the motion of an object',
    'वेग में परिवर्तन की दर': 'the rate of change of velocity',
    'दूरी और समय का अनुपात': 'the ratio of distance to time',
    'द्रव्यमान और त्वरण का गुणनफल': 'the product of mass and acceleration',
    'पानी उबलता है': 'water boils',
    'तापमान बढ़ता है': 'temperature increases',
    'बल बढ़ता है': 'force increases',
    'त्वरण बढ़ता है': 'acceleration increases',
    'द्रव्यमान स्थिर है': 'mass is constant',
    'बल स्थिर है': 'force is constant',
    'द्रव्यमान बढ़ता है': 'mass increases',
    'त्वरण घटता है': 'acceleration decreases',
    'प्रकाश की ऊर्जा': 'light energy',
    bal: 'force',
    dravyaman: 'mass',
    tvaran: 'acceleration',
    'dhakka ya khinchav': 'a push or a pull',
  }),
)
function englishPhrase(s) {
  const value = s.trim().replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
  if (vocabulary.has(value.toLowerCase())) return vocabulary.get(value.toLowerCase())
  const quantity = value.match(/^([\d.]+)\s*(न्यूटन|मीटर|सेकंड|किलोग्राम|जूल)$/)
  if (quantity)
    return quantity[1] + ' ' + { न्यूटन: 'N', मीटर: 'm', सेकंड: 's', किलोग्राम: 'kg', जूल: 'J' }[quantity[2]]
  if (
    /^[\p{Script=Latin}\d\s=×+%°²³^/().,-]+$/u.test(value) &&
    !/\b(hai|hain|ka|ki|se|aur|mein|ko|liye|hota|hoti|kyunki|isliye)\b/i.test(value)
  )
    return value
  return null
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
export function toEnglish(raw) {
  const s = clean(raw)
  if (!s) return ''
  if (
    /[\p{Script=Arabic}\p{Script=Han}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Gurmukhi}\p{Script=Gujarati}]/u.test(
      s,
    )
  )
    return null
  if (
    !hindi(s) &&
    !/\b(ka matlab|ka formula|hai|hain|kyunki|isliye|hota hai|aaj hum|aapko|samajh|kya|yeh|humne|karenge|padhenge)\b/i.test(
      s,
    )
  )
    return s
  const value = s.replace(/[।.!?]+$/, '')
  const relation = cause(value)
  if (relation) {
    const [left, right] = relation.map(englishPhrase)
    if (left && right) return cap(right) + ' because ' + left + '.'
    return null
  }
  const match = value.match(
    /^(.+?) (का मतलब|का अर्थ|का सूत्र|का मान|ka matlab|ka formula) (.+?)(?: है| होता है| hai| hota hai)?$/i,
  )
  if (match) {
    const a = englishPhrase(match[1]),
      b = englishPhrase(match[3])
    if (!a || !b) return null
    if (/सूत्र|formula/i.test(match[2])) return 'The formula for ' + a + ' is ' + b + '.'
    if (match[2] === 'का मान') return cap(a) + ' is ' + b + '.'
    return cap(a) + ' means ' + b + '.'
  }
  const phrase = englishPhrase(value)
  return phrase ? cap(phrase) + '.' : null
}
export function prepare(cues, mixed = false) {
  const ready = []
  let skipped = 0
  for (const cue of cues) {
    const kept = []
    for (const part of cue.text.split(/(?<=[.!?।])\s+|\n+/)) {
      const translated = mixed ? clean(part) : toEnglish(part)
      if (translated === null) skipped++
      else if (translated) kept.push(translated)
    }
    if (kept.length) ready.push({ ...cue, text: kept.join('\n') })
  }
  return { ready, skipped }
}

export function classify(s) {
  if (
    /\b(assume|assuming|assumption|provided that|under the condition|valid only|at constant|negligible|neglect|in the limit)\b/i.test(
      s,
    )
  )
    return 'Assumptions'
  if (/\b(where|denotes|stands for|represents|measured in|units of|is expressed in)\b/i.test(s))
    return 'Notation'
  if (
    /^(?:substitut|integrat|differentiat|rearrang|simplif|divid|multipl|tak(?:e|ing) the|solv(?:e|ing) for)/i.test(
      s,
    )
  )
    return 'Derivation'
  if (
    /\b(observed|experimental|uncertainty|measured value|standard deviation|confidence interval)\b/i.test(s)
  )
    return 'Evidence'
  if (/[∫∑∂∇≈⇌±]/u.test(s)) return 'Equations & data'
  if (/उदाहरण|मिसाल|जैसे कि|udaharan|jaise ki/i.test(s)) return 'Examples'
  if (/सावधान|ध्यान रखें|गलती|अपवाद|ध्यान दें/.test(s)) return 'Exceptions & cautions'
  if (cause(s) || /क्योंकि|इसलिए|के कारण/.test(s)) return 'Causes & effects'
  if (/सूत्र|समीकरण|बराबर/.test(s)) return 'Equations & data'
  if (subjectOf(s) || /कहते हैं|परिभाषा/.test(s)) return 'Definitions'
  if (/^(पहले|फिर|अंत में|चरण)/.test(s)) return 'Procedure'
  if (/\b(for example|for instance|such as|imagine|suppose)\b/i.test(s)) return 'Examples'
  if (/[=≤≥±]|\d+\s*(%|kg|km|Hz|m\/s)|\b(formula|equation|equals)\b/i.test(s)) return 'Equations & data'
  if (/\b(because|therefore|hence|as a result|leads to|due to)\b/i.test(s)) return 'Causes & effects'
  if (/\b(however|unless|except|mistake|never|warning|avoid)\b/i.test(s)) return 'Exceptions & cautions'
  if (/\b(means|is defined as|refers to|is called|is an?)\b/i.test(s)) return 'Definitions'
  if (/\b(first|next|finally|step|secondly)\b/i.test(s)) return 'Procedure'
  return 'Supporting details'
}

function guide(facts, ranked, topic, preferences) {
  const plan = composition(facts, preferences?.weights)
  preferences?.observe?.(plan)
  const core =
    facts.find((f) => f.kind === 'Definitions') ||
    ranked.find((f) => !['Examples', 'Exceptions & cautions'].includes(f.kind)) ||
    ranked[0]
  const subject = subjectOf(core.s)
  const local = facts.some((f) => !f.scan && hindi(f.s))
  const tr = (label) => (local ? hiLabels[label] || label : label)
  const title =
    subject ||
    (core.s.length < 58 ? core.s.replace(/[.!]$/, '') : core.keys.slice(0, 3).join(' · ') || 'Lecture')
  const out = [head(2, facts[0].time + '   ·   ' + title)]
  const card = (tone, emoji, label, content) => ({
    type: 'callout',
    attrs: { tone, emoji },
    content: [
      { type: 'paragraph', content: [{ ...text(tr(label)), marks: [{ type: 'bold' }] }] },
      ...content,
    ],
  })
  if (facts.some((f) => f.scan))
    out.push(para('From scanned slides · Check spelling and numbers against the video.'))
  out.push(card('blue', '💡', 'Main idea', [para(core.s)]))
  const flows = facts
    .filter((f) => !f.scan)
    .map((f) => cause(f.s))
    .filter(Boolean)
    .slice(0, plan.flowCount)
  const diagram = (pair) => ({ type: 'lectureFlow', content: pair.map(para) })
  for (const pair of flows) out.push(diagram(pair))
  // Only use arrows for relations present in the source. For procedures
  // with no causal assertion, prefer a numbered list or a step table.
  const groups = [
    ['Definitions', 'Terms to know'],
    ['Reaction', 'Reaction pathway', 'purple', '⚗'],
    ['Mechanism', 'Biological process', 'green', '❧'],
    ['Chronology', 'Sequence of events'],
    ['Complexity', 'Runtime & memory', 'blue', '⌘'],
    ['Proof', 'Proof steps'],
    ['Assumptions', 'Assumptions & limits', 'red', '⚑'],
    ['Notation', 'Symbols & units'],
    ['Derivation', 'Derivation'],
    ['Evidence', 'Experimental evidence'],
    ['Supporting details', 'What to remember'],
    ['Causes & effects', 'Why it happens'],
    ['Procedure', 'Step by step'],
    ['Equations & data', 'Formulas & measurements', 'purple', '∑'],
    ['Examples', 'Worked example', 'green', '✎'],
    ['Exceptions & cautions', 'Watch out', 'red', '⚠️'],
    ['Slide text', 'On the slide'],
  ]
  groups.sort(([a], [b]) => (plan.order.get(b) ?? -10) - (plan.order.get(a) ?? -10))
  for (const [kind, label, tone, icon] of groups) {
    const items = facts.filter((f) => f !== core && f.kind === kind).map((f) => f.s)
    if (!items.length) continue
    const body = items.length === 1 ? para(items[0]) : list(items)
    if (['Procedure', 'Derivation', 'Proof', 'Chronology', 'Mechanism'].includes(kind) && items.length > 1)
      body.type = 'orderedList'
    const sequential = ['Procedure', 'Derivation', 'Proof', 'Chronology', 'Mechanism'].includes(kind)
    if (sequential && items.length >= 2 && (plan.visual > 0.5 || (items.length >= 4 && plan.visual >= 0))) {
      out.push(
        head(3, tr(label)),
        table([[local ? 'क्रम' : 'Step', tr(label)], ...items.map((item, i) => [String(i + 1), item])]),
      )
      continue
    }
    if (kind === 'Notation' && plan.columns && items.length > 1) {
      const pairs = items.map((item) =>
        item.match(/^(.{1,36}?) (denotes|represents|stands for|is measured in) (.+)$/i),
      )
      if (pairs.every(Boolean)) {
        out.push(
          head(3, tr(label)),
          table([['Symbol', 'Meaning or unit'], ...pairs.map((m) => [m[1], m[2] + ' ' + m[3]])]),
        )
        continue
      }
    }
    if (plan.fold && ['Supporting details', 'Slide text'].includes(kind) && items.length > 1) {
      out.push({
        type: 'toggle',
        attrs: { open: false },
        content: [para(tr(label) + ' · ' + items.length), body],
      })
      continue
    }
    if (tone && (plan.detail >= -0.5 || kind === 'Exceptions & cautions'))
      out.push(card(tone, icon, label, [body]))
    else out.push(head(3, tr(label)), body)
  }
  // Only compare explicitly labelled values with a shared measurement and unit.
  const series = new Map()
  for (const f of facts) {
    if (f.scan) continue
    const match = f.s.match(
      /^([\p{L}][\p{L} .-]{1,30})\s*[(]([^()]{1,28})[)]\s*[:=]\s*(\d+(?:\.\d+)?)\s*(kg|g|N|J|m|W|s|km|Hz|%|m\/s²?)\.?$/u,
    )
    if (!match) continue
    const [, metric, label, value, unit] = match
    const key = metric.trim() + ' (' + unit + ')'
    if (!series.has(key)) series.set(key, [])
    series.get(key).push({ label, value, time: f.time })
  }
  for (const [key, rows] of series) {
    if (rows.length < 2 || new Set(rows.map((r) => r.label)).size !== rows.length) continue
    const max = Math.max(...rows.map((r) => Number(r.value)))
    if (!max || !Number.isFinite(max)) continue
    out.push(
      head(3, key),
      table([
        ['Source', 'Value', 'Relative size'],
        ...rows.map((r) => [
          r.label + ' · ' + r.time,
          r.value,
          '▰'.repeat(Math.round((10 * Number(r.value)) / max)) || (Number(r.value) ? '< 5%' : '0'),
        ]),
      ]),
    )
  }
  const prompts = [core, ...ranked.filter((f) => f !== core)]
    .filter((f) => f.cue !== f.s && !f.scan && !f.cue.startsWith('Recall at'))
    .slice(0, plan.recallCount)
  if (prompts.length) out.push(head(3, tr('Check your understanding')))
  for (const f of prompts)
    out.push({ type: 'toggle', attrs: { open: false }, content: [para(f.cue), para(f.s)] })
  return out
}

const sessionTopics = new WeakMap()
// Only compare near-synchronous claims with the same words and units.
// Keep both readings out of generated answers when numeric values differ.
export function reviewReadings(cues) {
  const candidates = new Map(),
    held = new Set()
  const lines = cues.flatMap((cue) => cue.text.split(/(?<=[.!?।])\s+|\n+/).map((text) => ({ ...cue, text })))
  for (const line of lines) {
    if (!line.source || !/\d/.test(line.text)) continue
    const values = []
    const key = line.text
      .trim()
      .replace(/[.!?।]$/, '')
      .replace(/^[A-Z](?=[a-z]{2})/, (c) => c.toLowerCase())
      .replace(/[−-]?\d+(?:\.\d+)?/g, (n) => {
        values.push(Number(n.replace('−', '-')))
        return '#'
      })
      .replace(/\s+/g, '')
    if (!/[\p{L}]/u.test(key)) continue
    const group = candidates.get(key) || []
    const disagreements = group.filter(
      (item) =>
        Boolean(item.line.slide) !== Boolean(line.slide) &&
        (item.line.source === 'Slide scan' || line.source === 'Slide scan') &&
        item.line.source !== line.source &&
        Math.abs(item.line.time - line.time) <= 10 &&
        item.values.some((n, i) => n !== values[i]),
    )
    for (const previous of disagreements) {
      held.add(previous.line)
      held.add(line)
    }
    group.push({ line, values })
    candidates.set(key, group)
  }
  if (!held.size) return { lines: cues, extra: [] }
  return {
    lines: lines.filter((line) => !held.has(line)),
    extra: [
      head(3, 'Check these numbers'),
      para('The slide and audio or transcript disagree. Replay this passage before using either value.'),
      table([
        ['Time', 'Source', 'Reading'],
        ...Array.from(held, (line) => [stamp(line.time), line.source, line.text]),
      ]),
    ],
  }
}

export function blocks(cues, style, seen = new Set(), preferences) {
  const { lines, extra } = reviewReadings(cues)
  return [...buildNotes(lines, style, seen, preferences), ...extra]
}

function buildNotes(cues, style, seen, preferences) {
  const facts = []
  const counts = new Map()
  for (const cue of cues) {
    for (const raw of cue.text.split(/(?<=[.!?।])\s+|\n+/)) {
      const s = clean(raw)
      if (!s || !words(s).length || seen.has(s)) continue
      seen.add(s)
      if (seen.size > 300) seen.delete(seen.values().next().value)
      const keys = [...new Set(terms(s))]
      for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1)
      facts.push({
        s,
        keys,
        scan: cue.source === 'Slide scan',
        time: stamp(cue.time),
        kind: cue.slide && classify(s) === 'Supporting details' ? 'Slide text' : classify(s),
      })
    }
  }
  if (!facts.length) return []
  for (const f of facts) {
    f.keys.sort((a, b) => counts.get(b) - counts.get(a))
    f.score =
      f.keys.slice(0, 5).reduce((sum, k) => sum + counts.get(k), 0) / Math.sqrt(1 + f.keys.length) +
      (f.kind === 'Supporting details' ? 0 : 1) +
      (/\b(important|remember|key point)\b/i.test(f.s) ? 3 : 0)
    const def = f.s.match(/^(.{2,55}?) (?:means|is defined as|refers to|is an?) /i)
    const key = f.keys[0]
    const equation = f.s.match(/^([^=]{1,60})=(.+)$/)
    const reason = f.s.match(/^(.{3,100}?) because /i)
    const result =
      f.kind === 'Examples' && f.s.match(/^(.*\d.*?)([0-9]+(?:\.[0-9]+)?) (N|kg|Hz|km|m|s|Pa|J|W)\.?$/)
    f.cue = result
      ? result[1] + '_____ ' + result[3]
      : equation
        ? equation[1].trim() + ' = _____'
        : reason
          ? 'Explain why ' + reason[1] + '.'
          : def
            ? 'What is ' + def[1] + '?'
            : key
              ? f.s.replace(new RegExp('(?<![\\p{L}\\p{N}])' + key + '(?![\\p{L}\\p{N}])', 'iu'), '_____')
              : 'Recall at ' + f.time
  }
  for (const f of facts) {
    const term = subjectOf(f.s)
    if (hindi(f.s) && term) f.cue = term + ' का क्या अर्थ है?'
    else if (hindi(f.s) && cause(f.s)) f.cue = cause(f.s)[1] + ' — क्यों?'
  }
  const ranked = [...facts].sort((a, b) => b.score - a.score)
  const topic = topicOf(facts.map((f) => f.s).join(' '), sessionTopics.get(seen))
  sessionTopics.set(seen, topic)
  if (style === 'Study guide') {
    for (const f of facts) {
      if (f.kind === 'Definitions' || f.scan) continue
      if (topic === 'chemistry' && /⇌|→|reacts? with|yields?/i.test(f.s)) f.kind = 'Reaction'
      if (topic === 'biology' && /uses|converts?|transports?|absorbs?|releases?|binds?|produces?/i.test(f.s))
        f.kind = 'Mechanism'
      if (topic === 'history' && /\b\d{3,4}\b/.test(f.s)) f.kind = 'Chronology'
      if (topic === 'computing' && /complexity|O\(|memory|runtime/i.test(f.s)) f.kind = 'Complexity'
      if (
        topic === 'math' &&
        /suppose|hence|therefore|it follows|by induction|simplifies to|for example, take|by definition/i.test(
          f.s,
        )
      )
        f.kind = 'Proof'
    }
    return decorate(guide(facts, ranked, topic, preferences), topic)
  }
  const title = ranked[0].keys.slice(0, 3).join(' · ') || 'Lecture'
  const out = [head(2, facts[0].time + '  ·  ' + title)]
  if (style === 'Cornell') {
    out.push(
      table([['Cue', 'Notes'], ...facts.map((f) => [f.cue, f.s])]),
      head(3, 'Summary'),
      para(ranked[0].s),
    )
  } else if (style === 'Flashcards') {
    for (const f of facts)
      out.push({ type: 'toggle', attrs: { open: false }, content: [para(f.cue), para(f.s)] })
  } else if (style === 'Timeline') {
    out.push(table([['Time', 'Lecture'], ...facts.map((f) => [f.time, f.s])]))
  } else if (style === 'Exam review') {
    const focus = ranked.slice(0, 3)
    out.push(head(3, 'Test yourself'), list(focus.map((f) => f.cue)), {
      type: 'toggle',
      attrs: { open: false },
      content: [para('Answer key'), list(focus.map((f) => f.s))],
    })
    if (ranked.length > 3) out.push(head(3, 'Also review'), list(ranked.slice(3).map((f) => f.s)))
  } else {
    const main = ranked.slice(0, Math.ceil(facts.length / 4))
    out.push(head(3, 'Key points'), list(main.map((f) => f.s)))
    const rest = facts.filter((f) => !main.includes(f))
    for (const kind of new Set(rest.map((f) => f.kind)))
      out.push(head(3, kind), list(rest.filter((f) => f.kind === kind).map((f) => f.s)))
  }
  return decorate(out, topic)
}

export function captions(data) {
  const cues = []
  for (const part of data.replace(/\r/g, '').split(/\n\s*\n/)) {
    const m = part.match(/^(\d+:)?(\d{2}):(\d{2})[.,](\d{3})\s+-->[^\n]*\n([\s\S]+)/m)
    if (m)
      cues.push({
        time: parseInt(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000,
        text: m[5]
          .replace(/<[^>]*>/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
      })
  }
  return cues.sort((a, b) => a.time - b.time)
}
// Prefer natural breaks after two seconds. Bound latency in noisy or continuous audio.
export function cutAtPause(elapsed, quiet, heard) {
  return elapsed >= 6000 || (elapsed >= 2000 && heard && quiet >= 320)
}

export function capture(stream, upload, finish, fail) {
  let context, meter, samples
  try {
    context = new AudioContext()
    meter = context.createAnalyser()
    meter.fftSize = 2048
    context.createMediaStreamSource(stream).connect(meter)
    samples = new Float32Array(meter.fftSize)
    context.resume().catch(() => {})
  } catch {
    meter = null
  }
  let timer,
    recorder,
    stopped = false,
    pending = 0
  let chain = Promise.resolve()
  const start = performance.now()
  function stop() {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    context?.close().catch(() => {})
    if (recorder?.state === 'recording') recorder.stop()
    stream.getTracks().forEach((track) => track.stop())
  }
  function record() {
    const began = performance.now()
    const offset = Math.floor((began - start) / 1000)
    const chunks = []
    try {
      recorder = new MediaRecorder(new MediaStream(stream.getAudioTracks()), { mimeType: 'audio/webm' })
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onerror = () => {
        stop()
        fail('Recording interrupted.')
      }
      recorder.onstop = () => {
        clearTimeout(timer)
        const clip = new Blob(chunks, { type: 'audio/webm' })
        if (++pending > 4) {
          stop()
          fail('Processing fell behind. Capture stopped before this section.')
          return
        }
        chain = chain.then(() => clip.size && upload(clip, offset)).finally(() => pending--)
        chain.catch((error) => {
          stop()
          fail(error.message)
        })
        if (stopped) chain.then(finish, () => {})
        else record()
      }
      recorder.start()
      let lastSound
      function check() {
        if (stopped || recorder.state !== 'recording') return
        const now = performance.now()
        if (meter && context.state === 'running') {
          meter.getFloatTimeDomainData(samples)
          let power = 0
          for (const sample of samples) power += sample * sample
          if (power / samples.length > 0.000025) lastSound = now
        }
        if (cutAtPause(now - began, now - lastSound, lastSound !== undefined)) recorder.stop()
        else timer = setTimeout(check, meter ? 80 : 6000)
      }
      timer = setTimeout(check, meter ? 80 : 6000)
    } catch {
      stop()
      fail('This browser cannot record WebM. Try desktop Chrome.')
    }
  }
  stream.getTracks().forEach((track) => track.addEventListener('ended', stop))
  record()
  return stop
}

// Rolling subtitles often repeat the end of the previous line.
export function assemble(cues) {
  const output = []
  let previous = []
  for (const cue of cues) {
    if (!clean(cue.text)) continue
    if (cue.slide) {
      output.push(cue)
      continue
    }
    const tokens = cue.text.trim().split(/\s+/)
    let n = Math.min(previous.length, tokens.length)
    while (n && previous.slice(-n).join(' ') !== tokens.slice(0, n).join(' ')) n--
    previous = tokens
    const value = tokens.slice(n).join(' ')
    if (!value) continue
    const last = output.at(-1)
    if (
      last &&
      !last.slide &&
      !last.text.includes('=') &&
      !value.includes('=') &&
      last.source === cue.source &&
      !/[.!?।]$/.test(last.text) &&
      cue.time - last.time < 12 &&
      cue.time >= last.time
    )
      last.text += ' ' + value
    else output.push({ ...cue, text: value })
  }
  return output
}

export function sections(cues, style, seen = new Set(), mixed = false, report = () => {}, preferences) {
  let group = []
  const result = []
  function flush() {
    result.push(...blocks(group, style, seen, preferences))
    group = []
  }
  const { ready, skipped } = prepare(assemble(cues), mixed)
  report(skipped)
  for (const cue of ready) {
    if (group.length && (cue.time - group[0].time >= 45 || cue.time < group[0].time || group.length >= 10))
      flush()
    group.push(cue)
  }
  flush()
  return result
}

// Printable, script-free copy of this session, with native disclosure controls.
export function studySheet(cues, mixed = false, preferences) {
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  let theme = themeFor('general')
  function render(n) {
    if (n.type === 'text') {
      let value = escape(n.text)
      for (const mark of n.marks || []) {
        const tag = { bold: 'strong', highlight: 'mark', underline: 'u' }[mark.type]
        if (tag === 'mark') {
          value = '<mark style="background:' + theme.accent + '99">' + value + '</mark>'
          continue
        }
        if (tag) value = '<' + tag + '>' + value + '</' + tag + '>'
      }
      return value
    }
    if (n.type === 'heading' && n.attrs.level === 2) theme = themeFor(n.attrs.lectureTopic)
    const body = n.content.map(render)
    if (n.type === 'lectureFlow')
      return '<figure class="agram-flow"><div>' + body.join('') + '</div></figure>'
    if (n.type === 'toggle') return '<details><summary>' + body[0] + '</summary>' + body[1] + '</details>'
    if (n.type === 'callout' && n.attrs.emoji === theme.icon)
      return '<aside style="--ink:' + theme.ink + ';--paper:' + theme.base + '">' + body.join('') + '</aside>'
    if (n.type === 'callout') return '<aside class="' + n.attrs.tone + '">' + body.join('') + '</aside>'
    if (n.type === 'heading' && n.attrs.level === 2) {
      const [time, ...rest] = body[0].split('   ·   ')
      return (
        '<h2 data-lecture="' +
        (n.attrs.lectureTopic || 'general') +
        '"><time>' +
        time +
        '</time>' +
        rest.join('   ·   ') +
        '</h2>'
      )
    }
    const tag = {
      table: 'table',
      tableRow: 'tr',
      tableCell: 'td',
      tableHeader: 'th',
      paragraph: 'p',
      bulletList: 'ul',
      orderedList: 'ol',
      listItem: 'li',
      heading: 'h3',
    }[n.type]
    return '<' + tag + '>' + body.join('') + '</' + tag + '>'
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agram Live · Study guide</title><style>
*{box-sizing:border-box}body{max-width:800px;padding:4vw;margin:auto;color:#192e3c;font:17px/1.56 system-ui;overflow-wrap:anywhere}
header{display:flex;justify-content:space-between;color:#166555;font-size:13px;letter-spacing:.1em;text-transform:uppercase;border-bottom:2px solid;padding-bottom:12px}
h2{font:600 2.15em Georgia;margin:1.1em 0 .5em;break-after:avoid}time{display:block;color:#526c7a;font:14px monospace;margin-bottom:6px}
h3{font-size:1.08em;margin:24px 0 4px;break-after:avoid}p{margin:4px 0}
aside{padding:14px 20px;margin:16px 0;border-left:4px solid var(--ink);border-radius:0 12px 12px 0;background:var(--paper);break-inside:avoid}
aside p:first-child{color:var(--ink);font:700 13px system-ui;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px}
aside li p:first-child{font:inherit;text-transform:none;letter-spacing:normal}
.blue{--ink:#205884;--paper:#edf6fd}.green{--ink:#165f50;--paper:#e9f7ef}.purple{--ink:#5a4294;--paper:#f4f0fc}.red{--ink:#943e2d;--paper:#fff1e9}
details{border-bottom:1px solid #dae4e6;padding:10px 0;break-inside:avoid}summary{cursor:pointer;color:#165f50;font-weight:600}summary p{display:inline}
@media print{body{font-size:11pt;padding:0;print-color-adjust:exact}}
${paper}
${topicCSS}
table{border-collapse:collapse;width:100%;font-size:.9em}td,th{padding:8px 4px;text-align:left;border-bottom:1px solid #dedccb}td:last-child{color:#217261;font-size:clamp(10px,2.6vw,16px)}header strong{display:flex;align-items:center;gap:12px}header{align-items:center}header svg{width:56px}mark{background:#ffdf7880;border-radius:4px}u{text-underline-offset:4px;text-decoration:2px #d37650 wavy}
</style><header><strong>${pencil} Agram Live</strong>Study guide</header>${sections(cues, 'Study guide', new Set(), mixed, undefined, preferences).map(render).join('')}</html>`
}
