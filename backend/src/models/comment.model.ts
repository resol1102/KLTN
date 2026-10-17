import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, TableInheritance } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('comments')
@TableInheritance({ column: { type: 'varchar', name: 'type' } })
export abstract class Comment {
  @PrimaryGeneratedColumn('uuid')
  public id!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  public user!: RegisteredUser

  @Column({ type: 'text' })
  public content!: string

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public date!: Date

  @Column({ type: 'varchar', length: 16, default: 'VISIBLE' })
  public status: string = 'VISIBLE'

  @ManyToOne(() => Comment, { nullable: true, onDelete: 'CASCADE' })
  public parentComment?: Comment

  // Constructor
  constructor(user: RegisteredUser, content: string, date: Date, parentComment?: Comment) {
    this.user = user
    this.content = content
    this.date = date
    this.parentComment = parentComment
  }

  // Setter cho parentComment
  setParentComment(parent: Comment): void {
    this.parentComment = parent
  }

  getId(): string {
    return this.id
  }

  getContent(): string {
    return this.content
  }

  getUser(): RegisteredUser {
    return this.user
  }

  getDate(): Date {
    return this.date
  }

  getParentComment(): Comment | undefined {
    return this.parentComment
  }

  getStatus(): string {
    return this.status
  }

  setStatus(status: string): void {
    this.status = status
  }

  getDateCreated(): Date {
    return this.date
  }

  getOwner(): RegisteredUser {
    return this.user
  }
}
