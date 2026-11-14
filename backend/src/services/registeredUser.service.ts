import { RegisteredUserRepository } from '../repositories/registeredUser.repository'
import { redisClient } from '~/config/redis'
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { sendOtpEmail } from './mail.service'
import bcrypt from 'bcryptjs'
import { RegisteredUser } from '../models/registeredUser.model'

const OTP_TTL_SECONDS = 5 * 60
const RESET_GRANT_TTL_SECONDS = 5 * 60
const RESEND_COOLDOWN_SECONDS = 60
const MAX_OTP_ATTEMPTS = 5
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60
const OTP_HASH_SECRET = process.env.OTP_HASH_SECRET

type OtpPurpose = 'REGISTER' | 'RESET_PASSWORD'

interface PendingRegistration {
  email: string
  passwordHash: string
  fullName: string
  dateOfBirth: string
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function hashOtp(value: string): string {
  if (!OTP_HASH_SECRET) {
    throw new Error('OTP_HASH_SECRET is not configured')
  }
  return createHmac('sha256', OTP_HASH_SECRET).update(value).digest('hex')
}

function secureEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'hex')
  const rightBuffer = Buffer.from(right, 'hex')
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export class RegisteredUserService {
  constructor(private registeredUserRepository: RegisteredUserRepository) {}

  private static isValidPassword(password: string): boolean {
    return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/.test(password)
  }

  private async checkRateLimit(key: string, maxRequests: number): Promise<void> {
    const count = await redisClient.incr(key)
    if (count === 1) {
      await redisClient.expire(key, RATE_LIMIT_WINDOW_SECONDS)
    }
    if (count > maxRequests) {
      throw new Error('Too many requests. Please try again later.')
    }
  }

  private otpKey(purpose: OtpPurpose, email: string): string {
    return `auth:otp:${purpose}:${email}`
  }

  private attemptKey(purpose: OtpPurpose, email: string): string {
    return `auth:otp-attempts:${purpose}:${email}`
  }

  private cooldownKey(purpose: OtpPurpose, email: string): string {
    return `auth:otp-cooldown:${purpose}:${email}`
  }

  private async issueOtp(purpose: OtpPurpose, email: string): Promise<void> {
    const cooldownKey = this.cooldownKey(purpose, email)
    if (await redisClient.exists(cooldownKey)) {
      throw new Error('Please wait before requesting another verification code.')
    }

    const otp = randomInt(0, 1_000_000).toString().padStart(6, '0')
    const otpKey = this.otpKey(purpose, email)
    await redisClient.set(otpKey, JSON.stringify({ hash: hashOtp(otp) }), { EX: OTP_TTL_SECONDS })
    await redisClient.del(this.attemptKey(purpose, email))

    try {
      await sendOtpEmail(email, otp, purpose, OTP_TTL_SECONDS / 60)
      await redisClient.set(cooldownKey, '1', { EX: RESEND_COOLDOWN_SECONDS })
    } catch (error) {
      await redisClient.del(otpKey)
      throw error
    }
  }

  private async verifyOtp(purpose: OtpPurpose, email: string, otp: string): Promise<boolean> {
    const key = this.otpKey(purpose, email)
    const stored = await redisClient.get(key)
    if (!stored) return false

    let savedHash = ''
    try {
      savedHash = (JSON.parse(stored) as { hash?: string }).hash ?? ''
    } catch {
      await redisClient.del(key)
      return false
    }

    if (secureEquals(savedHash, hashOtp(otp))) {
      await redisClient.del(this.attemptKey(purpose, email))
      return true
    }

    const attempts = await redisClient.incr(this.attemptKey(purpose, email))
    if (attempts === 1) await redisClient.expire(this.attemptKey(purpose, email), OTP_TTL_SECONDS)
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await redisClient.del([key, this.attemptKey(purpose, email)])
    }
    return false
  }

  async startRegistration(
    emailInput: string,
    password: string,
    fullName: string,
    dateOfBirth: Date,
    ipAddress: string,
  ): Promise<{ success: true; message: string; validTime: number }> {
    try {
      if (!RegisteredUserService.isValidPassword(password)) {
        throw new Error(
          'Password must be at least 8 characters long and contain uppercase, lowercase, number, and special character',
        )
      }

      const email = normalizeEmail(emailInput)
      await this.checkRateLimit(`auth:register:email:${email}`, 3)
      await this.checkRateLimit(`auth:register:ip:${ipAddress}`, 20)

      const userData = new RegisteredUser(email, password, fullName, dateOfBirth)
      if (!RegisteredUser.isValidDOB(userData)) {
        throw new Error('User must be at least 16 years old')
      }
      const existingUser = await this.registeredUserRepository.findByEmail(email)
      if (existingUser) {
        throw new Error('An account with this email already exists')
      }

      const otpKey = this.otpKey('REGISTER', email)
      const pendingKey = `auth:registration:${email}`
      if (await redisClient.exists(otpKey)) {
        throw new Error('A verification code has already been sent. Please use it or request a new one.')
      }

      const pending: PendingRegistration = {
        email,
        passwordHash: await bcrypt.hash(password, 8),
        fullName: fullName.trim(),
        dateOfBirth: new Date(dateOfBirth).toISOString(),
      }
      await redisClient.set(pendingKey, JSON.stringify(pending), { EX: OTP_TTL_SECONDS })
      try {
        await this.issueOtp('REGISTER', email)
      } catch (error) {
        await redisClient.del(pendingKey)
        throw error
      }
      return { success: true, message: 'Verification code sent to your email', validTime: OTP_TTL_SECONDS / 60 }
    } catch (error) {
      throw new Error(`${(error as Error).message}`)
    }
  }

  async resendRegistrationOtp(emailInput: string, ipAddress: string): Promise<{ success: true; message: string }> {
    const email = normalizeEmail(emailInput)
    await this.checkRateLimit(`auth:register-resend:email:${email}`, 5)
    await this.checkRateLimit(`auth:register-resend:ip:${ipAddress}`, 20)
    const pending = await redisClient.get(`auth:registration:${email}`)
    if (!pending) throw new Error('Registration request expired. Please submit the registration form again.')
    await this.issueOtp('REGISTER', email)
    await redisClient.expire(`auth:registration:${email}`, OTP_TTL_SECONDS)
    return { success: true, message: 'A new verification code was sent to your email' }
  }

  async verifyRegistrationOtp(emailInput: string, otp: string): Promise<{ success: true; message: string }> {
    const email = normalizeEmail(emailInput)
    const pendingKey = `auth:registration:${email}`
    const pendingValue = await redisClient.get(pendingKey)
    if (!pendingValue) throw new Error('Registration request expired. Please submit the registration form again.')

    if (!(await this.verifyOtp('REGISTER', email, otp))) {
      throw new Error('Invalid or expired verification code')
    }

    const pending = JSON.parse(pendingValue) as PendingRegistration
    const existingUser = await this.registeredUserRepository.findByEmail(email)
    if (existingUser) {
      await redisClient.del([pendingKey, this.otpKey('REGISTER', email)])
      throw new Error('An account with this email already exists')
    }

    const user = new RegisteredUser(email, pending.passwordHash, pending.fullName, new Date(pending.dateOfBirth))
    await this.registeredUserRepository.create(user)
    await redisClient.del([pendingKey, this.otpKey('REGISTER', email), this.cooldownKey('REGISTER', email)])
    return { success: true, message: 'Email verified. Your account is ready; you can now log in.' }
  }

  async verifyOtpForReset(emailInput: string, otp: string): Promise<{ success: true; message: string; resetToken: string }> {
    const email = normalizeEmail(emailInput)
    const user = await this.registeredUserRepository.findOneByEmail(email)
    if (!user || !(await this.verifyOtp('RESET_PASSWORD', email, otp))) {
      throw new Error('Invalid or expired verification code')
    }

    const resetToken = randomBytes(32).toString('hex')
    await redisClient.set(`auth:reset-grant:${email}`, hashOtp(resetToken), { EX: RESET_GRANT_TTL_SECONDS })
    await redisClient.del([this.otpKey('RESET_PASSWORD', email), this.cooldownKey('RESET_PASSWORD', email)])

    return { success: true, message: 'Verification successful', resetToken }
  }

  async forgotPassword(emailInput: string, ipAddress: string) {
    const email = normalizeEmail(emailInput)
    await this.checkRateLimit(`auth:reset:email:${email}`, 5)
    await this.checkRateLimit(`auth:reset:ip:${ipAddress}`, 20)
    const user = await this.registeredUserRepository.findOneByEmail(email)
    if (user) {
      try {
        await redisClient.del(`auth:reset-grant:${email}`)
        await this.issueOtp('RESET_PASSWORD', email)
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith('Please wait')) throw error
      }
    }

    return {
      success: true,
      message: 'If an account exists for this email, a verification code has been sent.',
      validTime: OTP_TTL_SECONDS / 60,
    }
  }

  async resetPassword(emailInput: string, resetToken: string, newPassword: string) {
    const email = normalizeEmail(emailInput)
    if (!RegisteredUserService.isValidPassword(newPassword)) {
      return {
        success: false,
        errorMessage:
          'Password must be at least 8 characters long and contain uppercase, lowercase, number, and special character',
      }
    }

    const grantKey = `auth:reset-grant:${email}`
    const savedGrantHash = await redisClient.get(grantKey)
    if (!savedGrantHash || !secureEquals(savedGrantHash, hashOtp(resetToken))) {
      throw new Error('Password reset session is invalid or expired. Please verify the code again.')
    }
    const claimedGrantHash = await redisClient.getDel(grantKey)
    if (!claimedGrantHash || !secureEquals(claimedGrantHash, hashOtp(resetToken))) {
      throw new Error('Password reset session has already been used. Please verify the code again.')
    }

    const user = await this.registeredUserRepository.findOneByEmail(email)
    if (!user) throw new Error('Password reset session is invalid or expired. Please request a new code.')

    const hashed = await bcrypt.hash(newPassword, 8)
    user.setPassword(hashed)
    user.clearToken()
    await this.registeredUserRepository.save(user)
    await redisClient.del(this.otpKey('RESET_PASSWORD', email))

    return { success: true, message: 'Password reset successfully' }
  }

  async updateInfor(
    id: string,
    fullNameOrData:
      | string
      | {
          fullName?: string
          dateOfBirth?: Date
          phoneNumber?: string
          avatar?: string
          twoFactorEnabled?: boolean
        },
    dobOrSenderId: Date | string,
    optionalSenderId?: string,
  ): Promise<RegisteredUser> {
    let fullName: string | undefined
    let dob: Date | undefined
    let phoneNumber: string | undefined
    let avatar: string | undefined
    let twoFactorEnabled: boolean | undefined
    let senderId: string

    if (typeof fullNameOrData === 'object') {
      fullName = fullNameOrData.fullName
      dob = fullNameOrData.dateOfBirth
      phoneNumber = fullNameOrData.phoneNumber
      avatar = fullNameOrData.avatar
      twoFactorEnabled = fullNameOrData.twoFactorEnabled
      senderId = dobOrSenderId as string
    } else {
      fullName = fullNameOrData
      dob = dobOrSenderId as Date
      senderId = optionalSenderId as string
    }

    if (id !== senderId) {
      throw new Error('Unauthorized: You can only update your own profile.')
    }

    const user = await this.registeredUserRepository.findById(id)
    if (!user) {
      throw new Error('User not found.')
    }

    if (fullName !== undefined) user.setFullName(fullName)
    if (dob !== undefined) {
      user.setDob(dob)
      if (!RegisteredUser.isValidDOB(user)) {
        throw new Error('User must be at least 16 years old')
      }
    }
    if (phoneNumber !== undefined) user.setPhoneNumber(phoneNumber)
    if (avatar !== undefined) user.setAvatar(avatar)
    if (twoFactorEnabled !== undefined) user.setTwoFactorEnabled(Boolean(twoFactorEnabled))

    return await this.registeredUserRepository.update(user)
  }

  async changePassword(id: string, oldPassword: string, newPassword: string, senderId: string): Promise<void> {
    if (id !== senderId) throw new Error('Unauthorized')

    if (!RegisteredUserService.isValidPassword(newPassword)) {
      throw new Error(
        'New password must be at least 8 characters long and contain uppercase, lowercase, number, and special character',
      )
    }

    const user = await this.registeredUserRepository.findByIdWithPassword(id)
    if (!user) throw new Error('User not found')

    const isMatch = await bcrypt.compare(oldPassword, user.getPassword())
    if (!isMatch) throw new Error('Old password is incorrect')

    const hashedPassword = await bcrypt.hash(newPassword, 8)
    user.setPassword(hashedPassword)

    await this.registeredUserRepository.update(user)
  }
}
