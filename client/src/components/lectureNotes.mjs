// Agram Live note layouts. Turns a lecture model (lecture.mjs) into editable
// notebook content (Tiptap JSON) or a printable HTML study guide.
import { clock, duration, titleCase, noted } from './lecture.mjs'
import { split } from './noteform.mjs'
import { emphasize, reviewReadings } from './notes.mjs'
import { topicOf, decorate, themeFor, topicCSS } from './topics.mjs'
import { composition } from './adaptive.mjs'
import { paper, pencil } from './ink.mjs'

export const styles = ['Study guide', 'Detailed outline', 'Cornell', 'Flashcards', 'Exam review', 'Timeline']

// ---------------------------------------------------------------- nodes
const text = (value, marks) => (marks?.length ? { type: 'text', text: value, marks } : { type: 'text', text: value })
const bold = (value) => text(value, [{ type: 'bold' }])
const italic = (value) => text(value, [{ type: 'italic' }])
const para = (value) => ({ type: 'paragraph', content: typeof value === 'string' ? emphasize(value) : value })
const plain = (value) => ({ type: 'paragraph', content: [text(value)] })
const head = (level, content) => ({
  type: 'heading',
  attrs: { level },
  content: typeof content === 'string' ? [text(content)] : content,
})
const bullets = (items, ordered = false) => ({
  type: ordered ? 'orderedList' : 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [Array.isArray(item) ? { type: 'paragraph', content: item } : para(item)] })),
})
const callout = (tone, emoji, label, content) => ({
  type: 'callout',
  attrs: { tone, emoji },
  content: [{ type: 'paragraph', content: [bold(label)] }, ...content],
})
const toggle = (summary, content, open = false) => ({
  type: 'toggle',
  attrs: { open },
  content: [{ type: 'paragraph', content: typeof summary === 'string' ? [text(summary)] : summary }, ...content],
})
const table = (rows) => ({
  type: 'table',
  content: rows.map((row, i) => ({
    type: 'tableRow',
    content: row.map((cell) => ({
      type: i ? 'tableCell' : 'tableHeader',
      content: [Array.isArray(cell) ? { type: 'paragraph', content: cell } : para(cell)],
    })),
  })),
})
const flow = (pair) => ({ type: 'lectureFlow', content: pair.map((s) => para(s.charAt(0).toUpperCase() + s.slice(1))) })
const short = (s, n = 240) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s)

// Only YouTube watch links are trusted for jump-to-time links.
export function videoLink(url) {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^(?:www\.|m\.)/, '')
    let id = null
    if (host === 'youtube.com' && u.pathname === '/watch') id = u.searchParams.get('v')
    else if (host === 'youtu.be') id = u.pathname.slice(1)
    else if (host === 'youtube.com' && /^\/(?:live|embed|shorts)\//.test(u.pathname)) id = u.pathname.split('/')[2]
    return id && /^[\w-]{6,20}$/.test(id) ? 'https://www.youtube.com/watch?v=' + id : null
  } catch {
    return null
  }
}
function time(model, seconds, label = clock(seconds)) {
  if (!model.timed) return text(label)
  const base = model.link && videoLink(model.link)
  return base ? text(label, [{ type: 'link', attrs: { href: base + '&t=' + Math.floor(seconds) + 's' } }]) : text(label)
}
const at = (model, seconds) => (model.timed ? [text(' · '), time(model, seconds)] : [])

// ---------------------------------------------------------------- note lines
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A note as inline content: "Term: meaning", "Subject — what about it", arrows kept.
function noteInline(n, strip) {
  let t = n.text
  if (strip) {
    const re = new RegExp('^' + escapeRe(strip) + '(?:\\s+—\\s+|\\s+|:\\s*)', 'i')
    if (re.test(t)) t = t.replace(re, '')
    t = t.charAt(0).toUpperCase() + t.slice(1)
  }
  const star = n.stressed ? [bold('★ ')] : []
  if (n.kind === 'definition' && !strip) return [...star, bold(n.term + ': '), ...emphasize(t)]
  const dash = t.indexOf(' — ')
  if (!strip && n.kind === 'property' && dash > 0 && dash < 50) return [...star, bold(t.slice(0, dash)), text(' — '), ...emphasize(t.slice(dash + 3))]
  return [...star, ...emphasize(t)]
}
// A list item, with long notes broken into a head and sub-points.
function noteItem(model, n, strip) {
  const { head, subs } = split(n.text)
  const base = noteInline({ ...n, text: head }, strip)
  const item = { type: 'listItem', content: [{ type: 'paragraph', content: [...base, ...at(model, n.time)] }] }
  if (subs.length) item.content.push(bullets(subs.map((x) => emphasize(x))))
  return item
}
const list = (items) => ({ type: 'bulletList', content: items })
// Note form of any sentence-like item (examples, cautions, stressed points).
const brief = (s) => (s.note?.text || noted(s)?.text || s.text).replace(/[.]$/, '')

// ---------------------------------------------------------------- shared pieces
function meta(model) {
  const parts = ['Agram Live notes']
  if (model.timed && model.span > 30) parts.push(duration(model.span))
  parts.push(model.sections.length + (model.sections.length === 1 ? ' topic' : ' topics'))
  if (model.sources.length) parts.push(model.sources.slice(0, 3).join(' + '))
  return parts.join(' · ')
}
function warnings(model) {
  const out = []
  if (model.experimental)
    out.push({ type: 'paragraph', content: [bold('Experimental English transcription · Check all notes against the lecture.')] })
  if (model.scanned) out.push(plain('Includes text read from slides. Check spelling and numbers against the video.'))
  if (model.skipped) out.push(plain(model.skipped + ' passages needed translation and were left out. Choose Mix of languages to keep them.'))
  return out
}
function sectionHeading(model, sec) {
  return head(2, model.timed ? [time(model, sec.start), text('  ·  ' + sec.title)] : [text(sec.title)])
}
function glossaryRows(model, list) {
  return list.map((d) => [[bold(d.term)], [...emphasize(short(d.note || d.meaning, 220)), ...at(model, d.time)]])
}
function questionToggle(model, q) {
  const content = [para(q.a)]
  if (model.timed) content.push({ type: 'paragraph', content: [italic('Revisit '), time(model, q.time)] })
  return toggle([bold(q.q)], content)
}
function transcriptToggle(model, sec) {
  const content = sec.transcript.map((p) => ({
    type: 'paragraph',
    content: [
      ...(model.timed ? [time(model, p.time, '[' + clock(p.time) + ']'), text(' ')] : []),
      ...(p.audience ? [italic('Student: ')] : []),
      text(p.text),
    ],
  }))
  const label = model.timed ? 'Transcript · ' + clock(sec.start) + '–' + clock(sec.end) : 'Transcript'
  return toggle([text(label)], content.length ? content : [plain('')])
}
function slidesToggle(sec) {
  const content = sec.slides.slice(0, 12).map((s) => plain(short(s.text.replace(/\s*\n\s*/g, ' · '), 500)))
  return toggle([text('On the slides · ' + sec.slides.length)], content)
}
function plan(sec, preferences) {
  const facts = sec.sentences.map((s) => ({ kind: s.definition ? 'Definitions' : s.formula ? 'Equations & data' : s.example ? 'Examples' : s.kind, s: s.text, score: s.score }))
  const value = composition(facts, preferences?.weights)
  preferences?.observe?.(value)
  return value
}
const pointsNotDefined = (sec) => {
  const defs = new Set(sec.definitions.map((d) => d.meaning))
  return sec.points.filter((p) => !defs.has(p.text))
}

// ---------------------------------------------------------------- overview
export function renderOverview(model, style = 'Study guide') {
  const out = [head(2, model.title), { type: 'paragraph', content: [italic(meta(model))] }, ...warnings(model)]
  if (!model.sections.length) return out
  if (style === 'Flashcards' || style === 'Timeline') return out
  if (model.glance.length) {
    out.push(
      callout(
        'blue',
        '💡',
        style === 'Exam review' ? 'What this lecture covered' : 'At a glance',
        [bullets(model.glance.map((g) => [bold(g.sec.title + ': '), ...emphasize(g.sec.gist || brief(g.point)), ...at(model, g.point.time)]))],
      ),
    )
  }
  if (model.sections.length > 1) {
    out.push(
      head(3, 'Topics'),
      table([
        model.timed ? ['Time', 'Topic', 'Key ideas'] : ['Topic', 'Key ideas'],
        ...model.sections.map((sec) => [
          ...(model.timed ? [[time(model, sec.start)]] : []),
          [bold(sec.title)],
          sec.keywords.filter((k) => k.toLowerCase() !== sec.title.toLowerCase()).slice(0, 3).join(' · ') || '—',
        ]),
      ]),
    )
  }
  if (style === 'Cornell') return out
  if (model.glossary.length)
    out.push(callout('purple', '📖', 'Key terms', [table([['Term', 'Meaning'], ...glossaryRows(model, model.glossary.slice(0, 20))])]))
  if (model.formulas.length)
    out.push(
      callout('purple', '∑', 'Formulas & relations', [
        bullets(model.formulas.slice(0, 14).map((f) => [text(f.text, [{ type: 'code' }]), ...at(model, f.time)])),
      ]),
    )
  if (model.stressed.length)
    out.push(
      callout('red', '❗', style === 'Exam review' ? 'Most likely to be examined' : 'The lecturer stressed', [
        bullets(model.stressed.slice(0, 8).map((s) => [...emphasize(brief(s)), ...at(model, s.time)])),
      ]),
    )
  if (model.logistics.length)
    out.push(callout('yellow', '📌', 'Course admin', [bullets(model.logistics.map((s) => [...emphasize(brief(s)), ...at(model, s.time)]))]))
  return out
}

// ---------------------------------------------------------------- one topic
export function renderSection(model, sec, style = 'Study guide', { preferences, transcript = true } = {}) {
  const out = [sectionHeading(model, sec)]
  const details = sec.sentences.filter((s) => !s.audience && !s.logistics && s.words >= 4 && s.score > -0.6)
  if (style === 'Detailed outline') {
    const key = new Set(sec.points)
    out.push(bullets(details.map((s) => (key.has(s) ? [bold(brief(s))] : emphasize(brief(s))))))
    if (sec.definitions.length) out.push(head(3, 'Terms'), bullets(sec.definitions.map((d) => [bold(d.term + ': '), ...emphasize(short(d.meaning))])))
    if (sec.slides.length) out.push(slidesToggle(sec))
    return out
  }
  if (style === 'Cornell') {
    const rows = sec.points.map((p) => {
      const d = sec.definitions.find((x) => x.meaning === p.text)
      const q = sec.asked.find((a) => a.a.includes(p.text))
      const cue = d ? 'What is ' + d.term + '?' : q ? q.q : p.terms.length ? titleCase(sec.keywords.find((k) => p.text.toLowerCase().includes(k.toLowerCase())) || sec.title) : sec.title
      return [cue, [...emphasize(brief(p)), ...at(model, p.time)]]
    })
    out.push(table([['Cues', 'Notes'], ...rows]))
    const summary = [...sec.points].sort((a, b) => b.score - a.score).slice(0, 2).sort((a, b) => a.time - b.time)
    out.push({ type: 'paragraph', content: [bold('Summary: '), ...emphasize(sec.gist || summary.map((p) => brief(p)).join('; '))] })
    if (transcript) out.push(transcriptToggle(model, sec))
    return out
  }
  if (style === 'Flashcards') {
    const cards = []
    for (const d of sec.definitions.filter((d) => d.strong)) cards.push({ q: (/[^s]s$|ions$|ies$/i.test(d.term) ? 'What are ' : 'What is ') + d.term + '?', a: d.meaning, time: d.time })
    for (const f of sec.formulas.slice(0, 3)) cards.push({ q: 'Relation: ' + f.text.split(/\s*[=≈∝]\s*/)[0] + ' = ?', a: f.text, time: f.time })
    for (const q of sec.asked.slice(0, 3)) cards.push(q)
    for (const p of sec.points) if (cards.length < 8 && !cards.some((c) => c.a === p.text)) {
      const k = sec.keywords.find((k) => new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(p.text))
      if (k && p.text.length - k.length > 25) cards.push({ q: p.text.replace(new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'), '_____'), a: k + ' — ' + p.text, time: p.time })
    }
    if (!cards.length) for (const p of sec.points.slice(0, 2)) cards.push({ q: 'Explain: ' + sec.title, a: p.text, time: p.time })
    out.push(...cards.map((c) => questionToggle(model, c)))
    return out
  }
  if (style === 'Timeline') {
    out.push(table([model.timed ? ['Time', 'What happened'] : ['#', 'What happened'], ...sec.notes.map((n, i) => [model.timed ? [time(model, n.time)] : String(i + 1), noteInline(n)])]))
    return out
  }
  if (style === 'Exam review') {
    const know = [...sec.definitions.filter((d) => d.strong).map((d) => [bold(d.term + ': '), ...emphasize(short(d.note || d.meaning))]), ...sec.formulas.slice(0, 3).map((f) => [text(f.text, [{ type: 'code' }])])]
    out.push(list(sec.notes.map((n) => noteItem(model, n))))
    if (know.length) out.push(callout('purple', '🎯', 'Know this', [bullets(know)]))
    for (const c of sec.cautions.slice(0, 2)) out.push(callout('red', '⚠️', 'Common mistake', [para(brief(c))]))
    return out
  }
  // Study guide: written like a good student's notebook page.
  const p = plan(sec, preferences)
  if (sec.gist) out.push({ type: 'paragraph', content: [bold('In short: '), ...emphasize(sec.gist)] })
  for (const sl of sec.slideOutline) {
    out.push(head(3, [text('🖥 ' + sl.title), ...(sl.scan ? [italic('  · read from screen')] : []), ...at(model, sl.time)]))
    const rows = sl.bullets.map((b) => {
      const subs = b.notes.map((n) => noteItem(model, n))
      if (b.text === null) return subs[0]
      const item = { type: 'listItem', content: [para(b.text)] }
      if (subs.length) item.content.push(list(subs))
      return item
    })
    if (rows.length) out.push(list(rows))
  }
  const defined = new Set(sec.definitions.map((d) => d.term.toLowerCase()))
  const drawn = new Set(sec.chains.length ? [] : sec.diagrams.slice(0, Math.max(1, p.flowCount)))
  const keep = (n) => !drawn.has(n) && !(n.kind === 'definition' && defined.has(n.term.toLowerCase())) && n.text !== sec.gist
  const sameAsTitle = (c) => c.toLowerCase().replace(/s$/, '') === sec.title.toLowerCase().replace(/s$/, '')
  const items = []
  for (const g of sec.outline.groups) {
    const notes = g.notes.filter(keep)
    if (!notes.length) continue
    if (sameAsTitle(g.concept)) {
      for (const n of notes) items.push({ ...noteItem(model, n), time: n.time })
      continue
    }
    items.push({
      type: 'listItem',
      content: [{ type: 'paragraph', content: [bold(g.concept.charAt(0).toUpperCase() + g.concept.slice(1))] }, list(notes.map((n) => noteItem(model, n, g.concept)))],
      time: g.time,
    })
  }
  for (const n of sec.outline.loose) if (keep(n)) items.push({ ...noteItem(model, n), time: n.time })
  items.sort((x, y) => x.time - y.time)
  if (items.length) out.push(list(items.map(({ time, ...item }) => item)))
  const defs = sec.definitions.filter((d) => d.strong || (d.note || '').length < 160)
  if (defs.length) out.push(callout('purple', '📖', 'Terms', [bullets(defs.map((d) => [bold(d.term + ': '), ...emphasize(short(d.note || d.meaning, 200))]))]))
  if (sec.formulas.length) out.push(callout('purple', '∑', 'Formulas', [bullets(sec.formulas.slice(0, 6).map((f) => [text(f.text, [{ type: 'code' }]), ...at(model, f.time)]))]))
  if (sec.chains.length) out.push(callout('blue', '🔗', 'How it connects', sec.chains.slice(0, 2).map((c) => para(c.join(' → ')))))
  else for (const n of drawn) out.push(flow([n.from, n.to]))
  if (sec.steps.length >= 3) out.push(head(3, 'Step by step'), bullets(sec.steps.map((s) => brief(s)), true))
  for (const ex of sec.examples.slice(0, p.fold ? 1 : 2)) {
    const body = [para('e.g. ' + ex.map((s) => brief(s)).join('; ').replace(/^e\.g\.\s+e\.g\.\s*/i, 'e.g. '))]
    out.push(p.fold ? toggle([bold('Worked example')], body) : callout('green', '✎', 'Worked example', body))
  }
  if (sec.cautions.length) out.push(callout('red', '⚠️', 'Watch out', [bullets(sec.cautions.slice(0, 2).map((s) => brief(s)))]))
  if (sec.asked.length) {
    const asked = sec.asked.slice(0, Math.max(1, p.recallCount))
    out.push(toggle([text('Questions raised in class · ' + asked.length)], asked.flatMap((q) => [{ type: 'paragraph', content: [bold(q.q)] }, para('→ ' + (q.brief || q.a))])))
  }
  if (sec.slides.length) out.push(slidesToggle(sec))
  if (transcript) out.push(transcriptToggle(model, sec))
  return out
}

// ---------------------------------------------------------------- live draft
export const DRAFT_LABEL = 'In progress · '
// The topic still being taught. It is replaced in place until the topic is finished.
export function renderDraft(model, draft) {
  const points = draft.points.length ? draft.points.map((p) => [...emphasize(p.text), ...at(model, p.time)]) : [[italic('Listening…')]]
  return callout('grey', '✍️', DRAFT_LABEL + (draft.title || 'Listening'), [
    bullets(points),
    { type: 'paragraph', content: [italic('Agram Live is still listening. This becomes a full topic when the lecturer moves on.')] },
  ])
}

// ---------------------------------------------------------------- closing
export function renderClosing(model, style = 'Study guide', cues = model.cues || []) {
  const out = []
  const questions = model.questions
  if (questions.length && style !== 'Timeline' && style !== 'Detailed outline') {
    if (style === 'Exam review') {
      out.push(head(2, 'Practice questions'), bullets(questions.slice(0, 15).map((q) => q.q), true))
      out.push(toggle([bold('Answer key')], [bullets(questions.slice(0, 15).map((q) => [...emphasize(short(q.a, 300)), ...at(model, q.time)]), true)]))
    } else if (style !== 'Flashcards') {
      out.push(head(2, 'Review questions'), { type: 'paragraph', content: [italic('Answer from memory first, then open each one to check.')] })
      out.push(...questions.slice(0, 16).map((q) => questionToggle(model, q)))
    }
  }
  const { extra } = reviewReadings(cues)
  out.push(...extra)
  return out
}

export function renderLecture(model, style = 'Study guide', options = {}) {
  const topic = topicOf(model.sentences.map((s) => s.text).join(' ').slice(0, 60000))
  const nodes = [
    ...renderOverview(model, style),
    ...model.sections.flatMap((sec) => renderSection(model, sec, style, options)),
    ...renderClosing(model, style),
  ]
  return fit(decorate(nodes, topic))
}
export const lectureTopic = (model) => topicOf(model.sentences.map((s) => s.text).join(' ').slice(0, 60000))

// Keep pages within Agram's save limits: drop transcripts from the end first.
export function fit(nodes, limit = 700000) {
  let size = JSON.stringify(nodes).length
  if (size <= limit) return nodes
  const out = [...nodes]
  for (let i = out.length - 1; i >= 0 && size > limit; i--) {
    const n = out[i]
    if (n.type === 'toggle' && /^Transcript/.test(n.content?.[0]?.content?.[0]?.text || '')) {
      size -= JSON.stringify(n).length
      out.splice(i, 1)
    }
  }
  return out
}

// ---------------------------------------------------------------- HTML
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
export function toHTML(nodes) {
  let theme = themeFor('general')
  function render(n) {
    if (n.type === 'text') {
      let value = escape(n.text)
      for (const mark of n.marks || []) {
        if (mark.type === 'highlight') value = '<mark style="background:' + escape(theme.accent) + '99">' + value + '</mark>'
        else if (mark.type === 'link' && /^https:\/\/www\.youtube\.com\/watch\?/.test(mark.attrs?.href || ''))
          value = '<a href="' + escape(mark.attrs.href) + '" rel="noopener noreferrer" target="_blank">' + value + '</a>'
        else {
          const tag = { bold: 'strong', italic: 'em', underline: 'u', code: 'code' }[mark.type]
          if (tag) value = '<' + tag + '>' + value + '</' + tag + '>'
        }
      }
      return value
    }
    if (n.type === 'heading' && n.attrs.level === 2 && n.attrs.lectureTopic) theme = themeFor(n.attrs.lectureTopic)
    const body = (n.content || []).map(render)
    switch (n.type) {
      case 'lectureFlow':
        return '<figure class="agram-flow"><div>' + body.join('') + '</div></figure>'
      case 'toggle':
        return '<details' + (n.attrs?.open ? ' open' : '') + '><summary>' + body[0] + '</summary>' + body.slice(1).join('') + '</details>'
      case 'callout':
        return '<aside class="' + escape(n.attrs?.tone || 'blue') + '">' + body.join('') + '</aside>'
      case 'heading':
        return n.attrs.level === 2
          ? '<h2 data-lecture="' + escape(n.attrs.lectureTopic || 'general') + '">' + body.join('') + '</h2>'
          : '<h3>' + body.join('') + '</h3>'
      default: {
        const tag = { table: 'table', tableRow: 'tr', tableCell: 'td', tableHeader: 'th', paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li' }[n.type]
        return tag ? '<' + tag + '>' + body.join('') + '</' + tag + '>' : body.join('')
      }
    }
  }
  return nodes.map(render).join('')
}
export function lectureSheet(model, style = 'Study guide', options = {}) {
  const nodes = renderLecture(model, style, options)
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(model.title)} · Agram Live</title><style>
*{box-sizing:border-box}body{max-width:820px;padding:4vw;margin:auto;color:#192e3c;background:#fffdf8;font:17px/1.6 system-ui;overflow-wrap:anywhere}
header{display:flex;justify-content:space-between;align-items:center;color:#166555;font-size:13px;letter-spacing:.1em;text-transform:uppercase;border-bottom:2px solid;padding-bottom:12px}
header strong{display:flex;align-items:center;gap:12px}header svg{width:56px}
h2{font:600 1.9em Georgia,serif;margin:1.4em 0 .5em;break-after:avoid}h2 a{color:inherit}h3{font-size:1.08em;margin:24px 0 6px;break-after:avoid}p{margin:6px 0}
a{color:#1d6b8f;text-underline-offset:3px}ul,ol{padding-left:1.3em}li{margin:4px 0}
aside{padding:12px 18px;margin:16px 0;border-left:4px solid var(--ink);border-radius:0 12px 12px 0;background:var(--paper);break-inside:avoid}
aside>p:first-child{color:var(--ink);font:700 12px system-ui;letter-spacing:.08em;text-transform:uppercase;margin-bottom:6px}
.blue{--ink:#205884;--paper:#edf6fd}.green{--ink:#165f50;--paper:#e9f7ef}.purple{--ink:#5a4294;--paper:#f4f0fc}.red{--ink:#943e2d;--paper:#fff1e9}.yellow{--ink:#7a5a12;--paper:#fff8e1}.grey{--ink:#4b5563;--paper:#f3f4f6}
details{border-bottom:1px solid #dae4e6;padding:9px 0;break-inside:avoid}summary{cursor:pointer;color:#165f50;font-weight:600}summary p{display:inline}
code{font:15px ui-monospace,monospace;background:#f1efe6;padding:1px 5px;border-radius:5px}
table{border-collapse:collapse;width:100%;font-size:.92em;margin:8px 0}td,th{padding:7px 6px;text-align:left;vertical-align:top;border-bottom:1px solid #dedccb}
mark{background:#ffdf7880;border-radius:4px}u{text-underline-offset:4px;text-decoration:2px #d37650 wavy}
@media print{body{font-size:11pt;padding:0;background:#fff;print-color-adjust:exact}details{border:0}details>*{display:block}}
${paper}
${topicCSS}
</style><header><strong>${pencil} Agram Live</strong>${escape(style)}</header>${toHTML(nodes)}</html>`
}
