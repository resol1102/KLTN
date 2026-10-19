import 'reflect-metadata'
import { DataSource, FindOptionsWhere, In, Repository } from 'typeorm'
import { Movie } from '~/models/movie.model'

export class MovieRepository {
  private repository: Repository<Movie>

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Movie)
  }

  async findAll(page: number, limit: number): Promise<{ movies: Movie[]; total: number }> {
    try {
      const [movies, total] = await this.repository.findAndCount({
        relations: ['genres', 'casts'],
        skip: (page - 1) * limit,
        take: limit,
      })
      return { movies, total }
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async create(movieData: Movie): Promise<Movie> {
    try {
      return this.repository.save(movieData)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async findById(id: string): Promise<Movie | null> {
    try {
      return this.repository.findOne({
        where: { id } as FindOptionsWhere<Movie>,
        relations: ['genres', 'casts'],
      })
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async findMoviesByGenreIds(genreIds: string[], excludeMovieId: string, limit: number): Promise<Movie[]> {
    try {
      return this.repository
        .createQueryBuilder('movie')
        .leftJoinAndSelect('movie.genres', 'genre')
        .where('genre.id IN (:...genreIds)', { genreIds })
        .andWhere('movie.id != :excludeMovieId', { excludeMovieId })
        .limit(limit)
        .getMany()
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async searchByTitle(title: string, limit?: number): Promise<Movie[]> {
    try {
      const query = this.repository
        .createQueryBuilder('movie')
        .leftJoinAndSelect('movie.genres', 'genres')
        .leftJoinAndSelect('movie.casts', 'casts')
        .where('movie.title LIKE :title', { title: `%${title}%` })
        .orderBy('movie.title', 'ASC')
      if (limit) query.take(limit)
      return query.getMany()
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async delete(id: string): Promise<void> {
    try {
      await this.repository.delete(id)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async update(movie: Movie): Promise<Movie> {
    try {
      return this.repository.save(movie)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
  async findLatestMovies(limit: number): Promise<Movie[]> {
    try {
      // Get all movies ordered by release year
      const allMovies = await this.repository
        .createQueryBuilder('movie')
        .leftJoinAndSelect('movie.genres', 'genres')
        .leftJoinAndSelect('movie.casts', 'casts')
        .orderBy('movie.releaseYear', 'DESC')
        .getMany()

      // Return only the requested limit
      return allMovies.slice(0, limit)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async findTopRatedMovies(limit: number): Promise<Movie[]> {
    try {
      // Get all movies ordered by vote average
      const allMovies = await this.repository
        .createQueryBuilder('movie')
        .leftJoinAndSelect('movie.genres', 'genres')
        .leftJoinAndSelect('movie.casts', 'casts')
        .orderBy('movie.voteAvg', 'DESC')
        .getMany()

      // Return only the requested limit
      return allMovies.slice(0, limit)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
  async findTrendingMovies(limit: number): Promise<Movie[]> {
    try {
      const rows = (await this.repository.query(
        `SELECT movie.id,
            COUNT(DISTINCT CASE WHEN log.action = 'VIEW' THEN COALESCE(log.userId, log.sessionId, log.id) END) AS recentViews,
            COUNT(DISTINCT comment.id) AS recentComments,
            COALESCE(movie.voteCount, 0) AS legacyVotes
         FROM movies movie
         LEFT JOIN interaction_logs log ON log.targetType = 'MOVIE' AND log.targetId = movie.id
           AND log.action = 'VIEW' AND log.createdAt >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY)
         LEFT JOIN comments comment ON comment.movieId = movie.id AND comment.type = 'MOVIE'
           AND comment.status = 'VISIBLE' AND comment.date >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY)
         GROUP BY movie.id, movie.voteCount
         HAVING recentViews + recentComments > 0
         ORDER BY (recentViews + 4 * recentComments + 0.05 * LOG(1 + legacyVotes)) DESC,
           recentComments DESC, recentViews DESC
         LIMIT ?`,
        [Math.max(1, Math.min(limit, 50))],
      )) as { id: string }[]
      if (!rows.length) return []
      const ids = rows.map((row) => row.id)
      const movies = await this.repository.createQueryBuilder('movie')
        .leftJoinAndSelect('movie.genres', 'genres')
        .leftJoinAndSelect('movie.casts', 'casts')
        .whereInIds(ids)
        .getMany()
      const moviesById = new Map(movies.map((movie) => [movie.getId(), movie]))
      return ids.map((id) => moviesById.get(id)).filter((movie): movie is Movie => Boolean(movie))
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  // Đổi tên tránh trùng với method có sẵn trong TypeORM Repository
  async findOneById(id: string): Promise<Movie | null> {
    try {
      return this.repository.findOne({ where: { id } as FindOptionsWhere<Movie> })
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
}
