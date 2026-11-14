import { apiPost } from '@/utils/axiosConfig'

interface ForgotPasswordResponse {
  success: boolean
  message?: string
  errorMessage?: string
  validTime?: number
}

interface VerifyOtpResponse {
  success: boolean
  message?: string
  errorMessage?: string
  resetToken?: string
}

interface ResetPasswordResponse {
  success: boolean
  message?: string
  errorMessage?: string
}

export const ForgotPasswordService = {
  /**
   * Send OTP to user's email
   */
  sendOtp: (email: string) => {
    return apiPost<ForgotPasswordResponse>('/registeredUser/forgot-password', { email })
  },

  /**
   * Verify OTP code
   */
  verifyOtp: (email: string, otp: string) => {
    return apiPost<VerifyOtpResponse>('/registeredUser/verify-otp', { email, otp })
  },

  /**
   * Reset password with a short-lived grant returned after OTP verification
   */
  resetPassword: (email: string, resetToken: string, newPassword: string) => {
    return apiPost<ResetPasswordResponse>('/registeredUser/reset-password', {
      email,
      resetToken,
      password: newPassword,
    })
  },
}

export default ForgotPasswordService
