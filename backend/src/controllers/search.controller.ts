import { Request, Response } from 'express'
import { BlogRepository } from '~/repositories/blog.repository'
import { MovieRepository } from '~/repositories/movie.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { SearchHistoryRepository } from '~/repositories/searchHistory.repository'

export class SearchController {
  constructor(
    private movieRepository: MovieRepository,
    private blogRepository: BlogRepository,
    private userRepository: RegisteredUserRepository,
    private historyRepository: SearchHistoryRepository,
  ) {}

  async suggestions(req: Request, res: Response): Promise<void> {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (query.length < 2) {
      res.status(200).json({ movies: [], blogs: [], users: [] })
      return
    }

    try {
      const userId = res.locals.user?.id ?? ''
      const [movies, blogs, users] = await Promise.all([
        this.movieRepository.searchByTitle(query, 5),
        this.blogRepository.searchBlogs(query, userId, 5),
        this.userRepository.searchByName(query, 5),
      ])
      res.status(200).json({ movies, blogs, users })
    } catch (error) {
      console.error('Error fetching search suggestions:', error)
      res.status(500).json({ message: 'Could not fetch search suggestions' })
    }
  }

  async recent(req: Request, res: Response): Promise<void> {
    try {
      const userId = res.locals.user.id as string
      res.status(200).json(await this.historyRepository.getRecent(userId))
    } catch (error) {
      console.error('Error fetching recent searches:', error)
      res.status(500).json({ message: 'Could not fetch recent searches' })
    }
  }

  async record(req: Request, res: Response): Promise<void> {
    const query = typeof req.body.query === 'string' ? req.body.query.trim().replace(/\s+/g, ' ') : ''
    if (query.length < 2 || query.length > 120) {
      res.status(400).json({ message: 'Search query must be between 2 and 120 characters' })
      return
    }
    try {
      await this.historyRepository.add(query, res.locals.user.id as string)
      res.status(201).json({ message: 'Search recorded' })
    } catch (error) {
      console.error('Error recording search:', error)
      res.status(500).json({ message: 'Could not record search' })
    }
  }

  async trending(_req: Request, res: Response): Promise<void> {
    try {
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      res.status(200).json(await this.historyRepository.getTrending(since))
    } catch (error) {
      console.error('Error fetching trending searches:', error)
      res.status(500).json({ message: 'Could not fetch trending searches' })
    }
  }
}
