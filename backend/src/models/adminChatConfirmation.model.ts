import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

export type AdminConfirmedAction =
  | { kind: 'RESOLVE_REPORTS'; reportIds: string[]; deleteContent: boolean; reason?: string }
  | { kind: 'DELETE_FLAGGED_BLOGS'; blogIds: string[] }

@Entity('admin_chat_confirmations')
export class AdminChatConfirmation {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  requestedBy!: RegisteredUser

  @Column({ type: 'json' })
  action!: AdminConfirmedAction

  @Column({ type: 'json' })
  preview!: Array<{ id: string; label: string; detail: string }>

  @Column({ type: 'datetime' })
  expiresAt!: Date

  @Column({ type: 'datetime', nullable: true })
  confirmedAt?: Date

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date
}
