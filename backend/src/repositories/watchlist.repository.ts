import { DataSource, FindOptionsWhere, Repository } from 'typeorm'
import { Watchlist } from '~/models/watchlist.model'
import { WatchlistItem } from '~/models/watchlistItem.model'

export class WatchlistRepository {
  private repository: Repository<Watchlist>
  private itemRepository: Repository<WatchlistItem>

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Watchlist)
    this.itemRepository = dataSource.getRepository(WatchlistItem)
  }

  async findById(watchlistId: string): Promise<Watchlist | null> {
    try {
      const watchlist = await this.repository.findOne({
        where: { id: watchlistId } as FindOptionsWhere<Watchlist>,
        relations: ['items', 'items.movie', 'items.movie.genres', 'owner'],
      })
      if (watchlist) {
        watchlist.hydrateMovies()
      }
      return watchlist
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async findByUserId(userId: string, offset: number, amount: number): Promise<Watchlist[]> {
    try {
      const watchlists = await this.repository.find({
        where: { owner: { id: userId } } as FindOptionsWhere<Watchlist>,
        skip: offset,
        take: amount,
        relations: ['items', 'items.movie', 'items.movie.genres', 'owner'],
      })
      for (const w of watchlists) {
        w.hydrateMovies()
      }
      return watchlists
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      const result = await this.repository.delete(id)
      return result.affected !== 0
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async create(watchlist: Watchlist): Promise<Watchlist> {
    try {
      return await this.repository.save(watchlist)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async update(watchlist: Watchlist): Promise<Watchlist> {
    try {
      return await this.repository.save(watchlist)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async removeMovie(watchlistId: string, movieId: string): Promise<void> {
    try {
      await this.itemRepository.delete({ watchlistId, movieId } as FindOptionsWhere<WatchlistItem>)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
}
