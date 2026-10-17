import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('follows')
@Index('UQ_follows_follower_followed', ['follower', 'followed'], { unique: true })
export class Follow {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 36 })
  followerId!: string

  @Column({ type: 'varchar', length: 36 })
  followedId!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'followerId', referencedColumnName: 'id' })
  follower!: RegisteredUser

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'followedId', referencedColumnName: 'id' })
  followed!: RegisteredUser

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  dateCreated!: Date

  constructor(follower?: RegisteredUser, followed?: RegisteredUser) {
    if (follower) {
      this.follower = follower
      this.followerId = follower.getId()
    }
    if (followed) {
      this.followed = followed
      this.followedId = followed.getId()
    }
  }

  public getId(): string {
    return this.id
  }

  public getFollower(): RegisteredUser {
    return this.follower
  }

  public getFollowed(): RegisteredUser {
    return this.followed
  }

  public getDateCreated(): Date {
    return this.dateCreated
  }
}
