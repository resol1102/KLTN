import { AppDataSource } from '~/data-source'

export class AiSearchUnavailableError extends Error {}

type SearchType = 'all' | 'movie' | 'blog'
type Evidence = { kind: string; ts: number | null; snippet: string | null; similarity: number }
type AiHit = { id: string; score: number; channelScores: Record<string, number>; evidence: Evidence[] }
type AiSearchPayload = { query: string; translatedQuery: string; model: string; movies?: AiHit[]; blogs?: AiHit[] }

const CONTENT_PREVIEW = 300

class AiSearchService {
  private get baseUrl() {
    return (process.env.AI_SERVICE_URL ?? '').replace(/\/$/, '')
  }

  get enabled() {
    return Boolean(this.baseUrl)
  }

  private async call<T>(path: string, init: { method?: string; body?: unknown } = {}, timeoutMs = 30_000): Promise<T> {
    if (!this.baseUrl) throw new AiSearchUnavailableError('AI search is not configured (AI_SERVICE_URL)')
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': process.env.AI_SERVICE_API_KEY ?? '',
          'ngrok-skip-browser-warning': 'true', // free ngrok tunnels (Colab/Kaggle) add an interstitial otherwise
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new AiSearchUnavailableError(`AI service unreachable: ${(error as Error).message}`)
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300)
      throw new AiSearchUnavailableError(`AI service error ${response.status}: ${detail}`)
    }
    return (await response.json()) as T
  }

  async search(query: string, type: SearchType, limit: number) {
    const payload = await this.call<AiSearchPayload>('/search', {
      method: 'POST',
      // over-fetch blogs: some hits are dropped below (hidden / violated / deleted)
      body: { query, type, limit: Math.min(50, limit * 2) },
    })

    const movieHits = (payload.movies ?? []).slice(0, limit)
    const blogHits = payload.blogs ?? []

    const movies = await this.hydrateMovies(movieHits)
    const blogs = (await this.hydrateBlogs(blogHits)).slice(0, limit)
    return {
      query: payload.query,
      translatedQuery: payload.translatedQuery,
      model: payload.model,
      ...(type !== 'blog' ? { movies } : {}),
      ...(type !== 'movie' ? { blogs } : {}),
    }
  }

  private async hydrateMovies(hits: AiHit[]) {
    if (!hits.length) return []
    const ids = hits.map((hit) => hit.id)
    const rows = (await AppDataSource.query(
      `SELECT id, title, description, releaseYear, posterSource, backdropSource, voteAvg
       FROM movies WHERE id IN (${ids.map(() => '?').join(',')})`,
      ids,
    )) as Array<{
      id: string
      title: string
      description: string | null
      releaseYear: string | Date | null
      posterSource: string | null
      backdropSource: string | null
      voteAvg: number | null
    }>
    const byId = new Map(rows.map((row) => [row.id, row]))
    return hits.flatMap((hit) => {
      const row = byId.get(hit.id)
      if (!row) return [] // movie removed since it was indexed
      return [
        {
          ...row,
          description: (row.description ?? '').slice(0, CONTENT_PREVIEW),
          score: hit.score,
          evidence: hit.evidence,
        },
      ]
    })
  }

  private async hydrateBlogs(hits: AiHit[]) {
    if (!hits.length) return []
    const ids = hits.map((hit) => hit.id)
    const rows = (await AppDataSource.query(
      `SELECT b.id, b.content, b.dateCreated, u.id AS ownerId, u.fullName AS ownerName,
          (SELECT m.url FROM blog_media m WHERE m.blogId = b.id LIMIT 1) AS imageUrl
       FROM blogs b LEFT JOIN registeredUsers u ON u.id = b.ownerId
       WHERE b.id IN (${ids.map(() => '?').join(',')})
         AND b.status = 'PUBLISHED' AND b.moderationStatus != 'VIOLATED'`,
      ids,
    )) as Array<{
      id: string
      content: string
      dateCreated: Date
      ownerId: string
      ownerName: string | null
      imageUrl: string | null
    }>
    const byId = new Map(rows.map((row) => [row.id, row]))
    return hits.flatMap((hit) => {
      const row = byId.get(hit.id)
      if (!row) return []
      return [
        {
          id: row.id,
          content: row.content.slice(0, CONTENT_PREVIEW),
          dateCreated: row.dateCreated,
          owner: { id: row.ownerId, fullName: row.ownerName },
          imageUrl: row.imageUrl,
          score: hit.score,
          evidence: hit.evidence,
        },
      ]
    })
  }

  // ---- indexing (all fire-and-forget safe; never throw into request handlers) ---------------
  async indexBlog(blogId: string, force = false) {
    const [blog] = (await AppDataSource.query(
      `SELECT id, content, status, moderationStatus FROM blogs WHERE id = ?`,
      [blogId],
    )) as Array<{ id: string; content: string; status: string; moderationStatus: string }>
    if (!blog || blog.status !== 'PUBLISHED' || blog.moderationStatus === 'VIOLATED') {
      await this.removeBlog(blogId)
      return { blogId, action: 'removed' }
    }
    const tags = (await AppDataSource.query(
      `SELECT t.name FROM blogs_tags bt INNER JOIN tags t ON t.id = bt.tagId WHERE bt.blogId = ?`,
      [blogId],
    )) as Array<{ name: string }>
    const images = (await AppDataSource.query(`SELECT url FROM blog_media WHERE blogId = ?`, [blogId])) as Array<{
      url: string
    }>
    await this.call('/index/blog', {
      method: 'POST',
      body: {
        blogId,
        text: blog.content,
        tags: tags.map((tag) => tag.name),
        imageUrls: images.map((image) => image.url),
        force,
      },
    })
    return { blogId, action: 'queued' }
  }

  async removeBlog(blogId: string) {
    await this.call(`/index/blog/${encodeURIComponent(blogId)}`, { method: 'DELETE' })
  }

  async indexMovie(movieId: string, force = false) {
    const [movie] = (await AppDataSource.query(
      `SELECT id, title, description, trailerSource, trailerTranscript FROM movies WHERE id = ?`,
      [movieId],
    )) as Array<{
      id: string
      title: string
      description: string
      trailerSource: string | null
      trailerTranscript: string | null
    }>
    if (!movie) return { movieId, action: 'missing' }
    await this.call('/index/movie', {
      method: 'POST',
      body: {
        movieId,
        title: movie.title,
        description: movie.description,
        trailerUrl: movie.trailerSource,
        transcript: movie.trailerTranscript,
        force,
      },
    })
    return { movieId, action: 'queued' }
  }

  schedule(task: () => Promise<unknown>, label: string) {
    if (!this.enabled) return
    void task().catch((error) => console.warn(`AI search indexing skipped (${label}):`, (error as Error).message))
  }

  scheduleBlog(blogId: string) {
    this.schedule(() => this.indexBlog(blogId), `blog ${blogId}`)
  }

  scheduleBlogRemoval(blogId: string) {
    this.schedule(() => this.removeBlog(blogId), `remove blog ${blogId}`)
  }

  scheduleMovie(movieId: string) {
    this.schedule(() => this.indexMovie(movieId), `movie ${movieId}`)
  }

  /** Bulk (re)sync, designed for n8n / cron. The AI service skips unchanged entities unless force. */
  async syncAll(options: { type?: SearchType; force?: boolean; limit?: number }) {
    const { type = 'all', force = false, limit = 5000 } = options
    const summary = { movies: 0, blogs: 0, failed: 0 }
    if (type !== 'blog') {
      const movies = (await AppDataSource.query(`SELECT id FROM movies LIMIT ?`, [limit])) as Array<{ id: string }>
      for (const movie of movies) {
        try {
          await this.indexMovie(movie.id, force)
          summary.movies += 1
        } catch {
          summary.failed += 1
        }
      }
    }
    if (type !== 'movie') {
      const blogs = (await AppDataSource.query(
        `SELECT id FROM blogs WHERE status = 'PUBLISHED' AND moderationStatus != 'VIOLATED' LIMIT ?`,
        [limit],
      )) as Array<{ id: string }>
      for (const blog of blogs) {
        try {
          await this.indexBlog(blog.id, force)
          summary.blogs += 1
        } catch {
          summary.failed += 1
        }
      }
    }
    return summary
  }
}

export const aiSearchService = new AiSearchService()
