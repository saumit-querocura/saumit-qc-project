export function slideReader(video, onText, onError = () => {}, model = null, locator = null, onTitle = null) {
  // With a locator (screen or tab capture), only the part of the picture where
  // the lecture plays is read, not the page, sidebar or other windows around it.
  // Use the locally trained model when available, falling back to font matching.
  // All templates are rendered locally. No frame leaves the video tab.
  let templates,
    signature,
    previous = ''
  let closed = false,
    reader,
    callback
  function runs(n, occupied) {
    const out = []
    let start = -1
    for (let i = 0; i <= n; i++) {
      if (i < n && occupied(i)) {
        if (start < 0) start = i
      } else if (start >= 0) {
        out.push([start, i])
        start = -1
      }
    }
    return out
  }
  function glyph(bits, w, x0, x1, y0, y1) {
    const ink = (y) => {
      for (let x = x0; x < x1; x++) if (bits[y * w + x]) return true
      return false
    }
    while (y0 < y1 && !ink(y0)) y0++
    while (y1 > y0 && !ink(y1 - 1)) y1--
    const width = x1 - x0,
      height = y1 - y0
    const grid = new Uint8Array(144)
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 12; x++)
        grid[y * 12 + x] =
          bits[(y0 + Math.floor(((y + 0.5) * height) / 12)) * w + x0 + Math.floor(((x + 0.5) * width) / 12)]
    return { grid, ratio: width / height, height }
  }
  function train() {
    const examples = []
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d', { willReadFrequently: true })
    for (const font of ['Arial', 'Georgia', 'Verdana', 'monospace'])
      for (const weight of [400, 700]) {
        g.font = weight + ' 36px ' + font
        for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-=%.') {
          g.clearRect(0, 0, 64, 64)
          g.fillText(char, 4, 44)
          const pixels = g.getImageData(0, 0, 64, 64).data
          const bits = Uint8Array.from({ length: 4096 }, (_, i) => Number(pixels[4 * i + 3] > 127))
          const xs = runs(64, (x) => bits.some((v, i) => v && i % 64 === x))
          if (xs.length) examples.push({ ...glyph(bits, 64, xs[0][0], xs.at(-1)[1], 0, 64), char })
        }
      }
    return examples
  }
  // Read the next decoded video frame directly. Keep only a change signature
  // and recognized text between scans. Never encode a still or record video.
  let held = null,
    holdTimer,
    titleTick = 0,
    lastTitle = ''
  // Text in one rectangle of a frame, for the title strip.
  function readArea(rgba, plane, area) {
    if (area.w < 32 || area.h < 12) return ''
    const scale = Math.max(1, area.w / 1440)
    const w = Math.floor(area.w / scale),
      h = Math.floor(area.h / scale)
    const bits = new Uint8Array(w * h)
    let dark = 0
    for (let y = 0; y < h; y++) {
      const base = plane.offset + (area.y + Math.floor(y * scale)) * plane.stride
      for (let x = 0; x < w; x++) {
        const i = base + 4 * (area.x + Math.floor(x * scale))
        dark += bits[y * w + x] = Number(rgba[i] + 2 * rgba[i + 1] + rgba[i + 2] < 512)
      }
    }
    if (dark > bits.length / 2) for (let i = 0; i < bits.length; i++) bits[i] ^= 1
    return recognize(bits, w, h)
  }
  async function consume(frame) {
    let rgba, plane, width, height
    try {
      width = frame.visibleRect.width
      height = frame.visibleRect.height
      if (!width || !height || width * height > 16777216) return
      const options = { format: 'RGBA' }
      rgba = new Uint8Array(frame.allocationSize(options))
      ;[plane] = await frame.copyTo(rgba, options)
    } finally {
      frame.close()
    }
    if (!closed) read(rgba, plane, width, height)
  }
  function read(rgba, plane, width, height) {
    let bits,
      w,
      h,
      hash = 2166136261
    {
      let area = { x: 0, y: 0, w: width, h: height }
      if (locator) {
        const found = locator.crop(rgba, width, height, plane.stride, plane.offset)
        if (found === null) {
          // Still locating the lecture. A still screen sends no new frames, so
          // keep this one and read it once the locator has decided.
          held = [rgba, plane, width, height]
          holdTimer ||= setTimeout(() => {
            holdTimer = undefined
            const frame = held
            held = null
            if (frame && !closed) read(...frame)
          }, 6500)
          return
        }
        if (found) area = found
      }
      held = null
      if (area.w < 32 || area.h < 32) return
      // Every few seconds, read the strip under the player: video sites print the
      // lecture's name there.
      // Look often until a title is found, then now and again in case it changes.
      if (onTitle && locator?.titleArea && ++titleTick % (lastTitle ? 30 : 4) === 1) {
        const strip = locator.titleArea(width, height)
        if (strip) {
          const lines = readArea(rgba, plane, strip)
          const name = lines && lines.split('\n').find((l) => (l.match(/[A-Za-z]/g) || []).length >= 6)
          if (name && name !== lastTitle) {
            lastTitle = name
            onTitle(name)
          }
        }
      }
      const scale = Math.max(1, area.w / 1440, area.h / 1000)
      w = Math.floor(area.w / scale)
      h = Math.floor(area.h / scale)
      bits = new Uint8Array(w * h)
      let dark = 0
      for (let y = 0; y < h; y++) {
        const base = plane.offset + (area.y + Math.floor(y * scale)) * plane.stride
        for (let x = 0; x < w; x++) {
          const i = base + 4 * (area.x + Math.floor(x * scale))
          const bit = Number(rgba[i] + 2 * rgba[i + 1] + rgba[i + 2] < 512)
          bits[y * w + x] = bit
          dark += bit
          hash = Math.imul(hash ^ bit, 16777619)
        }
      }
      if (signature === hash) return
      signature = hash
      if (Math.min(dark, bits.length - dark) > bits.length * 0.24) return
      if (dark > bits.length / 2) for (let i = 0; i < bits.length; i++) bits[i] ^= 1
    }
    // Borders, frames and rules span most of the picture and would join every
    // text line into one block. Remove long straight lines before reading.
    for (let x = 0; x < w; x++) {
      let n = 0
      for (let y = 0; y < h; y++) n += bits[y * w + x]
      if (n > h * 0.6) for (let y = 0; y < h; y++) bits[y * w + x] = 0
    }
    for (let y = 0; y < h; y++) {
      let n = 0
      for (let x = 0; x < w; x++) n += bits[y * w + x]
      if (n > w * 0.6) bits.fill(0, y * w, y * w + w)
    }
    const value = recognize(bits, w, h)
    if (!closed && value && value !== previous) onText(value)
    previous = value
  }
  function predict(sample, lineHeight) {
    const [input, bias, output, offset] = model.weights
    const hidden = new Float32Array(input.length)
    for (let k = 0; k < input.length; k++) {
      const row = input[k]
      let value =
        bias[k] +
        row[144] * Math.log(sample.ratio) +
        (row[145] * (model.heightScale || 1) * sample.height) / lineHeight
      for (let i = 0; i < 144; i++) if (sample.grid[i]) value += row[i]
      hidden[k] = Math.max(0, value)
    }
    const scores = output.map((row, k) => {
      let value = offset[k]
      for (let i = 0; i < hidden.length; i++) value += row[i] * hidden[i]
      return value
    })
    const best = Math.max(...scores)
    const confidence = 1 / scores.reduce((sum, s) => sum + Math.exp(s - best), 0)
    return { label: model.chars[scores.indexOf(best)], confidence }
  }
  function recognize(bits, w, h) {
    const lines = []
    for (const [top, bottom] of runs(h, (y) => bits.subarray(y * w, y * w + w).includes(1))) {
      const height = bottom - top
      if (height < 15 || height > 100) continue
      let xs = runs(w, (x) => {
        for (let y = top; y < bottom; y++) if (bits[y * w + x]) return true
        return false
      })
      if (model) {
        // Adjacent letters can occupy consecutive columns despite a blank
        // diagonal between them. Split at those boundaries before inference.
        const separated = []
        for (const [left, right] of xs) {
          let begin = left
          for (let x = left + 2; x < right - 1; x++) {
            let joined = false
            for (let y = top; y < bottom; y++) {
              const i = y * w + x
              if (
                bits[i] &&
                (bits[i - 1] || (y > top && bits[i - 1 - w]) || (y < bottom - 1 && bits[i - 1 + w]))
              ) {
                joined = true
                break
              }
            }
            if (!joined && x - begin >= 2) {
              separated.push([begin, x])
              begin = x
            }
          }
          separated.push([begin, right])
        }
        xs = separated
      }
      if (xs.length < 4 || xs.length > 90) continue
      if (!model) templates ||= train()
      let line = '',
        prev = 0,
        cost = 0
      const gaps = xs
        .slice(1)
        .map(([left], i) => left - xs[i][1])
        .sort((a, b) => a - b)
      const gapLimit = model
        ? Math.max(0.24 * height, gaps[Math.floor(gaps.length * 0.4)] + 0.16 * height)
        : 0.26 * height
      let uncertain = 0
      for (const [left, right] of xs) {
        const sample = glyph(bits, w, left, right, top, bottom)
        if (line && left - prev > gapLimit) line += ' '
        prev = right
        if (model) {
          const guess = predict(sample, height)
          if (guess.confidence < 0.55) uncertain++
          cost += 30 * (1 - guess.confidence)
          line += guess.label
          continue
        }
        let min = Infinity,
          label = ''
        for (const t of templates) {
          let score =
            30 * Math.abs(Math.log(t.ratio / sample.ratio)) +
            Math.abs(t.height / 33 - sample.height / height) * 28
          for (let i = 0; i < 144 && score < min; i++) score += sample.grid[i] ^ t.grid[i]
          if (score < min) {
            min = score
            label = t.char
          }
        }
        cost += min
        line += label
      }
      if (cost / xs.length < (model ? 9 : 23) && uncertain <= xs.length * 0.25 && /[a-zA-Z]{3}/.test(line))
        lines.push(line)
      if (lines.length === 10) break
    }
    return lines.join('\n')
  }
  let next = 0
  async function followTrack(track) {
    reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
    while (!closed) {
      const { value, done } = await reader.read()
      if (done) break
      if (closed || performance.now() < next) {
        value.close()
        continue
      }
      next = performance.now() + 320
      await consume(value)
    }
  }
  async function followPlayer() {
    if (closed) return
    try {
      if (video.readyState >= 2 && performance.now() >= next) {
        next = performance.now() + 320
        await consume(new VideoFrame(video))
      }
      if (!closed) callback = video.requestVideoFrameCallback(followPlayer)
    } catch (error) {
      if (!closed) onError(error)
    }
  }
  const track = video.srcObject?.getVideoTracks?.()[0]
  if (track && typeof MediaStreamTrackProcessor !== 'undefined') {
    followTrack(track).catch((error) => {
      reader?.cancel().catch(() => {})
      if (!closed) onError(error)
    })
  } else followPlayer()
  return () => {
    closed = true
    clearTimeout(holdTimer)
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    reader?.cancel().catch(() => {})
  }
}
