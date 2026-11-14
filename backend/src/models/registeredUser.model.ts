import { BeforeInsert, Column, Entity, PrimaryGeneratedColumn, TableInheritance, getMetadataArgsStorage } from 'typeorm'
import { LikeInteraction } from './likeInteraction.model'

@Entity('registeredUsers')
@TableInheritance({ column: { type: 'varchar', name: 'role' } })
export class RegisteredUser {
  @PrimaryGeneratedColumn('uuid')
  protected id!: string

  @Column({ type: 'varchar', length: 255, unique: true })
  protected email!: string

  @Column({ type: 'varchar', length: 255 })
  protected password!: string

  @Column({ type: 'varchar', length: 100 })
  protected fullName!: string

  @Column({ type: 'date' })
  protected dateOfBirth!: Date

  @Column({ type: 'varchar', length: 512, nullable: true })
  protected refreshToken?: string

  @Column({ type: 'timestamp', nullable: true })
  protected refreshTokenExpiresAt?: Date

  @Column({ type: 'varchar', default: 'USER' })
  protected role: string = 'USER'

  @Column({ type: 'varchar', length: 32, default: 'ACTIVE' })
  protected status: string = 'ACTIVE'

  @Column({ type: 'varchar', length: 20, nullable: true })
  protected phoneNumber?: string

  @Column({ type: 'text', nullable: true })
  protected avatar?: string

  @Column({ type: 'boolean', default: false })
  protected twoFactorEnabled: boolean = false

  @Column({ type: 'int', default: 0 })
  protected failedLoginCount: number = 0

  @Column({ type: 'datetime', nullable: true })
  protected lockedUntil?: Date

  constructor(email: string, password: string, fullName: string, dateOfBirth: Date) {
    this.email = email
    this.password = password
    this.fullName = fullName
    this.dateOfBirth = dateOfBirth
  }

  updateToken(refreshToken: string, expiresInDays: number = 7): void {
    this.refreshToken = refreshToken
    this.refreshTokenExpiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
  }

  clearToken(): void {
    this.refreshToken = undefined
    this.refreshTokenExpiresAt = undefined
  }

  isTokenExpired(): boolean {
    if (!this.refreshToken || !this.refreshTokenExpiresAt) {
      return true
    }
    return new Date() > this.refreshTokenExpiresAt
  }
  public getId(): string {
    return this.id
  }

  public getEmail(): string {
    return this.email
  }
  public getPassword(): string {
    return this.password
  }

  public getFullName(): string {
    return this.fullName
  }

  public getDateOfBirth(): Date {
    return this.dateOfBirth
  }

  public getRole(): string {
    return this.role
  }

  public getStatus(): string {
    return this.status
  }

  public setPassword(password: string): void {
    this.password = password
  }

  // Check Date of birth is valid
  static isValidDOB(userData: RegisteredUser): boolean {
    const today = new Date()
    const birthDate = new Date(userData.getDateOfBirth())
    if (Number.isNaN(birthDate.getTime()) || birthDate > today) return false

    let age = today.getFullYear() - birthDate.getFullYear()
    const monthDiff = today.getMonth() - birthDate.getMonth()

    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--

    return age >= 16 && age <= 100
  }
  public likeBlog(likeInteraction: LikeInteraction): void {
    likeInteraction.addLiker(this)
  }

  public unlikeBlog(likeInteraction: LikeInteraction): void {
    likeInteraction.removeLiker(this.getId())
  }
  public setFullName(fullname: string): this {
    this.fullName = fullname
    return this
  }

  public setDob(dob: Date): this {
    this.dateOfBirth = dob
    return this
  }

  public getPhoneNumber(): string | undefined {
    return this.phoneNumber
  }

  public setPhoneNumber(phoneNumber?: string): this {
    this.phoneNumber = phoneNumber
    return this
  }

  public getAvatar(): string | undefined {
    return this.avatar
  }

  public setAvatar(avatar?: string): this {
    this.avatar = avatar
    return this
  }

  public isTwoFactorEnabled(): boolean {
    return this.twoFactorEnabled
  }

  public setTwoFactorEnabled(enabled: boolean): this {
    this.twoFactorEnabled = enabled
    return this
  }

  public getFailedLoginCount(): number {
    return this.failedLoginCount
  }

  public setFailedLoginCount(count: number): this {
    this.failedLoginCount = count
    return this
  }

  public getLockedUntil(): Date | undefined {
    return this.lockedUntil
  }

  public setLockedUntil(lockedUntil?: Date): this {
    this.lockedUntil = lockedUntil
    return this
  }

  public setStatus(status: string): this {
    this.status = status
    return this
  }

  @BeforeInsert()
  setDefaultRole(): void {
    if (!this.role) {
      this.role = 'USER'
    }
  }
}

getMetadataArgsStorage().discriminatorValues.push({
  target: RegisteredUser,
  value: 'USER',
})
