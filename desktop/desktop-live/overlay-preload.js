const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  document.body.className = location.hash === '#preview' ? 'preview' : 'notch'
  document
    .querySelectorAll('button')
    .forEach((b) => (b.onclick = () => ipcRenderer.send('live:action', b.dataset.action)))
  if (
    location.hash === '#preview' &&
    typeof MediaStreamTrackGenerator !== 'undefined' &&
    typeof VideoDecoder !== 'undefined'
  ) {
    const video = document.querySelector('video')
    const track = new MediaStreamTrackGenerator({ kind: 'video' })
    const writer = track.writable.getWriter()
    video.srcObject = new MediaStream([track])
    video.onplaying = () => {
      video.hidden = false
    }
    video.play().catch(() => {
      video.hidden = true
    })
    const decoder = new VideoDecoder({
      output: async (frame) => {
        try {
          await writer.write(frame)
        } catch {
          video.hidden = true
        } finally {
          frame.close()
        }
      },
      error: () => {
        video.hidden = true
      },
    })
    decoder.configure({ codec: 'vp8', optimizeForLatency: true })
    ipcRenderer.on('live:video', (_, msg) => {
      if (decoder.state === 'configured') {
        decoder.decode(new EncodedVideoChunk({ type: msg.type, timestamp: msg.timestamp, data: msg.bytes }))
        ipcRenderer.send('live:video', { type: 'ready' })
      }
    })
    window.addEventListener('pagehide', () => {
      if (decoder.state !== 'closed') decoder.close()
      writer.close().catch(() => {})
      track.stop()
      video.srcObject = null
    })
  }
  const notes = document.querySelector('article')
  const bars = [...document.querySelectorAll('.wave i')]
  const started = Date.now()
  if (location.hash !== '#preview') {
    setInterval(() => {
      const t = Math.floor((Date.now() - started) / 1000)
      document.querySelector('time').textContent = [Math.floor(t / 60), t % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')
    }, 500)
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const orb = document.querySelector('.wave')
  const count = document.querySelector('.count')
  const toggle = document.querySelector('nav button')
  // Notes arrive as plain text; build elements (never HTML) for headings and points.
  function renderNotes(text) {
    const out = document.createDocumentFragment()
    let box = out
    for (const raw of text.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      const now = line.match(/^Now · (.*)$/)
      const head = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+·\s+(.*)$/)
      if (now) {
        box = document.createElement('div')
        box.className = 'now'
        const h = document.createElement('h4')
        h.textContent = 'Now · ' + now[1]
        box.append(h)
        out.append(box)
      } else if (head) {
        box = out
        const h = document.createElement('h4')
        const t = document.createElement('time')
        t.textContent = head[1]
        h.append(t, head[2])
        out.append(h)
      } else {
        const p = document.createElement('p')
        p.textContent = line.replace(/^[•·-]\s*/, '')
        box.append(p)
      }
    }
    return out
  }
  ipcRenderer.on('live:state', (_, data) => {
    const level = Number(data.level) || 0
    if (!reduce.matches)
      bars.forEach((bar, i) => {
        bar.style.height =
          4 + [2, 6, 10, 6, 2][i] + level * (4 + 6 * Math.sin(Date.now() / 150 + i * 2) ** 2) + 'px'
      })
    orb?.style.setProperty('--level', String(level))
    if (count) {
      const n = Number(data.topics) || 0
      const value = n ? (n === 1 ? '1 topic' : n + ' topics') : ''
      if (count.textContent !== value) count.textContent = value
    }
    if (toggle && 'open' in data) toggle.setAttribute('aria-expanded', String(!!data.open))
    document.querySelectorAll('small').forEach((s) => {
      const status = data.status
        .replace('Playback detected · Slides only', 'Reading slides')
        .replace('Waiting for audio · Slides only', 'Waiting for audio')
      // In the notch, say what is being taught right now.
      if (s.closest('nav') && data.topic) {
        if (s.dataset.topic !== data.topic) {
          s.dataset.topic = data.topic
          s.replaceChildren(Object.assign(document.createElement('b'), { textContent: 'Now · ' }), data.topic)
        }
      } else {
        delete s.dataset.topic
        const value = s.closest('nav') ? status : data.status
        if (s.textContent !== value) s.textContent = value
      }
      s.title = data.topic ? 'Now · ' + data.topic + ' — ' + data.status : data.status
    })
    const footer = document.querySelector('footer')
    if (footer) {
      footer.hidden = !data.canLearn
      footer.querySelector('output').textContent = data.feedback || ''
    }
    if (notes && data.notes && notes.dataset.text !== data.notes) {
      const follow = notes.scrollHeight - notes.clientHeight - notes.scrollTop < 40
      notes.dataset.text = data.notes
      notes.replaceChildren(renderNotes(data.notes))
      if (follow) notes.scrollTop = notes.scrollHeight
    }
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && location.hash === '#preview') ipcRenderer.send('live:action', 'toggle')
  })
})
