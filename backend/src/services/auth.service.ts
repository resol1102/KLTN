import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'

const ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || 'access_secret'
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'refresh_secret'

export class AuthService {
  constructor(private registeredUserRepository: RegisteredUserRepository) {}

  async authenticate(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    try {
      const user = await this.registeredUserRepository.findByEmail(email)
      if (!user) {
        throw new Error('Invalid email or password')
      }

      if (user.getStatus() === 'DEACTIVATED') {
        throw new Error('Your account has been deactivated. Please contact support.')
      }

      if (user.getStatus() === 'INACTIVE') {
        throw new Error('Your account is not activated. Please verify your email.')
      }

      const lockedUntil = user.getLockedUntil()
      if (lockedUntil && new Date(lockedUntil).getTime() > Date.now()) {
        const remainingMinutes = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / (60 * 1000)))
        throw new Error(
          `Account is temporarily locked due to too many failed login attempts. Please try again in ${remainingMinutes} minute(s).`,
        )
      }

      const isMatch = await bcrypt.compare(password, user.getPassword())
      if (!isMatch) {
        const newCount = (user.getFailedLoginCount() || 0) + 1
        user.setFailedLoginCount(newCount)
        if (newCount >= 5) {
          user.setLockedUntil(new Date(Date.now() + 15 * 60 * 1000))
          user.setFailedLoginCount(0)
        }
        await this.registeredUserRepository.update(user)

        if (newCount >= 5) {
          throw new Error('Account has been locked for 15 minutes due to 5 consecutive failed login attempts.')
        }
        throw new Error('Invalid email or password')
      }

      // Reset login lockouts on success
      user.setFailedLoginCount(0)
      user.setLockedUntil(null as any)

      const payload = {
        id: user.getId(),
        email: user.getEmail(),
        role: user.getRole(),
      }

      const accessToken = jwt.sign(payload, ACCESS_TOKEN_SECRET, { expiresIn: '20m' })
      const refreshToken = jwt.sign(payload, REFRESH_TOKEN_SECRET, { expiresIn: '7d' })

      user.updateToken(refreshToken)
      if (!(await this.registeredUserRepository.update(user))) {
        throw new Error('Cannot update RefreshToken')
      }
      return { accessToken, refreshToken }
    } catch (error) {
      throw new Error((error as Error).message.trim())
    }
  }

  async refreshAccessToken(refreshToken: string): Promise<string> {
    try {
      const decoded = AuthService.verifyRefreshToken(refreshToken) as { id: string; email: string; role: string }

      if (!decoded) {
        return ''
      }
      const user = await this.registeredUserRepository.findByEmail(decoded.email)

      if (!user || user['refreshToken'] !== refreshToken || user.isTokenExpired()) {
        throw new Error('Invalid or expired refresh token')
      }

      const payload = {
        id: decoded.id,
        email: decoded.email,
        role: decoded.role,
      }

      const accessToken = jwt.sign(payload, ACCESS_TOKEN_SECRET, { expiresIn: '20m' })

      return accessToken
    } catch (error) {
      throw new Error(`Token refresh failed: ${(error as Error).message}`)
    }
  }

  static verifyRefreshToken(token: string): any {
    try {
      return jwt.verify(token, REFRESH_TOKEN_SECRET)
    } catch {
      return null
    }
  }

  // static generateAccessToken(payload: any): string {
  //   return jwt.sign(payload, ACCESS_TOKEN_SECRET, { expiresIn: '15m' })
  // }
}
