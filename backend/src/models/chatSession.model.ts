import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('chat_sessions')
export class ChatSession {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  owner!: RegisteredUser

  @Column({ type: 'enum', enum: ['USER', 'ADMIN'] })
  type!: 'USER' | 'ADMIN'

  @Column({ type: 'json' })
  messages!: Array<{ role: 'user' | 'assistant'; content: string; time: string }>
}
