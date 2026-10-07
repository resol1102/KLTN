import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('admin_action_logs')
export class AdminActionLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'RESTRICT' })
  admin!: RegisteredUser

  @Column({ type: 'varchar', length: 100 })
  action!: string

  @Column({ type: 'json' })
  affectedItems!: string[]

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date
}
