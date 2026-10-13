import { Request, Response } from 'express'
import { TrendingService } from '~/services/trending.service'

export class TrendingController {
  constructor(private readonly trendingService: TrendingService) {}

  async getTopics(req: Request, res: Response): Promise<void> {
    try {
      const limit = Number(req.query.limit ?? 5)
      res.status(200).json({ data: await this.trendingService.getTrendingTopics(Number.isFinite(limit) ? limit : 5) })
    } catch (error) {
      console.error('Could not load trending topics:', error)
      res.status(500).json({ message: 'Could not load trending topics' })
    }
  }

  async getTopicBlogs(req: Request, res: Response): Promise<void> {
    try {
      const blogs = await this.trendingService.getTopicBlogs(req.params.topicId)
      if (!blogs.length) {
        res.status(404).json({ message: 'Trending topic was not found or has no visible blogs' })
        return
      }
      res.status(200).json({ data: blogs })
    } catch (error) {
      console.error('Could not load blogs for trending topic:', error)
      res.status(500).json({ message: 'Could not load topic blogs' })
    }
  }

  async rebuildTopics(_req: Request, res: Response): Promise<void> {
    try {
      const result = await this.trendingService.rebuildTopics()
      res.status(200).json({ data: result })
    } catch (error) {
      const message = (error as Error).message
      res.status(message.includes('already running') ? 409 : 500).json({ message })
    }
  }
}
