import { AfterLoad, Entity, PrimaryGeneratedColumn, Column, ManyToOne, OneToMany } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'
import { Movie } from './movie.model'
import { WatchlistItem } from './watchlistItem.model'

@Entity('watchlists')
export class Watchlist {
  @PrimaryGeneratedColumn('uuid')
  private id!: string

  @Column({ type: 'varchar', length: 255 })
  private title!: string

  @Column({ type: 'text', nullable: true })
  private description!: string

  @Column({ type: 'boolean', default: false })
  private isPublic!: boolean

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  private owner!: RegisteredUser

  @OneToMany(() => WatchlistItem, (item) => item.watchlist, {
    cascade: true,
    eager: true,
  })
  items!: WatchlistItem[]

  movies: Movie[] = []

  constructor(owner?: RegisteredUser) {
    if (owner) this.owner = owner
  }

  @AfterLoad()
  public hydrateMovies(): void {
    if (this.items && Array.isArray(this.items)) {
      this.movies = this.items.map((item) => item.movie).filter(Boolean)
    }
  }

  toJSON() {
    return {
      id: this.id,
      title: this.title,
      description: this.description,
      isPublic: this.isPublic,
      owner: this.owner,
      movies: this.movies?.length ? this.movies : (this.items ?? []).map((item) => item.movie).filter(Boolean),
    }
  }

  // ===== GETTER =====
  // ==================

  public getOwner(): RegisteredUser {
    return this.owner
  }

  public getId(): string {
    return this.id
  }

  public getMovies(): Movie[] {
    return this.movies
  }

  public isPrivate(): boolean {
    return this.isPublic === false
  }

  // ===== SETTER =====
  // ==================

  public setTitle(title: string): this {
    this.title = title
    return this
  }

  public setDescription(description: string): this {
    this.description = description
    return this
  }

  public setIsPublic(isPublic: boolean): this {
    this.isPublic = isPublic
    return this
  }

  // ===== OTHERS =====
  // ==================

  public updateInformation(title: string, description: string, isPublic: boolean): void {
    this.title = title
    this.description = description
    this.isPublic = isPublic
  }

  // Return true if succesfully delete
  public removeMovie(movieId: string): boolean {
    const items = this.items ?? []
    const initialLength = items.length
    this.items = items.filter((item) => item.movieId !== movieId)
    this.movies = this.items.map((item) => item.movie)
    return this.items.length < initialLength
  }

  // Return true if succesfully add
  public addMovie(newMovie: Movie): boolean {
    const items = this.items ?? []
    const isExist = items.some((item) => item.movieId === newMovie.getId())

    if (isExist) {
      return false
    }

    this.items = [...items, new WatchlistItem(this, newMovie)]
    this.movies = this.items.map((item) => item.movie)
    return true
  }
}
