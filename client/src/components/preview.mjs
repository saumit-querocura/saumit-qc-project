// One-way, local video pipe. No microphone, audio, media files or network peers.
export function connectPreview(native, stream, respond) {
  if (!native.liveOnVideo) return () => {}
  let current
  function close() {
    const run = current
    current = null
    if (!run) return
    run.reader.cancel().catch(() => {})
    if (run.encoder.state !== 'closed') run.encoder.close()
  }
  async function start() {
    close()
    const track = stream.getVideoTracks()[0]
    const encoder = new VideoEncoder({
      error: () => {
        if (current === run) close()
      },
      output: (chunk) => {
        if (current !== run) return
        const bytes = new Uint8Array(chunk.byteLength)
        chunk.copyTo(bytes)
        run.busy = true
        native.liveVideo({ bytes, type: chunk.type, timestamp: chunk.timestamp })
      },
    })
    const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
    const run = (current = { reader, encoder, busy: false })
    let size = '',
      next = 0,
      count = 0
    try {
      while (current === run) {
        const { value: frame, done } = await reader.read()
        if (done) break
        try {
          if (current !== run || run.busy || encoder.encodeQueueSize || performance.now() < next) continue
          const width = frame.displayWidth,
            height = frame.displayHeight
          if (size !== width + 'x' + height) {
            encoder.configure({
              codec: 'vp8',
              width,
              height,
              bitrate: 2000000,
              framerate: 16,
              latencyMode: 'realtime',
            })
            size = width + 'x' + height
            count = 0
          }
          encoder.encode(frame, { keyFrame: count++ % 32 === 0 })
          next = performance.now() + 60
        } finally {
          frame.close()
        }
      }
    } finally {
      if (current === run) close()
    }
  }
  const detach = native.liveOnVideo((msg) => {
    if (msg.type === 'preference') respond?.(msg.action)
    else if (msg.type === 'close') close()
    else if (msg.type === 'ready' && current) current.busy = false
    else if (msg.type === 'open') start().catch(close)
  })
  return () => {
    detach()
    close()
  }
}
