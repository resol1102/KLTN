import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, Index } from 'typeorm'
import { RegisteredUser } from './registeredUser.model'

@Entity('verification_codes')
@Index(['user', 'purpose', 'used'])
export class VerificationCode {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @ManyToOne(() => RegisteredUser, { nullable: false, onDelete: 'CASCADE' })
  user!: RegisteredUser

  @Column({ type: 'varchar', length: 16 })
  purpose!: 'REGISTER' | 'RESET_PASSWORD' | 'TWO_FACTOR'

  @Column({ type: 'varchar', length: 10 })
  code!: string

  @Column({ type: 'datetime' })
  expiresAt!: Date

  @Column({ type: 'boolean', default: false })
  used: boolean = false
}
