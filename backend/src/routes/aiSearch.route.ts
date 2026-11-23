import { NextFunction, Request, Response, Router } from 'express'
import { authorizeAiSearchJob } from '~/middlewares/aiSearchJob.middleware'
import { AiSearchUnavailableError, aiSearchService } from '~/services/aiSearch.service'

const aiSearchRouter = Router()
export const aiSearchJobRouter = Router()

// Minimal per-IP limiter: every query costs a translation call plus a model forward pass.
const WINDOW_MS = 60_000
const MAX_PER_WINDOW = Number(process.env.AI_SEARCH_RPM ?? 30)
const hits = new Map<string, { count: number; resetAt: number }>()
function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip ?? 'unknown'
  const now = Date.now()
  const entry = hits.get(key)
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS })
    next()
    return
  }
  entry.count += 1
  if (entry.count > MAX_PER_WINDOW) {
    res.status(429).json({ message: 'Too many AI searches. Please slow down.' })
    return
  }
  next()
}

aiSearchRouter.get('/', rateLimit, async (req: Request, res: Response) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  if (query.length < 2 || query.length > 300) {
    res.status(400).json({ message: 'Query must be between 2 and 300 characters' })
    return
  }
  const type = ['all', 'movie', 'blog'].includes(String(req.query.type)) ? (req.query.type as 'all' | 'movie' | 'blog') : 'all'
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 30)
  try {
    res.status(200).json(await aiSearchService.search(query, type, limit))
  } catch (error) {
    console.error('AI search failed:', error)
    const unavailable = error instanceof AiSearchUnavailableError
    res.status(unavailable ? 503 : 500).json({
      message: unavailable ? 'AI search is temporarily unavailable' : 'AI search failed',
    })
  }
})

// n8n / cron: POST /api/internal/ai-search/sync  { "type": "all|movie|blog", "force": false }
aiSearchJobRouter.post('/sync', authorizeAiSearchJob, async (req: Request, res: Response) => {
  const type = ['all', 'movie', 'blog'].includes(req.body?.type) ? req.body.type : 'all'
  try {
    res.status(202).json(await aiSearchService.syncAll({ type, force: req.body?.force === true }))
  } catch (error) {
    res.status(502).json({ message: (error as Error).message })
  }
})

export default aiSearchRouter
