import { NextFunction, Request, Response } from 'express'
import { timingSafeEqual } from 'crypto'

export function authorizeAiSearchJob(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = process.env.AI_SEARCH_JOB_TOKEN
  if (!configuredToken) {
    res.status(503).json({ message: 'AI search job endpoint is not configured' })
    return
  }
  const authorization = req.header('authorization') ?? ''
  const suppliedToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  const expected = Buffer.from(configuredToken)
  const supplied = Buffer.from(suppliedToken)
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }
  next()
}
