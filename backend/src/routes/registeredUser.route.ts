import { Router } from 'express'
import { RegisteredUserController } from '~/controllers/registeredUser.controller'
import { AppDataSource } from '~/data-source'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { RegisteredUserService } from '~/services/registeredUser.service'
import {
  registerUserMiddleware,
  loginUserMiddleware,
  emailOnlyMiddleware,
  otpVerificationMiddleware,
  passwordResetMiddleware,
} from '~/middlewares/registeredUser.middleware'
import { AuthService } from '~/services/auth.service'
import { authenticateToken } from '~/middlewares/auth.middleware'

const registeredUserRouter = Router()

const registeredUserRepository = new RegisteredUserRepository(AppDataSource)
const registeredUserService = new RegisteredUserService(registeredUserRepository)
const authService = new AuthService(registeredUserRepository)
const registeredUserController = new RegisteredUserController(registeredUserService, authService)

// Public routes - no authentication required
registeredUserRouter.post('/register', registerUserMiddleware, (req, res) =>
  registeredUserController.register(req, res),
)

registeredUserRouter.post('/login', loginUserMiddleware, (req, res) => registeredUserController.login(req, res))

// Password recovery routes
registeredUserRouter.post('/verify-registration-otp', otpVerificationMiddleware, (req, res) =>
  registeredUserController.verifyRegistrationOtp(req, res),
)
registeredUserRouter.post('/resend-registration-otp', emailOnlyMiddleware, (req, res) =>
  registeredUserController.resendRegistrationOtp(req, res),
)
registeredUserRouter.post('/forgot-password', emailOnlyMiddleware, (req, res) =>
  registeredUserController.forgotPassword(req, res),
)

registeredUserRouter.post('/reset-password', passwordResetMiddleware, (req, res) =>
  registeredUserController.resetPassword(req, res),
)
registeredUserRouter.post('/verify-otp', otpVerificationMiddleware, (req, res) =>
  registeredUserController.verifyOtp(req, res),
)
// Protected routes - authentication required
registeredUserRouter.get('/me', authenticateToken, (req, res) => registeredUserController.getProfile(req, res))

registeredUserRouter.get('/logout', authenticateToken, (req, res) => registeredUserController.logout(req, res))

export default registeredUserRouter
