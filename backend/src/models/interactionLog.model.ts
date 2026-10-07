import { Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('interaction_logs')
@Index(['action', 'createdAt'])
@Index(['targetType', 'targetId', 'createdAt'])
export class InteractionLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @ManyToOne(() => RegisteredUser, { nullable: true, onDelete: 'SET NULL' })
  user?: RegisteredUser

  @Column({ type: 'varchar', length: 128, nullable: true })
  sessionId?: string

  @Column({ type: 'varchar', length: 24 })
  action!: string

  @Column({ type: 'varchar', length: 24 })
  targetType!: string

  @Column({ type: 'varchar', length: 64 })
  targetId!: string

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date
}
