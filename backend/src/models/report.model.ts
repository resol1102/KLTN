import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, TableInheritance } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

export enum ReportReason {
  SPAM = 'Spam or scams',
  DISCRIMINATION = 'Hate speech or discrimination',
  FALSE_INFORMATION = 'Misinformation or false information',
  HARASSMENT = 'Harassment or bullying',
  VIOLENCE = 'Violence or threats of violence',
  ILLEGAL_CONTENT = 'Illegal content or activity',
  SEXUAL_CONTENT = 'Sexual content or nudity',
}

export enum ReportStatus {
  PENDING = 'PENDING',
  RESOLVED = 'RESOLVED',
}

@Entity('reports')
@TableInheritance({ column: { type: 'varchar', name: 'type' } })
export abstract class Report {
  @PrimaryGeneratedColumn('uuid')
  protected id!: string

  @Column({ type: 'enum', enum: ReportReason })
  protected reason!: ReportReason

  @Column({ type: 'enum', enum: ReportStatus, default: ReportStatus.PENDING })
  protected status: ReportStatus = ReportStatus.PENDING

  @Column({ type: 'text', nullable: true })
  protected deletionReason?: string

  @Column({ name: 'handledDate', type: 'datetime', nullable: true })
  protected handledDate?: Date

  public get handledAt(): Date | undefined {
    return this.handledDate
  }

  public set handledAt(date: Date | undefined) {
    this.handledDate = date
  }

  public getHandledDate(): Date | undefined {
    return this.handledDate
  }

  public setHandledDate(date: Date | undefined) {
    this.handledDate = date
  }

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  protected reporter!: RegisteredUser

  @ManyToOne(() => RegisteredUser, { nullable: true, onDelete: 'SET NULL' })
  protected handledBy?: RegisteredUser

  // Updated constructor to accept direct parameters
  constructor(reporter: RegisteredUser, reason: ReportReason) {
    this.reporter = reporter
    this.reason = reason
  }
  public getDeletionReason(): string | undefined {
    return this.deletionReason
  }

  public getReason(): ReportReason {
    return this.reason
  }

  public getStatus(): ReportStatus {
    return this.status
  }

  getId(): string {
    return this.id
  }
}
