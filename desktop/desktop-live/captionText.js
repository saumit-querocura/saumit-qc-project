// Windows Live Captions shows a rolling box of recent speech and keeps
// correcting the newest words. This turns that box into finished sentences,
// each sent once: a sentence counts as finished when the recogniser has moved
// on to the next one, or when the session stops.
const key = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function sentences(text) {
  const out = []
  for (const line of text.split(/\r?\n+/)) {
    const parts = line.match(/[^.!?।]+(?:[.!?।]+["')\]]*|$)/gu) || []
    for (const p of parts) {
      const s = p.replace(/\s+/g, ' ').trim()
      if (s) out.push(s)
    }
  }
  return out
}

function createCaptionStream(emit, { maxWords = 40 } = {}) {
  const sent = new Set()
  const order = []
  let pending = ''
  function remember(s) {
    const k = key(s)
    sent.add(k)
    order.push(k)
    if (order.length > 400) sent.delete(order.shift())
  }
  function send(s) {
    const k = key(s)
    if (!k || sent.has(k)) return
    // A sentence already sent may come back with a few more words: send only what is new.
    for (const old of order.slice(-6)) {
      if (k.startsWith(old + ' ')) {
        const extra = s.split(/\s+/).slice(old.split(' ').length).join(' ')
        remember(s)
        if (key(extra)) emit(extra)
        return
      }
    }
    // A late fix of a sentence already sent ("in the cell" → "in the cells") is not new.
    const words = k.split(' ')
    for (const old of order.slice(-6)) {
      const prev = new Set(old.split(' '))
      const same = words.filter((w) => prev.has(w)).length
      if (words.length >= 4 && same / Math.max(words.length, prev.size) >= 0.75) {
        remember(s)
        return
      }
    }
    remember(s)
    emit(s)
  }
  return {
    push(text) {
      if (typeof text !== 'string') return
      const list = sentences(text)
      if (!list.length) return
      // Every sentence but the last is finished.
      for (const s of list.slice(0, -1)) send(s)
      let last = list.at(-1)
      // Speech without punctuation: let long runs through in pieces.
      const words = last.split(/\s+/)
      if (words.length > maxWords) {
        const cut = words.length - 10
        send(words.slice(0, cut).join(' '))
        last = words.slice(cut).join(' ')
      }
      pending = last
    },
    flush() {
      if (pending) send(pending)
      pending = ''
    },
  }
}

module.exports = { createCaptionStream, sentences }
