import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./voice.py', import.meta.url))
const pool = new Map()

// Keep weights warm for one user only. There is at most one in-flight clip per worker.
export function transcribe(id, body, signal, env = process.env) {
  if (!body?.length || body.length > 6 * 1024 ** 2 || signal.aborted) throw Error('Invalid audio')
  const beam = Number(env.AGRAM_VOICE_BEAM || 0)
  const args = [script, 'serve', env.AGRAM_VOICE_MODEL, '--beam', String(beam)]
  if (env.AGRAM_VOICE_SPLIT === '1') args.push('--split-pauses')
  if (env.AGRAM_VOICE_VOCAB) args.push('--vocab', env.AGRAM_VOICE_VOCAB)
  const python = env.AGRAM_PYTHON || 'python3'
  const key = JSON.stringify([python, ...args])
  let worker = pool.get(id)
  if (worker?.busy) throw Error('Busy')
  if (worker && worker.key !== key) {
    worker.close()
    worker = null
  }
  if (!worker) {
    if (pool.size >= 3)
      Array.from(pool.values())
        .find((w) => !w.busy)
        ?.close()
    if (pool.size >= 3) throw Error('Busy')
    const child = spawn(python, args, { stdio: ['pipe', 'pipe', 'ignore'] })
    worker = {
      key,
      child,
      close() {
        if (pool.get(id) !== worker) return
        pool.delete(id)
        clearTimeout(worker.timer)
        child.kill()
        worker.busy?.reject(Error('Speech worker stopped'))
      },
    }
    pool.set(id, worker)
    child.on('error', worker.close)
    child.on('close', worker.close)
    child.stdin.on('error', worker.close)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      const job = worker.busy
      if (!job) return worker.close()
      job.data += chunk
      if (job.data.length > 65536) return worker.close()
      if (!job.data.includes('\n')) return
      try {
        const { text } = JSON.parse(job.data)
        if (typeof text !== 'string') return worker.close()
        clearTimeout(worker.timer)
        worker.busy = null
        worker.timer = setTimeout(worker.close, 20000)
        job.resolve({ text })
      } catch {
        worker.close()
      }
    })
  }
  clearTimeout(worker.timer)
  const header = Buffer.alloc(4)
  header.writeUInt32BE(body.length)
  signal.addEventListener('abort', worker.close, { once: true })
  return new Promise((resolve, reject) => {
    worker.busy = { resolve, reject, data: '' }
    worker.timer = setTimeout(worker.close, 30000)
    worker.child.stdin.write(header)
    worker.child.stdin.write(body)
  }).finally(() => signal.removeEventListener('abort', worker.close))
}

export function shutdown() {
  for (const worker of pool.values()) worker.close()
}
