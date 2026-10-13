import { Router } from 'express'
import { TrendingController } from '~/controllers/trending.controller'
import { authorizeTrendingJob } from '~/middlewares/trendingJob.middleware'
import { AppDataSource } from '~/data-source'
import { TrendingService } from '~/services/trending.service'

const trendingRouter = Router()
export const trendingJobRouter = Router()
const trendingController = new TrendingController(new TrendingService(AppDataSource))

trendingRouter.get('/topics', (req, res) => trendingController.getTopics(req, res))
trendingRouter.get('/topics/:topicId/blogs', (req, res) => trendingController.getTopicBlogs(req, res))
trendingJobRouter.post('/topics/rebuild', authorizeTrendingJob, (req, res) =>
  trendingController.rebuildTopics(req, res),
)

export default trendingRouter
