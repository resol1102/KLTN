import { apiPost } from '@/utils/axiosConfig'

interface VerificationResponse {
  success: boolean
  message: string
}

const RegistrationVerificationService = {
  verify: (email: string, otp: string) =>
    apiPost<VerificationResponse>('/registeredusers/verify-registration-otp', { email, otp }),
  resend: (email: string) =>
    apiPost<VerificationResponse>('/registeredusers/resend-registration-otp', { email }),
}

export default RegistrationVerificationService
