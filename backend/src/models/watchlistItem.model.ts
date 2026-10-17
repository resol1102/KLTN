import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Movie } from './movie.model'
import { Watchlist } from './watchlist.model'

@Entity('watchlist_items')
export class WatchlistItem {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  watchlistId!: string

  @PrimaryColumn({ type: 'varchar', length: 36 })
  movieId!: string

  @ManyToOne(() => Watchlist, (watchlist) => watchlist.items, {
    nullable: false,
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({ name: 'watchlistId', referencedColumnName: 'id' })
  watchlist!: Watchlist

  @ManyToOne(() => Movie, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'movieId', referencedColumnName: 'id' })
  movie!: Movie

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  dateAdded!: Date

  constructor(watchlist?: Watchlist, movie?: Movie) {
    if (watchlist) {
      this.watchlist = watchlist
      if (watchlist.getId()) {
        this.watchlistId = watchlist.getId()
      }
    }
    if (movie) {
      this.movie = movie
      if (movie.getId()) {
        this.movieId = movie.getId()
      }
    }
  }

  toJSON() {
    return {
      watchlistId: this.watchlistId,
      movieId: this.movieId,
      dateAdded: this.dateAdded,
      movie: this.movie,
    }
  }
}
