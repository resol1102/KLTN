import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, Unique } from 'typeorm'
import { IsNotEmpty, IsNumber, Min, Max } from 'class-validator'
import { RegisteredUser } from './registeredUser.model'
import { Movie } from './movie.model'

@Entity('rates')
@Unique(['user', 'movie']) // Ensure a user can only rate a movie once
export class Rate {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'float' })
  @IsNotEmpty({ message: 'Rate score is required' })
  @IsNumber({}, { message: 'Rate score must be a number' })
  @Min(1, { message: 'Rate score must be at least 1' })
  @Max(10, { message: 'Rate score must not exceed 10' })
  rateScore!: number

  @Column({ name: 'dateCreated', type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date

  @Column({ name: 'dateUpdated', type: 'datetime', default: () => 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' })
  updatedAt!: Date

  public get dateCreated(): Date {
    return this.createdAt
  }

  public get dateUpdated(): Date {
    return this.updatedAt
  }

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  @IsNotEmpty({ message: 'User is required' })
  user!: RegisteredUser

  @ManyToOne(() => Movie, { nullable: false, onDelete: 'CASCADE' })
  @IsNotEmpty({ message: 'Movie is required' })
  movie!: Movie

  constructor(data?: Partial<Rate>) {
    if (data) {
      Object.assign(this, data)
    }
  }
  public getId(): string {
    return this.id
  }

  public getRateScore(): number {
    return this.rateScore
  }

  public getUser(): RegisteredUser {
    return this.user
  }

  public getMovie(): Movie {
    return this.movie
  }
}
