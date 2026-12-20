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
  ipcRenderer.on('live:state', (_, data) => {
    const level = Number(data.level) || 0
    if (!reduce.matches)
      bars.forEach((bar, i) => {
        bar.style.height =
          4 + [2, 6, 10, 6, 2][i] + level * (4 + 6 * Math.sin(Date.now() / 150 + i * 2) ** 2) + 'px'
      })
    document.querySelectorAll('small').forEach((s) => {
      const value = s.closest('nav')
        ? data.status
            .replace('Playback detected · Slides only', 'Reading slides')
            .replace('Waiting for audio · Slides only', 'Waiting for audio')
        : data.status
      if (s.textContent !== value) s.textContent = value
      s.title = data.status
    })
    const footer = document.querySelector('footer')
    if (footer) {
      footer.hidden = !data.canLearn
      footer.querySelector('output').textContent = data.feedback || ''
    }
    if (data.notes && notes.textContent !== data.notes) {
      const follow = notes.scrollHeight - notes.clientHeight - notes.scrollTop < 40
      notes.textContent = data.notes
      if (follow) notes.scrollTop = notes.scrollHeight
    }
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && location.hash === '#preview') ipcRenderer.send('live:action', 'toggle')
  })
})
