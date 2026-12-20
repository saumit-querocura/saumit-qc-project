import { transcribe } from './worker.mjs'
import { existsSync } from 'node:fs'
const enabled = () => Boolean(process.env.AGRAM_VOICE_MODEL && existsSync(process.env.AGRAM_VOICE_MODEL))
const active = new Set()
export function mountLive(app, express) {
  app.get('/api/live/status', (_req, res) => res.json({ enabled: enabled() }))
  app.post(
    '/api/live/notes',
    (req, res, next) => {
      if (!enabled()) return res.status(503).json({ error: 'A trained Agram Voice checkpoint is required.' })
      if (!req.is('audio/webm')) return res.sendStatus(415)
      const id = req.user.id
      if (active.has(id) || active.size >= 3) return res.sendStatus(429)
      active.add(id)
      res.once('close', () => active.delete(id))
      next()
    },
    express.raw({ type: 'audio/webm', limit: '6mb' }),
    async (req, res) => {
      const controller = new AbortController()
      res.once('close', () => controller.abort())
      try {
        const result = await transcribe(req.user.id, req.body, controller.signal)
        if (!res.destroyed) res.json(result)
      } catch {
        if (!res.headersSent && !res.destroyed)
          res.status(502).json({ error: 'Agram Voice failed. Check the checkpoint, Python and FFmpeg.' })
      }
    },
  )
}
