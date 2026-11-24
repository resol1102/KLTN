import { Request, Response } from 'express'
import { BlogRepository } from '~/repositories/blog.repository'
import { MovieRepository } from '~/repositories/movie.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { SearchHistoryRepository } from '~/repositories/searchHistory.repository'
import { aiSearchService } from '~/services/aiSearch.service'

const RRF_K = 60
const AI_WEIGHT = 0.7
const KEYWORD_WEIGHT = 0.3

type Evidence = { kind: string; ts: number | null; snippet: string | null; similarity: number }

function fuseByWeightedRrf<T extends { id: string; evidence: Evidence[] }>(
  aiItems: T[],
  kwItems: T[],
  limit: number,
): Array<T & { score: number }> {
  const byId = new Map<string, { item: T; score: number }>()

  aiItems.forEach((item, index) => {
    const score = AI_WEIGHT / (RRF_K + index + 1)
    byId.set(item.id, { item, score })
  })

  kwItems.forEach((item, index) => {
    const score = KEYWORD_WEIGHT / (RRF_K + index + 1)
    const existing = byId.get(item.id)
    if (existing) {
      existing.score += score
    } else {
      byId.set(item.id, { item, score })
    }
  })

  return [...byId.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item, score }) => ({ ...item, score: Number(score.toFixed(6)) }))
}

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

  async unified(req: Request, res: Response): Promise<void> {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (query.length < 2 || query.length > 300) {
      res.status(400).json({ message: 'Query must be between 2 and 300 characters' })
      return
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 30)
    const userId = res.locals.user?.id ?? ''

    try {
      const [kwMoviesRes, kwBlogsRes, usersRes, aiRes] = await Promise.allSettled([
        this.movieRepository.searchByTitle(query, limit),
        this.blogRepository.searchBlogs(query, userId, limit),
        this.userRepository.searchByName(query, limit),
        aiSearchService.enabled ? aiSearchService.search(query, 'all', limit) : Promise.reject(new Error('disabled')),
      ])

      const kwMovies =
        kwMoviesRes.status === 'fulfilled'
          ? kwMoviesRes.value.map((movie) => ({
              id: movie.getId(),
              title: movie.getTitle(),
              description: (movie.getDescription() ?? '').slice(0, 300),
              releaseYear: movie.getReleaseYear(),
              posterSource: movie.getPosterSource(),
              backdropSource: movie.getBackdropSource(),
              voteAvg: movie.getVoteAvg(),
              evidence: [] as Evidence[],
            }))
          : []

      const kwBlogs =
        kwBlogsRes.status === 'fulfilled'
          ? kwBlogsRes.value.map((blog) => ({
              id: blog.id as string,
              content: String(blog.content ?? '').slice(0, 300),
              dateCreated: blog.dateCreated,
              owner: {
                id: blog.owner?.id ?? '',
                fullName: blog.owner?.fullName ?? null,
              },
              imageUrl: blog.imageUrls?.[0]?.url ?? null,
              evidence: [] as Evidence[],
            }))
          : []

      const users = usersRes.status === 'fulfilled' ? usersRes.value : []

      const aiAvailable = aiRes.status === 'fulfilled'
      const aiData = aiAvailable ? aiRes.value : null
      if (!aiAvailable && aiSearchService.enabled) {
        console.warn('Unified search falling back to keyword only:', (aiRes as PromiseRejectedResult).reason?.message)
      }

      const aiMovies = (aiData?.movies ?? []).map((movie) => ({
        id: String(movie.id),
        title: String(movie.title ?? ''),
        description: String(movie.description ?? '').slice(0, 300),
        releaseYear: movie.releaseYear ? String(movie.releaseYear) : '',
        posterSource: movie.posterSource ? String(movie.posterSource) : '',
        backdropSource: movie.backdropSource ? String(movie.backdropSource) : '',
        voteAvg: Number(movie.voteAvg ?? 0),
        evidence: (movie.evidence ?? []) as Evidence[],
      }))

      const aiBlogs = (aiData?.blogs ?? []).map((blog) => ({
        id: String(blog.id),
        content: String(blog.content ?? '').slice(0, 300),
        dateCreated: blog.dateCreated,
        owner: {
          id: blog.owner?.id ?? '',
          fullName: blog.owner?.fullName ?? null,
        },
        imageUrl: blog.imageUrl ?? null,
        evidence: (blog.evidence ?? []) as Evidence[],
      }))

      const movies = fuseByWeightedRrf(aiMovies, kwMovies, limit)
      const blogs = fuseByWeightedRrf(aiBlogs, kwBlogs, limit)

      res.status(200).json({
        query,
        translatedQuery: aiData?.translatedQuery,
        aiAvailable,
        movies,
        blogs,
        users,
      })
    } catch (error) {
      console.error('Error in unified search:', error)
      res.status(500).json({ message: 'Search failed' })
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
