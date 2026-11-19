import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, ManyToMany, JoinTable, OneToMany, JoinColumn } from 'typeorm'
import { IsNotEmpty } from 'class-validator'
import { RegisteredUser } from './registeredUser.model'
import { Tag } from './tag.model'
import { BlogMedia } from './blogMedia.model'

export type BlogModerationStatus = 'PENDING' | 'NEEDS_REVIEW' | 'APPROVED' | 'VIOLATED' | 'REVIEW_FAILED'

@Entity('blogs')
export class Blog {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'text' })
  @IsNotEmpty()
  content!: string

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  dateCreated!: Date

  @Column({ type: 'datetime', nullable: true })
  dateUpdated?: Date

  @Column({ type: 'varchar', length: 24, default: 'PUBLISHED' })
  status!: string

  @Column({ type: 'varchar', length: 24, default: 'PENDING' })
  moderationStatus!: BlogModerationStatus

  @Column({ type: 'varchar', length: 64, nullable: true })
  moderationLabel?: string

  @Column({ type: 'float', nullable: true })
  moderationScore?: number

  @Column({ type: 'text', nullable: true })
  moderationReason?: string

  @Column({ type: 'datetime', nullable: true })
  moderatedAt?: Date

  @ManyToOne(() => RegisteredUser, { nullable: true })
  @JoinColumn({ name: 'moderatedById' })
  moderatedBy?: RegisteredUser

  @ManyToOne(() => RegisteredUser, { nullable: false })
  owner!: RegisteredUser

  @ManyToMany(() => Tag, { eager: true })
  @JoinTable({
    name: 'blogs_tags',
    joinColumn: { name: 'blogId', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tagId', referencedColumnName: 'id' },
  })
  tags!: Tag[]

  @OneToMany(() => BlogMedia, (blogMedia) => blogMedia.blog, { cascade: true, eager: true })
  imageUrls!: BlogMedia[]

  constructor(owner?: RegisteredUser, content?: string, tags?: Tag[], imageUrls?: BlogMedia[]) {
    this.owner = owner ?? this.owner
    this.content = content ?? this.content
    this.tags = tags ?? this.tags
    this.imageUrls = imageUrls ?? this.imageUrls
  }

  getId(): string {
    return this.id
  }
  getOwner(): RegisteredUser {
    return this.owner
  }
}
