import { NextFunction, Request, Response } from 'express'

type Bucket = { count: number; resetAt: number }
const buckets = new Map<string, Bucket>()
const WINDOW_MS = 60_000

export function adminChatRateLimit(req: Request, res: Response, next: NextFunction): void {
  const adminId = (res.locals.user as { id?: string } | undefined)?.id
  const key = adminId ?? req.ip ?? 'unknown'
  const now = Date.now()
  const limit = Math.max(1, Number(process.env.ADMIN_CHAT_RPM) || 10)
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) buckets.set(key, { count: 1, resetAt: now + WINDOW_MS })
  else if (bucket.count >= limit) {
    res.status(429).json({ message: 'Admin Chatbot rate limit reached. Please retry in a minute.' })
    return
  } else bucket.count += 1
  if (buckets.size > 1000) {
    for (const [bucketKey, value] of buckets) if (value.resetAt <= now) buckets.delete(bucketKey)
  }
  next()
}
