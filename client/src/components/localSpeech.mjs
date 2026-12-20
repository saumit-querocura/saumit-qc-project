// Agram temporal1. This function runs in an isolated web worker without network access.
export function speechWorker() {
  let params, alphabet, history, lexicon, rows, cache
  const vec = (n) => new Float32Array(n)
  const sum = (a) => a.reduce((s, x) => s + x, 0)
  function init(model) {
    ;({ alphabet, history, lexicon } = model)
    params = {}
    for (const [name, encoded] of Object.entries(model.weights)) {
      params[name] = new Float32Array(Uint8Array.from(atob(encoded), (s) => s.charCodeAt(0)).buffer)
    }
    rows = new Map()
    cache = new Map()
    for (const [word, count] of Object.entries(lexicon.words)) {
      for (let i = 0; i <= word.length; i++) {
        const key = word.slice(0, i),
          c = word[i] || ' '
        if (!rows.has(key)) rows.set(key, Object.create(null))
        const row = rows.get(key)
        row[c] = (row[c] || 0) + count
      }
    }
  }
  const edges = Array.from({ length: 82 }, (_, i) => 700 * (Math.exp((i / 81) * 2.521274) - 1))
  const filters = Array.from({ length: 80 }, (_, j) =>
    Array.from({ length: 201 }, (_, k) =>
      Math.max(
        0,
        Math.min(
          (40 * k - edges[j]) / (edges[j + 1] - edges[j]),
          (edges[j + 2] - 40 * k) / (edges[j + 2] - edges[j + 1]),
        ),
      ),
    ),
  )
  const windowFn = Array.from({ length: 400 }, (_, n) => 0.5 - 0.5 * Math.cos((n * Math.PI) / 200))
  const sin = Array.from({ length: 400 }, (_, i) => Math.sin((i * Math.PI) / 200))
  function features(audio) {
    if (audio.length < 400 || audio.reduce((s, a) => s + a * a, 0) / audio.length < 1e-7) return []
    const frames = []
    for (let t = 0; t <= audio.length; t += 160) {
      const signal = vec(400),
        power = vec(201)
      for (let i = 0; i < 400; i++) {
        const k = Math.abs(t + i - 200)
        signal[i] = windowFn[i] * audio[k < audio.length ? k : 2 * audio.length - 2 - k]
      }
      for (let k = 0; k <= 200; k++) {
        let a = 0,
          b = 0
        for (let i = 0; i < 400; i++) {
          a += signal[i] * sin[(k * i + 100) % 400]
          b += signal[i] * sin[(k * i) % 400]
        }
        power[k] = a * a + b * b
      }
      const row = vec(80)
      for (let j = 0; j < 80; j++) {
        let x = 1e-6
        for (let k = 0; k <= 200; k++) x += power[k] * filters[j][k]
        row[j] = Math.log(x)
      }
      frames.push(row)
    }
    for (let j = 0; j < 80; j++) {
      const mean = frames.reduce((a, x) => a + x[j], 0) / frames.length
      const std = Math.max(
        0.1,
        Math.sqrt(frames.reduce((a, x) => a + (x[j] - mean) ** 2, 0) / (frames.length - 1)),
      )
      for (const x of frames) x[j] = (x[j] - mean) / std
    }
    return frames
  }
  function layer(input, key, stride = 1, dilation = 1, kernel = 1) {
    const w = params[key + '.weight'],
      bias = params[key + '.bias'],
      size = input[0].length
    const out = []
    for (let t = 0; t < input.length; t += stride) {
      const y = bias.slice()
      for (let k = 0; k < kernel; k++) {
        const x = input[t + (k - (kernel >> 1)) * dilation]
        if (!x) continue
        for (let j = 0; j < y.length; j++) {
          let value = 0,
            idx = j * size * kernel + k
          for (let i = 0; i < size; i++, idx += kernel) value += x[i] * w[idx]
          y[j] += value
        }
      }
      out.push(y)
    }
    return out
  }
  function norm(frames, key) {
    const w = params[key + '.weight'],
      b = params[key + '.bias']
    return frames.map((x) => {
      const m = sum(x) / x.length
      const s = Math.sqrt(x.reduce((v, n) => v + (n - m) ** 2, 0) / x.length + 1e-5)
      return x.map((v, i) => ((v - m) / s) * w[i] + b[i])
    })
  }
  function infer(input) {
    let h = layer(input, 'input', 2, 1, 5)
    ;[1, 2, 4, 8, 1].forEach((d, i) => {
      const z = layer(norm(layer(h, 'context.' + i, 1, d, 5), 'blocks.' + i + '.0'), 'blocks.' + i + '.1')
      z.forEach((x, t) =>
        x.forEach((v, j) => (h[t][j] += 0.5 * v * (1 + Math.tanh(0.79788456 * (v + 0.044715 * v ** 3))))),
      )
    })
    return layer(norm(h, 'head.0'), 'head.1')
  }
  const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined)
  function prior(prefix) {
    let key = (' ' + prefix).slice(-5)
    while (key && !own(history, key)) key = key.slice(1)
    const parts = prefix.split(' '),
      word = parts.pop(),
      prev = parts.pop() || ''
    const code = key + '|' + word + '|' + prev
    if (cache.has(code)) return cache.get(code)
    const p = vec(alphabet.length).fill(1 / alphabet.length)
    for (let i = key.length; i >= 0; i--) {
      const r = own(history, key.slice(i))
      if (!r) continue
      const n = sum(Object.values(r)) + 5
      for (let j = 0; j < p.length; j++) p[j] = ((r[alphabet[j]] || 0) + 5 * p[j]) / n
    }
    const r = rows.get(word)
    if (r) {
      const mass = sum(Object.values(r)),
        hits = Object.create(null)
      let total = 0
      for (const [w, n] of Object.entries(own(lexicon.pairs, prev) || {})) {
        if (w.startsWith(word)) {
          const c = w[word.length] || ' '
          hits[c] = (hits[c] || 0) + n
          total += n
        }
      }
      for (let j = 0; j < p.length; j++) {
        const c = alphabet[j]
        p[j] = (0.88 * (r[c] || 0)) / mass + 0.12 * p[j]
        if (total) p[j] = 0.55 * p[j] + (0.45 * ((hits[c] || 0) + 12 * p[j])) / (total + 12)
      }
    }
    if (cache.size > 5000) cache.clear()
    cache.set(code, p)
    return p
  }
  function decode(logits) {
    let beam = [['', [1, 0]]]
    for (const z of logits) {
      const m = Math.max(...z),
        probs = z.map((v) => Math.exp(v - m)),
        scores = new Map()
      function get(k) {
        if (!scores.has(k)) scores.set(k, [0, 0])
        return scores.get(k)
      }
      for (const [prefix, [blank, sym]] of beam) {
        const here = get(prefix),
          total = blank + sym,
          factors = prior(prefix)
        here[0] += total * probs[0]
        for (let j = 0; j < alphabet.length; j++) {
          const c = alphabet[j],
            repeat = prefix.endsWith(c)
          if (repeat) here[1] += sym * probs[j + 1]
          get(prefix + c)[1] += (repeat ? blank : total) * probs[j + 1] * 4 * factors[j]
        }
      }
      beam = [...scores].sort((a, b) => b[1][0] + b[1][1] - (a[1][0] + a[1][1])).slice(0, 32)
      const scale = sum(beam[0][1])
      for (const [, pair] of beam) {
        pair[0] /= scale
        pair[1] /= scale
      }
    }
    cache.clear()
    return beam[0][0].trim()
  }
  self.onmessage = ({ data }) => {
    if (data.weights) {
      init(data)
      return
    }
    const x = features(data)
    self.postMessage(x.length ? decode(infer(x)) : '')
  }
}
