import { CookieOptions, Request, Response } from 'express'
import { RegisteredUserService } from '~/services/registeredUser.service'
import { AuthService } from '~/services/auth.service'

const getRefreshCookieOptions = (): CookieOptions => {
  const isProd = process.env.NODE_ENV === 'production'
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd
  const configuredSameSite = process.env.COOKIE_SAME_SITE as 'strict' | 'lax' | 'none' | undefined
  let sameSite: 'strict' | 'lax' | 'none' = configuredSameSite || (isProd ? 'none' : 'lax')
  if (sameSite === 'none' && !secure) {
    sameSite = 'lax'
  }
  return {
    httpOnly: true,
    secure,
    sameSite,
  }
}

export class RegisteredUserController {
  constructor(
    private registeredUserService: RegisteredUserService,
    private authService: AuthService,
  ) {}

  async register(req: Request, res: Response): Promise<void> {
    try {
      const data = req.body
      const result = await this.registeredUserService.startRegistration(
        data.email,
        data.password,
        data.fullName,
        data.dateOfBirth,
        req.ip || 'unknown',
      )
      res.status(202).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  async verifyRegistrationOtp(req: Request, res: Response): Promise<void> {
    try {
      const result = await this.registeredUserService.verifyRegistrationOtp(req.body.email, req.body.otp)
      res.status(200).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  async resendRegistrationOtp(req: Request, res: Response): Promise<void> {
    try {
      const result = await this.registeredUserService.resendRegistrationOtp(req.body.email, req.ip || 'unknown')
      res.status(200).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  async login(req: Request, res: Response): Promise<void> {
    try {
      const data = req.body
      const result = await this.authService.authenticate(data.email, data.password)

      res.cookie('refreshToken', result.refreshToken, {
        ...getRefreshCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
      })
      console.log('Login Success')
      res.status(200).json({ accessToken: result.accessToken })
    } catch (error) {
      console.error('Error login user:', error)
      res.status(400).json({ message: (error as Error).message })
    }
  }
  async getProfile(req: Request, res: Response): Promise<void> {
    try {
      console.log(res.locals.user)
      res.status(200).json({ message: 'success' })
    } catch (error) {
      console.error('Error login user:', error)
      res.status(400).json({ message: (error as Error).message })
    }
  }
  async logout(req: Request, res: Response): Promise<void> {
    try {
      // Clear refresh token cookie
      res.clearCookie('refreshToken', getRefreshCookieOptions())

      res.status(200).json({ status: 'success', message: 'Logged out successfully' })
    } catch (error) {
      console.error('Error during logout:', error)
      res.status(500).json({ status: 'failed', message: 'Internal server error' })
    }
  }
  async forgotPassword(req: Request, res: Response) {
    try {
      const result = await this.registeredUserService.forgotPassword(req.body.email, req.ip || 'unknown')
      res.status(200).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  async resetPassword(req: Request, res: Response) {
    try {
      const { email, resetToken, password } = req.body
      const result = await this.registeredUserService.resetPassword(email, resetToken, password)
      res.status(200).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  async verifyOtp(req: Request, res: Response) {
    try {
      const { email, otp } = req.body
      const result = await this.registeredUserService.verifyOtpForReset(email, otp)
      res.status(200).json(result)
    } catch (error) {
      this.sendError(res, error)
    }
  }

  private sendError(res: Response, error: unknown): void {
    const message = (error as Error).message || 'Unexpected error'
    const status = message.startsWith('Too many requests')
      ? 429
      : message.startsWith('SMTP') || message.startsWith('Email delivery')
        ? 503
        : /already exists|already been sent|already been used|expired|invalid|must be|password|wait before|not found/i.test(message)
          ? 400
          : 500
    res.status(status).json({ message })
  }
}
