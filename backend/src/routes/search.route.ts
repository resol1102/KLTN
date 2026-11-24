import { Router } from 'express'
import { AppDataSource } from '~/data-source'
import { SearchController } from '~/controllers/search.controller'
import { BlogRepository } from '~/repositories/blog.repository'
import { MovieRepository } from '~/repositories/movie.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { SearchHistoryRepository } from '~/repositories/searchHistory.repository'
import { authenticateToken, optionalAuthenticateToken } from '~/middlewares/auth.middleware'

const searchRouter = Router()
const searchController = new SearchController(
  new MovieRepository(AppDataSource),
  new BlogRepository(AppDataSource),
  new RegisteredUserRepository(AppDataSource),
  new SearchHistoryRepository(AppDataSource),
)

searchRouter.get('/suggestions', optionalAuthenticateToken, (req, res) => searchController.suggestions(req, res))
searchRouter.get('/unified', optionalAuthenticateToken, (req, res) => searchController.unified(req, res))
searchRouter.get('/recent', authenticateToken, (req, res) => searchController.recent(req, res))
searchRouter.post('/history', authenticateToken, (req, res) => searchController.record(req, res))
searchRouter.get('/trending', (req, res) => searchController.trending(req, res))

export default searchRouter
