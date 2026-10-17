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

  @Column({ name: 'expiryTime', type: 'datetime' })
  expiresAt!: Date

  @Column({ name: 'isUsed', type: 'boolean', default: false })
  used: boolean = false

  public get expiryTime(): Date {
    return this.expiresAt
  }

  public set expiryTime(date: Date) {
    this.expiresAt = date
  }

  public get isUsed(): boolean {
    return this.used
  }

  public set isUsed(val: boolean) {
    this.used = val
  }
}
