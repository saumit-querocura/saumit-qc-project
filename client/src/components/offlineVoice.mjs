import { speechWorker } from './localSpeech.mjs'

export function offlineVoice() {
  const url = URL.createObjectURL(
    new Blob(['(' + speechWorker.toString() + ')()'], { type: 'text/javascript' }),
  )
  let worker, context, pending
  try {
    worker = new Worker(url)
    context = new OfflineAudioContext(1, 1, 16000)
  } catch (e) {
    worker?.terminate()
    throw e
  } finally {
    URL.revokeObjectURL(url)
  }
  let initialized = false,
    closed = false
  function close() {
    closed = true
    worker.terminate()
    pending?.(Error('Speech stopped.'))
  }
  return {
    close,
    async read(blob) {
      const buffer = await context.decodeAudioData(await blob.arrayBuffer())
      if (closed) return ''
      if (!initialized) {
        const model = await import('./english-live.json')
        if (closed) return ''
        worker.postMessage(model.default)
        initialized = true
      }
      const input = buffer.getChannelData(0).slice(0, 16000 * 10)
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => pending(Error('Voice timed out.')), 15000)
        pending = (e) => {
          clearTimeout(timeout)
          pending = null
          reject(e)
        }
        worker.onerror = () => pending?.(Error('Voice unavailable.'))
        worker.onmessage = (e) => {
          clearTimeout(timeout)
          pending = null
          resolve(e.data)
        }
        worker.postMessage(input, [input.buffer])
      })
    },
  }
}
