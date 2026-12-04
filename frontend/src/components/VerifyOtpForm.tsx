import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import axios from 'axios'
import { toast } from 'sonner'
import { Link, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'

import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from '@/components/ui/input-otp'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import ForgotPasswordService from '@/services/forgotPasswordService'

const otpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
})

export default function VerifyOtpForm() {
  const navigate = useNavigate()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [resendSeconds, setResendSeconds] = useState(0)
  const [email, setEmail] = useState<string>('')

  useEffect(() => {
    const storedEmail = sessionStorage.getItem('resetEmail')
    if (!storedEmail) {
      toast.error('Please start from forgot password page')
      navigate('/forgot-password')
      return
    }
    setEmail(storedEmail)
    const sentAt = Number(sessionStorage.getItem('resetOtpSentAt') || 0)
    if (sentAt > 0) {
      setResendSeconds(Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000)))
    }
  }, [navigate])

  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendSeconds])

  const form = useForm<z.infer<typeof otpSchema>>({
    resolver: zodResolver(otpSchema),
    defaultValues: {
      otp: '',
    },
  })

  async function onSubmit(values: z.infer<typeof otpSchema>) {
    if (!email || isSubmitting) return

    setIsSubmitting(true)
    try {
      const response = await ForgotPasswordService.verifyOtp(email, values.otp)
      if (response.data.success) {
        toast.success(response.data.message || 'Verification successful')
        if (!response.data.resetToken) throw new Error('Reset session was not returned')
        sessionStorage.setItem('resetGrant', response.data.resetToken)
        sessionStorage.removeItem('resetOtpSentAt')
        navigate('/reset-password')
      } else {
        toast.error(response.data.errorMessage || 'Invalid OTP')
      }
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string; errorMessage?: string }>(error)
        ? error.response?.data?.message || error.response?.data?.errorMessage
        : undefined
      toast.error(message || 'Failed to verify OTP. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function resendCode() {
    if (!email || isResending || resendSeconds > 0) return
    setIsResending(true)
    try {
      const response = await ForgotPasswordService.sendOtp(email)
      sessionStorage.setItem('resetOtpSentAt', String(Date.now()))
      setResendSeconds(60)
      form.reset({ otp: '' })
      toast.success(response.data.message || 'A new verification code was sent to your email')
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string; errorMessage?: string }>(error)
        ? error.response?.data?.message || error.response?.data?.errorMessage
        : undefined
      toast.error(message || 'Could not resend the code. Please try again.')
    } finally {
      setIsResending(false)
    }
  }

  return (
    <div className='flex min-h-[40vh] items-center justify-center px-4'>
      <Card className='mx-auto w-full'>
        <CardHeader>
          <CardTitle className='text-2xl'>Verify OTP</CardTitle>
          <CardDescription>Enter the 6-digit code sent to {email || 'your email'}</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
              <FormField
                control={form.control}
                name='otp'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>OTP</FormLabel>
                    <FormControl>
                      <InputOTP maxLength={6} {...field}>
                        <InputOTPGroup>
                          <InputOTPSlot index={0} />
                          <InputOTPSlot index={1} />
                          <InputOTPSlot index={2} />
                        </InputOTPGroup>
                        <InputOTPSeparator />
                        <InputOTPGroup>
                          <InputOTPSlot index={3} />
                          <InputOTPSlot index={4} />
                          <InputOTPSlot index={5} />
                        </InputOTPGroup>
                      </InputOTP>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type='submit' className='w-full' disabled={isSubmitting || !email}>
                {isSubmitting ? 'Verifying...' : 'Verify OTP'}
              </Button>
              <Button
                type='button'
                variant='outline'
                className='w-full'
                onClick={() => void resendCode()}
                disabled={isResending || resendSeconds > 0 || !email}
              >
                {isResending ? 'Sending...' : resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend code'}
              </Button>
              <div className='text-center text-sm'>
                <Link to='/forgot-password' className='text-muted-foreground hover:underline'>
                  Use a different email
                </Link>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
